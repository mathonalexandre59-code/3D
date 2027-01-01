import { expect, test, type Page } from "@playwright/test";
import { DEMO_REQUEST, projectAction, createHorizonCopy, dataPanel, editAreas, expectMix, nextStep, openDetails, proposalBar, send, startProject, waitForSave } from "./assistant";

async function openHorizon(page: Page) {
  await page.goto("/projets");
  await page.getByRole("link", { name: "Résidence Horizon" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Résidence Horizon" })).toBeVisible();
}

/** Les étiquettes des logements, dans la maquette. */
const modelLabels = (page: Page) => page.locator("[data-model-labels]");
/** Un choix du menu « Affichage » de la maquette. */
async function display(page: Page, name: string) {
  await page.getByRole("button", { name: "Affichage", exact: true }).click();
  await page.getByRole("group", { name: "Affichage de la maquette" }).getByRole("button", { name }).click();
}

async function fillBrief(page: Page, name: string) {
  await startProject(page, name);
  await page.getByLabel("Nombre de niveaux").fill("4");
  await page.getByLabel("Nombre de T2").fill("8");
  await page.getByLabel("Nombre de T3").fill("12");
  await editAreas(page);
  await page.getByLabel("Surface d'un T2 en m²").fill("46,5");
}

test("le projet de démonstration affiche les bons chiffres", async ({ page }) => {
  await openHorizon(page);
  // L'essentiel est sur la maquette ; le reste s'ouvre à la demande, et se referme.
  const brief = page.getByRole("region", { name: "En bref" });
  await expect(brief).toContainText(/40 logements/);
  await expect(brief).toContainText(/2\s590 m² habitables, R\+2/);
  await expect(brief.getByRole("list", { name: "Types de logements" })).toContainText(/T2\s*10\s*T3\s*20\s*T4\s*10/);
  const data = dataPanel(page);
  await expect(data).toBeHidden();
  await openDetails(page);
  await expect(brief).toBeHidden();
  await expect(data.getByRole("definition").first()).toHaveText("40");
  await expect(data.getByRole("row", { name: /^T2 10 / })).toBeVisible();
  await expect(data.getByRole("row", { name: /^T3 20 / })).toBeVisible();
  await expect(data.getByRole("row", { name: /^T4 10 / })).toBeVisible();
  await expect(data.getByText("Programme cohérent")).toBeVisible();
  await data.getByRole("button", { name: "Refermer le panneau" }).click();
  await expect(data).toBeHidden();
  await expect(brief).toBeVisible();
});

test("la maquette 3D s'affiche et réagit au clic", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openHorizon(page);
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();

  // En vue de dessus d'un étage, chaque logement porte une étiquette : on clique sous l'une d'elles.
  await page.getByRole("button", { name: "Étudier le niveau R+1" }).click();
  const labels = modelLabels(page).getByText(/^T[1-5]$/);
  await expect(labels).toHaveCount(14);
  await display(page, "Vue de dessus");
  await page.waitForTimeout(1500); // fin du mouvement de caméra
  const box = (await labels.first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const card = page.getByRole("region", { name: /^Logement [AB]1\d\d$/ });
  await expect(card).toContainText("R+1");

  // Cliquer dans le vide ferme la fiche.
  await page.mouse.click(700, 820);
  await expect(card).toBeHidden();
  expect(errors).toEqual([]);
});

test("les vues changent le point de vue, même sans animation", async ({ page }) => {
  await openHorizon(page);
  await page.getByRole("button", { name: "Étudier le niveau R+1" }).click();
  const label = modelLabels(page).getByText(/^T[1-5]$/).first();
  let last = await label.boundingBox();
  for (const name of ["Vue de dessus", "Vue de face", "Vue d'ensemble"]) {
    await display(page, name);
    await expect.poll(async () => JSON.stringify(await label.boundingBox())).not.toBe(JSON.stringify(last));
    last = await label.boundingBox();
  }
});

test("la maquette s'agrandit pour une présentation", async ({ page }) => {
  await openHorizon(page);
  await openDetails(page);
  const assistant = page.getByRole("complementary", { name: "Assistant" });
  await page.getByRole("button", { name: "Agrandir la maquette" }).click();
  await expect(assistant).toBeHidden();
  await expect(dataPanel(page)).toBeHidden();
  await expect.poll(async () => (await page.locator("canvas").boundingBox())?.width).toBe(1440);
  await page.keyboard.press("Escape");
  await expect(assistant).toBeVisible();
  await expect(dataPanel(page)).toBeVisible();
});

test("les niveaux se masquent et s'isolent", async ({ page }) => {
  await openHorizon(page);
  const floors = page.getByRole("group", { name: "Niveaux" });
  await openDetails(page);
  await dataPanel(page).getByRole("button", { name: /^Par niveau/ }).click();
  const hide = dataPanel(page).getByRole("button", { name: "Masquer le niveau R+2" });
  await hide.click();
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  // Étudier un niveau masqué le fait réapparaître.
  await floors.getByRole("button", { name: "Étudier le niveau R+2" }).click();
  await expect(hide).toHaveAttribute("aria-pressed", "false");
  await expect(modelLabels(page).getByText(/^T[1-5]$/)).toHaveCount(13);
  // Sans les meubles, les volumes portent aussi la surface.
  await display(page, "Intérieur des logements");
  await expect(modelLabels(page).getByText(/^T[1-5]\d+ m²$/)).toHaveCount(13);
});

test("un logement se retrouve depuis le tableau, au clavier", async ({ page }) => {
  await openHorizon(page);
  await openDetails(page);
  await page.getByRole("tab", { name: "Logements" }).click();
  const row = page.getByRole("button", { name: /^A203/ });
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Logement A203" })).toContainText("R+2");
});

test("créer, retrouver puis supprimer un projet", async ({ page }) => {
  const name = `Projet ${Date.now()}`;
  await fillBrief(page, name);
  // 8 × 46,5 + 12 × 65 = 1 152 m²
  await expect(page.getByRole("complementary", { name: "Aperçu du programme" })).toContainText(/1\s152 m²/);
  await page.getByRole("button", { name: "Créer le projet" }).click();

  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const url = page.url();
  await page.reload();
  await openDetails(page);
  await expect(page.getByRole("complementary", { name: "Données du projet" })).toContainText(/1\s152 m²/);

  await page.goto("/projets");
  await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText("20 logements");
  await projectAction(page, name, "Supprimer");
  await page.getByRole("button", { name: "Supprimer le projet", exact: true }).click();
  await expect(page.getByText(name)).toHaveCount(0);
  expect((await page.goto(url))!.status()).toBe(404);
});

test("les saisies incorrectes sont expliquées et rien n'est enregistré", async ({ page }) => {
  await page.goto("/projets/nouveau");
  await nextStep(page);
  await expect(page.getByText("Donnez un nom au projet.")).toBeVisible();
  await expect(page.getByLabel("Nom du projet")).toBeFocused();
  // On n'est pas grondé pour une étape que l'on n'a pas encore vue.
  await expect(page.getByText("Ajoutez au moins un logement.")).toBeHidden();
  await startProject(page, "Projet vide");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByText("Ajoutez au moins un logement.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Nombre de T1" })).toBeFocused();

  await fillBrief(page, "Projet invalide");
  await page.getByLabel("Surface d'un T3 en m²").fill("-65");
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page.getByText("La surface doit être supérieure à 0.")).toBeVisible();
  await page.getByLabel("Surface d'un T3 en m²").fill("65");
  await page.getByLabel("Nombre de niveaux").fill("25");
  await expect(page.getByText("Il faut au moins un logement par niveau : 20 pour 25 niveaux.")).toBeVisible();
  await expect(page).toHaveURL(/nouveau$/);
});

test.describe("assistant", () => {
  test("test de démonstration : proposer, accepter, tout mettre à jour, conserver", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await createHorizonCopy(page);
    await page.getByRole("button", { name: "Étudier le niveau R+1" }).click();
    const t2Labels = modelLabels(page).getByText("T2", { exact: true });
    await expect(t2Labels).toHaveCount(4);

    await send(page, DEMO_REQUEST);
    const card = page.getByRole("region", { name: "Proposition de modification" });
    await expect(card).toContainText("5 T2 en moins, 5 T3 en plus");
    await expect(card).toContainText("Toujours 40 logements");
    await expect(card.getByRole("row", { name: /Surface habitable/ })).toContainText(/2\s590 m².*2\s680 m²/);
    // Aperçu : la maquette et les chiffres montrent la proposition, et le disent.
    await expect(proposalBar(page)).toContainText(/Logements : \d+ modifiés/);
    await expect(dataPanel(page)).toContainText("Chiffres de la proposition. Rien n'est encore enregistré.");
    await expectMix(page, { T2: 5, T3: 25, T4: 10 });
    await expect(t2Labels).toHaveCount(2);
    // On revient d'un clic au programme actuel, qui n'a pas changé.
    await proposalBar(page).getByRole("button", { name: "Actuel" }).click();
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
    await expect(t2Labels).toHaveCount(4);
    await expect(page.getByRole("banner")).toContainText("Version 1");

    await card.getByRole("button", { name: "Accepter" }).click();
    await expect(card).toContainText("version 2 enregistrée");
    await expect(proposalBar(page)).toBeHidden();
    await expectMix(page, { T2: 5, T3: 25, T4: 10 });
    await expect(dataPanel(page).getByRole("definition").first()).toHaveText("40");
    await expect(dataPanel(page)).toContainText(/2\s680 m²/);
    await expect(page.getByRole("banner")).toContainText("Version 2");
    // La maquette suit : 5 T2 sur 3 niveaux, donc 1 ou 2 au R+1.
    await expect(t2Labels).toHaveCount(2);

    // Annuler : tout revient, sans rien effacer. Rétablir : tout est là.
    await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 1");
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
    await expect(t2Labels).toHaveCount(4);
    await expect(card).toContainText("puis annulée");
    await page.reload();
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
    await page.getByRole("button", { name: "Rétablir la modification annulée" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 2");

    await page.reload();
    await expectMix(page, { T2: 5, T3: 25, T4: 10 });
    expect(errors).toEqual([]);
  });

  test("une proposition non validée ne change rien, même après rechargement", async ({ page }) => {
    await createHorizonCopy(page);
    const log = page.getByRole("log", { name: "Conversation" });
    await send(page, "Ajoute 3 T4");
    await expectMix(page, { T2: 10, T3: 20, T4: 13 });
    await waitForSave(page);
    await page.reload();
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
    // La conversation est conservée et la proposition peut toujours être acceptée.
    await expect(log).toContainText("Ajoute 3 T4");
    await proposalBar(page).getByRole("button", { name: "Proposition" }).click();
    await expectMix(page, { T2: 10, T3: 20, T4: 13 });
    await log.getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 2");

    // Par le bouton « Précédent » du navigateur aussi, l'écran est à jour.
    await expect(log).toContainText("version 2 enregistrée");
    await waitForSave(page);
    await page.getByRole("link", { name: "Retour aux projets" }).click();
    await expect(page.getByRole("heading", { name: "Projets", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("banner")).toContainText("Version 2");
    await expect(log).toContainText("version 2 enregistrée");

    await page.getByRole("button", { name: "Effacer la conversation" }).click();
    await page.getByRole("button", { name: "Effacer", exact: true }).click();
    await waitForSave(page);
    await page.reload();
    await expect(page.getByRole("banner")).toContainText("Version 2");
    await expect(log).not.toContainText("Ajoute 3 T4");
  });

  /** Deux modifications acceptées : le projet compte alors trois versions. */
  async function makeThreeVersions(page: Page) {
    await createHorizonCopy(page);
    const log = page.getByRole("log", { name: "Conversation" });
    for (const [i, text] of ["Remplace 5 T2 par 5 T3", "Ajoute 3 T4"].entries()) {
      await send(page, text);
      await log.getByRole("button", { name: "Accepter" }).click();
      await expect(log).toContainText(`version ${i + 2} enregistrée`);
    }
    return {
      log,
      versions: page.getByRole("list", { name: "Versions du programme" }).getByRole("button"),
      bar: page.getByRole("region", { name: "Version consultée" }),
    };
  }

  test("une ancienne version se consulte et se compare sans rien changer", async ({ page }) => {
    const { log, versions, bar } = await makeThreeVersions(page);
    await waitForSave(page);
    await page.reload(); // Les anciennes versions seront relues depuis le serveur.

    await openDetails(page);
    await page.getByRole("tab", { name: "Historique" }).click();
    await expect(versions).toHaveCount(3);
    await expect(versions.first()).toContainText(/Version 3.*Actuelle.*3 T4 en plus.*Ajoute 3 T4/);
    await versions.last().click();
    await expect(bar).toContainText("Version 1");
    await page.getByRole("tab", { name: "Synthèse" }).click();
    await expect(dataPanel(page)).toContainText("Chiffres de la version 1. La version actuelle est la 3.");
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
    await expect(page.getByRole("banner")).toContainText("Version 3");
    await bar.getByRole("button", { name: "Fermer la consultation" }).click();
    await expectMix(page, { T2: 5, T3: 25, T4: 13 });

    await send(page, "Compare les versions 1 et 3");
    const table = log.getByRole("table", { name: "Version 1 et Version 3" });
    await expect(table.getByRole("row", { name: /^T2/ })).toContainText(/10.*5/);
  });

  test("annuler par une phrase, repartir de là, puis revenir à une version lointaine", async ({ page }) => {
    const { log, versions, bar } = await makeThreeVersions(page);
    // Annuler par la conversation reste une proposition à valider.
    await send(page, "Annule la dernière modification");
    const card = log.getByRole("region", { name: "Proposition de modification" }).last();
    await expect(card).toContainText("Retour à la version 2");
    await expectMix(page, { T2: 5, T3: 25, T4: 10 });
    await expect(page.getByRole("banner")).toContainText("Version 3");
    await card.getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 2");

    // Une nouvelle modification part d'ici. La version 3, annulée, reste dans l'historique.
    await send(page, "Ajoute un T5");
    await log.getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 4");
    await openDetails(page);
    await page.getByRole("tab", { name: "Historique" }).click();
    await expect(versions.nth(1)).toContainText(/Version 3.*Annulée/);

    // Revenir à une version lointaine en crée une nouvelle.
    await versions.last().click();
    await bar.getByRole("button", { name: "Revenir à cette version" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 5");
    await expect(versions.first()).toContainText("Retour à la version 1");
    await page.reload();
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  });

  test("« annule » écarte d'abord la proposition en attente", async ({ page }) => {
    await createHorizonCopy(page);
    await send(page, "Ajoute 3 T4");
    await expect(proposalBar(page)).toBeVisible();
    await send(page, "Annule");
    await expect(page.getByRole("log")).toContainText("La proposition en attente est écartée");
    await expect(proposalBar(page)).toBeHidden();
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
    await send(page, "Annule");
    await expect(page.getByRole("log")).toContainText("Il n'y a rien à annuler");
  });

  test("refuser ne change rien, modifier reprend la demande", async ({ page }) => {
    await createHorizonCopy(page);
    await send(page, "Ajoute 3 T4");
    const cards = page.getByRole("region", { name: "Proposition de modification" });
    await cards.getByRole("button", { name: "Refuser" }).click();
    await expect(cards).toContainText("Refusée, rien n'a changé");

    await send(page, "Ajoute 2 T4");
    await cards.last().getByRole("button", { name: "Modifier" }).click();
    const input = page.getByLabel("Message à l'assistant");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Ajoute 2 T4");
    await send(page, "Ajoute 1 T4");
    await expect(cards.nth(1)).toContainText("Non appliquée");
    await cards.last().getByRole("button", { name: "Accepter" }).click();
    await expectMix(page, { T2: 10, T3: 20, T4: 11 });
  });

  test("tout se décide aussi par écrit, et s'annule depuis la carte", async ({ page }) => {
    await createHorizonCopy(page);
    const card = page.getByRole("region", { name: "Proposition de modification" });
    await send(page, "Ajoute 3 T4");
    await expect(card).toContainText("3 T4 en plus");
    await send(page, "Oui, j'accepte");
    await expect(page.getByRole("banner")).toContainText("Version 2");
    await expectMix(page, { T2: 10, T3: 20, T4: 13 });
    await card.getByRole("button", { name: "Annuler cette modification" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 1");
    await expect(card).toContainText("puis annulée");
    await expect(card.getByRole("button", { name: "Annuler cette modification" })).toHaveCount(0);
    await expectMix(page, { T2: 10, T3: 20, T4: 10 });
  });

  test("un prix donné par l'utilisateur chiffre le programme", async ({ page }) => {
    await createHorizonCopy(page);
    await dataPanel(page).getByRole("button", { name: /^Budget et parties communes/ }).click();
    await expect(dataPanel(page)).toContainText("Montant estimatifNon renseigné");
    await send(page, "Le prix est de 3 200 € par m²");
    await page.getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 2");
    // 2 590 m² × 3 200 €
    await expect(dataPanel(page)).toContainText(/Montant estimatif8\s288\s000\s€/);
  });

  test("les questions et les demandes impossibles reçoivent une explication", async ({ page }) => {
    await createHorizonCopy(page);
    const log = page.getByRole("log", { name: "Conversation" });
    await send(page, "Quelle est la surface habitable totale ?");
    await expect(log).toContainText(/2\s590\sm²/);
    await send(page, "Retire 12 T2");
    await expect(log).toContainText("le programme n'en compte que 10");
    await send(page, "Je veux davantage de logements familiaux");
    await log.getByRole("button", { name: "Remplace 5 T2 par 5 T4" }).click();
    await expect(log.getByRole("region")).toContainText("5 T2 en moins, 5 T4 en plus");
  });

  test("l'IA prend le relais quand les règles ne suffisent pas", async ({ page }) => {
    await createHorizonCopy(page);
    const log = page.getByRole("log", { name: "Conversation" });
    await send(page, "Rends le programme un peu plus familial");
    await expect(log.getByRole("region")).toContainText("5 des 10 T2 deviennent des T3");
    await expect(log).toContainText("Demande interprétée par l'IA");
    await log.getByRole("button", { name: "Accepter" }).click();
    await expectMix(page, { T2: 5, T3: 25, T4: 10 });

    await send(page, "Simule une panne");
    await expect(log).toContainText("L'IA ne répond pas pour le moment");
    await page.goto("/parametres");
    await expect(page.getByRole("main")).toContainText(/Ce mois-ci : \d+ demandes? à l'IA, pour 0,\d+/);
  });

  test("une longue conversation montre toujours la dernière réponse", async ({ page }) => {
    await createHorizonCopy(page);
    const log = page.getByRole("log", { name: "Conversation" });
    // La conversation garde 60 messages : au-delà, les plus anciens laissent la place.
    for (let i = 0; i < 31; i++) {
      await send(page, "Combien de T3 ?");
      await expect(page.getByRole("button", { name: "Envoyer" })).toBeVisible();
    }
    await expect(log.locator(":scope > *")).toHaveCount(60);
    await send(page, "Combien de T4 ?");
    await expect(log.locator(":scope > *").last()).toContainText("T4");
    await expect(log.locator(":scope > *").last()).toBeInViewport({ ratio: 0.95 });
  });

  test("une modification faite ailleurs entre-temps n'est jamais écrasée", async ({ page, context }) => {
    await createHorizonCopy(page);
    await send(page, "Ajoute 3 T4");
    const colleague = await context.newPage();
    await colleague.goto(page.url());
    await send(colleague, "Ajoute 1 T2");
    await colleague.getByRole("button", { name: "Accepter" }).click();
    await expectMix(colleague, { T2: 11, T3: 20, T4: 10 });

    await page.getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByRole("log")).toContainText("Une autre fenêtre a enregistré la version 2");
    await expect(page.getByRole("banner")).toContainText("Version 2");
    // La demande, recalculée sur cette version, attend une nouvelle décision.
    await expect(page.getByRole("log")).toContainText("Voici votre demande recalculée");
    await page.getByRole("button", { name: "Accepter" }).click();
    await expect(page.getByRole("banner")).toContainText("Version 3");
    await expectMix(page, { T2: 11, T3: 20, T4: 13 });
    // Annuler ne peut pas non plus effacer le travail d'un collègue sans le montrer.
    await colleague.getByRole("button", { name: "Annuler la dernière modification" }).click();
    await expect(colleague.getByRole("log")).toContainText("Rien n'a été annulé");
    await expectMix(colleague, { T2: 11, T3: 20, T4: 13 });
    await colleague.getByRole("button", { name: "Annuler la dernière modification" }).click();
    await expectMix(colleague, { T2: 11, T3: 20, T4: 10 });
  });
});
