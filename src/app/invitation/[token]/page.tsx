import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { INVITATION_DAYS } from "@/domain/team";
import { JoinForm } from "@/features/team/join-form";
import { teamStore } from "@/server/team";
import { createSupabaseClient } from "@/server/supabase";

/** L'adresse contient un secret : elle n'est ni indexée, ni transmise au site que l'on ouvre ensuite. */
export const metadata: Metadata = { title: "Invitation à un projet", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function InvitationPage({ params }: PageProps<"/invitation/[token]">) {
  const store = await teamStore();
  if (!store) redirect("/projets");
  const { token } = await params;
  const { data } = await (await createSupabaseClient()).auth.getClaims();
  const email = typeof data?.claims.email === "string" ? data.claims.email : null;
  const [invitation, name] = await Promise.all([store.preview(token), email ? store.name() : null]);
  if (invitation?.joinedProjectId) redirect(`/projets/${invitation.joinedProjectId}`);
  return (
    <main className="mx-auto w-full max-w-sm px-4 py-16 sm:px-0">
      <Link href="/" aria-label="ARCHI CHAT AI, présentation" className="inline-block rounded-md">
        <Logo />
      </Link>
      {invitation ? (
        <>
          <h1 className="font-display mt-8 text-2xl font-bold text-balance [overflow-wrap:anywhere]">Rejoindre «&nbsp;{invitation.project}&nbsp;»</h1>
          <p className="mt-2 text-ink-soft">{invitation.inviter} vous invite à travailler sur ce projet de logements.</p>
          <JoinForm token={token} email={email} name={name ?? invitation.guest} />
        </>
      ) : (
        <>
          <h1 className="font-display mt-8 text-2xl font-bold">Ce lien n&apos;est plus valable</h1>
          <p className="mt-2 text-ink-soft">
            Une invitation sert une seule fois, pendant {INVITATION_DAYS} jours. Celle-ci a déjà été utilisée, a été annulée ou est trop
            ancienne. Demandez-en une nouvelle à la personne qui vous invite.
          </p>
          <ButtonLink href="/projets" variant="secondary" className="mt-6">
            Ouvrir mes projets
          </ButtonLink>
        </>
      )}
    </main>
  );
}
