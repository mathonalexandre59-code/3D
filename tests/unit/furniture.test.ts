import { expect, it } from "vitest";
import { FURNITURE, FURNITURE_TYPES } from "@/domain/interior";
import { furnitureParts } from "@/features/interior/scene/furniture-parts";

it("dessine chaque meuble dans l'encombrement annoncé par le catalogue", () => {
  for (const type of FURNITURE_TYPES) {
    const { width, depth } = FURNITURE[type];
    const parts = furnitureParts(type);
    expect(parts.length, type).toBeGreaterThan(0);
    for (const { at, size, finish } of parts) {
      expect(Math.abs(at[0]) + size[0] / 2, `${type} (${finish}) dépasse en largeur`).toBeLessThanOrEqual(width / 2 + 0.03);
      expect(Math.abs(at[2]) + size[2] / 2, `${type} (${finish}) dépasse en profondeur`).toBeLessThanOrEqual(depth / 2 + 0.03);
      expect(at[1] - size[1] / 2, `${type} (${finish}) traverse le sol`).toBeGreaterThanOrEqual(-1e-6);
      expect(at[1] + size[1] / 2, `${type} (${finish}) dépasse le plafond`).toBeLessThan(2.55);
    }
  }
});
