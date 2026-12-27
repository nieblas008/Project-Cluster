// Prints the backlog as Spanish Markdown for the Notion board.
import { readFileSync } from "node:fs";

const read = (f) =>
  readFileSync(new URL(`../docs/features/${f}`, import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split("|"));
const feats = new Map(read("catalog.psv").map((r) => [r[0], r[2]]));
const names = {
  2: "Chat, edición y pisos",
  3: "Reuniones completas",
  4: "Integraciones y datos",
  5: "Escritorio, móvil y extras",
};
let phase = 0;
for (const [id, p, es, , ids, size, prio, done] of read("tasks.psv")) {
  if (p !== phase) {
    phase = p;
    console.log(`\n## Fase ${p}: ${names[p]}\n`);
  }
  console.log(
    `### ${id} ${es}\n- Tamaño: ${size}\n- Prioridad: ${prio}\n- Terminado cuando: ${done}\n- Funciones que cubre: ${ids
      .split(",")
      .map((i) => `${i} ${feats.get(i)}`)
      .join("; ")}\n`,
  );
}
