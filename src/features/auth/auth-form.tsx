"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { requestPasswordReset, signIn, signUp } from "@/server/auth/actions";

type Mode = "signIn" | "signUp" | "reset";
const TITLES: Record<Mode, string> = { signIn: "Connexion", signUp: "Créer un compte", reset: "Mot de passe oublié" };
const link = "font-semibold text-navy underline underline-offset-4";

export function AuthForm({ initialMode = "signIn" }: { initialMode?: "signIn" | "signUp" }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  return (
    <>
      <h1 className="font-display mt-8 text-2xl font-bold">
        {TITLES[mode]}
      </h1>
      {/* `key` repart d'un formulaire vierge quand on change de mode. */}
      {mode === "reset" ? <ResetRequest /> : <Credentials key={mode} mode={mode} onForget={() => setMode("reset")} />}
      <p className="mt-6 text-sm text-ink-soft">
        {mode === "signIn" ? "Pas encore de compte ? " : mode === "signUp" ? "Déjà un compte ? " : ""}
        <button
          type="button"
          className={link}
          onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}
        >
          {mode === "signIn" ? "Créer un compte" : mode === "signUp" ? "Se connecter" : "Retour à la connexion"}
        </button>
      </p>
    </>
  );
}

/** L'adresse suffit : le lien reçu par e-mail fait le reste. */
function ResetRequest() {
  const [state, action, pending] = useActionState(requestPasswordReset, {});
  if (state.notice) return <Notice className="mt-6">{state.notice}</Notice>;
  return (
    <form action={action} className="mt-6 space-y-5">
      <p className="text-sm text-ink-soft">Indiquez votre adresse : vous recevrez un lien pour choisir un nouveau mot de passe.</p>
      <Field id="email" label="Adresse e-mail">
        {(props) => <TextInput {...props} name="email" type="email" autoComplete="email" required defaultValue={state.email} />}
      </Field>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Un instant…" : "Recevoir le lien"}</Button>
    </form>
  );
}

function Credentials({ mode, onForget }: { mode: "signIn" | "signUp"; onForget: () => void }) {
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
      {!isSignUp && (
        <p className="-mt-2 text-sm">
          <button type="button" className={link} onClick={onForget}>Mot de passe oublié ?</button>
        </p>
      )}
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Un instant…" : isSignUp ? "Créer le compte" : "Se connecter"}
      </Button>
    </form>
  );
}
