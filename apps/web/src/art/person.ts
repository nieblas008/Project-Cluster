import { type Avatar, CLOTHES, type Direction, HAIR_COLORS, SKINS } from "@cluster/shared";
import { canvas, type Pen, pen, shade } from "./pixels.ts";

/** Size of a person in real pixels. The feet stand at the bottom center. */
export const PERSON_W = 32;
export const PERSON_H = 48;
export const DIRECTIONS: Direction[] = ["down", "left", "right", "up"];
export const FRAMES = 3;

const LINE = "#2b2430";

/** One row for each direction and one column for each step of the walk. */
export function paintPerson(avatar: Avatar): HTMLCanvasElement {
  const [c, ctx] = canvas(PERSON_W * FRAMES, PERSON_H * DIRECTIONS.length);
  DIRECTIONS.forEach((dir, row) => {
    for (let frame = 0; frame < FRAMES; frame++) {
      const cell = pen(ctx, frame * PERSON_W, row * PERSON_H);
      const flip = dir === "right";
      // Drawing to the left and mirroring keeps both sides equal.
      const p: Pen = flip ? { ...cell, rect: (color, x, y, w = 1, h = 1) => cell.rect(color, 16 - x - w, y, w, h) } : cell;
      person(p, avatar, dir === "right" ? "left" : dir, frame);
    }
  });
  return c;
}

function person(p: Pen, a: Avatar, dir: "down" | "left" | "up", frame: number) {
  const skin = SKINS[a.skin] as string;
  const top = CLOTHES[a.topColor] as string;
  const legs = shade(CLOTHES[a.bottomColor] as string, -0.25);
  const hair = HAIR_COLORS[a.hairColor] as string;
  const bob = frame === 0 ? 0 : -1;
  const side = dir === "left";

  p.rect("rgba(16,32,40,.22)", 3, 22, 10, 2);

  // Legs
  if (side) {
    const step = frame === 0 ? 0 : frame === 1 ? 2 : -2;
    p.rect(shade(legs, -0.2), 7 - step / 2, 17, 3, 5);
    p.rect(legs, 6 + step / 2, 17, 3, 5);
    p.rect(LINE, 5 + step / 2, 22, 4, 1);
  } else {
    const left = frame === 1 ? 1 : 0;
    const right = frame === 2 ? 1 : 0;
    p.rect(legs, 5, 17, 3, 5 - left);
    p.rect(legs, 8, 17, 3, 5 - right);
    p.rect(shade(legs, -0.25), 8, 18, 1, 4 - right);
    p.rect(LINE, 5, 22 - left, 3, 1);
    p.rect(LINE, 8, 22 - right, 3, 1);
  }

  // Body
  const y = bob;
  const bx = side ? 5 : 4;
  const bw = side ? 6 : 8;
  p.rect(top, bx, 11 + y, bw, 7);
  p.rect(shade(top, 0.18), bx, 11 + y, bw, 1);
  p.rect(shade(top, -0.18), bx, 17 + y, bw, 1);
  const swing = frame === 0 ? 0 : frame === 1 ? 1 : -1;
  if (side) {
    p.rect(shade(top, -0.14), 7 - swing, 12 + y, 2, 4);
    p.rect(skin, 7 - swing, 16 + y, 2, 1);
  } else {
    p.rect(shade(top, -0.14), 3, 12 + y, 1, 4 + Math.max(0, swing));
    p.rect(shade(top, -0.14), 12, 12 + y, 1, 4 + Math.max(0, -swing));
    p.rect(skin, 3, 16 + y + Math.max(0, swing), 1, 1);
    p.rect(skin, 12, 16 + y + Math.max(0, -swing), 1, 1);
  }
  clothes(p, a, dir, y, top, bx, bw);

  // Head
  p.rect(skin, 4, 3 + y, 8, 8);
  p.rect(shade(skin, -0.12), 4, 10 + y, 8, 1);
  if (dir === "down") {
    p.rect(LINE, 6, 6 + y, 1, 2);
    p.rect(LINE, 9, 6 + y, 1, 2);
    p.rect(shade(skin, -0.28), 7, 9 + y, 2, 1);
    p.rect(shade(skin, 0.2), 4, 4 + y, 1, 4);
  } else if (side) {
    p.rect(LINE, 5, 6 + y, 1, 2);
    p.rect(shade(skin, -0.18), 3, 7 + y, 1, 1);
    p.rect(shade(skin, -0.2), 9, 7 + y, 1, 2);
  }
  hairdo(p, a, dir, y, hair);
  extras(p, a, dir, y, hair, top);
}

function clothes(p: Pen, a: Avatar, dir: string, y: number, top: string, bx: number, bw: number) {
  if (a.top === "stripes") for (const j of [13, 15]) p.rect(shade(top, 0.6), bx, j + y, bw, 1);
  if (dir === "up") {
    if (a.top === "hoodie") p.rect(shade(top, -0.22), 5, 11 + y, 6, 3);
    if (a.top === "overalls") {
      p.rect("#4a6a8f", bx, 14 + y, bw, 4);
      p.rect("#4a6a8f", bx + 1, 11 + y, 1, 3);
      p.rect("#4a6a8f", bx + bw - 2, 11 + y, 1, 3);
    }
    return;
  }
  if (a.top === "hoodie") {
    p.rect(shade(top, -0.22), bx, 11 + y, bw, 1);
    p.rect(shade(top, -0.12), bx + 1, 15 + y, bw - 2, 2);
    if (dir === "down") {
      p.rect("#ffffff", 7, 12 + y, 1, 2);
      p.rect("#ffffff", 9, 12 + y, 1, 2);
    }
  }
  if (a.top === "shirt" && dir === "down") {
    p.rect("#ffffff", 6, 11 + y, 4, 1);
    p.rect(shade(top, -0.3), 8, 12 + y, 1, 6);
  }
  if (a.top === "overalls") {
    p.rect("#4a6a8f", bx, 14 + y, bw, 4);
    p.rect("#4a6a8f", bx + 1, 11 + y, 1, 3);
    p.rect("#4a6a8f", bx + bw - 2, 11 + y, 1, 3);
    if (dir === "down") p.rect("#5d80a8", 6, 13 + y, 4, 3);
  }
}

function hairdo(p: Pen, a: Avatar, dir: string, y: number, hair: string) {
  if (a.hair === "bald") return;
  const light = shade(hair, 0.18);
  const back = dir === "up";
  if (a.hair === "buzz") {
    p.rect(hair, 4, 2 + y, 8, back ? 6 : 2);
    return;
  }
  if (a.hair === "mohawk") {
    p.rect(hair, 7, -1 + y + 1, 2, back ? 9 : 4);
    p.rect(light, 7, y, 1, 2);
    return;
  }
  // The cap of hair that the other styles share.
  p.rect(hair, 4, 1 + y, 8, 3);
  p.rect(hair, 3, 2 + y, 10, back ? 7 : 2);
  p.rect(light, 5, 1 + y, 4, 1);
  if (dir === "down") {
    p.rect(hair, 3, 3 + y, 1, 4);
    p.rect(hair, 12, 3 + y, 1, 4);
    p.rect(hair, 4, 4 + y, 3, 1);
  }
  if (dir === "left") {
    p.rect(hair, 8, 3 + y, 5, 5);
    p.rect(hair, 4, 4 + y, 2, 1);
  }
  const fall = (length: number) => {
    if (back) p.rect(hair, 3, 5 + y, 10, length);
    else if (dir === "left") p.rect(hair, 9, 5 + y, 4, length);
    else {
      p.rect(hair, 2, 4 + y, 2, length);
      p.rect(hair, 12, 4 + y, 2, length);
    }
  };
  if (a.hair === "bob") fall(6);
  if (a.hair === "long") fall(10);
  if (a.hair === "curly") {
    for (const [x, j] of [
      [2, 2],
      [4, 0],
      [7, -0],
      [10, 0],
      [12, 2],
    ] as const)
      p.rect(hair, x, j + y, 3, 3);
    fall(4);
    p.rect(light, 5, y, 1, 1);
    p.rect(light, 10, 1 + y, 1, 1);
  }
  if (a.hair === "bun") {
    p.rect(hair, 6, 0, 4, 2);
    p.rect(light, 7, 0, 1, 1);
  }
}

function extras(p: Pen, a: Avatar, dir: string, y: number, hair: string, top: string) {
  const color = shade(top, -0.3);
  switch (a.extra) {
    case "glasses":
      if (dir === "down") {
        p.rect(LINE, 5, 5 + y, 3, 1);
        p.rect(LINE, 9, 5 + y, 3, 1);
        p.rect("#cfe9ee", 5, 6 + y, 1, 2);
        p.rect("#cfe9ee", 11, 6 + y, 1, 2);
        p.rect(LINE, 8, 6 + y, 1, 1);
      } else if (dir === "left") p.rect(LINE, 4, 5 + y, 5, 1);
      break;
    case "cap":
      p.rect(color, 3, 1 + y, 10, 3);
      p.rect(shade(color, 0.2), 4, 1 + y, 8, 1);
      if (dir === "down") p.rect(shade(color, -0.2), 3, 4 + y, 10, 1);
      if (dir === "left") p.rect(shade(color, -0.2), 1, 3 + y, 5, 1);
      break;
    case "beanie":
      p.rect(color, 4, y, 8, 3);
      p.rect(shade(color, 0.25), 3, 3 + y, 10, 2);
      p.rect("#ffffff", 7, Math.max(0, y), 2, 1);
      break;
    case "headphones":
      p.rect(LINE, 4, y + 1, 8, 1);
      if (dir === "left") p.rect(LINE, 8, 5 + y, 3, 4);
      else {
        p.rect(LINE, 2, 5 + y, 2, 4);
        p.rect(LINE, 12, 5 + y, 2, 4);
      }
      break;
    case "beard":
      if (dir === "down") {
        p.rect(hair, 4, 8 + y, 8, 3);
        p.rect(shade(SKINS[a.skin] as string, -0.35), 7, 9 + y, 2, 1);
      } else if (dir === "left") p.rect(hair, 4, 8 + y, 5, 3);
      break;
  }
}

/** The kart people drive while they hold Shift. */
export function paintKart(): HTMLCanvasElement {
  const [c, ctx] = canvas(40, 24);
  const p = pen(ctx);
  p.rect("rgba(16,32,40,.25)", 1, 10, 18, 2);
  p.rect("#e4572e", 1, 3, 18, 6);
  p.rect("#ff8a5f", 1, 3, 18, 1);
  p.rect("#a93a1b", 1, 8, 18, 1);
  p.rect("#ffffff", 9, 3, 2, 5);
  p.rect("#26323a", 0, 7, 5, 4);
  p.rect("#26323a", 15, 7, 5, 4);
  p.rect("#8c9aa3", 1, 8, 2, 2);
  p.rect("#8c9aa3", 17, 8, 2, 2);
  return c;
}
