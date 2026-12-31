import { expect, test } from "@playwright/test";

test("la présentation mène à l'application", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Parlez à vos plans." })).toBeVisible();
  // Rien ne déborde sur le côté, et chaque raccourci mène à une section qui existe.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const href of await page.getByRole("navigation", { name: "Sections de la page" }).getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href")!))) {
    await expect(page.locator(href)).toHaveCount(1);
  }
  await page.getByRole("banner").getByRole("link", { name: "Ouvrir l'application" }).click();
  await expect(page).toHaveURL(/\/projets$/);
  await expect(page.getByRole("heading", { name: "Projets", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("sur téléphone, rien ne déborde", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  await page.goto("/");
  // `innerWidth` s'élargit dès qu'un élément dépasse : il doit rester à la largeur de l'écran.
  for (const id of ["plans", "terrain", "projet", "limites", "questions"]) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.innerWidth)).toBe(390);
  }
  await expect(page.getByRole("banner").getByRole("link", { name: "Ouvrir l'application" })).toBeInViewport({ ratio: 1 });
  await page.close();
});

test("une phrase du visiteur change la maquette et les chiffres", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByRole("region", { name: "Présentation" });
  const area = hero.getByRole("definition").nth(1);
  await expect(area).toContainText("2 590 m²");
  await hero.getByRole("button", { name: "Remplace cinq T2 par cinq T3" }).click();
  await expect(hero.getByText("5 T2 en moins, 5 T3 en plus")).toBeVisible();
  await expect(area).toContainText("2 680 m²");

  // Refuser ne change rien ; accepter crée une version, que l'on peut annuler.
  await hero.getByRole("button", { name: "Refuser" }).click();
  await expect(area).toContainText("2 590 m²");
  const field = hero.getByLabel("Écrivez une modification du programme");
  await field.fill("Ajoute un étage");
  await field.press("Enter");
  await hero.getByRole("button", { name: "Accepter" }).click();
  await expect(hero.getByText("C'est fait : version 2.")).toBeVisible();
  await expect(hero.getByRole("definition").nth(2)).toContainText("4");
  await hero.getByRole("button", { name: "Annuler" }).click();
  await expect(hero.getByRole("definition").nth(2)).toContainText("3");

  // Une phrase libre n'est jamais comprise à moitié : la page dit pourquoi.
  await field.fill("Fais-moi rêver");
  await field.press("Enter");
  await expect(hero.getByText("Cette page ne comprend que les demandes courantes", { exact: false })).toBeVisible();
});

test("le plan d'un logement se redessine, se modifie à la main et se visite", async ({ page }) => {
  await page.goto("/");
  const studio = page.getByRole("region", { name: "Écrivez ce qui vous gêne. Le plan se redessine." });
  await expect(studio.getByText("T2, 47 m².")).toBeVisible();
  await studio.getByRole("button", { name: "Transforme ce T2 en T3" }).click();
  await expect(studio.getByText("T3, 47 m².")).toBeVisible();
  const plan = studio.getByRole("group", { name: /^Plan du logement/ });
  await expect(plan.getByText("Chambre 2")).toBeVisible();

  // Au clavier, une cloison se déplace et les surfaces suivent.
  const wall = plan.getByRole("slider").first();
  const before = await wall.getAttribute("aria-valuetext");
  await wall.focus();
  await wall.press("ArrowRight");
  await wall.press("ArrowDown");
  await expect.poll(() => wall.getAttribute("aria-valuetext")).not.toBe(before);

  await studio.getByRole("button", { name: "Rends le salon plus chaleureux" }).click();
  await expect(studio.getByText("Peins le séjour en terre cuite")).toBeVisible();
  await expect(studio.getByText("T2, 47 m².")).toBeVisible();

  await studio.getByRole("button", { name: "Visiter ce logement" }).click();
  const visit = page.getByRole("dialog", { name: /^Visite du logement/ });
  await expect(visit.getByRole("navigation", { name: "Pièces à visiter" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(visit).toHaveCount(0);
});

test("on descend dans l'implantation choisie, et l'étage de trop est refusé", async ({ page }) => {
  await page.goto("/");
  const land = page.getByRole("region", { name: "Un terrain, une phrase, trois projets à comparer." });
  await expect(land.getByRole("listitem").getByRole("button", { name: /^Choisir : / })).toHaveCount(3);
  const project = page.getByRole("region", { name: "Du terrain au canapé, c'est le même projet." });
  await expect(project.getByText("34 logements")).toBeVisible();
  await land.getByRole("button", { name: "Choisir : Petits immeubles séparés" }).click();
  await expect(project.getByText("28 logements")).toBeVisible();

  const refusal = page.getByRole("region", { name: "Elle sait aussi dire non." });
  await expect(refusal.getByText("Cette modification ne respecterait plus votre consigne.", { exact: false })).toBeVisible();
});
