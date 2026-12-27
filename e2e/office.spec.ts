import { expect, post, test } from "./people.ts";

test("somebody creates an office from the home page and enters with everything off", async ({ open }) => {
  const ana = await open("Ana Ruiz");
  const { page } = ana;
  await page.goto("/");
  await page.getByRole("link", { name: "Crear mi oficina" }).click();
  await ana.button("No tengo cuenta").click();
  await page.getByLabel("Tu nombre").fill("Ana Ruiz");
  await page.getByLabel("Correo").fill(`ana${Date.now()}@example.com`);
  await page.getByLabel("Contraseña").fill("una-clave-larga");
  await ana.button("Crear cuenta").click();
  await page.getByLabel("Nombre de la oficina").fill("Casa Ñandú");
  await page.getByText("Noche").click();
  await ana.button("Crear oficina").click();
  await expect(page).toHaveURL(/\/casa-nandu/);
  await expect(ana.button("Prender micrófono")).toBeVisible();
  await expect(ana.button("Prender cámara")).toBeVisible();
  await ana.button("Entrar").click();
  await expect(page.locator(".office-name")).toContainText("Casa Ñandú");
  await expect(ana.button("Prender micrófono")).toBeVisible();
  await page.goto("/oficinas");
  await expect(page.getByRole("link", { name: /Casa Ñandú/ })).toBeVisible();
});

test("a guest without an account knocks, comes in, and an administrator can end the visit", async ({ office, open }) => {
  const { owner: ana, slug } = office;
  const { token } = await post(ana, `/api/w/${slug}/invites`, { kind: "guest" });
  const gael = await open("Gael");
  await gael.page.goto(`/i/${token}`);
  await gael.page.getByLabel("Tu nombre").fill("Gael Visita");
  await gael.button("Tocar la puerta").click();
  await expect(gael.button("Esperando a que te abran...")).toBeVisible();
  await ana.toast("Gael Visita quiere visitarte").getByRole("button", { name: "Recibir" }).click();
  await gael.button("Entrar").click();
  // The guest walks up to the person who opened the door.
  await expect(ana.tile("Gael Visita")).toBeVisible({ timeout: 15_000 });
  await expect(gael.button("Buscar")).toBeVisible();
  await gael.button("Personas").click();
  await expect(gael.button("Invitar")).toHaveCount(0);

  await ana.button("Ver opciones de Gael Visita").click();
  await ana.button("Terminar su visita").click();
  await expect(gael.page.getByRole("heading", { name: "Tu visita terminó" })).toBeVisible();
  gael.refusals = [403];
  await gael.page.goto(`/${slug}`);
  await expect(gael.page.getByRole("alert")).toContainText("Tu pase de invitado terminó");
});

test("wave, invitation, meeting request and follow", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await beto.walkTo("Sala de estar");
  const card = async (name: string) => {
    await ana.button("Personas").click();
    await ana.page.locator(".panel .row-main", { hasText: name }).click();
    await ana.page.locator(".panel").getByRole("button", { name: "Cerrar" }).click();
  };
  await card("Beto Luna");
  await ana.page.getByRole("dialog", { name: "Beto Luna" }).getByRole("button", { name: "Saludar" }).click();
  await beto.toast("Ana Ruiz te saluda").getByRole("button", { name: "Saludar también" }).click();
  await expect(ana.toast("Beto Luna te saluda")).toBeVisible();

  await card("Beto Luna");
  await ana.button("Invitar a mi lugar").click();
  await beto.toast("te invita a su conversación").getByRole("button", { name: "Ir" }).click();
  await expect(ana.tile("Beto Luna")).toBeVisible({ timeout: 15_000 });

  await ana.button("Ver opciones de Beto Luna").click();
  await ana.button("Seguir").click();
  await expect(beto.toast("Ana Ruiz te está siguiendo")).toBeVisible();
  await beto.walkTo("Sala Faro");
  await expect(ana.page.locator(".office-name")).toContainText("Sala Faro", { timeout: 15_000 });
  await beto.toast("te está siguiendo").getByRole("button").click();
  await expect(ana.toast("prefiere caminar sin compañía")).toBeVisible();

  await beto.walkTo("Sala de estar");
  await expect(ana.tile("Beto Luna")).toHaveCount(0);
  await card("Beto Luna");
  await ana.button("Pedir una junta").click();
  await beto.toast("quiere hablar contigo ahora").getByRole("button", { name: "Aceptar" }).click();
  await expect(ana.tile("Beto Luna")).toBeVisible({ timeout: 20_000 });
  await expect(ana.page.locator(".office-name")).toContainText("Sala");
});

test("statuses: busy, away and one of your own", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await ana.button(/^Ana Ruiz/).click();
  await ana.page.getByLabel("¿En qué andas?").fill("Diseñando el menú");
  await ana.button("🎧").click();
  await ana.button("Guardar").click();
  await beto.button("Personas").click();
  const row = beto.page.locator(".panel .row-main", { hasText: "Ana Ruiz" });
  await expect(row).toContainText("🎧");
  await expect(row).toContainText("Diseñando el menú");
  await ana.page.keyboard.press("Control+KeyU");
  await expect(row).toContainText("Ausente");
  await expect(beto.tile("Ana Ruiz")).toHaveCount(0);
  // Walking is enough to come back.
  await ana.page.keyboard.press("ArrowLeft");
  await expect(ana.button("Ya volví")).toHaveCount(0);
  await ana.page.keyboard.press("Control+KeyI");
  await expect(beto.page.locator(".panel .status.busy")).toHaveCount(1);
});

test("nearby chat, meeting chat, raised hand and reactions", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await ana.page.keyboard.press("/");
  await ana.page.getByPlaceholder("Escribe a quienes están cerca").fill("¿Vamos por café?");
  await ana.page.keyboard.press("Enter");
  await beto.button("Chat").click();
  await beto.page.getByRole("tab", { name: "Cerca" }).click();
  await expect(beto.page.locator(".lines")).toContainText("¿Vamos por café?");
  await beto.page.getByRole("tab", { name: "Conversación" }).click();
  await beto.page.getByPlaceholder("Escribe un mensaje").fill("Va, <b>cinco</b> minutos");
  await beto.button("Enviar").click();
  await ana.toast("Va, <b>cinco</b> minutos").getByRole("button", { name: "Ver chat" }).click();
  await expect(ana.page.locator(".lines")).toContainText("Va, <b>cinco</b> minutos");

  await beto.button("Levantar la mano").click();
  await expect(ana.tile("Beto Luna")).toContainText("✋");
  await beto.page.locator(".floor").focus();
  await beto.page.keyboard.press("4");
  await expect(ana.tile("Beto Luna").locator(".reaction")).toHaveText("👍");

  await beto.walkTo("Sala Muelle");
  await expect(ana.page.locator(".panel")).toContainText("Acércate a alguien");
  await expect(ana.page.locator(".lines")).toHaveCount(0);
});

test("a desk of my own, and the shortcut that brings me back", async ({ office }) => {
  const { owner: ana } = office;
  await ana.walkTo("Escritorio 1");
  await ana.page.waitForTimeout(600);
  const box = await ana.page.locator(".floor").boundingBox();
  if (!box) throw new Error("The office is not on the screen");
  // The camera follows me, so the desk is around the middle of the screen.
  await ana.page.mouse.click(box.width / 2 + 40, box.height / 2 + 20);
  await ana.button("Que sea mi escritorio").click();
  await ana.walkTo("Sala Faro");
  await ana.page.locator(".floor").focus();
  await ana.page.keyboard.press("Control+KeyD");
  await expect(ana.page.locator(".office-name")).toContainText("Escritorio 1", { timeout: 15_000 });
});

test("a room link takes a member straight to the room", async ({ office }) => {
  const { owner: ana } = office;
  const beto = await office.member("Beto Luna");
  await ana.walkTo("Sala Faro");
  await ana.button("Copiar enlace directo").click();
  await expect(ana.toast("Enlace copiado")).toBeVisible();
  const link = await ana.page.evaluate(() => navigator.clipboard.readText());
  await beto.page.goto(link);
  await beto.button("Ir a la sala").click();
  await beto.button("Entrar").click();
  await expect(beto.page.locator(".office-name")).toContainText("Sala Faro", { timeout: 15_000 });
});

test("one place at a time: a second tab takes over", async ({ office }) => {
  const { owner: ana, slug } = office;
  const second = await ana.context.newPage();
  await second.goto(`/${slug}`);
  await second.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(ana.page.getByRole("heading", { name: "Entraste desde otro lugar" })).toBeVisible();
  await expect(second.locator(".dock")).toBeVisible();
});

test("the team: roles, removing somebody and guest access", async ({ office }) => {
  const { owner: ana, slug } = office;
  const beto = await office.member("Beto Luna");
  await beto.button("Ajustes").click();
  await expect(beto.page.getByRole("tab", { name: "Equipo" })).toHaveCount(0);
  await beto.page.keyboard.press("Escape");
  await ana.button("Ajustes").click();
  await ana.page.getByRole("tab", { name: "Equipo" }).click();
  ana.refusals = [409];
  await ana.page.getByLabel("Rol de Ana Ruiz").selectOption("member");
  await expect(ana.page.getByRole("alert")).toContainText("al menos un administrador");
  await ana.page.locator(".members li", { hasText: "Beto Luna" }).getByRole("button", { name: "Quitar" }).click();
  await ana.button("Sí, quitar").click();
  await expect(beto.page.getByRole("heading", { name: /Ya no tienes acceso/ })).toBeVisible();
  beto.refusals = [404];
  await beto.page.goto(`/${slug}`);
  await expect(beto.page.getByRole("heading", { name: "Aquí no hay nada" })).toBeVisible();
});

test("everything also works in English and on a phone", async ({ browser, office }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: "en-US",
  });
  const page = await context.newPage();
  await page.goto(`/i/${office.invite}`);
  await page.getByLabel("Your name").fill("Dana");
  await page.getByLabel("Email").fill(`dana${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("a-long-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await page.getByRole("button", { name: "Enter", exact: true }).click();
  await expect(page.locator(".dock")).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("tab", { name: "Look and alerts" }).click();
  await page.getByText("Dark", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // Nothing sticks out of the side of the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await context.close();
});
