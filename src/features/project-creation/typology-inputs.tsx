import { Minus, Plus } from "lucide-react";
import { Swatch } from "@/components/charts/swatch";
import { FieldError, inputClass } from "@/components/ui/field";
import { TYPOLOGIES, type Typology } from "@/domain/program";
import { parseFrenchNumber, type BriefFormState } from "./brief-form-state";

const stepper =
  "grid size-10 shrink-0 place-items-center text-ink-soft transition-colors hover:bg-canvas disabled:opacity-35";

export function TypologyInputs({
  state,
  errors,
  onChange,
}: {
  state: BriefFormState;
  errors: Record<string, string>;
  onChange: (key: "mix" | "areas", typology: Typology, value: string) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">Typologies</legend>
      <p className="mt-1 text-xs text-ink-muted">
        Les surfaces proposées sont des hypothèses de départ, à ajuster selon votre cahier des charges.
      </p>
      <div className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
        {TYPOLOGIES.map((t) => {
          const count = parseFrenchNumber(state.mix[t]) || 0;
          const [mixError, areaError] = [errors[`mix.${t}`], errors[`areas.${t}`]];
          return (
            <div key={t} className="px-4 py-3">
              <div className="flex items-center gap-3 @md:gap-6">
                <span className="flex w-11 items-center gap-2 text-sm font-semibold">
                  <Swatch typology={t} />
                  {t}
                </span>
                <div className="flex overflow-hidden rounded-lg border border-line-strong">
                  <button
                    type="button"
                    className={stepper}
                    aria-label={`Retirer un ${t}`}
                    disabled={count <= 0}
                    onClick={() => onChange("mix", t, String(count - 1))}
                  >
                    <Minus className="size-4" aria-hidden />
                  </button>
                  <input
                    id={`mix.${t}`}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label={`Nombre de ${t}`}
                    aria-invalid={Boolean(mixError ?? errors.mix)}
                    value={state.mix[t]}
                    onChange={(e) => onChange("mix", t, e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-12 border-x border-line-strong text-center text-sm font-semibold tabular-nums focus-visible:outline-offset-[-2px]"
                  />
                  <button
                    type="button"
                    className={stepper}
                    aria-label={`Ajouter un ${t}`}
                    onClick={() => onChange("mix", t, String(count + 1))}
                  >
                    <Plus className="size-4" aria-hidden />
                  </button>
                </div>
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
              </div>
              {(mixError ?? areaError) && <FieldError>{mixError ?? areaError}</FieldError>}
            </div>
          );
        })}
      </div>
      {errors.mix && <FieldError>{errors.mix}</FieldError>}
    </fieldset>
  );
}
