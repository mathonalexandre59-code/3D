import { clsx } from "clsx";
import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const TONES = {
  info: { icon: Info, className: "bg-tint text-navy" },
  warning: { icon: TriangleAlert, className: "bg-warning-tint text-warning-ink" },
  error: { icon: CircleAlert, className: "bg-danger-tint text-danger" },
} as const;

export function Notice({
  tone = "info",
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  const { icon: Icon, className: colors } = TONES[tone];
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={clsx("flex gap-2.5 rounded-lg px-3.5 py-3 text-sm leading-relaxed", colors, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}
