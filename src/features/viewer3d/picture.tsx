"use client";

import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent } from "react";
import type { PerspectiveCamera } from "three";
import type { BuildingLayout } from "@/domain/building";
import { imagesLoaded } from "../interior/scene/images";
import { Scene, streetAngleOf, viewpointOf, type ShownSite } from "./scene";
import { PHOTO } from "./stage";
import { isSoftwareRendered } from "./use-webgl";

const NO_FLOOR: ReadonlySet<number> = new Set();
const nothing = () => {};

/** Prend une seule image, une fois toute la scène en place. */
function Shot({ layout, shownSite, onPicture }: PictureProps) {
  const get = useThree((s) => s.get);
  const take = useEffectEvent(() => {
    const { gl, scene, size } = get();
    const camera = get().camera as PerspectiveCamera;
    const { position, target } = viewpointOf(
      layout,
      { view: "perspective", activeFloor: null, streetAngle: streetAngleOf(shownSite), hasNeighbours: shownSite?.site.land != null },
      camera.fov,
      size.width / size.height,
    );
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    gl.render(scene, camera);
    // Le ciel n'est pas dans la scène : à l'écran, c'est le fond de la page.
    const { width, height } = gl.domElement;
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d")!;
    const sky = context.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#dfe8f2");
    sky.addColorStop(1, "#f6f8fb");
    context.fillStyle = sky;
    context.fillRect(0, 0, width, height);
    context.drawImage(gl.domElement, 0, 0);
    onPicture(canvas.toDataURL("image/jpeg", 0.9));
  });
  useEffect(() => {
    let isGone = false;
    const nextImages = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    // Les matières sont demandées au premier dessin ; les ombres des feuillages se refont à leur arrivée.
    void nextImages().then(imagesLoaded).then(nextImages).then(() => {
      if (!isGone) take();
    });
    return () => {
      isGone = true;
    };
  }, []);
  return null;
}

interface PictureProps {
  layout: BuildingLayout;
  shownSite: ShownSite | null;
  onPicture: (url: string) => void;
}

/** La vue d'ensemble de la maquette, en image. Le bâtiment entier, quel que soit l'étage que l'on regarde à l'écran. */
export default function Picture({ width, height, ...props }: PictureProps & { width: number; height: number }) {
  return (
    <div aria-hidden inert className="pointer-events-none fixed top-0 -left-[9999px]" style={{ width, height }}>
      <Canvas shadows="percentage" frameloop="demand" dpr={isSoftwareRendered() ? 1 : 2} gl={{ ...PHOTO, preserveDrawingBuffer: true }} camera={{ fov: 32, near: 1, far: 2500 }}>
        <Scene
          layout={props.layout}
          shownSite={props.shownSite}
          sun={null}
          envelope={null}
          activeFloor={null}
          hiddenFloors={NO_FLOOR}
          colored={false}
          highlightedUnitIds={null}
          selectedUnitId={null}
          interiors={null}
          onSelectUnit={nothing}
          hoveredUnitId={null}
          onHoverUnit={nothing}
        />
        <Shot {...props} />
      </Canvas>
    </div>
  );
}
