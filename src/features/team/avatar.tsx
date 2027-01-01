import { clsx } from "clsx";
import { initials } from "@/domain/team";

/** Les initiales d'une personne. `pending` : invitée, pas encore là. */
export function Avatar({ name, pending = false, className }: { name: string; pending?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={clsx(
        "grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold tracking-tight",
        pending ? "border border-dashed border-line-strong text-ink-muted" : "bg-navy text-white",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
