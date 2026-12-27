import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";
import { DIRECTIONS, PERSON_H, PERSON_W } from "../art/person.ts";
import { useT } from "../lib/i18n.ts";
import { setPrefs, usePrefs } from "../lib/prefs.ts";
import { link } from "../lib/router.ts";
import { personSprite } from "../office/view.ts";
import { Icon, type IconName, Mark } from "./icons.tsx";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: "main" | "plain" | "quiet" | "danger"; busy?: boolean };
export const Button = ({ look = "plain", busy, className = "", children, ...rest }: ButtonProps) => (
  <button type="button" className={`button ${look} ${className}`} disabled={busy || rest.disabled} aria-busy={busy} {...rest}>
    {children}
  </button>
);

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  keys?: string;
  tone?: "live" | "voice" | "lock";
};
/** A button with only an icon. The label is read aloud and shows on hover. */
export const IconButton = ({ icon, label, keys, tone, className = "", ...rest }: IconButtonProps) => (
  <button
    type="button"
    className={`icon-button ${tone ?? ""} ${className}`}
    aria-label={label}
    data-tip={keys ? `${label} (${keys})` : label}
    {...rest}
  >
    <Icon name={icon} />
  </button>
);

export function Field({
  label,
  hint,
  error,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        aria-describedby={hint || error ? `${id}-hint` : undefined}
        aria-invalid={error ? true : undefined}
        {...rest}
      />
      {(error || hint) && (
        <p id={`${id}-hint`} className={error ? "error" : "hint"}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

export function Switch({
  label,
  hint,
  on,
  change,
  disabled,
}: {
  label: string;
  hint?: string;
  on: boolean;
  change: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="switch">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {/* biome-ignore lint/a11y/useAriaPropsForRole: a checkbox already tells whether it is on. */}
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => change(e.target.checked)} />
    </label>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: T;
  options: [T, string][];
  change: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={v === value} onChange={() => change(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const ErrorNote = ({ children }: { children: ReactNode }) => (
  <p className="error-note" role="alert">
    {children}
  </p>
);

/** A window over the page. The browser handles focus and the Escape key. */
export function Dialog({
  title,
  close,
  children,
  wide,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes it from the keyboard.
    <dialog
      ref={ref}
      className={`dialog ${wide ? "wide" : ""}`}
      aria-label={title}
      onClose={close}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <IconButton icon="close" label={t("close")} onClick={() => ref.current?.close()} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Somebody's look, drawn from the same sheet the office uses. */
export function Person({ avatar, scale = 1, head = false }: { avatar: string; scale?: number; head?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const h = head ? 28 : PERSON_H;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, PERSON_W, h);
    ctx.drawImage(personSprite(avatar), 0, DIRECTIONS.indexOf("down") * PERSON_H, PERSON_W, h, 0, 0, PERSON_W, h);
  }, [avatar, h]);
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas without tabindex takes no focus, and the name is always written next to it.
    <canvas
      ref={ref}
      className="person"
      width={PERSON_W}
      height={h}
      style={{ width: PERSON_W * scale, height: h * scale }}
      aria-hidden="true"
    />
  );
}

export const Brand = ({ to = "/" }: { to?: string }) => (
  <a className="brand" {...link(to)}>
    <Mark />
    <span>Cluster</span>
  </a>
);

export function LanguageSwitch() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const other = lang === "es" ? "en" : "es";
  return (
    <button type="button" className="button quiet" lang={other} onClick={() => setPrefs({ lang: other })}>
      {t("language.other")}
    </button>
  );
}

/** The frame of every page outside the office. */
export const Page = ({ children, narrow, aside }: { children: ReactNode; narrow?: boolean; aside?: ReactNode }) => (
  <div className="page">
    <header className="top">
      <Brand />
      <nav>
        <LanguageSwitch />
        {aside}
      </nav>
    </header>
    <main className={narrow ? "narrow" : ""}>{children}</main>
  </div>
);
