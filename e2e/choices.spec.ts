import { expect, post, type Someone, test } from "./people.ts";

const step = async (who: Someone, key: string, times: number) => {
  await who.page.locator(".floor").focus();
  for (let i = 0; i < times; i++) {
    await who.page.keyboard.press(key);
    await who.page.waitForTimeout(200);
  }
};
const setting = async (who: Someone, tab: string, name: RegExp | string) => {
  await who.button("Ajustes").click();
  await who.page.getByRole("tab", { name: tab }).click();
  await who.page.getByRole("switch", { name }).click();
  await who.page.keyboard.press("Escape");
};
const sound = async (who: Someone) => (await who.hears(500)).volume;

test("a nearby conversation can be silenced, listened to on request, or left out in quiet mode", async ({ office }) => {
  const { owner: ana } = office;
  await office.member("Beto Luna");
  const carla = await office.member("Carla Sol");
  await ana.mic();
  // Beto stands left of Ana and Carla on the other side. From three more tiles away she only overhears them.
  await step(carla, "ArrowRight", 3);
  const near = carla.page.getByRole("list", { name: "Conversaciones cercanas" });
  await expect(near).toContainText("Ana");
  await expect.poll(() => sound(carla)).toBeCloseTo(0.343, 2);

  await near.getByRole("button", { name: "Silenciar" }).click();
  await expect.poll(() => sound(carla)).toBe(0);
  await near.getByRole("button", { name: "Escuchar" }).click();
  await expect.poll(() => sound(carla)).toBeCloseTo(0.343, 2);

  await setting(carla, "Conversaciones", /Modo silencioso/);
  await expect(near).toHaveCount(0);
  await expect.poll(() => sound(carla)).toBe(0);
  await setting(carla, "Conversaciones", /Modo silencioso/);

  await setting(carla, "Conversaciones", /Oírlas en cuanto me acerco/);
  await expect(near.getByRole("button", { name: "Silenciar" })).toBeVisible();
  await near.getByRole("button", { name: "Silenciar" }).click();
  await expect.poll(() => sound(carla)).toBe(0);

  await carla.page.keyboard.press("Control+KeyI");
  await expect(near).toHaveCount(0);
  await carla.page.keyboard.press("Control+KeyO");
  await near.getByRole("button", { name: "Unirme" }).click();
  await expect(carla.tile("Ana Ruiz")).toBeVisible();
  await expect.poll(() => sound(carla)).toBe(1);
});

test("one person's volume, muting for everyone and hiding my own video", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await Promise.all([beto.mic(), ana.cam()]);
  await expect.poll(() => sound(ana)).toBe(1);
  await ana.button("Ver opciones de Beto Luna").click();
  await ana.page.getByRole("slider", { name: /Su volumen/ }).fill("0.25");
  await expect.poll(() => sound(ana)).toBe(0.25);

  await ana.button("Silenciar para todos").click();
  await expect(beto.toast("Ana Ruiz apagó tu micrófono")).toBeVisible();
  await expect(beto.button("Prender micrófono")).toBeVisible();
  await expect.poll(async () => (await ana.hears(500)).packets).toBe(0);

  await expect(ana.page.locator(".faces figure")).toHaveCount(2);
  await setting(ana, "Audio y video", "Ocultar mi propio video");
  await expect(ana.page.locator(".faces figure")).toHaveCount(1);
  // Hidden for me, and still there for him.
  await expect(beto.tile("Ana Ruiz").locator("video")).toBeVisible();
});

test("the microphone goes off when I switch windows, if I ask for it", async ({ office }) => {
  const { owner: ana } = office;
  await ana.mic();
  await ana.page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(ana.button("Apagar micrófono")).toBeVisible();
  await setting(ana, "Audio y video", /Apagar el micrófono al cambiar de ventana/);
  await ana.page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(ana.button("Prender micrófono")).toBeVisible();
});

test("a browser notification arrives while the window is out of sight", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  // Headless browsers have no notification center, so a stand-in keeps what would be shown.
  await beto.page.evaluate(() => {
    const shown: string[] = [];
    class Fake {
      static permission = "granted";
      static requestPermission = async () => "granted";
      constructor(_title: string, options: { body: string }) {
        shown.push(options.body);
      }
      close() {}
    }
    Object.assign(window, { Notification: Fake, shown });
  });
  await setting(beto, "Apariencia y avisos", /Avisarme cuando la ventana/);
  const wave = async () => {
    await ana.button("Ver opciones de Beto Luna").click();
    await ana.button("Saludar").click();
  };
  const shown = () => beto.page.evaluate(() => (window as unknown as { shown: string[] }).shown);
  await wave();
  await expect(beto.toast("Ana Ruiz te saluda")).toBeVisible();
  expect(await shown()).toEqual([]);
  await beto.page.evaluate(() => Object.defineProperty(document, "hidden", { value: true, configurable: true }));
  await ana.page.waitForTimeout(2100);
  await wave();
  await expect.poll(shown).toEqual(["Ana Ruiz te saluda"]);
});

test("a guest becomes a member with the invitation of an administrator", async ({ office, open }) => {
  const { owner: ana, slug } = office;
  const { token } = await post(ana, `/api/w/${slug}/invites`, { kind: "guest" });
  const gael = await open("Gael");
  await gael.page.goto(`/i/${token}`);
  await gael.page.getByLabel("Tu nombre").fill("Gael Visita");
  await gael.button("Tocar la puerta").click();
  await ana.button("Recibir").click();
  await gael.button("Entrar").click();
  await ana.button("Ver opciones de Gael Visita").click({ timeout: 15_000 });
  await ana.button("Invitar como miembro").click();
  const popup = gael.context.waitForEvent("page");
  await gael.button("Ver invitación").click();
  const page = await popup;
  await page.getByLabel("Tu nombre").fill("Gael Mora");
  await page.getByLabel("Correo").fill(`gael${Date.now()}@example.com`);
  await page.getByLabel("Contraseña").fill("una-clave-larga");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.getByRole("button", { name: "Unirme", exact: true }).click();
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
  await ana.page.reload();
  await ana.button("Entrar").click();
  await ana.button("Ajustes").click();
  await ana.page.getByRole("tab", { name: "Equipo" }).click();
  await expect(ana.page.locator(".members")).toContainText("Gael Mora");
});

test("the office comes back by itself after the network drops", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna", true);
  await ana.mic();
  await expect.poll(async () => (await beto.hears(500)).energy).toBeGreaterThan(0);
  const back = beto.cutNetwork(3000);
  const banner = beto.page.getByText("Reconectando con la oficina...");
  await expect(banner).toBeVisible();
  await back;
  await expect(banner).toHaveCount(0, { timeout: 15_000 });
  await expect(ana.page.locator(".office-name")).toContainText("2 en la oficina");
  await beto.walkTo("Sala de estar");
  await expect(ana.tile("Beto Luna")).toHaveCount(0);
  await beto.goTo("Ana Ruiz");
  await expect.poll(async () => (await beto.hears(500)).energy, { timeout: 20_000 }).toBeGreaterThan(0);
});

test("after a long cut, people go back in by themselves with everything off", async ({ office }) => {
  test.setTimeout(90_000);
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna", true);
  await beto.mic();
  // The office keeps the place of somebody for 20 seconds.
  await beto.cutNetwork(23_000);
  await expect(beto.toast("Ya estás de vuelta")).toBeVisible({ timeout: 30_000 });
  await expect(beto.button("Prender micrófono")).toBeVisible();
  await expect(ana.page.locator(".office-name")).toContainText("2 en la oficina");
});
