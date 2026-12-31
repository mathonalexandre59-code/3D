import type { FloorFinish, Paint } from "@/domain/interior";

/** Teintes du plan : celles d'un plan imprimé, à peine colorées selon le sol. */
export const PLAN_FLOORS: Record<FloorFinish, string> = {
  oak: "#fcfaf5",
  walnut: "#f8f3ec",
  tile: "#f6f8f9",
  stone: "#f1f3f4",
  carpet: "#f8f7f5",
};

export const PAINT_COLORS: Record<Paint, string> = {
  white: "#f7f6f2",
  linen: "#e9dfcf",
  sage: "#b9c6ae",
  sky: "#b7cddd",
  clay: "#d3a48b",
  navy: "#40587a",
};

/** Couleur moyenne des sols, pour les pastilles et la vue d'ensemble. */
export const FLOOR_COLORS: Record<FloorFinish, string> = {
  oak: "#d2ab7c",
  walnut: "#8a6244",
  tile: "#dfe3e4",
  stone: "#a9adaf",
  carpet: "#c6c1b8",
};
