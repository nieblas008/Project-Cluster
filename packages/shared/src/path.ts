import { type Collision, isWalkable, type Point } from "./map.ts";

const STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

/**
 * A* over the four neighbours of each tile. Returns the tiles to walk, without the starting one.
 * When the goal is blocked, it walks to the reachable tile closest to it.
 * `closed` lets the caller treat more tiles as walls, such as those of a locked room.
 */
export function findPath(c: Collision, from: Point, to: Point, closed: (x: number, y: number) => boolean = () => false): Point[] {
  const size = c.width * c.height;
  const key = (x: number, y: number) => y * c.width + x;
  const h = (x: number, y: number) => Math.abs(x - to.x) + Math.abs(y - to.y);
  const cost = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(size).fill(-1);
  const done = new Uint8Array(size);
  const start = key(from.x, from.y);
  if (start < 0 || start >= size) return [];
  cost[start] = 0;

  // Buckets by f = g + h. With unit costs f never exceeds size * 2, and buckets beat a heap here.
  const buckets: number[][] = [];
  const push = (node: number, f: number) => {
    const bucket = buckets[f];
    if (bucket) bucket.push(node);
    else buckets[f] = [node];
  };
  push(start, h(from.x, from.y));

  let best = start;
  let bestH = h(from.x, from.y);
  for (let f = 0; f < buckets.length; f++) {
    const bucket = buckets[f];
    if (!bucket) continue;
    while (bucket.length) {
      const node = bucket.pop() as number;
      if (done[node]) continue;
      done[node] = 1;
      const x = node % c.width;
      const y = (node - x) / c.width;
      const left = h(x, y);
      if (left < bestH) {
        best = node;
        bestH = left;
      }
      if (left === 0) return trace(parent, node, start, c.width);
      for (const [dx, dy] of STEPS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!isWalkable(c, nx, ny) || closed(nx, ny)) continue;
        const next = key(nx, ny);
        const g = (cost[node] as number) + 1;
        if (g < (cost[next] as number)) {
          cost[next] = g;
          parent[next] = node;
          push(next, g + h(nx, ny));
        }
      }
    }
  }
  return trace(parent, best, start, c.width);
}

function trace(parent: Int32Array, node: number, start: number, width: number): Point[] {
  const path: Point[] = [];
  for (let n = node; n !== start && n !== -1; n = parent[n] as number) {
    path.push({ x: n % width, y: Math.floor(n / width) });
  }
  return path.reverse();
}
