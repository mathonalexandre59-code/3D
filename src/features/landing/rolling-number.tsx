"use client";

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./use-reduced-motion";

/** Un chiffre du moteur qui défile jusqu'à sa nouvelle valeur. La vraie valeur est lue par les lecteurs d'écran. */
export function RollingNumber({ value, format }: { value: number; format: (value: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    const [start, begin] = [from.current, performance.now()];
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - begin) / 700);
      const next = start + (value - start) * (1 - (1 - t) ** 3);
      from.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, still]);
  return (
    <>
      <span aria-hidden>{format(still ? value : shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
