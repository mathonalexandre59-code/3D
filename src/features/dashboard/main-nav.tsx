"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Projets" },
  { href: "/parametres", label: "Paramètres" },
] as const;

export function MainNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Navigation principale" className="flex gap-1">
      {LINKS.map(({ href, label }) => {
        const active = href === "/" ? !pathname.startsWith("/parametres") : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-tint text-navy" : "text-ink-soft hover:bg-canvas",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
