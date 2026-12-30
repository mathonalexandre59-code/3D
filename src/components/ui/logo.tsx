/** Une bulle de conversation dont les lignes de texte sont les étages d'un bâtiment. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden={!compact} role={compact ? "img" : undefined} aria-label={compact ? "ARCHI CHAT AI" : undefined}>
        <path
          d="M7 2h18a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5H14l-6.200 4.900A.5.5 0 0 1 7 29.500V25a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Z"
          fill="#14305a"
        />
        <path d="M8 17.500h16v3H8z" fill="#fff" />
        <path d="M8 12h12v3H8z" fill="#fff" opacity=".82" />
        <path d="M8 6.500h8v3H8z" fill="#56a8f0" />
      </svg>
      {!compact && (
        <span className="font-display text-[15px] font-bold whitespace-nowrap">
          ARCHI CHAT <span className="font-medium text-ink-muted">AI</span>
        </span>
      )}
    </span>
  );
}
