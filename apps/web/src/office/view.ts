import {
  type Area,
  type Avatar,
  type Direction,
  EMOTE_ICONS,
  type Emote,
  type OfficeMap,
  type Point,
  STEP_MS,
  TILE,
} from "@cluster/shared";
import { paintGround, paintObject, riseOf, spriteKey } from "../art/office.ts";
import { DIRECTIONS, PERSON_H, PERSON_W, paintKart, paintPerson } from "../art/person.ts";

export type Actor = {
  id: string;
  name: string;
  avatar: string;
  x: number;
  y: number;
  kart?: boolean;
  status: string;
  emoji?: string;
  group: string;
  conversation: string;
  mic?: boolean;
  speaking?: boolean;
  hand?: boolean;
  screen?: boolean;
  online?: boolean;
  me?: boolean;
};

export type Scene = {
  actors: Actor[];
  locked: ReadonlySet<string>;
  /** Text of each desk or area, by id. */
  labels: ReadonlyMap<string, string>;
  path?: readonly Point[];
  hover?: Point | null;
  mode: "immersive" | "simplified";
  showAreas?: boolean;
};

type Shown = { x: number; y: number; dir: Direction; walked: number; moving: boolean };
type Float = { from: string; icon: string; at: number; emote: Emote };
type Speck = { x: number; y: number; vx: number; vy: number; color: string; at: number };

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 3;

const VOICE = "#ffb627";
const CORAL = "#e4572e";
const LILAC = "#7c6bd6";
const STATUS_COLOR: Record<string, string> = { active: "#23a37f", busy: CORAL, away: "#8b9a96" };
const CONFETTI = ["#12806a", VOICE, CORAL, LILAC, "#2d8c9e", "#ffffff"];

/** Text sits on light walls, dark floors and grass, so each label carries its own background. */
const FONT = "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif";

const spriteCache = new Map<string, HTMLCanvasElement>();
const cached = (key: string, paint: () => HTMLCanvasElement) => {
  let c = spriteCache.get(key);
  if (!c) {
    // Avatars change while somebody tries clothes on. The oldest looks go first.
    if (spriteCache.size > 600) spriteCache.delete(spriteCache.keys().next().value as string);
    c = paint();
    spriteCache.set(key, c);
  }
  return c;
};
export const personSprite = (avatar: string) => cached(avatar, () => paintPerson(JSON.parse(avatar) as Avatar));

/** Draws the office on a canvas. It knows nothing about the network, so the home page uses it as well. */
export class OfficeView {
  camera = { x: 0, y: 0, zoom: 1.5 };
  width = 0;
  height = 0;
  #ctx: CanvasRenderingContext2D;
  #ground: HTMLCanvasElement;
  private objects: { sprite: HTMLCanvasElement; x: number; y: number; w: number; h: number; order: number }[];
  #flat: OfficeView["objects"];
  #kart = paintKart();
  #shown = new Map<string, Shown>();
  #floats: Float[] = [];
  #specks: Speck[] = [];
  #bubbles = new Map<string, { text: string; until: number }>();
  #last = 0;
  #dpr = 1;
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly map: OfficeMap,
  ) {
    this.#ctx = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
    this.#ground = paintGround(map);
    const all = map.objects.map((o) => {
      const sprite = cached(spriteKey(map, o), () => paintObject(map, o));
      // A chair seen from behind covers the person who sits on it.
      const front = o.type === "chair" && o.facing === "up" ? 6 : 0;
      return {
        sprite,
        x: o.x * TILE,
        y: o.y * TILE - riseOf(o),
        w: sprite.width,
        h: sprite.height,
        order: (o.y + o.h) * 10 + front,
        flat: o.type === "rug",
      };
    });
    this.#flat = all.filter((o) => o.flat);
    this.objects = all.filter((o) => !o.flat).sort((a, b) => a.order - b.order);
  }

  resize(width: number, height: number) {
    this.#dpr = Math.min(devicePixelRatio || 1, 2);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.max(1, Math.round(width * this.#dpr));
    this.canvas.height = Math.max(1, Math.round(height * this.#dpr));
  }

  /** From pixels of the canvas to tiles, with decimals. */
  toTile(px: number, py: number): Point {
    const { x, y, zoom } = this.camera;
    return { x: ((px - this.width / 2) / zoom + x) / TILE, y: ((py - this.height / 2) / zoom + y) / TILE };
  }
  toScreen(tx: number, ty: number): Point {
    const { x, y, zoom } = this.camera;
    return { x: (tx * TILE - x) * zoom + this.width / 2, y: (ty * TILE - y) * zoom + this.height / 2 };
  }

  zoomAt(factor: number, px = this.width / 2, py = this.height / 2) {
    const before = this.toTile(px, py);
    this.camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.camera.zoom * factor));
    const after = this.toTile(px, py);
    this.camera.x += (before.x - after.x) * TILE;
    this.camera.y += (before.y - after.y) * TILE;
    this.clamp();
  }
  clamp() {
    const w = this.map.width * TILE;
    const h = this.map.height * TILE;
    const keep = (v: number, size: number) => Math.min(size, Math.max(0, v));
    this.camera.x = keep(this.camera.x, w);
    this.camera.y = keep(this.camera.y, h);
  }

  shownAt = (id: string): Point | undefined => this.#shown.get(id);

  /** The person under a point of the screen, if any. */
  hit(px: number, py: number, scene: Scene): Actor | undefined {
    const t = this.toTile(px, py);
    let found: Actor | undefined;
    for (const a of scene.actors) {
      const s = this.#shown.get(a.id);
      if (!s) continue;
      const inside =
        scene.mode === "simplified"
          ? Math.hypot(t.x - s.x - 0.5, t.y - s.y - 0.5) * TILE * this.camera.zoom < 18
          : t.x > s.x && t.x < s.x + 1 && t.y > s.y - 0.6 && t.y < s.y + 1;
      if (inside && (!found || s.y > (this.#shown.get(found.id) as Shown).y)) found = a;
    }
    return found;
  }

  emote(from: string, emote: Emote) {
    this.#floats.push({ from, icon: EMOTE_ICONS[emote], at: performance.now(), emote });
    const s = this.#shown.get(from);
    if (emote === "party" && s) this.confetti(s);
  }
  /** A bubble over somebody's head. Longer texts stay longer. */
  say(from: string, text: string) {
    this.#bubbles.set(from, { text, until: performance.now() + 4000 + Math.min(6000, text.length * 60) });
  }
  confetti({ x, y }: Point) {
    if (this.still) return;
    for (let i = 0; i < 46; i++) {
      const angle = Math.random() * Math.PI * 2;
      this.#specks.push({
        x: (x + 0.5) * TILE,
        y: (y - 0.2) * TILE,
        vx: Math.cos(angle) * (0.03 + Math.random() * 0.09),
        vy: -0.08 - Math.random() * 0.12,
        color: CONFETTI[i % CONFETTI.length] as string,
        at: performance.now() + Math.random() * 120,
      });
    }
  }

  draw(now: number, scene: Scene) {
    const ctx = this.#ctx;
    const dt = Math.min(100, now - this.#last || 16);
    this.#last = now;
    this.#move(scene.actors, dt);

    const { x: cx, y: cy, zoom } = this.camera;
    const s = zoom * this.#dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#7fa58d";
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // Whole pixels keep the tiles from showing seams while the camera moves.
    ctx.setTransform(s, 0, 0, s, Math.round(this.canvas.width / 2 - cx * s), Math.round(this.canvas.height / 2 - cy * s));
    ctx.imageSmoothingEnabled = s < 1;

    ctx.drawImage(this.#ground, 0, 0);
    const view = {
      left: cx - this.width / 2 / zoom,
      right: cx + this.width / 2 / zoom,
      top: cy - this.height / 2 / zoom,
      bottom: cy + this.height / 2 / zoom,
    };
    const visible = (o: { x: number; y: number; w: number; h: number }) =>
      o.x < view.right && o.x + o.w > view.left && o.y < view.bottom && o.y + o.h > view.top;

    for (const o of this.#flat) if (visible(o)) ctx.drawImage(o.sprite, o.x, o.y);
    this.#conversations(ctx, scene);
    if (scene.path?.length) this.#path(ctx, scene.path);
    if (scene.hover) {
      ctx.strokeStyle = "rgba(255,255,255,.75)";
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.floor(scene.hover.x) * TILE + 1, Math.floor(scene.hover.y) * TILE + 1, TILE - 2, TILE - 2);
    }

    // People and furniture together, from back to front.
    const actors = scene.actors.map((a) => ({ a, p: this.#shown.get(a.id) as Shown })).sort((m, n) => m.p.y - n.p.y);
    let i = 0;
    const immersive = scene.mode === "immersive";
    for (const o of this.objects) {
      while (immersive && i < actors.length && ((actors[i] as (typeof actors)[0]).p.y + 1) * 10 + 5 < o.order)
        this.#person(ctx, actors[i++] as (typeof actors)[0], now);
      if (visible(o)) ctx.drawImage(o.sprite, o.x, o.y);
    }
    while (immersive && i < actors.length) this.#person(ctx, actors[i++] as (typeof actors)[0], now);
    this.#drawSpecks(ctx, now, dt);

    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.imageSmoothingEnabled = !immersive;
    if (scene.showAreas !== false) this.#areaLabels(ctx, scene);
    for (const { a, p } of actors) this.#tag(ctx, a, p, scene);
    this.#drawFloats(ctx, now, immersive);
  }

  /** True while something on the screen changes by itself, without news from the office. */
  get animating() {
    if (this.#floats.length || this.#specks.length || this.#bubbles.size) return true;
    for (const s of this.#shown.values()) if (s.moving) return true;
    return false;
  }

  /** A ring that closes in on a tile, to find it at a glance. */
  ring(p: Point, age: number) {
    const at = this.toScreen(p.x + 0.5, p.y + 0.2);
    const ctx = this.#ctx;
    ctx.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    ctx.strokeStyle = VOICE;
    ctx.globalAlpha = 1 - age * 0.6;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 26 + (this.still ? 20 : (1 - age) ** 2 * 260), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** Slides everybody from where they were drawn to where they are. */
  #move(actors: Actor[], dt: number) {
    const present = new Set<string>();
    for (const a of actors) {
      present.add(a.id);
      const s = this.#shown.get(a.id);
      if (!s) {
        this.#shown.set(a.id, { x: a.x, y: a.y, dir: "down", walked: 0, moving: false });
        continue;
      }
      const dx = a.x - s.x;
      const dy = a.y - s.y;
      const far = Math.abs(dx) + Math.abs(dy);
      if (far > 5) {
        s.x = a.x;
        s.y = a.y;
        s.moving = false;
        continue;
      }
      s.moving = far > 0.001;
      if (!s.moving) {
        s.walked = 0;
        continue;
      }
      // A little faster when behind, so that nobody lags after a pause of the network.
      let left = (dt / STEP_MS) * (a.kart ? 2 : 1) * Math.max(1, far * 0.8);
      const axis = Math.abs(dx) > 0.001 ? "x" : "y";
      s.dir = axis === "x" ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
      s.walked += left;
      for (const k of [axis, axis === "x" ? "y" : "x"] as const) {
        const d = a[k] - s[k];
        const step = Math.sign(d) * Math.min(Math.abs(d), left);
        s[k] += step;
        left -= Math.abs(step);
        if (Math.abs(a[k] - s[k]) < 0.001) s[k] = a[k];
      }
    }
    for (const id of this.#shown.keys()) if (!present.has(id)) this.#shown.delete(id);
  }

  /** The tiles under people who are talking light up together, like the clusters that give the app its name. */
  #conversations(ctx: CanvasRenderingContext2D, scene: Scene) {
    const groups = new Map<string, Actor[]>();
    for (const a of scene.actors) {
      if (!a.conversation || a.status === "away") continue;
      const list = groups.get(a.conversation);
      if (list) list.push(a);
      else groups.set(a.conversation, [a]);
    }
    for (const people of groups.values()) {
      const group = (people[0] as Actor).group;
      const locked = scene.locked.has(group);
      const mine = people.some((p) => p.me);
      if (people.length < 2 && !locked) continue;
      const area = group.startsWith("area:") ? this.map.areas.find((r) => `area:${r.id}` === group) : undefined;
      const color = locked ? CORAL : VOICE;
      ctx.globalAlpha = mine ? 0.42 : 0.24;
      ctx.fillStyle = color;
      if (area) {
        ctx.beginPath();
        ctx.roundRect(area.x * TILE + 2, area.y * TILE + 2, area.w * TILE - 4, area.h * TILE - 4, 8);
        ctx.fill();
        ctx.globalAlpha = mine || locked ? 0.95 : 0.5;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        // Fill the squares of each person and of the gaps between neighbors, as a single shape.
        ctx.beginPath();
        for (const p of people) {
          const s = this.#shown.get(p.id) as Shown;
          ctx.roundRect(s.x * TILE - 7, s.y * TILE - 5, TILE + 14, TILE + 14, 9);
        }
        for (let i = 0; i < people.length; i++) {
          for (let j = i + 1; j < people.length; j++) {
            const m = this.#shown.get((people[i] as Actor).id) as Shown;
            const n = this.#shown.get((people[j] as Actor).id) as Shown;
            if (Math.hypot(m.x - n.x, m.y - n.y) > 2.6) continue;
            for (let k = 1; k < 4; k++) {
              const f = k / 4;
              const bx = (m.x + (n.x - m.x) * f) * TILE;
              const by = (m.y + (n.y - m.y) * f) * TILE;
              ctx.roundRect(bx, by + 2, TILE, TILE, 8);
            }
          }
        }
        ctx.fill("nonzero");
      }
      ctx.globalAlpha = 1;
    }
  }

  #path(ctx: CanvasRenderingContext2D, path: readonly Point[]) {
    ctx.fillStyle = "rgba(255,255,255,.7)";
    for (const [i, p] of path.entries()) {
      const end = i === path.length - 1;
      const r = end ? 7 : 3;
      ctx.beginPath();
      ctx.roundRect(p.x * TILE + TILE / 2 - r, p.y * TILE + TILE / 2 - r, r * 2, r * 2, 2);
      ctx.fill();
    }
  }

  #person(ctx: CanvasRenderingContext2D, { a, p }: { a: Actor; p: Shown }, now: number) {
    const sheet = personSprite(a.avatar);
    let dir = p.dir;
    let frame = p.moving && !a.kart ? 1 + (Math.floor(p.walked * 2) % 2) : 0;
    let hop = 0;
    const dance = this.#floats.findLast((f) => f.from === a.id && f.emote === "dance" && now - f.at < 2600);
    if (dance && !this.still) {
      const beat = Math.floor((now - dance.at) / 180);
      dir = (["down", "left", "up", "right"] as const)[beat % 4] as Direction;
      frame = 1 + (beat % 2);
      hop = beat % 2 ? 5 : 0;
    }
    const x = p.x * TILE + (TILE - PERSON_W) / 2;
    const y = p.y * TILE + TILE - PERSON_H - 3 - hop;
    if (a.online === false) ctx.globalAlpha = 0.45;
    ctx.drawImage(
      sheet,
      frame * PERSON_W,
      DIRECTIONS.indexOf(dir) * PERSON_H,
      PERSON_W,
      PERSON_H,
      x,
      a.kart && p.moving ? y - 4 : y,
      PERSON_W,
      PERSON_H,
    );
    if (a.kart && p.moving) ctx.drawImage(this.#kart, x - 4, y + PERSON_H - 20);
    ctx.globalAlpha = 1;
  }

  #areaLabels(ctx: CanvasRenderingContext2D, scene: Scene) {
    const small = this.camera.zoom < 0.8;
    for (const area of this.map.areas) {
      const text = scene.labels.get(area.id);
      if (!text || (area.kind === "desk" && small)) continue;
      const p = this.toScreen(area.x + area.w / 2, labelRow(area));
      if (p.x < -120 || p.y < -30 || p.x > this.width + 120 || p.y > this.height + 30) continue;
      const desk = area.kind === "desk";
      pill(ctx, text, p.x, p.y, {
        size: desk ? 11 : 13,
        weight: desk ? 500 : 650,
        fill: desk ? "rgba(255,255,255,.72)" : "rgba(16,53,47,.82)",
        color: desk ? "#10352f" : "#ffffff",
        lock: scene.locked.has(`area:${area.id}`),
      });
    }
  }

  #tag(ctx: CanvasRenderingContext2D, a: Actor, p: Shown, scene: Scene) {
    const { zoom } = this.camera;
    const at = this.toScreen(p.x + 0.5, p.y);
    if (at.x < -100 || at.y < -60 || at.x > this.width + 100 || at.y > this.height + 80) return;
    if (scene.mode === "simplified") {
      const cy = at.y + (TILE * zoom) / 2;
      const r = 15;
      ctx.beginPath();
      ctx.roundRect(at.x - r, cy - r, r * 2, r * 2, 9);
      ctx.fillStyle = a.me ? "#d9efe8" : "#ffffff";
      ctx.fill();
      ctx.lineWidth = a.speaking ? 4 : 2.5;
      ctx.strokeStyle = a.speaking ? VOICE : (STATUS_COLOR[a.status] ?? "#23a37f");
      ctx.stroke();
      const sheet = personSprite(a.avatar);
      ctx.drawImage(sheet, 4, 0, 24, 24, at.x - 13, cy - 13, 26, 26);
      name(ctx, a, at.x, cy + r + 11);
      return;
    }
    const top = at.y - (PERSON_H - TILE + 4) * zoom - 9;
    name(ctx, a, at.x, top);
    if (a.speaking) {
      ctx.strokeStyle = VOICE;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(at.x - 15 * zoom, at.y - 18 * zoom, 30 * zoom, 50 * zoom, 8 * zoom);
      ctx.stroke();
    }
  }

  #drawFloats(ctx: CanvasRenderingContext2D, now: number, immersive: boolean) {
    for (const [from, b] of this.#bubbles) {
      const s = this.#shown.get(from);
      if (!s || now > b.until) {
        this.#bubbles.delete(from);
        continue;
      }
      const p = this.toScreen(s.x + 0.5, s.y);
      bubble(ctx, b.text, p.x, p.y - (immersive ? (PERSON_H - TILE + 4) * this.camera.zoom + 24 : 8));
    }
    this.#floats = this.#floats.filter((f) => now - f.at < 2600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const f of this.#floats) {
      const s = this.#shown.get(f.from);
      if (!s) continue;
      const age = (now - f.at) / 2600;
      const p = this.toScreen(s.x + 0.5, s.y - (immersive ? 0.75 : 0.2));
      const rise = this.still ? 0 : age * 34;
      ctx.globalAlpha = age > 0.75 ? (1 - age) * 4 : 1;
      ctx.font = "26px 'Noto Color Emoji', 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif";
      ctx.fillStyle = "#000000";
      ctx.fillText(f.icon, p.x, p.y - 26 - rise);
    }
    ctx.globalAlpha = 1;
  }

  #drawSpecks(ctx: CanvasRenderingContext2D, now: number, dt: number) {
    this.#specks = this.#specks.filter((s) => now - s.at < 1500);
    for (const s of this.#specks) {
      if (now < s.at) continue;
      s.vy += 0.00028 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      ctx.fillStyle = s.color;
      ctx.fillRect(Math.round(s.x / 2) * 2, Math.round(s.y / 2) * 2, 4, 4);
    }
  }
}

const labelRow = (area: Area) => {
  if (area.kind === "desk") return area.y + area.h - 0.15;
  return area.kind === "meeting" ? area.y - 0.42 : area.y + 0.1;
};

type Pill = { size: number; weight: number; fill: string; color: string; lock?: boolean };
function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, o: Pill) {
  ctx.font = `${o.weight} ${o.size}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 14 + (o.lock ? 14 : 0);
  const h = o.size + 8;
  ctx.fillStyle = o.lock ? CORAL : o.fill;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 6);
  ctx.fill();
  ctx.fillStyle = o.lock ? "#ffffff" : o.color;
  if (o.lock) {
    padlock(ctx, x - w / 2 + 7, y);
    ctx.fillText(text, x + 7, y + 0.5);
  } else ctx.fillText(text, x, y + 0.5);
}

/** Wraps the text in up to four lines, above the given point. */
function bubble(ctx: CanvasRenderingContext2D, text: string, x: number, bottom: number) {
  ctx.font = `500 13px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const lines: string[] = [""];
  for (const word of text.split(/\s+/)) {
    const last = lines.length - 1;
    const longer = `${lines[last]} ${word.slice(0, 28)}`.trim();
    if (ctx.measureText(longer).width <= 190) lines[last] = longer;
    else if (lines.length < 4) lines.push(word.slice(0, 28));
    else {
      lines[last] += "…";
      break;
    }
  }
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
  const h = lines.length * 17 + 12;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(x - w / 2, bottom - h, w, h, 8);
  ctx.rect(x - 4, bottom - 1, 8, 5);
  ctx.fill();
  ctx.fillStyle = "#10352f";
  for (const [i, line] of lines.entries()) ctx.fillText(line, x - w / 2 + 10, bottom - h + 15 + i * 17);
}

function padlock(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillRect(x, y - 1, 9, 6);
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(x + 4.5, y - 1, 2.8, Math.PI, 0);
  ctx.stroke();
}

function name(ctx: CanvasRenderingContext2D, a: Actor, x: number, y: number) {
  ctx.font = `600 12px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const short = a.name.length > 18 ? `${a.name.slice(0, 17)}…` : a.name;
  const extra = `${a.emoji ? ` ${a.emoji}` : ""}${a.hand ? " ✋" : ""}`;
  const text = short + extra;
  const w = ctx.measureText(text).width + 22;
  ctx.fillStyle = a.me ? "#12806a" : "rgba(16,53,47,.88)";
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 10, w, 20, 6);
  ctx.fill();
  ctx.fillStyle = a.me ? "#ffffff" : (STATUS_COLOR[a.status] ?? "#23a37f");
  ctx.beginPath();
  ctx.roundRect(x - w / 2 + 6, y - 3.5, 7, 7, 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x - w / 2 + 17, y + 0.5);
}
