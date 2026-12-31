import { describe, expect, it } from "vitest";
import { roomsOf } from "@/domain/interior";
import { compareMix, shareOfSizes, smallNeeds } from "@/domain/market";
import { computeMetrics } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import { ask, askInside, followInside } from "@/features/landing/engine";
import { DEMONSTRATION, FIRST_IDEAS, INSIDE_PHRASES } from "@/features/landing/phrases";
import { SAMPLE, SAMPLE_UNIT } from "@/features/landing/sample";
import { showcase } from "@/features/landing/showcase";
import { findTowns, townNeeds } from "@/server/market/presentation";
import { loadMarketProfile } from "@/server/market/files";

/** La page de présentation montre de vraies réponses du moteur : chaque phrase écrite d'avance doit rester comprise. */
describe("page de présentation", () => {
  it("joue sa démonstration, phrase après phrase", () => {
    let program = SAMPLE;
    for (const said of DEMONSTRATION) {
      const answer = ask(said, program);
      if (answer.kind !== "proposal") throw new Error(`« ${said} » n'a pas donné de proposition.`);
      program = answer.program;
    }
    const { byTypology } = computeMetrics(program);
    expect([byTypology.T2.count, byTypology.T3.count, program.floorCount]).toEqual([5, 25, 4]);
  });

  it.each(FIRST_IDEAS)("répond à « %s »", (said) => {
    expect(["proposal", "options"]).toContain(ask(said, SAMPLE).kind);
  });

  it("dit ce qu'elle ne comprend pas, et renvoie à l'atelier pour un logement", () => {
    expect(ask("Fais-moi rêver", SAMPLE)).toMatchObject({ kind: "message", text: expect.stringContaining("sans IA") });
    expect(ask("Ferme la cuisine du A102", SAMPLE).kind).toBe("message");
  });

  it.each(INSIDE_PHRASES)("exécute « $said » dans le logement", ({ said, steps, note }) => {
    const { shell, plan } = SAMPLE_UNIT;
    const open = { saved: { shell, plan }, design: SAMPLE.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };
    const answer = steps ? followInside(steps, note!, open) : askInside(said, open, SAMPLE);
    if (answer.kind === "variants") expect(answer.variants.length).toBeGreaterThan(0);
    else expect(answer.kind).toBe("edit");
    // La traduction préparée d'avance s'exécute en entier : aucune phrase n'est laissée de côté.
    if (steps && answer.kind === "edit") expect(answer.text).not.toContain("je ne sais pas");
  });

  it("compare trois implantations et refuse l'étage de trop", async () => {
    const { options, notes, limits } = await showcase();
    expect(options).toHaveLength(3);
    for (const option of options) {
      expect(option.units).toBe(option.program.units.length);
      expect(measureProgram(option.program).site!.area).toBeCloseTo(2500, 0);
    }
    expect(notes.join(" ")).toContain("PLU");
    expect(limits.height).toBeLessThanOrEqual(limits.limit);
    expect(limits.refused).toBeGreaterThan(limits.limit);
  });

  it("montre les ménages et le parc social d'une commune, comme l'analyse de marché", async () => {
    const [town] = (await findTowns("Roubaix"))!;
    const needs = (await townNeeds(town.code))!;
    const profile = (await loadMarketProfile(town.code))!;
    const mix = compareMix(profile.social!, computeMetrics(SAMPLE));
    expect(needs.households).toBeCloseTo(shareOfSizes(profile.households!, 1, 2));
    expect(needs.homes).toBeCloseTo(mix[0].social + mix[1].social);
    expect((await showcase()).france).toEqual(smallNeeds(profile.france));
    // Une donnée absente reste absente, un code inconnu ne donne rien.
    expect(smallNeeds({ households: null, social: null })).toEqual({ households: null, homes: null });
    expect(await townNeeds("../france")).toBeNull();
  });
});
