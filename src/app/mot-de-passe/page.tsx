import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/ui/logo";
import { PasswordForm } from "@/features/auth/password-form";
import { comesFromResetLink, requireSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "Nouveau mot de passe" };

/** Après « Mot de passe oublié ? », ou depuis « Paramètres ». */
export default async function PasswordPage() {
  const { mode, email } = await requireSession();
  if (mode !== "supabase" || !email) redirect("/projets");
  return (
    <main className="mx-auto w-full max-w-sm px-4 py-16 sm:px-0">
      <Link href="/projets" aria-label="ARCHI CHAT AI, mes projets" className="inline-block rounded-md">
        <Logo />
      </Link>
      <h1 className="font-display mt-8 text-2xl font-bold">Nouveau mot de passe</h1>
      <p className="mt-2 text-sm text-ink-soft">Pour le compte {email}.</p>
      <PasswordForm email={email} asksCurrent={!(await comesFromResetLink())} />
    </main>
  );
}
