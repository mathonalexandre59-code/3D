import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PNG_FILE, pdfFile } from "../files";
import { createHorizonCopy, dataPanel, expectMix, openPlans, planView, plansList, proposalBar, send, uploadPlans, waitForPlan } from "./assistant";

const PLAN = { name: "Plan_RDC.pdf", mimeType: "application/pdf", buffer: pdfFile(["Rez-de-chaussee", "Etage"]) };
const FACADE = { name: "Façade.png", mimeType: "image/png", buffer: PNG_FILE };
const toolbar = (page: Page) => page.getByRole("group", { name: "Commandes du plan" });

/** Part des pixels sombres du plan affiché : zéro si rien n'est dessiné. */
const inkOf = (page: Page) =>
  planView(page).evaluate((view) => {
    const canvas = view.querySelector("canvas")!;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 100 && data[i + 3] > 200) dark++;
    return dark / (data.length / 4);
  });

test("importer un plan, le consulter, le retrouver", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await openPlans(page);
  await expect(dataPanel(page)).toContainText("Aucun plan pour l'instant");
  await expect(dataPanel(page)).toContainText("aucune surface ni aucun logement n'en est déduit");

  // Plusieurs fichiers à la fois : le format refusé n'empêche pas les autres.
  await uploadPlans(page, [PLAN, { name: "maquette.ifc", mimeType: "", buffer: Buffer.from("ISO-10303-21;") }, FACADE]);
  await expect(plansList(page).getByRole("listitem")).toHaveCount(2);
  await expect(dataPanel(page).getByRole("alert")).toContainText("« maquette.ifc » : Les maquettes BIM (IFC) ne sont pas encore prises en charge");
  await waitForPlan(page, "Plan RDC");
  expect(await inkOf(page)).toBeGreaterThan(0.001);

  // Zoom, déplacement, page et rotation.
  await expect(toolbar(page).getByRole("button", { name: "Dézoomer" })).toBeDisabled();
  const before = await toolbar(page).textContent();
  await planView(page).hover();
  await page.mouse.wheel(0, -600);
  await expect(toolbar(page)).not.toHaveText(before!);
  await toolbar(page).getByRole("button", { name: "Voir toute la page" }).click();
  await expect(toolbar(page)).toHaveText(before!);
  await planView(page).press("+");
  await expect(toolbar(page)).not.toHaveText(before!);
  await page.getByRole("button", { name: "Page suivante" }).click();
  await expect(page.getByRole("group", { name: "Pages" })).toContainText("Page 2 / 2");
  await waitForPlan(page, "Plan RDC");
  await toolbar(page).getByRole("button", { name: "Tourner d'un quart de tour" }).click();
  await waitForPlan(page, "Plan RDC");
  expect(await inkOf(page)).toBeGreaterThan(0.001);

  // Le plan est toujours là après un rechargement. Le programme, lui, n'a pas bougé.
  await page.reload();
  await waitForPlan(page, "Plan RDC");
  await expect(plansList(page).getByRole("button", { name: "Plan RDC", exact: true })).toHaveAttribute("aria-pressed", "true");
  await plansList(page).getByRole("button", { name: "Façade", exact: true }).click();
  await waitForPlan(page, "Façade");
  await page.getByRole("button", { name: "Voir la maquette" }).click();
  await expect(planView(page)).toBeHidden();
  await dataPanel(page).getByRole("tab", { name: "Synthèse" }).click();
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  expect(errors).toEqual([]);
});

test("renommer, télécharger et supprimer un plan", async ({ page }) => {
  await createHorizonCopy(page);
  await openPlans(page);
  await uploadPlans(page, [PLAN]);
  await waitForPlan(page, "Plan RDC");

  await plansList(page).getByRole("button", { name: "Renommer « Plan RDC »" }).click();
  await page.getByLabel("Nom du plan").fill("Rez-de-chaussée / v2");
  await page.getByRole("button", { name: "Renommer", exact: true }).click();
  await waitForPlan(page, "Rez-de-chaussée / v2");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    plansList(page).getByRole("button", { name: "Télécharger « Rez-de-chaussée / v2 »" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("Rez-de-chaussée - v2.pdf");
  expect((await readFile(await download.path())).equals(PLAN.buffer)).toBe(true);

  // Une suppression se confirme, et rend la place à la maquette.
  await plansList(page).getByRole("button", { name: "Supprimer « Rez-de-chaussée / v2 »" }).click();
  await plansList(page).getByRole("button", { name: "Annuler" }).click();
  await expect(planView(page)).toBeVisible();
  await plansList(page).getByRole("button", { name: "Supprimer « Rez-de-chaussée / v2 »" }).click();
  await plansList(page).getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(dataPanel(page)).toContainText("Aucun plan pour l'instant");
  await expect(planView(page)).toBeHidden();
  await page.reload();
  await openPlans(page);
  await expect(dataPanel(page)).toContainText("Aucun plan pour l'instant");
});

test("créer un projet en recopiant les chiffres d'un plan affiché", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill("Projet depuis un plan");
  await page.getByRole("button", { name: /Importer un plan/ }).click();
  await expect(page.getByText("L'application affiche le plan, mais ne le lit pas")).toBeVisible();
  await uploadPlans(page, [{ name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html>") }]);
  await expect(page.getByRole("alert").filter({ hasText: "son contenu est différent ou abîmé" })).toBeVisible();
  await uploadPlans(page, [PLAN]);
  await waitForPlan(page, "Plan RDC");

  // Rien n'est rempli à la place de l'utilisateur, et sa saisie est conservée.
  await expect(page.getByLabel("Nom du projet")).toHaveValue("Projet depuis un plan");
  await expect(page.getByLabel("Nombre de T3")).toHaveValue("0");
  await page.getByLabel("Ville").fill("Ville de test");
  await page.getByLabel("Nombre de T3").fill("12");
  await page.getByRole("button", { name: "Créer le projet" }).click();

  await expect(page).toHaveURL(/\/projets\/[0-9a-f-]{36}\?plan=[0-9a-f-]{36}$/);
  await waitForPlan(page, "Plan RDC");
  await dataPanel(page).getByRole("tab", { name: "Synthèse" }).click();
  await expectMix(page, { T3: 12 });
});

test("un plan reste à côté des chiffres, et s'efface devant une proposition", async ({ page }) => {
  await createHorizonCopy(page);
  await openPlans(page);
  await uploadPlans(page, [PLAN]);
  await waitForPlan(page, "Plan RDC");
  await send(page, "Combien de T2 vois-tu sur le plan ?");
  await expect(page.getByRole("log", { name: "Conversation" })).toContainText("Je ne sais pas lire un plan");
  await expect(planView(page)).toBeVisible();

  await send(page, "Ajoute 3 T4");
  await expect(proposalBar(page)).toBeVisible();
  await expect(planView(page)).toBeHidden();
  // Choisir un niveau dans les données ramène aussi à la maquette.
  await page.getByRole("button", { name: "Refuser" }).click();
  await plansList(page).getByRole("button", { name: "Plan RDC", exact: true }).click();
  await waitForPlan(page, "Plan RDC");
  await dataPanel(page).getByRole("tab", { name: "Synthèse" }).click();
  await dataPanel(page).getByRole("button", { name: /^R\+1 :/ }).click();
  await expect(planView(page)).toBeHidden();
});

test("un plan illisible est signalé, sans casser l'écran", async ({ page }) => {
  await createHorizonCopy(page);
  await openPlans(page);
  await uploadPlans(page, [{ name: "abime.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\nrien\n") }]);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Ce fichier ne peut pas être affiché");
  await page.getByRole("button", { name: "Voir la maquette" }).click();
  await expect(page.getByRole("main").getByRole("list", { name: "Légende" })).toBeVisible();
});
