"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import type { Interior, Room, Shell } from "@/domain/interior";
import type { Program } from "@/domain/program";
import { useWebglLater } from "./use-settled";

/** Chargée quand le visiteur s'apprête à cliquer : la page n'a pas à l'attendre. */
const loadDialog = () => import("./visit-dialog");
const VisitDialog = dynamic(loadDialog, { ssr: false });

export interface Visited {
  program: Program;
  unitId: string;
  /** Le plan que l'on visite, même s'il vient d'être modifié. */
  shell: Shell;
  plan: Interior;
  rooms: Room[];
}

/** Ouvre la visite à hauteur d'œil, en plein écran : la vraie, celle de l'application. */
export function VisitButton({ className, children, ...visited }: Visited & { className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const webgl = useWebglLater();
  if (webgl === false) return null;
  return (
    <>
      <button type="button" onPointerEnter={() => void loadDialog()} onFocus={() => void loadDialog()} onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {open && <VisitDialog {...visited} onClose={() => setOpen(false)} />}
    </>
  );
}
