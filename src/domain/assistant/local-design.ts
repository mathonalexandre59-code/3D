import { analyse, noVariantReason, proposeVariants, UNCHECKED, type DesignSettings, type Dwelling, type Finding, type Focus, type Goal, type Variant } from "../design";
import { addFixture, around, doorClearance, FIXTURE_SIZES, isBearing, itemArea, lengthOf, overlaps, placeDoors, sectionsBetween, setWallNature, type Room } from "../interior";
import { plural, TYPOLOGIES, type Typology } from "../program";
import { roomWithArticle, type InteriorReply, type OpenUnit } from "./local-interior";

/*
 * Les demandes de conception, en langage courant et SANS IA : changer de type, optimiser, ajouter
 * des rangements, indiquer un mur porteur. Les variantes viennent du moteur (`src/domain/design`),
 * qui les mesure ; l'utilisateur en choisit une sur le plan, puis l'enregistre.
 */

const say = (text: string, suggestions: string[] = []): InteriorReply => ({ kind: "message", text, suggestions });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type Match = (source: string) => Record<string, string> | null;
type FindRoom = (name: string, retry: (room: string) => string) => Room | InteriorReply | null;

const HERE = "(?:(?:ce |cet |le |l |mon |notre )?logements ?)";
const CHANGE = "(?:transforme[rz]?|change[rz]?|converti(?:s|r|ssez)?|passe[rz]?|fai(?:s|re|tes)(?:-en)?)";
const ADD = "(?:ajoute[rz]?|rajoute[rz]?|cree[rz]?|prevoi(?:s|r|ez)|gagne[rz]?|trouve[rz]?|avoir|obtenir|met(?:s|tre|tez))";
const REMOVE = "(?:supprime[rz]?|enleve[rz]?|retire[rz]?)";
const REORGANISE = "(?:reorganise[rz]?|repense[rz]?|reagence[rz]?|modifie[rz]?|change[rz]?|revoi(?:s|r)|optimise[rz]?|ameliore[rz]?)(?: l organisation de| l agencement de| la disposition de| l amenagement de)?";

/** Ce que l'on veut améliorer. `null` : la phrase n'est pas comprise. */
function focusOf(aim: string): Focus | "all" | null {
  const text = aim.replace(/^(?:avec |pour |afin d |d )?(?:avoir |obtenir |gagner )?/, "").trim();
  if (/^(?:plus |mieux )?(?:fonctionnel(?:le)?|pratique|confortable|agreable|logique|organise|agence|optimise)$/.test(text)) return "all";
  if (/^(?:un |le )?(?:plus )?(?:grand )?(?:sejour|salon)(?: (?:plus grand|agrandi|plus spacieux))?$/.test(text)) return "living";
  if (/^(?:de |des |les )?(?:plus )?(?:grandes )?chambres(?: (?:plus grandes|plus confortables|agrandies))?$/.test(text)) return "bedrooms";
  if (/^(?:plus de |des |de |d avantage de |davantage de )?(?:rangements?|placards?|espaces? de rangement)$/.test(text)) return "storage";
  if (/^(?:moins de |reduire (?:le |les )?|limiter (?:le |les )?)(?:couloirs?|circulations?|places? perdues?|espaces? perdus?)$/.test(text)) return "circulation";
  return null;
}

/** Une demande de conception sur le logement ouvert, ou `null`. */
export function interpretDesign(match: Match, sentence: string, open: OpenUnit, theRoom: FindRoom): InteriorReply | null {
  const { shell, rooms } = open;
  const current = shell.typology;
  const is = (source: string) => new RegExp(`^${source}$`).test(sentence);
  const bedrooms = rooms.filter((r) => r.kind === "bedroom").length;
  const isRoom = (value: Room | InteriorReply | null): value is Room => value !== null && "cells" in value;
  const shifted = (by: number): Typology | undefined => TYPOLOGIES[TYPOLOGIES.indexOf(current) + by];

  // ─── Changer de type ───
  const convert =
    match(`${CHANGE} ${HERE}?(?:en |un )(?:un )?(?<type>t[1-5])`) ??
    match(`${CHANGE} (?:ce |le |un |mon )?(?<from>t[1-5]) en (?:un )?(?<type>t[1-5])`) ??
    match(`(?:fai(?:s|re|tes)|obtenir|avoir) (?:un |de ce logements un )(?<type>t[1-5])`);
  if (convert && (!convert.from || convert.from.toUpperCase() === current)) return variantsFor(open, { kind: "convert", typology: convert.type.toUpperCase() as Typology });
  // « Ce T2 » alors qu'un T3 est ouvert : on le dit, sans rien deviner.
  if (convert?.from && / (?:ce|mon) t[1-5] en /.test(sentence)) {
    return say(`Le ${shell.label} est un ${current}, pas un ${convert.from.toUpperCase()}. Précisez le type voulu pour ce logement, ou ouvrez-en un autre.`, [
      `Ouvre un ${convert.from.toUpperCase()}`,
      ...(convert.type.toUpperCase() === current ? [] : [`Transforme ce ${current} en ${convert.type.toUpperCase()}`]),
    ]);
  }
  if (is(`(?:(?:${ADD}|il manque|il me manque) )?(?:une|1) (?:autre )?chambre(?: (?:supplementaire|de plus|en plus))?`)) {
    const next = shifted(1);
    return next ? variantsFor(open, { kind: "convert", typology: next }) : say("Le programme s'arrête au T5 : ce logement a déjà le plus grand nombre de chambres prévu.");
  }
  if (is(`${REMOVE} (?:une|1) (?:des )?chambres?(?: (?:de trop|en trop))?`) || is("(?:une|1) chambre (?:de|en) moins")) {
    const previous = bedrooms > 0 ? shifted(-1) : undefined;
    return previous ? variantsFor(open, { kind: "convert", typology: previous }) : say("Ce logement n'a pas de chambre à supprimer.");
  }

  // ─── Optimiser ───
  const optimise =
    match(`(?:optimise[rz]?|ameliore[rz]?|repense[rz]?)(?: (?:${HERE}|le plan|l amenagement|ce plan))?(?: ?(?:pour|afin d) (?:(?:en )?(?:obtenir|avoir|faire|fai(?:s|re)) )?(?:un |une )?(?<type>t[1-5])?(?<aim>.*))?`) ??
    match(`rend(?:s|re|ez) (?:${HERE}|le plan|ce plan)(?<aim>.+)`) ??
    match(`(?<any>propose[rz]?(?:-moi)?|montre[rz]?(?:-moi)?|cherche[rz]?) (?:des|plusieurs|quelques|[2-4]) (?:variantes?|idees?|solutions?|possibilites?|amenagements?)(?: d amenagements?)? (?:pour|de|du) (?:${HERE}|ce t[1-5]|le plan|l interieur)`);
  if (optimise) {
    const focus = optimise.aim?.trim() ? focusOf(optimise.aim.trim()) : "all";
    if (focus === null) return null;
    const type = optimise.type?.toUpperCase() as Typology | undefined;
    if (type && type !== current) return variantsFor(open, { kind: "convert", typology: type });
    return variantsFor(open, focus === "all" ? { kind: "optimise" } : { kind: "optimise", focus });
  }
  if (is(`${ADD} (?:des|plus de|du|un peu de|un peu plus de|davantage de|de nouveaux) (?:rangements?|placards?|espaces? de rangement)(?: supplementaires?| en plus| partout)?`) || is("(?:il )?manque (?:de |des )?(?:rangements?|placards?)")) {
    return variantsFor(open, { kind: "optimise", focus: "storage" });
  }

  // ─── Cuisine, salle de bains, couloir ───
  const reorganise = match(`${REORGANISE} (?<room>.+)`);
  if (reorganise) {
    if (/^(?:les |la )?circulations?$/.test(reorganise.room)) return variantsFor(open, { kind: "optimise", focus: "circulation" });
    const room = theRoom(reorganise.room, (r) => `réorganise ${r}`);
    if (room === null) return null;
    if (!isRoom(room)) return room;
    if (/cuisine/.test(reorganise.room) && room.labels.some((l) => l.kind === "kitchen")) return variantsFor(open, { kind: "kitchen" });
    if (room.kind === "bathroom") return variantsFor(open, { kind: "bathroom" });
    if (room.kind === "entrance") return variantsFor(open, { kind: "optimise", focus: "circulation" });
    return null;
  }
  if (is("(?:elargi(?:s|r|ssez)?|agrandi(?:s|r|ssez)?) (?:le couloir|l entree|le degagement|les circulations|les couloirs)")) {
    const reply = variantsFor(open, { kind: "corridor" });
    return reply.kind === "variants" ? reply : null;
  }
  if (is("(?:redui(?:s|re|sez)|retreci(?:s|r|ssez)?|limite[rz]?) (?:le couloir|les circulations?|les couloirs|la circulation)")) return variantsFor(open, { kind: "optimise", focus: "circulation" });

  // ─── Ce que l'on sait du bâtiment ───
  const nature = match("(?:indique[rz]? que |note[rz]? que |en fait )?(?:le mur|la cloison) entre (?<a>.+?) et (?<b>.+?) (?<not>n )?est (?:un mur )?(?:pas )?(?:un mur )?porteu(?:r|se)");
  if (nature) {
    const again = (a: string, b: string) => `le mur entre ${a} et ${b} ${nature.not ? "n'est pas" : "est"} porteur`;
    const a = theRoom(nature.a, (r) => again(r, nature.b));
    const b = theRoom(nature.b, (r) => again(nature.a, r));
    if (!isRoom(a)) return a;
    if (!isRoom(b)) return b;
    const [shared] = sectionsBetween(open.plan, rooms, a, b).sort((x, y) => lengthOf(y.section) - lengthOf(x.section));
    const names = `entre ${roomWithArticle(a)} et ${roomWithArticle(b)}`;
    if (!shared) return say(`Aucun mur ne sépare directement ${roomWithArticle(a)} et ${roomWithArticle(b)}.`);
    const wall = open.plan.walls.find((w) => w.id === shared.wallId)!;
    if (isBearing(wall) === !nature.not) return say(nature.not ? `Le mur ${names} est déjà une simple cloison.` : `Le mur ${names} est déjà indiqué comme porteur.`);
    return {
      kind: "edit",
      plan: setWallNature(open.plan, shell, wall.id, nature.not ? "partition" : "bearing"),
      text: nature.not
        ? `Le mur ${names} est indiqué comme une cloison, sur votre parole : faites-le confirmer avant tous travaux.`
        : `Le mur ${names} est indiqué comme porteur, sur toute sa longueur : il ne sera plus déplacé ni supprimé.`,
    };
  }
  const fixture = match("(?:ajoute[rz]?|place[rz]?|pose[rz]?|met(?:s|tre|tez)|il y a|indique[rz]?) (?:une?|1) (?<what>poteau|pilier|gaine(?: technique)?)(?: (?:dans|a|au) (?<room>.+))?");
  if (fixture) {
    const kind = fixture.what.startsWith("gaine") ? "shaft" : "column";
    const word = kind === "shaft" ? "une gaine" : "un poteau";
    if (!fixture.room) return say(`Dans quelle pièce se trouve ${kind === "shaft" ? "cette gaine" : "ce poteau"} ?`, rooms.filter((r) => (kind === "shaft" ? r.kind === "bathroom" || r.kind === "toilet" || r.kind === "kitchen" || r.kind === "entrance" : true)).slice(0, 4).map((r) => `Ajoute ${word} dans ${roomWithArticle(r)}`));
    const room = theRoom(fixture.room, (r) => `ajoute ${word} dans ${r}`);
    if (!isRoom(room)) return room;
    const added = addFixture(open.plan, shell, kind, cornerOf(open, room, kind));
    return added
      ? { kind: "edit", plan: added.plan, text: `${capital(word)} est ${kind === "shaft" ? "posée" : "posé"} dans ${roomWithArticle(room)}, avec une position et des dimensions provisoires. Faites-${kind === "shaft" ? "la" : "le"} glisser à sa vraie place sur le plan : le reste s'organisera autour.` }
      : say("Ce logement contient déjà beaucoup de poteaux et de gaines.");
  }
  if (/^(?:deplace|bouge|supprime|enleve|retire)[rz]? (?:la |le |une |un )(?:gaine|poteau|pilier)/.test(sentence)) {
    return say("Une gaine ou un poteau traverse tous les niveaux : il ne se déplace pas pour un seul logement. Si sa position est mal renseignée, corrigez-la directement sur le plan.");
  }
  if (new RegExp(`^(?:${REMOVE}|abat(?:s|tre|tez)?|casse[rz]?|deplace[rz]?|perce[rz]?) (?:le |un |les |des )?murs? porteurs?$`).test(sentence)) {
    return say("Un mur porteur ne se déplace pas et ne se supprime pas ici : il soutient le bâtiment. Vous pouvez y placer une porte ; une étude de structure sera nécessaire.");
  }
  return null;
}

/** L'angle le plus dégagé de la pièce : une gaine ou un poteau est rarement au milieu. */
function cornerOf({ plan }: OpenUnit, room: Room, kind: "column" | "shaft") {
  const { width, depth } = FIXTURE_SIZES[kind];
  const doors = placeDoors(plan).flatMap(doorClearance);
  const items = plan.items.map(itemArea);
  const corners = room.cells.flatMap((c) => [c.x0 + width / 2, c.x1 - width / 2].flatMap((x) => [c.y1 - depth / 2, c.y0 + depth / 2].map((y) => ({ x, y }))));
  const trouble = (p: { x: number; y: number }) => {
    const area = around(p, width, depth);
    return 5 * doors.filter((d) => overlaps(d, area)).length + items.filter((i) => overlaps(i, area)).length;
  };
  return corners.reduce((a, b) => (trouble(b) < trouble(a) ? b : a), corners[0] ?? room.center);
}

/** « 3 variantes », avec ce que chacune apporte. Le détail mesuré se lit à côté du plan, à la demande. */
export function describeVariants(variants: readonly Variant[], label: string): string {
  const told = ({ title, pros }: Variant) => [title, pros[0]].filter(Boolean).join(". ");
  const draft = "Rien n'est enregistré avant votre accord.";
  if (variants.length === 1) return `J'ai essayé plusieurs plans pour le ${label}, un seul convient. ${told(variants[0])}.\n\nIl est sur le plan. ${draft}`;
  return [
    `J'ai essayé plusieurs plans pour le ${label} et j'en garde ${variants.length} :`,
    variants.map((v, i) => `${i + 1}. ${told(v)}.`).join("\n"),
    `Le premier est sur le plan. ${draft}`,
  ].join("\n\n");
}

function variantsFor(open: OpenUnit, goal: Goal): Extract<InteriorReply, { kind: "variants" | "message" }> {
  const { shell, plan, design } = open;
  if (goal.kind === "convert" && goal.typology === shell.typology) {
    const variants = proposeVariants({ shell, plan }, { kind: "optimise" }, design);
    return variants.length > 0
      ? { kind: "variants", goal: { kind: "optimise" }, variants, text: `Ce logement est déjà un ${shell.typology}. ${describeVariants(variants, shell.label)}` }
      : { kind: "message", text: `Ce logement est déjà un ${shell.typology}. ${noVariantReason({ kind: "optimise" }, shell)}`, suggestions: [] };
  }
  const variants = proposeVariants({ shell, plan }, goal, design);
  if (variants.length > 0) return { kind: "variants", goal, variants, text: describeVariants(variants, shell.label) };
  return {
    kind: "message",
    text: noVariantReason(goal, shell),
    suggestions: goal.kind === "convert" ? [`Remplace 1 ${shell.typology} par 1 ${goal.typology}`] : [],
  };
}

/** Le résultat du moteur de contraintes, en quelques phrases. */
export function describeAnalysis(dwelling: Dwelling, design: DesignSettings, saved: Dwelling | null): string {
  const findings = analyse(dwelling, design, saved);
  const of = (level: Finding["level"]) => findings.filter((f) => f.level === level);
  const [blocking, warnings] = [of("blocking"), of("warning")];
  const list = (title: string, some: Finding[]) => some.length > 0 && `${title} : ${some.slice(0, 5).map((f) => f.message).join(" ")}`;
  return [
    blocking.length + warnings.length === 0
      ? "Je ne vois rien à revoir : pas de règle bloquante enfreinte, pas d'avertissement."
      : `${capital(plural(blocking.length, "point bloquant", "points bloquants"))}, ${plural(warnings.length, "avertissement")}.`,
    list("Bloquant", blocking),
    list("À vérifier", warnings),
    `Ce contrôle porte sur un dessin simplifié. Il ne vaut pas vérification réglementaire : ${UNCHECKED.slice(0, 3).map((u) => u.label.toLowerCase()).join(", ")} ne sont pas contrôlés. Le détail est dans l'onglet « Analyse ».`,
  ].filter(Boolean).join("\n\n");
}
