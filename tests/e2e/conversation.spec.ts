import { expect, test, type Page } from "@playwright/test";
import { createHorizonCopy, dataPanel, expectMix, openDetails, proposalBar, send, waitForSave } from "./assistant";

const log = (page: Page) => page.getByRole("log", { name: "Conversation" });
const cards = (page: Page) => log(page).getByRole("region", { name: "Proposition de modification" });
const edits = (page: Page) => log(page).getByRole("region", { name: "Modification du plan" });
const studio = (page: Page) => page.getByRole("region", { name: /^Intérieur du logement/ });
const plan = (page: Page) => studio(page).getByRole("group", { name: /^Plan du logement/ });
const changes = (page: Page) => plan(page).getByTestId("changes");
const ideas = (page: Page) => page.getByRole("group", { name: "Idées de demandes" }).getByRole("button");
const version = (page: Page, n: number) => expect(page.getByRole("banner")).toContainText(`Version ${n}`);

test("une proposition se corrige et se complète en parlant, sans tout redire", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await send(page, "Ajoute 3 T4");
  await expect(cards(page)).toContainText("3 T4 en plus");
  // Une quantité se règle sur la carte, et la maquette suit.
  await cards(page).getByRole("button", { name: "Augmenter" }).click();
  await expect(cards(page)).toContainText("4 T4 en plus");
  await expect(cards(page)).toHaveCount(1);
  await expectMix(page, { T2: 10, T3: 20, T4: 14 });

  await send(page, "et enlève 2 T2 aussi");
  await expect(cards(page).last()).toContainText("2 T2 en moins, 4 T4 en plus");
  await expect(cards(page).first()).toContainText("Reprise dans la suite");
  await send(page, "Quels logements changent ?");
  await expect(log(page)).toContainText("Ajoutés : ");
  // Une seule décision à prendre, toujours la dernière.
  await expect(log(page).getByRole("button", { name: "Accepter" })).toHaveCount(1);

  // Une nouvelle demande remplace la précédente : un clic les réunit.
  await send(page, "Ajoute un étage");
  await expect(cards(page).last()).toContainText("4 niveaux au lieu de 3");
  await cards(page).last().getByRole("button", { name: "Faire aussi la demande précédente" }).click();
  await expect(cards(page).last()).toContainText("2 T2 en moins, 4 T4 en plus, 4 niveaux au lieu de 3");
  await cards(page).last().getByRole("button", { name: "Accepter" }).click();
  await version(page, 2);
  await expectMix(page, { T2: 8, T3: 20, T4: 14 });
  // « Encore » repart de ce qui vient d'être accepté.
  await send(page, "Ajoute un T5");
  await send(page, "oui");
  await version(page, 3);
  await send(page, "encore 2");
  await expect(cards(page).last()).toContainText("2 T5 en plus");
  await expect(proposalBar(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("« ce logement » est celui que l'on a choisi sur la maquette", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Passe ce logement en T4");
  await expect(log(page)).toContainText("De quel logement");
  await openDetails(page);
  await page.getByRole("tab", { name: "Logements" }).click();
  await page.getByRole("button", { name: /^A102/ }).click();
  // Le logement choisi, la demande restée en attente se confirme d'un clic.
  await expect(ideas(page)).toHaveText(["Passe ce logement en T4"]);
  await ideas(page).first().click();
  await expect(cards(page).last()).toContainText("A102 devient un T4");
  await send(page, "non");
  await expect(ideas(page).first()).toContainText("ce logement");
  await send(page, "Agrandis ce logement");
  await expect(log(page)).toContainText("De combien");
  // La réponse à la question suffit.
  await send(page, "de 5 m²");
  await expect(cards(page).last()).toContainText(/A102 : de 47\s*m² à 52\s*m²/);
  await send(page, "non");
  await send(page, "Passe ce logement en T4");
  await expect(cards(page).last()).toContainText("A102 devient un T4");
  await cards(page).last().getByRole("button", { name: "Accepter" }).click();
  await version(page, 2);
  await dataPanel(page).getByRole("tab", { name: "Synthèse" }).click();
  await expectMix(page, { T2: 9, T3: 20, T4: 11 });
});

test("dans un logement, chaque phrase se voit sur le plan et s'annule", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await createHorizonCopy(page);
  await send(page, "Entre dans le A104");
  await expect(plan(page)).toBeVisible();
  await expect(changes(page)).toHaveCount(0);
  await send(page, "Agrandis une chambre");
  await expect(log(page)).toContainText("De quelle pièce parlez-vous ?");
  await send(page, "la 1");
  await expect(edits(page).first()).toContainText("La chambre 1 gagne");
  await expect(edits(page).first().getByRole("row", { name: /^Chambre 1/ })).toBeVisible();
  await expect(changes(page)).toBeAttached();
  await send(page, "C'était mieux avant");
  await expect(edits(page).first()).toContainText("Annulé");
  await expect(changes(page)).toHaveCount(0);

  // Une pièce choisie sur le plan devient le sujet de la conversation.
  const room = (await plan(page).getByText("Chambre 2").last().boundingBox())!;
  await page.mouse.click(room.x + room.width / 2, room.y - 8);
  const subject = page.getByRole("button", { name: /^Ne plus parler de / });
  await expect(subject).toBeVisible();
  await send(page, "Ferme la cuisine");
  await send(page, "Peins-la en vert");
  await expect(edits(page).last()).toContainText("Murs en « vert sauge » dans la cuisine.");
  await send(page, "Plutôt en bleu");
  await expect(edits(page).last()).toContainText("Murs en « bleu clair » dans la cuisine.");
  await send(page, "Ajoute un bureau dans la chambre 2");
  await send(page, "Supprime-le");
  await expect(edits(page).last()).toContainText("retiré");
  await send(page, "Enregistre");
  await version(page, 2);
  await expect(edits(page).last().getByRole("button", { name: "Annuler ce changement" })).toHaveCount(0);

  // Ce qui n'était pas enregistré est annoncé comme perdu au retour.
  await send(page, "Peins la chambre 1 en vert");
  await expect(edits(page).last()).toContainText("vert sauge");
  await waitForSave(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(edits(page).last()).toContainText("Non enregistré");
  expect(errors).toEqual([]);
});

test("les variantes d'un logement se parcourent sur le plan", async ({ page }) => {
  await createHorizonCopy(page);
  await send(page, "Entre dans le A104");
  await send(page, "Optimise ce logement");
  const bar = studio(page).getByRole("region", { name: "Variantes" });
  await expect(bar).toContainText("1 sur ");
  const first = await bar.innerText();
  await bar.getByRole("button", { name: "Variante suivante" }).click();
  await expect(bar).toContainText("2 sur ");
  await send(page, "la première");
  await expect.poll(() => bar.innerText()).toBe(first);
  await send(page, "garde celle-là");
  await expect(bar).toBeHidden();
  await expect(studio(page).getByRole("region", { name: "Enregistrement" })).toBeVisible();
  await version(page, 1);
});
