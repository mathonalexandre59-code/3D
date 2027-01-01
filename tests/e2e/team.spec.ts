import { expect, test, type Browser, type Page } from "@playwright/test";
import { createHorizonCopy, expectMix, goTo, linkSentTo, openAssistant, openDetails, screen, send, waitForSave } from "./assistant";
import { patience } from "./patience";

/*
 * Plusieurs personnes, chacune dans son navigateur, sur le même projet. Avec de vrais comptes : ces
 * essais ne tournent qu'avec la base réelle (`npm run test:e2e:supabase`).
 */
test.setTimeout(100_000 * patience);
/** Ce que fait l'un arrive chez l'autre en quelques secondes. */
const soon = { timeout: 15_000 * patience };
const password = "un-mot-de-passe-de-test";

const log = (page: Page) => page.getByRole("log", { name: "Conversation" });
const banner = (page: Page) => page.getByRole("banner");
const news = (page: Page) => page.getByRole("status");
const saveBar = (page: Page) => page.getByRole("region", { name: "Enregistrement" });
const choice = (page: Page) => page.getByRole("region", { name: "Deux versions à départager" });
const teamDialog = (page: Page) => page.getByRole("dialog", { name: "Partager ce projet" });
const openTeam = (page: Page) => banner(page).getByRole("button", { name: /^(Partager|Participants)/ }).click();

/** Une page dans un navigateur neuf, sans compte ouvert. */
async function visitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, locale: "fr-FR", viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  return context.newPage();
}
/** Le propriétaire : un compte, et un projet de 40 logements. */
async function owner(page: Page) {
  await page.goto("/connexion");
  await page.getByRole("button", { name: "Créer un compte" }).click();
  await page.getByLabel("Organisation").fill("Bailleur partagé");
  await page.getByLabel("Adresse e-mail").fill(`${crypto.randomUUID()}@example.com`);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page.getByRole("heading", { name: "Projets", exact: true })).toBeVisible();
  await createHorizonCopy(page);
}
async function invite(page: Page, guest: string): Promise<string> {
  await openTeam(page);
  const myName = teamDialog(page).getByLabel("Votre nom");
  await expect(teamDialog(page).getByLabel("Personne à inviter")).toBeVisible();
  if (await myName.isVisible()) await myName.fill("Alice Durand");
  await teamDialog(page).getByLabel("Personne à inviter").fill(guest);
  await teamDialog(page).getByRole("button", { name: "Créer son lien" }).click();
  const link = await teamDialog(page).getByLabel(`Le lien de ${guest} est prêt`).inputValue();
  await teamDialog(page).getByRole("button", { name: "Fermer" }).click();
  return link;
}
/** L'invité ouvre le lien, crée son compte, et arrive dans le projet. */
async function join(browser: Browser, link: string) {
  const page = await visitor(browser);
  const email = `${crypto.randomUUID()}@example.com`;
  await page.goto(link);
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByLabel("Choisissez un mot de passe").fill(password);
  await page.getByRole("button", { name: "Créer mon compte et rejoindre" }).click();
  await expect(page).toHaveURL(/\/projets\/[0-9a-f-]{36}/);
  return { page, email };
}
const isHere = (page: Page, name: string, place = "") => expect(banner(page).getByRole("button", { name: new RegExp(`En ce moment : .*${name} \\(${place}`) })).toBeVisible(soon);
async function enter(page: Page, unit: string) {
  await openDetails(page);
  await page.getByRole("tab", { name: "Logements" }).click();
  await page.getByRole("tabpanel").getByRole("button", { name: new RegExp(`^${unit}`) }).click();
  await page.getByRole("button", { name: "Entrer dans le logement" }).click();
  await expect(page.getByRole("region", { name: `Intérieur du logement ${unit}` })).toBeVisible();
}

test("trois personnes travaillent sur le même projet, et se voient travailler", async ({ page: alice, browser }) => {
  await owner(alice);
  const name = await alice.getByRole("heading", { level: 1 }).innerText();
  const link = await invite(alice, "Léa Martin");

  // Le lien dit qui invite et sur quoi, et rien d'autre.
  const visitorPage = await visitor(browser);
  await visitorPage.goto(link);
  await expect(visitorPage.getByRole("heading", { level: 1 })).toHaveText(`Rejoindre « ${name} »`);
  await expect(visitorPage.getByText("Alice Durand vous invite")).toBeVisible();
  await expect(visitorPage.getByLabel("Votre nom")).toHaveValue("Léa Martin");
  await visitorPage.context().close();

  const { page: lea } = await join(browser, link);
  await expect(lea.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(news(alice).filter({ hasText: "Léa Martin a rejoint le projet." })).toBeVisible(soon);
  await isHere(alice, "Léa Martin", "Bâtiment");
  await isHere(lea, "Alice Durand", "Bâtiment");

  // Un lien ne sert qu'une fois.
  const stranger = await visitor(browser);
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { level: 1 })).toHaveText("Ce lien n'est plus valable");

  // Ce que l'une enregistre arrive chez l'autre, avec son nom.
  await send(alice, "Ajoute 1 T2");
  await expect(log(alice).getByRole("button", { name: "Accepter" })).toBeVisible();
  await send(lea, "Ajoute 3 T4");
  await log(lea).getByRole("button", { name: "Accepter" }).click();
  await expectMix(lea, { T2: 10, T3: 20, T4: 13 });
  await expect(news(alice).filter({ hasText: "Léa Martin a enregistré la version 2" })).toBeVisible(soon);
  // La proposition d'Alice, calculée avant, l'est à nouveau : elle décide sur les bons chiffres.
  await expect(log(alice)).toContainText("Voici votre demande recalculée");
  await expect(log(alice).getByRole("button", { name: "Accepter" })).toHaveCount(1);
  await log(alice).getByRole("button", { name: "Accepter" }).click();
  await expectMix(alice, { T2: 11, T3: 20, T4: 13 });
  await expect(banner(lea)).toContainText("Version 3", soon);

  // Une troisième personne, qui avait déjà un compte.
  const second = await invite(alice, "Paul Petit");
  const paul = await visitor(browser);
  await paul.goto("/connexion");
  await paul.getByRole("button", { name: "Créer un compte" }).click();
  await paul.getByLabel("Organisation").fill("Cabinet Petit");
  const email = `${crypto.randomUUID()}@example.com`;
  await paul.getByLabel("Adresse e-mail").fill(email);
  await paul.getByLabel("Mot de passe").fill(password);
  await paul.getByRole("button", { name: "Créer le compte" }).click();
  await expect(paul.getByRole("link", { name: "Résidence Horizon" })).toBeVisible();
  await paul.goto(second);
  await expect(paul.getByText(`Vous êtes connecté avec ${email}`)).toBeVisible();
  await paul.getByRole("button", { name: "Changer de compte" }).click();
  await paul.getByRole("button", { name: "Se connecter", exact: true }).click();
  await paul.getByLabel("Adresse e-mail").fill(email);
  await paul.getByLabel("Mot de passe").fill(password);
  await paul.getByRole("button", { name: "Se connecter et rejoindre" }).click();
  await expect(paul.getByRole("heading", { level: 1 })).toHaveText(name);
  await expectMix(paul, { T2: 11, T3: 20, T4: 13 });
  await expect(news(lea).filter({ hasText: "Paul Petit a rejoint le projet." })).toBeVisible(soon);
  await goTo(paul, "Terrain");
  await isHere(alice, "Paul Petit", "Terrain");

  // L'historique dit qui a fait quoi, et l'on ne défait pas le travail d'un autre sans le savoir.
  await openDetails(lea);
  await lea.getByRole("tab", { name: "Historique" }).click();
  await expect(lea.getByRole("button", { name: /^Version 3/ })).toContainText("Alice Durand");
  await expect(lea.getByRole("button", { name: /^Version 2/ })).toContainText("Léa Martin");
  await lea.getByRole("button", { name: "Annuler la dernière modification" }).click();
  const confirm = lea.getByRole("dialog", { name: "Annuler la modification de Alice Durand ?" });
  await confirm.getByRole("button", { name: "Annuler sa modification" }).click();
  await expect(banner(alice)).toContainText("Version 2", soon);
  await expect(news(alice).filter({ hasText: "ramené à la version 2" })).toBeVisible();

  // La conversation reste à chacun.
  await openAssistant(paul);
  await expect(log(paul)).not.toContainText("Ajoute 3 T4");

  // Dans la liste, un invité voit à qui est le projet, et ne peut que le quitter.
  await waitForSave(lea);
  await lea.getByRole("link", { name: "Retour aux projets" }).click();
  await expect(lea.getByRole("listitem").filter({ hasText: name })).toContainText("Partagé par Alice Durand");
  await expect(lea.getByRole("link", { name: "Résidence Horizon" })).toBeHidden();
  await lea.getByRole("button", { name: `Actions du projet ${name}` }).click();
  await expect(lea.getByRole("button", { name: "Supprimer" })).toBeHidden();
  await lea.getByRole("button", { name: "Quitter le projet" }).click();
  await lea.getByRole("dialog").getByRole("button", { name: "Quitter le projet" }).click();
  await expect(lea.getByRole("link", { name })).toBeHidden();

  // Le propriétaire peut retirer quelqu'un : son écran le lui dit.
  await openTeam(alice);
  await expect(teamDialog(alice).getByRole("listitem")).toHaveCount(2);
  await expect(teamDialog(alice).getByText(email)).toBeVisible();
  await teamDialog(alice).getByRole("button", { name: "Retirer Paul Petit" }).click();
  await teamDialog(alice).getByRole("button", { name: "Oui, retirer" }).click();
  await expect(teamDialog(alice).getByRole("listitem")).toHaveCount(1);
  await expect(paul.getByRole("dialog", { name: "Vous n'avez plus accès à ce projet" })).toBeVisible(soon);
});

test("deux logements aménagés en même temps sont tous les deux gardés", async ({ page: alice, browser }) => {
  await owner(alice);
  const { page: lea } = await join(browser, await invite(alice, "Léa Martin"));
  await isHere(alice, "Léa Martin");
  await enter(alice, "A104");
  await enter(lea, "A105");

  // Chacune son logement. Alice n'a pas encore enregistré quand la version de Léa arrive.
  await send(alice, "Ferme la cuisine");
  await expect(saveBar(alice)).toBeVisible();
  await send(lea, "Ferme la cuisine");
  await saveBar(lea).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(lea)).toContainText("Version 2");
  await expect(banner(alice)).toContainText("Version 2", soon);
  await expect(saveBar(alice)).toBeVisible();
  await saveBar(alice).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(alice)).toContainText("Version 3");
  await expect(saveBar(alice)).toBeHidden();
  await expect(banner(lea)).toContainText("Version 3", soon);

  // Au même instant : la seconde s'ajoute à la première, sans rien demander.
  await alice.route("**/suivi", (route) => route.abort());
  await send(alice, "Peins le séjour en vert");
  await send(lea, "Peins le séjour en bleu");
  await saveBar(lea).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(lea)).toContainText("Version 4");
  await saveBar(alice).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(alice)).toContainText("Version 5");
  await expect(news(alice).filter({ hasText: "les deux changements sont gardés" })).toBeVisible();
  await expect(banner(lea)).toContainText("Version 5", soon);
});

test("le même logement aménagé à deux : rien n'est effacé, et c'est l'utilisateur qui choisit", async ({ page: alice, browser }) => {
  await owner(alice);
  const { page: lea } = await join(browser, await invite(alice, "Léa Martin"));
  await isHere(alice, "Léa Martin");
  await enter(alice, "A104");
  await enter(lea, "A104");
  await expect(news(lea).filter({ hasText: "Alice Durand est aussi sur « Logement A104 »" })).toBeVisible(soon);
  await send(alice, "Ferme la cuisine");
  await expect(saveBar(alice)).toBeVisible();
  await send(lea, "Peins le séjour en bleu");
  await saveBar(lea).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(lea)).toContainText("Version 2");
  await expect(choice(alice)).toContainText("Vous modifiez le logement A104 en même temps", soon);
  await expect(choice(alice)).toContainText("Léa Martin a enregistré la version 2");
  await expect(banner(alice)).toContainText("Version 1");
  await expect(saveBar(alice)).toBeVisible();
  await choice(alice).getByRole("button", { name: "Garder les deux" }).click();
  await expect(choice(alice)).toBeHidden();
  await expect(banner(alice)).toContainText("Scénario B");
  await expect(saveBar(alice)).toBeHidden();
  await goTo(alice, "Scénarios");
  await expect(alice.getByRole("list", { name: "Scénarios à comparer" }).getByRole("listitem", { name: /./ })).toHaveCount(2);
  // Léa n'a pas bougé, et voit le nouveau scénario.
  await expect(banner(lea)).toContainText("Scénario A", soon);
  await expect(banner(lea)).toContainText("Version 2");

  // Et si l'on préfère sa version : la sienne s'affiche, mon brouillon disparaît.
  await send(alice, "Affiche le scénario A");
  await expect(banner(alice)).toContainText("Version 2");
  await expect(alice.getByRole("region", { name: "Intérieur du logement A104" })).toBeVisible();
  await send(alice, "Ferme la cuisine");
  await expect(saveBar(alice)).toBeVisible();
  await send(lea, "Peins le séjour en vert");
  await saveBar(lea).getByRole("button", { name: "Enregistrer" }).click();
  await choice(alice).getByRole("button", { name: "Abandonner la mienne" }).click(soon);
  await expect(banner(alice)).toContainText("Version 3");
  await expect(saveBar(alice)).toBeHidden();
  await expect(choice(alice)).toBeHidden();
});

test("deux consignes ajoutées en même temps sont toutes les deux gardées", async ({ page: alice, browser }) => {
  await owner(alice);
  const { page: lea } = await join(browser, await invite(alice, "Léa Martin"));
  const rules = (page: Page) => screen(page, "Consignes");
  const write = async (page: Page, text: string) => {
    await goTo(page, "Consignes");
    await rules(page).getByRole("button", { name: "Lire un texte ou un PDF" }).click();
    await rules(page).getByRole("textbox").first().fill(text);
    await rules(page).getByRole("button", { name: /^Lire/ }).last().click();
    await rules(page).getByRole("button", { name: /^Reprendre/ }).click();
    await expect(rules(page).getByText("Consignes modifiées")).toBeVisible();
  };
  await write(alice, "Hauteur maximale 15 m.");
  await write(lea, "Espaces verts : 20 % minimum.");
  await rules(lea).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(lea)).toContainText("Version 2");
  await expect(banner(alice)).toContainText("Version 2", soon);
  await expect(rules(alice).getByText("Consignes modifiées")).toBeVisible();
  await rules(alice).getByRole("button", { name: "Enregistrer" }).click();
  await expect(banner(lea)).toContainText("Version 3", soon);
  for (const page of [alice, lea]) {
    await expect(rules(page)).toContainText("Hauteur des bâtiments");
    await expect(rules(page)).toContainText("15 m au plus");
    await expect(rules(page)).toContainText("au moins 20 %");
  }
});

test("invitée, elle confirme d'abord son adresse e-mail : le projet s'ouvre ensuite", async ({ page: alice, browser }) => {
  await owner(alice);
  const name = await alice.getByRole("heading", { level: 1 }).innerText();
  const link = new URL(await invite(alice, "Léa Martin"));
  // Le même site et les mêmes comptes, avec le réglage habituel de Supabase.
  link.port = String(Number(link.port) + 1);
  const lea = await visitor(browser);
  await lea.goto(link.href);
  const email = `${crypto.randomUUID()}@example.com`;
  await lea.getByLabel("Adresse e-mail").fill(email);
  await lea.getByLabel("Choisissez un mot de passe").fill(password);
  await lea.getByRole("button", { name: "Créer mon compte et rejoindre" }).click();
  await expect(lea.getByText(`un e-mail vient d'être envoyé à ${email}`)).toBeVisible();
  const confirmation = await linkSentTo(email);

  await lea.goto(confirmation);
  await expect(lea).toHaveURL(/\/projets\/[0-9a-f-]{36}/);
  await expect(lea.getByRole("heading", { level: 1 })).toHaveText(name);
  await openTeam(alice);
  await expect(teamDialog(alice).getByText("Léa Martin")).toBeVisible();
  await expect(teamDialog(alice).getByText(email)).toBeVisible(soon);
});
