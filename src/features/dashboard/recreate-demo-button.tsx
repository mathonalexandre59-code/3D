"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { recreateDemoProject } from "@/server/projects/actions";

export function RecreateDemoButton() {
  const [state, action, pending] = useActionState(recreateDemoProject, {});
  return (
    <form action={action} className="space-y-3">
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Création…" : "Ajouter la Résidence Horizon"}
      </Button>
      {state.error && <Notice tone="error">{state.error}</Notice>}
    </form>
  );
}
