import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createHorizonCopy, send } from "./assistant";
import { patience } from "./patience";

/** Le texte de chaque page d'un PDF, et leur format en millimètres. */
async function readPdf(path: string) {
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(await readFile(path)), verbosity: VerbosityLevel.ERRORS });
  const pdf = await task.promise;
  const pages: { text: string; width: number; height: number }[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const [x0, y0, x1, y1] = page.view;
    const { items } = await page.getTextContent();
    const mm = (points: number) => Math.round((points / 72) * 25.4);
    pages.push({ text: items.map((i) => ("str" in i ? i.str : "")).join(" ").replace(/\s+/g, " "), width: mm(x1 - x0), height: mm(y1 - y0) });
  }
  await task.destroy();
  return pages;
}

const dialog = (page: Page) => page.getByRole("dialog", { name: "Exporter pour un client" });
const preview = (page: Page) => dialog(page).getByRole("region", { name: "Aperçu du document" });
const sheets = (page: Page) => preview(page).getByRole("img", { name: /^Page \d+ sur \d+/ });
async function download(page: Page) {
  const button = dialog(page).getByRole("button", { name: "Télécharger le PDF" });
  await expect(button).toBeEnabled({ timeout: 40_000 * patience });
  const [file] = await Promise.all([page.waitForEvent("download", { timeout: 40_000 * patience }), button.click()]);
  await expect(dialog(page).getByRole("status")).toHaveText("Le PDF est prêt.");
  return { name: file.suggestedFilename(), pages: await readPdf(await file.path()) };
}

test("le projet s'exporte en PDF : maquette, niveaux et logements, à l'échelle", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await page.getByRole("button", { name: "Exporter", exact: true }).click();

  const choices = dialog(page).getByRole("region", { name: "Contenu du document" });
  await expect(dialog(page).getByRole("radio", { name: "Tout le projet" })).toBeChecked();
  await expect(choices).toContainText("Le prix, le budget et vos échanges avec l'assistant n'y figurent jamais.");
  await expect(sheets(page).first()).toBeVisible();
  const count = await sheets(page).count();
  expect(count).toBeGreaterThan(3);
  await choices.getByLabel("Préparé par").fill("Agence de test");

  const { name, pages } = await download(page);
  expect(name).toMatch(/\.pdf$/);
  expect(pages).toHaveLength(count);
  // Une feuille A4 couchée : sans cela, l'échelle annoncée serait fausse.
  for (const p of pages) {
    expect([p.width, p.height]).toEqual([297, 210]);
    expect(p.text).toContain("Document indicatif, non contractuel.");
    expect(p.text).toContain("Agence de test");
  }
  expect(pages[0].text).toMatch(/40 logements/);
  expect(pages[0].text).toMatch(/2\s590 m²/);
  expect(pages[0].text).toMatch(/10 T2.*20 T3.*10 T4/);
  expect(pages[1].text).toContain("Plan du rez-de-chaussée");
  expect(pages[1].text).toMatch(/échelle 1:\d+/);
  expect(pages.at(-1)!.text).toMatch(/Logement [AB]\d{3}/);
  expect(pages.at(-1)!.text).toContain("Mobilier et équipements indicatifs.");
  // Aucun montant ne part chez un client.
  expect(pages.map((p) => p.text).join(" ")).not.toContain("€");

  // Une partie décochée quitte l'aperçu et le fichier.
  await choices.getByRole("checkbox", { name: /^Les plans des niveaux/ }).uncheck();
  await expect(sheets(page)).toHaveCount(4);
  const shorter = await download(page);
  expect(shorter.pages).toHaveLength(4);
  expect(shorter.pages[1].text).toContain("Logement");

  // Cliquer aussitôt après la frappe, sur une machine lente : le fichier porte le dernier nom, pas le précédent.
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const [hasty] = await Promise.all([
    page.waitForEvent("download", { timeout: 40_000 * patience }),
    choices.getByLabel("Préparé par").evaluate((field: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Agence pressée");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      [...document.querySelectorAll("button")].find((b) => b.textContent === "Télécharger le PDF")!.click();
    }),
  ]);
  for (const p of await readPdf(await hasty.path())) expect(p.text).toContain("Agence pressée");
  await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  // Le nom de l'expéditeur est repris au prochain export.
  await dialog(page).getByRole("button", { name: "Fermer l'export" }).click();
  await expect(dialog(page)).toBeHidden();
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  await expect(choices.getByLabel("Préparé par")).toHaveValue("Agence pressée");
  expect(errors).toEqual([]);
});

test("un logement s'exporte seul, depuis son plan ou en une phrase", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Entre dans un T3");
  await expect(page.getByRole("application").or(page.getByRole("region", { name: /^Logement/ })).first()).toBeVisible();
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  await expect(dialog(page).getByRole("radio", { name: "Un logement" })).toBeChecked();
  await expect(sheets(page)).toHaveCount(1);
  const { name, pages } = await download(page);
  expect(name).toMatch(/logement [AB]\d{3}\.pdf$/);
  expect(pages).toHaveLength(1);
  expect(pages[0].text).toMatch(/T3 de 65 m²/);
  expect(pages[0].text).toMatch(/Séjour.*Chambre 1.*Chambre 2/);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  await send(page, "Exporte le plan du logement A102 en PDF");
  await expect(dialog(page).getByLabel("Logement", { exact: true }).locator("option:checked")).toHaveText(/^A102,/);
  await expect(preview(page)).toContainText("Logement A102");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("log")).toContainText("Vérifiez l'aperçu, puis téléchargez le PDF");
  await send(page, "Exporte le plan du logement Z999");
  await expect(page.getByRole("log")).toContainText("Je ne trouve pas le logement Z999");
  await expect(dialog(page)).toBeHidden();

  // Une proposition que l'on n'a pas acceptée ne part pas chez un client.
  await send(page, "Remplace cinq T2 par cinq T3");
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  await dialog(page).getByRole("radio", { name: "Tout le projet" }).click();
  await expect(dialog(page)).toContainText("La proposition affichée n'est pas encore acceptée");
  await expect(sheets(page).first()).toContainText("10 T2");
});

test("un téléphone peut envoyer le PDF à sa messagerie", async ({ page }) => {
  await page.addInitScript(() => {
    const sent: string[] = [];
    Object.assign(window, { sent });
    navigator.canShare = () => true;
    navigator.share = async (data) => void sent.push(...(data?.files ?? []).map((f) => `${f.name} ${f.type} ${f.size > 5000}`));
  });
  await createHorizonCopy(page);
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  await dialog(page).getByRole("radio", { name: "Un logement" }).click();
  await dialog(page).getByRole("button", { name: "Envoyer" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sent: string[] }).sent), { timeout: 40_000 * patience }).toEqual([expect.stringMatching(/logement A\d{3}\.pdf application\/pdf true$/)]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
