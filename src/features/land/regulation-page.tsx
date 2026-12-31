"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { normalize } from "@/domain/assistant/normalize";
import type { PdfFile, TextSpot } from "../documents/plan-file";
import type { Size } from "../documents/plan-view";

/** Les morceaux de la page qui appartiennent à la phrase citée. */
function marked(spots: readonly TextSpot[], quote: string): TextSpot[] {
  const text = ` ${normalize(quote)} `;
  return spots.filter((spot) => {
    const words = normalize(spot.text);
    return words.length >= 9 ? text.includes(words) : words.length >= 3 && /\d/.test(words) && text.includes(` ${words} `);
  });
}

/** Une page du règlement, la phrase citée surlignée. */
export function RegulationPage({ file, page, quote, onPage }: { file: PdfFile; page: number; quote: string; onPage: (page: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [size, setSize] = useState<Size | null>(null);
  const [marks, setMarks] = useState<TextSpot[]>([]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (width === 0) return;
    let isGone = false;
    let cancel = () => {};
    void (async () => {
      const [sheet, spots] = await Promise.all([file.page(page), file.spots(page)]);
      if (isGone || !canvas.current) return;
      const scale = (width / sheet.size.width) * Math.min(2, window.devicePixelRatio || 1);
      const drawing = sheet.draw(canvas.current, { region: { x: 0, y: 0, width: sheet.size.width * scale, height: sheet.size.height * scale }, scale, rotation: 0 });
      cancel = drawing.cancel;
      const found = marked(spots, quote);
      setSize(sheet.size);
      setMarks(found);
      const top = found.length > 0 ? Math.min(...found.map((m) => m.y)) * (width / sheet.size.width) : 0;
      frame.current?.scrollTo({ top: Math.max(0, top - 90) });
      await drawing.done.catch(() => {});
    })().catch(() => {});
    return () => {
      isGone = true;
      cancel();
    };
  }, [file, page, quote, width]);

  const turn = "grid size-8 place-items-center rounded-lg text-ink-soft hover:bg-canvas disabled:opacity-35";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-center gap-1 border-b border-line py-1 text-sm text-ink-soft tabular-nums">
        <button type="button" aria-label="Page précédente" disabled={page <= 1} onClick={() => onPage(page - 1)} className={turn}>
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        Page {page} sur {file.pageCount}
        <button type="button" aria-label="Page suivante" disabled={page >= file.pageCount} onClick={() => onPage(page + 1)} className={turn}>
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
      <div ref={frame} className="relative min-h-0 flex-1 overflow-y-auto bg-white">
        <div className="relative" style={size && width ? { height: (size.height * width) / size.width } : undefined}>
          <canvas ref={canvas} className="block w-full" role="img" aria-label={`Page ${page} du règlement`} />
          {size &&
            marks.map((m, i) => (
              <span
                key={i}
                className="pointer-events-none absolute rounded-[2px] bg-[#ffd54a]/45 mix-blend-multiply"
                style={{ left: `${(m.x / size.width) * 100}%`, top: `${(m.y / size.height) * 100}%`, width: `${(m.width / size.width) * 100}%`, height: `${(m.height / size.height) * 100}%` }}
                aria-hidden
              />
            ))}
        </div>
      </div>
    </div>
  );
}
