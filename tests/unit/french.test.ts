import { expect, it } from "vitest";
import { french } from "@/components/ui/french";

it("empêche de couper une mesure ou un guillemet en bout de ligne", () => {
  expect(french("Le plus loin : 11,8 m")).toBe("Le plus loin\u00a0: 11,8\u00a0m");
  expect(french("Dans « Consignes », 30 % et 879 m²")).toBe("Dans «\u00a0Consignes\u00a0», 30\u00a0% et 879\u00a0m²");
  expect(french("40 maisons de 5 mètres")).toBe("40 maisons de 5\u00a0mètres");
});
