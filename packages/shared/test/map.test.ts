import { describe, expect, it } from "vitest";
import {
  areaAt,
  buildCollision,
  findPath,
  generateOffice,
  isWalkable,
  type LayoutId,
  type SizeId,
  type ThemeId,
} from "../src/index.ts";

const layouts: LayoutId[] = ["open", "private", "hybrid"];
const sizes: SizeId[] = ["small", "medium", "large"];
const themes: ThemeId[] = ["costa", "taller", "jardin", "noche"];
const all = layouts.flatMap((layout) => sizes.flatMap((size) => themes.map((theme) => ({ layout, size, theme }))));

describe("office templates", () => {
  it.each(all)("$layout / $size / $theme is a valid office", (options) => {
    const map = generateOffice(options);
    const collision = buildCollision(map);
    expect(map.ground).toHaveLength(map.width * map.height);
    expect(isWalkable(collision, map.spawn.x, map.spawn.y)).toBe(true);
    expect(new Set(map.areas.map((a) => a.id)).size).toBe(map.areas.length);
    for (const area of map.areas) {
      expect(isWalkable(collision, area.seat.x, area.seat.y), `${area.id} seat`).toBe(true);
      const path = findPath(collision, map.spawn, area.seat);
      expect(path.at(-1) ?? map.spawn, `${area.id} is reachable`).toEqual(area.seat);
      if (area.kind === "desk") expect(areaAt(map, area.seat.x, area.seat.y)?.id).toBe(area.id);
    }
    for (const o of map.objects) {
      expect(o.x >= 0 && o.y >= 0 && o.x + o.w <= map.width && o.y + o.h <= map.height, o.id).toBe(true);
    }
  });

  it("builds only the kind of desk each layout promises", () => {
    const kinds = (layout: LayoutId) =>
      new Set(
        generateOffice({ layout, size: "medium", theme: "costa" })
          .areas.filter((a) => a.kind === "desk")
          .map((a) => a.deskType),
      );
    expect(kinds("open")).toEqual(new Set(["open"]));
    expect(kinds("private")).toEqual(new Set(["private"]));
    expect(kinds("hybrid")).toEqual(new Set(["open", "private"]));
  });

  it("does not leave two solid objects on the same tile", () => {
    for (const options of all) {
      const map = generateOffice(options);
      const seen = new Set<number>();
      for (const o of map.objects.filter((x) => x.solid)) {
        for (let y = o.y; y < o.y + o.h; y++)
          for (let x = o.x; x < o.x + o.w; x++) {
            const key = y * map.width + x;
            expect(seen.has(key), `${o.id} ${o.type} at ${x},${y}`).toBe(false);
            seen.add(key);
          }
      }
    }
  });
});

describe("findPath", () => {
  const map = generateOffice({ layout: "hybrid", size: "small", theme: "costa" });
  const c = buildCollision(map);
  const room = map.areas.find((a) => a.kind === "meeting");
  if (!room) throw new Error("no room");

  it("moves one tile at a time over free tiles", () => {
    let last = map.spawn;
    for (const p of findPath(c, map.spawn, room.seat)) {
      expect(Math.abs(p.x - last.x) + Math.abs(p.y - last.y)).toBe(1);
      expect(isWalkable(c, p.x, p.y)).toBe(true);
      last = p;
    }
  });

  it("stops outside when the room is closed", () => {
    const path = findPath(c, map.spawn, room.seat, (x, y) => areaAt(map, x, y)?.id === room.id);
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) expect(areaAt(map, p.x, p.y)?.id).not.toBe(room.id);
  });

  it("returns nothing when already there", () => {
    expect(findPath(c, map.spawn, map.spawn)).toEqual([]);
  });
});
