import {
  avatarFor,
  buildCollision,
  type Emote,
  findPath,
  generateOffice,
  groupOf,
  isWalkable,
  openConversations,
  type Point,
  STEP_MS,
  TILE,
} from "@cluster/shared";
import { type Actor, OfficeView, type Scene } from "./view.ts";

const NAMES = ["Ana", "Beto", "Carla", "Diego", "Elisa", "Fer", "Gael", "Hilda", "Iker"];
const OPTIONS = { teamAreasAsRooms: false, privateDesks: new Set<string>(), floorLocks: [] };
const EMOTES: Emote[] = ["wave", "laugh", "thumbs", "party", "clap"];

type Walking = Actor & { path: Point[]; next: number; rest: number };

/**
 * The office of the home page. People here are made up, but the map, the paths and the rules of who talks to whom
 * are the ones the real office uses.
 */
export function startDemo(canvas: HTMLCanvasElement, labels: { you: string; lang: "es" | "en" }): () => void {
  const map = generateOffice({ layout: "hybrid", theme: "costa", size: "small", lang: labels.lang });
  const collision = buildCollision(map);
  const view = new OfficeView(canvas, map);
  const places = map.areas.filter((a) => a.kind !== "team").map((a) => a.seat);
  const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)] as T;

  const person = (id: string, name: string, at: Point): Walking => ({
    id,
    name,
    avatar: JSON.stringify(avatarFor(`demo-${name}`)),
    ...at,
    status: "active",
    group: "",
    conversation: "",
    path: [],
    next: 0,
    rest: performance.now() + Math.random() * 5000,
  });
  const you: Walking = { ...person("you", labels.you, map.spawn), me: true, rest: Number.POSITIVE_INFINITY };
  const people = [you, ...NAMES.map((name, i) => person(name, name, places[(i * 5) % places.length] as Point))];

  const near = (p: Point) => {
    for (let i = 0; i < 20; i++) {
      const to = { x: p.x + Math.floor(Math.random() * 3) - 1, y: p.y + Math.floor(Math.random() * 3) - 1 };
      if (isWalkable(collision, to.x, to.y) && !people.some((o) => o.x === to.x && o.y === to.y)) return to;
    }
    return p;
  };

  let nextEmote = performance.now() + 2500;
  const live = (now: number) => {
    let moved = false;
    for (const p of people) {
      if (!p.path.length && now > p.rest) {
        // Half of the time they look for company, which is what makes the clusters.
        const to = Math.random() < 0.5 ? near(pick(people)) : near(pick(places));
        p.path = findPath(collision, p, to);
        p.rest = now + 4000 + Math.random() * 9000;
      }
      const step = p.path[0];
      if (step && now >= p.next) {
        p.path.shift();
        p.x = step.x;
        p.y = step.y;
        p.next = now + STEP_MS * (p.me ? 1 : 1.6);
        moved = true;
        if (!p.path.length && !p.me) p.rest = now + 5000 + Math.random() * 9000;
      }
    }
    if (moved || !you.group) {
      for (const p of people) p.group = groupOf(map, p, OPTIONS);
      const open = openConversations(people.filter((p) => p.group === "open"));
      for (const p of people) p.conversation = p.group === "open" ? `open:${open.get(p.id)}` : p.group;
    }
    const turn = Math.floor(now / 1700);
    const talking = new Map<string, Walking[]>();
    for (const p of people) talking.set(p.conversation, [...(talking.get(p.conversation) ?? []), p]);
    for (const list of talking.values())
      for (const [i, p] of list.entries()) p.speaking = list.length > 1 && !p.me && i === turn % list.length;
    if (now > nextEmote) {
      nextEmote = now + 1800 + Math.random() * 3000;
      view.emote(pick(people.slice(1)).id, pick(EMOTES));
    }
  };

  const labelsOf = new Map(map.areas.filter((a) => a.kind !== "desk" && a.kind !== "team").map((a) => [a.id, a.name]));
  const scene: Scene = { actors: people, locked: new Set(), labels: labelsOf, mode: "immersive" };

  const fit = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    view.resize(w, h);
    // On wide screens the text covers the left side, so the building moves to the right.
    const side = w > 900 ? Math.min(520, w * 0.4) : 0;
    const zoom = Math.max((w - side) / ((map.width - 4) * TILE), h / ((map.height - 5) * TILE));
    view.camera = { zoom, x: (map.width * TILE) / 2 - side / 2 / zoom, y: (map.height * TILE) / 2 };
  };
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(canvas);

  const onClick = (e: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    const to = view.toTile(e.clientX - box.left, e.clientY - box.top);
    you.path = findPath(collision, you, { x: Math.floor(to.x), y: Math.floor(to.y) });
  };
  canvas.addEventListener("click", onClick);

  let frame = 0;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    // With reduced motion the others stay in place, and you still can walk.
    if (view.still) for (const p of people) if (!p.me) p.rest = Number.POSITIVE_INFINITY;
    live(now);
    scene.path = you.path;
    view.draw(now, scene);
  };
  frame = requestAnimationFrame(loop);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    canvas.removeEventListener("click", onClick);
  };
}
