import { z } from "zod";

export const SKINS = ["#ffd9b8", "#f3bd92", "#d99a6c", "#b87345", "#8a5230", "#5c3620"] as const;
export const HAIR_COLORS = ["#2a1f1c", "#5b3a24", "#a3672f", "#e0b04c", "#c8472f", "#9a9fa6", "#3c6e9f", "#b5509c"] as const;
export const CLOTHES = ["#12806a", "#2f5fa8", "#c9452b", "#e09a1a", "#7a56b8", "#d86a94", "#44525c", "#f1f3f2"] as const;
export const HAIR_STYLES = ["short", "bob", "long", "curly", "bun", "buzz", "mohawk", "bald"] as const;
export const TOPS = ["tee", "hoodie", "shirt", "stripes", "overalls"] as const;
export const EXTRAS = ["none", "glasses", "cap", "beanie", "headphones", "beard"] as const;

const index = (length: number) =>
  z
    .number()
    .int()
    .min(0)
    .max(length - 1);

export const avatarSchema = z.object({
  skin: index(SKINS.length),
  hair: z.enum(HAIR_STYLES),
  hairColor: index(HAIR_COLORS.length),
  top: z.enum(TOPS),
  topColor: index(CLOTHES.length),
  bottomColor: index(CLOTHES.length),
  extra: z.enum(EXTRAS),
});
export type Avatar = z.infer<typeof avatarSchema>;

/** The same person always starts with the same look, even before choosing one. */
export function avatarFor(seed: string): Avatar {
  let n = 2166136261;
  for (const ch of seed) n = Math.imul(n ^ ch.charCodeAt(0), 16777619) >>> 0;
  const pick = (length: number) => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return Math.floor((n / 2 ** 32) * length);
  };
  return {
    skin: pick(SKINS.length),
    hair: HAIR_STYLES[pick(HAIR_STYLES.length)] ?? "short",
    hairColor: pick(HAIR_COLORS.length),
    top: TOPS[pick(TOPS.length)] ?? "tee",
    topColor: pick(CLOTHES.length),
    bottomColor: pick(CLOTHES.length),
    extra: EXTRAS[pick(EXTRAS.length)] ?? "none",
  };
}
