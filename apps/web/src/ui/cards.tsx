import { can, type Role } from "@cluster/shared";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Key, useT } from "../lib/i18n.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { send } from "../office/connection.ts";
import { goToPerson } from "../office/events.ts";
import { copyRoomLink } from "../office/links.ts";
import { getStage } from "../office/stage.ts";
import { setUi, toast, useMe, useOffice } from "../office/store.ts";
import { Button, IconButton, Person } from "./kit.tsx";

/** A small window next to where the click was, always inside the screen. */
function Floating({
  x,
  y,
  label,
  children,
  close,
}: {
  x: number;
  y: number;
  label: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  const t = useT();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setAt({
      left: Math.max(8, Math.min(innerWidth - width - 8, x + 12)),
      top: Math.max(8, Math.min(innerHeight - height - 84, y - 20)),
    });
    el.focus();
  }, [x, y]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [close]);
  return (
    <div ref={ref} className="floating" role="dialog" aria-label={label} tabIndex={-1} style={at}>
      <IconButton icon="close" label={t("close")} className="floating-close" onClick={close} />
      {children}
    </div>
  );
}

const closeCard = () => setUi({ card: null });
const closeDesk = () => setUi({ desk: null });

export function PersonCard({ id, x, y }: { id: string; x: number; y: number }) {
  const t = useT();
  const person = useOffice((s) => s.people[id]);
  const me = useMe();
  const volume = usePrefs((s) => s.volumes[id] ?? 1);
  const locked = useOffice((s) => Boolean(person && s.locks[person.group]));
  if (!person || !me) return null;
  const role = me.role as Role;
  const mine = person.id === me.id;
  const together = Boolean(me.conversation) && me.conversation === person.conversation;
  const away = person.status === "away";
  const guest = person.role === "guest";
  const act = (run: () => void) => () => {
    run();
    closeCard();
  };
  const following = me.following === id;
  return (
    <Floating x={x} y={y} label={person.name} close={closeCard}>
      <div className="card-top">
        <Person avatar={person.avatar} scale={1.5} />
        <div>
          <strong>{person.name}</strong>
          <small className={`status ${person.status}`}>
            {person.emoji} {person.text || t(`status.${person.status}`)}
          </small>
          <small>{t(`role.${person.role}` as Key)}</small>
        </div>
      </div>
      {mine ? (
        <div className="card-actions">
          <Button onClick={act(() => setUi({ avatar: true }))}>{t("avatar.edit")}</Button>
          <Button onClick={act(() => setUi({ statusMenu: true }))}>{t("status.change")}</Button>
        </div>
      ) : (
        <>
          <div className="card-actions">
            {!together && (
              <Button look="main" disabled={away} onClick={act(() => goToPerson(getStage()?.walker, id))}>
                {t(locked ? "knock" : "person.goTo")}
              </Button>
            )}
            <Button
              onClick={act(() => {
                send("wave", { to: id });
                toast(t("wave.sent", { name: person.name }));
              })}
            >
              {t("person.wave")}
            </Button>
            {!together && (
              <>
                <Button
                  disabled={away}
                  onClick={act(() => {
                    send("invite", { to: id });
                    toast(t("invite.sent", { name: person.name }));
                  })}
                >
                  {t("person.invite")}
                </Button>
                <Button
                  disabled={away}
                  onClick={act(() => {
                    send("meet", { to: id });
                    toast(t("meet.sent", { name: person.name }));
                  })}
                >
                  {t("person.meet")}
                </Button>
              </>
            )}
            <Button disabled={away} aria-pressed={following} onClick={act(() => send("follow", { to: following ? null : id }))}>
              {t(following ? "person.unfollow" : "person.follow")}
            </Button>
          </div>
          <label className="volume">
            <span>{t("person.volume")}</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(e) => {
                const { [id]: _, ...rest } = usePrefs.getState().volumes;
                const value = Number(e.target.value);
                setPrefs({ volumes: value === 1 ? rest : { ...rest, [id]: value } });
              }}
            />
          </label>
          <div className="card-actions">
            {together && person.mic && can(role, "call.muteOthers") && (
              <Button onClick={act(() => send("muteOther", { id }))}>{t("person.mute")}</Button>
            )}
            {guest && can(role, "members.manage") && (
              <Button
                onClick={act(() => {
                  send("inviteGuestAsMember", { id });
                  toast(t("memberInvite.sent", { name: person.name }));
                })}
              >
                {t("person.promote")}
              </Button>
            )}
            {guest && can(role, "guests.remove") && (
              <Button look="danger" onClick={act(() => send("removeGuest", { id }))}>
                {t("person.remove")}
              </Button>
            )}
          </div>
        </>
      )}
    </Floating>
  );
}

export function DeskCard({ id, x, y }: { id: string; x: number; y: number }) {
  const t = useT();
  const area = useOffice((s) => s.entry?.workspace.map.areas.find((a) => a.id === id));
  const desk = useOffice((s) => s.desks[id]);
  const me = useMe();
  if (!area || !me) return null;
  const mine = desk?.owner === me.id;
  const act = (run: () => void) => () => {
    run();
    closeDesk();
  };
  return (
    <Floating x={x} y={y} label={area.name} close={closeDesk}>
      <div className="card-top">
        <div>
          <strong>{desk ? t("desk.of", { name: desk.name }) : area.name}</strong>
          <small>{t(area.deskType === "private" ? "desk.private" : "desk.open")}</small>
        </div>
      </div>
      <div className="card-actions">
        <Button look={desk ? "main" : "plain"} onClick={act(() => getStage()?.goToArea(id))}>
          {t("desk.go")}
        </Button>
        {!desk && can(me.role as Role, "desk.claim") && (
          <Button look="main" onClick={act(() => send("desk", { id }))}>
            {t("desk.claim")}
          </Button>
        )}
        {mine && (
          <>
            <Button onClick={act(() => void copyRoomLink(id))}>{t("room.link")}</Button>
            <Button onClick={act(() => send("desk", { id: null }))}>{t("desk.free")}</Button>
          </>
        )}
      </div>
    </Floating>
  );
}
