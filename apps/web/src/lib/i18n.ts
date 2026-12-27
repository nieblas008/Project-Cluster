import { useCallback } from "react";
import { usePrefs } from "./prefs.ts";
import { en } from "./texts.en.ts";
import { es } from "./texts.es.ts";

export type Key = keyof typeof es;
export type Lang = "es" | "en";
const TEXTS: Record<Lang, Record<Key, string>> = { es, en };

export type Vars = Record<string, string | number>;

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? "")) : text);

/** For code outside React. */
export const t = (key: Key, vars?: Vars) => fill(TEXTS[usePrefs.getState().lang][key], vars);

/** For components: they draw again when the language changes. */
export function useT() {
  const lang = usePrefs((s) => s.lang);
  return useCallback((key: Key, vars?: Vars) => fill(TEXTS[lang][key], vars), [lang]);
}

const ERRORS = [
  "invalid",
  "unauthorized",
  "notFound",
  "forbidden",
  "inviteExpired",
  "passExpired",
  "lastAdmin",
  "deactivated",
  "guestsOff",
  "nobodyHome",
  "noAnswer",
  "declined",
  "tooMany",
  "offline",
] as const;
export const errorKey = (code: string): Key =>
  (ERRORS as readonly string[]).includes(code) ? (`error.${code}` as Key) : "error.server";
