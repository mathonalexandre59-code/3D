import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/ui/logo";
import { Notice } from "@/components/ui/notice";
import { AuthForm } from "@/features/auth/auth-form";
import { storageMode, supabaseConfig } from "@/server/config";
import { filesToInstall, linkedProject } from "@/server/installation";
import { createSupabaseClient } from "@/server/supabase";
import model from "./maquette.webp";

export const metadata: Metadata = { title: "Connexion" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/connexion">) {
  if (storageMode() !== "supabase") redirect("/projets");
  const { lien, compte } = await searchParams;
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(26rem,2fr)_3fr]">
      <div className="mx-auto w-full max-w-sm self-center px-4 py-10 sm:px-0">
        <Link href="/" aria-label="ARCHI CHAT AI, retour à la présentation" className="inline-block rounded-md">
          <Logo />
        </Link>
        {lien === "a-verifier" && (
          <Notice className="mt-8">
            Ce lien a expiré ou a été ouvert dans un autre navigateur. Essayez de vous connecter :
            votre adresse est peut-être déjà confirmée. Pour un nouveau mot de passe, redemandez un lien.
            Invité sur un projet ? Rouvrez ensuite votre lien d&apos;invitation.
          </Notice>
        )}
        {/* Le formulaire n'attend pas cette vérification. */}
        <Suspense>
          <Installation />
        </Suspense>
        <AuthForm initialMode={compte === "nouveau" ? "signUp" : "signIn"} />
      </div>
      <section
        aria-label="Présentation"
        className="hidden min-h-0 flex-col bg-linear-to-b from-[#dfe8f2] to-[#f6f8fb] p-12 lg:flex xl:p-16"
      >
        <p className="font-display max-w-xl text-3xl leading-tight font-bold text-balance xl:text-4xl">
          Modifiez un programme de logements en une phrase
        </p>
        <p className="mt-4 max-w-md text-ink-soft">
          Les chiffres et la maquette 3D se mettent à jour ensemble, et rien ne change sans votre accord.
        </p>
        <div className="relative my-6 flex-1">
          <Image src={model} alt="Maquette 3D de la Résidence Horizon" fill priority sizes="60vw" className="object-contain" />
        </div>
        <p className="text-xs text-ink-muted">Résidence Horizon, projet fictif. Volumétrie indicative.</p>
      </section>
    </main>
  );
}

/** Ce qu'il reste à installer dans la base, s'il manque quelque chose. */
async function Installation() {
  const missing = await filesToInstall(await createSupabaseClient());
  if (missing.length === 0) return null;
  const project = linkedProject(supabaseConfig()?.url ?? "");
  return (
    <Notice tone="warning" className="mt-8">
      <p>
        La base de données n&apos;est pas prête. Dans Supabase, exécutez{" "}
        {missing.length > 1 ? "ces fichiers, dans cet ordre" : "ce fichier"} :
      </p>
      <ol className="mt-2 space-y-1 font-semibold [overflow-wrap:anywhere]">
        {missing.map((file) => (
          <li key={file}>{file}</li>
        ))}
      </ol>
      {project && (
        <p className="mt-2 [overflow-wrap:anywhere]">
          Le site est relié au projet <strong className="font-semibold">{project.id}</strong>.{" "}
          <a className="font-semibold underline underline-offset-4" href={project.sqlEditor} target="_blank" rel="noreferrer">
            Ouvrir son éditeur SQL
          </a>
        </p>
      )}
    </Notice>
  );
}
