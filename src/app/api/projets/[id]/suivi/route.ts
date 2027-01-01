import { z } from "zod";
import { mainScenarioOf } from "@/domain/projects";
import { fingerprint, pulseRequestSchema, type Pulse } from "@/domain/team";
import { projectDocuments } from "@/server/documents";
import { projectRepository } from "@/server/projects";
import { createSupabaseClient } from "@/server/supabase";
import { teamStore } from "@/server/team";

const answer = (status: number, body: Pulse | null = null) =>
  body ? Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } }) : new Response(null, { status });

/**
 * Un projet ouvert demande toutes les quelques secondes qui est là, et ce qui a changé. Une adresse
 * plutôt qu'une action : les actions passent l'une après l'autre, et celle-ci ferait attendre un
 * enregistrement. Les programmes ne sont envoyés que si l'écran n'est plus à jour.
 *  - 401 : plus connecté ;
 *  - 404 : projet supprimé, ou accès retiré.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/projets/[id]/suivi">) {
  const { id } = await params;
  const store = await teamStore();
  if (!store || !z.uuid().safeParse(id).success) return answer(404);
  const input = pulseRequestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return answer(400);
  const { place, scenarioId, known } = input.data;
  const { data } = await (await createSupabaseClient()).auth.getClaims();
  if (!data?.claims) return answer(401);

  const pulse = await store.pulse(id, place);
  if (!pulse) return answer(404);
  const { saved, present } = pulse;
  if (place === null || fingerprint(saved) === known) return answer(200, { present, update: null });

  const repository = await projectRepository();
  const [scenarios, documents, team] = await Promise.all([repository.scenarios(id), projectDocuments(id), store.team(id)]);
  if (scenarios.length === 0) return answer(404);
  const shown = scenarios.find((s) => s.id === scenarioId) ?? mainScenarioOf(scenarios);
  const history = await repository.history(id, shown.id);
  return answer(200, { present, update: { name: saved.name, city: saved.city, scenarios, history, documents, team } });
}
