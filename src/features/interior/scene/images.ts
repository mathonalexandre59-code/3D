import { invalidate } from "@react-three/fiber";
import { ImageLoader, MirroredRepeatWrapping, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from "three";
import { isSoftwareRendered } from "../../viewer3d/use-webgl";

/*
 * Les images des matières : celles des logements (`public/interior/matieres`), fabriquées par
 * `scripts/build-furniture.mjs`, et celles du bâtiment (`public/exterior`), par `scripts/exterior`.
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
  folder?: "interior/matieres" | "exterior";
}

const known = new Map<string, Texture>();
const sources = new Map<string, { image: Promise<HTMLImageElement> }>();

const listeners = new Set<() => void>();
/** Prévient à chaque image arrivée. Renvoie de quoi arrêter. */
export function onImageLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

let waiting: ReturnType<typeof setTimeout> | undefined;
function announce() {
  const tell = () => {
    for (const listener of listeners) listener();
    invalidate();
  };
  // Sans carte graphique, redessiner la scène à chaque image arrivée coûterait plusieurs secondes : une fois suffit.
  clearTimeout(waiting);
  if (isSoftwareRendered()) waiting = setTimeout(tell, 200);
  else tell();
}

/** Quand toutes les images demandées sont là, ou après quelques secondes sur une connexion trop lente. */
export async function imagesLoaded(): Promise<void> {
  const all = Promise.allSettled([...sources.values()].map(({ image }) => image));
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 6000))]);
}

function plain(color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const c = canvas.getContext("2d")!;
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  return canvas;
}

function sourceOf(path: string) {
  let source = sources.get(path);
  if (!source) {
    source = { image: new ImageLoader().loadAsync(`/${path}.webp`) };
    sources.set(path, source);
  }
  return source;
}

/** Une matière : `<nom>` pour la couleur, `<nom>_n` pour le relief. */
export function image(name: string, { meters, unit = 1, color = "#ffffff", mirrored = false, folder = "interior/matieres" }: Options): Texture {
  const key = `${folder}/${name}-${meters}-${unit}`;
  const ready = known.get(key);
  if (ready) return ready;
  const relief = name.endsWith("_n");
  const texture: Texture = new Texture<HTMLCanvasElement | HTMLImageElement>(plain(relief ? "#8080ff" : color));
  texture.colorSpace = relief ? NoColorSpace : SRGBColorSpace;
  texture.wrapS = texture.wrapT = mirrored ? MirroredRepeatWrapping : RepeatWrapping;
  texture.repeat.setScalar(unit / meters);
  texture.anisotropy = isSoftwareRendered() ? 1 : 8;
  texture.needsUpdate = true;
  known.set(key, texture);
  sourceOf(`${folder}/${name}`)
    .image.then((loaded) => {
      // La taille change : la place réservée sur la carte graphique est refaite.
      texture.dispose();
      texture.image = loaded;
      texture.needsUpdate = true;
      announce();
    })
    // Une image qui manque laisse sa teinte unie.
    .catch(() => {});
  return texture;
}
