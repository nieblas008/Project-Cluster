import { getAuthTables } from "better-auth/db";
import { getTableColumns } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tables } from "../src/db/index.ts";
import { readTicket, signTicket } from "../src/tokens.ts";
import { Browser, startTest, type TestOffice, until, type Visitor } from "./helpers.ts";

let office: TestOffice;
let ana: Browser;
let beto: Browser;
let outsider: Browser;
let slug: string;
let a: Visitor;
let b: Visitor;

beforeAll(async () => {
  office = await startTest();
  const person = (name: string) => new Browser(office, name).signUp();
  [ana, beto, outsider] = await Promise.all([person("Ana"), person("Beto"), person("Omar")]);
  slug = await ana.createOffice({ name: "Café Niño" });
  await beto.call("POST", `/invites/${await ana.invite(slug, { kind: "member" })}/accept`, {});
  a = await ana.enter(slug);
  b = await beto.enter(slug);
});
afterAll(() => office.stop());

describe("tickets", () => {
  const secret = "s".repeat(32);
  const ticket = { workspaceId: "w", id: "u", role: "member" as const };
  it("only accepts its own, untouched and recent", () => {
    const good = signTicket(secret, ticket, 1000);
    expect(readTicket(secret, good, 2000)).toMatchObject(ticket);
    expect(readTicket(secret, good, 1000 + 61_000)).toBeNull();
    expect(readTicket("x".repeat(32), good, 2000)).toBeNull();
    const [body, signature] = good.split(".") as [string, string];
    const forged = Buffer.from(JSON.stringify({ ...ticket, role: "admin", exp: 9e15 })).toString("base64url");
    expect(readTicket(secret, `${forged}.${signature}`, 2000)).toBeNull();
    for (const bad of ["", ".", body, `${body}.`, `${good}.x`, null, 5]) expect(readTicket(secret, bad, 2000)).toBeNull();
  });
});

describe("accounts", () => {
  it("has the columns Better Auth expects", () => {
    const expected = getAuthTables({ emailAndPassword: { enabled: true } });
    for (const name of ["user", "session", "account", "verification"] as const) {
      const columns = Object.keys(getTableColumns(tables[name]));
      for (const field of Object.keys(expected[name]?.fields ?? {})) expect(columns, `${name}.${field}`).toContain(field);
    }
  });
  it("never returns the password hash, and asks for a real password", async () => {
    const session = await ana.call("GET", "/auth/get-session");
    expect(JSON.stringify(session.body)).not.toMatch(/password|hash/i);
    const short = await new Browser(office).call("POST", "/auth/sign-up/email", {
      name: "X",
      email: "x@example.com",
      password: "short",
    });
    expect(short.status).toBe(400);
  });
  it("refuses requests that another site could send", async () => {
    const form = await fetch(`${office.url}/api/workspaces`, {
      method: "POST",
      headers: { cookie: ana.cookie, "content-type": "text/plain" },
      body: JSON.stringify({ name: "Hack", layout: "open", theme: "costa", size: "small" }),
    });
    expect(form.status).toBe(415);
  });
});

describe("who can see and change an office", () => {
  it("makes a readable address", () => expect(slug).toBe("cafe-nino"));

  it("gives a second office with the same name another address", async () => {
    const other = await outsider.createOffice({ name: "Café Niño" });
    expect(other).toMatch(/^cafe-nino-[a-z0-9]+$/);
  });

  it("answers the same to outsiders as when the office does not exist", async () => {
    for (const [method, path] of [
      ["GET", "members"],
      ["POST", "enter"],
      ["PATCH", "settings"],
      ["POST", "invites"],
    ] as const) {
      const body = method === "GET" ? undefined : {};
      const real = await outsider.call(method, `/w/${slug}/${path}`, body);
      const missing = await outsider.call(method, `/w/nope/${path}`, body);
      expect(real, path).toEqual(missing);
      expect(real.status).toBe(404);
      expect((await new Browser(office).call(method, `/w/${slug}/${path}`, body)).status).toBe(401);
    }
  });

  it("does not let a ticket open another office, nor a socket without one", async () => {
    const own = (await outsider.call("POST", `/w/${await outsider.createOffice({ name: "Otra" })}/enter`, {})).body;
    const { Client } = await import("@colyseus/sdk");
    const client = new Client(office.url);
    const workspaceId = (await ana.call("POST", `/w/${slug}/enter`, {})).body.workspace.id;
    await expect(client.joinOrCreate("office", { workspaceId, ticket: own.ticket })).rejects.toThrow();
    await expect(client.joinOrCreate("office", { workspaceId })).rejects.toThrow();
    await expect(client.joinOrCreate("office", { workspaceId: "x' or 1=1" })).rejects.toThrow();
  });

  it("keeps settings, roles and e-mail addresses for administrators", async () => {
    expect((await beto.call("PATCH", `/w/${slug}/settings`, { guestAccess: "off" })).status).toBe(403);
    expect((await beto.call("PATCH", `/w/${slug}/members/${beto.id}`, { role: "admin" })).status).toBe(403);
    expect((await beto.call("POST", `/w/${slug}/invites`, { kind: "member" })).status).toBe(403);
    expect(JSON.stringify((await beto.call("GET", `/w/${slug}/members`)).body)).not.toContain("@");
    expect(JSON.stringify((await ana.call("GET", `/w/${slug}/members`)).body)).toContain("@");
  });

  it("always keeps one administrator", async () => {
    const self = `/w/${slug}/members/${ana.id}`;
    expect((await ana.call("PATCH", self, { role: "member" })).body).toEqual({ error: "lastAdmin" });
    expect((await ana.call("PATCH", self, { active: false })).status).toBe(409);
    // Even when two administrators step down at the same moment.
    await ana.call("PATCH", `/w/${slug}/members/${beto.id}`, { role: "admin" });
    await until(() => b.me.role === "admin");
    const both = await Promise.all([
      ana.call("PATCH", self, { role: "member" }),
      beto.call("PATCH", `/w/${slug}/members/${beto.id}`, { role: "member" }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const admin = both[0]?.status === 200 ? beto : ana;
    await admin.call("PATCH", `/w/${slug}/members/${ana.id}`, { role: "admin" });
    await ana.call("PATCH", `/w/${slug}/members/${beto.id}`, { role: "member" });
    await until(() => a.me.role === "admin" && b.me.role === "member");
  });
});

describe("guests", () => {
  const knock = async (token: string, host: string, yes = true, name = "Gala") => {
    const before = a.all("checkin").length;
    const visitor = new Browser(office);
    const answer = visitor.call("POST", `/invites/${token}/checkin`, { name, host });
    await until(() => a.all("checkin").length > before);
    a.send("checkin", { id: a.last("checkin")?.id as string, yes });
    return { visitor, answer: await answer };
  };

  it("come in without an account once a member approves, and with fewer permissions", async () => {
    const token = await ana.invite(slug, { kind: "guest" });
    const page = await new Browser(office).call("GET", `/invites/${token}`);
    expect(page.body.hosts).toContainEqual({ id: ana.id, name: "Ana" });

    const { visitor, answer } = await knock(token, ana.id);
    expect(answer.body).toMatchObject({ slug, goTo: `person:${ana.id}` });
    const g = await visitor.enter(slug, { pass: answer.body.pass, goTo: answer.body.goTo });
    expect(g.me.role).toBe("guest");
    expect(g.last("welcome")?.goTo).toBe(`person:${ana.id}`);

    const desk = g.map.areas.find((x) => x.kind === "desk")?.id as string;
    g.send("desk", { id: desk });
    g.send("muteOther", { id: a.id });
    g.send("removeGuest", { id: g.id });
    await new Promise((r) => setTimeout(r, 200));
    expect(g.state.desks.has(desk)).toBe(false);
    expect(a.all("muted")).toHaveLength(0);

    a.send("inviteGuestAsMember", { id: g.id });
    await until(() => g.last("memberInvite") !== undefined);
    const invite = g.last("memberInvite")?.token as string;
    const gala = await new Browser(office, "Gala").signUp();
    expect((await gala.call("POST", `/invites/${invite}/accept`, {})).status).toBe(200);
    expect((await outsider.call("POST", `/invites/${invite}/accept`, {})).status).toBe(404);

    b.send("removeGuest", { id: g.id });
    await until(() => g.leftWith === 4101);
    expect((await visitor.call("POST", `/w/${slug}/enter`, { pass: answer.body.pass })).body).toEqual({ error: "passExpired" });
  });

  it("stay out when a member says no, when nobody hosts and when the pass is made up", async () => {
    const token = await ana.invite(slug, { kind: "guest" });
    expect((await knock(token, ana.id, false)).answer.body).toEqual({ error: "declined" });
    const nobody = await new Browser(office).call("POST", `/invites/${token}/checkin`, { name: "X", host: outsider.id });
    expect(nobody.body).toEqual({ error: "declined" });
    expect((await new Browser(office).call("POST", `/w/${slug}/enter`, { pass: "nope" })).status).toBe(403);
  });

  it("can be limited to meeting links, or shut out", async () => {
    const guest = await ana.invite(slug, { kind: "guest" });
    const room = a.map.areas.find((x) => x.kind === "meeting")?.id as string;
    const meeting = await ana.invite(slug, { kind: "meeting", areaId: room });
    await ana.call("PATCH", `/w/${slug}/settings`, { guestAccess: "meeting" });
    expect((await new Browser(office).call("POST", `/invites/${guest}/checkin`, { name: "X", host: ana.id })).body).toEqual({
      error: "guestsOff",
    });
    const { visitor, answer } = await knock(meeting, ana.id);
    expect(answer.body.goTo).toBe(`area:${room}`);
    const g = await visitor.enter(slug, { pass: answer.body.pass });

    await ana.call("PATCH", `/w/${slug}/settings`, { guestAccess: "off" });
    await until(() => g.leftWith === 4103);
    await ana.call("PATCH", `/w/${slug}/settings`, { guestAccess: "all" });
    // Opening the door again does not bring old passes back.
    expect((await visitor.call("POST", `/w/${slug}/enter`, { pass: answer.body.pass })).status).toBe(403);
  });
});

describe("leaving the team", () => {
  it("takes effect at once, frees the desk and an old link does not undo it", async () => {
    const link = await ana.invite(slug, { kind: "member" });
    const desk = b.map.areas.find((x) => x.kind === "desk")?.id as string;
    b.send("desk", { id: desk });
    await until(() => a.state.desks.get(desk)?.owner === b.id);
    await ana.call("PATCH", `/w/${slug}/members/${beto.id}`, { active: false });
    await until(() => b.leftWith === 4102 && !a.state.desks.has(desk));
    expect((await beto.call("POST", `/w/${slug}/enter`, {})).status).toBe(404);
    expect((await beto.call("POST", `/invites/${link}/accept`, {})).body).toEqual({ error: "deactivated" });
    const reissued = (await ana.call("POST", `/w/${slug}/invites`, { kind: "member", fresh: true })).body.token;
    expect(reissued).not.toBe(link);
    expect((await outsider.call("POST", `/invites/${link}/accept`, {})).status).toBe(404);
  });
});

describe("closed sign-up", () => {
  it("only lets invited people register", async () => {
    const closed = await startTest({ OPEN_SIGNUP: "false" });
    try {
      const attempt = await new Browser(closed).call("POST", "/auth/sign-up/email", {
        name: "X",
        email: "x@example.com",
        password: "a long password",
      });
      expect(attempt.status).toBe(403);
    } finally {
      await closed.stop();
    }
  });
});
