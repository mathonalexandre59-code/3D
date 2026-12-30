import { FURNITURE, type FurnitureType } from "@/domain/interior";

/** Matières du mobilier. Une même matière est partagée par tous les meubles. */
export const FINISHES = {
  fabric: { color: "#8b95a4", roughness: 0.95 },
  fabricLight: { color: "#aab3c0", roughness: 0.95 },
  accent: { color: "#bf8e6f", roughness: 0.95 },
  linen: { color: "#f1ede4", roughness: 0.95 },
  blanket: { color: "#9aaabd", roughness: 0.98 },
  wood: { color: "#c2a27e", roughness: 0.62 },
  woodDark: { color: "#77604f", roughness: 0.6 },
  white: { color: "#f3f2ee", roughness: 0.55 },
  front: { color: "#dfe3dd", roughness: 0.5 },
  counter: { color: "#8f8a83", roughness: 0.35 },
  black: { color: "#262a31", roughness: 0.4 },
  screen: { color: "#0d1117", roughness: 0.12, metalness: 0.2 },
  metal: { color: "#b4bac1", roughness: 0.3, metalness: 0.85 },
  ceramic: { color: "#fdfdfc", roughness: 0.12 },
  mirror: { color: "#dfe8ee", roughness: 0.04, metalness: 0.95 },
  glass: { color: "#cfe3ec", roughness: 0.05, opacity: 0.25 },
  leaf: { color: "#5e8a5c", roughness: 0.85 },
  pot: { color: "#d9cfc0", roughness: 0.8 },
  shade: { color: "#fff1d2", roughness: 0.9, emissive: "#ffcf87" },
  rug: { color: "#b9c4d3", roughness: 1 },
  rugLight: { color: "#dde3ea", roughness: 1 },
  books: { color: "#5f7392", roughness: 0.8 },
  booksWarm: { color: "#b0634a", roughness: 0.8 },
} as const satisfies Record<string, { color: string; roughness: number; metalness?: number; opacity?: number; emissive?: string }>;
export type Finish = keyof typeof FINISHES;

export interface Part {
  shape: "box" | "cylinder" | "ball";
  finish: Finish;
  /** Centre, en mètres : `x` vers la droite, `y` vers le haut, `z` vers l'avant du meuble. */
  at: [number, number, number];
  size: [number, number, number];
  /** Arrondi des arêtes. */
  round: number;
  /** Accroché au mur : masqué quand la maquette est coupée à hauteur d'épaule. */
  hung: boolean;
}

/** Construit une liste de volumes simples. `y` est la hauteur du DESSOUS : plus facile à lire. */
class Parts {
  readonly list: Part[] = [];
  private hung = false;
  /** Les volumes ajoutés par `add` sont accrochés au mur. */
  onWall(add: () => void) {
    this.hung = true;
    add();
    this.hung = false;
  }
  box(finish: Finish, [x, y, z]: number[], [w, h, d]: number[], round = 0.012) {
    this.list.push({ shape: "box", finish, at: [x, y + h / 2, z], size: [w, h, d], round: Math.min(round, w / 2.01, h / 2.01, d / 2.01), hung: this.hung });
    return this;
  }
  tube(finish: Finish, [x, y, z]: number[], diameter: number, h: number, depth = diameter) {
    this.list.push({ shape: "cylinder", finish, at: [x, y + h / 2, z], size: [diameter, h, depth], round: 0, hung: this.hung });
    return this;
  }
  ball(finish: Finish, [x, y, z]: number[], [w, h, d]: number[]) {
    this.list.push({ shape: "ball", finish, at: [x, y, z], size: [w, h, d], round: 0, hung: this.hung });
    return this;
  }
  legs(finish: Finish, w: number, d: number, h: number, thick = 0.05, z = 0) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.box(finish, [sx * (w / 2 - thick), 0, z + sz * (d / 2 - thick)], [thick, h, thick], 0.006);
    return this;
  }
}

function seat(p: Parts, w: number, d: number, places: number) {
  const arm = 0.16;
  const inner = w - 2 * arm;
  p.legs("woodDark", w - 0.1, d - 0.1, 0.1, 0.05);
  p.box("fabric", [0, 0.1, 0], [w, 0.22, d], 0.05);
  p.box("fabric", [0, 0.28, -d / 2 + 0.1], [w, 0.5, 0.2], 0.07);
  for (const s of [-1, 1]) p.box("fabric", [s * (w / 2 - arm / 2), 0.28, 0.02], [arm, 0.3, d - 0.04], 0.06);
  for (let i = 0; i < places; i++) {
    const x = -inner / 2 + ((i + 0.5) * inner) / places;
    p.box("fabricLight", [x, 0.31, 0.1], [inner / places - 0.015, 0.15, d - 0.28], 0.05);
    p.box("fabricLight", [x, 0.44, -d / 2 + 0.27], [inner / places - 0.03, 0.34, 0.15], 0.06);
  }
  if (places > 1) p.box("accent", [-inner / 2 + 0.2, 0.46, -d / 2 + 0.4], [0.38, 0.34, 0.12], 0.055);
}

function bed(p: Parts, w: number, d: number, pillows: number, base = 0) {
  const mattress = d - 0.08;
  p.box("wood", [0, base, 0.02], [w, 0.28, d - 0.04], 0.02);
  p.box("wood", [0, base, -d / 2 + 0.03], [w, 0.85, 0.06], 0.02);
  p.box("linen", [0, base + 0.26, 0.03], [w - 0.06, 0.24, mattress], 0.06);
  p.box("blanket", [0, base + 0.3, 0.3], [w - 0.02, 0.235, mattress - 0.55], 0.06);
  p.box("linen", [0, base + 0.3, -d / 2 + 0.76], [w - 0.015, 0.24, 0.16], 0.05);
  const each = (w - 0.14) / pillows;
  for (let i = 0; i < pillows; i++) p.box("white", [-w / 2 + 0.07 + each * (i + 0.5), base + 0.48, -d / 2 + 0.34], [each - 0.06, 0.13, 0.4], 0.06);
}

function chair(p: Parts, x: number, z: number, facing: 1 | -1) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box("wood", [x + sx * 0.18, 0, z + sz * 0.17], [0.035, 0.45, 0.035], 0.006);
  p.box("fabricLight", [x, 0.44, z], [0.42, 0.05, 0.4], 0.02);
  p.box("wood", [x, 0.5, z - facing * 0.18], [0.4, 0.36, 0.035], 0.016);
}

function dining(p: Parts, w: number, perSide: number) {
  const top = perSide === 1 ? 0.7 : 0.82;
  p.box("wood", [0, 0.72, 0], [w, 0.04, top], 0.015).legs("wood", w - 0.06, top - 0.06, 0.72, 0.06);
  for (let i = 0; i < perSide; i++) {
    const x = -w / 2 + (w / perSide) * (i + 0.5);
    chair(p, x, -top / 2 - 0.12, 1);
    chair(p, x, top / 2 + 0.12, -1);
  }
  p.tube("pot", [0, 0.76, 0], 0.2, 0.05).ball("accent", [0.03, 0.82, 0.02], [0.08, 0.08, 0.08]).ball("leaf", [-0.04, 0.82, -0.01], [0.08, 0.08, 0.08]);
}

function kitchen(p: Parts, w: number, d: number) {
  const back = -d / 2;
  p.box("black", [0, 0, back + 0.27], [w, 0.1, 0.5], 0.002);
  const units = Math.max(2, Math.round(w / 0.6));
  for (let i = 0; i < units; i++) {
    const width = w / units;
    const x = -w / 2 + width * (i + 0.5);
    // Le four, sous la plaque de cuisson.
    const oven = i === units - 1;
    p.box(oven ? "black" : "front", [x, 0.1, back + 0.3], [width - 0.006, 0.76, 0.58], 0.006);
    p.box("metal", [x, 0.78, back + 0.6], [width * 0.6, 0.014, 0.02], 0.004);
    p.onWall(() => p.box("front", [x, 1.45, back + 0.17], [width - 0.006, 0.72, 0.34], 0.006));
  }
  p.box("counter", [0, 0.86, back + 0.31], [w, 0.04, 0.62], 0.004);
  p.onWall(() => {
    p.box("white", [0, 0.9, back + 0.01], [w, 0.55, 0.02], 0.002);
    p.box("metal", [w / 2 - 0.42, 1.36, back + 0.22], [0.56, 0.08, 0.42], 0.01);
  });
  const sink = -w / 2 + 0.41;
  p.box("metal", [sink, 0.893, back + 0.32], [0.5, 0.012, 0.4], 0.005);
  p.tube("metal", [sink, 0.9, back + 0.08], 0.03, 0.26).box("metal", [sink, 1.14, back + 0.16], [0.025, 0.025, 0.18], 0.01);
  p.box("screen", [w / 2 - 0.42, 0.9, back + 0.31], [0.56, 0.008, 0.48], 0.003);
}

function cabinet(p: Parts, w: number, h: number, d: number, doors: number, finish: Finish = "white") {
  p.box(finish, [0, 0, -0.01], [w, h, d - 0.02], 0.008);
  for (let i = 0; i < doors; i++) {
    const width = w / doors;
    const x = -w / 2 + width * (i + 0.5);
    p.box(finish, [x, 0.06, d / 2 - 0.018], [width - 0.012, h - 0.09, 0.022], 0.004);
    const side = i % 2 === 0 ? 1 : -1;
    p.box("metal", [x + side * (width / 2 - 0.05), h * 0.45, d / 2], [0.012, 0.22, 0.02], 0.004);
  }
}

function drawers(p: Parts, w: number, h: number, d: number, rows: number, finish: Finish) {
  p.legs(finish, w - 0.06, d - 0.06, 0.12, 0.04).box(finish, [0, 0.12, -0.01], [w, h - 0.12, d - 0.02], 0.01);
  const step = (h - 0.16) / rows;
  for (let i = 0; i < rows; i++) {
    p.box(finish, [0, 0.14 + i * step, d / 2 - 0.015], [w - 0.03, step - 0.015, 0.02], 0.004);
    p.box("metal", [0, 0.14 + (i + 0.5) * step, d / 2 + 0.002], [w * 0.3, 0.012, 0.016], 0.004);
  }
}

function shelves(p: Parts, w: number, h: number, d: number, finish: Finish) {
  for (const s of [-1, 1]) p.box(finish, [s * (w / 2 - 0.015), 0, 0], [0.03, h, d], 0.004);
  p.box(finish, [0, 0, -d / 2 + 0.008], [w, h, 0.012], 0.002);
  const rows = 5;
  for (let i = 0; i <= rows; i++) {
    const y = 0.05 + (i * (h - 0.08)) / rows;
    p.box(finish, [0, y, 0], [w - 0.05, 0.025, d - 0.01], 0.003);
    if (i === rows) continue;
    // Quelques livres et objets, différents à chaque rayon mais toujours les mêmes.
    const fill = [0.62, 0.35, 0.5, 0.28, 0.45][i];
    const from = i % 2 === 0 ? -1 : 1;
    p.box(i % 2 === 0 ? "books" : "booksWarm", [from * (w / 2 - 0.05 - (w * fill) / 2), y + 0.025, -0.02], [w * fill, 0.21 + (i % 3) * 0.02, d * 0.62], 0.004);
    p.box("pot", [-from * (w / 2 - 0.18), y + 0.025, 0], [0.12, 0.13, 0.12], 0.03);
  }
}

const cache = new Map<FurnitureType, Part[]>();

/** Les volumes qui composent un meuble. Leur emprise est celle du catalogue. */
export function furnitureParts(type: FurnitureType): Part[] {
  const known = cache.get(type);
  if (known) return known;
  const { width: w, depth: d, height: h } = FURNITURE[type];
  const p = new Parts();
  switch (type) {
    case "sofa":
      seat(p, w, d, 3);
      break;
    case "sofa_small":
      seat(p, w, d, 2);
      break;
    case "armchair":
      seat(p, w, d, 1);
      break;
    case "coffee_table":
      p.box("wood", [0, 0.34, 0], [w, 0.04, d], 0.018).legs("black", w - 0.1, d - 0.1, 0.34, 0.03);
      p.box("linen", [-0.2, 0.38, 0.02], [0.26, 0.03, 0.19], 0.006).tube("pot", [0.24, 0.38, -0.03], 0.1, 0.12);
      break;
    case "tv":
      p.box("wood", [0, 0.1, 0], [w, 0.34, d], 0.012).legs("black", w - 0.16, d - 0.08, 0.1, 0.04);
      p.box("white", [-w / 4, 0.13, d / 2 - 0.004], [w / 2 - 0.03, 0.28, 0.016], 0.004).box("white", [w / 4, 0.13, d / 2 - 0.004], [w / 2 - 0.03, 0.28, 0.016], 0.004);
      p.box("black", [0, 0.44, -0.04], [0.42, 0.02, 0.2], 0.006).box("black", [0, 0.45, -0.06], [0.07, 0.1, 0.04]);
      p.box("screen", [0, 0.52, -0.05], [1.24, 0.7, 0.035], 0.01);
      break;
    case "rug":
      p.box("rug", [0, 0.001, 0], [w, 0.012, d], 0.005).box("rugLight", [0, 0.004, 0], [w - 0.24, 0.0125, d - 0.24], 0.005);
      p.box("rug", [0, 0.006, 0], [w - 0.32, 0.012, d - 0.32], 0.005);
      break;
    case "bookshelf":
      shelves(p, w, h, d, "wood");
      break;
    case "shelf":
      shelves(p, w, h, d, "white");
      break;
    case "plant":
      p.tube("pot", [0, 0, 0], 0.32, 0.3).tube("woodDark", [0, 0.28, 0], 0.28, 0.03).tube("woodDark", [0, 0.3, 0], 0.03, 0.4);
      p.ball("leaf", [0, 0.92, 0], [0.4, 0.5, 0.4]).ball("leaf", [0.08, 0.7, 0.05], [0.28, 0.28, 0.28]).ball("leaf", [-0.08, 0.74, -0.04], [0.28, 0.34, 0.28]).ball("leaf", [0.02, 1.14, 0.02], [0.24, 0.32, 0.24]);
      break;
    case "lamp":
      p.tube("black", [0, 0, 0], 0.28, 0.02).tube("black", [0, 0.02, 0], 0.022, 1.32).tube("shade", [0, 1.3, 0], 0.38, 0.28);
      break;
    case "dining_2":
      dining(p, w, 1);
      break;
    case "dining_4":
      dining(p, w, 2);
      break;
    case "dining_6":
      dining(p, w, 3);
      break;
    case "kitchen_large":
    case "kitchen":
    case "kitchen_small":
      kitchen(p, w, d);
      break;
    case "fridge":
      p.box("metal", [0, 0.02, -0.02], [w, h - 0.02, d - 0.05], 0.015).box("white", [0, 0.04, d / 2 - 0.035], [w - 0.008, 0.62, 0.03], 0.01).box("white", [0, 0.68, d / 2 - 0.035], [w - 0.008, h - 0.7, 0.03], 0.01);
      p.box("metal", [-w / 2 + 0.06, 0.74, d / 2 - 0.012], [0.018, 0.5, 0.022], 0.006).box("metal", [-w / 2 + 0.06, 0.38, d / 2 - 0.012], [0.018, 0.24, 0.022], 0.006);
      break;
    case "island":
      p.box("black", [0, 0, 0], [w - 0.12, 0.1, d - 0.2], 0.002).box("front", [0, 0.1, -0.06], [w - 0.06, 0.76, d - 0.2], 0.008).box("counter", [0, 0.86, 0], [w, 0.05, d], 0.008);
      p.tube("pot", [0.35, 0.91, 0], 0.26, 0.07).ball("leaf", [0.33, 0.98, 0.02], [0.1, 0.1, 0.1]).ball("accent", [0.4, 0.98, -0.03], [0.09, 0.09, 0.09]);
      break;
    case "bed_double":
      bed(p, w, d, 2);
      break;
    case "bed_single":
      bed(p, w, d, 1);
      break;
    case "bunk_bed":
      bed(p, w, d, 1);
      p.legs("wood", w, d, h, 0.06);
      p.box("wood", [0, 1.08, 0], [w, 0.1, d], 0.01).box("linen", [0, 1.18, 0.02], [w - 0.08, 0.16, d - 0.1], 0.04).box("blanket", [0, 1.2, 0.3], [w - 0.06, 0.16, d - 0.7], 0.04).box("white", [0, 1.33, -d / 2 + 0.32], [w - 0.24, 0.1, 0.36], 0.045);
      for (const s of [-1, 1]) p.box("wood", [s * (w / 2 - 0.03), 1.42, 0], [0.04, 0.1, d - 0.1], 0.01);
      for (let i = 0; i < 4; i++) p.box("wood", [w / 2 - 0.02, 0.28 + i * 0.27, d / 2 - 0.3], [0.03, 0.03, 0.4], 0.008);
      break;
    case "crib":
      p.legs("white", w, d, h, 0.045).box("white", [0, 0.28, 0], [w - 0.05, 0.05, d - 0.05]).box("linen", [0, 0.33, 0], [w - 0.09, 0.1, d - 0.09], 0.03);
      for (const s of [-1, 1]) {
        p.box("white", [s * (w / 2 - 0.02), h - 0.06, 0], [0.035, 0.05, d - 0.05], 0.01).box("white", [0, h - 0.06, s * (d / 2 - 0.02)], [w - 0.05, 0.05, 0.035], 0.01);
        for (let i = 1; i < 9; i++) p.box("white", [s * (w / 2 - 0.02), 0.3, -d / 2 + (i * d) / 9], [0.016, h - 0.34, 0.016], 0.004);
        for (let i = 1; i < 5; i++) p.box("white", [-w / 2 + (i * w) / 5, 0.3, s * (d / 2 - 0.02)], [0.016, h - 0.34, 0.016], 0.004);
      }
      break;
    case "nightstand":
      p.legs("wood", w, d, 0.16, 0.035).box("wood", [0, 0.16, 0], [w, 0.32, d], 0.01).box("white", [0, 0.2, d / 2 - 0.002], [w - 0.05, 0.22, 0.016], 0.004);
      p.tube("black", [0, 0.48, -0.02], 0.1, 0.015).tube("black", [0, 0.49, -0.02], 0.015, 0.16).tube("shade", [0, 0.62, -0.02], 0.2, 0.16);
      break;
    case "wardrobe":
      cabinet(p, w, h, d, 3);
      break;
    case "wardrobe_small":
      cabinet(p, w, h, d, 2);
      break;
    case "dresser":
      drawers(p, w, h, d, 3, "wood");
      p.tube("pot", [0.36, h, 0], 0.11, 0.16).ball("leaf", [0.36, h + 0.22, 0], [0.18, 0.18, 0.18]);
      break;
    case "desk": {
      const back = -d / 2;
      p.box("wood", [0, 0.71, back + 0.3], [w, 0.035, 0.6], 0.01).legs("black", w - 0.06, 0.54, 0.71, 0.035, back + 0.3);
      p.box("screen", [0, 0.82, back + 0.16], [0.52, 0.32, 0.025], 0.008).box("black", [0, 0.745, back + 0.16], [0.2, 0.012, 0.14], 0.004).box("black", [0, 0.75, back + 0.18], [0.04, 0.12, 0.02]);
      p.box("white", [0, 0.746, back + 0.4], [0.4, 0.012, 0.13], 0.004);
      p.tube("black", [0, 0.03, 0.22], 0.44, 0.03).tube("metal", [0, 0.05, 0.22], 0.05, 0.38).box("fabric", [0, 0.42, 0.22], [0.46, 0.07, 0.44], 0.03).box("fabric", [0, 0.5, 0.43], [0.42, 0.44, 0.05], 0.024);
      break;
    }
    case "bathtub":
      // Les bords, puis le fond : on voit vraiment l'intérieur de la baignoire.
      p.box("ceramic", [0, 0, 0], [w, 0.16, d], 0.02);
      for (const s of [-1, 1]) p.box("ceramic", [s * (w / 2 - 0.05), 0, 0], [0.1, h, d], 0.02).box("ceramic", [0, 0, s * (d / 2 - 0.035)], [w, h, 0.07], 0.02);
      p.box("metal", [-w / 2 + 0.06, h, 0], [0.05, 0.12, 0.03], 0.008).box("metal", [-w / 2 + 0.12, h + 0.1, 0], [0.16, 0.025, 0.03], 0.008);
      break;
    case "shower":
      p.box("ceramic", [0, 0, 0], [w, 0.05, d], 0.01).box("metal", [0, 0.05, 0], [0.12, 0.004, 0.12], 0.001);
      p.box("glass", [w / 2 - 0.01, 0.05, 0], [0.012, h - 0.05, d], 0.002).box("glass", [-w / 4, 0.05, d / 2 - 0.01], [w / 2, h - 0.05, 0.012], 0.002);
      p.tube("metal", [0, 0.9, -d / 2 + 0.05], 0.022, 1.15).tube("metal", [0, 2.02, -d / 2 + 0.2], 0.24, 0.02).box("metal", [0, 2.035, -d / 2 + 0.12], [0.02, 0.02, 0.18], 0.006).box("metal", [0, 1.05, -d / 2 + 0.05], [0.22, 0.05, 0.05], 0.012);
      break;
    case "washbasin":
      p.box("wood", [0, 0.28, 0], [w - 0.02, 0.5, d - 0.02], 0.01).box("ceramic", [0, 0.78, 0], [w, 0.08, d], 0.02);
      p.tube("white", [0, 0.858, 0.03], 0.44, 0.006, 0.27).tube("metal", [0, 0.86, -0.16], 0.03, 0.14).box("metal", [0, 0.98, -0.1], [0.022, 0.022, 0.14], 0.008);
      p.onWall(() => p.box("mirror", [0, 1.12, -d / 2 + 0.012], [w - 0.06, 0.78, 0.02], 0.006).box("shade", [0, 1.93, -d / 2 + 0.04], [w - 0.3, 0.04, 0.05], 0.01));
      break;
    case "toilet":
      p.box("ceramic", [0, 0.36, -d / 2 + 0.09], [w, 0.4, 0.18], 0.035).box("metal", [0, 0.76, -d / 2 + 0.09], [0.07, 0.012, 0.05], 0.005);
      p.tube("ceramic", [0, 0, 0.02], 0.24, 0.34, 0.36).tube("ceramic", [0, 0.3, 0.08], 0.36, 0.1, 0.5).tube("white", [0, 0.4, 0.08], 0.36, 0.03, 0.5);
      break;
    case "washer":
      p.box("white", [0, 0.01, -0.01], [w, h - 0.01, d - 0.02], 0.015).box("black", [0, h - 0.14, d / 2 - 0.018], [w - 0.02, 0.11, 0.01], 0.003);
      p.box("metal", [0, 0.19, d / 2 - 0.016], [0.4, 0.4, 0.02], 0.009).box("screen", [0, 0.24, d / 2 - 0.006], [0.3, 0.3, 0.02], 0.009);
      break;
    case "console":
      drawers(p, w, h, d, 1, "wood");
      p.tube("pot", [-0.26, h, 0], 0.12, 0.18).ball("leaf", [-0.26, h + 0.26, 0], [0.2, 0.22, 0.2]);
      p.onWall(() => p.box("mirror", [0.12, h + 0.28, -d / 2 + 0.012], [0.5, 0.7, 0.02], 0.008));
      break;
  }
  cache.set(type, p.list);
  return p.list;
}
