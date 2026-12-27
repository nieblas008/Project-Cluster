import {
  type Area,
  type Avatar,
  areaAt,
  buildCollision,
  CELEBRATIONS,
  type ClientMessages,
  type Collision,
  can,
  clientMessages,
  DEFAULT_HEARING,
  distance,
  type Emote,
  type GroupOptions,
  groupOf,
  isWalkable,
  KART_STEP_MS,
  type OfficeMap,
  OPEN_GROUP,
  openConversations,
  type Point,
  type Role,
  type ServerMessages,
  STEP_MS,
  TALK_RADIUS,
  type WorkspaceSettings,
} from "@cluster/shared";
import { type Client, Room, ServerError } from "@colyseus/core";
import type { Media } from "../media.ts";
import { randomToken, readTicket, type Ticket } from "../tokens.ts";
import type { Directory } from "./directory.ts";
import { Desk, Lock, OfficeState, Player } from "./state.ts";
import type { Person, Store } from "./store.ts";

export type OfficeDeps = { store: Store; media: Media | null; directory: Directory; secret: string };

/** Codes above 4000 are ours. The browser uses them to explain why it left. */
export const LEFT = { replaced: 4100, removed: 4101, deactivated: 4102, guestsOff: 4103 } as const;

const RECONNECT_SECONDS = 20;
const REQUEST_MS = 60_000;
const TICK_MS = 100;
/** Steps somebody may do at once after a network pause. */
const BURST_MS = 900;
const TOLERANCE = 0.75;

type Seat = {
  client: Client;
  credit: number;
  creditAt: number;
  cooldowns: Map<string, number>;
  goTo?: string;
};

/** A private group on the open floor. `invited` people join once they get close. */
type FloorGroup = { id: string; members: Set<string>; invited: Set<string> };

export class OfficeRoom extends Room {
  // One place for each person. A second tab of the same person takes the place of the first.
  override maxClients = 250;
  override patchRate = 50;
  override maxMessagesPerSecond = 60;
  override state = new OfficeState();

  static deps: OfficeDeps;
  #deps = (this.constructor as typeof OfficeRoom).deps;

  workspaceId = "";
  #map!: OfficeMap;
  #collision!: Collision;
  #areas = new Map<string, Area>();
  #seats = new Map<string, Seat>();
  #floorGroups = new Map<string, FloorGroup>();
  /** Who may walk into a locked area, by group. */
  #admitted = new Map<string, Set<string>>();
  /** Name of the media room of each group. It changes every time a group empties, so old tokens open nothing. */
  #mediaRooms = new Map<string, string>();
  #announceRoom = "";
  #requests = new Map<string, number>();
  #checkins = new Map<string, { host: string; done: (yes: boolean) => void }>();
  #celebrations: { id: string; at: number; x: number; y: number }[] = [];
  #dirty = false;

  // ── Life cycle ────────────────────────────────────────────────────────────

  override async onCreate(options: { workspaceId?: unknown }) {
    const id = String(options.workspaceId ?? "");
    const workspace = /^[0-9a-f-]{36}$/.test(id) ? await this.#deps.store.workspace(id) : undefined;
    if (!workspace) throw new ServerError(404, "Workspace not found");
    this.#deps.directory.add(id, this);
    this.workspaceId = id;
    this.#map = workspace.map;
    this.#collision = buildCollision(workspace.map);
    for (const area of workspace.map.areas) this.#areas.set(area.id, area);
    this.state.announcer = "";
    this.#applySettings(workspace.settings);
    for (const desk of await this.#deps.store.desks(id)) {
      if (desk.id) this.state.desks.set(desk.id, new Desk({ owner: desk.owner, name: desk.name }));
    }
    this.#listen();
    this.setSimulationInterval(() => {
      if (this.#dirty) this.#recompute();
    }, TICK_MS);
  }

  override async onAuth(_client: Client, options: { ticket?: unknown }): Promise<{ ticket: Ticket; person: Person }> {
    const ticket = readTicket(this.#deps.secret, options.ticket);
    if (!ticket || ticket.workspaceId !== this.workspaceId) throw new ServerError(401, "Invalid ticket");
    // The ticket proves who it is. Role, avatar and access come from the database, in case they just changed.
    const person = await this.#deps.store.person(this.workspaceId, ticket.id);
    if (!person) throw new ServerError(403, "No access to this office");
    if (person.role === "guest" && this.state.guestAccess === "off") throw new ServerError(403, "Guests are not allowed");
    return { ticket, person };
  }

  override onJoin(client: Client, _options: unknown, auth: { ticket: Ticket; person: Person }) {
    const { ticket, person } = auth;
    client.userData = person.id;
    const previous = this.#seats.get(person.id);
    this.#seats.set(person.id, { client, credit: BURST_MS, creditAt: Date.now(), cooldowns: new Map() });
    if (previous) {
      this.#send(previous.client, "notice", { code: "replaced" });
      previous.client.leave(LEFT.replaced);
    }

    const current = this.state.players.get(person.id);
    const start = current ?? this.#startOf(person);
    const player = new Player({
      id: person.id,
      name: person.name,
      role: person.role,
      avatar: JSON.stringify(person.avatar),
      x: start.x,
      y: start.y,
      kart: false,
      status: "active",
      emoji: current?.emoji ?? "",
      text: current?.text ?? "",
      group: "",
      conversation: "",
      mic: false,
      cam: false,
      screen: false,
      hand: false,
      following: "",
      autoLock: person.autoLock,
      online: true,
    });
    this.state.players.set(person.id, player);
    this.#send(client, "welcome", { id: person.id, media: this.#deps.media !== null, goTo: ticket.goTo });
    if (this.state.announcer) void this.#sendAnnouncement(person.id);
    this.#dirty = true;
  }

  override async onDrop(client: Client) {
    const player = this.#playerOf(client);
    if (!player) return;
    player.online = false;
    try {
      await this.allowReconnection(client, RECONNECT_SECONDS);
    } catch {
      // Did not come back in time. `onLeave` cleans up.
    }
  }

  override onReconnect(client: Client) {
    const id = client.userData as string;
    const seat = this.#seats.get(id);
    const player = this.state.players.get(id);
    if (!seat || !player) return;
    seat.client = client;
    player.online = true;
    // The media connection may have dropped too, so it gets a fresh token.
    void this.#sendMedia(player);
  }

  override onLeave(client: Client) {
    const player = this.#playerOf(client);
    if (!player) return;
    const { id } = player;
    if (this.state.announcer === id) this.#stopAnnouncement();
    this.#leaveMedia(id, player.group);
    this.state.players.delete(id);
    this.#seats.delete(id);
    for (const other of this.state.players.values()) if (other.following === id) other.following = "";
    for (const admitted of this.#admitted.values()) admitted.delete(id);
    for (const [key, checkin] of this.#checkins) {
      if (checkin.host !== id) continue;
      this.#checkins.delete(key);
      checkin.done(false);
    }
    this.#recompute();
  }

  override onDispose() {
    for (const checkin of this.#checkins.values()) checkin.done(false);
    if (this.workspaceId) this.#deps.directory.remove(this.workspaceId, this);
  }

  // ── Used by the API ───────────────────────────────────────────────────────

  /** People a guest can ask to let them in. */
  hosts(): { id: string; name: string }[] {
    return [...this.state.players.values()]
      .filter((p) => p.online && p.status !== "away" && can(p.role as Role, "guests.approve"))
      .map((p) => ({ id: p.id, name: p.name }));
  }

  /** Asks a member to let a guest in. Resolves to where the guest should go, or null when they were not admitted. */
  askCheckin(key: string, name: string, host: string): Promise<{ goTo: string } | null> {
    const player = this.state.players.get(host);
    if (!player || !this.hosts().some((h) => h.id === host)) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.#checkins.set(key, { host, done: (yes) => resolve(yes ? { goTo: `person:${host}` } : null) });
      this.#sendTo(host, "checkin", { id: key, name });
    });
  }
  cancelCheckin(key: string) {
    this.#checkins.delete(key);
  }

  updateSettings(settings: WorkspaceSettings) {
    const hadGuests = this.state.guestAccess !== "off";
    this.#applySettings(settings);
    if (hadGuests && settings.guestAccess === "off") {
      for (const p of [...this.state.players.values()]) if (p.role === "guest") this.#expel(p.id, "guestsOff");
    }
    if (!settings.announcements && this.state.announcer) this.#stopAnnouncement();
    this.#dirty = true;
  }

  updateMember(id: string, change: { role?: Role; active?: boolean }) {
    const player = this.state.players.get(id);
    if (change.active === false) {
      this.#freeDeskOf(id);
      if (player) this.#expel(id, "deactivated");
      return;
    }
    if (player && change.role) {
      player.role = change.role;
      if (this.state.announcer === id && !can(change.role, "announce")) this.#stopAnnouncement();
    }
  }

  /** LiveKit asks this through its webhook, so that a token that leaked or outlived its group is useless. */
  mayStayInMedia(room: string, id: string): boolean {
    if (room === this.#announceRoom) return this.state.players.has(id);
    const group = this.state.players.get(id)?.group;
    return Boolean(group) && this.#mediaRooms.get(group as string) === room;
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  #listen() {
    const on = <K extends keyof ClientMessages>(
      type: K,
      handler: (player: Player, message: ClientMessages[K], client: Client) => unknown,
    ) => {
      this.onMessage(type, clientMessages[type] as never, (client: Client, message: ClientMessages[K]) => {
        const player = this.#playerOf(client);
        return player ? handler(player, message, client) : undefined;
      });
    };

    on("step", (p, m) => this.#step(p, m));
    on("status", (p, m) => this.#setStatus(p, m));
    on("media", (p, m) => {
      p.mic = m.mic;
      p.cam = m.cam;
      p.screen = m.screen;
    });
    on("mediaAgain", (p) => {
      if (this.#cool(p, "mediaAgain", 3000)) return this.#sendMedia(p);
    });
    on("avatar", (p, avatar) => this.#setAvatar(p, avatar));
    on("hand", (p, m) => {
      p.hand = m.up;
    });
    on("emote", (p, m) => this.#emote(p, m.emote));

    on("wave", (p, m) => {
      if (this.#cool(p, `wave:${m.to}`, 2000)) this.#sendTo(m.to, "wave", { from: p.id, name: p.name });
    });
    on("meet", (p, m) => this.#request(p, "meet", m.to));
    on("invite", (p, m) => this.#request(p, "invite", m.to));
    on("answer", (p, m) => this.#answer(p, m));
    on("follow", (p, m) => {
      const target = m.to ? this.state.players.get(m.to) : undefined;
      p.following = target && target.id !== p.id ? target.id : "";
      if (p.following && this.#cool(p, "follow", 1000)) this.#sendTo(p.following, "followed", { from: p.id, name: p.name });
    });
    on("shake", (p) => {
      for (const other of this.state.players.values()) {
        if (other.following !== p.id) continue;
        other.following = "";
        this.#sendTo(other.id, "shaken", { name: p.name });
      }
    });

    on("nearby", (p, m) => {
      if (!this.#cool(p, "chat", 250)) return;
      const line = this.#line(p, m.text);
      for (const other of this.state.players.values()) {
        if (other.group === p.group && (p.group !== OPEN_GROUP || distance(p, other) <= DEFAULT_HEARING))
          this.#sendTo(other.id, "nearby", line);
      }
    });
    on("meetingChat", (p, m) => {
      if (!p.conversation || !this.#cool(p, "chat", 250)) return;
      const line = this.#line(p, m.text);
      for (const other of this.state.players.values())
        if (other.conversation === p.conversation) this.#sendTo(other.id, "meetingChat", line);
    });

    on("lock", (p, m) => (m.on ? this.#lock(p) : this.#unlock(p)));
    on("knock", (p, m) => {
      if (!this.state.locks.has(m.group) || p.group === m.group || !this.#cool(p, "knock", 3000)) return;
      for (const other of this.state.players.values())
        if (other.group === m.group) this.#sendTo(other.id, "knock", { id: p.id, name: p.name });
    });
    on("admit", (p, m) => this.#admit(p, m));

    on("desk", (p, m) => this.#claimDesk(p, m.id));
    on("autoLock", async (p, m) => {
      if (!can(p.role as Role, "desk.claim")) return;
      p.autoLock = m.on;
      this.#dirty = true;
      await this.#deps.store.saveAutoLock(this.workspaceId, p.id, m.on);
    });

    on("muteOther", (p, m) => {
      const other = this.state.players.get(m.id);
      if (!other || !can(p.role as Role, "call.muteOthers") || !this.#together(p, other)) return;
      other.mic = false;
      this.#sendTo(other.id, "muted", { by: p.name });
      const room = this.#mediaRooms.get(other.group);
      if (room) void this.#deps.media?.muteMic(room, other.id);
    });
    on("removeGuest", async (p, m) => {
      const guest = this.state.players.get(m.id);
      if (guest?.role !== "guest" || !can(p.role as Role, "guests.remove")) return;
      await this.#deps.store.revokeGuest(this.workspaceId, guest.id);
      this.#expel(guest.id, "removed");
    });
    on("inviteGuestAsMember", async (p, m) => {
      const guest = this.state.players.get(m.id);
      if (guest?.role !== "guest" || !can(p.role as Role, "members.manage")) return;
      this.#sendTo(guest.id, "memberInvite", { token: await this.#deps.store.singleUseInvite(this.workspaceId, p.id) });
    });
    on("announce", (p, m) => {
      if (!m.on) {
        if (this.state.announcer === p.id) this.#stopAnnouncement();
        return;
      }
      if (this.state.announcer || !this.state.announcements || !can(p.role as Role, "announce")) return;
      this.state.announcer = p.id;
      this.#announceRoom = `${this.workspaceId}/announce/${randomToken(6)}`;
      for (const id of this.#seats.keys()) void this.#sendAnnouncement(id);
    });
    on("checkin", (p, m) => {
      const checkin = this.#checkins.get(m.id);
      if (checkin?.host !== p.id || !can(p.role as Role, "guests.approve")) return;
      this.#checkins.delete(m.id);
      checkin.done(m.yes);
    });
  }

  // ── Movement ──────────────────────────────────────────────────────────────

  #step(p: Player, to: ClientMessages["step"]) {
    const seat = this.#seats.get(p.id) as Seat;
    const now = Date.now();
    seat.credit = Math.min(BURST_MS, seat.credit + (now - seat.creditAt));
    seat.creditAt = now;
    const cost = (to.kart ? KART_STEP_MS : STEP_MS) * TOLERANCE;
    const oneTile = Math.abs(to.x - p.x) + Math.abs(to.y - p.y) === 1;
    if (!oneTile || p.status === "away" || seat.credit < cost || !isWalkable(this.#collision, to.x, to.y)) {
      this.#send(seat.client, "position", { x: p.x, y: p.y });
      return;
    }
    const group = groupOf(this.#map, { id: p.id, x: to.x, y: to.y }, this.#groupOptions());
    if (group !== p.group && this.state.locks.has(group) && !this.#admitted.get(group)?.has(p.id)) {
      this.#send(seat.client, "position", { x: p.x, y: p.y });
      this.#send(seat.client, "blocked", { group });
      return;
    }
    seat.credit -= cost;
    p.x = to.x;
    p.y = to.y;
    p.kart = to.kart;
    // Entering or leaving a private group takes effect now, before anybody else hears or says something.
    if (group !== p.group) this.#recompute();
    else this.#dirty = true;
  }

  #startOf(person: Person): Point {
    const desk = person.deskId ? this.#areas.get(person.deskId) : undefined;
    const lock = desk && this.state.locks.has(`area:${desk.id}`);
    return desk && !lock ? desk.seat : this.#freeSpawn();
  }

  /** The free spot closest to the entrance, so that people who arrive together do not stand on each other. */
  #freeSpawn(): Point {
    const { spawn } = this.#map;
    const taken = new Set([...this.state.players.values()].map((p) => `${p.x},${p.y}`));
    const area = areaAt(this.#map, spawn.x, spawn.y);
    const spots: Point[] = [];
    for (let y = spawn.y - 6; y <= spawn.y + 6; y++) {
      for (let x = spawn.x - 6; x <= spawn.x + 6; x++) {
        const free = isWalkable(this.#collision, x, y) && !taken.has(`${x},${y}`);
        if (free && areaAt(this.#map, x, y) === area) spots.push({ x, y });
      }
    }
    // Side by side before one above the other, where names would cover faces.
    const far = (p: Point) => Math.hypot(p.x - spawn.x, 1.6 * (p.y - spawn.y));
    return spots.sort((a, b) => far(a) - far(b))[0] ?? spawn;
  }

  // ── Groups, locks and media ───────────────────────────────────────────────

  #groupOptions(): GroupOptions {
    const privateDesks = new Set<string>();
    for (const [id, desk] of this.state.desks) {
      if (this.state.autoLockDesks || this.state.players.get(desk.owner)?.autoLock) privateDesks.add(id);
    }
    return { teamAreasAsRooms: this.state.teamAreasAsRooms, privateDesks, floorLocks: [...this.#floorGroups.values()] };
  }

  #recompute() {
    this.#dirty = false;
    const players = [...this.state.players.values()];
    this.#updateFloorGroups(players);
    const options = this.#groupOptions();
    const before = new Map<string, string>();
    for (const p of players) {
      const group = groupOf(this.#map, { id: p.id, x: p.x, y: p.y, away: p.status === "away" }, options);
      if (group === p.group) continue;
      before.set(p.id, p.group);
      p.group = group;
      p.hand = false;
    }
    const open = openConversations(players.filter((p) => p.group === OPEN_GROUP));
    for (const p of players) p.conversation = p.group === OPEN_GROUP ? `open:${open.get(p.id)}` : p.group;
    this.#updateLocks(players, options);
    for (const [id, group] of before) {
      const player = this.state.players.get(id);
      this.#leaveMedia(id, group);
      if (player) void this.#sendMedia(player);
    }
    this.#forgetEmptyGroups();
  }

  /** People who walk away from a locked hallway conversation leave it, and invited people join when they arrive. */
  #updateFloorGroups(players: Player[]) {
    const byId = new Map(players.map((p) => [p.id, p]));
    const isolated = (p: Player) => {
      const area = areaAt(this.#map, p.x, p.y);
      return area?.kind === "meeting" || area?.deskType === "private";
    };
    for (const g of this.#floorGroups.values()) {
      const near = (p: Player, reach: number) =>
        [...g.members].some((id) => id !== p.id && byId.has(id) && distance(byId.get(id) as Player, p) <= reach);
      for (const id of [...g.members]) {
        const p = byId.get(id);
        if (!p || p.status === "away" || isolated(p) || !near(p, TALK_RADIUS + 1.5)) g.members.delete(id);
      }
      for (const id of [...g.invited]) {
        const p = byId.get(id);
        if (!p) g.invited.delete(id);
        else if (!isolated(p) && near(p, TALK_RADIUS)) {
          g.invited.delete(id);
          g.members.add(id);
        }
      }
      if (g.members.size < 2) {
        this.#floorGroups.delete(g.id);
        this.state.locks.delete(`lock:${g.id}`);
      }
    }
  }

  #updateLocks(players: Player[], options: GroupOptions) {
    const size = new Map<string, number>();
    for (const p of players) if (p.group) size.set(p.group, (size.get(p.group) ?? 0) + 1);
    for (const [group, lock] of [...this.state.locks]) {
      if (!size.get(group) || (lock.auto && (size.get(group) as number) < 2)) {
        this.state.locks.delete(group);
        this.#admitted.delete(group);
      }
    }
    // Desks that lock by themselves do it when the second person sits down.
    for (const desk of options.privateDesks) {
      const group = `area:${desk}`;
      if (this.#areas.get(desk)?.deskType !== "open" || (size.get(group) ?? 0) < 2 || this.state.locks.has(group)) continue;
      this.state.locks.set(group, new Lock({ group, by: this.state.desks.get(desk)?.owner ?? "", auto: true }));
    }
  }

  #lock(p: Player) {
    if (!p.group || this.state.locks.has(p.group)) return;
    if (p.group !== OPEN_GROUP) {
      this.state.locks.set(p.group, new Lock({ group: p.group, by: p.id, auto: false }));
      return;
    }
    this.#recompute();
    const members = new Set([...this.state.players.values()].filter((o) => o.conversation === p.conversation).map((o) => o.id));
    if (members.size < 2) return;
    const id = randomToken(6);
    this.#floorGroups.set(id, { id, members, invited: new Set() });
    this.state.locks.set(`lock:${id}`, new Lock({ group: `lock:${id}`, by: p.id, auto: false }));
    this.#recompute();
  }

  #unlock(p: Player) {
    if (!this.state.locks.has(p.group)) return;
    this.state.locks.delete(p.group);
    this.#admitted.delete(p.group);
    if (p.group.startsWith("lock:")) this.#floorGroups.delete(p.group.slice("lock:".length));
    this.#recompute();
  }

  #admit(p: Player, m: ClientMessages["admit"]) {
    const other = this.state.players.get(m.id);
    if (!other || !this.state.locks.has(p.group) || other.group === p.group) return;
    if (m.yes) {
      const floor = this.#floorGroups.get(p.group.slice("lock:".length));
      if (floor && p.group.startsWith("lock:")) floor.invited.add(other.id);
      else {
        const admitted = this.#admitted.get(p.group) ?? new Set();
        this.#admitted.set(p.group, admitted.add(other.id));
      }
      this.#dirty = true;
    }
    this.#sendTo(other.id, "admitted", { group: p.group, yes: m.yes });
    if (m.yes) this.#sendTo(other.id, "goTo", { x: p.x, y: p.y });
  }

  async #sendMedia(p: Player) {
    const { media } = this.#deps;
    if (!media) return;
    const { id, group, name } = p;
    if (!group) {
      this.#sendTo(id, "media", { group, url: null, token: null });
      return;
    }
    let room = this.#mediaRooms.get(group);
    if (!room) {
      room = `${this.workspaceId}/${group}/${randomToken(6)}`;
      this.#mediaRooms.set(group, room);
    }
    const token = await media.token(room, id, name);
    // They may have walked on while the token was being signed.
    if (this.state.players.get(id)?.group === group) this.#sendTo(id, "media", { group, url: media.url, token });
  }

  #leaveMedia(id: string, group: string) {
    const room = this.#mediaRooms.get(group);
    if (room) void this.#deps.media?.remove(room, id);
  }

  #forgetEmptyGroups() {
    const used = new Set([...this.state.players.values()].map((p) => p.group));
    for (const [group, room] of this.#mediaRooms) {
      if (used.has(group)) continue;
      this.#mediaRooms.delete(group);
      void this.#deps.media?.close(room);
    }
  }

  async #sendAnnouncement(id: string) {
    const { media } = this.#deps;
    const room = this.#announceRoom;
    const announcer = this.state.players.get(this.state.announcer);
    const player = this.state.players.get(id);
    if (!media || !announcer || !player) return;
    // Only the announcer may speak in this room. Everybody else just listens.
    const token = await media.token(room, id, player.name, id === announcer.id);
    if (this.#announceRoom === room)
      this.#sendTo(id, "announce", { by: announcer.id, name: announcer.name, url: media.url, token });
  }

  #stopAnnouncement() {
    const room = this.#announceRoom;
    this.state.announcer = "";
    this.#announceRoom = "";
    for (const id of this.#seats.keys()) this.#sendTo(id, "announce", { by: null });
    if (room) void this.#deps.media?.close(room);
  }

  // ── People ────────────────────────────────────────────────────────────────

  #setStatus(p: Player, m: ClientMessages["status"]) {
    p.status = m.status;
    if (m.emoji !== undefined) p.emoji = m.emoji;
    if (m.text !== undefined) p.text = m.text;
    if (m.status === "away") p.following = "";
    if (m.status === "active" && p.group === "") {
      // Somebody may have locked the room while they were away.
      const group = groupOf(this.#map, { id: p.id, x: p.x, y: p.y }, this.#groupOptions());
      if (this.state.locks.has(group) && !this.#admitted.get(group)?.has(p.id)) {
        Object.assign(p, this.#freeSpawn());
        this.#sendTo(p.id, "position", { x: p.x, y: p.y });
      }
    }
    this.#recompute();
  }

  async #setAvatar(p: Player, avatar: Avatar) {
    p.avatar = JSON.stringify(avatar);
    if (p.role !== "guest") await this.#deps.store.saveAvatar(p.id, avatar);
  }

  #emote(p: Player, emote: Emote) {
    if (p.status === "away" || !this.#cool(p, "emote", 150)) return;
    this.broadcast("emote" as never, { from: p.id, emote } satisfies ServerMessages["emote"] as never);
    if (!CELEBRATIONS.has(emote)) return;
    const now = Date.now();
    this.#celebrations = this.#celebrations.filter((c) => now - c.at < 3000 && c.id !== p.id);
    this.#celebrations.push({ id: p.id, at: now, x: p.x, y: p.y });
    const close = this.#celebrations.filter((c) => distance(c, p) <= DEFAULT_HEARING);
    if (close.length < 3) return;
    this.#celebrations = [];
    this.broadcast("applause" as never, { x: p.x, y: p.y } satisfies ServerMessages["applause"] as never);
  }

  #request(p: Player, kind: "meet" | "invite", to: string) {
    const target = this.state.players.get(to);
    if (!target || to === p.id || target.status === "away" || !this.#cool(p, `${kind}:${to}`, 3000)) return;
    this.#requests.set(`${kind}:${p.id}:${to}`, Date.now() + REQUEST_MS);
    this.#sendTo(to, kind, { from: p.id, name: p.name });
  }

  #answer(p: Player, m: ClientMessages["answer"]) {
    const key = `${m.kind}:${m.to}:${p.id}`;
    const until = this.#requests.get(key) ?? 0;
    this.#requests.delete(key);
    const asker = this.state.players.get(m.to);
    if (!asker || until < Date.now()) return;
    if (!m.yes) {
      this.#sendTo(asker.id, "answered", { from: p.id, name: p.name, kind: m.kind, yes: false });
      return;
    }
    if (m.kind === "invite") {
      // The one who accepts walks over. If the conversation is locked, the invitation opens the door.
      if (this.state.locks.has(asker.group)) this.#admit(asker, { id: p.id, yes: true });
      else this.#sendTo(p.id, "goTo", { x: asker.x, y: asker.y });
      this.#sendTo(asker.id, "answered", { from: p.id, name: p.name, kind: m.kind, yes: true });
      return;
    }
    const used = new Set([...this.state.players.values()].map((o) => o.group));
    const room = this.#map.areas.find((a) => a.kind === "meeting" && !used.has(`area:${a.id}`));
    const seat = room?.seat ?? { x: p.x, y: p.y };
    this.#sendTo(asker.id, "answered", { from: p.id, name: p.name, kind: m.kind, yes: true, goTo: seat });
    if (room) this.#sendTo(p.id, "goTo", { x: seat.x + 1, y: seat.y });
  }

  async #claimDesk(p: Player, id: string | null) {
    if (!can(p.role as Role, "desk.claim")) return;
    if (id && (this.#areas.get(id)?.kind !== "desk" || this.state.desks.has(id))) return;
    if (!(await this.#deps.store.claimDesk(this.workspaceId, p.id, id))) return;
    this.#freeDeskOf(p.id);
    if (id) this.state.desks.set(id, new Desk({ owner: p.id, name: p.name }));
    this.#dirty = true;
  }

  #freeDeskOf(owner: string) {
    for (const [id, desk] of [...this.state.desks]) if (desk.owner === owner) this.state.desks.delete(id);
  }

  #expel(id: string, code: "removed" | "deactivated" | "guestsOff") {
    const seat = this.#seats.get(id);
    if (!seat) return;
    this.#send(seat.client, "notice", { code });
    seat.client.leave(LEFT[code]);
  }

  // ── Small helpers ─────────────────────────────────────────────────────────

  #applySettings(s: WorkspaceSettings) {
    this.state.guestAccess = s.guestAccess;
    this.state.autoLockDesks = s.autoLockDesks;
    this.state.teamAreasAsRooms = s.teamAreasAsRooms;
    this.state.announcements = s.announcements;
  }

  /** The player behind a connection, unless another tab of the same person already took over. */
  #playerOf(client: Client): Player | undefined {
    const id = client.userData as string | undefined;
    const seat = id ? this.#seats.get(id) : undefined;
    return seat?.client.sessionId === client.sessionId ? this.state.players.get(id as string) : undefined;
  }

  #together = (a: Player, b: Player) => Boolean(a.conversation) && a.conversation === b.conversation;

  #line = (p: Player, text: string) => ({ id: randomToken(8), from: p.id, name: p.name, text, at: Date.now() });

  /** True when enough time passed since the last time. Keeps one person from flooding the others. */
  #cool(p: Player, key: string, ms: number): boolean {
    const { cooldowns } = this.#seats.get(p.id) as Seat;
    const now = Date.now();
    if ((cooldowns.get(key) ?? 0) > now) return false;
    cooldowns.set(key, now + ms);
    return true;
  }

  #send<K extends keyof ServerMessages>(client: Client, type: K, message: ServerMessages[K]) {
    client.send(type, message as never);
  }
  #sendTo<K extends keyof ServerMessages>(id: string, type: K, message: ServerMessages[K]) {
    const seat = this.#seats.get(id);
    if (seat) this.#send(seat.client, type, message);
  }
}
