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
import { entrance } from "@/server/auth/session";
import "@/features/landing/landing.css";

export const metadata: Metadata = {
  title: { absolute: "ARCHI CHAT AI, pour les bailleurs sociaux" },
  description:
    "Testez votre prochaine opération en une réunion : écrivez ce que vous voulez changer, et les plans, la maquette 3D et les chiffres suivent.",
};

/** La page de présentation, publique, avant l'application. Elle s'adresse aux bailleurs sociaux. */
export default async function PresentationPage() {
  const [way, { options, notes, limits, france }] = await Promise.all([entrance(), showcase()]);
  return (
    <div className="lp" id="haut">
      <SiteHeader entrance={way} />
      <main>
        <Hero>
          <p className="lp-lead mt-6 max-w-[34ch] text-navy-deep">
            L&apos;assistant IA des bailleurs sociaux. Écrivez ce que vous voulez changer : les plans, la maquette 3D et les chiffres suivent.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <EntranceLinks entrance={way} large />
          </div>
        </Hero>
        <Benefits options={options} notes={notes} />
        <Atelier />
        <Towns france={france} />
        <Rules option={options[0]} limits={limits} />
        <Questions />
      </main>
      <Closing entrance={way} />
    </div>
  );
}
