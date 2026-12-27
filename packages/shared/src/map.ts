/** Everything on the map is measured in tiles. Pixels only exist in the renderer. */
export const TILE = 32;

export type Direction = "up" | "down" | "left" | "right";
export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };

export type AreaKind = "meeting" | "team" | "desk" | "common" | "lobby";
export type DeskType = "open" | "private";

export type Area = Rect & {
  id: string;
  kind: AreaKind;
  name: string;
  /** Meeting rooms only. Used to match a meeting with a room of the right size. */
  capacity?: number;
  /** Desks only. */
  deskType?: DeskType;
  /** Where somebody lands when they go to this area. */
  seat: Point;
};

export type ObjectType =
  | "desk"
  | "chair"
  | "table"
  | "sofa"
  | "armchair"
  | "plant"
  | "tree"
  | "whiteboard"
  | "shelf"
  | "coffee"
  | "rug"
  | "lamp"
  | "screen"
  | "counter";

export type MapObject = Rect & {
  id: string;
  type: ObjectType;
  solid: boolean;
  /** Index in the accent colors of the theme. */
  color: number;
  /** Side the object faces. */
  facing: Direction;
};

/** Values of `OfficeMap.ground`. */
export const Ground = { Void: 0, Grass: 1, Floor: 2, Carpet: 3, Room: 4, Lounge: 5, Private: 6 } as const;

export type ThemeId = "costa" | "taller" | "jardin" | "noche";
export type LayoutId = "open" | "private" | "hybrid";
export type SizeId = "small" | "medium" | "large";

export type OfficeMap = {
  version: 1;
  width: number;
  height: number;
  theme: ThemeId;
  layout: LayoutId;
  size: SizeId;
  ground: number[];
  /** 1 where there is a wall. */
  walls: number[];
  objects: MapObject[];
  areas: Area[];
  spawn: Point;
};

export const contains = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

/** Desks sit inside team areas, so the smallest area that holds the tile wins. */
export function areaAt(map: Pick<OfficeMap, "areas">, x: number, y: number): Area | undefined {
  let best: Area | undefined;
  for (const area of map.areas) {
    if (contains(area, x, y) && (!best || area.w * area.h < best.w * best.h)) best = area;
  }
  return best;
}

/** The team area a tile belongs to, even when a desk covers that tile. */
export const teamAt = (map: Pick<OfficeMap, "areas">, x: number, y: number) =>
  map.areas.find((a) => a.kind === "team" && contains(a, x, y));

export type Collision = { width: number; height: number; blocked: Uint8Array };

export function buildCollision(map: OfficeMap): Collision {
  const blocked = new Uint8Array(map.width * map.height);
  for (let i = 0; i < blocked.length; i++) {
    if (map.walls[i] || map.ground[i] === Ground.Void) blocked[i] = 1;
  }
  for (const o of map.objects) {
    if (!o.solid) continue;
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) blocked[y * map.width + x] = 1;
  }
  return { width: map.width, height: map.height, blocked };
}

export const isWalkable = (c: Collision, x: number, y: number) =>
  Number.isInteger(x) &&
  Number.isInteger(y) &&
  x >= 0 &&
  y >= 0 &&
  x < c.width &&
  y < c.height &&
  c.blocked[y * c.width + x] === 0;

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
