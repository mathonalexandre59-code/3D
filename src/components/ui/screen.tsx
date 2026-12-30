import { clsx } from "clsx";
import type { ReactNode } from "react";

/** Le cadre commun des écrans d'un projet : un titre, une phrase, une action, puis le contenu. */
export function Screen({ title, lead, actions, footer, narrow = false, className, children }: {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  /** Flotte au-dessus du contenu : la barre d'enregistrement. */
  footer?: ReactNode;
  /** Une liste à lire : le titre et les boutons s'arrêtent où elle s'arrête. */
  narrow?: boolean;
  /** Le contenu défile, sauf s'il occupe exactement l'écran. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="@container relative flex h-full flex-col bg-surface">
      <header className={clsx("flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-5 pt-4 pb-3 sm:px-7", narrow && "max-w-[51.5rem]")}>
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="font-display text-xl leading-tight font-semibold">{title}</h2>
          {lead && <p className="mt-0.5 text-sm text-ink-muted">{lead}</p>}
        </div>
        {actions}
      </header>
      <div className={clsx("relative min-h-0 flex-1", className ?? "overflow-y-auto px-5 pb-24 sm:px-7")}>{children}</div>
      {footer}
    </section>
  );
}
