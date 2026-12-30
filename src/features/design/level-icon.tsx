import { clsx } from "clsx";
import { Info, OctagonX, TriangleAlert } from "lucide-react";
import type { Level } from "@/domain/design";

const ICONS = {
  blocking: { icon: OctagonX, className: "text-danger" },
  warning: { icon: TriangleAlert, className: "text-[#b7791f]" },
  info: { icon: Info, className: "text-ink-muted" },
} as const;

/** L'icône d'un niveau d'alerte. Le texte à côté dit toujours la même chose que la couleur. */
export function LevelIcon({ level, className }: { level: Level; className?: string }) {
  const { icon: Icon, className: color } = ICONS[level];
  return <Icon className={clsx("size-4 shrink-0", color, className)} aria-hidden />;
}
