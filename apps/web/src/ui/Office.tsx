import { type Avatar, areaAt, can, EMOTE_ICONS, EMOTES, type Emote, type Role, TILE } from "@cluster/shared";
import { type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Key, useT } from "../lib/i18n.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { go } from "../lib/router.ts";
import { disconnect, send } from "../office/connection.ts";
import { copyRoomLink } from "../office/links.ts";
import { allowSound, listen, setDevice, setScreen, silence, toggle, toggleBoth, useMedia } from "../office/media.ts";
import { announceNearby, getStage, nearbyConversations, openStage, setStatus, typing } from "../office/stage.ts";
import { dismiss, type Person as Someone, setUi, useMe, useOffice, useUi } from "../office/store.ts";
import { AvatarEditor } from "./AvatarEditor.tsx";
import { DeskCard, PersonCard } from "./cards.tsx";
import { Icon } from "./icons.tsx";
import { Button, Dialog, IconButton, Person } from "./kit.tsx";
import { Palette, Shortcuts } from "./Palette.tsx";
import { ChatPanel, PeoplePanel } from "./panels.tsx";
import { InviteDialog, SettingsDialog, StatusMenu } from "./settings.tsx";
import { PersonTile, ScreenStage, ScreenThumb } from "./video.tsx";

export function Office() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ui = useUi();
  const link = useOffice((s) => s.link);
  const t = useT();
  const me = useMe();

  useLayoutEffect(() => (canvas.current ? openStage(canvas.current) : undefined), []);
  useEffect(announceNearby, []);
  useKeyboard();

  const conversation = useConversation();
  const inMeeting = ui.meeting && conversation.length > 0;
  return (
    <div className={`office ${ui.panel ? "with-panel" : ""} ${me?.status === "away" ? "is-away" : ""}`}>
      <canvas ref={canvas} className="floor" tabIndex={0} aria-label={t("office.canvas")} />
      <Heading />
      <Strip people={conversation} meeting={inMeeting} />
      <Listening />
      {!ui.stage && !inMeeting && <Corner />}
      <Dock conversation={conversation} />
      {ui.panel === "people" && <PeoplePanel />}
      {ui.panel === "chat" && <ChatPanel />}
      {ui.panel === "settings" && <SettingsDialog />}
      {ui.card && <PersonCard key={ui.card.id} {...ui.card} />}
      {ui.desk && <DeskCard {...ui.desk} />}
      {ui.statusMenu && <StatusMenu />}
      {ui.palette && <Palette />}
      {ui.shortcuts && <Shortcuts />}
      {ui.invite && <InviteDialog />}
      {ui.avatar && me && <AvatarDialog me={me} />}
      {ui.nearbyInput && <NearbyInput />}
      <Toasts />
      {me?.status === "away" && (
        <div className="away">
          <p>{t("away.text")}</p>
          <Button look="main" onClick={() => setStatus("active")}>
            {t("away.back")}
          </Button>
        </div>
      )}
      {link === "reconnecting" && (
        <div className="banner" role="status">
          {t("reconnecting")}
        </div>
      )}
    </div>
  );
}

/** People in my conversation, with me first. */
function useConversation(): Someone[] {
  const people = useOffice((s) => s.people);
  const meId = useOffice((s) => s.meId);
  return useMemo(() => {
    const me = people[meId];
    if (!me?.conversation) return [];
    const others = Object.values(people).filter((p) => p.id !== meId && p.conversation === me.conversation);
    others.sort((a, b) => Number(b.hand) - Number(a.hand) || a.name.localeCompare(b.name));
    return [me, ...others];
  }, [people, meId]);
}

function useKeyboard() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const command = e.ctrlKey || e.metaKey;
      if (command && e.code === "KeyK" && !e.shiftKey) {
        e.preventDefault();
        return setUi({ palette: !useUi.getState().palette });
      }
      if (typing(e)) return;
      if (command) {
        const run = {
          KeyD: () => (e.shiftKey ? void toggleBoth() : getStage()?.goToDesk()),
          KeyO: () => setStatus("active"),
          KeyI: () => setStatus("busy"),
          KeyU: () => setStatus("away"),
        }[e.code];
        // With Shift, the browser keeps its own tools, such as the inspector.
        if (!run || (e.shiftKey && e.code !== "KeyD")) return;
        e.preventDefault();
        return run();
      }
      if (e.altKey) return;
      const stage = getStage();
      // On a focused button, the arrow keys and letters still walk. Space and Enter stay with the button.
      if (stage?.walker.press(e.code, e.shiftKey)) {
        e.preventDefault();
        return stage.center();
      }
      if (e.repeat) return;
      const emote = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      if (emote) return react(EMOTES[Number(emote[1]) - 1] as Emote);
      if (e.key === "/") {
        e.preventDefault();
        return setUi({ nearbyInput: true });
      }
      if (e.key === "Escape") return setUi({ card: null, desk: null, statusMenu: false, stage: null, meeting: false });
      if (e.code === "KeyF") react("party");
      if (e.code === "KeyZ") react("dance");
      if (e.code === "KeyL") stage?.locate();
    };
    const up = (e: KeyboardEvent) => getStage()?.walker.release(e.code, e.shiftKey);
    const blur = () => getStage()?.walker.releaseAll();
    addEventListener("keydown", down);
    addEventListener("keyup", up);
    addEventListener("blur", blur);
    return () => {
      removeEventListener("keydown", down);
      removeEventListener("keyup", up);
      removeEventListener("blur", blur);
    };
  }, []);
}

const react = (emote: Emote) => send("emote", { emote });

// ── Top: where I am and who is with me ──────────────────────────────────────

function Heading() {
  const t = useT();
  const name = useOffice((s) => s.entry?.workspace.name);
  const online = useOffice((s) => Object.keys(s.people).length);
  const place = useOffice((s) => {
    const me = s.people[s.meId];
    return me && s.entry ? areaAt(s.entry.workspace.map, me.x, me.y)?.name : undefined;
  });
  const live = useMedia((s) => s.live);
  const announcing = useMedia((s) => s.announcing);
  const needsClick = useMedia((s) => s.needsClick);
  const error = useMedia((s) => s.error);
  return (
    <div className="heading">
      <button
        type="button"
        className="office-name"
        onClick={() => setUi({ panel: useUi.getState().panel === "people" ? null : "people" })}
      >
        <strong>{name}</strong>
        <span>
          {place && `${place}, `}
          {t("people.count", { n: online })}
        </span>
      </button>
      {live && (
        <p className="live" role="status">
          <Icon name="horn" size={18} />
          {announcing ? t("announce.you") : t("announce.by", { name: live.name })}
        </p>
      )}
      {error && (
        <p className="live problem" role="alert">
          {t(`media.${error}`)}
          <button type="button" onClick={() => useMedia.setState({ error: null })}>
            {t("close")}
          </button>
        </p>
      )}
      {needsClick && (
        <Button look="main" onClick={() => void allowSound()}>
          {t("sound.allow")}
        </Button>
      )}
    </div>
  );
}

/** The faces of my conversation: a strip over the office, or the whole window in meeting view. */
function Strip({ people, meeting }: { people: Someone[]; meeting: boolean }) {
  const t = useT();
  const feeds = useMedia((s) => s.feeds);
  const stage = useUi((s) => s.stage);
  const hideSelf = usePrefs((s) => s.hideSelf);
  const [me] = people;
  const live = useMedia((s) => s.live?.by);
  const speaker = useOffice((s) => (live && live !== s.meId ? s.people[live] : undefined));
  const listed = speaker && !people.includes(speaker) ? [speaker, ...people] : people;
  if (!me || (listed.length < 2 && !feeds.length)) return null;

  const nameOf = (id: string) => (id === me.id ? t("you") : (listed.find((p) => p.id === id)?.name ?? ""));
  const screens = feeds.filter((f) => f.kind === "screen" && listed.some((p) => p.id === f.person));
  const big = screens.find((f) => f.key === stage) ?? (meeting ? screens[0] : undefined);
  const faces = listed.filter((p) => p !== me || !hideSelf);
  return (
    <div className={`strip ${meeting ? "meeting" : ""} ${big ? "has-stage" : ""}`} data-count={faces.length + screens.length}>
      {big && <ScreenStage key={big.key} feed={big} name={nameOf(big.person)} />}
      <div className="faces">
        {screens
          .filter((f) => f !== big)
          .map((f) => (
            <ScreenThumb key={f.key} feed={f} name={nameOf(f.person)} />
          ))}
        {faces.map((p) => (
          <PersonTile key={p.id} person={p} me={p === me} feed={feeds.find((f) => f.person === p.id && f.kind === "cam")} />
        ))}
      </div>
    </div>
  );
}

/** Conversations close to me, with ways to join, listen or silence them. */
function Listening() {
  const t = useT();
  useOffice((s) => s.people);
  useMedia((s) => s.silenced);
  useMedia((s) => s.listening);
  usePrefs((s) => s.hearing);
  const autoListen = usePrefs((s) => s.autoListen);
  const near = nearbyConversations();
  if (!near.length) return null;
  return (
    <ul className="listening" aria-label={t("near.title")}>
      {near.slice(0, 3).map(({ id, people, heard }) => {
        const ids = people.map((p) => p.id);
        const hear = (on: boolean) => {
          silence(ids, !on && autoListen);
          listen(ids, on);
        };
        return (
          <li key={id}>
            <span className={heard ? "heard" : ""}>{people.map((p) => p.name.split(" ")[0]).join(", ")}</span>
            <button type="button" onClick={() => getStage()?.walker.goNextTo(people[0] as Someone)}>
              {t("near.join")}
            </button>
            <button type="button" onClick={() => hear(!heard)}>
              {t(heard ? "near.silence" : "near.listen")}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ── Bottom right: mini map and zoom ─────────────────────────────────────────

function Corner() {
  const t = useT();
  const minimap = usePrefs((s) => s.minimap);
  const view = usePrefs((s) => s.view);
  const views = ["auto", "immersive", "simplified"] as const;
  return (
    <div className="corner">
      {minimap && <Minimap />}
      <div className="corner-tools">
        <button
          type="button"
          className="view-switch"
          onClick={() => setPrefs({ view: views[(views.indexOf(view) + 1) % 3] })}
          data-tip={t("view.change")}
        >
          {t(`view.${view}`)}
        </button>
        <IconButton
          icon="grid"
          label={t(minimap ? "map.hide" : "map.show")}
          aria-pressed={minimap}
          onClick={() => setPrefs({ minimap: !minimap })}
        />
        <IconButton icon="center" label={t("locate")} keys="L" onClick={() => getStage()?.locate()} />
        <IconButton icon="minus" label={t("zoom.out")} onClick={() => getStage()?.zoom(1 / 1.3)} />
        <IconButton icon="plus" label={t("zoom.in")} onClick={() => getStage()?.zoom(1.3)} />
      </div>
    </div>
  );
}

const MINI = 4;

function Minimap() {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  const map = useOffice((s) => s.entry?.workspace.map);
  const people = useOffice((s) => s.people);
  const meId = useOffice((s) => s.meId);
  const hearing = usePrefs((s) => (s.quiet ? 1.5 : s.hearing));
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !map) return;
    const css = getComputedStyle(ref.current as Element);
    const color = (name: string) => css.getPropertyValue(name).trim();
    ctx.fillStyle = color("--mini-out");
    ctx.fillRect(0, 0, map.width * MINI, map.height * MINI);
    for (let i = 0; i < map.ground.length; i++) {
      const wall = map.walls[i];
      const ground = map.ground[i] as number;
      if (!wall && ground < 2) continue;
      ctx.fillStyle = color(wall ? "--mini-wall" : ground > 3 ? "--mini-room" : "--mini-floor");
      ctx.fillRect((i % map.width) * MINI, Math.floor(i / map.width) * MINI, MINI, MINI);
    }
    const me = people[meId];
    // Everybody inside the circle can hear me on the open floor. In a room, only the people of the room can.
    if (me?.group === "open") {
      ctx.fillStyle = "rgba(255,182,39,.35)";
      ctx.beginPath();
      ctx.arc((me.x + 0.5) * MINI, (me.y + 0.5) * MINI, hearing * MINI, 0, Math.PI * 2);
      ctx.fill();
    } else if (me?.group.startsWith("area:")) {
      const area = map.areas.find((a) => `area:${a.id}` === me.group);
      ctx.fillStyle = "rgba(255,182,39,.55)";
      if (area) ctx.fillRect(area.x * MINI, area.y * MINI, area.w * MINI, area.h * MINI);
    }
    for (const p of Object.values(people)) {
      if (p.status === "away") continue;
      ctx.fillStyle = p.id === meId ? "#12806a" : p.conversation === me?.conversation ? "#c98500" : "#e4572e";
      const r = p.id === meId ? 6 : 5;
      ctx.fillRect((p.x + 0.5) * MINI - r / 2, (p.y + 0.5) * MINI - r / 2, r, r);
    }
  }, [map, people, meId, hearing]);
  if (!map) return null;
  return (
    <canvas
      ref={ref}
      className="minimap"
      width={map.width * MINI}
      height={map.height * MINI}
      role="img"
      aria-label={t("map.label")}
      onClick={(e) => {
        const stage = getStage();
        const box = e.currentTarget.getBoundingClientRect();
        if (!stage) return;
        stage.free = true;
        stage.view.camera.x = ((e.clientX - box.left) / box.width) * map.width * TILE;
        stage.view.camera.y = ((e.clientY - box.top) / box.height) * map.height * TILE;
      }}
    />
  );
}

// ── Bottom: what I can do ───────────────────────────────────────────────────

function Dock({ conversation }: { conversation: Someone[] }) {
  const t = useT();
  const me = useMe();
  const { mic, cam, screen, available, announcing, live } = useMedia();
  const lock = useOffice((s) => (me ? s.locks[me.group] : undefined));
  const announcements = useOffice((s) => s.settings.announcements);
  const [emotes, setEmotes] = useState(false);
  const panel = useUi((s) => s.panel);
  const meeting = useUi((s) => s.meeting);
  if (!me) return null;
  const together = conversation.length > 1;
  const isRoom = me.group.startsWith("area:");
  const canLock = Boolean(lock) || together || isRoom;
  const mayAnnounce = announcements && available && can(me.role as Role, "announce");
  const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
  const place = isRoom ? me.group.slice("area:".length) : "";

  return (
    <div className="dock" role="toolbar" aria-label={t("dock")}>
      <button
        type="button"
        className="me"
        onClick={() => setUi({ statusMenu: !useUi.getState().statusMenu })}
        aria-haspopup="dialog"
      >
        <Person avatar={me.avatar} head />
        <span>
          <strong>{me.name}</strong>
          <small className={`status ${me.status}`}>
            {me.emoji} {me.text || t(`status.${me.status}`)}
          </small>
        </span>
      </button>
      <span className="gap" />
      <IconButton
        icon={mic ? "mic" : "micOff"}
        label={t(mic ? "mic.off" : "mic.on")}
        keys={`${mod}+Shift+D`}
        tone={mic ? "live" : undefined}
        aria-pressed={mic}
        disabled={!available}
        onClick={() => void toggle("mic")}
      />
      <IconButton
        icon={cam ? "cam" : "camOff"}
        label={t(cam ? "cam.off" : "cam.on")}
        keys={`${mod}+Shift+D`}
        tone={cam ? "live" : undefined}
        aria-pressed={cam}
        disabled={!available}
        onClick={() => void toggle("cam")}
      />
      {"getDisplayMedia" in (navigator.mediaDevices ?? {}) && (
        <IconButton
          icon="screen"
          label={t(screen ? "screen.stop" : "screen.share")}
          tone={screen ? "live" : undefined}
          aria-pressed={screen}
          disabled={!available}
          onClick={() => void setScreen(!screen)}
        />
      )}
      <span className="gap" />
      <div className="pop-anchor">
        <IconButton icon="smile" label={t("emotes")} keys="1 - 8" aria-expanded={emotes} onClick={() => setEmotes(!emotes)} />
        {emotes && (
          <div className="emotes">
            {EMOTES.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={t(`emote.${e}` as Key)}
                data-tip={t(`emote.${e}` as Key)}
                onClick={() => react(e)}
              >
                {EMOTE_ICONS[e]}
              </button>
            ))}
          </div>
        )}
      </div>
      <IconButton
        icon="hand"
        label={t(me.hand ? "hand.down" : "hand.up")}
        tone={me.hand ? "voice" : undefined}
        aria-pressed={me.hand}
        onClick={() => send("hand", { up: !me.hand })}
      />
      <IconButton
        icon={lock ? "lock" : "unlock"}
        label={t(lock ? "lock.open" : "lock.close")}
        tone={lock ? "lock" : undefined}
        aria-pressed={Boolean(lock)}
        disabled={!canLock}
        onClick={() => send("lock", { on: !lock })}
      />
      {(together || isRoom) && (
        <IconButton
          icon="grid"
          label={t(meeting ? "meeting.leave" : "meeting.view")}
          aria-pressed={meeting}
          onClick={() => setUi({ meeting: !meeting, stage: null })}
        />
      )}
      {place && me.role !== "guest" && <IconButton icon="link" label={t("room.link")} onClick={() => void copyRoomLink(place)} />}
      {mayAnnounce && (
        <IconButton
          icon="horn"
          label={t(announcing ? "announce.stop" : "announce.start")}
          tone={announcing ? "live" : undefined}
          aria-pressed={announcing}
          disabled={Boolean(live) && !announcing}
          onClick={async () => {
            if (!announcing) await setDevice("mic", true);
            send("announce", { on: !announcing });
          }}
        />
      )}
      <span className="gap" />
      <IconButton
        icon="people"
        label={t("people.title")}
        aria-pressed={panel === "people"}
        onClick={() => setUi({ panel: panel === "people" ? null : "people" })}
      />
      <IconButton
        icon="chat"
        label={t("chat.title")}
        aria-pressed={panel === "chat"}
        onClick={() => setUi({ panel: panel === "chat" ? null : "chat" })}
      />
      <IconButton icon="search" label={t("palette.title")} keys={`${mod}+K`} onClick={() => setUi({ palette: true })} />
      <IconButton icon="gear" label={t("settings.title")} onClick={() => setUi({ panel: "settings" })} />
      <IconButton
        icon="leave"
        label={t("leave")}
        onClick={() => {
          disconnect();
          go(me.role === "guest" ? "/" : "/oficinas");
        }}
      />
    </div>
  );
}

// ── Small windows ───────────────────────────────────────────────────────────

function NearbyInput() {
  const t = useT();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get("text") ?? "").trim();
    if (value) send("nearby", { text: value });
    setUi({ nearbyInput: false });
  };
  return (
    <form className="nearby-input" onSubmit={submit}>
      <input
        name="text"
        aria-label={t("chat.nearby.label")}
        placeholder={t("chat.nearby.label")}
        maxLength={1000}
        autoComplete="off"
        autoFocus
        onKeyDown={(e) => e.key === "Escape" && setUi({ nearbyInput: false })}
        onBlur={() => setUi({ nearbyInput: false })}
      />
    </form>
  );
}

function AvatarDialog({ me }: { me: Someone }) {
  const t = useT();
  // The choice lives here, so that quick changes build on each other and not on what the server last said.
  const [avatar, setAvatar] = useState<Avatar>(() => JSON.parse(me.avatar));
  return (
    <Dialog title={t("avatar.edit")} close={() => setUi({ avatar: false })} wide>
      <AvatarEditor
        avatar={avatar}
        change={(next) => {
          setAvatar(next);
          send("avatar", next);
          if (me.role === "guest") setPrefs({ guestAvatar: next });
        }}
      />
    </Dialog>
  );
}

function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const t = useT();
  return (
    <div className="toasts" role="log" aria-live="polite">
      {toasts.map((n) => (
        <div key={n.id} className={`toast ${n.tone ?? ""}`}>
          <p>{n.text}</p>
          <div className="row">
            {n.actions?.map((a) => (
              <Button
                key={a.label}
                look={a.main ? "main" : "plain"}
                onClick={() => {
                  dismiss(n.id);
                  a.run();
                }}
              >
                {a.label}
              </Button>
            ))}
            {!n.actions && <IconButton icon="close" label={t("close")} onClick={() => dismiss(n.id)} />}
          </div>
        </div>
      ))}
    </div>
  );
}
