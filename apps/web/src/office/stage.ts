import { areaAt, distance, type Point, TILE } from "@cluster/shared";
import { t } from "../lib/i18n.ts";
import { usePrefs } from "../lib/prefs.ts";
import { play } from "../lib/sounds.ts";
import { send } from "./connection.ts";
import { askToEnter, goToPerson } from "./events.ts";
import { loudness, useMedia } from "./media.ts";
import { myself, type Person, setUi, toast, useOffice } from "./store.ts";
import { type Actor, OfficeView, type Scene } from "./view.ts";
import { Walker } from "./walker.ts";

/** Below this zoom, people are easier to find as badges than as small avatars. */
const SIMPLE_ZOOM = 0.72;

/** The office on the screen: joins the drawing, my avatar and the mouse. There is one at a time. */
export class Stage {
  readonly walker: Walker;
  readonly view: OfficeView;
  /** The camera follows me until I drag the map. */
  free = false;
  #hover: Point | null = null;
  #frame = 0;
  #observer: ResizeObserver;
  #abort = new AbortController();
  #emote = 0;
  #line = "";
  #drawn: unknown[] = [];
  #fonts = false;
  #pointers = new Map<number, Point>();
  #dragged = 0;
  #beacon = 0;
  #labels: { key: unknown[]; value: Map<string, string> } = { key: [], value: new Map() };

  constructor(readonly canvas: HTMLCanvasElement) {
    const entry = useOffice.getState().entry;
    if (!entry) throw new Error("The office opens after connecting");
    const { map } = entry.workspace;
    this.view = new OfficeView(canvas, map);
    this.walker = new Walker(map, askToEnter);
    this.view.camera = { x: map.spawn.x * TILE, y: map.spawn.y * TILE, zoom: innerWidth < 700 ? 1.25 : 1.75 };
    this.#observer = new ResizeObserver(() => this.view.resize(canvas.clientWidth, canvas.clientHeight));
    this.#observer.observe(canvas);
    // Labels drawn before the font arrives use another one.
    void document.fonts.ready.then(() => (this.#fonts = true));
    this.#listen();
    this.#frame = requestAnimationFrame(this.#loop);
  }

  stop() {
    cancelAnimationFrame(this.#frame);
    this.#observer.disconnect();
    this.#abort.abort();
  }

  mode(): Scene["mode"] {
    const { view } = usePrefs.getState();
    if (view !== "auto") return view;
    return this.view.camera.zoom < SIMPLE_ZOOM ? "simplified" : "immersive";
  }

  center() {
    this.free = false;
  }
  zoom(factor: number) {
    this.view.zoomAt(factor);
  }
  /** Shows where I am with a ring that closes in on me. */
  locate() {
    this.center();
    this.#beacon = performance.now();
  }

  scene(): Scene {
    const s = useOffice.getState();
    const { speaking } = useMedia.getState();
    const actors: Actor[] = [];
    // First names keep the labels of neighbors apart. When two people share one, both show an initial as well.
    const names = new Map<string, number>();
    const parts = (name: string) => name.trim().split(/\s+/);
    for (const p of Object.values(s.people)) {
      const [first = ""] = parts(p.name);
      names.set(first, (names.get(first) ?? 0) + 1);
    }
    for (const p of Object.values(s.people)) {
      const me = p.id === s.meId;
      // Somebody who is away is not on the map. I still see myself, to know where I will come back.
      if (p.status === "away" && !me) continue;
      const [first = "", last = ""] = parts(p.name);
      const name = (names.get(first) ?? 0) > 1 && last ? `${first} ${last[0]}.` : first;
      actors.push({ ...p, name, ...(me ? this.walker.at : {}), me, speaking: speaking.has(p.id) });
    }
    return {
      actors,
      locked: new Set(Object.keys(s.locks)),
      labels: this.#labelsOf(),
      path: this.walker.path,
      hover: this.#hover,
      mode: this.mode(),
    };
  }

  #labelsOf() {
    const { desks, entry } = useOffice.getState();
    const lang = usePrefs.getState().lang;
    if (this.#labels.key[0] === desks && this.#labels.key[1] === lang) return this.#labels.value;
    const value = new Map<string, string>();
    for (const area of entry?.workspace.map.areas ?? []) {
      if (area.kind === "desk") value.set(area.id, desks[area.id]?.name.split(" ")[0] ?? "");
      else if (area.kind === "meeting") value.set(area.id, `${area.name} (${area.capacity})`);
      else value.set(area.id, area.name);
    }
    this.#labels = { key: [desks, lang], value };
    return value;
  }

  #loop = (now: number) => {
    this.#frame = requestAnimationFrame(this.#loop);
    this.walker.tick(now);
    const { emotes, meId, nearbyChat } = useOffice.getState();
    const line = nearbyChat.at(-1);
    if (line && line.id !== this.#line) {
      this.#line = line.id;
      this.view.say(line.from, line.text);
    }
    for (const e of emotes) {
      if (e.id <= this.#emote) continue;
      this.#emote = e.id;
      this.view.emote(e.from, e.emote);
    }
    const me = this.view.shownAt(meId);
    const { camera } = this.view;
    if (me && !this.free) {
      const dx = (me.x + 0.5) * TILE - camera.x;
      const dy = me.y * TILE - camera.y;
      // The last bit in one go, so that the camera comes to rest.
      const k = Math.abs(dx) + Math.abs(dy) < 0.4 ? 1 : 0.14;
      camera.x += dx * k;
      camera.y += dy * k;
    }
    const ringing = now - this.#beacon < 1500;
    if (!this.#changed() && !this.view.animating && !ringing) return;
    this.view.draw(now, this.scene());
    if (me && ringing) this.view.ring(me, (now - this.#beacon) / 1500);
  };

  /** Whether the picture would come out different. People leave the office open all day, so a still office costs nothing. */
  #changed(): boolean {
    const s = useOffice.getState();
    const { camera, width, height } = this.view;
    const { at, path } = this.walker;
    const now = [
      s.people,
      s.locks,
      s.desks,
      useMedia.getState().speaking,
      usePrefs.getState(),
      this.#hover ? `${Math.floor(this.#hover.x)},${Math.floor(this.#hover.y)}` : "",
      at.x,
      at.y,
      path.length,
      camera.x,
      camera.y,
      camera.zoom,
      width,
      height,
      this.#fonts,
    ];
    const same = now.every((v, i) => v === this.#drawn[i]);
    this.#drawn = now;
    return !same;
  }

  // ── Mouse and touch ───────────────────────────────────────────────────────

  #at = (e: { clientX: number; clientY: number }): Point => {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  #listen() {
    const { canvas, view } = this;
    const options = { signal: this.#abort.signal };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        canvas.setPointerCapture(e.pointerId);
        this.#pointers.set(e.pointerId, this.#at(e));
        this.#dragged = 0;
        setUi({ card: null, desk: null, statusMenu: false });
      },
      options,
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        const p = this.#at(e);
        const before = this.#pointers.get(e.pointerId);
        if (!before) {
          const tile = view.toTile(p.x, p.y);
          const person = view.hit(p.x, p.y, this.scene());
          canvas.style.cursor = person || this.#deskAt(tile) ? "pointer" : "";
          this.#hover = person || e.pointerType === "touch" ? null : tile;
          return;
        }
        const others = [...this.#pointers].filter(([id]) => id !== e.pointerId).map(([, q]) => q);
        const other = others[0];
        if (other) {
          const factor = distance(p, other) / Math.max(1, distance(before, other));
          view.zoomAt(factor, (p.x + other.x) / 2, (p.y + other.y) / 2);
          this.#dragged = 99;
        } else {
          this.#dragged += Math.abs(p.x - before.x) + Math.abs(p.y - before.y);
          if (this.#dragged > 6) {
            this.free = true;
            this.#hover = null;
            canvas.style.cursor = "grabbing";
            view.camera.x -= (p.x - before.x) / view.camera.zoom;
            view.camera.y -= (p.y - before.y) / view.camera.zoom;
            view.clamp();
          }
        }
        this.#pointers.set(e.pointerId, p);
      },
      options,
    );
    const release = (e: PointerEvent) => {
      this.#pointers.delete(e.pointerId);
      canvas.style.cursor = "";
    };
    canvas.addEventListener("pointerup", release, options);
    canvas.addEventListener("pointercancel", release, options);
    canvas.addEventListener("pointerleave", () => (this.#hover = null), options);
    canvas.addEventListener(
      "click",
      (e) => {
        if (this.#dragged > 6) return;
        const p = this.#at(e);
        const person = view.hit(p.x, p.y, this.scene());
        if (person) return void setUi({ card: { id: person.id, x: e.clientX, y: e.clientY } });
        const tile = view.toTile(p.x, p.y);
        const desk = this.#deskAt(tile);
        if (desk) return setUi({ desk: { id: desk.id, x: e.clientX, y: e.clientY } });
        // With a finger, one tap is enough to walk. With a mouse it takes a double click.
        if ((e as PointerEvent).pointerType === "touch") {
          this.center();
          this.walker.goTo({ x: Math.floor(tile.x), y: Math.floor(tile.y) });
        }
      },
      options,
    );
    canvas.addEventListener(
      "dblclick",
      (e) => {
        const p = this.#at(e);
        const person = view.hit(p.x, p.y, this.scene());
        setUi({ desk: null, card: null });
        if (person && !person.me) return goToPerson(this.walker, person.id);
        const tile = view.toTile(p.x, p.y);
        this.center();
        this.walker.goTo({ x: Math.floor(tile.x), y: Math.floor(tile.y) });
      },
      options,
    );
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const p = this.#at(e);
        view.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), p.x, p.y);
      },
      { ...options, passive: false },
    );
  }

  #deskAt(tile: Point) {
    const area = areaAt(this.view.map, Math.floor(tile.x), Math.floor(tile.y));
    return area?.kind === "desk" ? area : undefined;
  }

  // ── Places ────────────────────────────────────────────────────────────────

  goToArea(id: string) {
    const area = this.view.map.areas.find((a) => a.id === id);
    if (!area) return;
    this.center();
    const group = `area:${id}`;
    const { locks, admitted } = useOffice.getState();
    if (locks[group] && myself()?.group !== group && !admitted.includes(group)) return askToEnter(group);
    const { people, meId } = useOffice.getState();
    const taken = Object.values(people).some((p) => p.id !== meId && p.x === area.seat.x && p.y === area.seat.y);
    if (taken) this.walker.goNextTo(area.seat);
    else this.walker.goTo(area.seat);
  }
  goToDesk() {
    const { desks, meId } = useOffice.getState();
    const mine = Object.keys(desks).find((id) => desks[id]?.owner === meId);
    if (mine) this.goToArea(mine);
    else toast(t("desk.none"));
  }
  /** `person:<id>` or `area:<id>`, as links and invitations carry it. */
  goToPlace(where: string) {
    const [kind, ...rest] = where.split(":");
    const id = rest.join(":");
    if (kind === "area") this.goToArea(id);
    if (kind === "person") goToPerson(this.walker, id);
  }
}

let stage: Stage | undefined;
export const getStage = () => stage;
export function openStage(canvas: HTMLCanvasElement): () => void {
  const opened = new Stage(canvas);
  stage = opened;
  return () => {
    opened.stop();
    if (stage === opened) stage = undefined;
  };
}

// ── Conversations around me ─────────────────────────────────────────────────

export type Nearby = { id: string; people: Person[]; heard: boolean };

/** Conversations on the open floor that are close enough to overhear, and are not mine. */
export function nearbyConversations(): Nearby[] {
  const { people } = useOffice.getState();
  const { hearing, quiet } = usePrefs.getState();
  const me = myself();
  if (me?.group !== "open" || me.status !== "active" || quiet) return [];
  const all = new Map<string, Person[]>();
  for (const p of Object.values(people)) {
    if (p.group !== "open" || p.conversation === me.conversation) continue;
    all.set(p.conversation, [...(all.get(p.conversation) ?? []), p]);
  }
  return [...all]
    .filter(([, list]) => list.length > 1 && list.some((p) => distance(p, me) < hearing))
    .map(([id, list]) => ({ id, people: list, heard: list.some((p) => loudness(me, p) > 0) }));
}

/** Rings once for each conversation that comes within earshot, when I chose to be asked first. */
export function announceNearby(): () => void {
  let known = new Set<string>();
  return useOffice.subscribe((now, old) => {
    if (now.people === old.people) return;
    // The chat of a meeting ends with the meeting.
    const me = now.people[now.meId];
    const before = old.people[now.meId];
    const alone = !Object.values(now.people).some((p) => p !== me && p.conversation === me?.conversation);
    if (now.meetingChat.length && (alone || me?.group !== before?.group)) useOffice.setState({ meetingChat: [] });
    const near = nearbyConversations();
    const ids = new Set(near.flatMap((n) => n.people.map((p) => p.id)));
    if (!usePrefs.getState().autoListen && near.some((n) => n.people.every((p) => !known.has(p.id)))) play("nearby");
    known = ids;
    // Leaving a conversation behind forgets what I chose about it.
    const { silenced, listening } = useMedia.getState();
    if ([...silenced, ...listening].some((id) => !ids.has(id)))
      useMedia.setState({
        silenced: new Set([...silenced].filter((id) => ids.has(id))),
        listening: new Set([...listening].filter((id) => ids.has(id))),
      });
  });
}

export const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || document.querySelector("dialog[open]") !== null;
};
export const setStatus = (status: "active" | "busy" | "away") => send("status", { status });
