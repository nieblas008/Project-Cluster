import { distance, type Listener, OPEN_GROUP, type ServerMessages, volumeOf } from "@cluster/shared";
import { type RemoteParticipant, type RemoteTrack, Room, RoomEvent, Track } from "livekit-client";
import { create } from "zustand";
import { usePrefs } from "../lib/prefs.ts";
import { send } from "./connection.ts";
import { myself, type Person, useOffice } from "./store.ts";

/** A camera or a shared screen that can be shown. */
export type Feed = {
  key: string;
  person: string;
  kind: "cam" | "screen";
  attach: (el: HTMLVideoElement) => () => void;
};
export type MediaError = "blocked" | "missing" | "busy" | "connection" | null;

export type MediaState = {
  /** False when the office runs without a media server. */
  available: boolean;
  connected: boolean;
  mic: boolean;
  cam: boolean;
  screen: boolean;
  announcing: boolean;
  live: { by: string; name: string } | null;
  error: MediaError;
  /** The browser waits for a click before it plays sound. */
  needsClick: boolean;
  speaking: ReadonlySet<string>;
  feeds: Feed[];
  /** People of nearby conversations I silenced, or chose to listen to. */
  silenced: ReadonlySet<string>;
  listening: ReadonlySet<string>;
};

const START: MediaState = {
  available: false,
  connected: false,
  mic: false,
  cam: false,
  screen: false,
  announcing: false,
  live: null,
  error: null,
  needsClick: false,
  speaking: new Set(),
  feeds: [],
  silenced: new Set(),
  listening: new Set(),
};
export const useMedia = create<MediaState>()(() => START);
const set = (change: Partial<MediaState>) => useMedia.setState(change);

type Grant = { url: string; token: string } | null;

/** My own microphone, camera and screen. They stay open while I move from one conversation to another. */
const mine: Partial<Record<"mic" | "cam" | "screen" | "screenAudio", MediaStreamTrack>> = {};
const SOURCES = {
  mic: Track.Source.Microphone,
  cam: Track.Source.Camera,
  screen: Track.Source.ScreenShare,
  screenAudio: Track.Source.ScreenShareAudio,
} as const;
type Local = keyof typeof SOURCES;

// ── Connections ─────────────────────────────────────────────────────────────

/** One connection to LiveKit. Changes wait for each other, so quick moves between rooms cannot cross. */
class Line {
  room: Room | undefined;
  #wanted: Grant = null;
  #current: Grant = null;
  #busy = false;

  constructor(
    private carries: () => Local[],
    private onLost: () => void,
  ) {}

  async use(grant: Grant) {
    this.#wanted = grant;
    if (this.#busy) return;
    this.#busy = true;
    while (this.#current !== this.#wanted) {
      const grant = this.#wanted;
      const old = this.room;
      this.room = undefined;
      update();
      await old?.disconnect(false);
      if (grant) {
        const room = this.#open();
        try {
          await room.connect(grant.url, grant.token, { autoSubscribe: false });
          if (grant !== this.#wanted) {
            await room.disconnect(false);
            continue;
          }
          this.room = room;
          set({ error: useMedia.getState().error === "connection" ? null : useMedia.getState().error });
        } catch {
          await room.disconnect(false);
          if (grant === this.#wanted) {
            set({ error: "connection" });
            this.onLost();
          }
        }
      }
      this.#current = grant;
      await this.publish();
      update();
    }
    this.#busy = false;
  }

  #open() {
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      publishDefaults: { simulcast: true, dtx: true, red: true },
      audioOutput: { deviceId: usePrefs.getState().speakerId || undefined },
    });
    room
      .on(RoomEvent.TrackPublished, update)
      .on(RoomEvent.TrackUnpublished, update)
      .on(RoomEvent.TrackMuted, update)
      .on(RoomEvent.TrackUnmuted, update)
      .on(RoomEvent.ParticipantConnected, update)
      .on(RoomEvent.ParticipantDisconnected, update)
      .on(RoomEvent.ActiveSpeakersChanged, update)
      .on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Audio) track.attach();
        update();
      })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        for (const el of track.detach()) if (track.kind === Track.Kind.Audio) el.remove();
        update();
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => set({ needsClick: !room.canPlaybackAudio }))
      .on(RoomEvent.Disconnected, () => {
        if (this.room !== room) return;
        this.room = undefined;
        this.#current = null;
        this.#wanted = null;
        update();
        this.onLost();
      });
    return room;
  }

  /** Makes what LiveKit has from me match my open devices. */
  async publish() {
    const { room } = this;
    if (!room) return;
    const allowed = this.carries();
    for (const kind of Object.keys(SOURCES) as Local[]) {
      const track = allowed.includes(kind) ? mine[kind] : undefined;
      const published = room.localParticipant.getTrackPublication(SOURCES[kind]);
      if (published?.track?.mediaStreamTrack === track) continue;
      try {
        if (published?.track) await room.localParticipant.unpublishTrack(published.track, false);
        if (track && room === this.room) await room.localParticipant.publishTrack(track, { source: SOURCES[kind], name: kind });
      } catch {
        if (room === this.room) set({ error: "connection" });
      }
    }
  }
}

let retry: ReturnType<typeof setTimeout> | undefined;
/** The server signs a new pass for the conversation I am in. */
function askAgain() {
  clearTimeout(retry);
  retry = setTimeout(() => {
    if (useMedia.getState().available) send("mediaAgain", {});
  }, 3500);
}

// While I speak to the whole office, my microphone goes only there. Otherwise people close to me would hear me twice.
const talk = new Line(
  () => (useMedia.getState().announcing ? ["cam", "screen", "screenAudio"] : ["mic", "cam", "screen", "screenAudio"]),
  askAgain,
);
const broadcast = new Line(
  () => (useMedia.getState().announcing ? ["mic", "cam"] : []),
  () => {},
);

const publishAll = () => Promise.all([talk.publish(), broadcast.publish()]);

export function startMedia(available: boolean) {
  set({ available });
  share();
}
export function onMedia(m: ServerMessages["media"]) {
  clearTimeout(retry);
  void talk.use(m.url ? { url: m.url, token: m.token } : null);
}
export function onAnnounce(m: ServerMessages["announce"]) {
  set(
    m.by
      ? { live: { by: m.by, name: m.name }, announcing: m.by === useOffice.getState().meId }
      : { live: null, announcing: false },
  );
  void talk.publish();
  void broadcast.use(m.by ? { url: m.url, token: m.token } : null);
}
export async function stopMedia() {
  clearTimeout(retry);
  for (const kind of Object.keys(mine) as Local[]) drop(kind);
  useMedia.setState(START, true);
  await Promise.all([talk.use(null), broadcast.use(null)]);
}

// ── My devices ──────────────────────────────────────────────────────────────

function drop(kind: Local) {
  mine[kind]?.stop();
  delete mine[kind];
}

/** Tells the office what I have open, so that everybody sees the right icons. */
function share() {
  const { mic, cam, screen } = useMedia.getState();
  send("media", { mic, cam, screen });
  update();
}

const reason = (error: unknown): MediaError => {
  const { name } = error as Error;
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  return "busy";
};

const wanted = { mic: false, cam: false };

async function openDevice(kind: "mic" | "cam"): Promise<MediaStreamTrack> {
  const { micId, camId, noiseSuppression } = usePrefs.getState();
  const ask = (deviceId: string) =>
    navigator.mediaDevices.getUserMedia(
      kind === "mic"
        ? {
            audio: {
              deviceId: deviceId ? { exact: deviceId } : undefined,
              noiseSuppression,
              echoCancellation: true,
              autoGainControl: true,
            },
          }
        : {
            video: {
              deviceId: deviceId ? { exact: deviceId } : undefined,
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 24, max: 30 },
            },
          },
    );
  if (!navigator.mediaDevices) throw new DOMException("", "NotAllowedError");
  const id = kind === "mic" ? micId : camId;
  // The chosen device may be unplugged. Any other is better than none.
  const stream = await ask(id).catch((error) => {
    if (id && reason(error) === "missing") return ask("");
    throw error;
  });
  return stream.getTracks()[0] as MediaStreamTrack;
}

/** Opens or closes the microphone or the camera. Closing it turns off the light of the device too. */
export async function setDevice(kind: "mic" | "cam", on: boolean) {
  wanted[kind] = on;
  if (!on) {
    drop(kind);
    set({ [kind]: false });
    share();
    await publishAll();
    return;
  }
  try {
    const track = await openDevice(kind);
    if (!wanted[kind]) return track.stop();
    drop(kind);
    mine[kind] = track;
    track.addEventListener("ended", () => {
      if (mine[kind] === track) void setDevice(kind, false);
    });
    set({ [kind]: true, error: null });
    share();
    await publishAll();
  } catch (error) {
    wanted[kind] = false;
    set({ [kind]: false, error: reason(error) });
    share();
  }
}
export const toggle = (kind: "mic" | "cam") => setDevice(kind, !wanted[kind]);
export async function toggleBoth() {
  const on = !(wanted.mic || wanted.cam);
  await Promise.all([setDevice("mic", on), setDevice("cam", on)]);
}

export async function setScreen(on: boolean) {
  if (!on) {
    drop("screen");
    drop("screenAudio");
    set({ screen: false });
    share();
    await publishAll();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 15, max: 30 } },
      audio: true,
      systemAudio: "include",
    } as DisplayMediaStreamOptions);
    const [video] = stream.getVideoTracks();
    const [audio] = stream.getAudioTracks();
    if (!video) return;
    video.contentHint = "detail";
    drop("screen");
    drop("screenAudio");
    mine.screen = video;
    if (audio) mine.screenAudio = audio;
    // The browser has its own button to stop sharing.
    video.addEventListener("ended", () => {
      if (mine.screen === video) void setScreen(false);
    });
    set({ screen: true });
    share();
    await publishAll();
  } catch (error) {
    // Closing the picker is a choice, not a failure.
    if ((error as Error).name !== "NotAllowedError") set({ error: reason(error) });
  }
}

export async function listDevices(): Promise<MediaDeviceInfo[]> {
  return (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? [];
}

export async function allowSound() {
  await Promise.all([talk.room?.startAudio(), broadcast.room?.startAudio()]);
  set({ needsClick: false });
}

// ── Who I hear and see ──────────────────────────────────────────────────────

const listener = (me: Person): Listener => {
  const { hearing, quiet } = usePrefs.getState();
  return { ...me, hearing, quiet, busy: me.status === "busy" };
};

/** Volume at which I hear somebody, with my own choices applied. */
export function loudness(me: Person, other: Person): number {
  const { autoListen, dimInBackground, volumes } = usePrefs.getState();
  const { silenced, listening } = useMedia.getState();
  let volume = volumeOf(listener(me), other);
  if (other.conversation !== me.conversation) {
    if (silenced.has(other.id) || (!autoListen && !listening.has(other.id))) return 0;
    if (dimInBackground && document.hidden) volume *= 0.2;
  }
  return volume * (volumes[other.id] ?? 1);
}

function tune(me: Person, participant: RemoteParticipant) {
  const other = useOffice.getState().people[participant.identity];
  const volume = other ? loudness(me, other) : 0;
  const together = Boolean(other) && other?.conversation === me.conversation;
  // Audio stays subscribed a bit beyond the edge, so walking along it does not connect and disconnect all the time.
  const near = other && me.group === OPEN_GROUP && distance(me, other) < usePrefs.getState().hearing + 1.5;
  for (const publication of participant.trackPublications.values()) {
    const { source } = publication;
    if (source === Track.Source.Microphone) {
      if (volume > 0) publication.setSubscribed(true);
      else if (!near) publication.setSubscribed(false);
    } else publication.setSubscribed(together);
  }
  participant.setVolume(volume, Track.Source.Microphone);
  participant.setVolume(together ? volume : 0, Track.Source.ScreenShareAudio);
}

const localFeed = (person: string, kind: "cam" | "screen", track: MediaStreamTrack): Feed => ({
  key: `${person}:${kind}:${track.id}`,
  person,
  kind,
  attach: (el) => {
    el.srcObject = new MediaStream([track]);
    return () => {
      el.srcObject = null;
    };
  },
});

let scheduled = false;
/** Many events come together, so the work happens once for all of them. */
export function update() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    apply();
  });
}

function apply() {
  const me = myself();
  const before = useMedia.getState();
  const feeds: Feed[] = [];
  const speaking = new Set<string>();
  const meId = me?.id ?? "me";
  if (mine.cam) feeds.push(localFeed(meId, "cam", mine.cam));
  if (mine.screen) feeds.push(localFeed(meId, "screen", mine.screen));

  const collect = (participant: RemoteParticipant) => {
    for (const publication of participant.videoTrackPublications.values()) {
      const { track, isSubscribed, isMuted, source } = publication;
      if (!track || !isSubscribed || isMuted) continue;
      feeds.push({
        key: `${participant.identity}:${source}:${publication.trackSid}`,
        person: participant.identity,
        kind: source === Track.Source.ScreenShare ? "screen" : "cam",
        attach: (el) => {
          track.attach(el);
          return () => void track.detach(el);
        },
      });
    }
  };

  if (me && talk.room) {
    for (const participant of talk.room.remoteParticipants.values()) {
      tune(me, participant);
      collect(participant);
    }
    for (const s of talk.room.activeSpeakers) speaking.add(s.identity);
  }
  if (me && broadcast.room && before.live && before.live.by !== me.id) {
    const speaker = broadcast.room.remoteParticipants.get(before.live.by);
    if (speaker) {
      for (const publication of speaker.trackPublications.values()) publication.setSubscribed(true);
      if (!feeds.some((f) => f.person === speaker.identity && f.kind === "cam")) collect(speaker);
    }
  }
  if (broadcast.room) for (const s of broadcast.room.activeSpeakers) if (s.identity === before.live?.by) speaking.add(s.identity);

  const same = <T>(a: Iterable<T>, b: Iterable<T>) => [...a].join() === [...b].join();
  set({
    connected: Boolean(talk.room),
    feeds: same(
      feeds.map((f) => f.key),
      before.feeds.map((f) => f.key),
    )
      ? before.feeds
      : feeds,
    speaking: same(speaking, before.speaking) ? before.speaking : speaking,
  });
}

/** Keeps volumes and subscriptions in step with who moves and with my preferences. Returns how to stop. */
export function followOffice(): () => void {
  const stops = [
    useOffice.subscribe((now, old) => {
      if (now.people !== old.people || now.locks !== old.locks) update();
    }),
    usePrefs.subscribe((now, old) => {
      update();
      if (now.speakerId !== old.speakerId) {
        void talk.room?.switchActiveDevice("audiooutput", now.speakerId || "default");
        void broadcast.room?.switchActiveDevice("audiooutput", now.speakerId || "default");
      }
      if ((now.micId !== old.micId || now.noiseSuppression !== old.noiseSuppression) && wanted.mic) void setDevice("mic", true);
      if (now.camId !== old.camId && wanted.cam) void setDevice("cam", true);
    }),
  ];
  const onVisibility = () => update();
  const onBlur = () => {
    if (usePrefs.getState().muteOnBlur && wanted.mic && !useMedia.getState().announcing) void setDevice("mic", false);
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("blur", onBlur);
  return () => {
    for (const stop of stops) stop();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("blur", onBlur);
  };
}

export const silence = (ids: string[], on: boolean) => {
  const silenced = new Set(useMedia.getState().silenced);
  for (const id of ids) on ? silenced.add(id) : silenced.delete(id);
  set({ silenced });
  update();
};
export const listen = (ids: string[], on: boolean) => {
  const listening = new Set(useMedia.getState().listening);
  for (const id of ids) on ? listening.add(id) : listening.delete(id);
  set({ listening });
  update();
};
