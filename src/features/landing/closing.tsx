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
      <section aria-labelledby="fin-titre" className="lp-closing overflow-clip px-(--lp-gutter) pt-(--lp-space)">
        <h2 id="fin-titre" className="lp-headline text-navy-deep">
          Testez votre <span className="sm:whitespace-nowrap">prochaine opération.</span>
        </h2>
        <p className="lp-lead mt-6 max-w-[40ch] text-navy-deep">Un nom et un nombre de logements suffisent pour commencer.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <EntranceLinks entrance={entrance} large />
        </div>
        <svg viewBox={`-0.5 ${-height} ${width + 1} ${height}`} aria-hidden className="mt-[clamp(3rem,6vw,6rem)] block w-full">
          <Facade layout={layout} />
        </svg>
      </section>
      <footer className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 bg-navy-deep px-(--lp-gutter) py-7 text-sm text-white/80">
        <p className="font-semibold text-white">ARCHI CHAT AI</p>
        <p className="max-w-[80ch]">Projets fictifs. Maquettes, plans et surfaces indicatifs : ils ne remplacent pas une étude d&apos;architecte.</p>
      </footer>
    </>
  );
}
