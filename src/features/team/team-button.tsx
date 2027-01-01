import { UserPlus, Users } from "lucide-react";
import type { Present } from "@/domain/team";
import { Avatar } from "./avatar";

const MAX_SHOWN = 3;

/** Dans la barre du haut : qui d'autre est là. Ouvre les participants et l'invitation. */
export function TeamButton({ present, isOwner, onOpen }: { present: readonly Present[]; isOwner: boolean; onOpen: () => void }) {
  const label = isOwner ? "Partager" : "Participants";
  const here = present.map((p) => `${p.name} (${p.place})`).join(", ");
  const Icon = isOwner ? UserPlus : Users;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={present.length > 0 ? `${label}. En ce moment : ${here}` : label}
      title={present.length > 0 ? `En ce moment : ${here}` : isOwner ? "Inviter quelqu'un à travailler sur ce projet" : "Voir qui participe à ce projet"}
      className="flex h-9 items-center gap-2 rounded-lg px-1 text-sm font-semibold text-navy transition-colors hover:bg-tint sm:mr-1 sm:px-2.5"
    >
      {present.length === 0 ? (
        <Icon className="mx-1 size-[18px] sm:mx-0" aria-hidden />
      ) : (
        <span className="flex -space-x-1.5">
          {present.slice(0, MAX_SHOWN).map((p) => (
            <Avatar key={p.id} name={p.name} className="ring-2 ring-surface" />
          ))}
          {present.length > MAX_SHOWN && <span className="z-10 grid size-7 place-items-center rounded-full bg-tint text-[11px] font-bold ring-2 ring-surface">+{present.length - MAX_SHOWN}</span>}
        </span>
      )}
      <span className="max-xl:hidden">{label}</span>
    </button>
  );
}
