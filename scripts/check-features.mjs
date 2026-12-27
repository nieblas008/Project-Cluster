// Verifies that the plan covers the whole feature catalog:
//  - every feature has a known source and a phase
//  - every feature of phases 2-5 belongs to exactly one task of that same phase
//  - every phase 1 feature has an explicit status in coverage.json
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../docs/features/${f}`, import.meta.url), "utf8");
const rows = (f) =>
  read(f)
    .trim()
    .split("\n")
    .map((l) => l.split("|"));
const sources = JSON.parse(read("sources.json"));
const coverage = JSON.parse(read("coverage.json"));
const errors = [];
const features = new Map();
for (const [id, area, es, en, src, phase] of rows("catalog.psv")) {
  if (features.has(id)) errors.push(`duplicate feature ${id}`);
  if (!sources[src]) errors.push(`${id}: unknown source ${src}`);
  if (!es || !en || !area) errors.push(`${id}: missing text`);
  features.set(id, { phase: Number(phase), en });
}
const owner = new Map();
for (const [task, phase, , , ids] of rows("tasks.psv")) {
  for (const id of ids.split(",")) {
    const f = features.get(id);
    if (!f) errors.push(`${task}: unknown feature ${id}`);
    else if (f.phase !== Number(phase)) errors.push(`${task}: ${id} is phase ${f.phase}`);
    if (owner.has(id)) errors.push(`${id} is in ${owner.get(id)} and ${task}`);
    owner.set(id, task);
  }
}
const allowed = new Set(["done", "partial", "pending"]);
for (const [id, f] of features) {
  if (f.phase > 1 && !owner.has(id)) errors.push(`${id} (${f.en}) has no task`);
  if (f.phase === 1 && !allowed.has(coverage[id]?.status)) errors.push(`${id} has no status in coverage.json`);
}
for (const id of Object.keys(coverage)) if (!features.has(id)) errors.push(`coverage: unknown ${id}`);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
const count = (s) => Object.values(coverage).filter((c) => c.status === s).length;
console.log(
  `${features.size} features, ${owner.size} planned in tasks, phase 1: ${count("done")} done, ${count("partial")} partial, ${count("pending")} pending`,
);
