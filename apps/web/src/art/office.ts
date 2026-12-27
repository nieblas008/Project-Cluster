import { Ground, type MapObject, type OfficeMap, TILE } from "@cluster/shared";
import { canvas, noise, type Pen, pen, shade } from "./pixels.ts";
import { THEMES, type Theme } from "./themes.ts";

const T = 16;

/** Ground and walls in a single picture. Walls show their front when there is no wall below them. */
export function paintGround(map: OfficeMap): HTMLCanvasElement {
  const [c, ctx] = canvas(map.width * TILE, map.height * TILE);
  const t = THEMES[map.theme];
  const wall = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < map.width && y < map.height && map.walls[y * map.width + x] === 1;
  const colors: Record<number, string> = {
    [Ground.Grass]: t.grass,
    [Ground.Floor]: t.floor,
    [Ground.Carpet]: t.carpet,
    [Ground.Room]: t.room,
    [Ground.Lounge]: t.lounge,
    [Ground.Private]: t.privateFloor,
  };
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const p = pen(ctx, x * TILE, y * TILE);
      const kind = map.ground[y * map.width + x] as number;
      const base = colors[kind];
      if (base) paintTile(p, kind, base, x, y);
      // A soft shadow under each wall gives the rooms some depth.
      if (!wall(x, y) && wall(x, y - 1)) p.rect("rgba(16,32,40,.16)", 0, 0, T, 3);
    }
  }
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) if (wall(x, y)) paintWall(pen(ctx, x * TILE, y * TILE), t, x, y, wall);
  return c;
}

function paintTile(p: Pen, kind: number, base: string, x: number, y: number) {
  p.rect(base, 0, 0, T, T);
  if (kind === Ground.Grass) {
    for (let k = 0; k < 4; k++) {
      const gx = Math.floor(noise(x, y, k) * 14);
      const gy = Math.floor(noise(x, y, k + 9) * 13);
      p.rect(shade(base, k % 2 ? -0.1 : 0.12), gx, gy, 1, 2);
      p.rect(shade(base, k % 2 ? -0.1 : 0.12), gx + 1, gy + 1);
    }
    if (noise(x, y, 33) > 0.94) {
      p.rect("#ffffff", 7, 7, 3, 1);
      p.rect("#ffffff", 8, 6, 1, 3);
      p.rect("#f0b13a", 8, 7);
    }
  } else if (kind === Ground.Floor) {
    // Terrazzo slabs of two tiles.
    if (x % 2 === 0) p.rect(shade(base, -0.07), 0, 0, 1, T);
    if (y % 2 === 0) p.rect(shade(base, -0.07), 0, 0, T, 1);
    for (let k = 0; k < 3; k++)
      p.rect(shade(base, k === 1 ? 0.35 : -0.13), Math.floor(noise(x, y, k) * 14) + 1, Math.floor(noise(x, y, k + 5) * 14) + 1);
  } else if (kind === Ground.Lounge) {
    // Wooden planks.
    for (let k = 0; k < 4; k++) {
      p.rect(shade(base, -0.12), 0, k * 4, T, 1);
      p.rect(shade(base, -0.12), Math.floor(noise(x, y, k) * T), k * 4, 1, 4);
    }
  } else {
    // Carpet weave.
    for (let j = 0; j < T; j += 4)
      for (let i = (j / 4) % 2 ? 2 : 0; i < T; i += 4) p.rect(shade(base, kind === Ground.Room ? 0.18 : -0.05), i, j);
  }
}

function paintWall(p: Pen, t: Theme, x: number, y: number, wall: (x: number, y: number) => boolean) {
  const front = !wall(x, y + 1);
  p.rect(t.wallTop, 0, 0, T, T);
  p.rect(shade(t.wallTop, 0.14), 0, 0, T, 1);
  if (!front) return;
  p.rect(t.wall, 0, 5, T, 11);
  p.rect(shade(t.wall, 0.5), 0, 5, T, 1);
  p.rect(shade(t.wall, -0.18), 0, 13, T, 3);
  if (!wall(x - 1, y)) p.rect(shade(t.wall, -0.1), 0, 5, 1, 11);
  if (!wall(x + 1, y)) p.rect(shade(t.wall, -0.2), 15, 5, 1, 11);
}

/** How many art pixels an object rises above its tiles. */
const RISE: Partial<Record<MapObject["type"], number>> = {
  desk: 8,
  chair: 5,
  sofa: 5,
  armchair: 5,
  plant: 10,
  tree: 16,
  whiteboard: 6,
  screen: 6,
  shelf: 12,
  coffee: 8,
  lamp: 14,
  counter: 4,
  table: 2,
};
export const riseOf = (o: MapObject) => (RISE[o.type] ?? 0) * 2;
export const spriteKey = (map: OfficeMap, o: MapObject) => `${map.theme}-${o.type}-${o.w}x${o.h}-${o.color}-${o.facing}`;

export function paintObject(map: OfficeMap, o: MapObject): HTMLCanvasElement {
  const rise = RISE[o.type] ?? 0;
  const [c, ctx] = canvas(o.w * TILE, o.h * TILE + rise * 2);
  // Coordinates start at the top left tile. What rises above it uses negative numbers.
  const p = pen(ctx, 0, rise * 2);
  const t = THEMES[map.theme];
  const accent = t.accents[o.color % 4] as string;
  PAINTERS[o.type](p, { w: o.w * T, h: o.h * T, t, accent, facing: o.facing });
  return c;
}

type Look = { w: number; h: number; t: Theme; accent: string; facing: MapObject["facing"] };
const SHADOW = "rgba(16,32,40,.18)";

const slab = (p: Pen, color: string, x: number, y: number, w: number, h: number, front = 4) => {
  p.rect(shade(color, -0.32), x, y + h, w, front);
  p.rect(color, x, y, w, h);
  p.rect(shade(color, 0.22), x, y, w, 1);
  p.rect(shade(color, -0.12), x, y + h - 1, w, 1);
};

const PAINTERS: Record<MapObject["type"], (p: Pen, l: Look) => void> = {
  desk(p, { w, t, accent, facing }) {
    p.rect(SHADOW, 1, 14, w - 2, 2);
    slab(p, t.wood, 1, 2, w - 2, 9);
    if (facing === "down") {
      // The person sits below, so we see the back of nothing: the monitor looks at them.
      p.rect(t.metal, 11, -7, 12, 8);
      p.rect("#bfe6ea", 12, -6, 10, 6);
      p.rect("#ffffff", 13, -5, 5, 1);
      p.rect(accent, 13, -3, 7, 1);
      p.rect(t.metal, 16, 1, 2, 2);
      p.rect(shade(t.metal, 0.6), 12, 6, 9, 3);
      p.rect("#ffffff", 24, 6, 2, 3);
    } else {
      p.rect(t.metal, 11, -3, 12, 8);
      p.rect(shade(t.metal, 0.18), 12, -2, 10, 6);
      p.rect(t.metal, 16, 5, 2, 2);
    }
    p.rect(accent, 4, 4, 4, 5);
    p.rect("#ffffff", 5, 5, 2, 1);
    p.rect(shade(accent, -0.25), 27, 4, 2, 3);
  },
  chair(p, { accent, facing }) {
    p.rect(SHADOW, 3, 13, 10, 2);
    p.rect("#3b444b", 7, 10, 2, 4);
    p.rect("#3b444b", 4, 13, 8, 1);
    if (facing === "up") {
      slab(p, accent, 3, 4, 10, 5, 2);
      p.rect(shade(accent, -0.15), 3, 8, 10, 4);
      p.rect(shade(accent, 0.15), 3, 8, 10, 1);
    } else {
      p.rect(shade(accent, -0.1), 3, -4, 10, 8);
      p.rect(shade(accent, 0.2), 3, -4, 10, 1);
      slab(p, accent, 3, 4, 10, 6, 2);
    }
  },
  table(p, { w, h, t }) {
    p.rect(SHADOW, 1, h - 2, w - 2, 3);
    slab(p, t.wood, 1, 0, w - 2, h - 5, 4);
    p.rect(shade(t.wood, 0.1), 4, 3, w - 8, 1);
    p.rect("#ffffff", Math.floor(w / 2) - 5, 4, 6, 4);
    p.rect("#d5dcdf", Math.floor(w / 2) - 4, 5, 4, 1);
    p.rect("#ffffff", Math.floor(w / 2) + 5, 5, 3, 3);
  },
  sofa(p, { w, accent, facing }) {
    p.rect(SHADOW, 1, 14, w - 2, 2);
    const back = facing === "down" ? -4 : 6;
    slab(p, accent, 1, 2, w - 2, 9, 4);
    p.rect(shade(accent, -0.16), 1, back, w - 2, 7);
    p.rect(shade(accent, 0.18), 1, back, w - 2, 1);
    for (let x = T; x < w - 4; x += T) p.rect(shade(accent, -0.28), x, facing === "down" ? 3 : 1, 1, 7);
    p.rect(shade(accent, -0.22), 0, 0, 3, 13);
    p.rect(shade(accent, -0.22), w - 3, 0, 3, 13);
  },
  armchair(p, { accent, facing }) {
    p.rect(SHADOW, 1, 14, 14, 2);
    slab(p, accent, 1, 2, 14, 9, 4);
    const x = facing === "right" ? 0 : 11;
    p.rect(shade(accent, -0.18), x, -4, 5, 16);
    p.rect(shade(accent, 0.2), x, -4, 5, 1);
    p.rect(shade(accent, -0.25), 1, 10, 14, 3);
  },
  plant(p, { accent }) {
    p.rect(SHADOW, 3, 14, 10, 2);
    p.rect("#3f8f58", 3, -6, 10, 11);
    p.rect("#3f8f58", 1, -3, 14, 6);
    p.rect("#57ab6b", 4, -8, 4, 6);
    p.rect("#57ab6b", 9, -5, 5, 4);
    p.rect("#2f7046", 6, 0, 5, 5);
    p.rect("#7cc488", 5, -7, 1, 3);
    slab(p, accent, 4, 5, 8, 5, 4);
  },
  tree(p) {
    p.rect(SHADOW, 6, 27, 20, 4);
    p.rect("#7a5236", 13, 16, 6, 13);
    p.rect("#5f3e28", 17, 16, 2, 13);
    const leaf = "#4f9b5a";
    p.rect(shade(leaf, -0.2), 4, -2, 24, 20);
    p.rect(leaf, 2, -4, 26, 18);
    p.rect(leaf, 6, -12, 18, 10);
    p.rect(shade(leaf, 0.16), 6, -10, 8, 6);
    p.rect(shade(leaf, 0.16), 18, -4, 7, 5);
    p.rect(shade(leaf, 0.16), 4, 2, 5, 4);
    p.rect(shade(leaf, -0.22), 12, 8, 8, 4);
  },
  whiteboard(p, { h, t, accent }) {
    p.rect(SHADOW, 2, h - 1, 12, 2);
    p.rect(t.metal, 3, -4, 10, h + 1);
    p.rect("#ffffff", 4, -3, 8, h - 2);
    p.rect(accent, 5, 0, 5, 1);
    p.rect("#5a7fc0", 5, 3, 4, 1);
    p.rect("#5a7fc0", 5, 5, 6, 1);
    p.rect("#e4683c", 6, 10, 4, 4);
    p.rect("#ffffff", 7, 11, 2, 2);
    p.rect(shade(t.metal, 0.2), 3, h - 5, 10, 2);
  },
  screen(p, { h, t, accent }) {
    p.rect(SHADOW, 2, h - 1, 12, 2);
    p.rect("#26323a", 3, -4, 10, h);
    p.rect("#9fd4dc", 4, -2, 8, h - 4);
    p.rect("#ffffff", 5, 1, 5, 2);
    p.rect(accent, 5, 6, 3, 9);
    p.rect(shade(accent, 0.3), 9, 10, 2, 5);
    p.rect(t.metal, 6, h - 4, 4, 4);
  },
  shelf(p, { w, t, accent }) {
    p.rect(SHADOW, 1, 14, w - 2, 2);
    p.rect(shade(t.wood, -0.3), 0, -11, w, 25);
    p.rect(t.wood, 0, -11, w, 2);
    for (const y of [-8, 0, 8]) {
      p.rect(shade(t.wood, -0.5), 2, y, w - 4, 6);
      p.rect(t.wood, 1, y + 6, w - 2, 1);
    }
    const books = [accent, "#f1f3f2", "#e4683c", "#5a7fc0", "#f0b13a"];
    for (let i = 0; i < 9; i++)
      p.rect(books[i % 5] as string, 3 + i * 3 - (i % 2), -6 + (i % 3 === 0 ? 1 : 0), 2, i % 3 === 0 ? 3 : 4);
    for (let i = 0; i < 5; i++) p.rect(books[(i + 2) % 5] as string, 4 + i * 3, 2, 2, 4);
    p.rect("#57ab6b", w - 10, 0, 6, 4);
    p.rect("#f1f3f2", w - 9, 4, 4, 2);
  },
  coffee(p, { t }) {
    p.rect(SHADOW, 1, 14, 14, 2);
    slab(p, t.wood, 0, 2, 16, 8, 5);
    p.rect("#2f3a41", 3, -8, 9, 12);
    p.rect("#48565f", 3, -8, 9, 3);
    p.rect("#e4683c", 10, -7);
    p.rect("#ffffff", 6, 0, 3, 3);
    p.rect("#ffffff", 13, 4, 2, 2);
  },
  rug(p, { w, h, accent }) {
    const base = shade(accent, 0.45);
    p.rect(base, 1, 1, w - 2, h - 2);
    p.rect(accent, 3, 3, w - 6, 1);
    p.rect(accent, 3, h - 4, w - 6, 1);
    p.rect(accent, 3, 3, 1, h - 6);
    p.rect(accent, w - 4, 3, 1, h - 6);
    for (let x = 1; x < w - 1; x += 3) {
      p.rect(base, x, 0);
      p.rect(base, x, h - 1);
    }
  },
  lamp(p, { t, accent }) {
    p.rect(SHADOW, 4, 13, 8, 2);
    p.rect(t.metal, 7, -6, 2, 19);
    p.rect(t.metal, 5, 13, 6, 1);
    p.rect("#ffe9b0", 3, -13, 10, 8);
    p.rect(accent, 3, -13, 10, 2);
    p.rect("#fff7dd", 5, -9, 6, 3);
  },
  counter(p, { w, t, accent }) {
    p.rect(SHADOW, 1, 14, w - 2, 2);
    slab(p, t.wood, 0, -3, w, 8, 9);
    p.rect(accent, 4, 7, w - 8, 3);
    p.rect("#ffffff", 8, -1, 8, 4);
    p.rect(t.metal, w - 16, -3, 8, 5);
    p.rect("#bfe6ea", w - 15, -2, 6, 3);
  },
};
