import {
  areaAt,
  buildCollision,
  type Collision,
  distance,
  findPath,
  type GroupOptions,
  groupOf,
  isWalkable,
  KART_STEP_MS,
  type OfficeMap,
  type Point,
  STEP_MS,
} from "@cluster/shared";
import { send } from "./connection.ts";
import { myself, type Office, type Person, useOffice } from "./store.ts";

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};

/** Desks whose conversations are private, worked out the same way as the server does. */
export function groupOptions(s: Office): GroupOptions {
  const privateDesks = new Set<string>();
  for (const [id, desk] of Object.entries(s.desks))
    if (s.settings.autoLockDesks || s.people[desk.owner]?.autoLock) privateDesks.add(id);
  return { teamAreasAsRooms: s.settings.teamAreasAsRooms, privateDesks, floorLocks: [] };
}

/**
 * Moves my avatar. Steps show right away here, and the server has the last word: when it rejects one it sends
 * the right position back.
 */
export class Walker {
  readonly collision: Collision;
  at: Point = { x: 0, y: 0 };
  path: Point[] = [];
  #held: string[] = [];
  /** A key pressed and released between two frames still counts as a step. */
  #tap = "";
  #kart = false;
  #next = 0;
  #ready = false;
  /** When to check that nobody else stands where I stopped, or 0 for never. */
  #settle = 0;
  #lastTarget = "";
  #options: { for: Office | null; value: GroupOptions } = { for: null, value: groupOptions(useOffice.getState()) };

  constructor(
    readonly map: OfficeMap,
    private onBlocked: (group: string) => void,
  ) {
    this.collision = buildCollision(map);
  }

  /** The server decides where I start and where I am after a rejected step. */
  place(p: Point) {
    this.at = { x: p.x, y: p.y };
    this.#ready = true;
    this.path = [];
  }

  press(code: string, shift: boolean): boolean {
    this.#kart = shift;
    if (!KEYS[code]) return false;
    if (!this.#held.includes(code)) {
      this.#held.push(code);
      this.#tap = code;
    }
    this.path = [];
    if (myself()?.following) send("follow", { to: null });
    return true;
  }
  release(code: string, shift: boolean) {
    this.#kart = shift;
    this.#held = this.#held.filter((c) => c !== code);
  }
  /** Keys released while the window had no focus never tell us. */
  releaseAll() {
    this.#held = [];
    this.#kart = false;
  }

  goTo(to: Point) {
    if (myself()?.following) send("follow", { to: null });
    this.path = findPath(this.collision, this.at, to, this.#closed);
  }
  /** Walks to a free spot next to somebody. */
  goNextTo(target: Point) {
    const taken = new Set(Object.values(useOffice.getState().people).map((p) => `${p.x},${p.y}`));
    let best: Point = target;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const p = { x: target.x + dx, y: target.y + dy };
        if ((!dx && !dy) || taken.has(`${p.x},${p.y}`) || !isWalkable(this.collision, p.x, p.y) || this.#closed(p.x, p.y))
          continue;
        if (areaAt(this.map, p.x, p.y)?.id !== areaAt(this.map, target.x, target.y)?.id) continue;
        // Side by side before one above the other, where names would cover faces.
        const cost = Math.hypot(dx, 1.6 * dy) * 10 + distance(p, this.at) * 0.1;
        if (cost < bestCost) {
          best = p;
          bestCost = cost;
        }
      }
    }
    this.path = findPath(this.collision, this.at, best, this.#closed);
  }

  #group = (x: number, y: number) => {
    const s = useOffice.getState();
    if (this.#options.for !== s) this.#options = { for: s, value: groupOptions(s) };
    return groupOf(this.map, { id: s.meId, x, y }, this.#options.value);
  };
  #closed = (x: number, y: number) => {
    const s = useOffice.getState();
    const group = this.#group(x, y);
    return Boolean(s.locks[group]) && s.people[s.meId]?.group !== group && !s.admitted.includes(group);
  };

  /** Called for every frame. */
  tick(now: number) {
    const me = myself();
    if (!me || useOffice.getState().link !== "on") return;
    if (!this.#ready) this.place(me);
    if (me.following) this.#follow(me.following);
    if (now < this.#next) return;

    const held = this.#held.at(-1) ?? this.#tap;
    this.#tap = "";
    let to: Point | undefined;
    if (held) {
      const [dx, dy] = KEYS[held] as [number, number];
      to = { x: this.at.x + dx, y: this.at.y + dy };
    } else to = this.path[0];
    if (!to) return this.#makeRoom(me, now);
    if (!isWalkable(this.collision, to.x, to.y)) {
      this.path = [];
      return;
    }
    if (this.#closed(to.x, to.y)) {
      this.path = [];
      this.onBlocked(this.#group(to.x, to.y));
      this.#next = now + 400;
      return;
    }
    if (!held) {
      this.path.shift();
      this.#settle = now + 300 + Math.random() * 900;
    }
    if (me.status === "away") send("status", { status: "active" });
    const kart = this.#kart;
    this.at = to;
    // Time counts from the last step, unless I was standing still.
    this.#next = Math.max(this.#next, now - 20) + (kart ? KART_STEP_MS : STEP_MS);
    send("step", { ...to, kart });
  }

  /**
   * Two people who walked to the same spot end up on each other, so one steps aside. The wait is random: whoever
   * looks second finds the spot free and stays.
   */
  #makeRoom(me: Person, now: number) {
    if (!this.#settle || now < this.#settle) return;
    this.#settle = 0;
    const { x, y } = this.at;
    const shared = Object.values(useOffice.getState().people).some(
      (p) => p.id !== me.id && p.x === x && p.y === y && p.status !== "away",
    );
    if (shared) this.goNextTo(this.at);
  }

  #follow(id: string) {
    const target = useOffice.getState().people[id];
    if (!target || target.status === "away") return;
    const where = `${id}:${target.x},${target.y}`;
    if (where === this.#lastTarget) return;
    this.#lastTarget = where;
    if (distance(target, this.at) > 1.5) this.goNextTo(target);
  }
}
