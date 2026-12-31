import { Plus } from "lucide-react";
import { french } from "@/components/ui/french";

/** Les réponses honnêtes de `docs/03-demonstration.md`. */
const QUESTIONS = [
  {
    asked: "Est-ce vraiment de l'IA ?",
    answer: "Oui, pour comprendre les phrases libres. Les demandes courantes sont comprises par des règles, sans IA : c'est ce que vous venez d'essayer sur cette page. Dans les deux cas, seule la phrase est interprétée ; c'est le moteur qui calcule.",
  },
  {
    asked: "La maquette remplace-t-elle l'architecte ?",
    answer: "Non. C'est une volumétrie indicative, générée à partir du programme et du terrain que vous donnez. Elle sert à décider du programme avant de lancer les études.",
  },
  {
    asked: "Peut-on partir de nos propres plans ?",
    answer: "Oui. Vous importez un PDF ou une image, vous donnez l'échelle avec deux points, puis vous redessinez le logement par-dessus. Le dessin lui-même n'est jamais mesuré automatiquement : toutes les dimensions viennent de vos tracés.",
  },
  {
    asked: "D'où viennent les règles d'urbanisme ?",
    answer: "De vous, toujours. À partir d'une adresse, l'application retrouve la parcelle, sa zone du PLU, ses servitudes et ses risques dans des services publics, puis ouvre le règlement et propose les chiffres qu'elle y lit, avec la page. Vous confirmez chaque règle. L'étude ne tient pas compte de la pente ni du sol.",
  },
  {
    asked: "Sait-elle où sont les murs porteurs ?",
    answer: "Non, et elle le dit. Vous les indiquez sur le plan, avec les poteaux et les gaines. Ensuite, elle ne les déplace plus.",
  },
  {
    asked: "Où sont nos données ?",
    answer: "Dans une base hébergée en Irlande. Chaque organisation ne voit que ses projets ; cette séparation est testée à chaque modification du code.",
  },
];

export function Questions() {
  return (
    <section id="questions" aria-labelledby="questions-titre" className="px-(--lp-gutter) py-[clamp(4.5rem,10vw,9rem)]">
      <h2 id="questions-titre" className="lp-title text-navy-deep">
        Vos questions, sans détour.
      </h2>
      <div className="mt-[clamp(2rem,4vw,4rem)] border-t border-navy-deep/15">
        {QUESTIONS.map(({ asked, answer }) => (
          <details key={asked} name="questions" className="lp-question border-b border-navy-deep/15">
            <summary className="flex items-center gap-6 py-5">
              <span className="lp-subtitle flex-1 text-navy-deep">{french(asked)}</span>
              <Plus className="size-7 shrink-0 text-navy-deep transition-transform" aria-hidden />
            </summary>
            <p className="max-w-[64ch] pb-7 text-[17px] leading-relaxed text-ink-soft">{french(answer)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
