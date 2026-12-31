import { BookOpenText, MapPinned, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { zonesOf } from "@/domain/land";
import { formatNumber } from "@/domain/program";
import { parcelName, siteArea } from "@/domain/site";
import { Action } from "../interior/action";
import { SIDES, selectClass } from "../site/site-parts";
import { RULES, parseFrenchNumber, type BriefFormState } from "./brief-form-state";

type Change = (change: (state: BriefFormState) => BriefFormState) => void;

/** Le terrain et ses règles : tout est facultatif, sauf la surface ou les dimensions si l'on veut l'étudier. */
export function LandFields({ state, errors, onChange, onOpenMap, onOpenRules }: {
  state: BriefFormState;
  errors: Record<string, string>;
  onChange: Change;
  onOpenMap: () => void;
  onOpenRules: () => void;
}) {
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
  const { facts } = land;
  const zones = zonesOf(facts?.land ?? null);
  const parking = (
    <Field id="land.parking" label="Stationnement">
      {({ id }) => (
        <select id={id} value={land.parking} onChange={setLand("parking")} className={`${selectClass} h-10`}>
          <option value="surface">En surface</option>
          <option value="underground">En sous-sol</option>
        </select>
      )}
    </Field>
  );
  return (
    <div className="space-y-6">
      {facts ? (
        <section aria-label="Parcelle choisie" className="rounded-xl border border-line p-5">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <h3 className="font-semibold">
                {facts.land.parcels.length > 1 ? "Parcelles" : "Parcelle"} {facts.land.parcels.slice(0, 4).map((p) => parcelName(p.id)).join(", ")}
                {facts.land.parcels.length > 4 && ` et ${facts.land.parcels.length - 4} autres`}
              </h3>
              <p className="mt-0.5 text-sm text-ink-soft">{facts.land.address || facts.land.commune.name}</p>
            </div>
            <div className="flex gap-1.5">
              <Action icon={MapPinned} onClick={onOpenMap}>
                Changer
              </Action>
              <Action icon={X} onClick={() => onChange((s) => ({ ...s, land: { ...s.land, facts: null } }))}>
                Retirer
              </Action>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
            {(
              [
                ["Surface", `${formatNumber(Math.round(siteArea(facts)))} m²`],
                ["Zone du PLU", zones.map((z) => z.code).join(", ") || "Non trouvée"],
                ["Contraintes", String(facts.land.constraints.filter((c) => c.kind !== "zoning").length)],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-ink-muted">Cadastre, urbanisme et risques lus sur les sites de l&apos;État. Le détail se trouve ensuite dans « Terrain ».</p>
        </section>
      ) : (
        <>
          <section aria-label="Retrouver la parcelle" className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-xl border border-line bg-tint/50 p-5">
            <div className="min-w-56 flex-1">
              <h3 className="font-semibold">Vous connaissez l&apos;adresse ?</h3>
              <p className="mt-1 text-sm text-ink-soft">Sa vraie forme, ses voisins, sa zone du PLU et ses risques sont retrouvés sur la carte.</p>
            </div>
            <Button onClick={onOpenMap}>
              <MapPinned className="size-4" aria-hidden />
              Trouver la parcelle
            </Button>
          </section>
          <div>
            <h3 className="font-semibold">Sinon, ses mesures</h3>
            <div className="mt-3 grid grid-cols-2 gap-5 @xl:grid-cols-3">
              {number("area", "Surface (m²)")}
              {number("width", "Largeur sur rue (m)")}
              {number("depth", "Profondeur (m)")}
            </div>
            <p className="mt-2 text-xs text-ink-muted">La surface suffit : la forme est alors supposée rectangulaire, et vous la corrigerez dans « Terrain ».</p>
          </div>
        </>
      )}
      <div className="grid gap-5 @xl:grid-cols-3">
        {!facts && (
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
        )}
        {parking}
        {!facts && (
          <Field id="land.reference" label="Référence ou adresse" optional>
            {(props) => <TextInput {...props} value={land.reference} onChange={setLand("reference")} maxLength={200} placeholder="AB 123" autoComplete="off" />}
          </Field>
        )}
      </div>
      <fieldset className="border-t border-line pt-6">
        <legend className="sr-only">Règles à respecter</legend>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 className="font-semibold" aria-hidden>
            Règles à respecter
          </h3>
          <Action icon={BookOpenText} onClick={onOpenRules}>
            {zones.length > 0 ? `Lire le règlement de la zone ${zones[0].code}` : "Lire un règlement en PDF"}
          </Action>
        </div>
        <p className="mt-1 text-xs text-ink-muted">Celles du plan local d&apos;urbanisme (PLU). Laissez vide ce que vous ne connaissez pas.</p>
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
