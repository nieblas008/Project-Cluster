import { areaAt, distance, type OfficeMap, type Point, teamAt } from "./map.ts";

/**
 * Who talks to whom. This module is pure on purpose: the server uses it to decide which media room each person
 * may enter, and the browser uses it to set volumes. Both have to agree.
 */

/** Two people closer than this on the open floor are in the same conversation. */
export const TALK_RADIUS = 2.5;
/** In quiet mode only the people one tile away count. */
export const QUIET_RADIUS = 1.5;
export const DEFAULT_HEARING = 6;
export const MAX_HEARING = 10;

export const OPEN_GROUP = "open";

export type Speaker = Point & { id: string; away?: boolean };

/** A private group on the open floor, made by locking a hallway or open desk conversation. */
export type FloorLock = { id: string; members: ReadonlySet<string> };

export type GroupOptions = {
  teamAreasAsRooms: boolean;
  /** Open desks whose conversations are private, because of the owner or the workspace. */
  privateDesks: ReadonlySet<string>;
  floorLocks: readonly FloorLock[];
};

/**
 * The media group of a person. People in different groups never share a media room, so a group is a privacy
 * boundary. Inside the open group, distance decides.
 */
export function groupOf(map: OfficeMap, p: Speaker, o: GroupOptions): string {
  if (p.away) return "";
  const lock = o.floorLocks.find((l) => l.members.has(p.id));
  if (lock) return `lock:${lock.id}`;
  const area = areaAt(map, p.x, p.y);
  if (area?.kind === "meeting") return `area:${area.id}`;
  if (area?.kind === "desk" && (area.deskType === "private" || o.privateDesks.has(area.id))) return `area:${area.id}`;
  if (o.teamAreasAsRooms) {
    const team = teamAt(map, p.x, p.y);
    if (team) return `area:${team.id}`;
  }
  return OPEN_GROUP;
}

/** Splits the people of the open group into conversations: chains of people within talking distance. */
export function openConversations(people: readonly Speaker[]): Map<string, string> {
  const root = new Map(people.map((p) => [p.id, p.id]));
  const find = (id: string): string => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r) as string;
    root.set(id, r);
    return r;
  };
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i] as Speaker;
      const b = people[j] as Speaker;
      if (distance(a, b) > TALK_RADIUS) continue;
      const ra = find(a.id);
      const rb = find(b.id);
      const [first, last] = [ra, rb].sort() as [string, string];
      root.set(last, first);
    }
  }
  return new Map(people.map((p) => [p.id, find(p.id)]));
}

export type Listener = Point & {
  group: string;
  conversation: string;
  hearing: number;
  quiet: boolean;
  /** Busy people only hear their own conversation. */
  busy: boolean;
};

/** Volume from 0 to 1 at which `me` hears `other`. */
export function volumeOf(me: Listener, other: Point & { group: string; conversation: string }): number {
  if (!me.group || me.group !== other.group) return 0;
  if (me.group !== OPEN_GROUP) return 1;
  const d = distance(me, other);
  if (me.quiet) return d <= QUIET_RADIUS ? 1 : 0;
  if (me.conversation === other.conversation) return 1;
  if (me.busy || me.hearing <= TALK_RADIUS || d >= me.hearing) return 0;
  // Overheard conversations start at 60% and fade out, so they never cover your own.
  return Number((0.6 * (1 - (d - TALK_RADIUS) / (me.hearing - TALK_RADIUS))).toFixed(3));
}
