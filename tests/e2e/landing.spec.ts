import { expect, test } from "@playwright/test";

test("la présentation mène à l'application", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Décrivez votre résidence, elle se dessine sous vos yeux." })).toBeVisible();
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

test("la page s'affiche sans attendre ni le serveur, ni la 3D", async ({ page, request }) => {
  const response = await request.get("/");
  // Préparée à la construction du site : la même pour tous, gardée au plus près des visiteurs.
  expect(response.headers()["cache-control"]).toContain("s-maxage");
  const scripts = [...(await response.text()).matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const script of scripts) expect(await (await request.get(script)).text(), `${script} contient la 3D`).not.toContain("WebGLRenderer");
  // L'image de la maquette attend la 3D ; celle de la section suivante ne se construit qu'au défilement.
  await page.goto("/");
  await expect(page.locator(".lp-hero-poster")).toBeVisible();
  await expect(page.locator(".lp-hero-stage canvas")).toBeAttached();
  await expect(page.locator(".lp-descent-stage canvas")).toHaveCount(0);
  await page.locator(".lp-descent-stage").scrollIntoViewIfNeeded();
  await expect(page.locator(".lp-descent-stage canvas")).toBeAttached();
});

test("sur téléphone, rien ne déborde", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  await page.goto("/");
  // `innerWidth` s'élargit dès qu'un élément dépasse : il doit rester à la largeur de l'écran.
  for (const id of ["benefices", "plans", "commune", "questions", "haut"]) {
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
  const studio = page.getByRole("region", { name: "Un autre plan ? Demandez-le." });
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

  await studio.getByRole("button", { name: "Adapte-le à un locataire âgé" }).click();
  await expect(studio.getByText("Ajoute 1 douche dans la salle de bains")).toBeVisible();
  await expect(studio.getByText("T2, 47 m².")).toBeVisible();

  await studio.getByRole("button", { name: "Visiter ce logement" }).click();
  const visit = page.getByRole("dialog", { name: /^Visite du logement/ });
  await expect(visit.getByRole("navigation", { name: "Pièces à visiter" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(visit).toHaveCount(0);
});

test("les implantations se comparent, et l'étage de trop est refusé", async ({ page }) => {
  await page.goto("/");
  const benefits = page.getByRole("region", { name: "Moins d'allers-retours avant le comité." });
  await expect(benefits.getByRole("button", { name: /: \d+ logements$/ })).toHaveCount(3);
  await expect(benefits.getByText("34 logements, 4 niveaux")).toBeVisible();
  await benefits.getByRole("button", { name: "Petits immeubles séparés : 28 logements" }).click();
  await expect(benefits.getByText("28 logements, 4 niveaux")).toBeVisible();
  // L'étude repose sur des hypothèses : la page le dit, et les donne.
  await benefits.getByText("Étude sur hypothèses, sans PLU").click();
  await expect(benefits.getByText("Elles ne viennent pas du PLU", { exact: false })).toBeVisible();

  const rules = page.getByRole("region", { name: "Votre cahier des charges tient bon." });
  await expect(rules.getByText("Refusé : 15,1 m, pour 13 m au plus")).toBeVisible();
});

test("le visiteur voit les ménages et le parc social de sa commune", async ({ page }) => {
  await page.goto("/");
  const town = page.getByRole("region", { name: "Des logements à la taille des ménages." });
  await expect(town.getByText("En France", { exact: true })).toBeVisible();
  await expect(town.getByRole("link", { name: "Insee, recensement de la population" })).toBeVisible();
  const field = town.getByLabel("Essayez avec votre commune");
  await field.fill("Roubaix");
  await expect(town.getByRole("option", { name: /^Roubaix/ })).toBeVisible();
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(town.getByText("À Roubaix", { exact: true })).toBeVisible();
  await expect(town.getByText("63 %").first()).toBeVisible();
  await expect(town.getByText("34 %").first()).toBeVisible();
});
