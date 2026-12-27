import { type ChatLine, can, type Role } from "@cluster/shared";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { api, useLoad } from "../lib/api.ts";
import { useT } from "../lib/i18n.ts";
import { usePrefs } from "../lib/prefs.ts";
import { send } from "../office/connection.ts";
import { goToPerson } from "../office/events.ts";
import { getStage } from "../office/stage.ts";
import { type Person as Someone, setUi, useMe, useOffice } from "../office/store.ts";
import { Icon } from "./icons.tsx";
import { Button, IconButton, Person } from "./kit.tsx";

function Panel({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) {
  const t = useT();
  return (
    <aside className="panel" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <IconButton icon="close" label={t("close")} onClick={() => setUi({ panel: null })} />
      </header>
      <div className="panel-body">{children}</div>
      {foot}
    </aside>
  );
}

// ── People ──────────────────────────────────────────────────────────────────

export function PeoplePanel() {
  const t = useT();
  const people = useOffice((s) => s.people);
  const areas = useOffice((s) => s.entry?.workspace.map.areas);
  const slug = useOffice((s) => s.entry?.workspace.slug) ?? "";
  const me = useMe();
  const [search, setSearch] = useState("");
  const guest = me?.role === "guest";
  const [members] = useLoad(() => (guest ? Promise.resolve([]) : api.members(slug)), [slug, guest]);
  if (!me) return null;

  const matches = (name: string) => name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const all = Object.values(people)
    .filter((p) => matches(p.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const together = all.filter((p) => p.id !== me.id && p.conversation && p.conversation === me.conversation);
  const rest = all.filter((p) => !together.includes(p));
  const offline = members.state === "ready" ? members.data.filter((m) => !people[m.id] && matches(m.name)) : [];
  const placeOf = (p: Someone) => {
    if (p.status === "away") return t("status.away");
    const area = areas?.find((a) => `area:${a.id}` === p.group);
    return area ? area.name : p.text || t(`status.${p.status}`);
  };
  const row = (p: Someone) => (
    <li key={p.id}>
      <button
        type="button"
        className="row-main"
        onClick={(e) => setUi({ card: { id: p.id, x: e.clientX || 200, y: e.clientY || 200 } })}
      >
        <Person avatar={p.avatar} head />
        <span>
          <strong>
            {p.id === me.id ? t("you.name", { name: p.name }) : p.name} {p.emoji}
          </strong>
          <small className={`status ${p.status}`}>{placeOf(p)}</small>
        </span>
        {p.mic && <Icon name="mic" size={14} />}
      </button>
      {p.id !== me.id && p.status !== "away" && !together.includes(p) && (
        <Button look="quiet" onClick={() => goToPerson(getStage()?.walker, p.id)}>
          {t("person.goTo")}
        </Button>
      )}
    </li>
  );
  return (
    <Panel
      title={t("people.title")}
      foot={
        can(me.role as Role, "guests.invite") && (
          <footer>
            <Button look="main" onClick={() => setUi({ invite: true })}>
              {t("invite.people")}
            </Button>
          </footer>
        )
      }
    >
      <input
        className="search"
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t("people.search")}
        aria-label={t("people.search")}
      />
      {together.length > 0 && (
        <section>
          <h3>{t("people.withYou")}</h3>
          <ul className="people">{together.map(row)}</ul>
        </section>
      )}
      <section>
        <h3>{t("people.office", { n: rest.length })}</h3>
        <ul className="people">{rest.map(row)}</ul>
      </section>
      {offline.length > 0 && (
        <section>
          <h3>{t("people.offline")}</h3>
          <ul className="people">
            {offline.map((m) => (
              <li key={m.id} className="offline">
                {m.name}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Panel>
  );
}

// ── Chat ────────────────────────────────────────────────────────────────────

export function ChatPanel() {
  const t = useT();
  const { nearbyChat, meetingChat } = useOffice();
  const me = useMe();
  const inMeeting = useOffice((s) =>
    Object.values(s.people).some(
      (p) => p.id !== s.meId && p.conversation !== "" && p.conversation === s.people[s.meId]?.conversation,
    ),
  );
  const [tab, setTab] = useState<"meeting" | "nearby">(inMeeting ? "meeting" : "nearby");
  const lines = tab === "meeting" ? meetingChat : nearbyChat;
  const blocked = tab === "meeting" && !inMeeting;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const text = String(new FormData(form).get("text") ?? "").trim();
    if (!text) return;
    send(tab === "meeting" ? "meetingChat" : "nearby", { text });
    form.reset();
  };
  return (
    <Panel
      title={t("chat.title")}
      foot={
        <form className="chat-form" onSubmit={submit}>
          <input
            name="text"
            maxLength={1000}
            autoComplete="off"
            disabled={blocked}
            placeholder={t("chat.write")}
            aria-label={t("chat.write")}
          />
          <Button type="submit" look="main" disabled={blocked}>
            {t("chat.send")}
          </Button>
        </form>
      }
    >
      <div className="tabs" role="tablist">
        {(["meeting", "nearby"] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>
            {t(`chat.${v}`)}
          </button>
        ))}
      </div>
      <Lines lines={lines} meId={me?.id ?? ""} empty={t(blocked ? "chat.meeting.none" : `chat.${tab}.empty`)} />
    </Panel>
  );
}

function Lines({ lines, meId, empty }: { lines: ChatLine[]; meId: string; empty: string }) {
  const lang = usePrefs((s) => s.lang);
  const end = useRef<HTMLDivElement>(null);
  // A new line scrolls the list to the end.
  useEffect(() => {
    // Braces on purpose: new browsers return a promise here, and React would take it for a clean-up function.
    end.current?.scrollIntoView({ block: "end" });
  }, [lines.length]);
  if (!lines.length) return <p className="hint">{empty}</p>;
  const time = new Intl.DateTimeFormat(lang, { hour: "numeric", minute: "2-digit" });
  return (
    <ol className="lines">
      {lines.map((l) => (
        <li key={l.id} className={l.from === meId ? "mine" : ""}>
          <small>
            {l.name}, {time.format(l.at)}
          </small>
          <p>{l.text}</p>
        </li>
      ))}
      <div ref={end} />
    </ol>
  );
}
