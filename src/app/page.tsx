import type { Metadata } from "next";
import { Atelier } from "@/features/landing/atelier";
import { Benefits } from "@/features/landing/benefits";
import { Closing } from "@/features/landing/closing";
import { EntranceLinks } from "@/features/landing/entrance-links";
import { Hero } from "@/features/landing/hero";
import { Questions } from "@/features/landing/questions";
import { Rules } from "@/features/landing/rules";
import { showcase } from "@/features/landing/showcase";
import { SiteHeader } from "@/features/landing/site-header";
import { Towns } from "@/features/landing/towns";
import { usualEntrance } from "@/server/auth/session";
import "@/features/landing/landing.css";

export const metadata: Metadata = {
  title: { absolute: "ARCHI CHAT AI, pour les bailleurs sociaux" },
  description:
    "Décrivez votre résidence, elle se dessine sous vos yeux : écrivez ce que vous voulez changer, et les plans, la maquette 3D et les chiffres suivent.",
};

/**
 * Préparée une seule fois, à la mise en ligne, puis envoyée telle quelle à tous les visiteurs : elle s'affiche
 * sans attendre le serveur. Lire ici un cookie ou une adresse ferait échouer la construction du site.
 */
export const dynamic = "error";

/** La page de présentation, publique, avant l'application. Elle s'adresse aux bailleurs sociaux. */
export default async function PresentationPage() {
  const { options, notes, limits, france } = await showcase();
  const usual = usualEntrance();
  return (
    <div className="lp" id="haut">
      <SiteHeader usual={usual} />
      <main>
        <Hero>
          <p className="lp-lead mt-6 max-w-[34ch] text-navy-deep">
            L&apos;assistant IA des bailleurs sociaux. Écrivez ce que vous voulez changer : les plans, la maquette 3D et les chiffres suivent.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <EntranceLinks usual={usual} large />
          </div>
        </Hero>
        <Benefits options={options} notes={notes} />
        <Atelier />
        <Towns france={france} />
        <Rules option={options[0]} limits={limits} />
        <Questions />
      </main>
      <Closing usual={usual} />
    </div>
  );
}
