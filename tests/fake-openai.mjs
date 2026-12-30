// Faux serveur OpenAI pour les tests : aucune clé, aucun coût, aucun appel extérieur.
// Il renvoie des réponses préparées, au format de l'API « Responses ».
import { createServer } from "node:http";

const zero = { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0 };
const usage = {
  input_tokens: 2000,
  input_tokens_details: { cached_tokens: 1000, cache_write_tokens: 0 },
  output_tokens: 300,
};
const answer = (interpretation) => ({
  status: "completed",
  output: [
    { type: "reasoning", summary: [] },
    { type: "message", content: [{ type: "output_text", text: JSON.stringify({ interpretation }) }] },
  ],
  usage,
});
const failure = (status, code) => ({ httpStatus: status, error: { code, message: "Erreur simulée" } });

const REPLIES = [
  [/un peu plus familial/, () =>
    answer({
      kind: "change",
      assumption: "5 des 10 T2 deviennent des T3.",
      request: {
        operations: [{ action: "update_typology_distribution", changes: { ...zero, T2: -5, T3: 5 } }],
        preserveTotalUnits: true,
      },
    })],
  [/plus familiales/, () =>
    answer({
      kind: "variants",
      count: 2,
      items: [
        { title: "Grands logements", request: { operations: [{ action: "update_typology_distribution", changes: { ...zero, T2: -6, T4: 6 } }], preserveTotalUnits: true } },
        { title: "Quelques T5", request: { operations: [{ action: "update_typology_distribution", changes: { ...zero, T2: -4, T5: 4 } }], preserveTotalUnits: true } },
      ],
    })],
  [/familles nombreuses/, () =>
    answer({
      kind: "change",
      assumption: "6 T2 deviennent des T4.",
      request: { operations: [{ action: "update_typology_distribution", changes: { ...zero, T2: -6, T4: 6 } }], preserveTotalUnits: true },
    })],
  [/mètres carrés à louer/, () => answer({ kind: "question", queries: [{ topic: "habitable_area", typology: null, floor: null }] })],
  [/À combien pourrait-on louer/, () => answer({ kind: "market", topics: ["rents"], place: null })],
  [/salon plus chaleureux/, () =>
    answer({
      kind: "interior",
      note: "Je propose des tons chauds et une lumière douce.",
      steps: ["Peins le séjour en terre cuite", "Mets parquet foncé dans le séjour", "Ajoute 1 lampadaire dans le séjour"],
    })],
  [/deux mille cinq cents mètres carrés/, () =>
    answer({ kind: "brief", note: null, lines: ["Terrain de 2500 m²", "R+3 maximum", "Propose 3 implantations sur le terrain"] })],
  [/un bon tiers en jardin/, () =>
    answer({ kind: "brief", note: "J'ai traduit « un bon tiers » par 35 %.", lines: ["Espaces verts 35 % minimum"] })],
  [/deuxième enfant/, () =>
    answer({ kind: "interior", note: "Une chambre de plus répondrait à ce besoin.", steps: ["Transforme ce logement en T3"] })],
  [/jacuzzi/, () =>
    answer({ kind: "interior", note: null, steps: ["Installe un jacuzzi dans la salle de bains", "Peins la salle de bains en bleu clair"] })],
  [/hors schéma/, () => answer({ kind: "change", request: { operations: [{ action: "tout_effacer" }] } })],
  [/clé refusée/, () => failure(401, "invalid_api_key")],
  [/modèle fermé/, () => failure(404, "model_not_found")],
  [/crédit épuisé/, () => failure(429, "credit_balance_exhausted")],
  [/plafond atteint/, () => failure(429, "project_spend_limit_exceeded")],
  [/trop de demandes/, () => failure(429, "rate_limit_exceeded")],
  [/panne/, () => failure(500, "server_error")],
  [/refus/, () => ({
    status: "completed",
    output: [{ type: "message", content: [{ type: "refusal", refusal: "Je ne peux pas." }] }],
    usage,
  })],
  [/coupé/, () => ({ status: "incomplete", output: [{ type: "reasoning", summary: [] }], usage })],
];

/** Démarre le serveur. `requests` contient les appels reçus, pour les vérifier. */
export async function startFakeOpenAi(port = 0) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    if (request.method !== "POST") return response.end("ok");
    const body = JSON.parse(text);
    requests.push({ url: request.url, authorization: request.headers.authorization, body });
    const message = body.input.at(-1).content;
    const reply = REPLIES.find(([pattern]) => pattern.test(message))?.[1]() ?? answer({ kind: "unsupported", topic: "other" });
    response.writeHead(reply.httpStatus ?? 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(reply));
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { requests, baseUrl: `http://127.0.0.1:${server.address().port}/v1`, close: () => server.close() };
}

// `node tests/fake-openai.mjs 3299` : utilisé par les tests dans le navigateur.
if (process.argv[1] === import.meta.filename) await startFakeOpenAi(Number(process.argv[2]));
