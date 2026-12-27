import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(2567),
  /** Where people open the app. Also the only origin allowed to sign in. */
  APP_URL: z.url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET needs at least 32 characters"),
  /** Leave the LiveKit variables empty to run without audio and video. */
  LIVEKIT_URL: z.string().default(""),
  /** Address the server uses to reach LiveKit, when it differs from the public one. */
  LIVEKIT_INTERNAL_URL: z.string().default(""),
  LIVEKIT_API_KEY: z.string().default(""),
  LIVEKIT_API_SECRET: z.string().default(""),
  /** Close sign-up once your team is in. Invited people can still register. */
  OPEN_SIGNUP: z.stringbool().default(true),
  /** How many reverse proxies stand in front of the server. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Invalid environment:\n${lines.join("\n")}`);
}
