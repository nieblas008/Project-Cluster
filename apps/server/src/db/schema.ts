import type { Avatar, OfficeMap, Role, WorkspaceSettings } from "@cluster/shared";
import { sql } from "drizzle-orm";
import { boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const time = (name: string) => timestamp(name, { withTimezone: true });
const created = () => time("created_at").notNull().defaultNow();

// Tables that Better Auth owns. Their shape has to match its core schema, and a test checks that it does.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: created(),
  updatedAt: time("updated_at").notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: time("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: created(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [index("session_user").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: time("access_token_expires_at"),
    refreshTokenExpiresAt: time("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: created(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: time("expires_at").notNull(),
    createdAt: created(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier").on(t.identifier)],
);

// Our own tables.
export const profiles = pgTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  avatar: jsonb("avatar").$type<Avatar>().notNull(),
});

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  map: jsonb("map").$type<OfficeMap>().notNull(),
  settings: jsonb("settings").$type<WorkspaceSettings>().notNull(),
  createdAt: created(),
});

export const members = pgTable(
  "members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").$type<Exclude<Role, "guest">>().notNull(),
    active: boolean("active").notNull().default(true),
    deskId: text("desk_id"),
    autoLockDesk: boolean("auto_lock_desk").notNull().default(false),
    joinedAt: time("joined_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    // The database, and not only the server, makes sure that a desk has one owner.
    uniqueIndex("one_owner_per_desk").on(t.workspaceId, t.deskId).where(sql`${t.deskId} is not null`),
    index("members_user").on(t.userId),
  ],
);

export type InviteKind = "member" | "guest" | "meeting";
export const invites = pgTable(
  "invites",
  {
    token: text("token").primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: text("kind").$type<InviteKind>().notNull(),
    areaId: text("area_id"),
    singleUse: boolean("single_use").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: time("expires_at").notNull(),
    createdAt: created(),
  },
  (t) => [index("invites_workspace").on(t.workspaceId)],
);

export const guestPasses = pgTable(
  "guest_passes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** SHA-256 of the pass. The pass itself only lives in the browser of the guest. */
    tokenHash: text("token_hash").notNull().unique(),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: time("expires_at").notNull(),
    revokedAt: time("revoked_at"),
    createdAt: created(),
  },
  (t) => [index("guest_passes_workspace").on(t.workspaceId)],
);
