import type { FloorFinish, Paint, RoomKind } from "@/domain/interior";

/** Teintes du plan : assez claires pour que le mobilier et les textes restent lisibles. */
export const ROOM_TINTS: Record<RoomKind, string> = {
  living: "#f7f1e5",
  kitchen: "#f7ecdc",
  bedroom: "#e8eff9",
  bathroom: "#e0f1f1",
  toilet: "#e0f1f1",
  entrance: "#f1f3f6",
  office: "#ecf1e4",
  dressing: "#efebf5",
  laundry: "#e6eef0",
  storage: "#eeeef1",
  other: "#f7f8fa",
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
