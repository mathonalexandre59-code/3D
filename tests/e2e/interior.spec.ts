import { expect, test, type Page } from "@playwright/test";
import { createHorizonCopy, dataPanel, expectMix, openDetails, openTool, send, waitForSave } from "./assistant";
import { patience } from "./patience";

const studio = (page: Page) => page.getByRole("region", { name: /^Intérieur du logement/ });
const saveBar = (page: Page) => page.getByRole("region", { name: "Enregistrement" });
const selection = (page: Page) => page.getByRole("region", { name: "Sélection" });
const plan = (page: Page) => studio(page).getByRole("group", { name: /^Plan du logement/ });
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });
/** La surface d'une pièce, lue dans l'onglet « Pièces ». */
const room = (page: Page, name: string) => page.getByRole("tabpanel").getByRole("button", { name: new RegExp(`^${name}`) });
const openRooms = (page: Page) => openTool(page, "Pièces");

/** Ouvre un T3 d'une copie de la Résidence Horizon, depuis le tableau des logements. */
async function enterT3(page: Page) {
  await createHorizonCopy(page);
  await openDetails(page);
  await page.getByRole("tab", { name: "Logements" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: /^A104/ }).click();
  await page.getByRole("button", { name: "Entrer dans le logement" }).click();
  await expect(plan(page)).toBeVisible();
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
const centerOf = async (target: ReturnType<Page["locator"]>) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("le catalogue suit la pièce choisie, et reste au même rayon après un ajout", async ({ page }) => {
  await enterT3(page);
  await openRooms(page);
  await room(page, "Chambre 1").click();
  await openTool(page, "Meubler");
  const bedroom = page.getByRole("radio", { name: "Chambre", exact: true });
  await expect(bedroom).toBeChecked();
  await page.getByRole("tabpanel").getByRole("button", { name: /^Bureau/ }).click();
  await expect(selection(page)).toContainText("Bureau");
  await expect(bedroom).toBeChecked();
  await expect(page.getByRole("tabpanel").getByRole("status")).toContainText("Chambre 1");
});

test("déplacer une cloison, meubler, enregistrer pour tous les T3 et tout retrouver", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await enterT3(page);
  await openRooms(page);
  const before = await room(page, "Chambre 1").innerText();

  // La cloison entre les deux chambres glisse vers la gauche ou la droite : la surface suit.
  const wall = await centerOf(plan(page).getByRole("button", { name: "Cloison entre Chambre 1 et Chambre 2" }));
  await drag(page, wall, { x: wall.x + 14, y: wall.y });
  await expect(selection(page)).toContainText("Cloison");
  await expect(saveBar(page)).toBeVisible();
  await expect.poll(() => room(page, "Chambre 1").innerText()).not.toBe(before);

  // Un meuble du catalogue, puis « Annuler » et « Rétablir ».
  await openTool(page, "Meubler");
  const armchairs = plan(page).getByRole("button", { name: "Fauteuil", exact: true });
  const count = await armchairs.count();
  await page.getByRole("tabpanel").getByRole("button", { name: "Fauteuil", exact: true }).click();
  await expect(armchairs).toHaveCount(count + 1);
  await expect(selection(page)).toContainText("Fauteuil");
  await page.keyboard.press("Control+z");
  await expect(armchairs).toHaveCount(count);
  await page.keyboard.press("Control+y");
  await expect(armchairs).toHaveCount(count + 1);
  await openRooms(page);
  const after = await room(page, "Chambre 1").innerText();

  // Rien n'est enregistré avant la validation.
  await expect(page.getByRole("banner")).toContainText("Version 1");
  await saveBar(page).getByRole("checkbox", { name: "Aussi pour les 19 autres T3 identiques" }).check();
  await saveBar(page).getByRole("button", { name: "Enregistrer" }).click();
  await expect(saveBar(page)).toBeHidden();
  await expect(page.getByRole("banner")).toContainText("Version 2");
  await expect(log(page)).toContainText("Aménagement intérieur de 20 logements");

  // Le logement ouvert est dans l'adresse : on le retrouve après un rechargement.
  await waitForSave(page);
  await page.reload();
  await expect(plan(page)).toBeVisible();
  await openRooms(page);
  await expect(room(page, "Chambre 1")).toHaveText(after.replace(/\s*\n\s*/g, ""));
  await expect(armchairs).toHaveCount(count + 1);

  // Les autres T3 ont le même plan, et le tableau les signale. Les chiffres du programme n'ont pas bougé.
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  await expect(studio(page)).toBeHidden();
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  await openDetails(page);
  await page.getByRole("tab", { name: "Logements" }).click();
  await expect(page.getByRole("tabpanel").getByRole("button", { name: /intérieur aménagé/ })).toHaveCount(20);
  expect(errors).toEqual([]);
});

test("tracer et supprimer une cloison, sans perdre son travail par erreur", async ({ page }) => {
  await enterT3(page);
  await openRooms(page);
  const rooms = page.getByRole("tabpanel").getByRole("listitem");
  const count = await rooms.count();

  // Diviser une pièce, puis retirer la cloison obtenue au clavier.
  await room(page, "Chambre 2").click();
  await selection(page).getByRole("button", { name: "Diviser en deux" }).click();
  await expect(rooms).toHaveCount(count + 1);
  await page.keyboard.press("Control+z");
  await expect(rooms).toHaveCount(count);

  // Supprimer la cloison entre les chambres, puis en tracer une autre un peu plus loin.
  const wall = plan(page).getByRole("button", { name: "Cloison entre Chambre 1 et Chambre 2" });
  const box = (await wall.boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.click(x, box.y + box.height / 2);
  await page.keyboard.press("Delete");
  await expect(rooms).toHaveCount(count - 1);
  await studio(page).getByRole("button", { name: "Tracer une cloison" }).click();
  await drag(page, { x: x + 20, y: box.y + 4 }, { x: x + 20, y: box.y + box.height - 4 });
  await expect(rooms).toHaveCount(count);

  // Quitter demande une confirmation.
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  const dialog = page.getByRole("dialog", { name: "Quitter sans enregistrer ?" });
  await dialog.getByRole("button", { name: "Continuer l'aménagement" }).click();
  await expect(saveBar(page)).toBeVisible();
  await page.getByRole("link", { name: "Retour aux projets" }).click();
  await dialog.getByRole("button", { name: "Continuer l'aménagement" }).click();
  await expect(saveBar(page)).toBeVisible();
  await studio(page).getByRole("button", { name: "Logement suivant" }).click();
  await dialog.getByRole("button", { name: "Quitter sans enregistrer" }).click();
  await expect(studio(page)).toHaveAccessibleName("Intérieur du logement A105");
  await expect(saveBar(page)).toBeHidden();
  await expect(page.getByRole("banner")).toContainText("Version 1");
  await page.getByRole("link", { name: "Retour aux projets" }).click();
  await expect(page).toHaveURL(/\/projets$/);
});

test("visiter le logement et le modifier en parlant à l'assistant", async ({ page }) => {
  test.setTimeout(90_000 * patience);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await send(page, "Visite un T3");
  await expect(log(page)).toContainText("Vous êtes dans le logement A004");
  const place = studio(page).getByText(/^Vous êtes dans : /);
  await expect(place).toHaveText(/Séjour/, { timeout: 20_000 * patience });
  await send(page, "Va dans la chambre 1");
  await expect(place).toHaveText("Vous êtes dans : Chambre 1", { timeout: 20_000 * patience });

  // Une demande modifie le brouillon ; « annule » le défait, sans toucher au programme.
  await studio(page).getByRole("button", { name: "Plan", exact: true }).click();
  await send(page, "Ferme la cuisine");
  await expect(log(page)).toContainText("Une cloison et une porte séparent maintenant le séjour et la cuisine.");
  await expect(plan(page).getByRole("button", { name: /^Porte entre (Séjour et Cuisine|Cuisine et Séjour)$/ })).toBeVisible();
  await send(page, "Annule");
  await expect(log(page)).toContainText("le plan est revenu à ce qu'il était avant");
  await expect(saveBar(page)).toBeHidden();
  await send(page, "Peins le séjour en vert");
  await send(page, "Enregistre l'aménagement");
  await expect(page.getByRole("banner")).toContainText("Version 2");

  // Une demande sur le programme passe toujours par une proposition à valider.
  await send(page, "Remplace 2 T2 par 2 T3");
  await expect(log(page).getByRole("button", { name: "Accepter" })).toBeVisible();
  await expect(studio(page)).toBeHidden();
  await openDetails(page);
  await expect(dataPanel(page)).toContainText("Chiffres de la proposition");
  await expect(log(page)).not.toContainText("interprétée par l'IA");
  expect(errors).toEqual([]);
});

test("l'IA traduit une demande libre en gestes simples, à annuler d'un coup", async ({ page }) => {
  await enterT3(page);
  await send(page, "Rends le salon plus chaleureux");
  await expect(log(page)).toContainText("Je propose des tons chauds et une lumière douce.");
  await expect(log(page)).toContainText("• Murs en « terre cuite » dans le séjour-cuisine.");
  await expect(log(page)).toContainText("Rien n'est enregistré tant que vous ne cliquez pas sur « Enregistrer »");
  await expect(log(page)).toContainText("Demande interprétée par l'IA");
  await expect(plan(page).getByRole("button", { name: "Lampadaire", exact: true })).toHaveCount(2);
  await expect(saveBar(page)).toBeVisible();
  await send(page, "Annule");
  await expect(plan(page).getByRole("button", { name: "Lampadaire", exact: true })).toHaveCount(1);
  await expect(saveBar(page)).toBeHidden();

  // Ce que le moteur ne sait pas faire est dit, le reste est fait.
  await send(page, "Un jacuzzi et du bleu dans la salle de bains");
  await expect(log(page)).toContainText("« Installe un jacuzzi dans la salle de bains » : je ne sais pas le faire.");
  await expect(saveBar(page)).toBeVisible();
});

test("sans 3D, le plan reste modifiable", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith("webgl") ? null : (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
  await createHorizonCopy(page);
  await send(page, "Entre dans le A104");
  await expect(plan(page)).toBeVisible();
  await studio(page).getByRole("button", { name: "Maquette", exact: true }).click();
  await expect(studio(page)).toContainText("La 3D n'est pas disponible dans ce navigateur.");
  await studio(page).getByRole("button", { name: "Plan", exact: true }).click();
  await send(page, "Vide le logement");
  await expect(saveBar(page)).toBeVisible();
});
