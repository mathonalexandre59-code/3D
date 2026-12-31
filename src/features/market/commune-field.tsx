import { clsx } from "clsx";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react";
import { TextInput } from "@/components/ui/field";
import type { Commune } from "@/domain/market";
import { findCommunes } from "@/server/market/actions";

/** « Roubaix — 59100, Nord ». Une grande ville a de nombreux codes postaux : on montre le premier. */
const place = ({ postcodes, department }: Commune) =>
  [postcodes.length > 1 ? `${postcodes[0]}…` : postcodes[0], department.name].filter(Boolean).join(", ");

/**
 * Champ de saisie d'une ville, avec les communes officielles proposées au fur et à mesure. Le texte
 * reste libre : seul un choix dans la liste rattache le projet à des données de marché.
 */
export function CommuneField({
  value,
  onType,
  onSelect,
  searchFirst = false,
  search: find = findCommunes,
  disabled = false,
  ...props
}: {
  id: string;
  value: string;
  onType: (text: string) => void;
  onSelect: (commune: Commune) => void;
  /** Cherche dès l'affichage avec le texte présent, et dit quand rien ne correspond. */
  searchFirst?: boolean;
  /** Où chercher : la page de présentation est ouverte sans compte. */
  search?: (query: string) => Promise<Commune[] | null>;
  disabled?: boolean;
  placeholder?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [results, setResults] = useState<Commune[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  /** Le dernier texte cherché : une réponse arrivée en retard est ignorée. */
  const wanted = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const listId = `${props.id}-communes`;

  const search = async (text: string) => {
    wanted.current = text;
    const found = text.trim().length < 2 ? [] : await find(text).catch(() => null);
    if (wanted.current !== text) return;
    setResults(found ?? []);
    setActive(-1);
    setMessage(
      found === null
        ? "La recherche ne répond pas. Vérifiez votre réseau, puis réessayez."
        : found.length === 0 && text.trim().length >= 2
          ? "Aucune commune ne porte ce nom. Essayez son code postal."
          : null,
    );
  };
  const first = useRef(searchFirst ? value : null);
  const searchNow = useEffectEvent((text: string) => search(text).then(() => setOpen(true)));
  useEffect(() => {
    if (first.current) void searchNow(first.current);
    first.current = null;
    return () => clearTimeout(timer.current);
  }, []);

  const type = (text: string) => {
    onType(text);
    setOpen(true);
    clearTimeout(timer.current);
    // Une recherche par pause dans la frappe, pas une par lettre.
    timer.current = setTimeout(() => void search(text), 180);
  };
  const select = (commune: Commune) => {
    clearTimeout(timer.current);
    wanted.current = "";
    setOpen(false);
    setResults([]);
    setMessage(null);
    onSelect(commune);
  };
  const shown = open && results.length > 0;
  const onKeyDown = (event: KeyboardEvent) => {
    if (!shown) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i === -1 && step === -1 ? results.length - 1 : (i + step + results.length) % results.length));
    } else if (event.key === "Enter" && active >= 0) {
      // Choisit la commune, sans envoyer le formulaire.
      event.preventDefault();
      select(results[active]);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="relative" onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
      <TextInput
        {...props}
        value={value}
        disabled={disabled}
        onChange={(event) => type(event.target.value)}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        autoComplete="off"
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
      />
      {shown && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Communes proposées"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-float"
        >
          {results.map((commune, i) => (
            <li
              key={commune.code}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // « mousedown » garde le curseur dans le champ : la liste ne se ferme pas avant le clic.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(commune)}
              onMouseEnter={() => setActive(i)}
              className={clsx("flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-3 py-2 text-sm", i === active && "bg-tint")}
            >
              <span className="font-medium">{commune.name}</span>
              <span className="truncate text-xs text-ink-muted">{place(commune)}</span>
            </li>
          ))}
        </ul>
      )}
      {searchFirst && message && (
        <p role="status" className="mt-1.5 text-xs text-ink-soft">
          {message}
        </p>
      )}
    </div>
  );
}
