import { describe, expect, it } from "vitest";
import { frameAt, mergeParcels, publicSides, type LonLat } from "@/domain/land";
import { buildableRegions, envelopeOf } from "@/domain/changes";
import { cutOut, labelPoint, insidePolygon, newSite, overlap, polygonArea, rectangle, regionsArea, siteEdges, distanceToEdge, simplify, unite, type SitePoint } from "@/domain/site";
import type { Requirement, Subject } from "@/domain/requirements";

const square = (x: number, y: number, w: number, d: number): SitePoint[] => rectangle(w, d).map((p) => ({ x: p.x + x, y: p.y + y }));
const rule = (subject: Subject, min: number | null, max: number | null): Requirement => ({
  id: subject, subject, typology: null, min, max, text: "", level: "required",
  source: { kind: "user", label: "", quote: "", page: null, date: null },
});

describe("formes", () => {
  it("réunit, découpe et mesure", () => {
    expect(regionsArea(unite([square(0, 0, 10, 10), square(10, 0, 5, 10)]))).toBeCloseTo(150, 3);
    const ring = cutOut(square(0, 0, 10, 10), [square(4, 4, 2, 2)]);
    expect(ring).toHaveLength(1);
    expect(ring[0].holes).toHaveLength(1);
    expect(regionsArea(ring)).toBeCloseTo(96, 3);
    expect(regionsArea(overlap(square(5, 5, 10, 10), { outer: square(0, 0, 10, 10), holes: [] }))).toBeCloseTo(25, 3);
  });
  it("retire les points inutiles, et seulement eux", () => {
    const ring = [{ x: 0, y: 0 }, { x: 5, y: 0.02 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 5 }];
    expect(simplify(ring, 0.05)).toHaveLength(4);
    expect(simplify([ring[1], ...ring.slice(2), ring[0]], 0.05)).toHaveLength(4);
    expect(simplify(ring, 0.01)).toHaveLength(5);
  });
  it("écrit le nom à l'intérieur, même dans une forme en U", () => {
    const u = [[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10]].map(([x, y]) => ({ x, y }));
    expect(insidePolygon(u, labelPoint(u))).toBe(true);
    expect(labelPoint(square(0, 0, 10, 4))).toEqual({ x: 5, y: 2 });
  });
});

describe("de la carte au plan", () => {
  it("garde les mètres : un degré de latitude fait environ 111,2 km à Roubaix", () => {
    const { toPlan, toMap } = frameAt({ lon: 3.18, lat: 50.69 });
    const north: LonLat = [3.18, 50.691];
    expect(toPlan(north).y).toBeCloseTo(-111.24, 1);
    expect(toPlan([3.181, 50.69]).x).toBeCloseTo(70.7, 1);
    const [lon, lat] = toMap(toPlan([3.1825, 50.6917]));
    expect(lon).toBeCloseTo(3.1825, 9);
    expect(lat).toBeCloseTo(50.6917, 9);
  });

  it("réunit des parcelles voisines, même mal raccordées", () => {
    const merged = mergeParcels([square(0, 0, 20, 30), square(20.12, 0.05, 15, 30.1), square(0, 30.08, 35.1, 10)]);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.outline.length).toBeLessThanOrEqual(6);
    expect(Math.abs(polygonArea(merged.outline) - (600 + 453 + 350))).toBeLessThan(6);
    expect(merged.hasHoles).toBe(false);
  });
  it("refuse des parcelles éloignées, en le disant", () => {
    const result = mergeParcels([square(0, 0, 20, 30), square(30, 0, 20, 30)]);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("ne se touchent pas") });
  });
  it("garde un contour irrégulier, au centimètre", () => {
    const outline = [[0, 0], [21.4, -3.2], [30, 12], [26, 31], [4, 29]].map(([x, y]) => ({ x, y }));
    const merged = mergeParcels([outline]);
    expect(merged.ok && polygonArea(merged.outline)).toBeCloseTo(polygonArea(outline), 1);
  });

  it("trouve les côtés qui donnent sur la rue", () => {
    const plot = square(0, 0, 20, 30);
    // Des voisins à gauche, à droite et au fond ; rien devant.
    expect(publicSides(plot, [square(-20, 0, 20, 30), square(20, 0, 20, 30), square(-20, -30, 60, 30)])).toEqual([2]);
    // Un terrain d'angle.
    expect(publicSides(plot, [square(20, 0, 20, 30), square(-20, -30, 60, 30)])).toEqual([2, 3]);
  });
});

describe("zone constructible et gabarit", () => {
  const site = newSite({ outline: rectangle(40, 50), assumedShape: false });
  it("retire les retraits de chaque côté", () => {
    const [region] = buildableRegions(site, { street: 5, boundary: 4 });
    // 40 m moins deux fois 4, sur 50 m moins 5 et 4.
    expect(polygonArea(region.outer)).toBeCloseTo(32 * 41, 1);
  });
  it("respecte les distances sur un terrain en L", () => {
    const outline = [[0, 0], [40, 0], [40, 20], [20, 20], [20, 50], [0, 50]].map(([x, y]) => ({ x, y }));
    const l = newSite({ outline, assumedShape: false, streets: [0] });
    const [region] = buildableRegions(l, { street: 5, boundary: 4 });
    for (const p of region.outer) {
      for (const e of siteEdges(l)) expect(distanceToEdge([p, p, p], e.a, e.b)).toBeGreaterThan((e.street ? 5 : 4) * 0.98 - 0.01);
    }
  });
  it("s'éloigne des limites quand le bâtiment monte (H/2)", () => {
    const { levels, maxFloors, most } = envelopeOf(site, [rule("height", null, 15), rule("boundary_height", 0.5, null), rule("boundary_setback", 3, null), rule("footprint_share", null, 40)]);
    expect(maxFloors).toBe(levels.length);
    expect(levels[0].area).toBeGreaterThan(levels.at(-1)!.area);
    expect(most!.footprint).toBeLessThanOrEqual(800);
    expect(most!.floorArea).toBeCloseTo(most!.footprint * most!.floors, 5);
  });
  it("ne donne aucun volume sans règle de hauteur", () => {
    expect(envelopeOf(site, [rule("street_setback", 5, null)])).toMatchObject({ hasHeight: false, maxFloors: null, most: null });
  });
  it("évite les zones à ne pas construire", () => {
    const reserved = { ...site, keepOut: [{ id: "z", label: "Espace boisé", outline: square(0, 0, 40, 10) }] };
    expect(regionsArea(buildableRegions(reserved, { street: 0, boundary: 0 }))).toBeCloseTo(40 * 40, 1);
  });
});
