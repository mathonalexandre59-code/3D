"use client";

import { clsx } from "clsx";
import { useLinkStatus } from "next/link";

/** À placer dans un lien : un trait animé confirme le clic pendant que la page se prépare. */
export function LinkPending({ tone = "bg-navy" }: { /** La couleur du trait, selon le fond. */ tone?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={clsx("absolute inset-x-0 bottom-0 h-0.5 transition-opacity", tone, pending ? "animate-pulse opacity-100 delay-100" : "opacity-0")}
    />
  );
}
