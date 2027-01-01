"use client";

import { X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef } from "react";
import { layoutBuilding } from "@/domain/building";
import { isOpen, useStudio } from "../interior/use-studio";
import type { Visited } from "./visit";

const InteriorView = dynamic(() => import("../interior/interior-view"), {
  ssr: false,
  loading: () => <p className="grid h-full place-items-center text-white/80">On ouvre la porte…</p>,
});

/** La visite, en plein écran. */
export default function VisitDialog({ program, unitId, shell, plan, rooms, onClose }: Visited & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const layout = useMemo(() => layoutBuilding(program), [program]);
  const studio = useStudio(program, layout, unitId);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = overflow;
    };
  }, []);
  const visited = useMemo(() => (isOpen(studio) ? { ...studio, shell, plan, settled: plan, rooms, readOnly: true } : null), [studio, shell, plan, rooms]);
  return (
    <dialog ref={dialog} aria-label={`Visite du logement ${shell.label}`} onClose={onClose} className="m-0 h-dvh max-h-none w-dvw max-w-none bg-navy-deep p-0 backdrop:bg-navy-deep">
      {visited && <InteriorView studio={visited} mode="walk" />}
      <button type="button" onClick={onClose} className="absolute top-3 right-3 z-20 inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-navy-deep shadow-float hover:bg-tint max-sm:top-auto max-sm:right-auto max-sm:bottom-20 max-sm:left-3">
        <X className="size-4" aria-hidden />
        Quitter la visite
      </button>
    </dialog>
  );
}
