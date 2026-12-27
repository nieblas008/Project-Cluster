import { useEffect, useRef } from "react";
import { type Key, useT } from "../lib/i18n.ts";
import { usePrefs } from "../lib/prefs.ts";
import { link } from "../lib/router.ts";
import { startDemo } from "../office/demo.ts";
import { Icon, type IconName } from "./icons.tsx";
import { Brand, LanguageSwitch } from "./kit.tsx";

const POINTS: [IconName, Key, Key][] = [
  ["mic", "land.talk.title", "land.talk.text"],
  ["lock", "land.lock.title", "land.lock.text"],
  ["screen", "land.meet.title", "land.meet.text"],
  ["desk", "land.desk.title", "land.desk.text"],
];

export function Landing() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const ref = useRef<HTMLCanvasElement>(null);
  const you = t("you");
  useEffect(() => (ref.current ? startDemo(ref.current, { you, lang }) : undefined), [you, lang]);
  return (
    <div className="landing">
      <section className="hero">
        <canvas ref={ref} aria-label={t("land.canvas")} role="img" />
        <div className="hero-card">
          <header>
            <Brand />
            <LanguageSwitch />
          </header>
          <h1>{t("land.title")}</h1>
          <p>{t("land.text")}</p>
          <div className="row">
            <a className="button main" {...link("/nueva")}>
              {t("land.start")}
            </a>
            <a className="button" {...link("/oficinas")}>
              {t("land.enter")}
            </a>
          </div>
          <p className="hint">{t("land.hint")}</p>
        </div>
      </section>
      <section className="points">
        {POINTS.map(([icon, title, text]) => (
          <article key={title}>
            <Icon name={icon} size={36} />
            <h2>{t(title)}</h2>
            <p>{t(text)}</p>
          </article>
        ))}
      </section>
      <footer>
        <p>{t("land.free")}</p>
        <a href="https://github.com/nieblas008/Project-Cluster">{t("land.code")}</a>
      </footer>
    </div>
  );
}
