import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";
import { patience } from "./tests/e2e/patience";

/**
 * Tests de bout en bout : un vrai navigateur utilise l'application compilée.
 *  - projet « local » : stockage en fichiers, sans compte ;
 *  - projet « supabase » : comptes et base réelle, si SUPABASE_URL est défini
 *    (voir `npm run test:e2e:supabase`).
 */
const withSupabase = Boolean(process.env.SUPABASE_URL);
const port = withSupabase ? 3202 : 3201;
/** Faux serveur OpenAI : les tests ne coûtent rien et n'appellent aucun service extérieur. */
const openAiPort = port + 90;
/** Faux cadastre, faux PLU et faux risques : un quartier inventé. */
const landPort = port + 80;
const preinstalled = "/opt/pw-browsers/chromium";

const server = (command: string, port: number, path = "", env: Record<string, string> = {}) => ({
  command,
  url: `http://127.0.0.1:${port}${path}`,
  reuseExistingServer: false,
  env,
});
const application = (port: number, env: Record<string, string> = {}) =>
  server(`node node_modules/next/dist/bin/next start -p ${port}`, port, "/connexion", {
    ARCHI_STORAGE: "local",
    ARCHI_DATA_DIR: path.join(tmpdir(), `archi-e2e-${process.pid}`),
    OPENAI_API_KEY: "cle-de-test",
    OPENAI_BASE_URL: `http://127.0.0.1:${openAiPort}/v1`,
    LAND_MAPS_URL: `http://127.0.0.1:${landPort}`,
    LAND_RISKS_URL: `http://127.0.0.1:${landPort}`,
    ...env,
  });

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: `test-results/${withSupabase ? "supabase" : "local"}`,
  testMatch: withSupabase ? ["supabase.spec.ts", "team.spec.ts"] : ["landing.spec.ts", "local.spec.ts", "conversation.spec.ts", "ground.spec.ts", "land.spec.ts", "interior.spec.ts", "survey.spec.ts", "design.spec.ts", "scenarios.spec.ts", "documents.spec.ts", "demonstration.spec.ts", "market.spec.ts", "export.spec.ts", "projects.spec.ts"],
  fullyParallel: true,
  workers: 3,
  timeout: 40_000 * patience,
  expect: { timeout: 10_000 * patience },
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: "fr-FR",
    viewport: { width: 1440, height: 900 },
    // Réglage « réduire les animations » : sans carte graphique, chaque mouvement de caméra
    // prend plusieurs secondes. Le test de la maquette 3D, lui, garde l'animation.
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: {
      ...(existsSync(preinstalled) && { executablePath: preinstalled }),
      // Sans langue définie, Chromium remplace les noms de fichiers accentués par « download ».
      env: { ...process.env, LC_ALL: "C.UTF-8" } as Record<string, string>,
    },
  },
  webServer: [
    server(`node tests/fake-openai.mjs ${openAiPort}`, openAiPort),
    server(`node tests/fake-land.mjs ${landPort}`, landPort),
    application(port),
    // La même base, avec le réglage habituel de Supabase : une adresse e-mail est à confirmer (`auth-strict`).
    ...(withSupabase ? [application(port + 1, { SUPABASE_URL: process.env.SUPABASE_URL!.replace("54399", "54397") })] : []),
  ],
});
