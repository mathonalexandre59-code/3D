"use client";

import { useSyncExternalStore } from "react";
import { Logo } from "@/components/ui/logo";
import type { Entrance } from "@/server/auth/session";
import { EntranceLinks } from "./entrance-links";

const SECTIONS = [
  { href: "#plans", label: "Plans" },
  { href: "#projet", label: "Du terrain au logement" },
  { href: "#limites", label: "Ce que l'IA ne fait pas" },
  { href: "#questions", label: "Questions" },
];

const onScroll = (notify: () => void) => {
  window.addEventListener("scroll", notify, { passive: true });
  return () => window.removeEventListener("scroll", notify);
};

/** L'en-tête de la page de présentation : quatre raccourcis et l'entrée dans l'application, toujours à portée. */
export function SiteHeader({ entrance }: { entrance: Entrance }) {
  // Posé sur le ciel en haut de page, sur un fond clair ensuite : il reste lisible partout.
  const scrolled = useSyncExternalStore(onScroll, () => window.scrollY > 24, () => false);
  return (
    <header data-scrolled={scrolled} className="fixed inset-x-0 top-0 z-30 transition-colors duration-300 data-[scrolled=true]:bg-canvas/98">
      <div className="flex h-16 items-center gap-6 px-(--lp-gutter)">
        <a href="#haut" aria-label="ARCHI CHAT AI, haut de la page">
          <span className="max-sm:hidden">
            <Logo />
          </span>
          <span className="sm:hidden">
            <Logo compact />
          </span>
        </a>
        <nav aria-label="Sections de la page" className="mx-auto max-lg:hidden">
          <ul className="flex gap-7 text-sm font-medium text-navy-deep">
            {SECTIONS.map(({ href, label }) => (
              <li key={href}>
                <a href={href} className="underline-offset-4 hover:underline">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-1.5 max-lg:ml-auto">
          <EntranceLinks entrance={entrance} />
        </div>
      </div>
    </header>
  );
}
