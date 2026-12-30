"use client";

import { clsx } from "clsx";
import { ArrowLeftRight, Copy, Eraser, Info, RotateCw, Sofa, SquareSplitHorizontal, Trash2, TriangleAlert, CircleCheck, FlipHorizontal2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  addDoor,
  addItem,
  clearItems,
  divideRoom,
  duplicateItem,
  FLOOR_LABELS,
  FLOORS,
  FURNITURE,
  FURNITURE_GROUPS,
  FURNITURE_TYPES,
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
  spanOf,
  turnItem,
  updateDoor,
  wallRange,
  type Room,
  type RoomKind,
} from "@/domain/interior";
import { formatArea, plural } from "@/domain/program";
import { FLOOR_COLORS, PAINT_COLORS, ROOM_TINTS } from "./colors";
import { FurnitureIcon } from "./furniture-symbol";
import { DRAG_TYPE, meters } from "./plan-editor";
import type { OpenStudio, Selection } from "./use-studio";

const TABS = [
  ["furnish", "Meubler"],
  ["rooms", "Pièces"],
  ["issues", "À revoir"],
] as const;

/** Le panneau de droite quand un logement est ouvert : ce que l'on a choisi, et ce que l'on peut ajouter. */
export function Inspector({
  studio,
  similarCount,
  onReset,
  onApplyToSimilar,
}: {
  studio: OpenStudio;
  /** Nombre d'autres logements du même modèle. */
  similarCount: number;
  onReset: () => void;
  onApplyToSimilar: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("furnish");
  const warnings = studio.issues.filter((i) => i.level === "warning").length;
  return (
    <div className="flex h-full flex-col">
      <SelectionCard studio={studio} />
      <div className="flex gap-1 border-b border-line px-4 pt-3" role="tablist" aria-label="Aménagement">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            id={`studio-tab-${id}`}
            role="tab"
            type="button"
            aria-selected={tab === id}
            aria-controls={`studio-panel-${id}`}
            onClick={() => setTab(id)}
            className={clsx(
              "-mb-px flex items-center gap-1.5 border-b-2 px-1.5 pt-1 pb-2.5 text-sm font-semibold transition-colors",
              tab === id ? "border-navy text-navy" : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            {label}
            {id === "issues" && warnings > 0 && (
              <span className="rounded-full bg-warning-tint px-1.5 text-xs text-warning-ink tabular-nums">{warnings}</span>
            )}
          </button>
        ))}
      </div>
      <div id={`studio-panel-${tab}`} role="tabpanel" aria-labelledby={`studio-tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto">
        {tab === "furnish" && <Catalogue studio={studio} />}
        {tab === "rooms" && <RoomList studio={studio} similarCount={similarCount} onReset={onReset} onApplyToSimilar={onApplyToSimilar} />}
        {tab === "issues" && <Issues studio={studio} />}
      </div>
    </div>
  );
}

// ─────────────────────────── Sélection ───────────────────────────

function Action({ icon: Icon, children, onClick, disabled }: { icon: typeof Copy; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-tint hover:text-navy disabled:opacity-40"
    >
      <Icon className="size-3.5" aria-hidden />
      {children}
    </button>
  );
}

function Card({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <section aria-label="Sélection" className="border-b border-line bg-tint/40 px-5 py-4">
      <h2 className="font-display font-semibold">{title}</h2>
      {detail && <p className="mt-0.5 text-sm text-ink-soft">{detail}</p>}
      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

function SelectionCard({ studio }: { studio: OpenStudio }) {
  const { selection, plan, rooms, settled, shell, edit } = studio;
  if (!selection) {
    return (
      <p className="border-b border-line bg-tint/40 px-5 py-4 text-sm text-ink-soft">
        Cliquez sur une pièce, une cloison, une porte ou un meuble pour le modifier.
      </p>
    );
  }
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
        <Card title={label} detail={`${meters(width)} × ${meters(depth)} · ${roomAt(rooms, item)?.name ?? ""}`}>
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
      const door = () => {
        const added = addDoor(settled, wall.id, selection.along);
        if (!added) return;
        edit(added.plan);
        studio.select({ type: "door", id: added.doorId });
      };
      return (
        <Card title="Cloison" detail={`${meters(span.to - span.from)} de long. Faites-la glisser pour la déplacer.`}>
          <label className="flex w-full items-center gap-3 text-xs font-medium text-ink-soft">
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
          </label>
          <Action icon={SquareSplitHorizontal} onClick={door}>
            Ajouter une porte
          </Action>
          {remove("Supprimer cette partie")}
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

const DOOR_KINDS = { hinged: "Battante", sliding: "Coulissante", opening: "Passage libre" } as const;

function DoorCard({ studio, selection, remove }: { studio: OpenStudio; selection: Selection; remove: ReactNode }) {
  const { settled, rooms, edit } = studio;
  const placed = placeDoors(settled).find((d) => d.door.id === selection.id);
  if (!placed) return null;
  const { door } = placed;
  const beside = roomsBeside(rooms, placed).map((r) => r?.name ?? "extérieur");
  return (
    <Card title={door.kind === "opening" ? "Passage" : "Porte"} detail={`Entre ${beside.join(" et ")}`}>
      <div role="group" aria-label="Type de porte" className="flex w-full rounded-lg border border-line bg-surface p-0.5">
        {(Object.keys(DOOR_KINDS) as (keyof typeof DOOR_KINDS)[]).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={door.kind === kind}
            onClick={() => edit(updateDoor(settled, door.id, { kind }))}
            className={clsx("flex-1 rounded-md px-1 py-1.5 text-xs font-semibold", door.kind === kind ? "bg-navy text-white" : "text-ink-soft hover:bg-canvas")}
          >
            {DOOR_KINDS[kind]}
          </button>
        ))}
      </div>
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

function RoomCard({ studio, room }: { studio: OpenStudio; room: Room }) {
  const { settled, shell, edit, select } = studio;
  const [name, setName] = useState(room.labels.length === 1 ? (room.labels[0].name ?? "") : "");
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
    <Card title={room.name} detail={`${formatArea(Math.round(room.area * 10) / 10)}${isRectangle ? ` · ${meters(x1 - x0)} × ${meters(y1 - y0)}` : ""}`}>
      <div className="grid w-full grid-cols-2 gap-2">
        <label className="text-xs font-medium text-ink-soft">
          Usage
          <select
            value={room.labels.length > 1 ? "" : room.kind}
            onChange={(e) => change({ kind: e.target.value as RoomKind })}
            className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink"
          >
            {room.labels.length > 1 && <option value="">Plusieurs usages</option>}
            {ROOM_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {ROOMS[kind].label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-ink-soft">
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
            className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink"
          />
        </label>
      </div>
      <div className="w-full space-y-2.5 py-1">
        <Swatches label="Sol" values={FLOORS} colors={FLOOR_COLORS} labels={FLOOR_LABELS} value={room.floor} onChange={(floor) => change({ floor })} />
        <Swatches label="Murs" values={PAINTS} colors={PAINT_COLORS} labels={PAINT_LABELS} value={room.paint} onChange={(paint) => change({ paint })} />
      </div>
      <Action icon={SquareSplitHorizontal} onClick={divide}>
        Diviser en deux
      </Action>
      <Action icon={Sofa} onClick={() => edit(refurnish(settled, shell, room.id))}>
        {count === 0 ? "Meubler" : "Remeubler"}
      </Action>
      <Action icon={Eraser} disabled={count === 0} onClick={() => edit(clearItems(settled, room))}>
        Vider
      </Action>
      {neighbours.length > 0 && (
        <label className="w-full text-xs font-medium text-ink-soft">
          Réunir avec une pièce voisine
          <select
            value=""
            onChange={(e) => {
              edit(joinRooms(settled, shell, room.id, e.target.value));
              select(null);
            }}
            className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink"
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
    </Card>
  );
}

// ─────────────────────────── Onglets ───────────────────────────

function Catalogue({ studio }: { studio: OpenStudio }) {
  const { settled, shell, rooms, selection, edit, select } = studio;
  const [message, setMessage] = useState<string | null>(null);
  const target = selection?.type === "room" ? rooms.find((r) => r.id === selection.id) : undefined;
  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap gap-2">
        <Action icon={Sofa} onClick={() => edit(refurnish(settled, shell))}>
          Meubler tout le logement
        </Action>
        <Action icon={Eraser} disabled={settled.items.length === 0} onClick={() => edit(clearItems(settled))}>
          Tout vider
        </Action>
      </div>
      <p role="status" className="mt-3 text-xs text-ink-muted">
        {message ??
          (target
            ? `Un clic ajoute le meuble dans « ${target.name} ».`
            : "Un clic place le meuble dans la pièce qui lui convient. Vous pouvez aussi le faire glisser sur le plan.")}
      </p>
      {FURNITURE_GROUPS.map((group) => (
        <section key={group} aria-label={group}>
          <h3 className="mt-4 mb-2 text-xs font-semibold text-ink-soft">{group}</h3>
          <ul className="grid grid-cols-3 gap-2">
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
                  className="flex h-full w-full flex-col items-center gap-1.5 rounded-lg border border-line p-2 text-center text-[11px] leading-tight font-medium text-ink-soft transition-colors hover:border-navy/40 hover:bg-tint/60"
                >
                  <FurnitureIcon type={type} className="h-12 w-full" />
                  {FURNITURE[type].label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="mt-4 text-xs text-ink-muted">Dimensions courantes, données à titre indicatif.</p>
    </div>
  );
}

function RoomList({ studio, similarCount, onReset, onApplyToSimilar }: { studio: OpenStudio; similarCount: number; onReset: () => void; onApplyToSimilar: () => void }) {
  const { rooms, shell, selection, select, customised, dirty } = studio;
  return (
    <div>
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
                <span className="size-3 rounded-[3px] border border-ink/15" style={{ background: ROOM_TINTS[room.kind] }} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{room.name}</span>
                <span className="text-ink-soft tabular-nums">{formatArea(Math.round(room.area * 10) / 10)}</span>
              </button>
            </li>
          ))}
        <li className="mt-1 flex justify-between border-t border-line px-2 pt-2.5 text-sm font-semibold">
          <span>Surface habitable du programme</span>
          <span className="tabular-nums">{formatArea(shell.area)}</span>
        </li>
      </ul>
      <p className="px-5 text-xs text-ink-muted">
        Les surfaces des pièces sont indicatives : la surface du programme est partagée selon le dessin. Déplacer une cloison ne la change pas.
      </p>
      <section className="mt-4 border-t border-line px-5 py-4">
        <h3 className="text-sm font-semibold">Ce modèle de logement</h3>
        <p className="mt-1 text-xs text-ink-muted">
          {customised ? "Ce logement a son propre plan, enregistré dans l'historique." : "Ce logement suit le plan de départ de son type."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {similarCount > 0 && (customised || dirty) && (
            <Action icon={Copy} onClick={onApplyToSimilar}>
              Appliquer {similarCount === 1 ? `à l'autre ${shell.typology} identique` : `aux ${similarCount} autres ${shell.typology} identiques`}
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

function Issues({ studio: { issues, select, settled } }: { studio: OpenStudio }) {
  const choose = (target: (typeof issues)[number]["target"]) => {
    if (!target) return;
    if (target.type !== "wall") return select({ type: target.type, id: target.id });
    const wall = settled.walls.find((w) => w.id === target.id);
    if (wall) select({ type: "wall", id: wall.id, along: spanOf(wall).from });
  };
  return (
    <div className="px-5 py-4">
      {issues.length === 0 ? (
        <p className="flex items-start gap-2 text-sm text-good">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          Rien à signaler : toutes les pièces sont accessibles et les meubles ne se gênent pas.
        </p>
      ) : (
        <>
          <p className="mb-2 text-xs text-ink-muted">{plural(issues.length, "point")} à regarder</p>
          <ul className="space-y-1.5">
            {issues.map(({ id, level, message, target }) => (
              <li key={id}>
                <button
                  type="button"
                  disabled={!target}
                  onClick={() => choose(target)}
                  className={clsx(
                    "flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-sm",
                    level === "warning" ? "bg-warning-tint text-warning-ink" : "bg-canvas text-ink-soft",
                    target && "hover:brightness-97",
                  )}
                >
                  {level === "warning" ? <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Info className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  {message}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-4 text-xs text-ink-muted">
        Contrôles de bon sens, calculés sur le dessin. Ils ne remplacent ni l&apos;avis d&apos;un architecte ni une vérification réglementaire
        (accessibilité, sécurité incendie, surfaces minimales).
      </p>
    </div>
  );
}
