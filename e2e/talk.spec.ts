import { expect, test } from "./people.ts";

test("two people hear and see each other when they get close, and stop when they part", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await beto.walkTo("Sala de estar");
  await expect(ana.tile("Beto")).toHaveCount(0);
  await ana.mic();
  await ana.cam();

  await beto.goTo("Ana Ruiz");
  await expect(beto.tile("Ana Ruiz").locator("video")).toBeVisible();
  await expect(ana.tile("Beto Luna")).toBeVisible();
  await expect(async () => {
    const got = await beto.hears(1000);
    expect(got.energy).toBeGreaterThan(0);
    expect(got.frames).toBeGreaterThan(5);
    expect(got.volume).toBe(1);
  }).toPass();
  // Beto keeps the microphone off, so nothing leaves his side.
  expect((await ana.hears(1000)).packets).toBe(0);

  await beto.walkTo("Sala Muelle");
  await expect(beto.tile("Ana Ruiz")).toHaveCount(0);
  await expect(async () => expect((await beto.hears(1000)).packets).toBe(0)).toPass();
});

test("the volume of a nearby conversation drops with distance", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await ana.mic();
  await expect(async () => expect((await beto.hears(500)).volume).toBe(1)).toPass();
  // Both are at the entrance, side by side. A few steps away they are apart, but within earshot.
  for (let i = 0; i < 3; i++) {
    await beto.page.keyboard.press("ArrowLeft");
    await beto.page.waitForTimeout(200);
  }
  await expect(beto.tile("Ana Ruiz")).toHaveCount(0);
  await expect(async () => {
    const { volume, energy } = await beto.hears(800);
    // Four tiles apart: 0.6 * (1 - 1.5 / 3.5)
    expect(volume).toBeCloseTo(0.343, 2);
    expect(energy).toBeGreaterThan(0);
  }).toPass();
});

test("nothing leaves a meeting room, and a locked one opens only from inside", async ({ office }) => {
  const { owner: ana } = office;
  const [beto, carla] = [await office.member("Beto Luna"), await office.member("Carla Sol")];
  await Promise.all([ana.walkTo("Sala Faro"), beto.walkTo("Sala Faro")]);
  await expect(ana.tile("Beto Luna")).toBeVisible();
  await ana.mic();
  await expect(async () => expect((await beto.hears(800)).energy).toBeGreaterThan(0)).toPass();
  await ana.button("Cerrar la conversación").click();
  await expect(beto.button("Abrir la conversación")).toBeVisible();

  await carla.goTo("Sala Faro");
  await expect(carla.toast(/Conversación cerrada: .*Ana Ruiz/)).toBeVisible();
  // She stands at the door with everything on, and not a single packet reaches her.
  await carla.mic();
  expect((await carla.hears(1500)).packets).toBe(0);

  await carla
    .toast(/cerrada/)
    .getByRole("button", { name: "Tocar la puerta" })
    .click();
  await expect(beto.toast("Carla Sol toca la puerta")).toBeVisible();
  await ana.toast("Carla Sol toca la puerta").getByRole("button", { name: "Dejar entrar" }).click();
  await expect(carla.tile("Ana Ruiz")).toBeVisible();
  await expect(async () => expect((await carla.hears(800)).energy).toBeGreaterThan(0)).toPass();
});

test("a conversation in the hallway can be locked too", async ({ office }) => {
  const { owner: ana } = office;
  const [beto, carla] = [await office.member("Beto Luna"), await office.member("Carla Sol")];
  await carla.walkTo("Sala de estar");
  await expect(ana.tile("Carla Sol")).toHaveCount(0);
  await ana.mic();
  await ana.button("Cerrar la conversación").click();
  await expect(beto.button("Abrir la conversación")).toBeVisible();
  await carla.goTo("Recepción");
  await carla.page.waitForTimeout(2500);
  expect((await carla.hears(1200)).packets).toBe(0);
  await expect(carla.tile("Ana Ruiz")).toHaveCount(0);
  expect((await beto.hears(1000)).energy).toBeGreaterThan(0);
});

test("a shared screen arrives and opens large", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await expect(ana.tile("Beto Luna")).toBeVisible();
  await ana.button("Compartir pantalla").click();
  await beto.button("Ver en grande la pantalla de Ana Ruiz").click();
  await expect(beto.page.getByRole("region", { name: "Pantalla de Ana Ruiz" })).toBeVisible();
  await expect(async () => expect((await beto.hears(1000)).frames).toBeGreaterThan(0)).toPass();
  await beto.button("Acercar").first().click();
  await expect(beto.page.getByText("140%")).toBeVisible();
  await ana.button("Dejar de compartir").click();
  await expect(beto.page.getByRole("region", { name: "Pantalla de Ana Ruiz" })).toHaveCount(0);
});

test("an administrator speaks to the whole office, and nobody else can", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await beto.walkTo("Sala Muelle");
  await ana.button("Ajustes").click();
  await ana.page.getByRole("tab", { name: "Oficina" }).click();
  await ana.page.getByRole("switch", { name: /Permitir anuncios/ }).click();
  await ana.button("Cerrar").click();
  await ana.button("Hablarle a toda la oficina").click();
  await expect(beto.page.getByText("Ana Ruiz le habla a toda la oficina")).toBeVisible();
  await expect(async () => {
    const got = await beto.hears(800);
    expect(got.energy).toBeGreaterThan(0);
    expect(got.volume).toBe(1);
  }).toPass();
  await expect(beto.button("Hablarle a toda la oficina")).toHaveCount(0);
  await ana.button("Terminar el anuncio").click();
  await expect(beto.page.getByText("Ana Ruiz le habla a toda la oficina")).toHaveCount(0);
  await expect(async () => expect((await beto.hears(800)).packets).toBe(0)).toPass();
});
