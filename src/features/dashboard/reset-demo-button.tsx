"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { resetDemoProject } from "@/server/projects/actions";

export function ResetDemoButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <RotateCcw className="size-4" aria-hidden />
        Remettre la Résidence Horizon à zéro
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Remettre la Résidence Horizon à zéro ?"
        confirmLabel="Remettre à zéro"
        pendingLabel="Remise à zéro…"
        onConfirm={resetDemoProject}
      >
        Vos Résidences Horizon actuelles seront effacées définitivement, avec leurs scénarios, leurs conversations et
        leurs plans. Une version neuve s&apos;ouvrira.
      </ConfirmDialog>
    </>
  );
}
