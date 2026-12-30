import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/ui/logo";
import { Notice } from "@/components/ui/notice";
import { AuthForm } from "@/features/auth/auth-form";
import { storageMode } from "@/server/config";
import { filesToInstall } from "@/server/installation";
import { createSupabaseClient } from "@/server/supabase";

export const metadata: Metadata = { title: "Connexion" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/connexion">) {
  if (storageMode() !== "supabase") redirect("/");
  const { lien } = await searchParams;
  const missing = await filesToInstall(await createSupabaseClient());
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Logo />
        {lien === "a-verifier" && (
          <Notice className="mt-8">
            Ce lien a expiré ou a été ouvert dans un autre navigateur. Essayez de vous connecter :
            votre adresse est peut-être déjà confirmée.
          </Notice>
        )}
        {missing.length > 0 && (
          <Notice tone="warning" className="mt-8">
            <p>
              La base de données n&apos;est pas complète. Dans Supabase, exécutez{" "}
              {missing.length > 1 ? "ces fichiers, dans cet ordre" : "ce fichier"} :
            </p>
            <ol className="mt-2 space-y-1 font-semibold [overflow-wrap:anywhere]">
              {missing.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ol>
          </Notice>
        )}
        <AuthForm />
      </div>
    </main>
  );
}
