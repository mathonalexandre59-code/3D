"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { signIn, signUp } from "@/server/auth/actions";

export function AuthForm({ initialMode = "signIn" }: { initialMode?: "signIn" | "signUp" }) {
  const [mode, setMode] = useState(initialMode);
  return (
    <>
      <h1 className="font-display mt-8 text-2xl font-bold">
        {mode === "signIn" ? "Connexion" : "Créer un compte"}
      </h1>
      {/* `key` repart d'un formulaire vierge quand on change de mode. */}
      <Credentials key={mode} mode={mode} />
      <p className="mt-6 text-sm text-ink-soft">
        {mode === "signIn" ? "Pas encore de compte ? " : "Déjà un compte ? "}
        <button
          type="button"
          className="font-semibold text-navy underline underline-offset-4"
          onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}
        >
          {mode === "signIn" ? "Créer un compte" : "Se connecter"}
        </button>
      </p>
    </>
  );
}

function Credentials({ mode }: { mode: "signIn" | "signUp" }) {
  const isSignUp = mode === "signUp";
  const [state, action, pending] = useActionState(isSignUp ? signUp : signIn, {});
  if (state.notice) return <Notice className="mt-6">{state.notice}</Notice>;
  return (
    <form action={action} className="mt-6 space-y-5">
      {isSignUp && (
        <Field id="organization" label="Organisation" hint="Vos projets lui seront rattachés.">
          {(props) => <TextInput {...props} name="organization" autoComplete="organization" required maxLength={120} defaultValue={state.organization} />}
        </Field>
      )}
      <Field id="email" label="Adresse e-mail">
        {(props) => <TextInput {...props} name="email" type="email" autoComplete="email" required defaultValue={state.email} />}
      </Field>
      <Field id="password" label="Mot de passe" hint={isSignUp ? "10 caractères minimum." : undefined}>
        {(props) => (
          <TextInput {...props} name="password" type="password" required maxLength={72} autoComplete={isSignUp ? "new-password" : "current-password"} />
        )}
      </Field>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Un instant…" : isSignUp ? "Créer le compte" : "Se connecter"}
      </Button>
    </form>
  );
}
