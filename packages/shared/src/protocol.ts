import { z } from "zod";
import { avatarSchema } from "./avatar.ts";

export const STATUSES = ["active", "busy", "away"] as const;
export type Status = (typeof STATUSES)[number];

export const EMOTES = ["wave", "heart", "party", "thumbs", "laugh", "clap", "hundred", "fire", "dance"] as const;
export type Emote = (typeof EMOTES)[number];
export const EMOTE_ICONS: Record<Emote, string> = {
  wave: "👋",
  heart: "❤️",
  party: "🎉",
  thumbs: "👍",
  laugh: "🤣",
  clap: "👏",
  hundred: "💯",
  fire: "🔥",
  dance: "💃",
};
export const CELEBRATIONS: ReadonlySet<Emote> = new Set(["party", "clap", "dance"]);

/** Milliseconds between two steps. The server allows a little less, to absorb network jitter. */
export const STEP_MS = 130;
export const KART_STEP_MS = 65;

export const GUEST_ACCESS = ["all", "meeting", "off"] as const;
export type GuestAccess = (typeof GUEST_ACCESS)[number];

export const workspaceSettingsSchema = z.object({
  guestAccess: z.enum(GUEST_ACCESS),
  autoLockDesks: z.boolean(),
  teamAreasAsRooms: z.boolean(),
  announcements: z.boolean(),
});
export type WorkspaceSettings = z.infer<typeof workspaceSettingsSchema>;
export const DEFAULT_SETTINGS: WorkspaceSettings = {
  guestAccess: "all",
  autoLockDesks: false,
  teamAreasAsRooms: false,
  announcements: false,
};

const id = z.string().min(1).max(80);
export const chatText = z.string().trim().min(1).max(1000);

/** Messages from the browser to the server. The server drops anything that does not match. */
export const clientMessages = {
  step: z.object({ x: z.number().int(), y: z.number().int(), kart: z.boolean() }),
  status: z.object({
    status: z.enum(STATUSES),
    emoji: z.string().max(16).optional(),
    text: z.string().trim().max(60).optional(),
  }),
  media: z.object({ mic: z.boolean(), cam: z.boolean(), screen: z.boolean() }),
  /** The call dropped, so the browser needs a new token. */
  mediaAgain: z.object({}),
  avatar: avatarSchema,
  hand: z.object({ up: z.boolean() }),
  emote: z.object({ emote: z.enum(EMOTES) }),
  wave: z.object({ to: id }),
  meet: z.object({ to: id }),
  invite: z.object({ to: id }),
  follow: z.object({ to: id.nullable() }),
  shake: z.object({}),
  answer: z.object({ to: id, kind: z.enum(["meet", "invite"]), yes: z.boolean() }),
  nearby: z.object({ text: chatText }),
  meetingChat: z.object({ text: chatText }),
  lock: z.object({ on: z.boolean() }),
  knock: z.object({ group: id }),
  admit: z.object({ id, yes: z.boolean() }),
  desk: z.object({ id: id.nullable() }),
  autoLock: z.object({ on: z.boolean() }),
  muteOther: z.object({ id }),
  removeGuest: z.object({ id }),
  inviteGuestAsMember: z.object({ id }),
  announce: z.object({ on: z.boolean() }),
  checkin: z.object({ id, yes: z.boolean() }),
} as const;
export type ClientMessages = { [K in keyof typeof clientMessages]: z.infer<(typeof clientMessages)[K]> };

export type ChatLine = { id: string; from: string; name: string; text: string; at: number };

/** Messages from the server to the browser. State that everybody sees travels in the room state instead. */
export type ServerMessages = {
  welcome: { id: string; media: boolean; goTo?: string };
  position: { x: number; y: number };
  blocked: { group: string };
  media: { group: string; url: string; token: string } | { group: string; url: null; token: null };
  announce: { by: string; name: string; url: string; token: string } | { by: null };
  emote: { from: string; emote: Emote };
  applause: { x: number; y: number };
  wave: { from: string; name: string };
  meet: { from: string; name: string };
  invite: { from: string; name: string };
  answered: { from: string; name: string; kind: "meet" | "invite"; yes: boolean; goTo?: { x: number; y: number } };
  goTo: { x: number; y: number };
  followed: { from: string; name: string };
  shaken: { name: string };
  nearby: ChatLine;
  meetingChat: ChatLine;
  knock: { id: string; name: string };
  admitted: { group: string; yes: boolean };
  muted: { by: string };
  checkin: { id: string; name: string };
  memberInvite: { token: string };
  notice: { code: "removed" | "replaced" | "deactivated" | "guestsOff" };
};
