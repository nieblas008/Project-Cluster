import { type Avatar, DEFAULT_HEARING } from "@cluster/shared";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Lang } from "./i18n.ts";

/** What each person decides for themselves. It stays in their browser. */
export type Prefs = {
  lang: Lang;
  theme: "system" | "light" | "dark";
  view: "auto" | "immersive" | "simplified";
  hearing: number;
  /** Hear nearby conversations right away, or only after choosing to listen. */
  autoListen: boolean;
  quiet: boolean;
  dimInBackground: boolean;
  muteOnBlur: boolean;
  notifications: boolean;
  sounds: boolean;
  hideSelf: boolean;
  noiseSuppression: boolean;
  micId: string;
  camId: string;
  speakerId: string;
  volumes: Record<string, number>;
  minimap: boolean;
  /** Guests have no account, so their look stays here. */
  guestAvatar: Avatar | null;
};

const browserLang = (): Lang => (navigator.language.toLowerCase().startsWith("es") ? "es" : "en");

export const usePrefs = create<Prefs>()(
  persist(
    (): Prefs => ({
      lang: browserLang(),
      theme: "system",
      view: "auto",
      hearing: DEFAULT_HEARING,
      autoListen: true,
      quiet: false,
      dimInBackground: false,
      muteOnBlur: false,
      notifications: false,
      sounds: true,
      hideSelf: false,
      noiseSuppression: true,
      micId: "",
      camId: "",
      speakerId: "",
      volumes: {},
      minimap: true,
      guestAvatar: null,
    }),
    { name: "cluster", version: 1 },
  ),
);

export const setPrefs = (change: Partial<Prefs>) => usePrefs.setState(change);

/** Writes the language and color mode on the page, now and each time they change. */
export function applyPrefs() {
  const apply = ({ lang, theme }: Prefs) => {
    document.documentElement.lang = lang;
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  };
  apply(usePrefs.getState());
  usePrefs.subscribe(apply);
}
