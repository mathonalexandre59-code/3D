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
  [/moitié des T2/, () =>
    answer({
      kind: "change",
      assumption: "La moitié des 10 T2, soit 5 logements.",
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
  [/hors schéma/, () => answer({ kind: "change", request: { operations: [{ action: "tout_effacer" }] } })],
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
