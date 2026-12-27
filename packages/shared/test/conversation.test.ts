import { describe, expect, it } from "vitest";
import {
  avatarFor,
  avatarSchema,
  can,
  clientMessages,
  DEFAULT_HEARING,
  type GroupOptions,
  generateOffice,
  groupOf,
  type Listener,
  OPEN_GROUP,
  openConversations,
  volumeOf,
} from "../src/index.ts";

const map = generateOffice({ layout: "hybrid", size: "medium", theme: "costa" });
const none: GroupOptions = { teamAreasAsRooms: false, privateDesks: new Set(), floorLocks: [] };
const area = (test: (a: (typeof map.areas)[number]) => boolean) => {
  const found = map.areas.find(test);
  if (!found) throw new Error("area not found");
  return found;
};
const room = area((a) => a.kind === "meeting");
const openDesk = area((a) => a.deskType === "open");
const privateDesk = area((a) => a.deskType === "private");

describe("groupOf", () => {
  it("isolates meeting rooms and private desks", () => {
    expect(groupOf(map, { id: "a", ...room.seat }, none)).toBe(`area:${room.id}`);
    expect(groupOf(map, { id: "a", ...privateDesk.seat }, none)).toBe(`area:${privateDesk.id}`);
  });
  it("keeps hallways and open desks in the open group", () => {
    expect(groupOf(map, { id: "a", ...map.spawn }, none)).toBe(OPEN_GROUP);
    expect(groupOf(map, { id: "a", ...openDesk.seat }, none)).toBe(OPEN_GROUP);
  });
  it("isolates an open desk when its owner or the workspace asks for it", () => {
    const o = { ...none, privateDesks: new Set([openDesk.id]) };
    expect(groupOf(map, { id: "a", ...openDesk.seat }, o)).toBe(`area:${openDesk.id}`);
  });
  it("turns team areas into rooms only when the workspace asks for it", () => {
    const team = area((a) => a.kind === "team");
    expect(groupOf(map, { id: "a", ...openDesk.seat }, { ...none, teamAreasAsRooms: true })).toBe(`area:${team.id}`);
  });
  it("keeps the members of a floor lock together and leaves away people out", () => {
    const o = { ...none, floorLocks: [{ id: "x", members: new Set(["a"]) }] };
    expect(groupOf(map, { id: "a", ...map.spawn }, o)).toBe("lock:x");
    expect(groupOf(map, { id: "b", ...map.spawn }, o)).toBe(OPEN_GROUP);
    expect(groupOf(map, { id: "a", ...map.spawn, away: true }, o)).toBe("");
  });
});

describe("openConversations", () => {
  it("joins chains of people and separates the rest", () => {
    const c = openConversations([
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 2, y: 0 },
      { id: "c", x: 4, y: 0 },
      { id: "d", x: 9, y: 0 },
    ]);
    expect(c.get("a")).toBe(c.get("c"));
    expect(c.get("d")).not.toBe(c.get("a"));
  });
});

describe("volumeOf", () => {
  const me: Listener = { x: 0, y: 0, group: OPEN_GROUP, conversation: "1", hearing: DEFAULT_HEARING, quiet: false, busy: false };
  const other = (x: number, conversation = "2", group = OPEN_GROUP) => ({ x, y: 0, conversation, group });

  it("never crosses groups", () => {
    expect(volumeOf(me, other(1, "1", "area:room-1"))).toBe(0);
    expect(volumeOf({ ...me, group: "" }, other(1, "1", ""))).toBe(0);
  });
  it("is full inside the conversation and fades with distance outside it", () => {
    expect(volumeOf(me, other(4, "1"))).toBe(1);
    const near = volumeOf(me, other(3));
    const far = volumeOf(me, other(5));
    expect(near).toBeGreaterThan(far);
    expect(near).toBeLessThanOrEqual(0.6);
    expect(volumeOf(me, other(DEFAULT_HEARING))).toBe(0);
  });
  it("silences overheard people when busy, when hearing is off and in quiet mode", () => {
    expect(volumeOf({ ...me, busy: true }, other(3))).toBe(0);
    expect(volumeOf({ ...me, busy: true }, other(2, "1"))).toBe(1);
    expect(volumeOf({ ...me, hearing: 0 }, other(3))).toBe(0);
    expect(volumeOf({ ...me, quiet: true }, other(2, "1"))).toBe(0);
    expect(volumeOf({ ...me, quiet: true }, other(1, "1"))).toBe(1);
  });
});

describe("permissions and messages", () => {
  it("limits guests", () => {
    for (const action of ["desk.claim", "call.muteOthers", "guests.approve", "members.invite", "announce"] as const)
      expect(can("guest", action)).toBe(false);
    expect(can("member", "members.manage")).toBe(false);
    expect(can("admin", "members.manage")).toBe(true);
  });
  it("rejects messages with the wrong shape", () => {
    expect(clientMessages.step.safeParse({ x: 1.5, y: 0, kart: false }).success).toBe(false);
    expect(clientMessages.nearby.safeParse({ text: "   " }).success).toBe(false);
    expect(clientMessages.nearby.safeParse({ text: "x".repeat(1001) }).success).toBe(false);
  });
  it("gives everybody a valid and stable avatar", () => {
    for (let i = 0; i < 200; i++) expect(avatarSchema.safeParse(avatarFor(`user-${i}`)).success).toBe(true);
    expect(avatarFor("x")).toEqual(avatarFor("x"));
  });
});
