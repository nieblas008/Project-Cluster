import { can, DEFAULT_SETTINGS, generateOffice, type Role, workspaceSettingsSchema } from "@cluster/shared";
import { fromNodeHeaders } from "better-auth/node";
import { and, asc, eq, gt, ne } from "drizzle-orm";
import express, { type Request, Router } from "express";
import { z } from "zod";
import type { Auth } from "../auth.ts";
import type { Config } from "../config.ts";
import { type Db, tables } from "../db/index.ts";
import type { InviteKind } from "../db/schema.ts";
import type { Media } from "../media.ts";
import type { Directory } from "../office/directory.ts";
import { guestId, type Store } from "../office/store.ts";
import { randomToken, sha256, signTicket } from "../tokens.ts";
import { HttpError, jsonOnly, parse, rateLimit } from "./http.ts";

const { workspaces, members, user, invites, guestPasses } = tables;
const DAY = 24 * 60 * 60 * 1000;
const CHECKIN_MS = 90_000;
const RESERVED = new Set(["api", "assets", "entrar", "nueva", "oficinas", "i", "login", "new", "admin", "matchmake"]);

export type ApiDeps = { db: Db; auth: Auth; config: Config; store: Store; directory: Directory; media: Media | null };

const slugify = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");

export function createApi({ db, auth, config, store, directory, media }: ApiDeps): Router {
  const api = Router();

  // LiveKit signs the raw body, so this route reads it before the JSON parser does.
  api.post("/livekit/webhook", express.text({ type: () => true, limit: "256kb" }), async (req, res) => {
    if (!media) throw new HttpError(404, "notFound");
    const event = await media.readWebhook(String(req.body), req.get("authorization")).catch(() => {
      throw new HttpError(401, "unauthorized");
    });
    const room = event.room?.name ?? "";
    const identity = event.participant?.identity ?? "";
    if (event.event === "participant_joined" && room && identity) {
      const office = directory.get(room.split("/")[0] as string);
      if (!office?.mayStayInMedia(room, identity)) await media.remove(room, identity);
    }
    res.json({ ok: true });
  });

  api.use(jsonOnly, express.json({ limit: "64kb" }));
  api.get("/health", (_req, res) => void res.json({ ok: true }));
  api.get("/config", (_req, res) => void res.json({ media: media !== null, openSignup: config.OPEN_SIGNUP }));

  const me = async (req: Request) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new HttpError(401, "unauthorized");
    return session.user;
  };

  /** The workspace and the caller's place in it. People from outside get the same answer as if it did not exist. */
  const membership = async (req: Request) => {
    const person = await me(req);
    const [row] = await db
      .select({ workspace: workspaces, role: members.role, deskId: members.deskId, autoLock: members.autoLockDesk })
      .from(members)
      .innerJoin(workspaces, eq(workspaces.id, members.workspaceId))
      .where(and(eq(workspaces.slug, String(req.params.slug)), eq(members.userId, person.id), eq(members.active, true)));
    if (!row) throw new HttpError(404, "notFound");
    return { person, ...row };
  };
  const need = (role: Role, action: Parameters<typeof can>[1]) => {
    if (!can(role, action)) throw new HttpError(403, "forbidden");
  };

  const findInvite = async (token: string) => {
    const [row] = await db
      .select({ invite: invites, workspace: workspaces })
      .from(invites)
      .innerJoin(workspaces, eq(workspaces.id, invites.workspaceId))
      .where(and(eq(invites.token, token), gt(invites.expiresAt, new Date())));
    if (!row) throw new HttpError(404, "inviteExpired");
    return row;
  };
  const guestsMayUse = (kind: InviteKind, access: string) =>
    (kind === "guest" && access === "all") || (kind === "meeting" && access !== "off");

  // ── Workspaces ────────────────────────────────────────────────────────────

  api.get("/workspaces", async (req, res) => {
    const person = await me(req);
    const rows = await db
      .select({ slug: workspaces.slug, name: workspaces.name, role: members.role })
      .from(members)
      .innerJoin(workspaces, eq(workspaces.id, members.workspaceId))
      .where(and(eq(members.userId, person.id), eq(members.active, true)))
      .orderBy(asc(workspaces.name));
    res.json(rows);
  });

  const newWorkspace = z.object({
    name: z.string().trim().min(2).max(60),
    layout: z.enum(["open", "private", "hybrid"]),
    theme: z.enum(["costa", "taller", "jardin", "noche"]),
    size: z.enum(["small", "medium", "large"]),
    lang: z.enum(["es", "en"]).default("es"),
  });
  api.post("/workspaces", rateLimit(10, 60 * 60 * 1000), async (req, res) => {
    const person = await me(req);
    const body = parse(newWorkspace, req.body);
    const base = slugify(body.name) || "oficina";
    const slug = await db.transaction(async (tx) => {
      const [taken] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, base));
      const free =
        taken || RESERVED.has(base)
          ? `${base}-${randomToken(3)
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "x")}`
          : base;
      const [row] = await tx
        .insert(workspaces)
        .values({ slug: free, name: body.name, map: generateOffice(body), settings: DEFAULT_SETTINGS })
        .returning({ id: workspaces.id, slug: workspaces.slug });
      if (!row) throw new HttpError(500, "server");
      await tx.insert(members).values({ workspaceId: row.id, userId: person.id, role: "admin" });
      return row.slug;
    });
    res.status(201).json({ slug });
  });

  // ── Entering ──────────────────────────────────────────────────────────────

  const enter = z.object({ pass: z.string().max(100).optional(), goTo: z.string().max(100).optional() });
  api.post("/w/:slug/enter", rateLimit(60, 60_000), async (req, res) => {
    const body = parse(enter, req.body);
    const answer = (workspace: typeof workspaces.$inferSelect, id: string, role: Role, extra: object) => {
      const ticket = signTicket(config.AUTH_SECRET, { workspaceId: workspace.id, id, role, goTo: body.goTo });
      const { slug, name, map, settings } = workspace;
      res.json({ workspace: { id: workspace.id, slug, name, map, settings }, me: { id, role, ...extra }, ticket });
    };
    if (!body.pass) {
      const { person, workspace, role, deskId, autoLock } = await membership(req);
      const avatar = (await store.person(workspace.id, person.id))?.avatar;
      return answer(workspace, person.id, role, { name: person.name, avatar, deskId, autoLock });
    }
    const [row] = await db
      .select({ pass: guestPasses, workspace: workspaces })
      .from(guestPasses)
      .innerJoin(workspaces, eq(workspaces.id, guestPasses.workspaceId))
      .where(and(eq(guestPasses.tokenHash, sha256(body.pass)), eq(workspaces.slug, String(req.params.slug))));
    const guest = row && (await store.person(row.workspace.id, guestId(row.pass.id)));
    if (!guest || row.workspace.settings.guestAccess === "off") throw new HttpError(403, "passExpired");
    const { id, name, avatar } = guest;
    answer(row.workspace, id, "guest", { name, avatar, deskId: null, autoLock: false });
  });

  // ── Members and settings ──────────────────────────────────────────────────

  api.get("/w/:slug/members", async (req, res) => {
    const { workspace, role } = await membership(req);
    const rows = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: members.role,
        active: members.active,
        deskId: members.deskId,
      })
      .from(members)
      .innerJoin(user, eq(user.id, members.userId))
      .where(eq(members.workspaceId, workspace.id))
      .orderBy(asc(user.name));
    // Only administrators see e-mail addresses and people who no longer have access.
    res.json(role === "admin" ? rows : rows.filter((r) => r.active).map(({ email: _, ...row }) => row));
  });

  const memberChange = z.object({ role: z.enum(["admin", "member"]).optional(), active: z.boolean().optional() });
  api.patch("/w/:slug/members/:id", async (req, res) => {
    const { workspace, role } = await membership(req);
    need(role, "members.manage");
    const change = parse(memberChange, req.body);
    const id = String(req.params.id);
    await db.transaction(async (tx) => {
      // Locking the administrators first stops two of them from demoting each other at the same time.
      const admins = await tx
        .select({ id: members.userId })
        .from(members)
        .where(and(eq(members.workspaceId, workspace.id), eq(members.role, "admin"), eq(members.active, true)))
        .for("update");
      const losesAdmin = change.role === "member" || change.active === false;
      if (losesAdmin && admins.length === 1 && admins[0]?.id === id) throw new HttpError(409, "lastAdmin");
      const updated = await tx
        .update(members)
        .set({ ...change, ...(change.active === false ? { deskId: null } : {}) })
        .where(and(eq(members.workspaceId, workspace.id), eq(members.userId, id)))
        .returning({ id: members.userId });
      if (!updated.length) throw new HttpError(404, "notFound");
    });
    directory.get(workspace.id)?.updateMember(id, change);
    res.json({ ok: true });
  });

  api.patch("/w/:slug/settings", async (req, res) => {
    const { workspace, role } = await membership(req);
    need(role, "workspace.settings");
    const settings = { ...workspace.settings, ...parse(workspaceSettingsSchema.partial(), req.body) };
    await db.update(workspaces).set({ settings }).where(eq(workspaces.id, workspace.id));
    if (settings.guestAccess === "off") await store.revokeAllGuests(workspace.id);
    directory.get(workspace.id)?.updateSettings(settings);
    res.json(settings);
  });

  // ── Invitations ───────────────────────────────────────────────────────────

  const newInvite = z.object({ kind: z.enum(["member", "guest", "meeting"]), areaId: z.string().max(40).optional() });
  /** Returns the current link of each kind, or makes one when there is none. `fresh` cancels the old link first. */
  api.post("/w/:slug/invites", async (req, res) => {
    const { person, workspace, role } = await membership(req);
    const { kind, areaId = null, fresh } = parse(newInvite.extend({ fresh: z.boolean().default(false) }), req.body);
    need(role, kind === "member" ? "members.invite" : "guests.invite");
    if (kind === "meeting" && !workspace.map.areas.some((a) => a.id === areaId && a.kind !== "team"))
      throw new HttpError(400, "invalid");
    if (kind !== "meeting" && areaId) throw new HttpError(400, "invalid");
    const rows = await db
      .select()
      .from(invites)
      .where(
        and(
          eq(invites.workspaceId, workspace.id),
          eq(invites.kind, kind),
          eq(invites.singleUse, false),
          gt(invites.expiresAt, new Date(Date.now() + DAY)),
        ),
      );
    const current = rows.find((r) => r.areaId === areaId);
    if (current && !fresh) return void res.json({ token: current.token, expiresAt: current.expiresAt });
    if (current) {
      need(role, "members.manage");
      await db.delete(invites).where(eq(invites.token, current.token));
    }
    const token = randomToken();
    const expiresAt = new Date(Date.now() + 30 * DAY);
    await db.insert(invites).values({ token, workspaceId: workspace.id, kind, areaId, createdBy: person.id, expiresAt });
    res.status(201).json({ token, expiresAt });
  });

  api.get("/invites/:token", rateLimit(60, 60_000), async (req, res) => {
    const { invite, workspace } = await findInvite(String(req.params.token));
    const guests = guestsMayUse(invite.kind, workspace.settings.guestAccess);
    res.json({
      kind: invite.kind,
      workspace: { slug: workspace.slug, name: workspace.name },
      areaId: invite.areaId,
      guests,
      hosts: guests ? (directory.get(workspace.id)?.hosts() ?? []) : [],
    });
  });

  api.post("/invites/:token/accept", async (req, res) => {
    const person = await me(req);
    const { invite, workspace } = await findInvite(String(req.params.token));
    if (invite.kind !== "member") throw new HttpError(403, "forbidden");
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ active: members.active })
        .from(members)
        .where(and(eq(members.workspaceId, workspace.id), eq(members.userId, person.id)));
      if (existing?.active) return;
      // An old link does not bring back somebody an administrator removed.
      if (existing && !invite.singleUse) throw new HttpError(403, "deactivated");
      if (invite.singleUse) {
        const used = await tx.delete(invites).where(eq(invites.token, invite.token)).returning({ token: invites.token });
        if (!used.length) throw new HttpError(404, "inviteExpired");
      }
      await tx
        .insert(members)
        .values({ workspaceId: workspace.id, userId: person.id, role: "member" })
        .onConflictDoUpdate({
          target: [members.workspaceId, members.userId],
          set: { active: true, role: "member" },
          setWhere: ne(members.active, true),
        });
    });
    res.json({ slug: workspace.slug });
  });

  /** A guest knocks and waits here until somebody answers, or until the wait runs out. */
  const checkin = z.object({ name: z.string().trim().min(1).max(40), host: z.string().max(80) });
  api.post("/invites/:token/checkin", rateLimit(12, 60_000), async (req, res) => {
    const { invite, workspace } = await findInvite(String(req.params.token));
    if (!guestsMayUse(invite.kind, workspace.settings.guestAccess)) throw new HttpError(403, "guestsOff");
    const { name, host } = parse(checkin, req.body);
    const office = directory.get(workspace.id);
    if (!office) throw new HttpError(409, "nobodyHome");
    const key = randomToken(9);
    const answer = await new Promise<{ goTo: string } | null | "late">((resolve) => {
      const timer = setTimeout(() => resolve("late"), CHECKIN_MS);
      res.on("close", () => {
        clearTimeout(timer);
        office.cancelCheckin(key);
        resolve("late");
      });
      void office.askCheckin(key, name, host).then((value) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
    if (res.destroyed) return;
    if (answer === "late") throw new HttpError(408, "noAnswer");
    if (!answer) throw new HttpError(403, "declined");
    const pass = await store.createGuestPass(workspace.id, name, host);
    res.json({ slug: workspace.slug, pass, goTo: invite.areaId ? `area:${invite.areaId}` : answer.goTo });
  });

  api.use((_req, _res, next) => next(new HttpError(404, "notFound")));
  return api;
}
