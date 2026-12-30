import { useMemo } from "react";
import { formatNumber, plural, type Program } from "@/domain/program";
import { checkRequirements, measureProgram } from "@/domain/requirements";
import { siteArea } from "@/domain/site";
import { CheckLine } from "../requirements/check-row";
import { SiteThumbnail } from "./site-plan";

/** Le terrain et les consignes en quelques lignes, dans la synthèse du projet. */
export function GroundSummary({ program, onOpenSite, onOpenRequirements }: { program: Program; onOpenSite: () => void; onOpenRequirements: () => void }) {
  const measured = useMemo(() => measureProgram(program), [program]);
  const checks = useMemo(() => checkRequirements(measured), [measured]);
  const broken = checks.filter((c) => c.state === "broken");
  const met = checks.filter((c) => c.state === "met").length;
  const unknown = checks.length - broken.length - met;
  const link = "text-sm font-semibold text-navy underline-offset-4 hover:underline";
  return (
    <>
      {program.site && measured.site ? (
        <>
          <SiteThumbnail program={program} height={150} />
          <p className="mt-2 mb-3 text-sm text-ink-soft tabular-nums">
            {formatNumber(siteArea(program.site))} m², {plural(measured.site.spaces, "place")}, {Math.round((measured.site.green / measured.site.area) * 100)} % d&apos;espaces verts
          </p>
        </>
      ) : (
        <p className="mb-2 text-sm text-ink-soft">Indiquez le terrain pour étudier ce que l&apos;on peut y construire.</p>
      )}
      {checks.length > 0 && (
        <p className="text-sm">
          {[plural(met, "consigne respectée", "consignes respectées"), broken.length > 0 ? plural(broken.length, "écart") : "", unknown > 0 ? `${unknown} à vérifier` : ""].filter(Boolean).join(", ")}
        </p>
      )}
      {broken.length > 0 && <ul className="mt-1">{broken.slice(0, 4).map((check) => <CheckLine key={check.requirement.id} check={check} />)}</ul>}
      <div className="mt-3 flex gap-4">
        <button type="button" onClick={onOpenSite} className={link}>
          {program.site ? "Ouvrir le terrain" : "Renseigner le terrain"}
        </button>
        <button type="button" onClick={onOpenRequirements} className={link}>
          {program.requirements.length > 0 ? "Voir les consignes" : "Ajouter des consignes"}
        </button>
      </div>
    </>
  );
}
