import { useId } from "react";
import { TYPOLOGY_COLORS } from "@/components/typology-colors";
import { interiorOf, outdoorDepth, roomsOf, isSurveyed, type UnitInterior } from "@/domain/interior";
import { zonesOf } from "@/domain/land";
import { TYPOLOGIES, floorLabel, formatArea, formatNumber, formatPercent, formatRoundArea, plural } from "@/domain/program";
import { checkRequirements, describeRequirement, type Measured } from "@/domain/requirements";
import { COLUMN, DRAWING, FLOOR_TITLE, PAGE, WIDE, facingOf, floorFrame, floorsLabel, labelSpot, obstaclesOf, onPaper, scaleFor, type FloorPlan, type Sheet, type UnitExample } from "@/domain/sheets";
import { parcelName, siteEdges, type Site } from "@/domain/site";
import { formatDate } from "@/components/format-date";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { EntranceLeaf, Envelope, Fixtures, Furniture, OUTER, RoomFloor, Walls } from "../interior/plan-drawing";
import { SITE_COLORS, SitePlan, planFrame } from "../site/site-plan";
import { BuildingPlan, KeyPlan } from "./building-plan";
import { COLUMN_X, Column, Heading, North, Note, Page, Rows, Ruler, columnBottom, noteHeight, type DocumentInfo } from "./frame";
import { INK, MUTED, SOFT, Text, widthOf } from "./text";

const meters = (value: number) => `${formatNumber(Math.round(value * 100) / 100)} m`;
/** La somme des pièces est arrondie comme à l'écran, au dixième. */
const roomArea = (value: number) => formatArea(Math.round(value * 10) / 10);

/** Des éléments l'un sous l'autre : le haut de chacun, d'après leurs hauteurs. */
const stack = (top: number, heights: readonly number[]) => heights.map((_, i) => heights.slice(0, i).reduce((sum, h) => sum + h, top));

interface SheetProps {
  measured: Measured;
  info: DocumentInfo;
  number: number;
  total: number;
  /** Vrai si le document ne contient que ce logement. */
  isAlone: boolean;
}

/** Une planche du document. Tous ses chiffres viennent des mêmes mesures que les écrans. */
export function SheetView({ sheet, picture, ...props }: SheetProps & { sheet: Sheet; /** La maquette en image. `null` : la 3D n'est pas disponible. */ picture: string | null }) {
  switch (sheet.kind) {
    case "summary":
      return <Summary picture={picture} {...props} />;
    case "site":
      return <SiteSheet site={props.measured.program.site!} {...props} />;
    case "floors":
      return <Floors plans={sheet.plans} scale={sheet.scale} {...props} />;
    case "unit":
      return <Unit example={sheet.example} {...props} />;
  }
}

// ───────────── Présentation ─────────────

export const PICTURE = { width: DRAWING.width, height: 113 } as const;

/** Le terrain en clair : son adresse ou sa référence, telles qu'elles ont été données ou relevées. */
function placeOf(site: Site | null): string {
  if (!site) return "";
  const parcels = site.land ? `parcelle${site.land.parcels.length > 1 ? "s" : ""} ${site.land.parcels.map((p) => parcelName(p.id)).join(", ")}` : "";
  return [site.land?.address || (site.land ? "" : site.reference), parcels].filter(Boolean).join(", ");
}

function Summary({ measured, info, picture, ...page }: SheetProps & { picture: string | null }) {
  const { program, metrics, layout, site } = measured;
  const place = placeOf(program.site);
  const rows: [string, string][] = [
    ["Surface habitable", formatRoundArea(metrics.habitableArea)],
    ["Niveaux", program.floorCount > 1 ? `${floorLabel(program.floorCount - 1)}, soit ${program.floorCount} niveaux` : "Rez-de-chaussée"],
    ...(layout.buildings.length > 1 ? [["Bâtiments", String(layout.buildings.length)] as [string, string]] : []),
    ...(site ? siteRows(measured) : []),
  ];
  const checks = program.requirements.length > 0 ? checkRequirements(measured) : [];
  const count = (state: string) => checks.filter((c) => c.state === state).length;
  const assumed = program.requirements.filter((r) => r.source.kind === "assumption").length;
  const below = columnBottom(rows.length) + 10;
  const top = PAGE.top + PICTURE.height + 13;
  const types = TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0);
  const step = DRAWING.width / Math.max(types.length, 4);
  return (
    <Page isCover title={info.project} subtitle={[info.city, place].filter(Boolean).join(", ")} info={info} {...page}>
      {picture ? (
        <image href={picture} x={PAGE.margin} y={PAGE.top} width={PICTURE.width} height={PICTURE.height} />
      ) : (
        <svg x={PAGE.margin} y={PAGE.top + 10} width={PICTURE.width} height={PICTURE.height - 20} viewBox="0 0 400 180">
          <ProgramElevation program={program} height={180} />
        </svg>
      )}
      <Column value={formatNumber(metrics.totalUnits)} unit={metrics.totalUnits > 1 ? "logements" : "logement"} rows={rows} />
      {checks.length > 0 && (
        <>
          <Heading y={below}>Consignes du projet</Heading>
          <Rows
            y={below + 1.5}
            rows={[["Respectées", `${count("met")} sur ${checks.length}`], ...(count("broken") > 0 ? [["Non respectées", String(count("broken"))] as const] : []), ...(count("unknown") > 0 ? [["À vérifier", String(count("unknown"))] as const] : []), ...(assumed > 0 ? [["Dont hypothèses de travail", String(assumed)] as const] : [])]}
          />
        </>
      )}
      {types.map((typology, i) => {
        const { count, averageArea } = metrics.byTypology[typology];
        const x = PAGE.margin + i * step;
        return (
          <g key={typology}>
            <rect x={x} y={top - 4.6} width={1.6} height={15} rx={0.4} fill={TYPOLOGY_COLORS[typology].fill} />
            <Text x={x + 4.4} y={top} size={5} font="title">{`${formatNumber(count)} ${typology}`}</Text>
            <Text x={x + 4.4} y={top + 5} color={SOFT}>{averageArea === null ? "" : `${formatArea(averageArea)} en moyenne`}</Text>
            <Text x={x + 4.4} y={top + 9.6} color={SOFT}>{`${formatPercent(metrics.byTypology[typology].share)} des logements`}</Text>
          </g>
        );
      })}
      <Note x={PAGE.margin} width={DRAWING.width} y={PAGE.height - PAGE.bottom - 5}>
        {picture ? "Maquette indicative, générée à partir du programme. Une couleur par type de logement, sans rapport avec les façades futures." : "Schéma des niveaux, généré à partir du programme."}
      </Note>
    </Page>
  );
}

/** Les mesures du terrain, communes à la présentation et au plan du terrain. */
function siteRows({ site, program }: Measured): [string, string][] {
  if (!site) return [];
  const share = (area: number) => `${formatRoundArea(area)}, ${formatPercent(Math.round((area / site.area) * 100) / 100)}`;
  return [
    ["Terrain", formatRoundArea(site.area)],
    ["Emprise au sol", share(site.footprint)],
    ["Espaces verts", share(site.green)],
    ["Stationnement", site.spaces === 0 ? "Aucune place" : `${plural(site.spaces, "place")}${program.site!.parking === "underground" ? " en sous-sol" : ""}`],
  ];
}

// ───────────── Terrain ─────────────

function SiteSheet({ site, measured, info, ...page }: SheetProps & { site: Site }) {
  const clip = useId();
  const { layout, program } = measured;
  const measure = measured.site!;
  const outline = planFrame(site.outline, 9);
  const scale = scaleFor(outline, DRAWING);
  const k = 1000 / scale;
  const mm = 1 / k;
  const middle = { x: outline.x + outline.width / 2, y: outline.y + outline.height / 2 };
  const at = { x: PAGE.margin + DRAWING.width / 2 - middle.x * k, y: PAGE.top + DRAWING.height / 2 - middle.y * k };
  const rows: [string, string][] = [
    ...siteRows(measured).slice(1),
    ["Hauteur", meters(Math.round(measure.height * 10) / 10)],
    ...(measure.toStreet === null ? [] : [["Recul sur la rue", meters(Math.max(0, Math.round(measure.toStreet * 10) / 10))] as [string, string]]),
    ...(measure.toBoundary === null ? [] : [["Recul sur les voisins", meters(Math.max(0, Math.round(measure.toBoundary * 10) / 10))] as [string, string]]),
  ];
  const zones = zonesOf(site.land);
  const assumptions = program.requirements.filter((r) => r.source.kind === "assumption");
  const notes = [
    ...zones.slice(0, 2).map((z) => `${z.label}${z.detail ? ` : ${z.detail}` : ""}. Source : ${z.source}${z.date ? `, ${formatDate(z.date)}` : ""}.`),
    ...(site.assumedShape ? ["Forme du terrain supposée : seule sa surface est connue."] : []),
    ...(assumptions.length > 0 ? [`Hypothèses de travail, qui ne viennent pas du PLU : ${assumptions.map(describeRequirement).join(" ; ")}.`] : []),
    ...(site.land ? [`Parcelles et bâtiments voisins : cadastre et IGN, relevés le ${formatDate(site.land.readAt)}.`] : []),
    ...(site.north === null ? ["Le nord n'est pas renseigné."] : []),
  ];
  const under = stack(columnBottom(rows.length) + 8, notes.map((note) => noteHeight(note) + 2.5));
  return (
    <Page title="Le terrain" subtitle={placeOf(site) || "Plan de l'implantation"} info={info} {...page}>
      <clipPath id={clip}>
        <rect x={PAGE.margin} y={PAGE.top} width={DRAWING.width} height={DRAWING.height} />
      </clipPath>
      <rect x={PAGE.margin} y={PAGE.top} width={DRAWING.width} height={DRAWING.height} fill={site.land ? SITE_COLORS.ground : "#f7f8fa"} />
      <g clipPath={`url(#${clip})`}>
        <g transform={`translate(${at.x} ${at.y}) scale(${k})`}>
          <SitePlan site={site} layout={layout} measure={measure} />
          {siteEdges(site).filter((e) => onPaper(e.length, scale) > 14).map((edge) => {
            const middle = { x: (edge.a.x + edge.b.x) / 2 + edge.inward.x * -2.6 * mm, y: (edge.a.y + edge.b.y) / 2 + edge.inward.y * -2.6 * mm };
            const turn = (Math.atan2(edge.b.y - edge.a.y, edge.b.x - edge.a.x) * 180) / Math.PI;
            const text = `${formatNumber(Math.round(edge.length * 10) / 10)} m`;
            const half = widthOf(text, 2.6 * mm) / 2 + 0.8 * mm;
            const upright = turn > 90 ? turn - 180 : turn <= -90 ? turn + 180 : turn;
            return (
              <g key={edge.index} transform={`translate(${middle.x} ${middle.y}) rotate(${upright})`}>
                <rect x={-half} y={-1.6 * mm} width={2 * half} height={3.2 * mm} rx={0.6 * mm} fill="#ffffff" fillOpacity={0.88} />
                <Text x={0} y={0.9 * mm} size={2.6 * mm} color="#2f5134" anchor="middle">{text}</Text>
              </g>
            );
          })}
          {layout.buildings.map((b) => {
            const text = `${layout.buildings.length > 1 ? `${b.index + 1}, ` : ""}${floorLabel(b.levels - 1)}`;
            return <Text key={b.index} x={b.x} y={b.z + 1.2 * mm} size={3.4 * mm} font="bold" color="#ffffff" anchor="middle">{text}</Text>;
          })}
        </g>
      </g>
      {site.north !== null && <North x={PAGE.margin + DRAWING.width - 8} y={PAGE.top + 8} angle={site.north} />}
      <Ruler scale={scale} />
      <Column value={formatNumber(Math.round(measure.area))} unit="m² de terrain" rows={rows} />
      {notes.map((note, i) => <Note key={note} y={under[i]}>{note}</Note>)}
    </Page>
  );
}

// ───────────── Niveaux ─────────────

/** Au-delà de cette échelle, les meubles ne se lisent plus. */
const FURNISHED = 125;

function Floors({ plans, scale, measured: { program, layout }, info, number, total }: SheetProps & { plans: FloorPlan[]; scale: number }) {
  const k = 1000 / scale;
  const known = new Map<string, UnitInterior>();
  const interior = (unitId: string) => {
    if (!known.has(unitId)) known.set(unitId, interiorOf(program, unitId, layout)!);
    return known.get(unitId)!;
  };
  const redrawn = plans.some((p) => p.units.some((u) => interior(u.unitId).shell.survey));
  const heights = plans.map((p) => FLOOR_TITLE + onPaper(p.frame.depth, scale));
  // Les plans se partagent la hauteur de la page.
  const free = (WIDE.height - heights.reduce((a, b) => a + b, 0)) / (plans.length + 1);
  const tops = stack(PAGE.top + Math.min(free, 12), heights.map((h) => h + Math.max(free, 4)));
  const placeOf = (p: FloorPlan) => {
    const place = [layout.buildings.length > 1 ? `bâtiment ${p.building + 1}` : null, p.part].filter(Boolean).join(", ");
    return place && `${place[0].toUpperCase()}${place.slice(1)}, `;
  };
  const contentOf = (p: FloorPlan) => `${plural(p.units.length, "logement")}, ${formatRoundArea(p.area)} habitables${p.floors.length > 1 ? " par niveau" : ""}`;
  const [first] = plans;
  // Seul sur sa page, un plan prend le titre de la page.
  const isAlone = plans.length === 1;
  const title = !isAlone ? "Plans des niveaux" : first.floors.length > 1 ? `Plans ${floorsLabel(first.floors)}` : first.floors[0] === 0 ? "Plan du rez-de-chaussée" : `Plan du ${floorsLabel(first.floors)}`;
  return (
    <Page title={title} subtitle={isAlone ? placeOf(first) + contentOf(first) : ""} info={info} number={number} total={total}>
      {plans.map((plan, i) => {
        const top = tops[i];
        const x = PAGE.margin + (WIDE.width - onPaper(plan.frame.width, scale)) / 2;
        const name = placeOf(plan) + floorsLabel(plan.floors);
        return (
          <g key={name}>
            {!isAlone && (
              <>
                <Text x={x} y={top + 4} size={4.4} font="bold">{name}</Text>
                <Text x={x + widthOf(name, 4.4, "bold") + 3} y={top + 4} color={SOFT}>{contentOf(plan)}</Text>
              </>
            )}
            <g transform={`translate(${x - plan.frame.x * k} ${top + FLOOR_TITLE - plan.frame.z * k}) scale(${k})`}>
              <BuildingPlan plan={plan} interiorOf={interior} mm={1 / k} detail={scale <= FURNISHED ? "full" : "fixed"} />
            </g>
          </g>
        );
      })}
      <Ruler scale={scale} />
      {redrawn && <Text x={PAGE.width - PAGE.margin} y={PAGE.height - PAGE.bottom - 2} size={2.7} color={MUTED} anchor="end">Un logement redessiné sur un plan importé est montré à sa place, sans ses cloisons.</Text>}
    </Page>
  );
}

// ───────────── Logement ─────────────

/** Au-delà, la liste des logements semblables ne tient plus sous le titre. */
const LISTED = 14;
const OUTDOOR = { terrace: "Terrasse", balcony: "Balcon", railing: "Garde-corps", none: "Aucun" } as const;

function Unit({ example, measured: { program, layout }, info, isAlone, ...page }: SheetProps & { example: UnitExample }) {
  const unit = layout.units.find((u) => u.unitId === example.unitId)!;
  const { shell, plan } = interiorOf(program, unit.unitId, layout)!;
  const rooms = roomsOf(plan, shell);
  const obstacles = obstaclesOf(plan, shell);
  const outside = shell.outdoor.kind === "railing" ? 0.35 : outdoorDepth(shell);
  // Autour des murs : le balcon en haut, les cotes à gauche et en bas.
  const frame = { x: -1.05, y: -OUTER - outside - 0.1, width: shell.width + 1.05 + OUTER + 0.1, height: shell.depth + 2 * OUTER + outside + 1.1 };
  const scale = scaleFor(frame, DRAWING);
  const k = 1000 / scale;
  const mm = 1 / k;
  const at = { x: PAGE.margin + (DRAWING.width - frame.width * k) / 2 - frame.x * k, y: PAGE.top + (DRAWING.height - frame.height * k) / 2 - frame.y * k };
  const facing = shell.survey ? null : facingOf(program.site, layout, unit);
  const rows: [string, string][] = [
    ["Type", unit.typology],
    ["Niveau", layout.buildings.length > 1 ? `${floorLabel(unit.floor)}, bâtiment ${unit.building + 1}` : floorLabel(unit.floor)],
    ...(shell.outdoor.kind === "none" ? [] : [["Extérieur", OUTDOOR[shell.outdoor.kind]] as [string, string]]),
    ...(facing ? [["Séjour", `Façade ${facing}`] as [string, string]] : []),
  ];
  const roomsTop = columnBottom(rows.length) + 8;
  const cages = layout.cages.filter((c) => c.building === unit.building);
  const place = floorFrame(cages);
  const same = example.labels.length;
  const type = `${unit.typology} de ${formatArea(unit.area)}`;
  const showsSame = !isAlone && same > 1;
  const note = isSurveyed(plan)
    ? `Redessiné d'après le plan importé « ${plan.survey.document.name} ». Mobilier indicatif.`
    : `${example.isArranged ? "Aménagement dessiné pour ce projet" : "Aménagement type"}. Mobilier et équipements indicatifs.${showsSame ? " Selon sa place, un logement du même type peut être inversé, et ses fenêtres ou son balcon différer." : ""}`;
  const keyHeight = 22;
  const noteTop = PAGE.height - PAGE.bottom - 1 - noteHeight(note);
  const keyTop = noteTop - keyHeight - 6;
  const step = Math.min(5.6, (keyTop - 9 - roomsTop - 1.5) / rooms.length);
  const keyScale = Math.min(COLUMN.width / place.width, keyHeight / place.depth);
  return (
    <Page title={`Logement ${unit.label}`} subtitle={showsSame ? `${type}, comme ${same <= LISTED ? `${example.labels.slice(1, -1).join(", ")}${same > 2 ? " et " : ""}${example.labels.at(-1)}` : `${same - 1} autres logements`}` : `${type}, ${floorLabel(unit.floor)}`} info={info} {...page}>
      <g transform={`translate(${at.x} ${at.y}) scale(${k})`}>
        {shell.outdoor.kind !== "none" && (
          <g>
            <rect x={shell.outdoor.at - shell.outdoor.width / 2} y={-OUTER - outside} width={shell.outdoor.width} height={outside} fill={shell.outdoor.kind === "terrace" ? "#e4eadf" : "#e6ebf2"} stroke="#9fb0c4" strokeWidth={0.03} />
            {outside > 0.5 && <Text x={shell.outdoor.at} y={-OUTER - outside / 2 + 1 * mm} size={2.8 * mm} color={MUTED} anchor="middle">{OUTDOOR[shell.outdoor.kind]}</Text>}
          </g>
        )}
        {rooms.map((room) => <RoomFloor key={room.id} room={room} />)}
        <Furniture items={plan.items} />
        <Envelope shell={shell} />
        <EntranceLeaf shell={shell} />
        <Walls plan={plan} />
        <Fixtures fixtures={plan.fixtures} />
        {rooms.map((room) => {
          const width = room.bounds.x1 - room.bounds.x0 - 0.2;
          // Une petite pièce n'a la place que d'un petit texte.
          const size = Math.min(3, Math.max(2, (width / widthOf(room.name, 1, "bold")) * k)) * mm;
          const box = { width: Math.max(widthOf(room.name, size, "bold"), widthOf(roomArea(room.area), size * 0.92)) + 1.2 * mm, height: size * 2.6 };
          const { x, y } = labelSpot(room, obstacles, box) ?? room.center;
          return (
            <g key={room.id}>
              <rect x={x - box.width / 2} y={y - box.height / 2} width={box.width} height={box.height} rx={0.7 * mm} fill="#ffffff" fillOpacity={0.86} />
              <Text x={x} y={y - size * 0.18} size={size} font="bold" anchor="middle">{room.name}</Text>
              <Text x={x} y={y + size * 1.02} size={size * 0.92} color={SOFT} anchor="middle">{roomArea(room.area)}</Text>
            </g>
          );
        })}
        <Dimension length={shell.width} mm={mm} transform={`translate(0 ${shell.depth + OUTER + 0.55})`} />
        <Dimension length={shell.depth} mm={mm} transform={`translate(-0.7 ${shell.depth}) rotate(-90)`} />
      </g>
      <Ruler scale={scale} />
      <Column value={formatArea(unit.area).replace(/\s?m²$/, "")} unit="m² habitables" rows={rows} />
      <Heading y={roomsTop}>Pièces</Heading>
      <Rows y={roomsTop + 1.5} step={step} rows={rooms.map((r) => [r.name, roomArea(r.area)] as const)} />
      <Heading y={keyTop - 2.5}>{`Situation, ${floorLabel(unit.floor)}`}</Heading>
      <g transform={`translate(${COLUMN_X - place.x * keyScale} ${keyTop - place.z * keyScale}) scale(${keyScale})`}>
        <KeyPlan units={layout.units.filter((u) => u.building === unit.building && u.floor === unit.floor)} cages={cages.filter((c) => c.levels > unit.floor)} unitId={unit.unitId} />
      </g>
      <Note y={noteTop + 2}>{note}</Note>
    </Page>
  );
}

/** Une cote : la longueur entre deux traits. */
function Dimension({ length, mm, transform }: { length: number; mm: number; transform: string }) {
  const text = meters(length);
  const half = widthOf(text, 2.7 * mm) / 2 + mm;
  return (
    <g transform={transform}>
      <path d={`M0 0 H${length / 2 - half} M${length / 2 + half} 0 H${length} M0 ${-1.2 * mm} V${1.2 * mm} M${length} ${-1.2 * mm} V${1.2 * mm}`} stroke={INK} strokeWidth={0.2 * mm} fill="none" />
      <Text x={length / 2} y={0.95 * mm} size={2.7 * mm} color={SOFT} anchor="middle">{text}</Text>
    </g>
  );
}
