import { EMOTE_ICONS } from "@cluster/shared";
import { useEffect, useRef, useState, type WheelEvent } from "react";
import { useT } from "../lib/i18n.ts";
import { type Feed, useMedia } from "../office/media.ts";
import { type Person as Someone, setUi, useOffice, useUi } from "../office/store.ts";
import { Icon } from "./icons.tsx";
import { IconButton, Person } from "./kit.tsx";

export function VideoTile({ feed, mirrored }: { feed: Feed; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key says when the video changes; `attach` is new every time.
  useEffect(() => (ref.current ? feed.attach(ref.current) : undefined), [feed.key]);
  return <video ref={ref} className={mirrored ? "mirrored" : ""} autoPlay playsInline muted />;
}

/** Somebody in my conversation: their camera, or their avatar while it is off. */
export function PersonTile({ person, feed, me }: { person: Someone; feed?: Feed; me?: boolean }) {
  const t = useT();
  const speaking = useMedia((s) => s.speaking.has(person.id));
  return (
    <figure className={`tile ${speaking ? "speaking" : ""}`}>
      <button
        type="button"
        className="tile-face"
        aria-label={t("person.open", { name: person.name })}
        onClick={(e) => setUi({ card: { id: person.id, x: e.clientX, y: e.clientY } })}
      >
        {feed ? <VideoTile feed={feed} mirrored={me} /> : <Person avatar={person.avatar} scale={2} head />}
      </button>
      <figcaption>
        {!person.mic && <Icon name="micOff" size={12} />}
        <span>{me ? t("you") : person.name}</span>
        {person.hand && <b aria-label={t("hand.raised")}>✋</b>}
        <Reaction id={person.id} />
      </figcaption>
    </figure>
  );
}

function Reaction({ id }: { id: string }) {
  const last = useOffice((s) => s.emotes.findLast((e) => e.from === id));
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setSeen(last.id), 2600);
    return () => clearTimeout(timer);
  }, [last]);
  if (!last || last.id <= seen || Date.now() - last.at > 3000) return null;
  return (
    <span key={last.id} className="reaction">
      {EMOTE_ICONS[last.emote]}
    </span>
  );
}

const MAX_SCALE = 6;

/** One shared screen at full size. The wheel zooms where the pointer is, and dragging moves the picture. */
export function ScreenStage({ feed, name }: { feed: Feed; name: string }) {
  const t = useT();
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement>(null);
  const limit = (scale: number, x: number, y: number) => {
    const w = box.current?.clientWidth ?? 0;
    const h = box.current?.clientHeight ?? 0;
    return { scale, x: Math.min(0, Math.max(w * (1 - scale), x)), y: Math.min(0, Math.max(h * (1 - scale), y)) };
  };
  const zoomAt = (factor: number, px: number, py: number) =>
    setZoom((z) => {
      const scale = Math.min(MAX_SCALE, Math.max(1, z.scale * factor));
      const k = scale / z.scale;
      return limit(scale, px - (px - z.x) * k, py - (py - z.y) * k);
    });
  const fromCenter = (factor: number) =>
    zoomAt(factor, (box.current?.clientWidth ?? 0) / 2, (box.current?.clientHeight ?? 0) / 2);
  const wheel = (e: WheelEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top);
  };
  return (
    <section className="screen-stage" aria-label={t("screen.of", { name })}>
      <div
        ref={box}
        className="screen-view"
        onWheel={wheel}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => e.buttons === 1 && setZoom((z) => limit(z.scale, z.x + e.movementX, z.y + e.movementY))}
      >
        <div style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` }}>
          <VideoTile feed={feed} />
        </div>
      </div>
      <footer>
        <span>{t("screen.of", { name })}</span>
        <IconButton icon="minus" label={t("zoom.out")} onClick={() => fromCenter(1 / 1.4)} disabled={zoom.scale === 1} />
        <output>{Math.round(zoom.scale * 100)}%</output>
        <IconButton icon="plus" label={t("zoom.in")} onClick={() => fromCenter(1.4)} />
        <IconButton icon="close" label={t("screen.shrink")} onClick={() => setUi({ stage: null })} />
      </footer>
    </section>
  );
}

/** A shared screen in small. Opens large on click. */
export function ScreenThumb({ feed, name }: { feed: Feed; name: string }) {
  const t = useT();
  const big = useUi((s) => s.stage === feed.key);
  return (
    <figure className={`tile screen-thumb ${big ? "big" : ""}`}>
      <button
        type="button"
        className="tile-face"
        aria-label={t("screen.enlarge", { name })}
        onClick={() => setUi({ stage: big ? null : feed.key })}
      >
        <VideoTile feed={feed} />
      </button>
      <figcaption>
        <Icon name="screen" size={12} />
        <span>{name}</span>
      </figcaption>
    </figure>
  );
}
