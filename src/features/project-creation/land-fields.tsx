import { Field, TextInput } from "@/components/ui/field";
import { formatNumber } from "@/domain/program";
import { SIDES, selectClass } from "../site/site-panel";
import { RULES, parseFrenchNumber, type BriefFormState } from "./brief-form-state";

type Change = (change: (state: BriefFormState) => BriefFormState) => void;

/** Le terrain et ses règles : tout est facultatif, sauf la surface ou les dimensions si l'on veut l'étudier. */
export function LandFields({ state, errors, onChange }: { state: BriefFormState; errors: Record<string, string>; onChange: Change }) {
  const { land } = state;
  const setLand = (key: keyof BriefFormState["land"]) => (event: { target: { value: string } }) =>
    onChange((s) => ({ ...s, land: { ...s.land, [key]: event.target.value } }));
  const [width, depth] = [parseFrenchNumber(land.width), parseFrenchNumber(land.depth)];
  const isMeasured = width > 0 && depth > 0;
  const number = (key: "area" | "width" | "depth", label: string) => (
    <Field id={`land.${key}`} label={label} error={errors[`land.${key}`]}>
      {(props) => <TextInput {...props} inputMode="decimal" value={land[key]} onChange={setLand(key)} disabled={key === "area" && isMeasured} placeholder={key === "area" && isMeasured ? formatNumber(width * depth) : undefined} autoComplete="off" />}
    </Field>
  );
  return (
    <div className="space-y-6">
      <div>
        <div className="grid grid-cols-2 gap-5 @xl:grid-cols-3">
          {number("area", "Surface (m²)")}
          {number("width", "Largeur sur rue (m)")}
          {number("depth", "Profondeur (m)")}
        </div>
        <p className="mt-2 text-xs text-ink-muted">La surface suffit : la forme est alors supposée rectangulaire, et vous la corrigerez dans « Terrain ».</p>
      </div>
      <div className="grid gap-5 @xl:grid-cols-3">
        <Field id="land.street" label="Rue principale">
          {({ id }) => (
            <select id={id} value={land.street} onChange={setLand("street")} className={`${selectClass} h-10`}>
              <option value="">Je ne sais pas</option>
              {SIDES.map(([name, azimuth]) => (
                <option key={azimuth} value={azimuth}>
                  {name} du terrain
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id="land.parking" label="Stationnement">
          {({ id }) => (
            <select id={id} value={land.parking} onChange={setLand("parking")} className={`${selectClass} h-10`}>
              <option value="surface">En surface</option>
              <option value="underground">En sous-sol</option>
            </select>
          )}
        </Field>
        <Field id="land.reference" label="Référence ou adresse" optional>
          {(props) => <TextInput {...props} value={land.reference} onChange={setLand("reference")} maxLength={200} placeholder="AB 123" autoComplete="off" />}
        </Field>
      </div>
      <fieldset className="border-t border-line pt-6">
        <legend className="sr-only">Règles à respecter</legend>
        <h3 className="font-semibold" aria-hidden>
          Règles à respecter
        </h3>
        <p className="mt-1 text-xs text-ink-muted">Celles du plan local d&apos;urbanisme (PLU), à demander en mairie. Laissez vide ce que vous ne connaissez pas.</p>
        <div className="mt-3 grid grid-cols-2 items-end gap-x-5 gap-y-4 @xl:grid-cols-4">
          {RULES.filter((r) => r.subject !== "units").map((rule) => (
            <RuleField key={rule.subject} rule={rule} state={state} errors={errors} onChange={onChange} />
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function RuleField({ rule: { subject, label }, state, errors, onChange }: { rule: (typeof RULES)[number]; state: BriefFormState; errors: Record<string, string>; onChange: Change }) {
  return (
    <Field id={`rules.${subject}`} label={label} error={errors[`rules.${subject}`]}>
      {(props) => (
        <TextInput
          {...props}
          inputMode="decimal"
          autoComplete="off"
          value={state.rules[subject]}
          onChange={(event) => onChange((s) => ({ ...s, rules: { ...s.rules, [subject]: event.target.value } }))}
          className="tabular-nums"
        />
      )}
    </Field>
  );
}
