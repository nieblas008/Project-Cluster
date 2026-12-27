/**
 * All the art of the office is drawn here with code, in blocks of 2 x 2 pixels, so there are no image files whose
 * license we would have to track.
 */
export type Pen = {
  /** Fills a rectangle measured in art pixels. */
  rect: (color: string, x: number, y: number, w?: number, h?: number) => void;
  /** Draws rows of text where each character is a color of the palette and a space is empty. */
  sprite: (rows: string[], palette: Record<string, string>, x: number, y: number, flip?: boolean) => void;
};

export const SCALE = 2;

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

export function pen(ctx: CanvasRenderingContext2D, ox = 0, oy = 0): Pen {
  const rect: Pen["rect"] = (color, x, y, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(ox + x * SCALE, oy + y * SCALE, w * SCALE, h * SCALE);
  };
  return {
    rect,
    sprite: (rows, palette, x, y, flip = false) => {
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          const color = palette[row[flip ? row.length - 1 - i : i] as string];
          if (color) rect(color, x + i, y + j);
        }
      });
    },
  };
}

/** Lighter with a positive amount and darker with a negative one, from -1 to 1. */
export function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const mix = (v: number) => Math.round(amount > 0 ? v + (255 - v) * amount : v * (1 + amount));
  const [r, g, b] = [mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255)];
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** The same tile always gets the same speckles. */
export const noise = (x: number, y: number, k = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
