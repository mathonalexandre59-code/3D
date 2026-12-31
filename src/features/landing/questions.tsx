import { Plus } from "lucide-react";
import { french } from "@/components/ui/french";

/** Les réponses honnêtes de `docs/03-demonstration.md`, en plus court. */
const QUESTIONS = [
  { asked: "L'IA peut-elle se tromper dans les chiffres ?", answer: "Elle n'en calcule aucun. Elle traduit votre phrase, un moteur de calcul fait le reste, et vous voyez le résultat avant d'accepter." },
  { asked: "Faut-il toujours un architecte ?", answer: "Oui. Vous préparez le programme, l'architecte conçoit le projet. Les maquettes, les plans et les surfaces sont indicatifs." },
  { asked: "D'où viennent la parcelle et le PLU ?", answer: "De services publics. Quand la commune a publié son règlement, l'application l'ouvre à la bonne zone et propose les chiffres qu'elle y lit, avec la page. Vous confirmez chaque règle ; seul le service instructeur tranche." },
  { asked: "Et pour nos logements existants ?", answer: "Importez le plan, donnez l'échelle avec deux points, puis redessinez les murs par-dessus. Le logement se modifie ensuite comme les autres. Vous indiquez les murs porteurs : l'application ne les devine pas." },
  { asked: "Où sont nos données ?", answer: "Dans une base hébergée en Irlande. Chaque organisme ne voit que ses projets." },
];

export function Questions() {
  return (
    <section id="questions" aria-labelledby="questions-titre" className="grid gap-x-[clamp(2rem,6vw,7rem)] gap-y-10 px-(--lp-gutter) py-(--lp-space) lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <h2 id="questions-titre" className="lp-title text-navy-deep">
        Vos questions.
      </h2>
      <div className="border-t border-navy-deep/20">
        {QUESTIONS.map(({ asked, answer }) => (
          <details key={asked} name="questions" className="lp-question border-b border-navy-deep/20">
            <summary className="flex items-center gap-6 py-5">
              <span className="lp-asked flex-1 text-navy-deep">{french(asked)}</span>
              <Plus className="size-5 shrink-0 text-navy-deep transition-transform" aria-hidden />
            </summary>
            <p className="max-w-[58ch] pb-6 text-[17px] leading-relaxed text-ink-soft">{french(answer)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
