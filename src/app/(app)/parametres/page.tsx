import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import { Button, ButtonLink } from "@/components/ui/button";
import { formatDollars, plural } from "@/domain/program";
import { AiTest } from "@/features/settings/ai-test";
import { Backups } from "@/features/settings/backups";
import { ResetDemoButton } from "@/features/dashboard/reset-demo-button";
import { aiConfig } from "@/server/ai/config";
import { usageStore } from "@/server/ai/usage";
import { signOut } from "@/server/auth/actions";
import { requireSession } from "@/server/auth/session";
import { MyName } from "@/features/settings/my-name";
import { teamStore } from "@/server/team";
import packageJson from "../../../../package.json";

export const metadata: Metadata = { title: "Paramètres" };

const STORAGE = {
  supabase: ["Base de données en ligne", "Vos projets sont enregistrés dans Supabase. Vous seul y avez accès, avec les personnes que vous invitez."],
  local: ["Fichiers sur cet ordinateur", "Aucun compte n'est nécessaire. Ce mode est réservé au développement."],
  demo: ["Démonstration, sans enregistrement", "Connectez Supabase pour créer des projets et des comptes."],
} as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3 border-t border-line py-7 sm:grid-cols-[14rem_1fr]">
      <h2 className="font-semibold">{title}</h2>
      <div className="space-y-3 text-sm text-ink-soft">{children}</div>
    </section>
  );
}

export default async function SettingsPage() {
  const { mode, email } = await requireSession();
  const config = aiConfig();
  const usage = config && (await (await usageStore()).status());
  const [storageTitle, storageText] = STORAGE[mode];
  const name = await teamStore()
    .then((store) => store?.name() ?? null)
    .catch((e) => (console.error("[équipe] nom illisible :", e), null));
  return (
    <>
      <h1 className="font-display mb-8 text-2xl font-bold sm:text-3xl">Paramètres</h1>
      {email && (
        <Section title="Compte">
          <p className="font-medium text-ink">{email}</p>
          <MyName name={name} />
          <div className="flex flex-wrap gap-3">
            <form action={signOut}>
              <Button type="submit" variant="secondary">Se déconnecter</Button>
            </form>
            <ButtonLink href="/mot-de-passe" variant="quiet">Changer de mot de passe</ButtonLink>
          </div>
        </Section>
      )}
      <Section title="Enregistrement des projets">
        <p className="font-medium text-ink">{storageTitle}</p>
        <p>{storageText}</p>
        {mode !== "demo" && <Backups />}
      </Section>
      <Section title="Assistant IA">
        {config && usage ? (
          <>
            <p className="font-medium text-ink">Connecté à OpenAI</p>
            <p>
              Ce mois-ci : {plural(usage.monthCalls, "demande")} à l&apos;IA, pour {formatDollars(usage.monthCostUsd)} sur
              un budget de {formatDollars(config.monthlyBudgetUsd)}. Au-delà, l&apos;IA se met en pause jusqu&apos;au mois
              suivant. Les demandes simples restent gratuites.
            </p>
            <AiTest />
            <details className="group">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-medium text-navy [&::-webkit-details-marker]:hidden">
                Ce qui est envoyé à l&apos;IA
                <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-2">
                Votre message, les derniers échanges, les chiffres du programme, la surface du terrain, les consignes
                chiffrées, les noms des scénarios et la description du logement ouvert (pièces et meubles). Jamais le nom
                du projet, la ville, ni vos documents.
              </p>
            </details>
          </>
        ) : (
          <>
            <p className="font-medium text-ink">Demandes simples, sans IA</p>
            <p>
              L&apos;assistant comprend les phrases courantes grâce à des règles, sans rien envoyer à un service
              d&apos;IA et sans aucun coût. OpenAI n&apos;est pas connecté.
            </p>
          </>
        )}
      </Section>
      {mode !== "demo" && (
        <Section title="Projet de démonstration">
          <p>
            Avant une présentation, repartez d&apos;une Résidence Horizon neuve : 40 logements, aucune conversation.
            Vos autres projets ne sont pas touchés.
          </p>
          <ResetDemoButton />
        </Section>
      )}
      <Section title="Version">
        <p>ARCHI CHAT AI {packageJson.version}</p>
      </Section>
    </>
  );
}
