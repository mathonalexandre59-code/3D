import { expect, test, type Page } from "@playwright/test";
import { createHorizonCopy, dataPanel, expectMix, openDetails, openTool, send, waitForSave } from "./assistant";
import { patience } from "./patience";

const studio = (page: Page) => page.getByRole("region", { name: /^Intérieur du logement/ });
const saveBar = (page: Page) => page.getByRole("region", { name: "Enregistrement" });
const selection = (page: Page) => page.getByRole("region", { name: "Sélection" });
const plan = (page: Page) => studio(page).getByRole("group", { name: /^Plan du logement/ });
const variants = (page: Page) => studio(page).getByRole("region", { name: "Variantes" });
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });
const panel = (page: Page) => page.getByRole("tabpanel");
const version = (page: Page, n: number) => expect(page.getByRole("banner")).toContainText(`Version ${n}`);
const centerOf = async (target: ReturnType<Page["locator"]>) => {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height * 0.35 };
};

test("transformer un T2 en T3 : variante, avant et après, enregistrement, alertes, retour en arrière", async ({ page }) => {
  test.setTimeout(90_000 * patience);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await send(page, "Entre dans le A002");
  await expect(plan(page)).toBeVisible();
  await send(page, "Transforme ce T2 en T3");
  await expect(log(page)).toContainText("Rien n'est enregistré avant votre accord.");
  // La variante est aussitôt sur le plan ; un clic revient au plan d'avant.
  await expect(plan(page)).toContainText("Chambre 2");
  await variants(page).getByRole("button", { name: "Revenir au plan d'avant" }).click();
  await expect(plan(page)).not.toContainText("Chambre 2");
  await expect(saveBar(page)).toBeHidden();
  await send(page, "Transforme ce T2 en T3");
  await expect(plan(page)).toContainText("Chambre 2");
  await variants(page).getByRole("button", { name: "Comparer" }).click();
  await expect(panel(page)).toContainText("Avantages");
  await expect(panel(page)).toContainText("Inconvénients");
  await expect(panel(page)).toContainText("1 chambre de plus");
  await expect(saveBar(page)).toContainText("T2 → T3, non enregistré");
  await page.getByRole("button", { name: "Avant", exact: true }).click();
  await expect(studio(page).getByRole("img", { name: "Plan enregistré du logement A002" })).not.toContainText("Chambre 2");
  // La même comparaison dans la maquette 3D du logement.
  await studio(page).getByRole("button", { name: "Maquette", exact: true }).click();
  await expect(studio(page).getByText(/^Chambre\s*12,9/)).toBeVisible();
  await page.getByRole("button", { name: "Après", exact: true }).click();
  await expect(studio(page).getByText(/^Chambre 2\s*6,8/)).toBeVisible();
  await openTool(page, "Analyse");
  await expect(panel(page)).toContainText("Avant et après : T2 → T3");
  await expect(panel(page)).toContainText(/« Chambre 1 » mesure 7,9\s*m², moins que les 9\s*m² fixés pour ce projet\./);
  await version(page, 1);

  await saveBar(page).getByRole("button", { name: "Enregistrer" }).click();
  await version(page, 2);
  await expect(log(page)).toContainText("A002 : T2 transformé en T3.");
  await waitForSave(page);
  await page.reload();
  await expect(plan(page)).toContainText("Chambre 2");
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  await expectMix(page, { T2: 9, T3: 21, T4: 10 });
  const alert = dataPanel(page).locator("details", { hasText: "Surface minimale d'une chambre" });
  await expect(alert).toContainText("1 logement");
  await alert.locator("summary").click();
  await alert.getByRole("button", { name: /^A002/ }).click();
  await expect(studio(page)).toHaveAccessibleName("Intérieur du logement A002");
  await studio(page).getByRole("button", { name: "Bâtiment" }).click();
  await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  await expect(dataPanel(page)).toContainText("Programme cohérent, aucune alerte dans les logements");
  expect(errors).toEqual([]);
});

test("un mur porteur et une gaine indiqués ne bougent plus", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await send(page, "Entre dans le A104");
  await openTool(page, "Analyse");
  await expect(panel(page)).toContainText("Ce que l'application ne vérifie pas");
  await panel(page).getByRole("button", { name: /^Éléments du plan/ }).click();
  const group = (name: string) => panel(page).locator("details", { hasText: name });
  await group("Murs porteurs").locator("summary").click();
  await expect(group("Murs porteurs")).toContainText("Non renseigné");

  const wall = await centerOf(plan(page).getByRole("button", { name: "Cloison entre Chambre 1 et Chambre 2" }));
  await page.mouse.click(wall.x, wall.y);
  await panel(page).getByRole("button", { name: "Modifier" }).click();
  await selection(page).getByRole("button", { name: "Mur porteur" }).click();
  const bearing = plan(page).getByRole("button", { name: "Mur porteur entre Chambre 1 et Chambre 2" });
  await expect(bearing).toBeAttached();
  await selection(page).getByRole("checkbox", { name: /^Confirmé par un professionnel/ }).check();
  const before = await centerOf(bearing);
  await page.mouse.move(wall.x, wall.y);
  await page.mouse.down();
  await page.mouse.move(wall.x + 40, wall.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press("Delete");
  // Le trait s'épaissit une fois sélectionné : on compare son axe.
  expect((await centerOf(bearing)).x).toBeCloseTo(before.x, 0);
  await send(page, "Supprime la cloison entre la chambre 1 et la chambre 2");
  await expect(log(page)).toContainText("mur porteur");
  await expect(bearing).toBeAttached();

  await studio(page).getByRole("button", { name: "Structure" }).click();
  await studio(page).getByRole("button", { name: "Indiquer une gaine technique" }).click();
  const bath = (await plan(page).getByText(/^Salle de bains\s*6,1/).last().boundingBox())!;
  await page.mouse.click(bath.x + bath.width / 2, bath.y + bath.height + 6);
  await expect(selection(page)).toContainText("Gaine technique");
  await expect(plan(page).getByRole("button", { name: /^Gaine technique/ })).toBeVisible();
  await openTool(page, "Analyse");
  await panel(page).getByRole("button", { name: /^Éléments du plan/ }).click();
  await expect(group("Murs porteurs")).toContainText("Confirmé");
  await expect(group("Gaines techniques")).toContainText("1 élément");
  await saveBar(page).getByRole("button", { name: "Enregistrer" }).click();
  await version(page, 2);

  // La demande donnée en exemple dans le cahier des charges : les variantes contournent le mur.
  await send(page, "Optimise cet appartement pour obtenir un T3 plus fonctionnel.");
  await expect(variants(page)).toBeVisible();
  await expect(bearing).toBeAttached();
  await panel(page).getByRole("button", { name: "Revenir au plan précédent" }).click();
  await expect(saveBar(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test("les règles du projet se règlent, et une règle bloquante empêche l'enregistrement", async ({ page }) => {
  await createHorizonCopy(page);
  await openDetails(page);
  await dataPanel(page).getByRole("button", { name: "Règles du projet" }).click();
  const dialog = page.getByRole("dialog", { name: "Règles du projet" });
  await expect(dialog.getByRole("link", { name: /^Texte/ }).first()).toHaveAttribute("href", /^https:\/\/www\.legifrance\.gouv\.fr\//);
  await dialog.getByLabel("Seuil : Surface minimale d'une chambre").fill("9.2");
  await dialog.getByLabel("Seuil : Surface minimale d'une chambre").press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Effet : Surface minimale d'une chambre").selectOption("Bloquant");
  await dialog.getByRole("button", { name: "Enregistrer les règles" }).click();
  await expect(dialog).toBeHidden();
  await version(page, 2);

  await send(page, "Entre dans le A104");
  await expect(plan(page)).toBeVisible();
  await send(page, "Déplace la cloison entre la chambre 1 et la chambre 2 de 20 cm vers la chambre 1");
  await expect(saveBar(page)).toContainText(/Enregistrement impossible\. « Chambre 1 » mesure 8,\d\s*m², moins que les 9,2\s*m²/);
  await expect(saveBar(page).getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  await send(page, "Annule");
  await expect(saveBar(page)).toBeHidden();
  // Aucun T3 de 47 m² ne respecte cette règle : l'application le dit, sans proposer de plan.
  await send(page, "Ouvre le A002");
  await send(page, "Transforme ce T2 en T3");
  await expect(log(page)).toContainText(/Aucun plan de T3 de 47\s*m²/);
  await expect(saveBar(page)).toBeHidden();
});

test("l'IA propose des variantes, sans rien enregistrer à la place de l'utilisateur", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Entre dans le A002");
  await expect(plan(page)).toBeVisible();
  await send(page, "La famille attend un deuxième enfant, que faire ?");
  await expect(log(page)).toContainText("Une chambre de plus répondrait à ce besoin.");
  await expect(log(page)).toContainText("Demande interprétée par l'IA");
  await expect(variants(page)).toBeVisible();
  await expect(saveBar(page)).toContainText("non enregistré");
  await expect(variants(page).getByRole("button", { name: "Revenir au plan d'avant" })).toBeVisible();
  await version(page, 1);
});
