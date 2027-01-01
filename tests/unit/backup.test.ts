import { describe, expect, it } from "vitest";
import { HORIZON_BRIEF, MemoryScenarioStore, backupFileName, newScenarioRecord, programFromBrief, readBackup, restoredName, scenarioService, toBackup, writeBackup, type BackupProject, type Scenario } from "@/domain/projects";

const programs = [1, 2, 3].map((n) => programFromBrief({ ...HORIZON_BRIEF, mix: { ...HORIZON_BRIEF.mix, T3: 10 * n } }));
const scenarios = ["Base", "Scénario B", "Plus dense"].map((name, i): Scenario => ({
  id: crypto.randomUUID(), name, isMain: i === 1,
  revision: { id: crypto.randomUUID(), number: 4, parentId: null, summary: "x", prompt: null, createdAt: "2027-01-01T00:00:00Z", authorId: null, program: programs[i] },
}));
const project = toBackup({ name: "Les Tilleuls", city: "Roubaix", communeCode: "59512", brief: "Un brief « avec » des \"guillemets\"." }, scenarios);
const written = async (projects: unknown[]) => {
  let text = "";
  for await (const part of writeBackup(projects as BackupProject[], "2027-01-31T10:00:00.000Z")) text += part;
  return text;
};
const reading = (text: string) => {
  const result = readBackup(text);
  if (!result.ok) throw new Error(result.message);
  return result;
};

describe("sauvegarde d'un projet", () => {
  it("se relit à l'identique", async () => {
    expect(reading(await written([project, project]))).toEqual({ ok: true, projects: [project, project], damaged: 0 });
  });

  it("ne contient ni historique, ni conversation, ni identifiant de projet", async () => {
    expect(Object.keys(project)).toEqual(["name", "city", "communeCode", "brief", "scenarios"]);
    const text = await written([project]);
    for (const { id, revision } of scenarios) expect(text).not.toMatch(new RegExp(`${id}|${revision.id}`));
  });

  it("refuse clairement un fichier coupé, étranger ou trop récent", async () => {
    const text = await written([project]);
    expect(readBackup(text.slice(0, -20))).toMatchObject({ ok: false, message: expect.stringContaining("incomplet") });
    expect(readBackup("bonjour")).toMatchObject({ ok: false });
    expect(readBackup('{"projects":[1]}')).toMatchObject({ ok: false, message: expect.stringContaining("n'est pas une sauvegarde") });
    expect(readBackup(text.replace('"format":1', '"format":2'))).toMatchObject({ ok: false, message: expect.stringContaining("plus récente") });
    expect(readBackup(await written([]))).toMatchObject({ ok: false });
  });

  it("garde les projets lisibles et compte les autres", async () => {
    const broken = { ...project, scenarios: [{ ...project.scenarios[0], program: { ...project.scenarios[0].program, floorCount: -1 } }] };
    expect(reading(await written([broken, project]))).toMatchObject({ projects: [project], damaged: 1 });
    expect(readBackup(await written([broken]))).toMatchObject({ ok: false, message: expect.stringContaining("abîmés") });
  });

  it("donne un nom de fichier simple et un nom de projet libre", () => {
    expect(backupFileName("RÉSIDENCE « L'Été »", "2027-01-31T10:00:00Z")).toBe("sauvegarde-residence-l-ete-2027-01-31.json");
    expect(backupFileName(null, "2027-01-31T10:00:00Z")).toBe("sauvegarde-projets-2027-01-31.json");
    expect(restoredName("A", ["B"])).toBe("A");
    expect(restoredName("A", ["A"])).toBe("A (restauré)");
    expect(restoredName("A", ["A", "A (restauré)"])).toBe("A (restauré 2)");
    expect(restoredName("x".repeat(120), ["x".repeat(120)])).toHaveLength(120);
  });

  it("remet les scénarios, dans l'ordre, avec le même principal", async () => {
    const first = { id: crypto.randomUUID(), name: "Scénario A", summary: "Création du projet", prompt: null, program: programs[0] };
    const store = new MemoryScenarioStore([newScenarioRecord(first, { isMain: true, revisionId: crypto.randomUUID(), now: "2027-01-31T10:00:00Z" })]);
    const result = await scenarioService(store, crypto.randomUUID()).restore(project.scenarios);
    if (result.status === "error") throw new Error(result.message);
    expect(result.scenarios.map(({ name, isMain, revision }) => ({ name, isMain, program: revision.program }))).toEqual(project.scenarios);
    expect(result.scenarios.every((s) => s.revision.number === 1)).toBe(true);
  });
});
