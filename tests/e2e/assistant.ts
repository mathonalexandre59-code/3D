import { expect, type Page } from "@playwright/test";

/** La demande du test de démonstration obligatoire du cahier des charges. */
export const DEMO_REQUEST =
  "Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.";

export const dataPanel = (page: Page) => page.getByRole("complementary", { name: "Données du projet" });

/** Le détail du bâtiment (chiffres, contrôles, logements, historique) s'ouvre depuis la carte posée sur la maquette. */
export async function openDetails(page: Page) {
  const panel = dataPanel(page);
  const opener = page.getByRole("region", { name: "En bref" }).getByRole("button", { name: "Voir le détail" });
  // Pendant un changement d'écran, la carte peut disparaître entre le regard et le clic.
  await expect(async () => {
    if (!(await panel.isVisible())) await opener.click({ timeout: 2_000 });
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass();
}

/** L'écran « Terrain » replie l'assistant pour laisser la place au plan. */
export async function openAssistant(page: Page) {
  const folded = page.getByRole("button", { name: /^Ouvrir l'assistant/ });
  if (await folded.isVisible()) await folded.click();
}

export async function send(page: Page, text: string) {
  await openAssistant(page);
  await page.getByLabel("Message à l'assistant").fill(text);
  await page.getByRole("button", { name: "Envoyer" }).click();
}

export const proposalBar = (page: Page) => page.getByRole("region", { name: "Aperçu de la proposition" });

/** Attend que la conversation soit enregistrée, avant de quitter ou de recharger la page. */
export const waitForSave = (page: Page) =>
  expect(page.getByRole("log", { name: "Conversation" })).toHaveAttribute("data-saved", "true");

/** Les trois étapes d'un projet, dans la barre du haut, et ce qui est rangé dans « Dossier ». */
const FOLDER = ["Consignes", "Marché", "Plans"] as const;
type ScreenName = "Terrain" | "Bâtiment" | "Scénarios" | (typeof FOLDER)[number];
export async function goTo(page: Page, name: ScreenName) {
  const bar = page.getByRole("navigation", { name: "Écrans du projet" });
  if ((FOLDER as readonly string[]).includes(name)) await bar.getByRole("button", { name: /^Dossier/ }).click();
  await bar.getByRole("button", { name, exact: true }).click();
}
export const screen = (page: Page, name: ScreenName) => page.getByRole("region", { name, exact: true });
/** Une carte par scénario, enregistré ou proposé. */
export const scenarioCards = (page: Page) => page.getByRole("list", { name: "Scénarios à comparer" }).getByRole("listitem", { name: /./ });
/** Déplie le tableau complet de l'écran « Scénarios ». */
export async function compareAll(page: Page) {
  const button = screen(page, "Scénarios").getByRole("button", { name: "Comparer tous les chiffres" });
  if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
}
/** Une ligne du menu « … » d'un scénario ou d'un plan. */
export async function choose(page: Page, menu: string, item: string) {
  await page.getByRole("button", { name: `Actions sur ${menu}` }).click();
  await page.getByRole("group", { name: `Actions sur ${menu}` }).getByRole("button", { name: item, exact: true }).click();
}

/** Un réseau lent : chaque envoi au serveur attend, le temps de faire un autre geste. */
export const slowServer = (page: Page) =>
  page.route("**/projets/**", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });

/** Une ligne du menu « … » d'un projet, dans la liste des projets. */
export async function projectAction(page: Page, project: string, item: "Renommer" | "Télécharger une sauvegarde" | "Supprimer") {
  await page.getByRole("button", { name: `Actions du projet ${project}`, exact: true }).click();
  await page.getByRole("group", { name: `Actions du projet ${project}`, exact: true }).getByRole("button", { name: item, exact: true }).click();
}

/** Un outil du logement : dans la barre de droite, ou dans les onglets quand le panneau est ouvert. */
export async function openTool(page: Page, name: "Meubler" | "Pièces" | "Variantes" | "Analyse") {
  const pattern = new RegExp(`^${name}`);
  const tab = page.getByRole("tab", { name: pattern });
  const tool = page.getByRole("group", { name: "Outils du logement" }).getByRole("button", { name: pattern });
  await tab.or(tool).first().click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await settle(page);
}

/** Le plan change de taille quand un panneau s'ouvre : on attend qu'il ne bouge plus avant d'y viser un point. */
async function settle(page: Page) {
  const drawing = page.getByRole("region", { name: /^Intérieur du logement/ });
  let last = "";
  await expect.poll(async () => {
    const box = JSON.stringify(await drawing.boundingBox());
    const isStill = box === last;
    last = box;
    return isStill;
  }, { intervals: [100] }).toBe(true);
}

/** Création d'un projet : ouvre une rubrique facultative. */
export async function unfold(page: Page, title: RegExp) {
  const button = page.getByRole("button", { name: title });
  if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
}
export const editAreas = (page: Page) => page.getByRole("button", { name: "Modifier les surfaces" }).click();
/** Création d'un projet : passe à l'étape suivante. */
export const nextStep = (page: Page) => page.getByRole("button", { name: /^(?:Continuer|Passer cette étape)$/ }).click();
/** Première étape, puis le terrain laissé vide : on arrive au programme. */
export async function startProject(page: Page, name: string, city = "Ville de test") {
  await page.goto("/projets/nouveau");
  await page.getByLabel("Nom du projet").fill(name);
  await page.getByLabel("Ville").fill(city);
  await nextStep(page);
  await nextStep(page);
}

export async function expectMix(page: Page, mix: Record<string, number>) {
  await openDetails(page);
  for (const [typology, count] of Object.entries(mix)) {
    await expect(dataPanel(page).getByRole("row", { name: new RegExp(`^${typology} ${count} `) })).toBeVisible();
  }
}

/** Même programme que la Résidence Horizon, dans un projet propre à chaque test. */
export async function createHorizonCopy(page: Page) {
  await startProject(page, `Copie ${crypto.randomUUID()}`);
  await page.getByLabel("Nombre de niveaux").fill("3");
  await editAreas(page);
  for (const [type, count, area] of [["T2", "10", "47"], ["T3", "20", "65"], ["T4", "10", "82"]]) {
    await page.getByLabel(`Nombre de ${type}`).fill(count);
    await page.getByLabel(`Surface d'un ${type} en m²`).fill(area);
  }
  await page.getByRole("button", { name: "Créer le projet" }).click();
  await expect(page).toHaveURL(/\/projets\/[0-9a-f-]{36}$/);
  await expectMix(page, { T2: 10, T3: 20, T4: 10 });
}

// ─────────────────────────────── Plans ───────────────────────────────

export const openPlans = (page: Page) => goTo(page, "Plans");
export const plansList = (page: Page) => page.getByRole("list", { name: "Plans du projet" });
export const planView = (page: Page) => page.getByRole("group", { name: /^Plan « / });
export const uploadPlans = (page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) =>
  page.locator('input[type="file"]').setInputFiles(files.length === 1 ? files[0] : files);
/** Attend que le plan soit réellement dessiné. */
export const waitForPlan = (page: Page, name: string) =>
  expect(page.locator('[aria-busy="false"]').getByRole("group", { name: `Plan « ${name} »` })).toBeVisible();

// ─────────────────────────────── Comptes ───────────────────────────────

/** Le lien du dernier e-mail reçu, dans la boîte aux lettres factice de `tests/stack`. */
export async function linkSentTo(email: string): Promise<string> {
  let link: string | undefined;
  await expect(async () => {
    const { messages } = await (await fetch(`http://127.0.0.1:54398/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const { HTML } = await (await fetch(`http://127.0.0.1:54398/api/v1/message/${messages[0].ID}`)).json();
    link = /href="([^"]+)"/.exec(HTML)?.[1].replaceAll("&amp;", "&");
    expect(link).toBeTruthy();
  }).toPass();
  return link!;
}
