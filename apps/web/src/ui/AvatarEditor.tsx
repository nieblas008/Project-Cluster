import { type Avatar, avatarFor, CLOTHES, EXTRAS, HAIR_COLORS, HAIR_STYLES, SKINS, TOPS } from "@cluster/shared";
import type { ReactNode } from "react";
import { type Key, useT } from "../lib/i18n.ts";
import { Button, Person } from "./kit.tsx";

type Props = { avatar: Avatar; change: (avatar: Avatar) => void };

export function AvatarEditor({ avatar, change }: Props) {
  const t = useT();
  const set = (part: Partial<Avatar>) => change({ ...avatar, ...part });

  const colors = (label: Key, list: readonly string[], value: number, pick: (i: number) => void) => (
    <Row label={t(label)}>
      {list.map((color, i) => (
        <button
          key={color}
          type="button"
          className="swatch"
          style={{ background: color }}
          aria-label={`${t(label)} ${i + 1}`}
          aria-pressed={i === value}
          onClick={() => pick(i)}
        />
      ))}
    </Row>
  );
  const looks = <K extends "hair" | "top" | "extra">(label: Key, part: K, list: readonly Avatar[K][]) => (
    <Row label={t(label)}>
      {list.map((value) => (
        <button
          key={value}
          type="button"
          className="look"
          aria-label={t(`avatar.${part}.${value}` as Key)}
          data-tip={t(`avatar.${part}.${value}` as Key)}
          aria-pressed={avatar[part] === value}
          onClick={() => set({ [part]: value })}
        >
          <Person avatar={JSON.stringify({ ...avatar, [part]: value })} head={part !== "top"} />
        </button>
      ))}
    </Row>
  );

  return (
    <div className="avatar-editor">
      <div className="avatar-now">
        <Person avatar={JSON.stringify(avatar)} scale={4} />
        <Button look="quiet" onClick={() => change(avatarFor(crypto.randomUUID()))}>
          {t("avatar.random")}
        </Button>
      </div>
      <div className="avatar-parts">
        {colors("avatar.skin", SKINS, avatar.skin, (skin) => set({ skin }))}
        {looks("avatar.hair", "hair", HAIR_STYLES)}
        {colors("avatar.hairColor", HAIR_COLORS, avatar.hairColor, (hairColor) => set({ hairColor }))}
        {looks("avatar.top", "top", TOPS)}
        {colors("avatar.topColor", CLOTHES, avatar.topColor, (topColor) => set({ topColor }))}
        {colors("avatar.bottomColor", CLOTHES, avatar.bottomColor, (bottomColor) => set({ bottomColor }))}
        {looks("avatar.extra", "extra", EXTRAS)}
      </div>
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <fieldset className="avatar-row">
    <legend>{label}</legend>
    <div>{children}</div>
  </fieldset>
);
