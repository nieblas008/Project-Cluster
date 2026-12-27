import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Role } from "@cluster/shared";

export const randomToken = (bytes = 24) => randomBytes(bytes).toString("base64url");
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * A ticket proves to the realtime server who is coming in. The API signs it after checking the session or the guest
 * pass, and it lasts long enough to open one connection.
 */
export type Ticket = { workspaceId: string; id: string; role: Role; goTo?: string; exp: number };

const TICKET_SECONDS = 60;

const sign = (secret: string, body: string) => createHmac("sha256", `ticket:${secret}`).update(body).digest();

export function signTicket(secret: string, ticket: Omit<Ticket, "exp">, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...ticket, exp: now + TICKET_SECONDS * 1000 })).toString("base64url");
  return `${body}.${sign(secret, body).toString("base64url")}`;
}

export function readTicket(secret: string, value: unknown, now = Date.now()): Ticket | null {
  if (typeof value !== "string") return null;
  const [body, signature, extra] = value.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const given = Buffer.from(signature, "base64url");
  const expected = sign(secret, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const ticket = JSON.parse(Buffer.from(body, "base64url").toString()) as Ticket;
  return ticket.exp > now ? ticket : null;
}
