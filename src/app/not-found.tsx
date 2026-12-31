import { ButtonLink } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <h1 className="font-display text-2xl font-bold">Page introuvable</h1>
        <p className="mt-2 text-ink-soft">
          Ce projet n&apos;existe pas, a été supprimé ou appartient à une autre organisation.
        </p>
        <ButtonLink href="/projets" className="mt-6">Voir mes projets</ButtonLink>
      </div>
    </main>
  );
}
