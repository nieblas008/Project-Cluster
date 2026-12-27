import { can, type GuestAccess, MAX_HEARING, type Role, STATUSES, TALK_RADIUS, type WorkspaceSettings } from "@cluster/shared";
import { type FormEvent, useState } from "react";
import { ApiError, api, type InviteKind, type Member, useLoad } from "../lib/api.ts";
import { errorKey, type Key, useT } from "../lib/i18n.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { send } from "../office/connection.ts";
import { copy } from "../office/links.ts";
import { setUi, toast, useMe, useOffice, useUi } from "../office/store.ts";
import { DeviceChoice, MediaProblem } from "./devices.tsx";
import { Button, Choice, Dialog, ErrorNote, Field, Switch } from "./kit.tsx";
import { Ready } from "./pages.tsx";

const EMOJIS = ["💻", "🎧", "🍽️", "☕", "🚶", "📞", "🎯", "🤒", "🌴", "📚"];

/** My status, with a text of my own. */
export function StatusMenu() {
  const t = useT();
  const me = useMe();
  const [emoji, setEmoji] = useState(me?.emoji ?? "");
  if (!me) return null;
  const close = () => setUi({ statusMenu: false });
  return (
    <div className="floating status-menu" role="dialog" aria-label={t("status.change")}>
      <Choice
        label={t("status.change")}
        value={me.status}
        options={STATUSES.map((s) => [s, t(`status.${s}`)])}
        change={(status) => send("status", { status })}
      />
      <p className="hint">{t(`status.${me.status}.hint`)}</p>
      <form
        className="stack"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          send("status", { status: me.status, emoji, text: String(new FormData(e.currentTarget).get("text") ?? "").trim() });
          close();
        }}
      >
        <Field label={t("status.text")} name="text" defaultValue={me.text} maxLength={60} />
        <fieldset className="emoji-pick">
          <legend>{t("status.emoji")}</legend>
          {EMOJIS.map((e) => (
            <button key={e} type="button" aria-pressed={emoji === e} onClick={() => setEmoji(emoji === e ? "" : e)}>
              {e}
            </button>
          ))}
        </fieldset>
        <div className="row">
          <Button type="submit" look="main">
            {t("save")}
          </Button>
          {(me.text || me.emoji) && (
            <Button
              onClick={() => {
                send("status", { status: me.status, emoji: "", text: "" });
                close();
              }}
            >
              {t("status.clear")}
            </Button>
          )}
          <Button onClick={() => setUi({ statusMenu: false, avatar: true })}>{t("avatar.edit")}</Button>
        </div>
      </form>
    </div>
  );
}

export function SettingsDialog() {
  const t = useT();
  const me = useMe();
  const tab = useUi((s) => s.settingsTab);
  if (!me) return null;
  const admin = can(me.role as Role, "workspace.settings");
  const tabs = ["media", "talk", "look", ...(admin ? ["office", "members"] : [])];
  return (
    <Dialog title={t("settings.title")} close={() => setUi({ panel: null })} wide>
      <div className="settings">
        <div className="tabs" role="tablist">
          {tabs.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setUi({ settingsTab: id })}>
              {t(`settings.${id}` as Key)}
            </button>
          ))}
        </div>
        <div className="stack" role="tabpanel">
          {tab === "media" && <MediaSettings />}
          {tab === "talk" && <TalkSettings />}
          {tab === "look" && <LookSettings />}
          {tab === "office" && admin && <OfficeSettings />}
          {tab === "members" && admin && <Members />}
        </div>
      </div>
    </Dialog>
  );
}

function MediaSettings() {
  const t = useT();
  const p = usePrefs();
  return (
    <>
      <MediaProblem />
      <DeviceChoice speaker />
      <Switch
        label={t("set.noise")}
        hint={t("set.noise.hint")}
        on={p.noiseSuppression}
        change={(noiseSuppression) => setPrefs({ noiseSuppression })}
      />
      <Switch
        label={t("set.blur")}
        hint={t("set.blur.hint")}
        on={p.muteOnBlur}
        change={(muteOnBlur) => setPrefs({ muteOnBlur })}
      />
      <Switch label={t("set.hideSelf")} on={p.hideSelf} change={(hideSelf) => setPrefs({ hideSelf })} />
    </>
  );
}

function TalkSettings() {
  const t = useT();
  const p = usePrefs();
  const me = useMe();
  const off = p.hearing <= TALK_RADIUS;
  return (
    <>
      <label className="volume">
        <span>
          {t("set.hearing")}
          <small>{t(off ? "set.hearing.off" : "set.hearing.tiles", { n: p.hearing })}</small>
        </span>
        <input
          type="range"
          min={2}
          max={MAX_HEARING}
          step={1}
          value={p.hearing}
          disabled={p.quiet}
          onChange={(e) => setPrefs({ hearing: Number(e.target.value) })}
        />
      </label>
      <Switch
        label={t("set.auto")}
        hint={t("set.auto.hint")}
        on={p.autoListen}
        change={(autoListen) => setPrefs({ autoListen })}
      />
      <Switch label={t("set.quiet")} hint={t("set.quiet.hint")} on={p.quiet} change={(quiet) => setPrefs({ quiet })} />
      <Switch
        label={t("set.dim")}
        hint={t("set.dim.hint")}
        on={p.dimInBackground}
        change={(dimInBackground) => setPrefs({ dimInBackground })}
      />
      {me && me.role !== "guest" && (
        <Switch
          label={t("set.autoLock")}
          hint={t("set.autoLock.hint")}
          on={me.autoLock}
          change={(on) => send("autoLock", { on })}
        />
      )}
    </>
  );
}

function LookSettings() {
  const t = useT();
  const p = usePrefs();
  return (
    <>
      <Choice
        label={t("set.theme")}
        value={p.theme}
        change={(theme) => setPrefs({ theme })}
        options={(["system", "light", "dark"] as const).map((v) => [v, t(`set.theme.${v}`)])}
      />
      <Choice
        label={t("set.lang")}
        value={p.lang}
        change={(lang) => setPrefs({ lang })}
        options={[
          ["es", "Español"],
          ["en", "English"],
        ]}
      />
      <Choice
        label={t("view.change")}
        value={p.view}
        change={(view) => setPrefs({ view })}
        options={(["auto", "immersive", "simplified"] as const).map((v) => [v, t(`view.${v}`)])}
      />
      <Switch
        label={t("set.notify")}
        hint={t("set.notify.hint")}
        on={p.notifications}
        change={async (on) => {
          if (on && "Notification" in window && (await Notification.requestPermission()) !== "granted")
            return toast(t("set.notify.blocked"));
          setPrefs({ notifications: on });
        }}
      />
      <Switch label={t("set.sounds")} on={p.sounds} change={(sounds) => setPrefs({ sounds })} />
      <Button onClick={() => setUi({ panel: null, shortcuts: true })}>{t("shortcuts.title")}</Button>
    </>
  );
}

function OfficeSettings() {
  const t = useT();
  const settings = useOffice((s) => s.settings);
  const slug = useOffice((s) => s.entry?.workspace.slug) ?? "";
  const [error, setError] = useState<string | null>(null);
  const save = async (change: Partial<WorkspaceSettings>) => {
    setError(null);
    try {
      await api.updateSettings(slug, change);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "server");
    }
  };
  return (
    <>
      <Choice<GuestAccess>
        label={t("set.guests")}
        value={settings.guestAccess}
        change={(guestAccess) => void save({ guestAccess })}
        options={(["all", "meeting", "off"] as const).map((v) => [v, t(`set.guests.${v}`)])}
      />
      <p className="hint">{t(`set.guests.${settings.guestAccess}.hint`)}</p>
      <Switch
        label={t("set.deskLock")}
        hint={t("set.deskLock.hint")}
        on={settings.autoLockDesks}
        change={(autoLockDesks) => void save({ autoLockDesks })}
      />
      <Switch
        label={t("set.teams")}
        hint={t("set.teams.hint")}
        on={settings.teamAreasAsRooms}
        change={(teamAreasAsRooms) => void save({ teamAreasAsRooms })}
      />
      <Switch
        label={t("set.announce")}
        hint={t("set.announce.hint")}
        on={settings.announcements}
        change={(announcements) => void save({ announcements })}
      />
      {error && <ErrorNote>{t(errorKey(error))}</ErrorNote>}
    </>
  );
}

function Members() {
  const t = useT();
  const slug = useOffice((s) => s.entry?.workspace.slug) ?? "";
  const meId = useOffice((s) => s.meId);
  const [members, reload] = useLoad(() => api.members(slug), [slug]);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState("");
  const change = async (m: Member, what: { role?: Role; active?: boolean }) => {
    setError(null);
    setAsking("");
    try {
      await api.updateMember(slug, m.id, what);
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "server");
    }
    reload();
  };
  return (
    <>
      {error && <ErrorNote>{t(errorKey(error))}</ErrorNote>}
      <Ready of={members} retry={reload}>
        {(list) => (
          <ul className="members">
            {list.map((m) => (
              <li key={m.id} className={m.active ? "" : "offline"}>
                <span>
                  <strong>{m.id === meId ? t("you.name", { name: m.name }) : m.name}</strong>
                  <small>{m.email}</small>
                </span>
                {m.active ? (
                  <>
                    <select
                      aria-label={t("members.role", { name: m.name })}
                      value={m.role}
                      onChange={(e) => void change(m, { role: e.target.value as Role })}
                    >
                      <option value="admin">{t("role.admin")}</option>
                      <option value="member">{t("role.member")}</option>
                    </select>
                    {asking === m.id ? (
                      <Button look="danger" onClick={() => void change(m, { active: false })}>
                        {t("members.sure")}
                      </Button>
                    ) : (
                      <Button look="quiet" onClick={() => setAsking(m.id)}>
                        {t("members.remove")}
                      </Button>
                    )}
                  </>
                ) : (
                  <Button onClick={() => void change(m, { active: true })}>{t("members.restore")}</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Ready>
      <Button look="main" onClick={() => setUi({ panel: null, invite: true })}>
        {t("invite.people")}
      </Button>
    </>
  );
}

/** Links to bring people in. Each kind of link says what it allows. */
export function InviteDialog() {
  const t = useT();
  const me = useMe();
  const slug = useOffice((s) => s.entry?.workspace.slug) ?? "";
  const access = useOffice((s) => s.settings.guestAccess);
  if (!me) return null;
  const role = me.role as Role;
  return (
    <Dialog title={t("invite.people")} close={() => setUi({ invite: false })}>
      <div className="stack">
        {can(role, "members.invite") && <LinkRow slug={slug} kind="member" admin />}
        {access === "all" ? (
          <LinkRow slug={slug} kind="guest" admin={can(role, "members.manage")} />
        ) : (
          <p className="hint">{t(access === "off" ? "error.guestsOff" : "invite.onlyRooms")}</p>
        )}
      </div>
    </Dialog>
  );
}

function LinkRow({ slug, kind, admin }: { slug: string; kind: InviteKind; admin: boolean }) {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const [fresh, setFresh] = useState(false);
  const [invite] = useLoad(() => api.invite(slug, kind, { fresh }), [slug, kind, fresh]);
  return (
    <section className="link-row">
      <h3>{t(`invite.${kind}` as Key)}</h3>
      <p className="hint">{t(`invite.${kind}.hint` as Key)}</p>
      <Ready of={invite} retry={() => setFresh(false)}>
        {({ token, expiresAt }) => {
          const link = `${location.origin}/i/${token}`;
          return (
            <>
              <div className="row">
                <input readOnly value={link} aria-label={t(`invite.${kind}` as Key)} onFocus={(e) => e.target.select()} />
                <Button look="main" onClick={() => void copy(link)}>
                  {t("copy")}
                </Button>
              </div>
              <p className="hint">
                {t("invite.until", { date: new Date(expiresAt).toLocaleDateString(lang, { day: "numeric", month: "long" }) })}{" "}
                {admin && !fresh && (
                  <button type="button" className="text-button" onClick={() => setFresh(true)}>
                    {t("invite.renew")}
                  </button>
                )}
              </p>
            </>
          );
        }}
      </Ready>
    </section>
  );
}
