import type { Avatar } from "@cluster/shared";
import { useEffect, useState } from "react";
import { ApiError, api, type Entry } from "../lib/api.ts";
import { errorKey, useT } from "../lib/i18n.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { go, link } from "../lib/router.ts";
import { connect, disconnect, send } from "../office/connection.ts";
import { createHandlers } from "../office/events.ts";
import { followOffice, setDevice, stopMedia, toggle, useMedia } from "../office/media.ts";
import { getStage } from "../office/stage.ts";
import { resetOffice, resetUi, toast, useOffice } from "../office/store.ts";
import { AvatarEditor } from "./AvatarEditor.tsx";
import { DeviceChoice, MediaProblem } from "./devices.tsx";
import { Button, Dialog, ErrorNote, IconButton, Page, Person } from "./kit.tsx";
import { Office } from "./Office.tsx";
import { guestPass, NotFound, Waiting } from "./pages.tsx";
import { VideoTile } from "./video.tsx";

/** Where a link wanted to take me. Read once, and removed from the address so that a reload does not repeat it. */
const wantedPlace = () => new URLSearchParams(location.search).get("ir") ?? undefined;

/** Asks for a new ticket and walks in. */
async function enterOffice(slug: string, goTo?: string) {
  const entry = await api.enter(slug, { pass: guestPass.get(slug), goTo });
  const handlers = createHandlers(
    () => getStage()?.walker,
    (where) => setTimeout(() => getStage()?.goToPlace(where), 700),
  );
  await connect(entry, handlers);
}

export default function OfficePage({ slug }: { slug: string }) {
  const t = useT();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const inside = useOffice((s) => s.link !== "off");
  const left = useOffice((s) => s.left);

  useEffect(() => {
    resetOffice();
    resetUi();
    const stop = followOffice();
    api.enter(slug, { pass: guestPass.get(slug) }).then(setEntry, (e) => setFailed(e instanceof ApiError ? e.code : "server"));
    return () => {
      stop();
      disconnect();
      void stopMedia();
      resetOffice();
    };
  }, [slug]);
  useEffect(() => {
    if (entry) document.title = `${entry.workspace.name} | Cluster`;
    return () => {
      document.title = "Cluster";
    };
  }, [entry]);
  useEffect(() => {
    if (failed === "unauthorized") go(`/entrar?next=${encodeURIComponent(location.pathname + location.search)}`, true);
    if (failed === "passExpired") guestPass.clear(slug);
  }, [failed, slug]);

  if (left === "lost" && entry) return <Returning entry={entry} />;
  if (left) return <Left reason={left} entry={entry} />;
  if (failed === "unauthorized") return <Waiting />;
  if (failed === "notFound") return <NotFound />;
  if (failed)
    return (
      <Page narrow>
        <div className="stack">
          <ErrorNote>{t(errorKey(failed))}</ErrorNote>
          <Button onClick={() => location.reload()}>{t("retry")}</Button>
        </div>
      </Page>
    );
  if (!entry) return <Waiting />;
  return inside ? <Office /> : <Doorway entry={entry} />;
}

/** Before entering: how I look and sound. The microphone and the camera start off. */
function Doorway({ entry }: { entry: Entry }) {
  const t = useT();
  const { me, workspace } = entry;
  const guest = me.role === "guest";
  const guestAvatar = usePrefs((s) => s.guestAvatar);
  const [avatar, setAvatar] = useState<Avatar | null>(guest ? guestAvatar : null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { mic, cam, feeds } = useMedia();
  const preview = feeds.find((f) => f.kind === "cam");
  const look = avatar ?? me.avatar;

  const enter = async () => {
    setBusy(true);
    setError(null);
    try {
      // The ticket lasts a minute and choosing an avatar can take longer, so it is a new one.
      await enterOffice(workspace.slug, wantedPlace());
      history.replaceState(null, "", location.pathname);
      if (avatar) {
        if (guest) setPrefs({ guestAvatar: avatar });
        send("avatar", avatar);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "offline");
      setBusy(false);
    }
  };

  return (
    <Page
      aside={
        guest ? null : (
          <a className="button quiet" {...link("/oficinas")}>
            {t("offices.mine")}
          </a>
        )
      }
    >
      <div className="doorway">
        <div className="mirror">
          {preview ? <VideoTile feed={preview} mirrored /> : <Person avatar={JSON.stringify(look)} scale={4} />}
          <div className="mirror-tools">
            <IconButton
              icon={mic ? "mic" : "micOff"}
              label={t(mic ? "mic.off" : "mic.on")}
              tone={mic ? "live" : undefined}
              aria-pressed={mic}
              onClick={() => void toggle("mic")}
            />
            <IconButton
              icon={cam ? "cam" : "camOff"}
              label={t(cam ? "cam.off" : "cam.on")}
              tone={cam ? "live" : undefined}
              aria-pressed={cam}
              onClick={() => void toggle("cam")}
            />
          </div>
        </div>
        <div className="stack">
          <h1>{workspace.name}</h1>
          <p>{t("doorway.text", { name: me.name })}</p>
          <MediaProblem />
          <DeviceChoice />
          {error && <ErrorNote>{t(errorKey(error))}</ErrorNote>}
          <div className="row">
            <Button look="main" busy={busy} onClick={enter} autoFocus>
              {t("enter")}
            </Button>
            <Button onClick={() => setEditing(true)}>{t("avatar.edit")}</Button>
          </div>
        </div>
      </div>
      {editing && (
        <Dialog title={t("avatar.edit")} close={() => setEditing(false)} wide>
          <AvatarEditor avatar={look} change={setAvatar} />
        </Dialog>
      )}
    </Page>
  );
}

const RETURN_FOR = 90_000;

/** When the server restarts, for example to update, everybody goes back in without doing anything. */
function Returning({ entry }: { entry: Entry }) {
  const t = useT();
  const { slug } = entry.workspace;
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const until = Date.now() + RETURN_FOR;
    // People may come back in another place, so nobody hears or sees them until they turn things on again.
    void stopMedia();
    const attempt = async () => {
      try {
        await enterOffice(slug);
        toast(t("returned"));
      } catch (e) {
        // A refusal will not change by insisting. Anything else may be the server on its way back.
        const refused = e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429;
        if (refused || Date.now() > until) setGaveUp(true);
        else timer = setTimeout(attempt, 2500 + Math.random() * 1500);
      }
    };
    timer = setTimeout(attempt, 500 + Math.random() * 1000);
    return () => clearTimeout(timer);
  }, [slug, t]);
  if (gaveUp) return <Left reason="lost" entry={entry} />;
  return (
    <Page narrow>
      <div className="stack" role="status">
        <h1>{t("returning.title", { office: entry.workspace.name })}</h1>
        <p>{t("returning.text")}</p>
      </div>
    </Page>
  );
}

function Left({ reason, entry }: { reason: NonNullable<ReturnType<typeof useOffice.getState>["left"]>; entry: Entry | null }) {
  const t = useT();
  const canReturn = reason === "lost" || reason === "replaced";
  useEffect(() => {
    void setDevice("mic", false);
    void setDevice("cam", false);
    void stopMedia();
  }, []);
  return (
    <Page narrow>
      <div className="stack">
        <h1>{t(`left.${reason}.title`, { office: entry?.workspace.name ?? "" })}</h1>
        <p>{t(`left.${reason}.text`)}</p>
        {canReturn ? (
          <Button look="main" onClick={() => location.reload()}>
            {t("left.back")}
          </Button>
        ) : (
          <a className="button" {...link("/")}>
            {t("left.home")}
          </a>
        )}
      </div>
    </Page>
  );
}
