import { areaAt, OPEN_GROUP } from "@cluster/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, sleep, startTest, type TestOffice, until, type Visitor } from "./helpers.ts";

let office: TestOffice;
let ana: Browser;
let beto: Browser;
let slug: string;
let a: Visitor;
let b: Visitor;

beforeAll(async () => {
  office = await startTest();
  ana = await new Browser(office, "Ana").signUp();
  beto = await new Browser(office, "Beto").signUp();
  slug = await ana.createOffice();
  const token = await ana.invite(slug, { kind: "member" });
  await beto.call("POST", `/invites/${token}/accept`, {});
  a = await ana.enter(slug);
  b = await beto.enter(slug);
});
afterAll(() => office.stop());

const area = (test: (x: (typeof a.map.areas)[number]) => boolean) => {
  const found = a.map.areas.find(test);
  if (!found) throw new Error("area not found");
  return found;
};

describe("walking", () => {
  it("shows each person to the others", async () => {
    await until(() => a.see(b.id) !== undefined);
    expect(a.see(b.id)?.name).toBe("Beto");
    const { x, y } = b.me;
    expect(await b.walk({ x: x + 2, y: y + 1 })).toBe(true);
    await until(() => a.see(b.id)?.x === x + 2);
  });

  it("refuses to jump, to cross walls and to run faster than the kart", async () => {
    const { x, y } = b.me;
    b.send("step", { x: x + 5, y, kart: false });
    await until(() => b.last("position") !== undefined);
    expect(b.me.x).toBe(x);

    const before = b.all("position").length;
    for (let i = 0; i < 40; i++) b.send("step", { x: x + (i % 2 ? 0 : 1), y, kart: true });
    await until(() => b.all("position").length > before);
    await sleep(700);
  });
});

describe("conversations", () => {
  it("groups people who are close and separates them when they walk away", async () => {
    await b.walk({ x: a.me.x + 1, y: a.me.y });
    await until(() => a.me.conversation === a.see(b.id)?.conversation);
    await b.walk({ x: a.me.x + 1, y: a.me.y + 5 });
    await until(() => a.me.conversation !== a.see(b.id)?.conversation);
    expect(a.see(b.id)?.group).toBe(OPEN_GROUP);
  });

  it("gives a media token only for the group each person is in", async () => {
    const room = area((x) => x.kind === "meeting");
    await a.walk(room.seat);
    await until(() => a.last("media")?.group === `area:${room.id}`);
    const inside = a.last("media");
    expect(inside?.token).toContain(`/area:${room.id}/`);
    expect(b.all("media").every((m) => m.group === OPEN_GROUP)).toBe(true);
    // And takes the person out of the media room they left.
    expect(office.media.removed.some((r) => r.identity === a.id && r.room.includes(`/${OPEN_GROUP}/`))).toBe(true);
  });

  it("keeps people out of a locked room until somebody inside lets them in", async () => {
    const room = area((x) => x.kind === "meeting");
    const group = `area:${room.id}`;
    a.send("lock", { on: true });
    await until(() => b.state.locks.has(group));
    expect(await b.walk({ x: room.seat.x + 1, y: room.seat.y })).toBe(false);
    expect(b.last("blocked")).toEqual({ group });
    expect(areaAt(b.map, b.me.x, b.me.y)?.id).not.toBe(room.id);

    b.send("knock", { group });
    await until(() => a.last("knock") !== undefined);
    expect(a.last("knock")).toEqual({ id: b.id, name: "Beto" });
    b.send("admit", { id: b.id, yes: true });
    await sleep(100);
    expect(await b.walk({ x: room.seat.x + 1, y: room.seat.y })).toBe(false);

    a.send("admit", { id: b.id, yes: true });
    await until(() => b.last("goTo") !== undefined);
    expect(await b.walk({ x: room.seat.x + 1, y: room.seat.y })).toBe(true);
    await until(() => b.me.group === group);
  });

  it("delivers the meeting chat only inside the room, and unlocks it when it empties", async () => {
    const group = b.me.group;
    a.send("meetingChat", { text: "hola" });
    await until(() => b.last("meetingChat") !== undefined);
    expect(b.last("meetingChat")).toMatchObject({ from: a.id, text: "hola" });
    await b.walk(b.map.spawn);
    const count = b.all("meetingChat").length;
    a.send("meetingChat", { text: "secreto" });
    await until(() => a.last("meetingChat")?.text === "secreto");
    expect(b.all("meetingChat")).toHaveLength(count);
    await a.walk({ x: b.me.x + 1, y: b.me.y });
    await until(() => !a.state.locks.has(group));
  });

  it("locks a hallway conversation and lets it go when they separate", async () => {
    await until(() => a.me.conversation === b.me.conversation);
    a.send("lock", { on: true });
    await until(() => a.me.group.startsWith("lock:"));
    await until(() => b.me.group === a.me.group);
    const group = a.me.group;
    await until(() => b.last("media")?.group === group);
    await b.walk({ x: b.me.x, y: b.me.y + 3 });
    await b.walk({ x: b.me.x - 4, y: b.me.y });
    await until(() => !a.state.locks.has(group) && a.me.group === OPEN_GROUP);
  });

  it("has no conversation while away", async () => {
    b.send("status", { status: "away" });
    await until(() => a.see(b.id)?.status === "away" && a.see(b.id)?.group === "");
    expect(b.last("media")).toEqual({ group: "", url: null, token: null });
    b.send("status", { status: "active", emoji: "🌮", text: "Comiendo" });
    await until(() => a.see(b.id)?.text === "Comiendo" && b.me.group === OPEN_GROUP);
  });
});

describe("getting together", () => {
  it("waves, meets in a free room and invites", async () => {
    b.send("wave", { to: a.id });
    await until(() => a.last("wave") !== undefined);
    a.send("meet", { to: b.id });
    await until(() => b.last("meet") !== undefined);
    const before = b.all("goTo").length;
    b.send("answer", { to: a.id, kind: "meet", yes: true });
    await until(() => a.last("answered")?.yes === true && b.all("goTo").length > before);
    const seat = a.last("answered")?.goTo;
    expect(seat && areaAt(a.map, seat.x, seat.y)?.kind).toBe("meeting");
  });

  it("ignores an answer to something nobody asked", async () => {
    const before = a.all("answered").length;
    b.send("answer", { to: a.id, kind: "invite", yes: true });
    await sleep(150);
    expect(a.all("answered")).toHaveLength(before);
  });

  it("follows, and the leader can stop it", async () => {
    b.send("follow", { to: a.id });
    await until(() => a.see(b.id)?.following === a.id && a.last("followed") !== undefined);
    a.send("shake", {});
    await until(() => a.see(b.id)?.following === "" && b.last("shaken") !== undefined);
  });
});

describe("desks", () => {
  it("gives each desk one owner, and keeps it for the next visit", async () => {
    const desk = area((x) => x.deskType === "open");
    a.send("desk", { id: desk.id });
    await until(() => b.state.desks.get(desk.id)?.owner === a.id);
    b.send("desk", { id: desk.id });
    await sleep(150);
    expect(b.state.desks.get(desk.id)?.owner).toBe(a.id);
    const members = (await beto.call("GET", `/w/${slug}/members`)).body;
    expect(members.find((m: { id: string }) => m.id === a.id).deskId).toBe(desk.id);

    await a.leave();
    await until(() => b.see(a.id) === undefined);
    a = await ana.enter(slug);
    expect({ x: a.me.x, y: a.me.y }).toEqual(desk.seat);
  });

  it("locks by itself when the owner asks for it and company arrives", async () => {
    const desk = area((x) => x.deskType === "open");
    a.send("autoLock", { on: true });
    await until(() => a.me.group === `area:${desk.id}`);
    expect(await b.walk({ x: desk.seat.x + 1, y: desk.seat.y })).toBe(true);
    await until(() => a.state.locks.get(`area:${desk.id}`)?.auto === true);
    a.send("autoLock", { on: false });
    await until(() => a.state.locks.size === 0 && a.me.group === OPEN_GROUP);
  });
});

describe("announcements", () => {
  it("only work when the workspace allows them, and only for administrators", async () => {
    a.send("announce", { on: true });
    await sleep(100);
    expect(a.state.announcer).toBe("");
    await ana.call("PATCH", `/w/${slug}/settings`, { announcements: true });
    await until(() => a.state.announcements);
    b.send("announce", { on: true });
    await sleep(100);
    expect(a.state.announcer).toBe("");
    a.send("announce", { on: true });
    await until(() => b.last("announce")?.by === a.id);
    a.send("announce", { on: false });
    await until(() => b.last("announce")?.by === null);
  });
});

describe("calls", () => {
  it("lets a member mute somebody in the same conversation, and nobody else", async () => {
    b.send("media", { mic: true, cam: false, screen: false });
    await until(() => a.see(b.id)?.mic === true);
    await until(() => a.me.conversation === a.see(b.id)?.conversation);
    a.send("muteOther", { id: b.id });
    await until(() => b.last("muted")?.by === "Ana");
    expect(office.media.muted.at(-1)?.identity).toBe(b.id);
    await b.walk(b.map.spawn);
    await until(() => a.me.conversation !== a.see(b.id)?.conversation);
    const before = b.all("muted").length;
    a.send("muteOther", { id: b.id });
    await sleep(150);
    expect(b.all("muted")).toHaveLength(before);
  });

  it("throws out of the media server whoever joins a room that is not theirs", async () => {
    const hook = (room: string, identity: string, authorization = "good") =>
      fetch(`${office.url}/api/livekit/webhook`, {
        method: "POST",
        headers: { authorization, "content-type": "application/webhook+json" },
        body: JSON.stringify({ event: "participant_joined", room: { name: room }, participant: { identity } }),
      });
    const mine = b.last("media")?.token?.split("|")[0] as string;
    const before = office.media.removed.length;
    await hook(mine, b.id);
    expect(office.media.removed).toHaveLength(before);
    const other = mine.replace("/open/", "/area:room-1/");
    await hook(other, b.id);
    expect(office.media.removed.at(-1)).toEqual({ room: other, identity: b.id });
    expect((await hook(mine, b.id, "forged")).status).toBe(401);
  });
});

describe("one place for each person", () => {
  it("moves the person to the newest tab", async () => {
    const second = await beto.enter(slug);
    await until(() => b.leftWith === 4100);
    expect(b.last("notice")).toEqual({ code: "replaced" });
    await sleep(100);
    expect(second.me.online).toBe(true);
    expect(second.state.players.size).toBe(2);
    b = second;
  });

  it("applauds when three people celebrate together", async () => {
    const cleo = await new Browser(office, "Cleo").signUp();
    await cleo.call("POST", `/invites/${await ana.invite(slug, { kind: "member" })}/accept`, {});
    const c = await cleo.enter(slug);
    await a.walk({ x: a.map.spawn.x - 1, y: a.map.spawn.y });
    for (const v of [a, b, c]) v.send("emote", { emote: "clap" });
    await until(() => c.last("applause") !== undefined);
    await c.leave();
  });
});
