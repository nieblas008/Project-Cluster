import { type SchemaType, schema, t } from "@colyseus/schema";

/** What everybody in the office can see. Anything private (chat, tokens, requests) travels as a message instead. */
export const Player = schema(
  {
    id: t.string(),
    name: t.string(),
    role: t.string(),
    avatar: t.string(),
    x: t.int16(),
    y: t.int16(),
    kart: t.boolean(),
    status: t.string(),
    emoji: t.string(),
    text: t.string(),
    group: t.string(),
    conversation: t.string(),
    mic: t.boolean(),
    cam: t.boolean(),
    screen: t.boolean(),
    hand: t.boolean(),
    following: t.string(),
    autoLock: t.boolean(),
    online: t.boolean(),
  },
  "Player",
);
export type Player = SchemaType<typeof Player>;

export const Lock = schema({ group: t.string(), by: t.string(), auto: t.boolean() }, "Lock");
export type Lock = SchemaType<typeof Lock>;

export const Desk = schema({ owner: t.string(), name: t.string() }, "Desk");
export type Desk = SchemaType<typeof Desk>;

export const OfficeState = schema(
  {
    players: t.map(Player),
    locks: t.map(Lock),
    desks: t.map(Desk),
    guestAccess: t.string(),
    autoLockDesks: t.boolean(),
    teamAreasAsRooms: t.boolean(),
    announcements: t.boolean(),
    announcer: t.string(),
  },
  "OfficeState",
);
export type OfficeState = SchemaType<typeof OfficeState>;
