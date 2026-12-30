"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <h1 className="font-display text-2xl font-bold">La page n&apos;a pas pu s&apos;afficher</h1>
        <p className="mt-2 text-ink-soft">
          Vos projets enregistrés ne sont pas affectés. Vérifiez votre connexion, puis réessayez.
        </p>
        <Button className="mt-6" onClick={reset}>Réessayer</Button>
      </div>
    </main>
  );
}
