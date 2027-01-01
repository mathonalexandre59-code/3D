"use client";

import { useActionState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { changePassword } from "@/server/auth/actions";

export function PasswordForm({ email, asksCurrent }: {
  email: string;
  /** Inutile à qui vient d'ouvrir le lien reçu par e-mail. */
  asksCurrent: boolean;
}) {
  const [state, action, pending] = useActionState(changePassword, {});
  if (state.notice) {
    return (
      <div className="mt-6 space-y-5">
        <Notice>{state.notice}</Notice>
        <ButtonLink href="/projets" className="w-full">Ouvrir mes projets</ButtonLink>
      </div>
    );
  }
  return (
    <form action={action} className="mt-6 space-y-5">
      {/* Pour le gestionnaire de mots de passe du navigateur. */}
      <input type="email" name="username" autoComplete="username" defaultValue={email} readOnly hidden />
      {asksCurrent && (
        <Field id="current" label="Mot de passe actuel">
          {(props) => <TextInput {...props} name="current" type="password" required maxLength={72} autoComplete="current-password" />}
        </Field>
      )}
      <Field id="password" label="Nouveau mot de passe" hint="10 caractères minimum.">
        {(props) => <TextInput {...props} name="password" type="password" required maxLength={72} autoComplete="new-password" />}
      </Field>
      <Field id="confirmation" label="Le même, une seconde fois">
        {(props) => <TextInput {...props} name="confirmation" type="password" required maxLength={72} autoComplete="new-password" />}
      </Field>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Un instant…" : "Changer le mot de passe"}</Button>
    </form>
  );
}
