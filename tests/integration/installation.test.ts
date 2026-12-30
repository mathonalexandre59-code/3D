import { describe, expect, it } from "vitest";
import { INSTALLATION, missingFiles } from "@/server/installation";
import { anonymous, hasSupabase, newUser } from "./helpers";

describe.skipIf(!hasSupabase)("contrôle de l'installation", () => {
  it("reconnaît une base complète, avec ou sans compte", async () => {
    expect(await missingFiles(anonymous())).toEqual([]);
    expect(await missingFiles(await newUser("Installation"))).toEqual([]);
  });

  it("donne une organisation aux comptes créés avant l'installation", async () => {
    const client = anonymous();
    await client.auth.signInWithPassword({ email: "avant-installation@example.com", password: "un-mot-de-passe-de-test" });
    const { data } = await client.from("memberships").select("role, organizations(name)");
    expect(data).toEqual([{ role: "owner", organizations: { name: "Pionniers" } }]);
  });

  it("nomme les fichiers oubliés, dans l'ordre", async () => {
    const steps = [
      { file: "a.sql", table: "table_inexistante" },
      ...INSTALLATION,
      { file: "y.sql", table: "projects", column: "colonne_inexistante" },
      { file: "z.sql", call: { name: "fonction_inexistante", args: { p: 1 } } },
    ];
    expect(await missingFiles(anonymous(), steps)).toEqual(["a.sql", "y.sql", "z.sql"]);
  });
});
