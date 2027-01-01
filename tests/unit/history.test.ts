import { describe, expect, it } from "vitest";
import {
  interpretLocally,
  parseEntries,
  recentEntries,
  reconcileEntries,
  replyTo,
  replyToHistory,
  type Entry,
  type HistoryCommand,
} from "@/domain/assistant";
import { applyChange, describeUnitChanges, unitChanges } from "@/domain/changes";
import type { Program } from "@/domain/program";
import {
  HORIZON_BRIEF,
  actionTo,
  activeRevisionIds,
  programAfter,
  programFromBrief,
  redoTarget,
  toInfo,
  undoTarget,
  type ProgramRevision,
} from "@/domain/projects";

const horizon = programFromBrief(HORIZON_BRIEF);
const DEMO =
  "Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.";

function change(program: Program, text: string): Program {
  const interpretation = interpretLocally(text, program);
  if (interpretation?.kind !== "change") throw new Error(text);
  const result = applyChange(program, interpretation.request);
  if (!result.ok) throw new Error(result.message);
  return result.program;
}
const version = (number: number, parent: ProgramRevision | null, summary: string, program: Program): ProgramRevision => ({
  id: crypto.randomUUID(),
  number,
  parentId: parent?.id ?? null,
  summary,
  prompt: null,
  createdAt: "2026-12-30T10:00:00.000Z",
  authorId: null,
  program,
});

/** v1 ── v2 ── v3, puis retour à v2 et nouvelle modification : v4. */
const v1 = version(1, null, "Création du projet", horizon);
const v2 = version(2, v1, "5 T2 en moins, 5 T3 en plus", change(horizon, DEMO));
const v3 = version(3, v2, "3 T4 en plus", change(v2.program, "Ajoute 3 T4"));
const v4 = version(4, v2, "1 T5 en plus", change(v2.program, "Ajoute 1 T5"));
const all = [v4, v3, v2, v1];
const load = async (id: string) => all.find((v) => v.id === id) ?? null;
const contextFor = (current: ProgramRevision, versions = all) => ({ current, history: versions.map(toInfo), load });

describe("annuler et rétablir", () => {
  const history = all.map(toInfo);
  it("annule vers la version d'origine, pas vers le numéro précédent", () => {
    expect(undoTarget(history, v4)?.number).toBe(2);
    expect(undoTarget(history, v2)?.number).toBe(1);
    expect(undoTarget(history, v1)).toBeNull();
  });
  it("rétablit la modification la plus récente", () => {
    expect(redoTarget(history, v2)?.number).toBe(4);
    expect(redoTarget(history, v1)?.number).toBe(2);
    expect(redoTarget(history, v4)).toBeNull();
  });
  it("distingue les versions annulées", () => {
    const active = activeRevisionIds(history, v4);
    expect(all.filter((v) => active.has(v.id)).map((v) => v.number)).toEqual([4, 2, 1]);
  });
  it("ne recopie une version que si elle n'est pas voisine", async () => {
    expect(actionTo(v2, v4)).toEqual({ type: "move", revisionId: v2.id });
    expect(actionTo(v4, v2)).toEqual({ type: "move", revisionId: v4.id });
    expect(actionTo(v1, v4)).toEqual({ type: "restore", revisionId: v1.id });
    expect(await programAfter(actionTo(v1, v4), v4, load)).toEqual({ ok: true, program: horizon, summary: "Retour à la version 1" });
    const missing = { type: "restore" as const, revisionId: crypto.randomUUID() };
    expect(await programAfter(missing, v4, load)).toMatchObject({ ok: false });
  });
});

describe("logements modifiés", () => {
  it("retrouve chaque logement d'une version à l'autre", () => {
    const changes = unitChanges(v1.program, v2.program);
    expect(changes.added).toEqual([]);
    expect(changes.removed).toEqual([]);
    expect(changes.changed.length).toBeGreaterThanOrEqual(5);
    expect(describeUnitChanges(changes)).toMatch(/^\d+ modifiés/);
  });
  it("compte les ajouts, les retraits et les déplacements", () => {
    expect(describeUnitChanges(unitChanges(v2.program, v3.program))).toBe("3 ajoutés");
    expect(describeUnitChanges(unitChanges(v3.program, v2.program))).toBe("3 retirés");
    const units = horizon.units.map((u, i) => (i === 0 ? { ...u, floor: 2 } : i === 1 ? { ...u, area: 50 } : u));
    expect(describeUnitChanges(unitChanges(horizon, { ...horizon, units }))).toBe("1 modifié, 1 déplacé");
    expect(describeUnitChanges(unitChanges(horizon, horizon))).toBeNull();
  });
});

describe("demandes sur l'historique, sans IA", () => {
  it.each<[string, HistoryCommand["action"], number[]]>([
    ["Annule la dernière modification", "undo", []],
    ["Annule", "undo", []],
    ["Peux-tu annuler ça, s'il te plaît ?", "undo", []],
    ["Reviens en arrière", "undo", []],
    ["Reviens à la version précédente", "undo", []],
    ["Rétablis la version d'avant", "undo", []],
    ["Rétablis la modification annulée", "redo", []],
    ["Refais-le", "redo", []],
    ["Reviens à la version 2", "restore", [2]],
    ["Je voudrais revenir à la version 12.", "restore", [12]],
    ["Restaure la v3", "restore", [3]],
    ["Reviens au programme initial", "restore", [1]],
    ["Reviens à la première version", "restore", [1]],
    ["Compare les deux dernières versions.", "compare", []],
    ["Compare les 2 dernières versions", "compare", []],
    ["Compare avec la version précédente", "compare", []],
    ["Qu'est-ce qui a changé ?", "compare", []],
    ["Compare avec la version 1", "compare", [1]],
    ["Compare la version 1 et la version actuelle", "compare", [1]],
    ["Compare les versions 1 et 3", "compare", [1, 3]],
    ["Quelles sont les différences entre la version initiale et la version 4 ?", "compare", [1, 4]],
    ["Montre-moi l'historique", "list", []],
    ["Quelles sont les versions ?", "list", []],
  ])("%s", (text, action, versions) =>
    expect(interpretLocally(text, horizon)).toEqual({ kind: "history", action, versions }),
  );

  it.each(["Annule tout", "Annule les 2 dernières modifications", "Annule et ajoute 3 T4", "Compare la version de Paul", "Reviens à la version de mardi"])(
    "demande une précision : %s",
    (text) => {
      const result = interpretLocally(text, horizon);
      expect(result?.kind).toBe("clarify");
      // Chaque piste proposée est elle-même comprise.
      for (const s of result?.kind === "clarify" ? result.suggestions : []) {
        expect(interpretLocally(s, horizon)?.kind).toBe("history");
      }
    },
  );
});

describe("réponses sur l'historique", () => {
  const ask = (text: string, current: ProgramRevision, versions?: ProgramRevision[]) => {
    const command = interpretLocally(text, current.program);
    if (command?.kind !== "history") throw new Error(text);
    return replyToHistory(command, contextFor(current, versions));
  };

  it("propose l'annulation avec ses effets, sans rien appliquer", async () => {
    const reply = await ask("Annule la dernière modification", v2);
    if (reply.kind !== "proposal") throw new Error(reply.kind);
    expect(reply.proposal).toMatchObject({
      action: { type: "move", revisionId: v1.id },
      summary: "Retour à la version 1",
      keptTotal: 40,
    });
    expect(reply.proposal.rows.slice(0, 2).map((r) => [r.key, r.before, r.after])).toEqual([["T2", 5, 10], ["T3", 25, 20]]);
    expect(reply.proposal.notes[0]).toContain("5 T2 en moins, 5 T3 en plus");
  });

  it("propose de rétablir ou de revenir plus loin", async () => {
    expect(await ask("Rétablis la modification", v2)).toMatchObject({ proposal: { action: { type: "move", revisionId: v4.id } } });
    expect(await ask("Reviens à la version 1", v4)).toMatchObject({ proposal: { action: { type: "restore", revisionId: v1.id } } });
  });

  it.each<[string, ProgramRevision, string]>([
    ["Annule", v1, "rien à annuler"],
    ["Rétablis", v4, "aucune modification annulée"],
    ["Reviens à la version 9", v4, "La version 9 n'existe pas"],
    ["Reviens à la version 4", v4, "déjà sur la version 4"],
    ["Compare avec la version 4", v4, "deux versions différentes"],
    ["Montre l'historique", v4, "Version 4 (actuelle) : 1 T5 en plus"],
  ])("explique : %s", async (text, current, expected) => {
    expect(await ask(text, current)).toMatchObject({ kind: "message", text: expect.stringContaining(expected) });
  });

  it("compare des versions, la plus ancienne d'abord", async () => {
    const expected = { kind: "message", table: { before: "Version 1", after: "Version 2" } };
    const reply = await ask("Compare les deux dernières versions", v2, [v2, v1]);
    expect(reply).toMatchObject(expected);
    if (reply.kind === "message") expect(reply.text).toBe("De la version 1 à la version 2 : 5 T2 en moins, 5 T3 en plus.");
    // Après une annulation, la version annulée reste comparable.
    expect(await ask("Compare les deux dernières versions", v1, [v2, v1])).toMatchObject(expected);
    expect(await ask("Compare les versions 3 et 1", v4)).toMatchObject({ table: { before: "Version 1", after: "Version 3" } });
    expect(await ask("Compare les deux dernières versions", v1, [v1])).toMatchObject({ text: expect.stringContaining("qu'une seule version") });
  });

  it("dit quand deux versions sont identiques", async () => {
    const copy = version(5, v4, "Retour à la version 1", v1.program);
    const reply = await replyToHistory(
      { kind: "history", action: "compare", versions: [1] },
      { ...contextFor(copy, [copy, ...all]), load: async (id) => [copy, ...all].find((v) => v.id === id) ?? null },
    );
    expect(reply).toMatchObject({ text: "Les versions 1 et 5 contiennent le même programme.", table: null });
  });
});

describe("conversation enregistrée", () => {
  const interpretation = interpretLocally(DEMO, horizon);
  if (interpretation?.kind !== "change") throw new Error();
  const reply = replyTo(interpretation, horizon);
  if (reply.kind !== "proposal") throw new Error();
  const entry = (id: number): Entry => ({
    id, ...reply, prompt: DEMO, scenarioId: null, baseRevisionId: v1.id, status: "pending", saved: null, savedAs: null, byAi: false,
  });

  it("se relit à l'identique et ignore ce qui est illisible", () => {
    const entries: Entry[] = [{ id: 0, kind: "user", text: DEMO }, entry(1)];
    const stored = JSON.parse(JSON.stringify(entries));
    expect(parseEntries(stored)).toEqual(entries);
    expect(parseEntries([...stored, { id: 2, kind: "ancien format" }, null])).toEqual(entries);
    expect(parseEntries(undefined)).toEqual([]);
    // Une instruction trafiquée n'est pas relue.
    expect(parseEntries([{ ...stored[1], proposal: { ...stored[1].proposal, action: { type: "drop" } } }])).toEqual([]);
  });

  it("ne garde que les échanges récents, sous la limite de la base", () => {
    expect(recentEntries(Array.from({ length: 100 }, (_, id) => entry(id))).map((e) => e.id)).toEqual(
      Array.from({ length: 60 }, (_, i) => i + 40),
    );
    const long = Array.from({ length: 60 }, (_, id): Entry => ({
      id, kind: "message", text: "é".repeat(9000), suggestions: [], table: null, byAi: false,
    }));
    const kept = recentEntries(long);
    expect(kept.at(-1)?.id).toBe(59);
    expect(kept.length).toBeGreaterThan(5);
    expect(Buffer.byteLength(JSON.stringify(kept, null, 1))).toBeLessThan(300_000);
  });

  it("une modification de plan non enregistrée ne survit pas à la fermeture de la page", () => {
    const edit = (status: "draft" | "saved" | "undone") => ({
      kind: "edit" as const, id: 1, key: crypto.randomUUID(), unit: "A001", text: "Murs en lin.", rows: [], alerts: [], finishes: true, suggestions: [], status, byAi: false,
    });
    expect(reconcileEntries([edit("draft"), edit("saved"), edit("undone")], []).map((e) => "status" in e && e.status)).toEqual(["lost", "saved", "undone"]);
  });

  it("retrouve une acceptation que la conversation n'avait pas notée", () => {
    const saved = { ...toInfo(v2), prompt: DEMO };
    expect(reconcileEntries([entry(0)], [saved, toInfo(v1)])).toMatchObject([{ status: "accepted", saved: { number: 2 } }]);
    expect(reconcileEntries([entry(0)], [toInfo(v2), toInfo(v1)])).toMatchObject([{ status: "pending" }]);
  });
});
