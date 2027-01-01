"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { changeAccount, signIn, signUp } from "@/server/auth/actions";
import { joinProject } from "@/server/team/actions";

const link = "font-semibold text-navy underline underline-offset-4";

/** Accepter une invitation : avec le compte ouvert, avec un compte existant, ou en en créant un. */
export function JoinForm({ token, email, name }: { token: string; email: string | null; name: string }) {
  const [hasAccount, setHasAccount] = useState(false);
  if (email) return <Accept token={token} email={email} name={name} />;
  return (
    <>
      <Credentials key={String(hasAccount)} token={token} name={name} isNew={!hasAccount} />
      <p className="mt-6 text-sm text-ink-soft">
        {hasAccount ? "Pas encore de compte ? " : "Déjà un compte ? "}
        <button type="button" className={link} onClick={() => setHasAccount(!hasAccount)}>
          {hasAccount ? "Créer un compte" : "Se connecter"}
        </button>
      </p>
    </>
  );
}

const NameField = ({ value }: { value: string }) => (
  <Field id="name" label="Votre nom" hint="Les autres participants le verront.">
    {(props) => <TextInput {...props} name="name" autoComplete="name" required maxLength={80} defaultValue={value} />}
  </Field>
);

function Accept({ token, email, name }: { token: string; email: string; name: string }) {
  const [state, action, pending] = useActionState(joinProject, {});
  return (
    <>
      <form action={action} className="mt-6 space-y-5">
        <input type="hidden" name="invitation" value={token} />
        <NameField value={state.name ?? name} />
        {state.error && <Notice tone="error">{state.error}</Notice>}
        <Button type="submit" className="w-full" disabled={pending}>{pending ? "Un instant…" : "Rejoindre le projet"}</Button>
      </form>
      <form action={changeAccount.bind(null, token)} className="mt-6 text-sm text-ink-soft">
        Vous êtes connecté avec {email}.{" "}
        <button type="submit" className={link}>Changer de compte</button>
      </form>
    </>
  );
}

function Credentials({ token, name, isNew }: { token: string; name: string; isNew: boolean }) {
  const [state, action, pending] = useActionState(isNew ? signUp : signIn, {});
  if (state.notice) return <Notice className="mt-6">{state.notice}</Notice>;
  return (
    <form action={action} className="mt-6 space-y-5">
      <input type="hidden" name="invitation" value={token} />
      {isNew && <NameField value={state.name ?? name} />}
      <Field id="email" label="Adresse e-mail">
        {(props) => <TextInput {...props} name="email" type="email" autoComplete="email" required defaultValue={state.email} />}
      </Field>
      <Field id="password" label={isNew ? "Choisissez un mot de passe" : "Mot de passe"} hint={isNew ? "10 caractères minimum." : undefined}>
        {(props) => <TextInput {...props} name="password" type="password" required maxLength={72} autoComplete={isNew ? "new-password" : "current-password"} />}
      </Field>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Un instant…" : isNew ? "Créer mon compte et rejoindre" : "Se connecter et rejoindre"}
      </Button>
    </form>
  );
}
