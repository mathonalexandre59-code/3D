"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { changeMyName } from "@/server/team/actions";

/** Le nom que voient les autres participants d'un projet partagé. */
export function MyName({ name }: { name: string | null }) {
  const [state, action, pending] = useActionState(changeMyName, {});
  return (
    <form action={action} className="space-y-3">
      <Field id="my-name" label="Votre nom" hint="Les participants de vos projets partagés le voient, à la place du début de votre adresse e-mail.">
        {(props) => (
          <div className="flex max-w-sm gap-2">
            <TextInput {...props} name="name" autoComplete="name" required maxLength={80} defaultValue={state.name ?? name ?? ""} />
            <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Un instant…" : "Enregistrer"}</Button>
          </div>
        )}
      </Field>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.notice && <p role="status" className="text-good">{state.notice}</p>}
    </form>
  );
}
