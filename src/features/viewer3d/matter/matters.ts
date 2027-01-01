import { CanvasTexture, Color, DataTexture, DoubleSide, FrontSide, MeshLambertMaterial, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2, Vector3, type Texture, type WebGLProgramParametersWithUniforms } from "three";
import { isSoftwareRendered } from "../use-webgl";
import { image } from "../../interior/scene/images";
import { FRAGMENT, VERTEX } from "./shaders";

/*
 * Les matières du bâtiment et de ses abords. Teintes naturelles et sourdes : c'est la lumière et le
 * grain qui font le reste. Elles sont dessinées pour donner une idée, sans rapport avec le choix futur.
 */

interface Look {
  color?: string;
  roughness?: number;
  metalness?: number;
  /** Image de `public/exterior` (ou des logements), et la longueur qu'elle couvre, en mètres. */
  map?: [name: string, meters: number, folder?: "interior/matieres"];
  relief?: number;
  /** Nuances de grande taille : une surface n'est jamais uniforme. */
  patchy?: number;
  /** Peut recevoir la couleur d'un logement (`paint`, par boîte). */
  painted?: boolean;
  /** Le dessus des murs montre leur tranche, pas leur parement. */
  capped?: boolean;
  kind?: "pane" | "clear" | "leaf" | "bars";
  /** Les couleurs sont données avec l'objet, sommet par sommet. */
  vertexColors?: boolean;
}

const LOOKS = {
  brick: { map: ["brick", 1.84], relief: 1, roughness: 0.92, patchy: 0.1, painted: true, capped: true },
  render: { map: ["render", 3], relief: 0.5, roughness: 0.95, patchy: 0.07, painted: true, capped: true },
  concrete: { map: ["concrete", 2.4], roughness: 0.9, patchy: 0.08 },
  slab: { color: "#e4e0d8", map: ["concrete", 2.4], roughness: 0.9 },
  common: { color: "#dedad2", roughness: 0.95, painted: true, capped: true },
  metal: { color: "#55595c", roughness: 0.45, metalness: 0.35 },
  coping: { color: "#8b8f92", roughness: 0.4, metalness: 0.5 },
  sill: { color: "#a5a7a7", roughness: 0.5, metalness: 0.3 },
  shutter: { color: "#d9d7d1", roughness: 0.6 },
  equipment: { color: "#a9adaf", roughness: 0.5, metalness: 0.4 },
  stair: { color: "#8d8983", roughness: 0.9 },
  door: { color: "#3c4043", roughness: 0.4, metalness: 0.3 },
  pane: { color: "#101416", roughness: 0.08, kind: "pane" },
  clear: { roughness: 0.05, kind: "clear" },
  bars: { color: "#3e4245", roughness: 0.5, kind: "bars" },
  gravel: { map: ["gravel", 1.5], relief: 1, roughness: 1, patchy: 0.14 },
  grass: { map: ["grass", 3.2], roughness: 1, patchy: 0.34 },
  asphalt: { map: ["asphalt", 1.6], roughness: 0.95, patchy: 0.16 },
  pavers: { map: ["pavers", 2.4], relief: 1, roughness: 0.9, patchy: 0.08 },
  paint: { color: "#f2f1ec", roughness: 0.8, patchy: 0.2 },
  /** Le socle de la maquette. */
  plinth: { color: "#e9e9ea", roughness: 0.95 },
  /** Les voisins : de simples volumes, comme sur une maquette en carton blanc. */
  card: { color: "#e6e7e9", roughness: 1 },
  /** L'étage ouvert : ses cloisons, et les sols des logements. */
  partition: { color: "#f4f2ed", roughness: 0.95 },
  oak: { map: ["oak", 2.4, "interior/matieres"], roughness: 0.6, painted: true },
  walnut: { map: ["walnut", 2.4, "interior/matieres"], roughness: 0.6, painted: true },
  tile: { map: ["tile", 1.8, "interior/matieres"], roughness: 0.5, painted: true },
  stone: { map: ["stone", 1.8, "interior/matieres"], roughness: 0.6, painted: true },
  carpet: { map: ["carpet", 0.8, "interior/matieres"], roughness: 1, painted: true },
  bark: { color: "#6d6054", roughness: 1 },
  foliage: { roughness: 0.75, kind: "leaf", vertexColors: true },
  figure: { roughness: 0.85, vertexColors: true },
  car: { roughness: 0.35, metalness: 0.2, vertexColors: true },
} satisfies Record<string, Look>;
export type Matter = keyof typeof LOOKS;
/** Les images dont les matières ont besoin : leur adresse dans `public`. */
export const MATTER_IMAGES = (Object.values(LOOKS) as Look[]).flatMap(({ map, relief, kind }) => {
  if (kind === "leaf") return ["exterior/foliage.webp"];
  if (!map) return [];
  const [name, , folder = "exterior"] = map;
  return [name, ...(relief ? [`${name}_n`] : [])].map((file) => `${folder}/${file}.webp`);
});
/** Vrai si cette matière attend une couleur par boîte. */
export const isPainted = (matter: Matter) => "painted" in LOOKS[matter];

/** Ce que la lumière du ciel donne aux matières d'une même scène. */
export interface SkyUniforms {
  skyMap: { value: Texture | null };
  skyMin: { value: Vector3 };
  skyCell: { value: Vector3 };
  skyCount: { value: Vector3 };
  skyTiles: { value: Vector2 };
  skyReady: { value: number };
  skyStrength: { value: number };
}

/** Des barreaux verticaux : vus de loin, ils se fondent en un voile gris. */
function barsImage(): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [64, 4];
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 15, 4);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

let white: DataTexture | undefined;
function whiteImage(): DataTexture {
  if (!white) {
    white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.colorSpace = SRGBColorSpace;
    white.needsUpdate = true;
  }
  return white;
}

type Surface = MeshStandardMaterial | MeshLambertMaterial;

/** Les matières d'une scène. Chaque scène a les siennes : sa lumière du ciel n'est pas celle d'une autre. */
export class Matters {
  readonly sky: SkyUniforms = {
    skyMap: { value: null },
    skyMin: { value: new Vector3() },
    skyCell: { value: new Vector3(1, 1, 1) },
    skyCount: { value: new Vector3(1, 1, 1) },
    skyTiles: { value: new Vector2(1, 1) },
    skyReady: { value: 0 },
    skyStrength: { value: 1 },
  };
  private readonly made = new Map<Matter, Surface>();

  get(name: Matter): Surface {
    let material = this.made.get(name);
    if (!material) this.made.set(name, (material = this.create(name)));
    return material;
  }
  /** La même matière, pour un seul objet qui peut devenir transparent. À libérer par l'appelant. */
  own(name: Matter): Surface {
    return Object.assign(this.create(name), { transparent: true });
  }

  private create(name: Matter): Surface {
    // Sans carte graphique, ni relief, ni nuances, ni brillance : chaque image coûte alors bien moins cher.
    const isPlain = isSoftwareRendered();
    const { color, roughness = 0.9, metalness = 0, map, relief, patchy = 0, painted, capped, kind, vertexColors }: Look = LOOKS[name];
    const common = { color: color ?? "#ffffff", vertexColors: vertexColors ?? false };
    const material = isPlain ? new MeshLambertMaterial(common) : new MeshStandardMaterial({ ...common, roughness, metalness });
    // Une façade est faite de morceaux côte à côte : leurs faces cachées traceraient une ombre à chaque joint.
    material.shadowSide = kind === "leaf" && !isPlain ? DoubleSide : FrontSide;
    let meters = 1;
    if (map) {
      const [name, , folder = "exterior"] = map;
      meters = map[1];
      // L'échelle est donnée au dessin : l'image elle-même n'est pas répétée.
      material.map = image(name, { folder, meters: 1, color: "#b9b5ad" });
      if (relief && !isPlain) {
        material.normalMap = image(`${name}_n`, { folder, meters: 1 });
        material.normalScale = new Vector2(relief, relief);
      }
    }
    // Des arbres pleins (`solidCrown`), de la teinte moyenne du feuillage.
    if (kind === "leaf" && isPlain) material.color.set("#83905e");
    else if (kind === "leaf") {
      material.map = image("foliage", { folder: "exterior", meters: 1, color: "#00000000" });
      Object.assign(material, { alphaTest: 0.38, alphaToCoverage: true, side: DoubleSide });
    }
    if (kind === "bars") {
      meters = 0.11;
      material.map = barsImage();
      Object.assign(material, { transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true });
    }
    // Chaque variante d'une matière se prépare à part, et lentement sans carte graphique : une image blanche les réunit.
    if (isPlain && !kind && !material.map && !vertexColors) material.map = whiteImage();
    if (kind === "clear") Object.assign(material, { transparent: true, depthWrite: false });

    const defines = [isPlain && "PLAIN", material.map && kind !== "leaf" && "TO_SCALE", painted && "PAINTED", capped && "CAPPED", patchy > 0 && !isPlain && "PATCHY", kind === "pane" && "PANE", kind === "clear" && "CLEAR_GLASS"].filter(Boolean);
    const head = defines.map((d) => `#define ${d}\n`).join("");
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, this.sky, { meters: { value: meters }, patchy: { value: patchy } });
      shader.vertexShader = head + shader.vertexShader.replace("#include <common>", VERTEX.head).replace("#include <project_vertex>", VERTEX.body);
      shader.fragmentShader =
        head +
        shader.fragmentShader
          .replace("#include <common>", FRAGMENT.head)
          .replace("#include <map_fragment>", FRAGMENT.color)
          .replace("#include <lights_fragment_begin>", FRAGMENT.light);
      if (kind === "pane") shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", FRAGMENT.pane);
      if (kind === "clear") shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", FRAGMENT.clear);
      if (capped) shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", FRAGMENT.arris);
      if (kind === "leaf" && !isPlain) shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", FRAGMENT.leaf);
    };
    material.customProgramCacheKey = () => `dehors-${defines.join("-")}${kind === "leaf" && !isPlain ? "-leaf" : ""}`;
    return material;
  }

  /** La clarté du ciel : plus faible la nuit. */
  setSky(strength: number) {
    this.sky.skyStrength.value = strength;
  }
  forgetSky() {
    this.sky.skyReady.value = 0;
  }

  dispose() {
    for (const material of this.made.values()) material.dispose();
    this.made.clear();
  }
}

/** La couleur d'un logement, prête pour `paint` : rouge, vert, bleu, puis ce qu'elle couvre de la matière (0 à 1). */
export function paintOf(color: string, amount: number): [number, number, number, number] {
  const { r, g, b } = new Color(color);
  return [r, g, b, amount];
}
