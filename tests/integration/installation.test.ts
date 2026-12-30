import { describe, expect, it } from "vitest";
import { INSTALLATION, missingFiles } from "@/server/installation";
import { anonymous, hasSupabase, newUser } from "./helpers";

describe.skipIf(!hasSupabase)("contrôle de l'installation", () => {
  it("reconnaît une base complète, avec ou sans compte", async () => {
    expect(await missingFiles(anonymous())).toEqual([]);
    expect(await missingFiles(await newUser("Installation"))).toEqual([]);
  });

  it("nomme les fichiers oubliés, dans l'ordre", async () => {
    const steps = [
      { file: "a.sql", table: "table_inexistante" },
      ...INSTALLATION,
      { file: "z.sql", call: { name: "fonction_inexistante", args: { p: 1 } } },
    ];
    expect(await missingFiles(anonymous(), steps)).toEqual(["a.sql", "z.sql"]);
  });
});
