import { BoxGeometry, CylinderGeometry, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Area, PlacedDoor, Shell, ShellOpening } from "@/domain/interior";
import { boxOn, DOOR_HEIGHT, frameOf, outerArea, passage, type Box } from "./structure";

/* Les menuiseries : fenêtres à ouvrants, portes, poignées. */

const across = (o: ShellOpening) => o.side === "front" || o.side === "back";
/** Une tranche de l'épaisseur du mur, mesurée depuis son milieu, vers l'intérieur. */
function slice(shell: Shell, o: ShellOpening, from: number, to: number): Area {
  const a = outerArea(shell, o);
  const inward = o.side === "front" || o.side === "left" ? 1 : -1;
  const middle = across(o) ? (a.y0 + a.y1) / 2 : (a.x0 + a.x1) / 2;
  const [near, far] = [middle + inward * from, middle + inward * to].sort((x, y) => x - y);
  return across(o) ? { ...a, y0: near, y1: far } : { ...a, x0: near, x1: far };
}
const between = (o: ShellOpening, area: Area, from: number, to: number): Area => (across(o) ? { ...area, x0: from, x1: to } : { ...area, y0: from, y1: to });

export interface WindowParts {
  frame: Box[];
  glass: Box[];
  /** Appuis intérieurs. */
  sills: Box[];
  handles: Box[];
}

/** Une fenêtre : un cadre fixe, des ouvrants vitrés, un appui et une poignée. */
export function windowParts(shell: Shell, o: ShellOpening, height: number): WindowParts {
  const top = Math.min(o.bottom + o.height, height);
  const isCut = top < o.bottom + o.height;
  // Coupée, la fenêtre n'a pas de traverse haute.
  const open = (boxes: Box[]) => (isCut ? boxes.filter((b) => b.at[1] + b.size[1] / 2 < top - 0.001 || b.size[1] > 0.1) : boxes);
  const axis = across(o) ? "x" : "y";
  const fixed = open(frameOf(slice(shell, o, -0.035, 0.035), axis, o.bottom, top, 0.045, true));
  const [a, b] = [o.at - o.width / 2 + 0.03, o.at + o.width / 2 - 0.03];
  const count = Math.max(1, Math.round(o.width / 0.95));
  const wide = (b - a) / count;
  const glass: Box[] = [];
  const handles: Box[] = [];
  const sashes = Array.from({ length: count }, (_, i) => {
    const [from, to] = [a + i * wide + 0.0015, a + (i + 1) * wide - 0.0015];
    const [low, high] = [o.bottom + 0.03, isCut ? top : top - 0.03];
    glass.push(boxOn(between(o, slice(shell, o, 0.004, 0.012), from + 0.05, to - 0.05), low + 0.05, isCut ? high : high - 0.05));
    const middle = o.kind === "french" ? 1.05 : Math.min(o.bottom + o.height * 0.45, 1.5);
    if (i === Math.floor(count / 2) && middle < high) {
      const at = count > 1 ? from + 0.032 : to - 0.032;
      handles.push(boxOn(between(o, slice(shell, o, 0.048, 0.056), at - 0.014, at + 0.014), middle - 0.035, middle + 0.035));
      handles.push(boxOn(between(o, slice(shell, o, 0.056, 0.09), at - 0.009, at + 0.009), middle - 0.009, middle + 0.009));
      handles.push(boxOn(between(o, slice(shell, o, 0.078, 0.092), at - 0.01, at + 0.01), middle - 0.12, middle + 0.01));
    }
    return open(frameOf(between(o, slice(shell, o, -0.02, 0.048), from, to), axis, low, high, 0.058, true));
  }).flat();
  const inner = slice(shell, o, 0.03, 0.11 + 0.025);
  const sills = o.bottom > 0.2 ? [boxOn(across(o) ? { ...inner, x0: inner.x0 - 0.04, x1: inner.x1 + 0.04 } : { ...inner, y0: inner.y0 - 0.04, y1: inner.y1 + 0.04 }, o.bottom - 0.022, o.bottom + 0.004)] : [];
  return { frame: [...fixed, ...sashes], glass, sills, handles };
}

/** Le chambranle d'une porte : l'habillage du passage, et un couvre-joint de chaque côté. */
export function doorFrame(placed: PlacedDoor, thickness: number): Box[] {
  const axis = placed.span.vertical ? "y" : "x";
  const half = thickness / 2;
  const lining = frameOf(passage(placed, half + 0.004), axis, 0, DOOR_HEIGHT, 0.03, false);
  const wide = { ...placed, from: placed.from - 0.045, to: placed.to + 0.045 };
  const trims = [1, -1].flatMap((side) => {
    const line = placed.span.line + side * (half + 0.007);
    const area = passage({ ...wide, span: { ...placed.span, line } }, 0.007);
    return frameOf(area, axis, 0, DOOR_HEIGHT + 0.045, 0.06, false);
  });
  return [...lining, ...trims];
}

/** Une béquille ronde de chaque côté de la porte. */
export function handleGeometry({ door, span, from, to }: PlacedDoor): BufferGeometry | null {
  if (door.kind !== "hinged") return null;
  // Repère de la porte ouverte : `x` le long de la porte, `z` à travers son épaisseur.
  const parts = [1, -1].flatMap((side) => {
    const plate = new CylinderGeometry(0.025, 0.025, 0.008, 24).rotateX(Math.PI / 2).translate(0, 0, side * 0.024);
    const neck = new CylinderGeometry(0.009, 0.009, 0.045, 14).rotateX(Math.PI / 2).translate(0, 0, side * 0.046);
    const lever = new CylinderGeometry(0.0095, 0.0095, 0.125, 14).rotateZ(Math.PI / 2).translate(-0.054, 0, side * 0.064);
    const lock = new CylinderGeometry(0.021, 0.021, 0.007, 24).rotateX(Math.PI / 2).translate(0, -0.075, side * 0.0235);
    return [plate, neck, lever, lock];
  });
  const geometry = mergeGeometries(parts);
  const reach = door.swing * (door.width - 0.14);
  const along = door.hinge === "start" ? from + 0.065 : to - 0.065;
  if (door.swing === -1) geometry.rotateY(Math.PI);
  return span.vertical ? geometry.translate(span.line + reach, 1.04, along) : geometry.rotateY(-Math.PI / 2).translate(along, 1.04, span.line + reach);
}

/** La porte palière : un panneau plein, une poignée et un œil-de-porte. */
export function entranceParts(shell: Shell, o: ShellOpening, height: number): { leaf: Box[]; handle: BufferGeometry | null } {
  const top = Math.min(DOOR_HEIGHT, height);
  const leaf = [boxOn(slice(shell, o, 0.02, 0.07), 0.005, top)];
  if (height < 1.2) return { leaf, handle: null };
  const area = slice(shell, o, 0.07, 0.078);
  const at = o.at + o.width / 2 - 0.09;
  const lever = [
    boxOn(between(o, area, at - 0.02, at + 0.02), 0.93, 1.16),
    boxOn(between(o, slice(shell, o, 0.078, 0.118), at - 0.009, at + 0.009), 1.08, 1.098),
    boxOn(between(o, slice(shell, o, 0.104, 0.12), at - 0.12, at + 0.01), 1.08, 1.098),
  ];
  return { leaf, handle: mergeGeometries(lever.map(({ at: p, size }) => new BoxGeometry(...size).translate(...p))) };
}
