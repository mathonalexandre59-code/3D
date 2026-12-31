import { french } from "@/components/ui/french";

/** Les questions d'une réunion de programmation, et ce que l'application permet d'y répondre. */
const QUESTIONS = [
  { asked: "Et si on faisait plus de T3 ?", answer: "Écrivez-le. Le nouveau programme s'affiche à côté de l'actuel, ligne par ligne, avant que vous ne l'acceptiez." },
  {
    asked: "Ça tient dans nos consignes ?",
    answer: "Importez le brief ou un règlement en PDF : chaque consigne trouvée est montrée avec sa phrase et sa page, et vous cochez celles que vous gardez. Une demande qui en enfreint une est refusée.",
  },
  { asked: "C'est adapté à la commune ?", answer: "Loyers d'annonce, ventes, parc social, taille des ménages : le programme est mis en face des données publiques de la commune, chacune avec sa source et sa date." },
  { asked: "On garde l'autre idée ?", answer: "Ouvrez un scénario à côté. Vous les comparez côte à côte, en chiffres et en 3D, puis vous choisissez le principal." },
  { asked: "Pourquoi ce chiffre a changé ?", answer: "Chaque version garde la phrase qui l'a créée. Vous revenez à n'importe laquelle sans rien perdre." },
];

export function Needs() {
  return (
    <section aria-labelledby="reunion-titre" className="grid gap-x-[clamp(2rem,6vw,7rem)] gap-y-12 bg-white px-(--lp-gutter) py-[clamp(4.5rem,10vw,9rem)] lg:grid-cols-2">
      <div className="lg:sticky lg:top-28 lg:self-start">
        <h2 id="reunion-titre" className="lp-title text-navy-deep">
          Répondez pendant la réunion.
        </h2>
        <p className="lp-lead mt-6 max-w-[40ch] text-ink-soft">
          Pour les bailleurs sociaux et les promoteurs, au moment où le programme se décide : avec la commune, le comité d&apos;engagement ou l&apos;architecte autour de la table.
        </p>
      </div>
      <dl>
        {QUESTIONS.map(({ asked, answer }) => (
          <div key={asked} className="lp-reveal border-t border-navy-deep/15 py-7 last:border-b">
            <dt className="lp-subtitle text-navy-deep">{french(`« ${asked} »`)}</dt>
            <dd className="mt-3 max-w-[52ch] text-[17px] leading-relaxed text-ink-soft">{french(answer)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
