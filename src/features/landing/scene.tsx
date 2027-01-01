"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { imagesLoaded } from "../interior/scene/images";

/** Ce que partagent les scènes 3D de la page de présentation. */

type Vector = [number, number, number];
export const unit = ([x, y, z]: Vector): Vector => {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
};

/** Prévient une fois la scène dessinée avec toutes ses matières : elle remplace alors ce qui l'attendait. */
export function Ready({ onReady }: { onReady: () => void }) {
  const invalidate = useThree((s) => s.invalidate);
  const stage = useRef<"first" | "loading" | "last" | "done">("first");
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);
  useFrame(() => {
    if (stage.current === "first") {
      // Les images des matières sont demandées par ce premier dessin.
      stage.current = "loading";
      void imagesLoaded().then(() => {
        if (isGone.current) return;
        stage.current = "last";
        invalidate();
      });
    } else if (stage.current === "last") {
      stage.current = "done";
      onReady();
    }
  });
  return null;
}
