import { expect, type Someone, test } from "./people.ts";

const place = (who: Someone) => who.page.locator(".office-name");
/** Time to walk between two rooms, which tells the speed. */
const trip = async (who: Someone, to: string) => {
  const start = Date.now();
  await who.walkTo(to);
  return Date.now() - start;
};

test("walk with the keyboard and with a double click", async ({ office }) => {
  const { page } = office.owner;
  await page.locator(".floor").focus();
  await page.keyboard.down("KeyD");
  await expect(place(office.owner)).not.toContainText("Recepción", { timeout: 5000 });
  await page.keyboard.up("KeyD");
  await page.waitForTimeout(700);
  const { width, height } = page.viewportSize() as { width: number; height: number };
  // Four tiles of 56 pixels to the left is back in the lobby.
  await page.mouse.dblclick(width / 2 - 4 * 56, height / 2 + 20);
  await expect(place(office.owner)).toContainText("Recepción, ");
});

test("the go-kart is about twice as fast", async ({ office }) => {
  const { owner: ana } = office;
  await ana.walkTo("Sala Faro");
  const walking = await trip(ana, "Sala de estar");
  await ana.page.locator(".floor").focus();
  await ana.page.keyboard.down("Shift");
  const start = Date.now();
  await ana.button("Buscar").click();
  await ana.page.getByRole("combobox").fill("Sala Faro");
  await ana.page.getByRole("option").first().click();
  await expect(place(ana)).toContainText("Sala Faro, ", { timeout: 15_000 });
  const driving = Date.now() - start;
  await ana.page.keyboard.up("Shift");
  expect(driving).toBeLessThan(walking * 0.75);
});

test("drag, zoom, views and mini map", async ({ office }) => {
  const { owner: ana } = office;
  const { page } = ana;
  const floor = page.locator(".floor");
  const picture = async () => (await floor.screenshot()).toString("base64");
  await page.waitForTimeout(800);
  const still = await picture();
  expect(await picture()).toBe(still);
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(600, 420, { steps: 4 });
  await page.mouse.up();
  const dragged = await picture();
  expect(dragged).not.toBe(still);
  await floor.focus();
  await page.keyboard.press("KeyL");
  await page.waitForTimeout(2200);
  expect(await picture()).not.toBe(dragged);
  await ana.button("Automática").click();
  await ana.button("Inmersiva").click();
  await expect(ana.button("Simplificada")).toBeVisible();
  await ana.button("Ocultar minimapa").click();
  await expect(page.getByRole("img", { name: /Minimapa/ })).toHaveCount(0);
});

test("the avatar I choose is the one that stays", async ({ office }) => {
  const { owner: ana, slug } = office;
  await ana.page.getByRole("button", { name: /^Ana Ruiz/ }).click();
  await ana.button("Cambiar avatar").click();
  await ana.button("Mohicano").click();
  await ana.button("Overol").click();
  await expect(ana.button("Mohicano")).toHaveAttribute("aria-pressed", "true");
  await ana.page.waitForTimeout(500);
  await ana.page.goto(`/${slug}`);
  await ana.button("Cambiar avatar").click();
  await expect(ana.button("Mohicano")).toHaveAttribute("aria-pressed", "true");
  await expect(ana.button("Overol")).toHaveAttribute("aria-pressed", "true");
});

test("two people who walk to the same seat do not end up on each other", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await Promise.all([ana.walkTo("Sala Muelle"), beto.walkTo("Sala Muelle")]);
  await ana.page.waitForTimeout(2500);
  await ana.button("Buscar").click();
  await ana.page.keyboard.press("Escape");
  // Each one can be clicked on the map, which is only possible side by side.
  const names = new Set<string>();
  const { width, height } = ana.page.viewportSize() as { width: number; height: number };
  for (const dx of [-112, -56, 0, 56, 112]) {
    await ana.page.mouse.click(width / 2 + dx, height / 2 + 12);
    const card = ana.page.locator(".floating strong");
    if (await card.count()) names.add(await card.first().innerText());
    await ana.page.keyboard.press("Escape");
  }
  expect([...names].sort()).toEqual(["Ana Ruiz", "Beto Luna"]);
});
