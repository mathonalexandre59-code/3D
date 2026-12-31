import { ProgramElevation } from "@/components/charts/program-elevation";
import { Notice } from "@/components/ui/notice";
import { checkProgram, computeMetrics, formatArea, formatEuros, formatNumber, type Program } from "@/domain/program";
import { checkRequirements, isBuiltIn, measureProgram, subjectInfo } from "@/domain/requirements";
import type { Site } from "@/domain/site";
import { CheckLine } from "../requirements/check-row";
import { PlotPreview, SiteThumbnail } from "../site/site-plan";
import { totalUnits, type BriefFormState, type previewProgram } from "./brief-form-state";

/** À côté du formulaire : la parcelle, puis le bâtiment et ses chiffres, au fil de la saisie. */
export function ProgramPreview({ state, site, program, step }: { state: BriefFormState; site: Site | null; program: Program | null; step: "land" | "program" }) {
  const showsPlot = step === "land" || state.toStudy;
  const empty = "grid h-40 place-items-center text-center text-sm text-ink-muted";
  return (
    <aside className="overflow-hidden rounded-xl border border-line bg-surface" aria-label="Aperçu du programme">
      <div className="bg-linear-to-b from-[#eaf0f7] to-[#f7f9fb] p-5">
        {showsPlot ? (
          site ? <PlotPreview site={site} height={190} /> : <p className={empty}>Indiquez la surface du terrain pour voir la parcelle.</p>
        ) : program?.site ? (
          <SiteThumbnail program={program} height={190} />
        ) : program ? (
          <ProgramElevation program={program} height={150} showLabels />
        ) : (
          <p className={empty}>{totalUnits(state) === 0 ? "Ajoutez des logements pour voir leur répartition par niveau." : "Complétez les données chiffrées pour voir l'aperçu."}</p>
        )}
      </div>
      {step === "program" && (
        <div className="space-y-4 p-5">
          {state.toStudy ? (
            <p className="text-sm text-ink-soft">L&apos;application calcule ce qui tient sur le terrain, puis ouvre la comparaison des scénarios. Tout restera modifiable.</p>
          ) : (
            <Summary program={program} />
          )}
        </div>
      )}
    </aside>
  );
}

function Summary({ program }: { program: ReturnType<typeof previewProgram> }) {
  const metrics = program && computeMetrics(program);
  const rows: [string, string][] = [
    ["Logements", metrics ? formatNumber(metrics.totalUnits) : "–"],
    ["Surface habitable", metrics ? formatArea(metrics.habitableArea) : "–"],
    ["Surface moyenne", metrics?.averageUnitArea ? formatArea(metrics.averageUnitArea) : "–"],
  ];
  if (metrics?.estimatedAmount != null) rows.push(["Montant estimatif", formatEuros(metrics.estimatedAmount)]);
  return (
    <>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {program && (program.site || program.requirements.length > 0) && <Gaps program={program} />}
      {metrics &&
        checkProgram(metrics).map((warning) => (
          <Notice key={warning.message} tone="warning">
            {warning.message}
          </Notice>
        ))}
    </>
  );
}

/** Les consignes que le programme de départ ne respecte pas : mieux vaut le savoir avant de créer le projet. */
function Gaps({ program }: { program: Program }) {
  const broken = checkRequirements(measureProgram(program)).filter((c) => c.state === "broken");
  // Ce qui dépend de l'implantation se règle à la création : le bâtiment n'est encore posé que provisoirement.
  const settled = broken.filter(({ requirement }) => !isBuiltIn(requirement) && !subjectInfo(requirement.subject).site);
  return (
    <>
      {settled.length > 0 && (
        <ul aria-label="Consignes non respectées" className="space-y-2">
          {settled.map((check) => (
            <CheckLine key={check.requirement.id} check={check} />
          ))}
        </ul>
      )}
      {broken.length > settled.length && (
        <p className="text-xs text-ink-soft">Emplacement provisoire : à la création, l&apos;application cherche où poser ces logements pour respecter vos consignes.</p>
      )}
      {broken.length === 0 && <p className="text-sm font-semibold text-good">Consignes respectées</p>}
    </>
  );
}
