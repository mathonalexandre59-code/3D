import { layoutBuilding } from "@/domain/building";
import type { Entrance } from "@/server/auth/session";
import { Facade, facadeOf } from "./elevation";
import { EntranceLinks } from "./entrance-links";
import { SAMPLE } from "./sample";

/** L'appel final, au pied du bâtiment, et les mentions de la page. */
export function Closing({ entrance }: { entrance: Entrance }) {
  const layout = layoutBuilding(SAMPLE);
  const { width, levels } = facadeOf(layout);
  const height = levels * 3.2;
  return (
    <>
      <section aria-labelledby="fin-titre" className="lp-closing overflow-clip px-(--lp-gutter) pt-[clamp(4.5rem,10vw,9rem)]">
        <h2 id="fin-titre" className="lp-headline text-navy-deep">
          À vous d&apos;écrire.
        </h2>
        <div className="mt-8 flex flex-wrap items-center gap-x-10 gap-y-6">
          <p className="lp-lead max-w-[36ch] font-medium text-navy-deep">Un nom, un nombre de logements ou un terrain suffisent pour ouvrir votre premier projet.</p>
          <div className="flex flex-wrap gap-3">
            <EntranceLinks entrance={entrance} large />
          </div>
        </div>
        <svg viewBox={`-0.5 ${-height} ${width + 1} ${height}`} aria-hidden className="mt-[clamp(3rem,6vw,6rem)] block w-full">
          <Facade layout={layout} />
        </svg>
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 bg-navy-deep px-(--lp-gutter) py-7 text-sm text-white/80">
        <p className="font-semibold text-white">ARCHI CHAT AI</p>
        <p className="max-w-[80ch]">« Résidence Horizon » est un projet fictif. Maquettes, plans et surfaces sont indicatifs : ils aident à décider et ne remplacent pas une étude d&apos;architecte.</p>
      </footer>
    </>
  );
}
