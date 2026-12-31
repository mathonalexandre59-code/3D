import { Bake, type LightScene } from "./bake";
import { pack } from "./pack";

/* Le calcul de lumière, à part : l'écran reste fluide pendant qu'il tourne. */

export interface LightRequest {
  id: number;
  scene: LightScene;
}

/** Une image grossière tout de suite, puis de plus en plus fine. */
const SHOWN_AT = [3, 24];
/** L'image grossière : deux fois moins de points de mesure dans chaque sens. */
const rough = (scene: LightScene): LightScene => ({
  ...scene,
  grid: { ...scene.grid, size: scene.grid.size.map((n) => Math.max(3, Math.round(n / 2))) as [number, number, number] },
});
const scope = self as unknown as { postMessage: (message: unknown, transfer: Transferable[]) => void; onmessage: ((event: MessageEvent<LightRequest>) => void) | null };
let current = 0;

/** Laisse passer une demande plus récente, qui remplace celle-ci. */
async function outdated(id: number) {
  await new Promise((resolve) => setTimeout(resolve));
  return current !== id;
}
function show(id: number, bake: Bake, scene: LightScene) {
  const light = pack(bake.result(), scene);
  scope.postMessage({ id, light }, [light.map.buffer, light.probes.buffer]);
}

scope.onmessage = async ({ data: { id, scene } }) => {
  current = id;
  if (await outdated(id)) return;
  const first = rough(scene);
  const sketch = new Bake(first);
  sketch.pass();
  show(id, sketch, first);
  if (await outdated(id)) return;
  const bake = new Bake(scene);
  for (let pass = 1; pass <= SHOWN_AT.at(-1)!; pass++) {
    bake.pass();
    if (SHOWN_AT.includes(pass)) show(id, bake, scene);
    if (await outdated(id)) return;
  }
};
