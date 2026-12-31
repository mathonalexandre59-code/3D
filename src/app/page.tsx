import type { Metadata } from "next";
import { Atelier } from "@/features/landing/atelier";
import { Closing } from "@/features/landing/closing";
import { Hero } from "@/features/landing/hero";
import { Land } from "@/features/landing/land";
import { Needs } from "@/features/landing/needs";
import { LAND_REQUEST, LIMIT_REQUEST, REFUSED_REQUEST } from "@/features/landing/phrases";
import { Problem } from "@/features/landing/problem";
import { Questions } from "@/features/landing/questions";
import { Refusal } from "@/features/landing/refusal";
import { showcase } from "@/features/landing/showcase";
import { SiteHeader } from "@/features/landing/site-header";
import { entrance } from "@/server/auth/session";
import "@/features/landing/landing.css";

export const metadata: Metadata = {
  title: { absolute: "ARCHI CHAT AI : parlez à vos plans" },
  description:
    "Écrivez ce que vous voulez changer : l'IA comprend la phrase, le moteur recalcule le programme, les plans et la maquette 3D. Pour les bailleurs sociaux et les promoteurs.",
};

/** La page de présentation, publique, avant l'application. */
export default async function PresentationPage() {
  const [way, { options, notes, refusal }] = await Promise.all([entrance(), showcase()]);
  return (
    <div className="lp" id="haut">
      <SiteHeader entrance={way} />
      <main>
        <Hero>
          <p className="lp-lead max-w-[34ch] font-medium text-navy-deep">
            Écrivez ce que vous voulez changer. L&apos;IA comprend la phrase, le moteur recalcule le programme, les plans et la maquette 3D. Vous validez.
          </p>
        </Hero>
        <Problem />
        <Atelier />
        <Land options={options} notes={notes} request={LAND_REQUEST} />
        <Refusal option={options[0]} refusal={refusal} said={{ limit: LIMIT_REQUEST, tooMuch: REFUSED_REQUEST }} />
        <Needs />
        <Questions />
      </main>
      <Closing entrance={way} />
    </div>
  );
}
