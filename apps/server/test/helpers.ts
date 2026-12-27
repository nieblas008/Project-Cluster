import { randomBytes } from "node:crypto";
import type { ClientMessages, OfficeMap, Point, Role, ServerMessages, WorkspaceSettings } from "@cluster/shared";
import { buildCollision, findPath, STEP_MS } from "@cluster/shared";
import { Client, type Room } from "@colyseus/sdk";
import pg from "pg";
import { loadConfig } from "../src/config.ts";
import { migrateDb } from "../src/db/index.ts";
import type { Media } from "../src/media.ts";
import type { OfficeState } from "../src/office/state.ts";
import { type Running, start } from "../src/server.ts";

const BASE = process.env.TEST_DATABASE_URL ?? "postgres://cluster@localhost:5433/postgres";

/** Records what the office asked LiveKit to do. */
export class FakeMedia implements Media {
  url = "ws://media.test";
  tokens: { room: string; identity: string }[] = [];
  removed: { room: string; identity: string }[] = [];
  muted: { room: string; identity: string }[] = [];
  async token(room: string, identity: string) {
    this.tokens.push({ room, identity });
    return `${room}|${identity}`;
  }
  async remove(room: string, identity: string) {
    this.removed.push({ room, identity });
  }
  async muteMic(room: string, identity: string) {
    this.muted.push({ room, identity });
  }
  async close() {}
  async readWebhook(body: string, authorization: string | undefined) {
    if (authorization !== "good") throw new Error("bad signature");
    return JSON.parse(body);
  }
}

export type TestOffice = Running & { media: FakeMedia; origin: string };

/** Starts the real server on a free port with a database of its own. */
export async function startTest(env: Record<string, string> = {}): Promise<TestOffice> {
  const name = `test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client(BASE);
  await admin.connect();
  await admin.query(`create database ${name}`);
  const url = new URL(BASE);
  url.pathname = `/${name}`;
  const origin = "http://cluster.test";
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "0",
    APP_URL: origin,
    DATABASE_URL: url.href,
    AUTH_SECRET: "test-secret-with-more-than-32-characters",
    ...env,
  });
  const media = new FakeMedia();
  const running = await start(config, { media });
  await migrateDb(running.db);
  return {
    ...running,
    media,
    origin,
    stop: async () => {
      await running.stop();
      await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}

type Json = Record<string, any>;
export type Answer = { status: number; body: any };

/** A browser: keeps its cookies and talks to the API. */
export class Browser {
  cookie = "";
  id = "";
  constructor(
    readonly office: TestOffice,
    readonly name = "",
  ) {}

  async call(method: string, path: string, body?: Json, headers: Record<string, string> = {}): Promise<Answer> {
    const res = await fetch(`${this.office.url}/api${path}`, {
      method,
      headers: {
        origin: this.office.origin,
        cookie: this.cookie,
        ...(body ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
    const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
    if (cookies.length) this.cookie = cookies.join("; ");
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  async signUp(): Promise<this> {
    const email = `${this.name.toLowerCase()}-${randomBytes(4).toString("hex")}@example.com`;
    const { status, body } = await this.call("POST", "/auth/sign-up/email", {
      name: this.name,
      email,
      password: "a long password",
    });
    if (status !== 200) throw new Error(`sign-up failed: ${status} ${JSON.stringify(body)}`);
    this.id = body.user.id;
    return this;
  }

  async createOffice(options: Json = {}): Promise<string> {
    const { body } = await this.call("POST", "/workspaces", {
      name: "Oficina",
      layout: "hybrid",
      theme: "costa",
      size: "medium",
      ...options,
    });
    return body.slug;
  }

  async invite(slug: string, body: Json): Promise<string> {
    return (await this.call("POST", `/w/${slug}/invites`, body)).body.token;
  }

  async enter(slug: string, options: { pass?: string; goTo?: string } = {}): Promise<Visitor> {
    const { status, body } = await this.call("POST", `/w/${slug}/enter`, options);
    if (status !== 200) throw new Error(`enter failed: ${status} ${JSON.stringify(body)}`);
    return Visitor.join(this.office, body);
  }
}

type Entry = {
  workspace: { id: string; map: OfficeMap; settings: WorkspaceSettings };
  me: { id: string; role: Role };
  ticket: string;
};
type Received = { [K in keyof ServerMessages]: { type: K; message: ServerMessages[K] } }[keyof ServerMessages];

/** Somebody inside the office, connected with the same SDK as the browser. */
export class Visitor {
  received: Received[] = [];
  leftWith: number | undefined;
  private constructor(
    readonly room: Room<any, OfficeState>,
    readonly id: string,
    readonly map: OfficeMap,
  ) {}

  static async join(office: TestOffice, entry: Entry): Promise<Visitor> {
    const client = new Client(office.url);
    const room = await client.joinOrCreate<OfficeState>("office", { workspaceId: entry.workspace.id, ticket: entry.ticket });
    const visitor = new Visitor(room as never, entry.me.id, entry.workspace.map);
    room.reconnection.enabled = false;
    room.onMessage("*", (type: string | number, message: unknown) => visitor.received.push({ type, message } as Received));
    room.onLeave((code: number) => {
      visitor.leftWith = code;
    });
    await until(() => visitor.me !== undefined && visitor.last("welcome") !== undefined);
    return visitor;
  }

  get state() {
    return this.room.state as OfficeState;
  }
  get me() {
    return this.state.players?.get(this.id) as NonNullable<ReturnType<OfficeState["players"]["get"]>>;
  }
  see(id: string) {
    return this.state.players.get(id);
  }
  send<K extends keyof ClientMessages>(type: K, message: ClientMessages[K]) {
    this.room.send(type as string, message);
  }
  all<K extends keyof ServerMessages>(type: K): ServerMessages[K][] {
    return this.received.filter((r) => r.type === type).map((r) => r.message) as ServerMessages[K][];
  }
  last<K extends keyof ServerMessages>(type: K): ServerMessages[K] | undefined {
    return this.all(type).at(-1);
  }

  /** Walks at a legal speed. Returns whether it got there. */
  async walk(to: Point, { kart = true } = {}): Promise<boolean> {
    const collision = buildCollision(this.map);
    for (const p of findPath(collision, { x: this.me.x, y: this.me.y }, to)) {
      this.send("step", { ...p, kart });
      await sleep(kart ? 52 : STEP_MS);
    }
    return until(() => this.me.x === to.x && this.me.y === to.y, 1500).then(
      () => true,
      () => false,
    );
  }
  leave = () => this.room.leave(true);
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(test: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${test}`);
    await sleep(10);
  }
}
