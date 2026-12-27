import {
  type Area,
  type Direction,
  Ground,
  type LayoutId,
  type MapObject,
  type ObjectType,
  type OfficeMap,
  type SizeId,
  type ThemeId,
} from "./map.ts";

/**
 * Offices are generated from blocks of 10 x 8 tiles with two-tile hallways between them. All the layouts are our own.
 */
const BLOCK_W = 10;
const BLOCK_H = 8;
const HALL = 2;
const MARGIN = 3;

type Block = "meeting" | "team" | "lounge" | "lobby" | "garden";

const PLANS: Record<SizeId, Block[][]> = {
  small: [
    ["meeting", "meeting", "lounge"],
    ["team", "team", "lobby"],
  ],
  medium: [
    ["meeting", "meeting", "meeting", "lounge"],
    ["team", "team", "team", "team"],
    ["team", "garden", "lobby", "meeting"],
  ],
  large: [
    ["meeting", "meeting", "meeting", "meeting", "lounge"],
    ["team", "team", "team", "team", "team"],
    ["team", "team", "garden", "team", "team"],
    ["meeting", "lounge", "lobby", "garden", "meeting"],
  ],
};

export type TemplateNames = { meeting: string[]; team: string; desk: string; lounge: string; lobby: string; garden: string };
export const TEMPLATE_NAMES: Record<"es" | "en", TemplateNames> = {
  es: {
    meeting: ["Sala Faro", "Sala Muelle", "Sala Cardón", "Sala Médano", "Sala Marea", "Sala Mirador", "Sala Viento"],
    team: "Equipo",
    desk: "Escritorio",
    lounge: "Sala de estar",
    lobby: "Recepción",
    garden: "Jardín",
  },
  en: {
    meeting: ["Lighthouse", "Pier", "Cactus", "Dune", "Tide", "Lookout", "Wind"],
    team: "Team",
    desk: "Desk",
    lounge: "Lounge",
    lobby: "Lobby",
    garden: "Garden",
  },
};

export type TemplateOptions = { layout: LayoutId; theme: ThemeId; size: SizeId; lang?: "es" | "en" };

export function generateOffice({ layout, theme, size, lang = "es" }: TemplateOptions): OfficeMap {
  const plan = PLANS[size];
  const names = TEMPLATE_NAMES[lang];
  const cols = (plan[0] as Block[]).length;
  const rows = plan.length;
  // Building: outer wall, then a hallway around every block.
  const innerW = cols * BLOCK_W + (cols + 1) * HALL;
  const innerH = rows * BLOCK_H + (rows + 1) * HALL;
  const width = innerW + 2 + MARGIN * 2;
  const height = innerH + 2 + MARGIN * 2;
  const ground = new Array<number>(width * height).fill(Ground.Grass);
  const walls = new Array<number>(width * height).fill(0);
  const objects: MapObject[] = [];
  const areas: Area[] = [];
  const at = (x: number, y: number) => y * width + x;

  const fill = (x: number, y: number, w: number, h: number, value: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) ground[at(i, j)] = value;
  };
  const box = (x: number, y: number, w: number, h: number) => {
    for (let i = x; i < x + w; i++) walls[at(i, y)] = walls[at(i, y + h - 1)] = 1;
    for (let j = y; j < y + h; j++) walls[at(x, j)] = walls[at(x + w - 1, j)] = 1;
  };
  const open = (x: number, y: number) => {
    walls[at(x, y)] = 0;
  };
  const put = (
    type: ObjectType,
    x: number,
    y: number,
    w = 1,
    h = 1,
    { solid = true, color = 0, facing = "down" as Direction } = {},
  ) => {
    objects.push({ id: `o${objects.length + 1}`, type, x, y, w, h, solid, color, facing });
  };

  box(MARGIN, MARGIN, innerW + 2, innerH + 2);
  fill(MARGIN, MARGIN, innerW + 2, innerH + 2, Ground.Floor);

  let meetings = 0;
  let teams = 0;
  let desks = 0;
  let spawn = { x: MARGIN + 2, y: MARGIN + 2 };
  const teamTotal = plan.flat().filter((b) => b === "team").length;

  const desk = (x: number, y: number, w: number, h: number, deskType: "open" | "private", facing: "down" | "up") => {
    desks++;
    // The desk object takes two tiles, and the chair stays free so that its owner can sit.
    const cx = x + Math.floor((w - 2) / 2);
    const deskY = facing === "down" ? y : y + h - 1;
    const chairY = facing === "down" ? deskY + 1 : deskY - 1;
    put("desk", cx, deskY, 2, 1, { color: desks % 4, facing });
    put("chair", cx, chairY, 1, 1, { solid: false, color: desks % 4, facing: facing === "down" ? "up" : "down" });
    areas.push({
      id: `desk-${desks}`,
      kind: "desk",
      name: `${names.desk} ${desks}`,
      x,
      y,
      w,
      h,
      deskType,
      seat: { x: cx, y: chairY },
    });
  };

  plan.forEach((row, r) => {
    row.forEach((block, c) => {
      const x = MARGIN + 1 + HALL + c * (BLOCK_W + HALL);
      const y = MARGIN + 1 + HALL + r * (BLOCK_H + HALL);
      // Rooms open to the hallway below them, except on the last row.
      const doorY = r === rows - 1 ? y : y + BLOCK_H - 1;

      if (block === "meeting") {
        const name = names.meeting[meetings % names.meeting.length] as string;
        meetings++;
        const big = meetings % 2 === 1;
        fill(x, y, BLOCK_W, BLOCK_H, Ground.Room);
        box(x, y, BLOCK_W, BLOCK_H);
        open(x + 4, doorY);
        open(x + 5, doorY);
        const tableY = y + 3;
        put("rug", x + 2, y + 2, 6, 4, { solid: false, color: meetings % 4 });
        put("table", x + 3, tableY, 4, 2, { color: meetings % 4 });
        for (const i of big ? [3, 4, 5, 6] : [3, 6]) {
          put("chair", x + i, tableY - 1, 1, 1, { solid: false, color: meetings % 4, facing: "down" });
          put("chair", x + i, tableY + 2, 1, 1, { solid: false, color: meetings % 4, facing: "up" });
        }
        put("screen", x + 1, tableY, 1, 2, { facing: "right" });
        put("whiteboard", x + 8, tableY, 1, 2, { facing: "left" });
        put("plant", x + 1, doorY === y ? y + BLOCK_H - 2 : y + 1);
        areas.push({
          id: `room-${meetings}`,
          kind: "meeting",
          name,
          x: x + 1,
          y: y + 1,
          w: BLOCK_W - 2,
          h: BLOCK_H - 2,
          capacity: big ? 8 : 4,
          seat: { x: x + 3, y: tableY + 2 },
        });
        return;
      }

      if (block === "team") {
        const n = teams++;
        const isPrivate = layout === "private" || (layout === "hybrid" && n >= Math.ceil(teamTotal / 2));
        fill(x, y, BLOCK_W, BLOCK_H, isPrivate ? Ground.Private : Ground.Carpet);
        areas.push({
          id: `team-${n + 1}`,
          kind: "team",
          name: `${names.team} ${n + 1}`,
          x,
          y,
          w: BLOCK_W,
          h: BLOCK_H,
          seat: isPrivate ? { x: x + 3, y } : { x: x + 4, y: y + 3 },
        });
        if (isPrivate) {
          // Four offices of 5 x 4. The ones on top open to the hallway above, and the others to the one below.
          for (const ox of [0, 5]) {
            for (const top of [true, false]) {
              const oy = top ? 0 : 4;
              box(x + ox, y + oy, 5, 4);
              open(x + ox + 3, top ? y : y + BLOCK_H - 1);
              desk(x + ox + 1, y + oy + 1, 3, 2, "private", top ? "down" : "up");
            }
          }
          return;
        }
        for (const [j, oy] of [0, 5].entries()) {
          for (let i = 0; i < 3; i++) desk(x + i * 3 + (i === 2 ? 1 : 0), y + oy, 3, 3, "open", j === 0 ? "down" : "up");
        }
        put("plant", x + 9, y + 3, 1, 1);
        put("lamp", x, y + 4, 1, 1);
        return;
      }

      if (block === "lounge") {
        fill(x, y, BLOCK_W, BLOCK_H, Ground.Lounge);
        put("rug", x + 2, y + 2, 6, 4, { solid: false, color: 2 });
        put("sofa", x + 3, y + 1, 3, 1, { color: 1, facing: "down" });
        put("sofa", x + 3, y + 6, 3, 1, { color: 1, facing: "up" });
        put("armchair", x + 1, y + 3, 1, 1, { color: 3, facing: "right" });
        put("armchair", x + 7, y + 4, 1, 1, { color: 3, facing: "left" });
        put("table", x + 3, y + 3, 3, 1, { color: 2 });
        put("coffee", x + 9, y, 1, 1);
        put("shelf", x, y, 2, 1);
        put("plant", x + 9, y + 7);
        put("lamp", x, y + 7);
        areas.push({
          id: `common-${areas.length}`,
          kind: "common",
          name: names.lounge,
          x,
          y,
          w: BLOCK_W,
          h: BLOCK_H,
          seat: { x: x + 4, y: y + 4 },
        });
        return;
      }

      if (block === "garden") {
        fill(x, y, BLOCK_W, BLOCK_H, Ground.Grass);
        for (const [tx, ty] of [
          [0, 0],
          [8, 0],
          [0, 6],
          [8, 6],
        ] as const)
          put("tree", x + tx, y + ty, 2, 2);
        put("table", x + 4, y + 3, 2, 1, { color: 1 });
        put("chair", x + 4, y + 2, 1, 1, { solid: false, color: 1, facing: "down" });
        put("chair", x + 5, y + 4, 1, 1, { solid: false, color: 1, facing: "up" });
        areas.push({
          id: `common-${areas.length}`,
          kind: "common",
          name: names.garden,
          x,
          y,
          w: BLOCK_W,
          h: BLOCK_H,
          seat: { x: x + 4, y: y + 4 },
        });
        return;
      }

      fill(x, y, BLOCK_W, BLOCK_H, Ground.Lounge);
      put("counter", x + 3, y + 2, 4, 1, { color: 0 });
      put("sofa", x + 1, y + 6, 2, 1, { color: 0, facing: "up" });
      put("sofa", x + 7, y + 6, 2, 1, { color: 0, facing: "up" });
      put("plant", x, y);
      put("plant", x + 9, y);
      areas.push({ id: "lobby", kind: "lobby", name: names.lobby, x, y, w: BLOCK_W, h: BLOCK_H, seat: { x: x + 4, y: y + 4 } });
      spawn = { x: x + 4, y: y + 4 };
    });
  });

  // A few trees outside, away from the building.
  for (let i = 0; i < width - 2; i += 7) {
    put("tree", i, 0, 2, 2);
    put("tree", Math.min(i + 3, width - 2), height - 2, 2, 2);
  }

  return { version: 1, width, height, theme, layout, size, ground, walls, objects, areas, spawn };
}
