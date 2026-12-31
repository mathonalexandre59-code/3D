import { invalidate } from "@react-three/fiber";
import { ImageLoader, MirroredRepeatWrapping, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from "three";

/*
 * Les images des matières (`public/interior/matieres`), fabriquées par `scripts/build-furniture.mjs`.
 * Tant qu'une image n'est pas arrivée, une teinte unie la remplace : rien n'attend, rien ne clignote.
 */

interface Options {
  /** Longueur couverte par l'image, en mètres : `[largeur, hauteur]` ou les deux à la fois. */
  meters: number;
  /** Ce que vaut un tour complet des coordonnées de l'objet, en mètres. */
  unit?: number;
  /** Teinte d'attente. */
  color?: string;
  /** L'image se répète en miroir : ses bords ne se répondent pas. */
  mirrored?: boolean;
}

const known = new Map<string, Texture>();
const sources = new Map<string, { image: Promise<HTMLImageElement> }>();

function plain(color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const c = canvas.getContext("2d")!;
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  return canvas;
}

function sourceOf(name: string) {
  let source = sources.get(name);
  if (!source) {
    source = { image: new ImageLoader().loadAsync(`/interior/matieres/${name}.webp`) };
    sources.set(name, source);
  }
  return source;
}

/** Une matière : `<nom>` pour la couleur, `<nom>_n` pour le relief. */
export function image(name: string, { meters, unit = 1, color = "#ffffff", mirrored = false }: Options): Texture {
  const key = `${name}-${meters}-${unit}`;
  const ready = known.get(key);
  if (ready) return ready;
  const relief = name.endsWith("_n");
  const texture: Texture = new Texture<HTMLCanvasElement | HTMLImageElement>(plain(relief ? "#8080ff" : color));
  texture.colorSpace = relief ? NoColorSpace : SRGBColorSpace;
  texture.wrapS = texture.wrapT = mirrored ? MirroredRepeatWrapping : RepeatWrapping;
  texture.repeat.setScalar(unit / meters);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  known.set(key, texture);
  sourceOf(name)
    .image.then((loaded) => {
      // La taille change : la place réservée sur la carte graphique est refaite.
      texture.dispose();
      texture.image = loaded;
      texture.needsUpdate = true;
      invalidate();
    })
    // Une image qui manque laisse sa teinte unie.
    .catch(() => {});
  return texture;
}
