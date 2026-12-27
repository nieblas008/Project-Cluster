import { t } from "../lib/i18n.ts";
import { usePrefs } from "../lib/prefs.ts";
import { play } from "../lib/sounds.ts";
import { type Handlers, send } from "./connection.ts";
import { onAnnounce, onMedia, setDevice, startMedia, useMedia } from "./media.ts";
import { dismiss, myself, setUi, toast, useOffice, useUi } from "./store.ts";
import type { Walker } from "./walker.ts";

const CHAT_LINES = 200;

/** Shows a notice of the system, only while the office is out of sight. */
function notify(text: string) {
  if (!document.hidden || !usePrefs.getState().notifications || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  const note = new Notification(useOffice.getState().entry?.workspace.name ?? "Cluster", { body: text, tag: text });
  note.onclick = () => {
    window.focus();
    note.close();
  };
}

/** What happens here for each message of the server. */
export function createHandlers(walker: () => Walker | undefined, onGoTo: (where: string) => void): Handlers {
  return {
    welcome: ({ media, goTo }) => {
      startMedia(media);
      if (goTo) onGoTo(goTo);
    },
    position: (p) => walker()?.place(p),
    blocked: ({ group }) => askToEnter(group),
    media: onMedia,
    announce: (m) => {
      onAnnounce(m);
      if (m.by && m.by !== useOffice.getState().meId) {
        play("request");
        toast(t("announce.started", { name: m.name }), { id: "announce" });
      }
    },
    emote: ({ from, emote }) => {
      const { emotes } = useOffice.getState();
      const at = Date.now();
      const id = (emotes.at(-1)?.id ?? 0) + 1;
      useOffice.setState({ emotes: [...emotes.filter((e) => at - e.at < 4000), { id, from, emote, at }] });
    },
    applause: () => play("applause"),
    wave: ({ from, name }) => {
      play("wave");
      const text = t("wave.got", { name });
      notify(text);
      toast(text, {
        id: `wave:${from}`,
        tone: "warm",
        ms: 12_000,
        actions: [
          { label: t("wave.back"), run: () => send("wave", { to: from }) },
          { label: t("person.goTo"), run: () => goToPerson(walker(), from) },
        ],
      });
    },
    meet: ({ from, name }) => {
      play("request");
      const text = t("meet.got", { name });
      notify(text);
      toast(text, {
        id: `meet:${from}`,
        tone: "warm",
        ms: 55_000,
        actions: [
          { label: t("accept"), main: true, run: () => send("answer", { to: from, kind: "meet", yes: true }) },
          { label: t("notNow"), run: () => send("answer", { to: from, kind: "meet", yes: false }) },
        ],
      });
    },
    invite: ({ from, name }) => {
      play("request");
      const text = t("invite.got", { name });
      notify(text);
      toast(text, {
        id: `invite:${from}`,
        tone: "warm",
        ms: 55_000,
        actions: [
          { label: t("invite.go"), main: true, run: () => send("answer", { to: from, kind: "invite", yes: true }) },
          { label: t("notNow"), run: () => send("answer", { to: from, kind: "invite", yes: false }) },
        ],
      });
    },
    answered: ({ name, kind, yes, goTo }) => {
      toast(t(yes ? (kind === "meet" ? "meet.yes" : "invite.yes") : "answered.no", { name }));
      if (goTo) walker()?.goTo(goTo);
    },
    goTo: (p) => walker()?.goNextTo(p),
    followed: ({ name }) =>
      toast(t("follow.got", { name }), {
        id: "followed",
        ms: 10_000,
        actions: [{ label: t("follow.shake"), run: () => send("shake", {}) }],
      }),
    shaken: ({ name }) => toast(t("follow.shaken", { name })),
    nearby: (line) => {
      useOffice.setState((s) => ({ nearbyChat: [...s.nearbyChat, line].slice(-CHAT_LINES) }));
      if (line.from !== useOffice.getState().meId) play("chat");
    },
    meetingChat: (line) => {
      useOffice.setState((s) => ({ meetingChat: [...s.meetingChat, line].slice(-CHAT_LINES) }));
      const seen = useUi.getState().panel === "chat";
      if (line.from === useOffice.getState().meId || seen) return;
      play("chat");
      toast(`${line.name}: ${line.text.slice(0, 120)}`, {
        id: "meetingChat",
        actions: [{ label: t("chat.open"), run: () => setUi({ panel: "chat" }) }],
        ms: 8000,
      });
    },
    knock: ({ id, name }) => {
      play("knock");
      const text = t("knock.got", { name });
      notify(text);
      toast(text, {
        id: `knock:${id}`,
        tone: "alert",
        actions: [
          { label: t("knock.open"), main: true, run: () => send("admit", { id, yes: true }) },
          { label: t("notNow"), run: () => send("admit", { id, yes: false }) },
        ],
      });
    },
    admitted: ({ group, yes }) => {
      dismiss("blocked");
      if (yes) useOffice.setState((s) => ({ admitted: [...s.admitted, group] }));
      toast(t(yes ? "knock.yes" : "knock.no"));
    },
    muted: ({ by }) => {
      if (!useMedia.getState().mic) return;
      void setDevice("mic", false);
      toast(t("muted.by", { name: by }));
    },
    checkin: ({ id, name }) => {
      play("request");
      const text = t("checkin.got", { name });
      notify(text);
      toast(text, {
        id: `checkin:${id}`,
        tone: "alert",
        ms: 85_000,
        actions: [
          { label: t("checkin.yes"), main: true, run: () => send("checkin", { id, yes: true }) },
          { label: t("checkin.no"), run: () => send("checkin", { id, yes: false }) },
        ],
      });
    },
    memberInvite: ({ token }) =>
      toast(t("memberInvite.got"), {
        id: "memberInvite",
        ms: 120_000,
        actions: [{ label: t("memberInvite.open"), main: true, run: () => window.open(`/i/${token}`, "_blank", "noopener") }],
      }),
    // The reason also arrives when the connection closes, and that is what the screen shows.
    notice: () => {},
  };
}

/** The door of a locked conversation: who is inside, and a way to knock. */
export function askToEnter(group: string) {
  const inside = Object.values(useOffice.getState().people).filter((p) => p.group === group);
  toast(t("blocked", { names: inside.map((p) => p.name).join(", ") }), {
    id: "blocked",
    ms: 10_000,
    actions: [{ label: t("knock"), main: true, run: () => knock(group) }],
  });
}

export function knock(group: string) {
  send("knock", { group });
  toast(t("knock.sent"), { id: "blocked" });
}

/** Walks to somebody. If they are in a locked conversation, asks to enter first. */
export function goToPerson(walker: Walker | undefined, id: string) {
  const { people, locks, admitted } = useOffice.getState();
  const target = people[id];
  const me = myself();
  if (!target || !me || !walker) return;
  if (target.status === "away") return void toast(t("person.isAway", { name: target.name }));
  if (locks[target.group] && target.group !== me.group && !admitted.includes(target.group)) return knock(target.group);
  walker.goNextTo(target);
}
