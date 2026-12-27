// Writes docs/plan.md from the list of tasks. With --check it only says whether it is up to date.
import { readFileSync, writeFileSync } from "node:fs";

const at = (path) => new URL(`../docs/${path}`, import.meta.url);
const rows = (file) =>
  readFileSync(at(`features/${file}`), "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("|"));
const names = new Map(rows("catalog.psv").map(([id, , , en]) => [id, en]));
const PHASES = {
  1: ["A living office", "Walk in, find people, talk, meet and lock the door. This is what the code does today."],
  2: ["Chat, editing and floors", "Conversations that stay, an editor to shape the office, and more than one floor."],
  3: ["Full meetings", "The calendar, recording, notes, whiteboards, virtual backgrounds and work sessions."],
  4: ["Integrations and data", "A public API, connections with other tools, statistics, single sign-on and data policies."],
  5: ["Desktop, phone and extras", "Desktop and phone apps, events, an assistant, games and the long tail."],
};
const lines = [
  "# Plan",
  "",
  "<!-- Written by scripts/plan-doc.mjs. Change docs/features/tasks.psv and run `npm run docs:features`. -->",
  "",
  "Every feature of [the list](features.md) is in phase 1 or in exactly one of these tasks. `npm run check:features` fails when one is left out. Sizes are S, M and L.",
  "",
];
for (const [phase, [title, text]] of Object.entries(PHASES)) {
  lines.push(`## Phase ${phase}: ${title}`, "", text, "");
  const tasks = rows("tasks.psv").filter((task) => task[1] === phase);
  if (!tasks.length) continue;
  lines.push("| Task | Covers | Size |", "| --- | --- | --- |");
  for (const [id, , , en, ids, size] of tasks)
    lines.push(
      `| **${id}** ${en} | ${ids
        .split(",")
        .map((f) => names.get(f))
        .join("; ")} | ${size} |`,
    );
  lines.push("");
}
const text = lines.join("\n");
if (!process.argv.includes("--check")) writeFileSync(at("plan.md"), text);
else if (readFileSync(at("plan.md"), "utf8") !== text) {
  console.error("docs/plan.md is out of date. Run npm run docs:features.");
  process.exit(1);
}
