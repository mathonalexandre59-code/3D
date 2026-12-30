import { readFileSync, readdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { INSTALLATION, linkedProject, missingFiles } from "@/server/installation";
import { installationScript } from "../../scripts/build-installation.mjs";

it("contrôle chaque fichier SQL du projet", () => {
  expect(INSTALLATION.map((step) => step.file)).toEqual(readdirSync("supabase/migrations").sort());
});

it("l'installation complète est à jour (sinon : npm run db:installation)", () => {
  expect(readFileSync("supabase/installation.sql", "utf8")).toBe(installationScript());
});

it("désigne le projet Supabase relié au site", () => {
  expect(linkedProject("https://abcdefghij.supabase.co")).toEqual({
    id: "abcdefghij",
    sqlEditor: "https://supabase.com/dashboard/project/abcdefghij/sql/new",
  });
  expect(linkedProject("http://127.0.0.1:54399")).toBeNull();
  expect(linkedProject("https://base.exemple.fr")).toBeNull();
});

it("n'affirme rien quand la base ne répond pas", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetch = async () => new Response("Indisponible", { status: 503 });
  expect(await missingFiles(createClient("http://base.test", "cle", { global: { fetch } }))).toBeNull();
});
