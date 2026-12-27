// Writes docs/features.md from the catalog, the plan and the coverage. With --check it only says whether it is up to date.
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(`../docs/${path}`, import.meta.url);
const read = (file) => readFileSync(at(`features/${file}`), "utf8");
const rows = (file) =>
  read(file)
    .trim()
    .split("\n")
    .map((line) => line.split("|"));
const sources = JSON.parse(read("sources.json"));
const coverage = JSON.parse(read("coverage.json"));
const taskOf = new Map(rows("tasks.psv").flatMap(([task, , , , ids]) => ids.split(",").map((id) => [id, task])));

const AREAS = {
  space: "Space and movement",
  presence: "Presence and calendar",
  conversations: "Conversations",
  av: "Audio and video",
  meetings: "Meetings",
  chat: "Chat",
  build: "Building the office",
  desks: "Desks",
  fun: "Fun",
  members: "Members and guests",
  calendar: "Calendar",
  integrations: "Integrations",
  admin: "Administration",
  platform: "Platform",
  events: "Events",
  ai: "AI",
};
const STATUS = { done: "Done", partial: "Partly done", pending: "Pending" };
const all = rows("catalog.psv");
const origin = (id) => (id.startsWith("G") ? "Gather" : "Another service");

const lines = [
  "# Features",
  "",
  "<!-- Written by scripts/features-doc.mjs. Change the files in docs/features and run `npm run docs:features`. -->",
  "",
  `The goal is every feature of the virtual office of Gather, plus the ones other services have and Gather does not: ${all.length} in total. Each one links to the page where we read about it. We copy what the product does, never its name, art, maps, texts or code.`,
  "",
  "Phase 1 says whether each feature works today. Later phases point to a task of [the plan](plan.md).",
  "",
];
for (const [area, title] of Object.entries(AREAS)) {
  const list = all.filter((row) => row[1] === area);
  if (!list.length) continue;
  lines.push(`## ${title}`, "", "| Feature | Comes from | Phase | Status |", "| --- | --- | --- | --- |");
  for (const [id, , , en, source, phase] of list) {
    const { status, note } = coverage[id] ?? {};
    const state = phase === "1" ? `${STATUS[status]}${note ? `. ${note}` : ""}` : `Task ${taskOf.get(id)}`;
    lines.push(`| ${en} | [${origin(id)}](${sources[source]}) | ${phase} | ${state} |`);
  }
  lines.push("");
}
const missing = [...new Set(all.map((row) => row[1]))].filter((area) => !AREAS[area]);
if (missing.length) throw new Error(`Areas without a title: ${missing}`);

const text = lines.join("\n");
if (!process.argv.includes("--check")) writeFileSync(at("features.md"), text);
else if (readFileSync(at("features.md"), "utf8") !== text) {
  console.error("docs/features.md is out of date. Run npm run docs:features.");
  process.exit(1);
}
