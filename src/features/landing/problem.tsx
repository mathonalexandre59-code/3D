/** Le problème, dit en une phrase dont les mots se rayent au fil du défilement. */
export function Problem() {
  return (
    <section aria-label="Pourquoi" className="px-(--lp-gutter) py-[clamp(4.5rem,11vw,10rem)]">
      <p className="lp-title max-w-[22ch] text-navy-deep">
        Changer cinq logements, c&apos;est reprendre <s className="lp-strike">le tableau</s>, <s className="lp-strike">les surfaces</s>, <s className="lp-strike">les plans</s> et{" "}
        <s className="lp-strike">la maquette</s>.
      </p>
      <p className="lp-title mt-[0.35em] text-[#1d5bbf]">Ou écrire une phrase.</p>
    </section>
  );
}
