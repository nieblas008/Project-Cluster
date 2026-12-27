import type { ClientMessages, ServerMessages } from "@cluster/shared";
import { Client, type Room } from "@colyseus/sdk";
import type { Entry } from "../lib/api.ts";
import { type Office, type Person, resetOffice, useOffice } from "./store.ts";

let room: Room | undefined;

export type Handlers = { [K in keyof ServerMessages]: (message: ServerMessages[K]) => void };

const LEFT: Record<number, Office["left"]> = { 4100: "replaced", 4101: "removed", 4102: "deactivated", 4103: "guestsOff" };

const FIELDS = [
  "id",
  "name",
  "role",
  "avatar",
  "x",
  "y",
  "kart",
  "status",
  "emoji",
  "text",
  "group",
  "conversation",
  "mic",
  "cam",
  "screen",
  "hand",
  "following",
  "autoLock",
  "online",
] as const satisfies readonly (keyof Person)[];

/** Copies a synchronized map into plain objects, and keeps the old copy of whatever did not change. */
function copy<T extends object>(source: Iterable<[string, any]>, before: Record<string, T>, fields: readonly (keyof T)[]) {
  const next: Record<string, T> = {};
  let changed = false;
  let count = 0;
  for (const [id, item] of source) {
    count++;
    const old = before[id];
    if (old && fields.every((f) => old[f] === item[f])) next[id] = old;
    else {
      next[id] = Object.fromEntries(fields.map((f) => [f, item[f]])) as T;
      changed = true;
    }
  }
  return changed || count !== Object.keys(before).length ? next : before;
}

export async function connect(entry: Entry, handlers: Handlers): Promise<void> {
  const client = new Client(location.origin);
  const joined: Room = await client.joinOrCreate("office", { workspaceId: entry.workspace.id, ticket: entry.ticket });
  room = joined;
  // Somebody whose network fails right after entering also deserves to come back.
  joined.reconnection.minUptime = 0;
  resetOffice({ entry, link: "on", meId: entry.me.id, settings: entry.workspace.settings });

  joined.onStateChange((state: any) => {
    const now = useOffice.getState();
    const next: Partial<Office> = {
      people: copy<Person>(state.players, now.people, FIELDS),
      locks: copy(state.locks, now.locks, ["group", "by", "auto"]),
      desks: copy(state.desks, now.desks, ["owner", "name"]),
      announcer: state.announcer,
    };
    const { guestAccess, autoLockDesks, teamAreasAsRooms, announcements } = state;
    const s = now.settings;
    if (
      s.guestAccess !== guestAccess ||
      s.autoLockDesks !== autoLockDesks ||
      s.teamAreasAsRooms !== teamAreasAsRooms ||
      s.announcements !== announcements
    )
      next.settings = { guestAccess, autoLockDesks, teamAreasAsRooms, announcements };
    // A room that is no longer locked needs no permission.
    if (now.admitted.length && next.locks !== now.locks)
      next.admitted = now.admitted.filter((group) => next.locks?.[group] !== undefined);
    useOffice.setState(next);
  });
  for (const type of Object.keys(handlers) as (keyof Handlers)[]) joined.onMessage(type, handlers[type] as never);

  joined.onDrop(() => useOffice.setState({ link: "reconnecting" }));
  joined.onReconnect(() => useOffice.setState({ link: "on" }));
  joined.onLeave((code) => {
    if (room !== joined) return;
    room = undefined;
    useOffice.setState({ link: "off", left: LEFT[code] ?? "lost" });
  });
}

export function send<K extends keyof ClientMessages>(type: K, message: ClientMessages[K]) {
  if (useOffice.getState().link === "on") room?.send(type, message);
}

export function disconnect() {
  const leaving = room;
  room = undefined;
  void leaving?.leave();
}
