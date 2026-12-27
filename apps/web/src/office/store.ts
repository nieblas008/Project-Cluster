import type { ChatLine, Emote, Status, WorkspaceSettings } from "@cluster/shared";
import { create } from "zustand";
import type { Entry } from "../lib/api.ts";

/** Somebody in the office, as a plain copy of what the server shares. */
export type Person = {
  id: string;
  name: string;
  role: string;
  avatar: string;
  x: number;
  y: number;
  kart: boolean;
  status: Status;
  emoji: string;
  text: string;
  group: string;
  conversation: string;
  mic: boolean;
  cam: boolean;
  screen: boolean;
  hand: boolean;
  following: string;
  autoLock: boolean;
  online: boolean;
};

export type LockInfo = { group: string; by: string; auto: boolean };
export type EmoteEvent = { id: number; from: string; emote: Emote; at: number };

export type Office = {
  entry: Entry | null;
  link: "off" | "on" | "reconnecting";
  /** Why the visit ended, when it was not by choice. */
  left: "replaced" | "removed" | "deactivated" | "guestsOff" | "lost" | null;
  meId: string;
  people: Record<string, Person>;
  locks: Record<string, LockInfo>;
  desks: Record<string, { owner: string; name: string }>;
  settings: WorkspaceSettings;
  announcer: string;
  nearbyChat: ChatLine[];
  meetingChat: ChatLine[];
  emotes: EmoteEvent[];
  /** Locked groups that said I may enter. */
  admitted: string[];
};

const EMPTY: Office = {
  entry: null,
  link: "off",
  left: null,
  meId: "",
  people: {},
  locks: {},
  desks: {},
  settings: { guestAccess: "all", autoLockDesks: false, teamAreasAsRooms: false, announcements: false },
  announcer: "",
  nearbyChat: [],
  meetingChat: [],
  emotes: [],
  admitted: [],
};

export const useOffice = create<Office>()(() => EMPTY);
export const resetOffice = (change: Partial<Office> = {}) => useOffice.setState({ ...EMPTY, ...change }, true);

export const myself = (s: Office = useOffice.getState()): Person | undefined => s.people[s.meId];
export const useMe = () => useOffice((s) => s.people[s.meId]);

// ── What is open on the screen ──────────────────────────────────────────────

export type ToastAction = { label: string; run: () => void; main?: boolean };
export type Toast = { id: string; text: string; actions?: ToastAction[]; tone?: "warm" | "alert" };
export type Panel = "people" | "chat" | "settings" | null;

export type Ui = {
  toasts: Toast[];
  panel: Panel;
  settingsTab: string;
  /** Person whose card is open, and where on the screen. */
  card: { id: string; x: number; y: number } | null;
  desk: { id: string; x: number; y: number } | null;
  palette: boolean;
  meeting: boolean;
  statusMenu: boolean;
  shortcuts: boolean;
  invite: boolean;
  avatar: boolean;
  /** Share shown large, as `person:kind`. */
  stage: string | null;
  nearbyInput: boolean;
};

const UI: Ui = {
  toasts: [],
  panel: null,
  settingsTab: "media",
  card: null,
  desk: null,
  palette: false,
  meeting: false,
  statusMenu: false,
  shortcuts: false,
  invite: false,
  avatar: false,
  stage: null,
  nearbyInput: false,
};
export const useUi = create<Ui>()(() => UI);
export const setUi = (change: Partial<Ui>) => useUi.setState(change);
export const resetUi = () => useUi.setState(UI, true);

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Shows a notice. The same id replaces the one before, so repeated events do not pile up. */
export function toast(text: string, options: { id?: string; actions?: ToastAction[]; tone?: Toast["tone"]; ms?: number } = {}) {
  const { id = crypto.randomUUID(), actions, tone, ms = actions ? 30_000 : 5000 } = options;
  setUi({ toasts: [...useUi.getState().toasts.filter((n) => n.id !== id), { id, text, actions, tone }].slice(-5) });
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => dismiss(id), ms),
  );
}
export function dismiss(id: string) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  setUi({ toasts: useUi.getState().toasts.filter((n) => n.id !== id) });
}
