import { createServer, request } from "node:http";
import { type AddressInfo, connect, type Socket } from "node:net";
import { type Browser, type BrowserContext, test as base, expect, type Page } from "@playwright/test";

/** What a browser is really receiving, read from its own connections and players. */
type Received = { audioEnergy: number; audioPackets: number; videoFrames: number; loudest: number };

declare global {
  interface Window {
    __links: RTCPeerConnection[];
    __players: HTMLMediaElement[];
  }
}

/** Keeps the connections and players that the page creates, so that a test can measure them. The app does not know. */
function spy() {
  window.__links = [];
  window.__players = [];
  const Original = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Original {
    constructor(...args: ConstructorParameters<typeof RTCPeerConnection>) {
      super(...args);
      window.__links.push(this);
    }
  };
  const create = document.createElement.bind(document);
  document.createElement = ((name: string, options?: ElementCreationOptions) => {
    const el = create(name, options);
    if (name === "audio") window.__players.push(el as HTMLMediaElement);
    return el;
  }) as typeof document.createElement;
}

/** LiveKit logs an error for each connection that we close ourselves on the way to another room. */
const OWN_GOODBYE = /User-Initiated Abort|closed unexpectedly/;

export class Someone {
  readonly problems: string[] = [];
  /** Answers of the server that a test provokes. The browser logs each one as an error. */
  refusals: number[] = [];
  /** Cuts the connections with the office, as a network that fails does, and brings the network back after a while. */
  cutNetwork: (ms: number) => Promise<void> = async () => {};
  cut = false;
  constructor(
    readonly page: Page,
    readonly context: BrowserContext,
    readonly name: string,
  ) {
    page.on("pageerror", (e) => this.problems.push(e.message));
    page.on("console", (m) => m.type() === "error" && !OWN_GOODBYE.test(m.text()) && this.problems.push(m.text()));
  }

  async received(): Promise<Received> {
    return this.page.evaluate(async () => {
      const total = { audioEnergy: 0, audioPackets: 0, videoFrames: 0, loudest: 0 };
      for (const link of window.__links) {
        if (link.connectionState === "closed") continue;
        for (const s of (await link.getStats()).values()) {
          if (s.type !== "inbound-rtp") continue;
          if (s.kind === "audio") {
            total.audioEnergy += s.totalAudioEnergy ?? 0;
            total.audioPackets += s.packetsReceived ?? 0;
          } else total.videoFrames += s.framesDecoded ?? 0;
        }
      }
      for (const player of window.__players) {
        const live = (player.srcObject as MediaStream | null)?.getTracks().some((t) => t.readyState === "live");
        if (live && !player.paused) total.loudest = Math.max(total.loudest, player.volume);
      }
      return total;
    });
  }
  /** Sound that arrives during a while. Compares two moments, because totals keep what came before. */
  async hears(ms = 1500) {
    const before = await this.received();
    await this.page.waitForTimeout(ms);
    const after = await this.received();
    return {
      packets: after.audioPackets - before.audioPackets,
      energy: after.audioEnergy - before.audioEnergy,
      frames: after.videoFrames - before.videoFrames,
      volume: after.loudest,
    };
  }

  button = (name: string | RegExp) => this.page.getByRole("button", { name, exact: typeof name === "string" });
  tile = (name: string) => this.page.locator(".faces figure", { hasText: name });
  toast = (text: string | RegExp) => this.page.locator(".toast", { hasText: text });

  /** Goes to a person or place through the search window. */
  async goTo(what: string) {
    await this.page.keyboard.press("Control+KeyK");
    await this.page.getByRole("combobox").fill(what);
    await this.page.getByRole("option").first().click();
  }
  /** Goes to a place and waits until the heading says that they arrived. */
  async walkTo(place: string) {
    await this.goTo(place);
    await expect(this.page.locator(".office-name")).toContainText(`${place}, `, { timeout: 15_000 });
  }
  async mic() {
    await this.button("Prender micrófono").click();
    await expect(this.button("Apagar micrófono")).toBeVisible();
  }
  async cam() {
    await this.button("Prender cámara").click();
    await expect(this.button("Apagar cámara")).toBeVisible();
  }
  async enter(slug: string, query = "") {
    await this.page.goto(`/${slug}${query}`);
    await this.button("Entrar").click();
    await expect(this.page.locator(".dock")).toBeVisible();
  }
}

let count = 0;
const unique = () => `${Date.now().toString(36)}${process.pid}${count++}`;

export type Office = {
  slug: string;
  invite: string;
  owner: Someone;
  member: (name: string, proxied?: boolean) => Promise<Someone>;
};

export const test = base.extend<{ open: (name: string, proxied?: boolean) => Promise<Someone>; office: Office }>({
  /** A browser of its own for each person. */
  open: async ({ browser }, use) => {
    const people: Someone[] = [];
    await use(async (name, proxied) => {
      const someone = await newPerson(browser, name, proxied);
      people.push(someone);
      return someone;
    });
    for (const p of people) {
      const problems = p.problems.filter((text) => !p.cut && !p.refusals.some((r) => text.includes(`status of ${r}`)));
      expect(problems, `errors in the browser of ${p.name}`).toEqual([]);
      await p.context.close();
    }
  },
  /** An office with its administrator inside. More people join by invitation, as they would. */
  office: async ({ open }, use) => {
    const owner = await open("Ana Ruiz");
    await account(owner);
    const { slug } = await post(owner, "/api/workspaces", {
      name: `Prueba ${unique()}`,
      layout: "hybrid",
      theme: "costa",
      size: "small",
      lang: "es",
    });
    const { token } = await post(owner, `/api/w/${slug}/invites`, { kind: "member" });
    await owner.enter(slug);
    await use({
      slug,
      invite: token,
      owner,
      member: async (name, proxied) => {
        const someone = await open(name, proxied);
        await account(someone);
        await post(someone, `/api/invites/${token}/accept`, {});
        await someone.enter(slug);
        return someone;
      },
    });
  },
});

/** Stands between a browser and the office, so that a test can unplug it. */
async function openProxy() {
  const open = new Set<Socket>();
  let down = false;
  const server = createServer((req, res) => {
    const { hostname, port, pathname, search } = new URL(req.url ?? "");
    const upstream = request({ hostname, port, path: pathname + search, method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    upstream.on("error", () => res.destroy());
    if (down) res.destroy();
    else req.pipe(upstream);
  });
  server.on("connect", (req, client: Socket, head) => {
    if (down) return client.destroy();
    const [host, port] = (req.url ?? "").split(":");
    const upstream = connect(Number(port), host, () => {
      client.write("HTTP/1.1 200 OK\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client).pipe(upstream);
    });
    for (const s of [client, upstream]) {
      open.add(s);
      s.on("error", () => {});
      s.on("close", () => {
        open.delete(s);
        client.destroy();
        upstream.destroy();
      });
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    cut: async (ms: number) => {
      down = true;
      for (const s of open) s.destroy();
      await new Promise((done) => setTimeout(done, ms));
      down = false;
    },
    close: () => server.close(),
  };
}

async function newPerson(browser: Browser, name: string, proxied = false) {
  const byte = () => 1 + Math.floor(Math.random() * 250);
  const proxy = proxied ? await openProxy() : undefined;
  const context = await browser.newContext({
    // Browsers skip proxies for this same computer, unless told otherwise.
    proxy: proxy && { server: proxy.url, bypass: "<-loopback>" },
    permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"],
    extraHTTPHeaders: { "x-forwarded-for": `10.${byte()}.${byte()}.${byte()}` },
  });
  await context.addInitScript(spy);
  const someone = new Someone(await context.newPage(), context, name);
  if (proxy) {
    context.on("close", proxy.close);
    someone.cutNetwork = (ms) => {
      someone.cut = true;
      return proxy.cut(ms);
    };
  }
  return someone;
}

export async function post(someone: Someone, path: string, data: object) {
  const res = await someone.context.request.post(path, { data });
  expect(res.ok(), `${path}: ${res.status()}`).toBe(true);
  return res.json();
}

const account = (someone: Someone) =>
  post(someone, "/api/auth/sign-up/email", { name: someone.name, email: `${unique()}@example.com`, password: "una-clave-larga" });

export { expect };
