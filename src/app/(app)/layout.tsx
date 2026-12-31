import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { Notice } from "@/components/ui/notice";
import { MainNav } from "@/features/dashboard/main-nav";
import { requireSession } from "@/server/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:gap-8 sm:px-6">
          <Link href="/projets" className="rounded-md">
            <Logo />
          </Link>
          <MainNav />
          {session.email && (
            <span className="ml-auto hidden max-w-60 truncate text-sm text-ink-muted md:block">{session.email}</span>
          )}
        </div>
      </header>
      {session.mode === "demo" && (
        <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6">
          <Notice>
            Mode démonstration : aucune base de données n&apos;est connectée. Vous pouvez explorer la
            Résidence Horizon, mais pas enregistrer de projet.
          </Notice>
        </div>
      )}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}
