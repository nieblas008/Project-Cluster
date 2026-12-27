import { generateOffice, type LayoutId, type SizeId, type ThemeId, TILE } from "@cluster/shared";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type Account, ApiError, api, type InviteInfo, type Loaded, useLoad } from "../lib/api.ts";
import { errorKey, type Key, useT } from "../lib/i18n.ts";
import { usePrefs } from "../lib/prefs.ts";
import { go, link, nextPath } from "../lib/router.ts";
import { OfficeView } from "../office/view.ts";
import { Button, Choice, ErrorNote, Field, Page } from "./kit.tsx";

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : "server");

/** Runs something once at a time and keeps the reason when it fails. */
function useAction(): [boolean, string | null, (run: () => Promise<void>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return [
    busy,
    error,
    async (run) => {
      setBusy(true);
      setError(null);
      try {
        await run();
      } catch (e) {
        setError(codeOf(e));
      }
      setBusy(false);
    },
  ];
}

/** Asks for an account before showing its content, and comes back to the same place after signing in. */
function SignedIn({ children }: { children: (account: Account) => ReactNode }) {
  const t = useT();
  const [session] = useLoad(api.session, []);
  const outside = session.state === "ready" && !session.data;
  useEffect(() => {
    if (outside) go(`/entrar?next=${encodeURIComponent(location.pathname + location.search)}`, true);
  }, [outside]);
  if (session.state === "error")
    return (
      <Page narrow>
        <ErrorNote>{t(errorKey(session.code))}</ErrorNote>
      </Page>
    );
  return session.state === "ready" && session.data ? children(session.data) : <Waiting />;
}

export const Waiting = () => {
  const t = useT();
  return (
    <div className="waiting" role="status">
      {t("loading")}
    </div>
  );
};

// ── Sign in and sign up ─────────────────────────────────────────────────────

const AUTH_ERRORS: Record<string, Key> = {
  INVALID_EMAIL_OR_PASSWORD: "auth.wrong",
  USER_ALREADY_EXISTS: "auth.exists",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "auth.exists",
  PASSWORD_TOO_SHORT: "auth.short",
  INVALID_EMAIL: "auth.badEmail",
  SIGNUP_CLOSED: "auth.closed",
};

export function AuthForm({ done, invite, first = "in" }: { done: () => void; invite?: string; first?: "in" | "up" }) {
  const t = useT();
  const [config] = useLoad(api.config, []);
  const [mode, setMode] = useState(first);
  const [busy, error, run] = useAction();
  const mayCreate = Boolean(invite) || config.state !== "ready" || config.data.openSignup;
  const up = mode === "up";

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    void run(async () => {
      if (up) await api.signUp(text("name").trim(), text("email").trim(), text("password"), invite);
      else await api.signIn(text("email").trim(), text("password"));
      done();
    });
  };
  return (
    <form className="stack" onSubmit={submit}>
      <h1>{t(up ? "auth.up.title" : "auth.in.title")}</h1>
      {up && <Field label={t("name")} name="name" autoComplete="name" required maxLength={40} />}
      <Field label={t("auth.email")} name="email" type="email" autoComplete="email" required />
      <Field
        label={t("auth.password")}
        name="password"
        type="password"
        autoComplete={up ? "new-password" : "current-password"}
        minLength={up ? 10 : undefined}
        hint={up ? t("auth.short") : undefined}
        required
      />
      {error && <ErrorNote>{t(AUTH_ERRORS[error] ?? errorKey(error))}</ErrorNote>}
      <Button type="submit" look="main" busy={busy}>
        {t(up ? "auth.up.do" : "auth.in.do")}
      </Button>
      {mayCreate && (
        <Button look="quiet" onClick={() => setMode(up ? "in" : "up")}>
          {t(up ? "auth.toIn" : "auth.toUp")}
        </Button>
      )}
    </form>
  );
}

export function AuthPage() {
  const first = new URLSearchParams(location.search).has("nueva") ? "up" : "in";
  return (
    <Page narrow>
      <AuthForm first={first} done={() => go(nextPath(), true)} />
    </Page>
  );
}

// ── My offices ──────────────────────────────────────────────────────────────

const SignOut = () => {
  const t = useT();
  return (
    <Button look="quiet" onClick={() => void api.signOut().finally(() => go("/"))}>
      {t("signOut")}
    </Button>
  );
};

export const OfficesPage = () => <SignedIn>{(account) => <Offices account={account} />}</SignedIn>;

function Offices({ account }: { account: Account }) {
  const t = useT();
  const [list, reload] = useLoad(api.workspaces, []);
  return (
    <Page aside={<SignOut />}>
      <div className="title-row">
        <h1>{t("offices.title", { name: account.name })}</h1>
        <a className="button main" {...link("/nueva")}>
          {t("offices.new")}
        </a>
      </div>
      <Ready of={list} retry={reload}>
        {(offices) =>
          offices.length ? (
            <ul className="offices">
              {offices.map((o) => (
                <li key={o.slug}>
                  <a {...link(`/${o.slug}`)}>
                    <strong>{o.name}</strong>
                    <span>{t(`role.${o.role}` as Key)}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="lead">{t("offices.empty")}</p>
          )
        }
      </Ready>
    </Page>
  );
}

export function Ready<T>({ of, retry, children }: { of: Loaded<T>; retry: () => void; children: (data: T) => ReactNode }) {
  const t = useT();
  if (of.state === "loading") return <p role="status">{t("loading")}</p>;
  if (of.state === "error")
    return (
      <div className="stack">
        <ErrorNote>{t(errorKey(of.code))}</ErrorNote>
        <Button onClick={retry}>{t("retry")}</Button>
      </div>
    );
  return children(of.data);
}

// ── New office ──────────────────────────────────────────────────────────────

export const NewOfficePage = () => <SignedIn>{() => <NewOffice />}</SignedIn>;

function NewOffice() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const [name, setName] = useState("");
  const [layout, setLayout] = useState<LayoutId>("hybrid");
  const [theme, setTheme] = useState<ThemeId>("costa");
  const [size, setSize] = useState<SizeId>("small");
  const [busy, error, run] = useAction();
  const map = useMemo(() => generateOffice({ layout, theme, size, lang }), [layout, theme, size, lang]);
  const desks = map.areas.filter((a) => a.kind === "desk").length;
  const rooms = map.areas.filter((a) => a.kind === "meeting").length;
  return (
    <Page>
      <div className="new-office">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const { slug } = await api.createWorkspace({ name: name.trim(), layout, theme, size, lang });
              go(`/${slug}`);
            });
          }}
        >
          <h1>{t("new.title")}</h1>
          <Field
            label={t("new.name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={60}
            autoFocus
          />
          <Choice
            label={t("new.layout")}
            value={layout}
            change={setLayout}
            options={(["hybrid", "open", "private"] as const).map((v) => [v, t(`layout.${v}`)])}
          />
          <Choice
            label={t("new.size")}
            value={size}
            change={setSize}
            options={(["small", "medium", "large"] as const).map((v) => [v, t(`size.${v}`)])}
          />
          <Choice
            label={t("new.theme")}
            value={theme}
            change={setTheme}
            options={(["costa", "taller", "jardin", "noche"] as const).map((v) => [v, t(`theme.${v}`)])}
          />
          {error && <ErrorNote>{t(errorKey(error))}</ErrorNote>}
          <Button type="submit" look="main" busy={busy}>
            {t("new.do")}
          </Button>
        </form>
        <figure>
          <MapPreview map={map} />
          <figcaption>{t("new.summary", { desks, rooms })}</figcaption>
        </figure>
      </div>
    </Page>
  );
}

const NOBODY = { actors: [], locked: new Set<string>(), labels: new Map<string, string>(), mode: "immersive" as const };

function MapPreview({ map }: { map: ReturnType<typeof generateOffice> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const view = new OfficeView(canvas, map);
    const paint = () => {
      const width = canvas.clientWidth;
      const zoom = width / (map.width * TILE);
      view.resize(width, map.height * TILE * zoom);
      view.camera = { x: (map.width * TILE) / 2, y: (map.height * TILE) / 2, zoom };
      view.draw(performance.now(), NOBODY);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [map]);
  const t = useT();
  return <canvas ref={ref} style={{ aspectRatio: `${map.width} / ${map.height}` }} role="img" aria-label={t("new.preview")} />;
}

// ── Invitations ─────────────────────────────────────────────────────────────

/** A guest keeps the pass for as long as the tab lives, and only for that office. */
export const guestPass = {
  get: (slug: string) => sessionStorage.getItem(`pass:${slug}`) ?? undefined,
  set: (slug: string, pass: string) => sessionStorage.setItem(`pass:${slug}`, pass),
  clear: (slug: string) => sessionStorage.removeItem(`pass:${slug}`),
};

export function InvitePage({ token }: { token: string }) {
  const t = useT();
  const [info, reload] = useLoad(() => Promise.all([api.inviteInfo(token), api.session()]), [token]);
  return (
    <Page narrow>
      <Ready of={info} retry={reload}>
        {([invite, account]) =>
          invite.kind === "member" ? (
            <Join token={token} invite={invite} account={account} reload={reload} />
          ) : (
            <Visit token={token} invite={invite} account={account} reload={reload} />
          )
        }
      </Ready>
    </Page>
  );
}

type InviteProps = { token: string; invite: InviteInfo; account: Account | null; reload: () => void };

function Join({ token, invite, account, reload }: InviteProps) {
  const t = useT();
  const [busy, error, run] = useAction();
  const { name } = invite.workspace;
  if (!account)
    return (
      <>
        <p className="lead">{t("join.intro", { office: name })}</p>
        <AuthForm first="up" invite={token} done={reload} />
      </>
    );
  return (
    <div className="stack">
      <h1>{t("join.title", { office: name })}</h1>
      <p>{t("join.as", { name: account.name, email: account.email })}</p>
      {error && <ErrorNote>{t(errorKey(error))}</ErrorNote>}
      <Button look="main" busy={busy} onClick={() => run(async () => go(`/${(await api.acceptInvite(token)).slug}`, true))}>
        {t("join.do")}
      </Button>
      <Button look="quiet" onClick={() => void api.signOut().finally(reload)}>
        {t("join.other")}
      </Button>
    </div>
  );
}

function Visit({ token, invite, account, reload }: InviteProps) {
  const t = useT();
  const [name, setName] = useState(account?.name ?? "");
  const [host, setHost] = useState("");
  const [busy, error, run] = useAction();
  const waiting = useRef<AbortController | null>(null);
  const [isMember, setIsMember] = useState(false);
  useEffect(() => () => waiting.current?.abort(), []);
  // Members use the same room link, but they walk straight in.
  useEffect(() => {
    if (account)
      api.workspaces().then(
        (list) => setIsMember(list.some((w) => w.slug === invite.workspace.slug)),
        () => {},
      );
  }, [account, invite.workspace.slug]);
  const place = invite.areaId ? `area:${invite.areaId}` : "";
  const enter = (goTo: string) => go(`/${invite.workspace.slug}${goTo ? `?ir=${encodeURIComponent(goTo)}` : ""}`, true);

  if (isMember)
    return (
      <div className="stack">
        <h1>{t("visit.title", { office: invite.workspace.name })}</h1>
        <Button look="main" onClick={() => enter(place)}>
          {t(place ? "visit.room" : "enter")}
        </Button>
      </div>
    );
  if (!invite.guests)
    return (
      <div className="stack">
        <h1>{t("visit.title", { office: invite.workspace.name })}</h1>
        <ErrorNote>{t("error.guestsOff")}</ErrorNote>
      </div>
    );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const controller = new AbortController();
        waiting.current = controller;
        void run(async () => {
          try {
            const { slug, pass, goTo } = await api.checkin(
              token,
              name.trim(),
              host || (invite.hosts[0]?.id ?? ""),
              controller.signal,
            );
            guestPass.set(slug, pass);
            enter(goTo);
          } catch (e) {
            if ((e as Error).name !== "AbortError") throw e;
          }
        });
      }}
    >
      <h1>{t("visit.title", { office: invite.workspace.name })}</h1>
      <p>{t("visit.intro")}</p>
      {invite.hosts.length ? (
        <>
          <Field
            label={t("visit.name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={40}
            autoComplete="name"
            disabled={busy}
          />
          <div className="field">
            <label htmlFor="host">{t("visit.host")}</label>
            <select id="host" value={host || invite.hosts[0]?.id} onChange={(e) => setHost(e.target.value)} disabled={busy}>
              {invite.hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>
          {error && <ErrorNote>{t(errorKey(error))}</ErrorNote>}
          <Button type="submit" look="main" busy={busy}>
            {t(busy ? "visit.waiting" : "visit.do")}
          </Button>
          {busy && (
            <Button look="quiet" onClick={() => waiting.current?.abort()}>
              {t("cancel")}
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="lead">{t("error.nobodyHome")}</p>
          <Button onClick={reload}>{t("visit.again")}</Button>
        </>
      )}
      {!account && (
        <a className="button quiet" {...link(`/entrar?next=${encodeURIComponent(location.pathname)}`)}>
          {t("visit.account")}
        </a>
      )}
    </form>
  );
}

export const NotFound = () => {
  const t = useT();
  return (
    <Page narrow>
      <div className="stack">
        <h1>{t("missing.title")}</h1>
        <p>{t("missing.text")}</p>
        <a className="button main" {...link("/oficinas")}>
          {t("offices.mine")}
        </a>
      </div>
    </Page>
  );
};
