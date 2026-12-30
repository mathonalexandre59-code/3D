/** Mise en forme française des valeurs métier. */

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const roundedNumber = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const euros = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

export const floorLabel = (floor: number) => (floor === 0 ? "RDC" : `R+${floor}`);
export const formatNumber = (value: number) => number.format(value);
export const formatArea = (value: number) => `${oneDecimal.format(value)} m²`;
export const formatRoundArea = (value: number) => `${roundedNumber.format(value)} m²`;
export const formatPercent = (value: number) => percent.format(value);
export const formatEuros = (value: number) => euros.format(value);
/** Coûts de l'IA : OpenAI facture en dollars, souvent moins d'un centime par demande. */
export const formatDollars = (value: number) =>
  value.toLocaleString("fr-FR", {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: value > 0 && value < 0.1 ? 4 : 2,
  });
export const plural = (count: number, singular: string, pluralForm = `${singular}s`) =>
  `${formatNumber(count)} ${count > 1 ? pluralForm : singular}`;
