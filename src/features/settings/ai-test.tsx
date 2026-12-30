"use client";

import { CircleCheck, CircleX, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { formatDollars, formatNumber } from "@/domain/program";
import { testAi } from "@/server/assistant/actions";

type Result = Awaited<ReturnType<typeof testAi>>;

const FAILURES: Record<Extract<Result, { ok: false }>["reason"], string> = {
  not_configured: "Aucune clé OpenAI n'est enregistrée pour ce site.",
  no_project: "Créez d'abord un projet : la dépense d'un essai doit être rattachée à un projet que vous pouvez modifier.",
  forbidden: "Votre accès permet de consulter les projets, pas d'utiliser l'IA.",
  budget: "Le budget mensuel de l'application est atteint. Il se règle avec AI_MONTHLY_BUDGET_USD, dans Vercel.",
  rate: "Trop de demandes en peu de temps. Réessayez dans une minute.",
  access:
    "OpenAI refuse l'accès. Vérifiez dans Vercel que la clé est complète, sans espace, puis redéployez. Vérifiez aussi, chez OpenAI, qu'elle n'a pas été supprimée et que son projet autorise le modèle.",
  quota: "La clé fonctionne, mais le compte OpenAI n'a plus de crédit ou a atteint son plafond. Ajoutez du crédit dans la page « Billing » d'OpenAI.",
  unavailable: "OpenAI ne répond pas correctement pour le moment. Réessayez dans quelques minutes.",
  unusable_answer: "OpenAI a répondu, mais sa réponse est inutilisable.",
};

export function AiTest() {
  const [result, setResult] = useState<Result | null>(null);
  const [pending, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      setResult(null);
      setResult(await testAi().catch((): Result => ({ ok: false, reason: "unavailable" })));
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="secondary" onClick={run} disabled={pending}>
          <Sparkles className="size-4" aria-hidden />
          {pending ? "Essai en cours…" : "Tester l'IA"}
        </Button>
        <p>5 vraies demandes sur un programme d&apos;exemple, pour moins d&apos;un centime.</p>
      </div>
      <div role="status">{result && <Report result={result} />}</div>
    </div>
  );
}

function Report({ result }: { result: Result }) {
  if (!result.ok) {
    return (
      <div className="rounded-xl border border-line bg-surface p-4">
        <p className="font-medium text-ink">{FAILURES[result.reason]}</p>
        {"detail" in result && result.detail && <p className="mt-2 text-xs text-ink-muted">Pour le dépannage : {result.detail}</p>}
      </div>
    );
  }
  const { checks } = result;
  const passed = checks.filter((c) => c.ok).length;
  const cost = checks.reduce((sum, c) => sum + c.costUsd, 0);
  const seconds = checks.reduce((sum, c) => sum + c.seconds, 0) / checks.length;
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <p className="border-b border-line px-4 py-3 font-medium text-ink">
        {passed === checks.length ? "L'IA fonctionne" : "L'IA répond, mais pas toujours comme prévu"} : {passed} sur {checks.length}, {seconds1(seconds)} en
        moyenne, {formatDollars(cost)} au total.
      </p>
      <ul className="divide-y divide-line">
        {checks.map((check) => (
          <li key={check.text} className="flex gap-3 px-4 py-3">
            {check.ok ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-good" aria-label="Réussi" />
            ) : (
              <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Inattendu" />
            )}
            <div className="min-w-0 space-y-1">
              <p className="font-medium text-ink">« {check.text} »</p>
              <p className="whitespace-pre-line">{check.answer}</p>
              <p className="text-xs text-ink-muted">
                {seconds1(check.seconds)} · {formatDollars(check.costUsd)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const seconds1 = (value: number) => `${formatNumber(Math.round(value * 10) / 10)} s`;
