"use client";

import { clsx } from "clsx";
import { ArrowLeftRight, ChevronDown, ClipboardCheck, Copy, Eraser, FlipHorizontal2, Layers, LayoutPanelLeft, Lightbulb, PenLine, RotateCw, Ruler, Sofa, SquareSplitHorizontal, Trash2, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Tabs } from "@/components/ui/tabs";
import { ORIGINS } from "@/domain/design";
import {
  addDoor,
  addItem,
  clearItems,
  divideRoom,
  duplicateItem,
  FIXTURE_LABELS,
  FLOOR_LABELS,
  FLOORS,
  FURNITURE,
  FURNITURE_GROUPS,
  FURNITURE_TYPES,
  isBearing,
  itemsIn,
  joinRooms,
  moveWall,
  neighboursOf,
  PAINT_LABELS,
  PAINTS,
  placeDoors,
  refurnish,
  resizeDoor,
  ROOM_KINDS,
  roomAt,
  roomsBeside,
  ROOMS,
  setRoom,
  setWallNature,
  spanOf,
  turnItem,
  updateDoor,
  updateFixture,
  wallLock,
  wallRange,
  type Certainty,
  type Room,
  type RoomKind,
} from "@/domain/interior";
import { formatArea } from "@/domain/program";
import { AnalysisTab } from "../design/analysis-tab";
import { VariantsTab } from "../design/variants-tab";
import { Action } from "./action";
import { FLOOR_COLORS, PAINT_COLORS } from "./colors";
import { FurnitureIcon } from "./furniture-symbol";
import { DRAG_TYPE, meters } from "./plan-editor";
import type { OpenStudio, Selection, StudioTab } from "./use-studio";

const TABS = [
  ["furnish", "Meubler"],
  ["rooms", "Pièces"],
  ["variants", "Variantes"],
  ["analysis", "Analyse"],
] as const satisfies readonly (readonly [StudioTab, string])[];
const ICONS: Record<StudioTab, LucideIcon> = { furnish: Sofa, rooms: LayoutPanelLeft, variants: Lightbulb, analysis: ClipboardCheck };

/** Le nombre de points à regarder dans « Analyse ». */
function Warnings({ studio }: { studio: OpenStudio }) {
  const count = studio.findings.filter((f) => f.level !== "info").length;
  if (count === 0) return null;
  return <span className={clsx("rounded-full px-1.5 text-xs tabular-nums", studio.blocking.length > 0 ? "bg-danger-tint text-danger" : "bg-warning-tint text-warning-ink")}>{count}</span>;
}

/** Le panneau refermé : quatre outils, à droite du plan. */
export function StudioTools({ studio }: { studio: OpenStudio }) {
  return (
    <div role="group" aria-label="Outils du logement" className="flex h-full flex-col gap-1 p-1.5">
      {TABS.map(([tab, name]) => {
        const Icon = ICONS[tab];
        return (
          <button
            key={tab}
            type="button"
            onClick={() => studio.setTab(tab)}
            className="relative flex flex-col items-center gap-1.5 rounded-lg py-3 text-xs font-semibold text-ink-soft transition-colors hover:bg-tint hover:text-navy"
          >
            <Icon className="size-5" aria-hidden />
            {name}
            {tab === "analysis" && (
              <span className="absolute top-1.5 right-1.5">
                <Warnings studio={studio} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Le panneau de droite d'un logement, ouvert à la demande. Ce que l'on choisit sur le plan se règle
 * en haut de « Meubler » ou de « Pièces » ; les deux autres onglets le rappellent sur une ligne.
 */
export function Inspector({
  studio,
  similarCount,
  onReset,
  onApplyToSimilar,
  onShowPlan,
  onOpenRules,
  onReviseSurvey,
}: {
  studio: OpenStudio;
  /** Nombre d'autres logements du même modèle. */
  similarCount: number;
  onReset: () => void;
  onApplyToSimilar: () => void;
  /** Sur téléphone, le plan est sur un autre écran que ce panneau. */
  onShowPlan: () => void;
  onOpenRules: () => void;
  /** Rouvre le calque d'un logement redessiné. `null` si le plan importé a été supprimé. */
  onReviseSurvey: (() => void) | null;
}) {
  const { tab, setTab, selection } = studio;
  const edits = tab === "furnish" || tab === "rooms";
  // Un mur ou une porte n'a rien à voir avec les meubles : on ne montre que ses réglages.
  const showsCatalogue = selection === null || selection.type === "item" || selection.type === "room";
  return (
    <div className="flex h-full flex-col">
      <Tabs
        id="studio"
        label="Aménagement"
        tabs={TABS}
        value={tab}
        onChange={(next) => {
          // Choisir « Meubler », c'est vouloir les meubles : un mur ou une porte ne les cache plus.
          if (next === "furnish" && !showsCatalogue) studio.select(null);
          setTab(next);
        }}
        badges={{ analysis: <Warnings studio={studio} /> }}
        onClose={studio.closePanel}
      />
      <div id={`studio-panel-${tab}`} role="tabpanel" aria-labelledby={`studio-tab-${tab}`} className="relative min-h-0 flex-1 overflow-y-auto">
        {selection && (edits ? <SelectionCard studio={studio} /> : <SelectionLine studio={studio} />)}
        {tab === "furnish" && showsCatalogue && <Catalogue studio={studio} />}
        {tab === "rooms" && <RoomList studio={studio} similarCount={similarCount} onReset={onReset} onApplyToSimilar={onApplyToSimilar} onReviseSurvey={onReviseSurvey} />}
        {tab === "variants" && <VariantsTab studio={studio} onShowPlan={onShowPlan} />}
        {tab === "analysis" && <AnalysisTab studio={studio} onOpenRules={onOpenRules} />}
      </div>
    </div>
  );
}

// ─────────────────────────── Sélection ───────────────────────────

function Card({ title, detail, onClose, children }: { title: string; detail?: string; onClose: () => void; children: ReactNode }) {
  return (
    <section aria-label="Sélection" className="border-b border-line px-5 pt-4 pb-5 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Fermer la sélection" title="Fermer (Échap)" className="-mt-1 -mr-2 rounded-md p-1.5 text-ink-muted hover:bg-canvas hover:text-ink">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {detail && <p className="mt-0.5 text-sm text-ink-soft">{detail}</p>}
      <div className="mt-3.5 flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

/** Dans « Variantes » et « Analyse » : ce qui est choisi, sans prendre la place de la liste. */
function SelectionLine({ studio }: { studio: OpenStudio }) {
  const { selection, plan, rooms } = studio;
  const name =
    selection?.type === "room"
      ? rooms.find((r) => r.id === selection.id)?.name
      : selection?.type === "item"
        ? plan.items.filter((i) => i.id === selection.id).map((i) => FURNITURE[i.type].label)[0]
        : selection?.type === "door"
          ? "Porte"
          : selection?.type === "fixture"
            ? plan.fixtures.filter((f) => f.id === selection.id).map((f) => FIXTURE_LABELS[f.kind])[0]
            : plan.walls.some((w) => w.id === selection?.id && isBearing(w)) ? "Mur porteur" : "Cloison";
  if (!name) return null;
  return (
    <p className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-tint px-5 py-2 text-sm">
      <span className="min-w-0 truncate font-medium">{name}</span>
      <button type="button" onClick={() => studio.setTab("furnish")} className="shrink-0 font-semibold text-navy underline-offset-4 hover:underline">
        Modifier
      </button>
    </p>
  );
}

/** Les réglages de ce que l'on vient de choisir sur le plan. */
export function SelectionCard({ studio }: { studio: OpenStudio }) {
  const { selection, plan, rooms, settled, shell, edit } = studio;
  if (!selection) return null;
  const close = () => studio.select(null);
  const remove = (label = "Supprimer") => (
    <Action icon={Trash2} onClick={studio.removeSelected}>
      {label}
    </Action>
  );
  switch (selection.type) {
    case "item": {
      const item = plan.items.find((i) => i.id === selection.id);
      if (!item) return null;
      const { label, width, depth } = FURNITURE[item.type];
      const duplicate = () => {
        const copy = duplicateItem(settled, shell, item.id);
        if (!copy) return;
        edit(copy.plan);
        studio.select({ type: "item", id: copy.itemId });
      };
      return (
        <Card onClose={close} title={label} detail={`${meters(width)} × ${meters(depth)} · ${roomAt(rooms, item)?.name ?? ""}`}>
          <Action icon={RotateCw} onClick={() => edit(turnItem(settled, shell, item.id))}>
            Tourner
          </Action>
          <Action icon={Copy} onClick={duplicate}>
            Dupliquer
          </Action>
          {remove()}
        </Card>
      );
    }
    case "wall": {
      const wall = plan.walls.find((w) => w.id === selection.id);
      if (!wall) return null;
      const span = spanOf(wall);
      const range = wallRange(settled, shell, wall.id)!;
      const bearing = isBearing(wall);
      const lock = wallLock(settled, wall.id);
      const setNature = (role: "partition" | "bearing", confirmed: boolean) => edit(setWallNature(settled, shell, wall.id, role, confirmed ? "confirmed" : "declared"));
      const door = () => {
        const added = addDoor(settled, wall.id, selection.along);
        if (!added) return;
        edit(added.plan);
        studio.select({ type: "door", id: added.doorId });
      };
      return (
        <Card
          onClose={close}
          title={bearing ? "Mur porteur" : "Cloison"}
          detail={`${meters(span.to - span.from)} de long. ${bearing ? "Il ne se déplace pas et ne se supprime pas : il soutient le bâtiment." : lock ? "Elle rejoint un mur porteur : elle ne peut pas bouger." : "Faites-la glisser pour la déplacer."}`}
        >
          <Choice label="Nature du mur" value={bearing ? "bearing" : "partition"} options={{ partition: "Cloison", bearing: "Mur porteur" }} onChange={(role) => setNature(role, false)} />
          <Certain origin={wall.certainty ?? "assumed"} onChange={(confirmed) => setNature(bearing ? "bearing" : "partition", confirmed)} />
          {!lock && <label className="flex w-full items-center gap-3 text-xs font-medium text-ink-soft">
            Position
            <input
              type="range"
              min={range[0]}
              max={range[1]}
              step={0.05}
              value={span.line}
              onChange={(e) => edit(moveWall(settled, shell, wall.id, Number(e.target.value)))}
              className="min-w-0 flex-1 accent-navy"
            />
            <span className="w-14 text-right tabular-nums">{meters(span.line)}</span>
          </label>}
          <Action icon={SquareSplitHorizontal} onClick={door}>
            Ajouter une porte
          </Action>
          {!bearing && remove("Supprimer cette partie")}
        </Card>
      );
    }
    case "fixture": {
      const fixture = plan.fixtures.find((f) => f.id === selection.id);
      if (!fixture) return null;
      const change = (value: Parameters<typeof updateFixture>[3]) => edit(updateFixture(settled, shell, fixture.id, value));
      return (
        <Card
          onClose={close}
          title={FIXTURE_LABELS[fixture.kind]}
          detail={`${roomAt(rooms, fixture)?.name ?? ""}. ${fixture.kind === "column" ? "Un poteau soutient le bâtiment" : "Une gaine dessert tous les niveaux"} : faites glisser ce repère à sa vraie place, puis organisez le plan autour.`}
        >
          <div key={fixture.id} className="grid w-full grid-cols-2 gap-2">
            <SizeInput label="Largeur" value={fixture.width} onChange={(width) => change({ width })} />
            <SizeInput label="Profondeur" value={fixture.depth} onChange={(depth) => change({ depth })} />
          </div>
          <Certain origin={fixture.certainty} onChange={(confirmed) => change({ certainty: confirmed ? "confirmed" : "declared" })} />
          {remove()}
        </Card>
      );
    }
    case "door":
      return <DoorCard studio={studio} selection={selection} remove={remove()} />;
    case "room": {
      const room = rooms.find((r) => r.id === selection.id);
      return room ? <RoomCard key={room.id} studio={studio} room={room} /> : null;
    }
  }
}

/** Deux ou trois choix qui s'excluent. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex w-full rounded-lg border border-line bg-surface p-0.5">
      {(Object.keys(options) as T[]).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => value !== option && onChange(option)}
          className={clsx("flex-1 rounded-md px-1 py-1.5 text-xs font-semibold", value === option ? "bg-navy text-white" : "text-ink-soft hover:bg-canvas")}
        >
          {options[option]}
        </button>
      ))}
    </div>
  );
}

/** Ce que l'on sait de cet élément. L'application ne passe jamais d'elle-même à « confirmé ». */
function Certain({ origin, onChange }: { origin: Certainty; onChange: (confirmed: boolean) => void }) {
  return (
    <label className="flex w-full items-start gap-2 text-xs text-ink-soft">
      <input type="checkbox" checked={origin === "confirmed"} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-navy" />
      <span>
        Confirmé par un professionnel ou un plan de structure
        {origin !== "confirmed" && <span className="block text-ink-muted">{ORIGINS[origin].help}</span>}
      </span>
    </label>
  );
}

function SizeInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="text-xs font-medium text-ink-soft">
      {label} (m)
      <input
        key={value}
        type="number"
        min={0.1}
        max={3}
        step={0.05}
        defaultValue={value}
        onBlur={(e) => {
          const next = e.target.valueAsNumber;
          if (Number.isFinite(next) && next !== value) onChange(next);
          else e.target.value = String(value);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink tabular-nums"
      />
    </label>
  );
}

const DOOR_KINDS = { hinged: "Battante", sliding: "Coulissante", opening: "Passage libre" } as const;

function DoorCard({ studio, selection, remove }: { studio: OpenStudio; selection: Selection; remove: ReactNode }) {
  const { settled, rooms, edit } = studio;
  const placed = placeDoors(settled).find((d) => d.door.id === selection.id);
  if (!placed) return null;
  const { door } = placed;
  const beside = roomsBeside(rooms, placed).map((r) => r?.name ?? "extérieur");
  return (
    <Card onClose={() => studio.select(null)} title={door.kind === "opening" ? "Passage" : "Porte"} detail={`Entre ${beside.join(" et ")}`}>
      <Choice label="Type de porte" value={door.kind} options={DOOR_KINDS} onChange={(kind) => edit(updateDoor(settled, door.id, { kind }))} />
      <label className="flex w-full items-center gap-3 text-xs font-medium text-ink-soft">
        Largeur
        <input
          type="range"
          min={0.6}
          max={3}
          step={0.05}
          value={door.width}
          onChange={(e) => edit(resizeDoor(settled, door.id, Number(e.target.value)))}
          className="min-w-0 flex-1 accent-navy"
        />
        <span className="w-14 text-right tabular-nums">{meters(door.width)}</span>
      </label>
      {door.kind === "hinged" && (
        <>
          <Action icon={ArrowLeftRight} onClick={() => edit(updateDoor(settled, door.id, { swing: door.swing === 1 ? -1 : 1 }))}>
            Ouvrir de l&apos;autre côté
          </Action>
          <Action icon={FlipHorizontal2} onClick={() => edit(updateDoor(settled, door.id, { hinge: door.hinge === "start" ? "end" : "start" }))}>
            Inverser les gonds
          </Action>
        </>
      )}
      {remove}
    </Card>
  );
}

function Swatches<T extends string>({ label, values, colors, labels, value, onChange }: {
  label: string;
  values: readonly T[];
  colors: Record<T, string>;
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5">
      <span className="w-9 text-xs font-medium text-ink-soft">{label}</span>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          title={labels[v]}
          aria-label={labels[v]}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={clsx("size-6 rounded-full border border-ink/15", value === v && "ring-2 ring-navy ring-offset-2")}
          style={{ background: colors[v] }}
        />
      ))}
    </div>
  );
}

const field = "mt-1 h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink";

function RoomCard({ studio, room }: { studio: OpenStudio; room: Room }) {
  const { settled, shell, edit, select } = studio;
  const [name, setName] = useState(room.labels.length === 1 ? (room.labels[0].name ?? "") : "");
  const [showsMore, setShowsMore] = useState(false);
  const change = (value: Parameters<typeof setRoom>[2]) => {
    // La pièce peut n'avoir encore aucune étiquette : sa clé change alors avec elle.
    const next = setRoom(settled, room, value);
    edit(next);
    if (room.labels.length === 0) select({ type: "room", id: next.rooms.at(-1)!.id });
  };
  const divide = () => {
    const divided = divideRoom(settled, shell, room.id);
    if (!divided) return;
    edit(divided.plan);
    select({ type: "wall", id: divided.wallId, along: 0 });
  };
  const count = itemsIn(settled, room).length;
  const neighbours = neighboursOf(settled, shell, room.id);
  const { x0, x1, y0, y1 } = room.bounds;
  const isRectangle = room.cells.reduce((sum, c) => sum + (c.x1 - c.x0) * (c.y1 - c.y0), 0) > (x1 - x0) * (y1 - y0) - 0.01;
  return (
    <Card onClose={() => select(null)} title={room.name} detail={`${formatArea(Math.round(room.area * 10) / 10)}${isRectangle ? `, ${meters(x1 - x0)} × ${meters(y1 - y0)}` : ""}`}>
      <label className="w-full text-xs font-medium text-ink-soft">
        Usage
        <select value={room.labels.length > 1 ? "" : room.kind} onChange={(e) => change({ kind: e.target.value as RoomKind })} className={field}>
          {room.labels.length > 1 && <option value="">Plusieurs usages</option>}
          {ROOM_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {ROOMS[kind].label}
            </option>
          ))}
        </select>
      </label>
      <Action icon={SquareSplitHorizontal} onClick={divide}>
        Diviser en deux
      </Action>
      <Action icon={Sofa} onClick={() => edit(refurnish(settled, shell, room.id))}>
        {count === 0 ? "Meubler" : "Remeubler"}
      </Action>
      <Action icon={Eraser} disabled={count === 0} onClick={() => edit(clearItems(settled, room))}>
        Vider
      </Action>
      <details className="group w-full" open={showsMore} onToggle={(e) => setShowsMore(e.currentTarget.open)}>
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 py-1 text-xs font-semibold text-navy [&::-webkit-details-marker]:hidden">
          Nom, couleurs, réunion
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-3 pt-2">
          <label className="block text-xs font-medium text-ink-soft">
            Nom
            <input
              value={name}
              maxLength={40}
              placeholder={room.name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                const next = name.trim() || null;
                if (next !== (room.labels[0]?.name ?? null) && (next || room.labels.length === 1)) change({ name: next });
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className={field}
            />
          </label>
          <Swatches label="Sol" values={FLOORS} colors={FLOOR_COLORS} labels={FLOOR_LABELS} value={room.floor} onChange={(floor) => change({ floor })} />
          <Swatches label="Murs" values={PAINTS} colors={PAINT_COLORS} labels={PAINT_LABELS} value={room.paint} onChange={(paint) => change({ paint })} />
          {neighbours.length > 0 && (
            <label className="block text-xs font-medium text-ink-soft">
              Réunir avec une pièce voisine
              <select
                value=""
                onChange={(e) => {
                  edit(joinRooms(settled, shell, room.id, e.target.value));
                  select(null);
                }}
                className={field}
              >
                <option value="">Choisir…</option>
                {neighbours.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </details>
    </Card>
  );
}

// ─────────────────────────── Onglets ───────────────────────────

type Group = (typeof FURNITURE_GROUPS)[number];
/** Les meubles que l'on cherche d'abord dans chaque pièce. */
const USUAL_GROUP: Partial<Record<RoomKind, Group>> = {
  kitchen: "Repas et cuisine",
  bedroom: "Chambre",
  office: "Chambre",
  bathroom: "Salle de bains",
  toilet: "Salle de bains",
  laundry: "Salle de bains",
  entrance: "Rangement et entrée",
  dressing: "Rangement et entrée",
  storage: "Rangement et entrée",
};
const SHORT_NAMES: Partial<Record<Group, string>> = { "Repas et cuisine": "Cuisine", "Rangement et entrée": "Rangement", "Salle de bains": "Bains" };

function Catalogue({ studio }: { studio: OpenStudio }) {
  const { settled, shell, rooms, selection, edit, select } = studio;
  const [message, setMessage] = useState<string | null>(null);
  const target = selection?.type === "room" ? rooms.find((r) => r.id === selection.id) : undefined;
  const [group, setGroup] = useState<Group>((target && USUAL_GROUP[target.kind]) ?? "Séjour");
  // Une autre pièce choisie ouvre ses meubles. Le meuble que l'on vient de poser, lui, ne change pas de rayon.
  const [followed, setFollowed] = useState(target?.id);
  if (target && target.id !== followed) {
    setFollowed(target.id);
    setGroup(USUAL_GROUP[target.kind] ?? group);
    setMessage(null);
  }
  return (
    <div className="px-5 py-4">
      {!target && selection === null && (
        <p className="mb-4 text-sm text-ink-soft">Cliquez sur une pièce, un mur, une porte ou un meuble du plan pour le modifier. Ajoutez des meubles d&apos;un clic, ou en les faisant glisser.</p>
      )}
      <div role="radiogroup" aria-label="Meubles" className="-mx-1.5 flex flex-wrap justify-between gap-y-1">
        {FURNITURE_GROUPS.map((name) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={group === name}
            aria-label={name}
            title={name}
            onClick={() => setGroup(name)}
            className="h-8 rounded-lg px-1.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-canvas aria-checked:bg-tint aria-checked:text-navy"
          >
            {SHORT_NAMES[name] ?? name}
          </button>
        ))}
      </div>
      <p role="status" className={clsx("text-xs text-ink-muted", (message || target) && "mt-3")}>
        {message ?? (target ? `Un clic ajoute le meuble dans « ${target.name} ».` : "")}
      </p>
      <ul aria-label={group} className="mt-3 grid grid-cols-3 gap-2">
        {FURNITURE_TYPES.filter((t) => FURNITURE[t].group === group).map((type) => (
          <li key={type}>
            <button
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAG_TYPE, type);
                event.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => {
                const added = addItem(settled, shell, type, target?.id);
                if (!added) return setMessage("Ce logement contient déjà beaucoup de meubles.");
                edit(added.plan);
                select({ type: "item", id: added.itemId });
                setMessage(
                  added.placed
                    ? `${FURNITURE[type].label} : ajouté dans « ${added.room.name} ».`
                    : `${FURNITURE[type].label} : pas assez de place dans « ${added.room.name} ». Il est posé au milieu, à vous de l'ajuster.`,
                );
              }}
              title={`${FURNITURE[type].label}, ${meters(FURNITURE[type].width)} × ${meters(FURNITURE[type].depth)}`}
              className="flex h-full w-full flex-col items-center gap-1.5 rounded-lg p-2 text-center text-[11px] leading-tight font-medium text-ink-soft transition-colors hover:bg-tint"
            >
              <FurnitureIcon type={type} className="h-12 w-full" />
              {FURNITURE[type].label}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        <Action icon={Sofa} onClick={() => edit(refurnish(settled, shell))}>
          Meubler tout le logement
        </Action>
        <Action icon={Eraser} disabled={settled.items.length === 0} onClick={() => edit(clearItems(settled))}>
          Tout vider
        </Action>
      </div>
      <p className="mt-3 text-xs text-ink-muted">Dimensions courantes, données à titre indicatif.</p>
    </div>
  );
}

/** D'où vient un logement redessiné, et comment corriger son relevé. */
function SurveyCard({ studio, onRevise }: { studio: OpenStudio; onRevise: (() => void) | null }) {
  const { survey } = studio.shell;
  if (!survey) return null;
  const { tracing } = studio;
  return (
    <section aria-label="Relevé" className="border-b border-line px-5 py-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Layers className="size-4 text-ink-muted" aria-hidden />
        {tracing ? "Relevé en cours" : "Logement redessiné"}
      </h3>
      <p className="mt-1 text-xs text-ink-soft">
        D&apos;après « {survey.document.name} », avec l&apos;échelle et les tracés que vous avez donnés.{" "}
        {tracing
          ? "Tracez les cloisons, placez les portes, puis nommez chaque pièce. Terminez le relevé pour étudier des changements."
          : "Vos modifications sont maintenant un projet, comparé à cet état existant."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Action icon={Ruler} disabled={!onRevise} onClick={() => onRevise?.()}>
          Échelle, contour et ouvertures
        </Action>
        {!tracing && (
          <Action icon={PenLine} onClick={() => studio.setFinished(false)}>
            Reprendre le relevé
          </Action>
        )}
      </div>
      {!onRevise && <p className="mt-2 text-xs text-ink-muted">Le plan importé a été supprimé : l&apos;échelle et le contour ne se corrigent plus.</p>}
    </section>
  );
}

function RoomList({ studio, similarCount, onReset, onApplyToSimilar, onReviseSurvey }: {
  studio: OpenStudio;
  similarCount: number;
  onReset: () => void;
  onApplyToSimilar: () => void;
  onReviseSurvey: (() => void) | null;
}) {
  const { rooms, shell, saved, selection, select, customised, dirty } = studio;
  return (
    <div>
      <SurveyCard studio={studio} onRevise={onReviseSurvey} />
      <ul className="px-3 py-3">
        {[...rooms]
          .sort((a, b) => b.area - a.area)
          .map((room) => (
            <li key={room.id}>
              <button
                type="button"
                aria-pressed={selection?.type === "room" && selection.id === room.id}
                onClick={() => select({ type: "room", id: room.id })}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-canvas aria-pressed:bg-tint"
              >
                <span className="min-w-0 flex-1 truncate font-medium">{room.name}</span>
                <span className="text-ink-soft tabular-nums">{formatArea(Math.round(room.area * 10) / 10)}</span>
              </button>
            </li>
          ))}
        <li className="mt-1 flex justify-between border-t border-line px-2 pt-2.5 text-sm font-semibold">
          <span>{shell.survey ? "Surface mesurée sur le relevé" : "Surface habitable du programme"}</span>
          <span className="tabular-nums">{formatArea(shell.area)}</span>
        </li>
      </ul>
      <p className="px-5 text-xs text-ink-muted">
        {shell.survey
          ? "Surfaces mesurées entre les murs que vous avez tracés, cloisons déduites. Leur précision dépend de l'échelle et du tracé : elles ne remplacent pas un métré."
          : "Les surfaces des pièces sont indicatives : la surface du programme est partagée selon le dessin. Déplacer une cloison ne la change pas."}
      </p>
      <section className="mt-4 border-t border-line px-5 py-4">
        <h3 className="text-sm font-semibold">Ce modèle de logement</h3>
        <p className="mt-1 text-xs text-ink-muted">
          {customised
            ? "Ce logement a son propre plan, enregistré dans l'historique."
            : shell.survey
              ? "Ce relevé n'est pas encore enregistré."
              : "Ce logement suit le plan de départ de son type."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {similarCount > 0 && (customised || dirty) && (
            <Action icon={Copy} onClick={onApplyToSimilar}>
              Appliquer {similarCount === 1 ? `à l'autre ${saved.shell.typology} identique` : `aux ${similarCount} autres ${saved.shell.typology} identiques`}
            </Action>
          )}
          {customised && (
            <Action icon={Eraser} onClick={onReset}>
              Revenir au plan de départ
            </Action>
          )}
        </div>
      </section>
    </div>
  );
}
