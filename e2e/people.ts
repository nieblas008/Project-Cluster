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

export type Office = { slug: string; invite: string; owner: Someone; member: (name: string) => Promise<Someone> };

export const test = base.extend<{ open: (name: string) => Promise<Someone>; office: Office }>({
  /** A browser of its own for each person. */
  open: async ({ browser }, use) => {
    const people: Someone[] = [];
    await use(async (name) => {
      const someone = await newPerson(browser, name);
      people.push(someone);
      return someone;
    });
    for (const p of people) {
      expect(
        p.problems.filter((text) => !p.refusals.some((r) => text.includes(`status of ${r}`))),
        `errors in the browser of ${p.name}`,
      ).toEqual([]);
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
      member: async (name) => {
        const someone = await open(name);
        await account(someone);
        await post(someone, `/api/invites/${token}/accept`, {});
        await someone.enter(slug);
        return someone;
      },
    });
  },
});

async function newPerson(browser: Browser, name: string) {
  const context = await browser.newContext({ permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"] });
  await context.addInitScript(spy);
  return new Someone(await context.newPage(), context, name);
}

export async function post(someone: Someone, path: string, data: object) {
  const res = await someone.context.request.post(path, { data });
  expect(res.ok(), `${path}: ${res.status()}`).toBe(true);
  return res.json();
}

const account = (someone: Someone) =>
  post(someone, "/api/auth/sign-up/email", { name: someone.name, email: `${unique()}@example.com`, password: "una-clave-larga" });

export { expect };
