import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Swatch } from "@/components/charts/swatch";
import { FieldError, inputClass } from "@/components/ui/field";
import { TYPOLOGIES, formatNumber, type Typology } from "@/domain/program";
import { parseFrenchNumber, type BriefFormState } from "./brief-form-state";

const stepper =
  "grid size-10 shrink-0 place-items-center text-ink-soft transition-colors hover:bg-canvas disabled:opacity-35";

export function TypologyInputs({
  state,
  errors,
  onChange,
}: {
  /** En étude, on règle la part de chaque typologie, et non son nombre. */
  state: BriefFormState;
  errors: Record<string, string>;
  onChange: (key: "mix" | "areas", typology: Typology, value: string) => void;
}) {
  const { toStudy } = state;
  /** Les surfaces se lisent d'abord ; on ne montre leurs cases que pour les changer. */
  const [editsAreas, setEditsAreas] = useState(false);
  const showsAreas = editsAreas || TYPOLOGIES.some((t) => errors[`areas.${t}`]);
  const counts = toStudy ? state.shares : state.mix;
  const step = toStudy ? 5 : 1;
  const total = TYPOLOGIES.reduce((sum, t) => sum + (parseFrenchNumber(counts[t]) || 0), 0);
  return (
    <fieldset>
      <legend className="text-sm font-medium">{toStudy ? "Répartition souhaitée" : "Logements par type"}</legend>
      <div className="mt-3 divide-y divide-line border-y border-line">
        {TYPOLOGIES.map((t) => {
          const count = parseFrenchNumber(counts[t]) || 0;
          const [mixError, areaError] = [errors[`mix.${t}`], errors[`areas.${t}`]];
          return (
            <div key={t} className="py-2.5">
              <div className="flex items-center gap-3 @md:gap-6">
                <span className="flex w-11 items-center gap-2 text-sm font-semibold">
                  <Swatch typology={t} />
                  {t}
                </span>
                <div className="flex overflow-hidden rounded-lg border border-line-strong">
                  <button
                    type="button"
                    className={stepper}
                    aria-label={toStudy ? `Diminuer la part de ${t}` : `Retirer un ${t}`}
                    disabled={count <= 0}
                    onClick={() => onChange("mix", t, String(Math.max(0, count - step)))}
                  >
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <input
                    id={`mix.${t}`}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label={toStudy ? `Part de ${t} en pourcentage` : `Nombre de ${t}`}
                    aria-invalid={Boolean(mixError ?? errors.mix)}
                    value={counts[t]}
                    onChange={(e) => onChange("mix", t, e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-12 border-x border-line-strong text-center text-sm font-semibold tabular-nums focus-visible:outline-offset-[-2px]"
                  />
                  <button
                    type="button"
                    className={stepper}
                    aria-label={toStudy ? `Augmenter la part de ${t}` : `Ajouter un ${t}`}
                    onClick={() => onChange("mix", t, String(count + step))}
                  >
                    <Plus className="size-4" aria-hidden />
                  </button>
                </div>
                {toStudy && <span className="-ml-1 text-sm text-ink-soft @md:-ml-4">%</span>}
                {showsAreas ? (
                  <label className="ml-auto flex items-center gap-2 text-sm text-ink-soft">
                    <span className="hidden @md:inline">Surface par logement</span>
                    <input
                      id={`areas.${t}`}
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label={`Surface d'un ${t} en m²`}
                      aria-invalid={Boolean(areaError)}
                      value={state.areas[t]}
                      onChange={(e) => onChange("areas", t, e.target.value)}
                      className={`${inputClass(Boolean(areaError))} max-w-18 text-right tabular-nums`}
                    />
                    m²
                  </label>
                ) : (
                  <span className="ml-auto text-sm text-ink-muted tabular-nums">{state.areas[t]} m²</span>
                )}
              </div>
              {(mixError ?? areaError) && <FieldError>{mixError ?? areaError}</FieldError>}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        Les surfaces sont des hypothèses de départ.{" "}
        {!showsAreas && (
          <button type="button" onClick={() => setEditsAreas(true)} className="font-semibold text-navy underline-offset-4 hover:underline">
            Modifier les surfaces
          </button>
        )}
      </p>
      {toStudy && Math.abs(total - 100) > 0.01 && total > 0 && (
        <p className="mt-1.5 text-xs text-ink-muted">Total : {formatNumber(total)} %. Les parts seront ramenées à 100 %.</p>
      )}
      {errors.mix && <FieldError>{errors.mix}</FieldError>}
    </fieldset>
  );
}
