import { useEffect, useRef, useState } from "react";
import type { ProjectDocument } from "@/domain/documents";
import { activePeople, fingerprint, listNames, type Present, type Pulse, type PulseRequest, type Team } from "@/domain/team";
import type { Scenarios } from "../workspace/use-scenarios";

/** Entre deux demandes au serveur, en millisecondes. */
const TOGETHER = 5_000;
const ALONE = 15_000;
/** Plus aucun geste depuis trois minutes : la page est peut-être oubliée. Moins de 45 s, pour rester « présent ». */
const IDLE = 30_000;
const IDLE_AFTER = 3 * 60_000;
/** Une mise à jour est arrivée pendant un enregistrement : on la redemande aussitôt après. */
const RETRY = 1_200;

interface Identity {
  name: string;
  city: string;
}

/**
 * L'équipe d'un projet ouvert : qui est là, et ce que les autres enregistrent. Rien n'est demandé au
 * serveur tant que le projet n'est pas partagé, ni quand l'onglet est caché.
 */
export function useTeam({
  projectId,
  initialTeam,
  initialIdentity,
  place,
  isDrafting,
  scenarios,
  documents,
  busy,
  onNews,
}: {
  projectId: string;
  /** `null` : pas de comptes, donc personne avec qui partager. */
  initialTeam: Team | null;
  initialIdentity: Identity;
  /** L'écran ouvert, tel que les autres le lisent. */
  place: string;
  /** Vrai sur un écran où l'on prépare un changement avant de l'enregistrer. */
  isDrafting: boolean;
  scenarios: Scenarios;
  documents: { documents: ProjectDocument[]; receive: (documents: ProjectDocument[]) => void };
  /** Vrai pendant un enregistrement ou une réponse de l'assistant : rien ne doit changer sous ses pieds. */
  busy: boolean;
  onNews: (text: string) => void;
}) {
  const [team, setTeam] = useState(initialTeam);
  const [present, setPresent] = useState<Present[]>([]);
  const [identity, setIdentity] = useState(initialIdentity);
  /** Le projet a été supprimé, ou l'accès retiré. */
  const [lost, setLost] = useState(false);
  const isShared = team !== null && (activePeople(team.people).length > 1 || team.invitations.length > 0);

  const known = fingerprint({
    ...identity,
    scenarios: (scenarios.waiting?.scenarios ?? scenarios.scenarios).map(({ id, name, isMain, revision }) => ({ id, name, isMain, revisionId: revision.id })),
    documents: documents.documents,
    people: activePeople(team?.people ?? []).map((p) => p.id),
  });

  /** Ceux que l'on a déjà signalés au même endroit que soi. */
  const company = useRef("");
  const greet = (present: Present[], where: string | null) => {
    const near = isDrafting && where === place ? present.filter((p) => p.place === place) : [];
    const key = near.map((p) => p.id).join() && `${place} ${near.map((p) => p.id).join()}`;
    if (key && key !== company.current) onNews(`${listNames(near.map((p) => p.name))} ${near.length > 1 ? "sont" : "est"} aussi sur « ${place} ». Si vous changez la même chose, rien ne sera perdu.`);
    company.current = key;
  };

  /** Applique une réponse. Renvoie faux s'il faut la redemander : l'écran a changé entre-temps. */
  const apply = ({ present, update }: Pulse, asked: PulseRequest): boolean => {
    setPresent(present);
    greet(present, asked.place);
    if (busy) return update === null;
    if (!update) {
      // Le travail en cours qui retenait une version a pu être enregistré ou abandonné depuis.
      if (scenarios.waiting) scenarios.receive(scenarios.waiting);
      return true;
    }
    if (asked.known !== known || asked.scenarioId !== scenarios.active.id) return false;
    const before = new Set(activePeople(team?.people ?? []).map((p) => p.id));
    const arrived = activePeople(update.team.people).filter((p) => !before.has(p.id));
    setTeam(update.team);
    setIdentity({ name: update.name, city: update.city });
    documents.receive(update.documents);
    if (arrived.length > 0) onNews(`${listNames(arrived.map((p) => p.name))} ${arrived.length > 1 ? "ont" : "a"} rejoint le projet.`);
    scenarios.receive(update);
    return true;
  };
  const latest = useRef({ request: { place, scenarioId: scenarios.active.id, known }, apply });
  useEffect(() => {
    latest.current = { request: { place, scenarioId: scenarios.active.id, known }, apply };
  });
  /** Redemande tout de suite, sans attendre le prochain passage. */
  const ask = useRef(() => {});

  useEffect(() => {
    if (!isShared || lost) return;
    const address = `/api/projets/${projectId}/suivi`;
    const send = (request: PulseRequest, keepalive = false) =>
      fetch(address, { method: "POST", body: JSON.stringify(request), headers: { "Content-Type": "application/json" }, keepalive });
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    let running = false;
    let lastGesture = Date.now();

    const next = async (): Promise<number | null> => {
      const { request } = latest.current;
      const response = await send(request);
      if (closed) return null;
      if (response.status === 404) {
        setLost(true);
        return null;
      }
      if (!response.ok) return ALONE;
      const pulse: Pulse = await response.json();
      if (closed) return null;
      if (!latest.current.apply(pulse, request)) return RETRY;
      return Date.now() - lastGesture > IDLE_AFTER ? IDLE : pulse.present.length > 0 ? TOGETHER : ALONE;
    };
    const run = async () => {
      clearTimeout(timer);
      if (running || closed || document.visibilityState === "hidden") return;
      running = true;
      // Une coupure de réseau ne change rien à l'écran : on réessaie plus tard.
      const wait = await next().catch(() => ALONE);
      running = false;
      if (wait !== null && !closed) timer = setTimeout(run, wait);
    };
    const onGesture = () => {
      const wasIdle = Date.now() - lastGesture > IDLE_AFTER;
      lastGesture = Date.now();
      if (wasIdle) void run();
    };
    const leave = () => void send({ ...latest.current.request, place: null }, true).catch(() => {});

    ask.current = () => void run();
    void run();
    document.addEventListener("visibilitychange", run);
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    window.addEventListener("pagehide", leave);
    return () => {
      closed = true;
      clearTimeout(timer);
      ask.current = () => {};
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [projectId, isShared, lost]);

  // Changer d'écran se voit aussitôt chez les autres, sans compter les écrans que l'on ne fait que traverser.
  useEffect(() => {
    const timer = setTimeout(() => ask.current(), 600);
    return () => clearTimeout(timer);
  }, [place]);

  return { team, setTeam, present, identity, lost };
}
