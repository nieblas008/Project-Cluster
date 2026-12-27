// Fills one office with people who never stop walking, and says what it costs. The server has to be running already:
//   node scripts/load.mjs <people> <seconds> <pid of the server>
import { readFileSync } from "node:fs";
import { Client } from "@colyseus/sdk";
import { buildCollision, findPath, isWalkable, STEP_MS } from "../packages/shared/src/index.ts";

const [people = 50, seconds = 15, pid] = process.argv.slice(2).map(Number);
const url = process.env.APP_URL ?? "http://localhost:2567";
const origin = new URL(url).origin;
const run = Date.now().toString(36);

async function call(path, body, cookie = "") {
  const res = await fetch(`${url}/api${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin,
      cookie,
      "x-forwarded-for": `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return {
    body: await res.json(),
    cookie: res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  };
}
const signUp = async (i) =>
  (await call("/auth/sign-up/email", { name: `Bot ${i}`, email: `bot${i}-${run}@example.com`, password: "a-long-password" }))
    .cookie;

const owner = await signUp(0);
const { slug } = (await call("/workspaces", { name: `Load ${run}`, layout: "open", theme: "costa", size: "large" }, owner)).body;
const { token } = (await call(`/w/${slug}/invites`, { kind: "member" }, owner)).body;

let bytes = 0;
let sent = 0;
let rejected = 0;
const rooms = [];
for (let i = 0; i < people; i++) {
  const cookie = i ? await signUp(i) : owner;
  if (i) await call(`/invites/${token}/accept`, {}, cookie);
  const { workspace, ticket, me } = (await call(`/w/${slug}/enter`, {}, cookie)).body;
  const room = await new Client(url, { headers: { origin } }).joinOrCreate("office", { workspaceId: workspace.id, ticket });
  const collision = buildCollision(workspace.map);
  let at = null;
  let path = [];
  room.onMessage("*", () => {});
  room.onMessage("position", (p) => {
    rejected++;
    at = p;
    path = [];
  });
  const socket = room.connection.transport.ws;
  socket.addEventListener("message", (e) => (bytes += e.data.byteLength));
  const timer = setInterval(() => {
    at ??= room.state.players?.get(me.id) && { x: room.state.players.get(me.id).x, y: room.state.players.get(me.id).y };
    if (!at) return;
    while (!path.length) {
      const to = { x: Math.floor(Math.random() * collision.width), y: Math.floor(Math.random() * collision.height) };
      if (isWalkable(collision, to.x, to.y)) path = findPath(collision, at, to);
    }
    at = path.shift();
    sent++;
    room.send("step", { ...at, kart: false });
  }, STEP_MS);
  rooms.push({ room, timer });
}

// Linux counts the processor time of a process in hundredths of a second.
const ticks = () =>
  pid
    ? readFileSync(`/proc/${pid}/stat`, "utf8")
        .split(") ")[1]
        .split(" ")
        .slice(11, 13)
        .reduce((a, b) => a + Number(b), 0)
    : 0;
await new Promise((r) => setTimeout(r, 1000));
bytes = sent = rejected = 0;
const before = ticks();
const start = Date.now();
await new Promise((r) => setTimeout(r, seconds * 1000));
const elapsed = (Date.now() - start) / 1000;
const pings = await Promise.all(rooms.slice(0, 10).map(({ room }) => new Promise((r) => room.ping(r))));
console.log({
  people,
  stepsPerSecond: Math.round(sent / elapsed),
  rejected,
  server: pid ? `${((ticks() - before) / elapsed).toFixed(1)}% of one core` : "unknown (no pid)",
  downPerPerson: `${(bytes / people / elapsed / 1024).toFixed(1)} KB/s`,
  slowestPing: `${Math.max(...pings)} ms`,
});
for (const { room, timer } of rooms) {
  clearInterval(timer);
  void room.leave();
}
setTimeout(() => process.exit(0), 500);
