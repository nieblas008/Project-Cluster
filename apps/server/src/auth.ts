import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { and, eq, gt } from "drizzle-orm";
import type { Config } from "./config.ts";
import { type Db, tables } from "./db/index.ts";

/** Header where our own server writes the address of the visitor. */
export const CLIENT_IP = "x-cluster-client-ip";

export function createAuth(db: Db, config: Config) {
  return betterAuth({
    baseURL: config.APP_URL,
    basePath: "/api/auth",
    secret: config.AUTH_SECRET,
    trustedOrigins: [config.APP_URL],
    database: drizzleAdapter(db, { provider: "pg", schema: tables }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: config.NODE_ENV === "production" },
    advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP] } },
    telemetry: { enabled: false },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-up/email" || config.OPEN_SIGNUP) return;
        const token = ctx.headers?.get("x-invite") ?? "";
        const [invite] = await db
          .select({ token: tables.invites.token })
          .from(tables.invites)
          .where(
            and(eq(tables.invites.token, token), eq(tables.invites.kind, "member"), gt(tables.invites.expiresAt, new Date())),
          );
        if (!invite) throw new APIError("FORBIDDEN", { code: "SIGNUP_CLOSED", message: "Sign-up needs an invitation" });
      }),
    },
  });
}
export type Auth = ReturnType<typeof createAuth>;
