import { clsx } from "clsx";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import {
  isAcross,
  metersPerUnit,
  openingLine,
  removeVoid,
  setOutline,
  startSurvey,
  stretchOpening,
  surveyEdges,
  toDwelling,
  type Area,
  type Edge,
  type Outline,
  type Point,
  type Surveyed,
  type SurveyOpening,
} from "@/domain/interior";
import type { TracingStage } from "../documents/plan-viewer";
import { meters } from "../interior/plan-editor";
import { rect } from "../interior/plan-drawing";
import { frameOf, type OpenSurvey, type SurveyDraft } from "./use-survey";

const BLUE = "#1d5bbf";
const COLORS: Record<SurveyOpening["kind"], string> = { window: "#2f86d6", french: "#0d7f8c", entrance: "#b4530a" };
export const OPENING_LABELS: Record<SurveyOpening["kind"], string> = { entrance: "Porte d'entrée", window: "Fenêtre", french: "Porte-fenêtre" };

/** Ce qui est tracé par-dessus la page. */
export function SurveySheet({ survey, stage }: { survey: OpenSurvey; stage: TracingStage }) {
  const { draft } = survey;
  const { trace, mode, pending, step } = draft;
  const { aim } = stage;
  /** De pixels d'écran en unités de la page. */
  const px = (n: number) => n / stage.scale;
  const frame = frameOf(draft);
  // Le contour suit le pointeur avant le second clic.
  const plan = trace.plan ?? (mode === "outline" && frame && pending && aim ? startSurvey(frame, pending, aim) : null);
  const showsScale = step === "scale" || !plan;

  return (
    <g>
      {plan && <DwellingLayer survey={survey} stage={stage} plan={plan} isDrawn={trace.plan !== null} />}
      {showsScale && <ScaleLayer survey={survey} stage={stage} />}
      {pending && (
        <g pointerEvents="none">
          {mode !== "outline" && aim && <Line a={pending} b={aim} px={px} dashed />}
          <Dot at={pending} px={px} />
        </g>
      )}
    </g>
  );
}

export const Dot = ({ at, px }: { at: Point; px: (n: number) => number }) => <circle cx={at.x} cy={at.y} r={px(4.5)} fill={BLUE} stroke="#fff" strokeWidth={px(1.5)} />;
export const Line = ({ a, b, px, dashed = false }: { a: Point; b: Point; px: (n: number) => number; dashed?: boolean }) => (
  <g strokeLinecap="round">
    <path d={`M${a.x} ${a.y} L${b.x} ${b.y}`} stroke="#fff" strokeOpacity={0.8} strokeWidth={px(5)} />
    <path d={`M${a.x} ${a.y} L${b.x} ${b.y}`} stroke={BLUE} strokeWidth={px(2)} strokeDasharray={dashed ? `${px(6)} ${px(5)}` : undefined} />
  </g>
);

/** Un texte lisible par-dessus n'importe quel plan. */
export function Label({ at, px, children, turned = false, color = BLUE }: { at: Point; px: (n: number) => number; children: string; turned?: boolean; color?: string }) {
  return (
    <text
      x={at.x}
      y={at.y}
      dy={px(4)}
      transform={turned ? `rotate(-90 ${at.x} ${at.y})` : undefined}
      textAnchor="middle"
      fontSize={px(12.5)}
      fontWeight={700}
      fill={color}
      stroke="#fff"
      strokeWidth={px(5)}
      paintOrder="stroke"
      strokeLinejoin="round"
      pointerEvents="none"
    >
      {children}
    </text>
  );
}

const ARROWS: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

/**
 * Une poignée que l'on fait glisser à la souris ou au doigt, ou que l'on déplace aux flèches.
 * `move` reçoit le chemin parcouru depuis le début du geste, en unités de la page.
 */
function useGrip({ survey, stage, move, nudge }: {
  survey: OpenSurvey;
  stage: TracingStage;
  move: (by: Point, at: Point, start: SurveyDraft) => void;
  /** Un pas au clavier : vers la gauche, la droite, le haut ou le bas, et sa longueur en centimètres. */
  nudge?: (direction: Point, centimetres: number) => void;
}) {
  const from = useRef<{ at: Point; start: SurveyDraft; moved: boolean } | null>(null);
  const end = () => {
    if (from.current?.moved) survey.settle();
    from.current = null;
  };
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      from.current = { at: stage.toPage(event), start: survey.draft, moved: false };
    },
    onPointerMove: (event: PointerEvent) => {
      const grip = from.current;
      if (!grip) return;
      const at = stage.toPage(event);
      const by = { x: at.x - grip.at.x, y: at.y - grip.at.y };
      if (!grip.moved && Math.hypot(by.x, by.y) * stage.scale < 3) return;
      grip.moved = true;
      move(by, at, grip.start);
    },
    onPointerUp: (event: PointerEvent) => {
      event.stopPropagation();
      end();
    },
    onPointerCancel: end,
    onKeyDown: (event: KeyboardEvent) => {
      const direction = ARROWS[event.key];
      if (!direction || !nudge) return;
      event.preventDefault();
      event.stopPropagation();
      nudge(direction, event.shiftKey ? 10 : 1);
    },
  };
}
const gripClass = "outline-none focus-visible:[stroke-width:0.3em]";

// ─────────────────────────── Échelle ───────────────────────────

function ScaleLayer({ survey, stage }: { survey: OpenSurvey; stage: TracingStage }) {
  const { a, b, meters: length } = survey.draft.trace;
  const isActive = survey.draft.step === "scale";
  const px = (n: number) => n / stage.scale;
  const end = b ?? (isActive && survey.draft.mode === "scale" ? stage.aim : null);
  if (!a) return null;
  const middle = end && { x: (a.x + end.x) / 2, y: (a.y + end.y) / 2 };
  return (
    <g opacity={isActive ? 1 : 0.5} pointerEvents={isActive ? undefined : "none"}>
      {end && <Line a={a} b={end} px={px} dashed={!b} />}
      <ScalePoint survey={survey} stage={stage} name="a" at={a} />
      {b && <ScalePoint survey={survey} stage={stage} name="b" at={b} />}
      {middle && b && length && (
        <Label at={{ x: middle.x, y: middle.y - px(12) }} px={px}>
          {meters(length)}
        </Label>
      )}
    </g>
  );
}

function ScalePoint({ survey, stage, name, at }: { survey: OpenSurvey; stage: TracingStage; name: "a" | "b"; at: Point }) {
  const px = (n: number) => n / stage.scale;
  const grip = useGrip({
    survey,
    stage,
    move: (by, _, { trace }) => survey.preview({ [name]: { x: trace[name]!.x + by.x, y: trace[name]!.y + by.y } }),
    nudge: (d, n) => survey.change({ [name]: { x: at.x + d.x * px(n), y: at.y + d.y * px(n) } }),
  });
  return (
    <g role="button" tabIndex={0} aria-label={name === "a" ? "Première extrémité" : "Seconde extrémité"} className={clsx(gripClass, "cursor-move")} {...grip}>
      <circle cx={at.x} cy={at.y} r={px(16)} fill="transparent" />
      <circle cx={at.x} cy={at.y} r={px(8)} fill="#fff" fillOpacity={0.55} stroke={BLUE} strokeWidth={px(2)} />
      <circle cx={at.x} cy={at.y} r={px(1.5)} fill={BLUE} />
    </g>
  );
}

// ─────────────────────────── Contour et ouvertures ───────────────────────────

interface LayerProps {
  survey: OpenSurvey;
  stage: TracingStage;
  plan: Surveyed;
}

/** Le logement, en mètres : le même dessin que dans l'éditeur, posé à sa place sur la page. */
function DwellingLayer({ survey, stage, plan, isDrawn }: LayerProps & { isDrawn: boolean }) {
  const { step } = survey.draft;
  const { origin, angle, scale } = plan.survey;
  const size = metersPerUnit(scale);
  /** De pixels d'écran en mètres. */
  const px = (n: number) => (n * size) / stage.scale;
  const { width, depth } = plan;
  const edges = surveyEdges(plan);
  const outline: Outline = { width, depth, voids: plan.survey.voids };
  const isOutline = step === "outline" && isDrawn;
  return (
    <g transform={`rotate(${angle}) scale(${1 / size}) translate(${origin.x * size} ${origin.y * size})`}>
      <g pointerEvents="none">
        <path
          d={`M0 0 H${width} V${depth} H0 Z ${plan.survey.voids.map((v) => `M${v.x0} ${v.y0} V${v.y1} H${v.x1} V${v.y0} Z`).join(" ")}`}
          fill={BLUE}
          fillOpacity={step === "scale" ? 0.05 : 0.1}
          fillRule="evenodd"
        />
        {edges.map((edge, i) => (
          <path key={i} d={edgePath(edge)} stroke={BLUE} strokeWidth={px(2)} strokeLinecap="square" />
        ))}
        {(step === "scale" || step === "outline") && (
          <>
            <Label at={{ x: width / 2, y: -px(16) }} px={px}>
              {meters(width)}
            </Label>
            <Label at={{ x: -px(16), y: depth / 2 }} px={px} turned>
              {meters(depth)}
            </Label>
          </>
        )}
      </g>
      {isOutline && plan.survey.voids.map((v, i) => <VoidMark key={i} area={v} px={px} onRemove={() => survey.change({ plan: removeVoid(plan, i) })} />)}
      {isOutline && survey.draft.mode === "outline" && <OutlineGrips survey={survey} stage={stage} plan={plan} px={px} />}
      {step !== "scale" && plan.survey.openings.map((o) => <OpeningMark key={o.id} survey={survey} stage={stage} plan={plan} opening={o} outline={outline} px={px} />)}
    </g>
  );
}
const edgePath = ({ side, line, from, to }: Edge) => (isAcross(side) ? `M${from} ${line} H${to}` : `M${line} ${from} V${to}`);

/** Une partie retirée du contour, et de quoi la remettre. */
function VoidMark({ area, px, onRemove }: { area: Area; px: (n: number) => number; onRemove: () => void }) {
  const at = { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2 };
  const arm = px(3.5);
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Remettre dans le logement la partie retirée de ${meters(area.x1 - area.x0)} × ${meters(area.y1 - area.y0)}`}
      className={clsx(gripClass, "cursor-pointer")}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onRemove}
      onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), event.stopPropagation(), onRemove())}
    >
      <rect {...rect(area)} fill="#fff" fillOpacity={0.35} stroke={BLUE} strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(4)}`} />
      <circle cx={at.x} cy={at.y} r={px(10)} fill="#fff" stroke={BLUE} strokeWidth={px(1.5)} />
      <path d={`M${at.x - arm} ${at.y - arm} L${at.x + arm} ${at.y + arm} M${at.x + arm} ${at.y - arm} L${at.x - arm} ${at.y + arm}`} stroke={BLUE} strokeWidth={px(1.75)} />
      <title>Remettre cette partie dans le logement</title>
    </g>
  );
}

const SIDE_NAMES = { x0: "gauche", x1: "droit", y0: "du haut", y1: "du bas" } as const;
type SideKey = keyof typeof SIDE_NAMES;
const CORNERS: [SideKey, SideKey][] = [["x0", "y0"], ["x1", "y0"], ["x1", "y1"], ["x0", "y1"]];

function OutlineGrips({ px, ...props }: LayerProps & { px: (n: number) => number }) {
  const { width, depth } = props.plan;
  return (
    <>
      {(["x0", "x1", "y0", "y1"] as const).map((side) => (
        <OutlineGrip key={side} {...props} px={px} sides={[side]}>
          <path d={side[0] === "x" ? `M${side === "x0" ? 0 : width} 0 V${depth}` : `M0 ${side === "y0" ? 0 : depth} H${width}`} stroke="transparent" strokeWidth={px(16)} />
          <circle
            cx={side === "x0" ? 0 : side === "x1" ? width : width / 2}
            cy={side === "y0" ? 0 : side === "y1" ? depth : depth / 2}
            r={px(6)}
            fill="#fff"
            stroke={BLUE}
            strokeWidth={px(2)}
          />
        </OutlineGrip>
      ))}
      {CORNERS.map(([x, y]) => (
        <OutlineGrip key={x + y} {...props} px={px} sides={[x, y]}>
          <circle cx={x === "x0" ? 0 : width} cy={y === "y0" ? 0 : depth} r={px(14)} fill="transparent" />
          <rect x={(x === "x0" ? 0 : width) - px(5)} y={(y === "y0" ? 0 : depth) - px(5)} width={px(10)} height={px(10)} fill={BLUE} stroke="#fff" strokeWidth={px(1.5)} />
        </OutlineGrip>
      ))}
    </>
  );
}

function OutlineGrip({ survey, stage, plan, sides, children }: LayerProps & { px: (n: number) => number; sides: SideKey[]; children: React.ReactNode }) {
  const pull = (from: Surveyed, by: Point) => {
    const area = { x0: 0, y0: 0, x1: from.width, y1: from.depth };
    for (const side of sides) area[side] += side[0] === "x" ? by.x : by.y;
    return setOutline(from, area);
  };
  const grip = useGrip({
    survey,
    stage,
    move: (by, at, { trace: { plan: start } }) => {
      const [p, q] = [toDwelling(start!.survey, { x: at.x - by.x, y: at.y - by.y }), toDwelling(start!.survey, at)];
      const next = pull(start!, { x: q.x - p.x, y: q.y - p.y });
      if (next) survey.preview({ plan: next });
    },
    nudge: (d, n) => {
      const next = pull(plan, { x: (d.x * n) / 100, y: (d.y * n) / 100 });
      if (next) survey.change({ plan: next });
    },
  });
  const [first] = sides;
  const cursor = sides.length === 1 ? (first[0] === "x" ? "cursor-ew-resize" : "cursor-ns-resize") : (first === "x0") === (sides[1] === "y0") ? "cursor-nwse-resize" : "cursor-nesw-resize";
  return (
    <g role="button" tabIndex={0} aria-label={sides.length === 1 ? `Côté ${SIDE_NAMES[first]}` : `Coin ${SIDE_NAMES[sides[1]]}, côté ${SIDE_NAMES[first]}`} className={clsx(gripClass, cursor)} {...grip}>
      {children}
    </g>
  );
}

function OpeningMark({ survey, stage, plan, opening: o, outline, px }: LayerProps & { opening: SurveyOpening; outline: Outline; px: (n: number) => number }) {
  const across = isAcross(o.side);
  const line = openingLine(outline, o);
  const [from, to] = [o.at - o.width / 2, o.at + o.width / 2];
  const point = (along: number, away = 0) => (across ? { x: along, y: line + away } : { x: line + away, y: along });
  const isActive = survey.draft.step === "openings";
  const selected = isActive && survey.draft.openingId === o.id;
  const color = COLORS[o.kind];
  const outward = o.side === "front" || o.side === "left" ? -1 : 1;
  const path = (a: Point, b: Point) => `M${a.x} ${a.y} L${b.x} ${b.y}`;
  const grip = useGrip({
    survey,
    stage,
    move: (by, at, { trace: { plan: start } }) => {
      const [p, q] = [toDwelling(start!.survey, { x: at.x - by.x, y: at.y - by.y }), toDwelling(start!.survey, at)];
      const own = start!.survey.openings.find((e) => e.id === o.id)!;
      survey.preview({ plan: stretchOpening(start!, o.id, "at", own.at + (across ? q.x - p.x : q.y - p.y)) });
    },
    nudge: (d, n) => survey.change({ plan: stretchOpening(plan, o.id, "at", o.at + ((across ? d.x : d.y) * n) / 100) }),
  });
  return (
    <g pointerEvents={isActive ? undefined : "none"} opacity={isActive ? 1 : 0.6}>
      <g
        role="button"
        tabIndex={isActive ? 0 : -1}
        aria-label={`${OPENING_LABELS[o.kind]} de ${meters(o.width)}`}
        aria-pressed={selected}
        className={clsx(gripClass, "cursor-grab")}
        {...grip}
        onFocus={(event) => event.target.matches(":focus-visible") && survey.selectOpening(o.id)}
        onPointerDown={(event) => {
          survey.selectOpening(o.id);
          grip.onPointerDown(event);
        }}
      >
        <path d={path(point(from), point(to))} stroke="transparent" strokeWidth={px(18)} />
        <path d={path(point(from), point(to))} stroke="#fff" strokeWidth={px(selected ? 11 : 9)} />
        <path d={path(point(from), point(to))} stroke={color} strokeWidth={px(selected ? 7 : 5)} />
      </g>
      {isActive && (
        <Label at={point(o.at, outward * px(16))} px={px} color={color} turned={!across}>
          {o.kind === "entrance" ? "Entrée" : meters(o.width)}
        </Label>
      )}
      {selected && (["from", "to"] as const).map((end) => <JambGrip key={end} survey={survey} stage={stage} plan={plan} id={o.id} end={end} at={point(end === "from" ? from : to)} across={across} px={px} color={color} />)}
    </g>
  );
}

function JambGrip({ survey, stage, plan, id, end, at, across, px, color }: LayerProps & { id: string; end: "from" | "to"; at: Point; across: boolean; px: (n: number) => number; color: string }) {
  const along = across ? at.x : at.y;
  const grip = useGrip({
    survey,
    stage,
    move: (_, to, { trace: { plan: start } }) => {
      const p = toDwelling(start!.survey, to);
      survey.preview({ plan: stretchOpening(start!, id, end, across ? p.x : p.y) });
    },
    nudge: (d, n) => survey.change({ plan: stretchOpening(plan, id, end, along + ((across ? d.x : d.y) * n) / 100) }),
  });
  return (
    <g role="button" tabIndex={0} aria-label={end === "from" ? "Premier bord de l'ouverture" : "Second bord de l'ouverture"} className={clsx(gripClass, across ? "cursor-ew-resize" : "cursor-ns-resize")} {...grip}>
      <circle cx={at.x} cy={at.y} r={px(14)} fill="transparent" />
      <circle cx={at.x} cy={at.y} r={px(6)} fill="#fff" stroke={color} strokeWidth={px(2.5)} />
    </g>
  );
}
