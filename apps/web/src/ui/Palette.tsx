import { EMOTE_ICONS, EMOTES } from "@cluster/shared";
import { useMemo, useState } from "react";
import { type Key, useT } from "../lib/i18n.ts";
import { goToPerson } from "../office/events.ts";
import { toggle } from "../office/media.ts";
import { getStage, setStatus } from "../office/stage.ts";
import { setUi, useOffice } from "../office/store.ts";
import { Dialog } from "./kit.tsx";

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Finds people, places and actions by typing. */
export function Palette() {
  const t = useT();
  const { people, meId, entry, desks } = useOffice();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const close = () => setUi({ palette: false });

  const items = useMemo(() => {
    const list: { id: string; text: string; kind: string; run: () => void }[] = [];
    for (const p of Object.values(people))
      if (p.id !== meId)
        list.push({ id: p.id, text: p.name, kind: t("palette.person"), run: () => goToPerson(getStage()?.walker, p.id) });
    for (const a of entry?.workspace.map.areas ?? []) {
      const owner = desks[a.id]?.name;
      list.push({
        id: a.id,
        text: owner ? t("desk.of", { name: owner }) : a.name,
        kind: t("palette.place"),
        run: () => getStage()?.goToArea(a.id),
      });
    }
    const act = (key: Key, run: () => void) => list.push({ id: key, text: t(key), kind: t("palette.action"), run });
    act("desk.mine", () => getStage()?.goToDesk());
    act("mic.toggle", () => void toggle("mic"));
    act("cam.toggle", () => void toggle("cam"));
    act("status.active", () => setStatus("active"));
    act("status.busy", () => setStatus("busy"));
    act("status.away", () => setStatus("away"));
    act("avatar.edit", () => setUi({ avatar: true }));
    act("settings.title", () => setUi({ panel: "settings" }));
    act("shortcuts.title", () => setUi({ shortcuts: true }));
    return list;
  }, [people, meId, entry, desks, t]);
  const found = items.filter((i) => plain(`${i.text} ${i.kind}`).includes(plain(query.trim()))).slice(0, 9);
  const chosen = Math.min(index, found.length - 1);
  const run = (item?: (typeof items)[0]) => {
    if (!item) return;
    close();
    item.run();
  };
  return (
    <Dialog title={t("palette.title")} close={close}>
      <input
        className="search"
        type="search"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={found[chosen] ? `palette-${chosen}` : undefined}
        aria-label={t("palette.hint")}
        placeholder={t("palette.hint")}
        value={query}
        autoFocus
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setIndex((chosen + (e.key === "ArrowDown" ? 1 : found.length - 1)) % Math.max(1, found.length));
          }
          if (e.key === "Enter") {
            e.preventDefault();
            run(found[chosen]);
          }
        }}
      />
      <div id="palette-list" className="palette" role="listbox" aria-label={t("palette.title")}>
        {found.map((item, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard moves through the list from the text field.
          // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the text field, which points here.
          <div
            key={`${item.kind}-${item.id}`}
            id={`palette-${i}`}
            role="option"
            aria-selected={i === chosen}
            onClick={() => run(item)}
            onPointerMove={() => setIndex(i)}
          >
            <span>{item.text}</span>
            <small>{item.kind}</small>
          </div>
        ))}
        {!found.length && <p className="hint">{t("palette.none")}</p>}
      </div>
    </Dialog>
  );
}

export function Shortcuts() {
  const t = useT();
  const mod = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";
  const rows: [string, string][] = [
    ["W A S D, ↑ ← ↓ →", t("keys.walk")],
    ["Shift", t("keys.kart")],
    [t("keys.doubleClick"), t("keys.walkTo")],
    [`${mod} + K`, t("palette.title")],
    [`${mod} + D`, t("desk.mine")],
    [`${mod} + Shift + D`, t("keys.both")],
    [`${mod} + O`, t("status.active")],
    [`${mod} + I`, t("status.busy")],
    [`${mod} + U`, t("status.away")],
    ["L", t("locate")],
    ["/", t("chat.nearby.label")],
    ["F", t("emote.party")],
    ["Z", t("emote.dance")],
    ...EMOTES.slice(0, 8).map((e, i): [string, string] => [String(i + 1), `${EMOTE_ICONS[e]} ${t(`emote.${e}` as Key)}`]),
  ];
  return (
    <Dialog title={t("shortcuts.title")} close={() => setUi({ shortcuts: false })}>
      <dl className="shortcuts">
        {rows.map(([keys, text]) => (
          <div key={keys}>
            <dt>
              <kbd>{keys}</kbd>
            </dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
