import { type Avatar, avatarFor, type OfficeMap, type Role, type WorkspaceSettings } from "@cluster/shared";
import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { type Db, tables } from "../db/index.ts";
import { randomToken, sha256 } from "../tokens.ts";

const { workspaces, members, user, profiles, invites, guestPasses } = tables;

export type Person = { id: string; name: string; role: Role; avatar: Avatar; deskId: string | null; autoLock: boolean };

const HOUR = 60 * 60 * 1000;
export const GUEST_PASS_HOURS = 12;
export const guestId = (passId: string) => `guest-${passId}`;

/** Every database question the office asks. Keeping them together makes the permission checks easy to review. */
export function createStore(db: Db) {
  return {
    async workspace(
      id: string,
    ): Promise<{ id: string; slug: string; name: string; map: OfficeMap; settings: WorkspaceSettings } | undefined> {
      const [row] = await db.select().from(workspaces).where(eq(workspaces.id, id));
      return row;
    },

    async person(workspaceId: string, id: string): Promise<Person | undefined> {
      if (id.startsWith("guest-")) {
        const [pass] = await db
          .select()
          .from(guestPasses)
          .where(
            and(
              eq(guestPasses.id, id.slice("guest-".length)),
              eq(guestPasses.workspaceId, workspaceId),
              isNull(guestPasses.revokedAt),
              gt(guestPasses.expiresAt, new Date()),
            ),
          );
        return pass && { id, name: pass.name, role: "guest", avatar: avatarFor(id), deskId: null, autoLock: false };
      }
      const [row] = await db
        .select({
          name: user.name,
          role: members.role,
          deskId: members.deskId,
          autoLock: members.autoLockDesk,
          avatar: profiles.avatar,
        })
        .from(members)
        .innerJoin(user, eq(user.id, members.userId))
        .leftJoin(profiles, eq(profiles.userId, members.userId))
        .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, id), eq(members.active, true)));
      return row && { ...row, id, avatar: row.avatar ?? avatarFor(id) };
    },

    desks: (workspaceId: string) =>
      db
        .select({ id: members.deskId, owner: members.userId, name: user.name })
        .from(members)
        .innerJoin(user, eq(user.id, members.userId))
        .where(and(eq(members.workspaceId, workspaceId), eq(members.active, true), isNotNull(members.deskId))),

    /** Returns false when somebody else got the desk first. */
    async claimDesk(workspaceId: string, userId: string, deskId: string | null): Promise<boolean> {
      try {
        await db
          .update(members)
          .set({ deskId })
          .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)));
        return true;
      } catch (error) {
        const cause = (error as { cause?: { code?: string } }).cause;
        if (cause?.code === "23505") return false;
        throw error;
      }
    },

    async saveAvatar(userId: string, avatar: Avatar) {
      await db.insert(profiles).values({ userId, avatar }).onConflictDoUpdate({ target: profiles.userId, set: { avatar } });
    },

    async saveAutoLock(workspaceId: string, userId: string, autoLockDesk: boolean) {
      await db
        .update(members)
        .set({ autoLockDesk })
        .where(and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)));
    },

    async createGuestPass(workspaceId: string, name: string, approvedBy: string): Promise<string> {
      const token = randomToken();
      await db.insert(guestPasses).values({
        workspaceId,
        name,
        approvedBy,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + GUEST_PASS_HOURS * HOUR),
      });
      return token;
    },

    async revokeGuest(workspaceId: string, id: string) {
      await db
        .update(guestPasses)
        .set({ revokedAt: new Date() })
        .where(and(eq(guestPasses.workspaceId, workspaceId), eq(guestPasses.id, id.slice("guest-".length))));
    },

    async revokeAllGuests(workspaceId: string) {
      await db
        .update(guestPasses)
        .set({ revokedAt: new Date() })
        .where(and(eq(guestPasses.workspaceId, workspaceId), isNull(guestPasses.revokedAt)));
    },

    async singleUseInvite(workspaceId: string, createdBy: string): Promise<string> {
      const token = randomToken();
      await db.insert(invites).values({
        token,
        workspaceId,
        kind: "member",
        singleUse: true,
        createdBy,
        expiresAt: new Date(Date.now() + 7 * 24 * HOUR),
      });
      return token;
    },
  };
}
export type Store = ReturnType<typeof createStore>;
