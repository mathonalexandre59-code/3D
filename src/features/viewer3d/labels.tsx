"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, type ReactNode, type RefObject } from "react";
import { Vector3 } from "three";

/** Un texte accroché à un point du bâtiment. */
export interface Label {
  id: string;
  position: [number, number, number];
  content: ReactNode;
}

export type LabelElements = RefObject<Map<string, HTMLElement>>;

const point = new Vector3();

/**
 * Dans la scène 3D : à chaque image, calcule où se trouve chaque point à l'écran
 * et y déplace l'étiquette correspondante.
 */
export function LabelProjector({ labels, elements }: { labels: readonly Label[]; elements: LabelElements }) {
  const invalidate = useThree((s) => s.invalidate);
  // La scène ne se redessine qu'à la demande : on le demande quand les étiquettes changent.
  useLayoutEffect(() => invalidate(), [labels, invalidate]);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    for (const { id, position } of labels) {
      const element = elements.current.get(id);
      if (!element) continue;
      point.set(...position).project(camera);
      const x = ((point.x + 1) / 2) * size.width;
      const y = ((1 - point.y) / 2) * size.height;
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      element.style.visibility = point.z < 1 ? "visible" : "hidden";
    }
  });
  return null;
}

/** Par-dessus la scène : les étiquettes, en HTML ordinaire, donc toujours nettes. */
export function LabelLayer({ labels, elements }: { labels: readonly Label[]; elements: LabelElements }) {
  return (
    <div data-model-labels className="pointer-events-none absolute inset-0 overflow-hidden">
      {labels.map(({ id, content }) => (
        <div
          key={id}
          ref={(element) => {
            if (element) elements.current.set(id, element);
            return () => void elements.current.delete(id);
          }}
          // Invisible tant que sa position n'est pas calculée.
          style={{ visibility: "hidden" }}
          className="absolute top-0 left-0"
        >
          {content}
        </div>
      ))}
    </div>
  );
}
