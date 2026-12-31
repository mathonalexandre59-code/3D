"use client";

import { useMemo } from "react";
import { bottomOf, type Envelope } from "@/domain/changes";
import { useEdges, useSlabs, type Slab } from "./regions";

/** Le gabarit en étages : quand le retrait dépend de la hauteur, chaque niveau est plus étroit que le précédent. */
function slabsOf({ levels, hasHeight }: Envelope): Slab[] {
  // Sans règle de hauteur, seule la zone au sol est connue.
  if (!hasHeight) return levels.slice(0, 1).map(({ regions }) => ({ regions, bottom: 0.06, top: 0.16 }));
  const slabs: Slab[] = [];
  for (const [i, { floors, height, regions }] of levels.entries()) {
    const last = slabs.at(-1);
    const top = i === levels.length - 1 ? height : bottomOf(floors + 1);
    if (last?.regions === regions) last.top = top;
    else slabs.push({ regions, bottom: Math.max(0.08, bottomOf(floors)), top });
  }
  return slabs;
}

export function EnvelopeVolume({ envelope }: { envelope: Envelope }) {
  const slabs = useMemo(() => slabsOf(envelope), [envelope]);
  const volume = useSlabs(slabs);
  const edges = useEdges(volume);
  return (
    <group>
      <mesh geometry={volume} renderOrder={5}>
        <meshBasicMaterial color="#3f8f74" transparent opacity={0.17} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges} renderOrder={6}>
        <lineBasicMaterial color="#2c6b56" transparent opacity={0.7} />
      </lineSegments>
    </group>
  );
}
