"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { LinkPending } from "@/components/ui/link-pending";
import type { Entrance } from "@/server/auth/session";
import { useEntrance } from "./use-entrance";

/** Où mène l'entrée dans l'application, selon le visiteur. */
const WAYS_IN = {
  account: { main: { href: "/connexion?compte=nouveau", label: "Créer un compte" }, second: { href: "/connexion", label: "Se connecter" } },
  signedIn: { main: { href: "/projets", label: "Mes projets" }, second: null },
  open: { main: { href: "/projets", label: "Ouvrir l'application" }, second: null },
} as const satisfies Record<Entrance, { main: { href: string; label: string }; second: { href: string; label: string } | null }>;

export const pill = (tone: "navy" | "white" | "line" | "ghost", large = false) =>
  clsx(
    "relative inline-flex items-center justify-center gap-2 overflow-clip rounded-full font-semibold whitespace-nowrap transition-colors",
    large ? "h-14 px-7 text-lg" : "h-10 px-4.5 text-sm",
    tone === "navy" && "bg-navy-deep text-white hover:bg-[#1d5bbf]",
    tone === "white" && "bg-white text-navy-deep hover:bg-tint",
    tone === "line" && "border border-navy-deep/30 text-navy-deep hover:border-navy-deep hover:bg-white/50",
    tone === "ghost" && "text-navy-deep hover:bg-white/50",
  );

export function EntranceLinks({ usual, large = false }: { usual: Entrance; large?: boolean }) {
  const { main, second } = WAYS_IN[useEntrance(usual)];
  const other = second && (
    <Link href={second.href} className={pill(large ? "line" : "ghost", large)}>
      {second.label}
      <LinkPending />
    </Link>
  );
  // Dans la page, l'action principale vient en premier ; dans l'en-tête, elle ferme la ligne.
  return (
    <>
      {!large && other}
      <Link href={main.href} className={pill("navy", large)}>
        {main.label}
        <LinkPending tone="bg-white" />
      </Link>
      {large && other}
    </>
  );
}
