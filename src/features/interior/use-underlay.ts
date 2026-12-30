import { useEffect, useMemo, useState } from "react";
import { toPage, type Interior, type Survey } from "@/domain/interior";
import type { ProjectDocument } from "@/domain/documents";
import { openPlan, type PlanFile } from "../documents/plan-file";
import { rotatedSize } from "../documents/plan-view";
import type { Documents } from "../documents/use-documents";
import { usePlanLoader } from "../documents/use-plan-loader";

/** Le plan importé, à montrer sous un logement redessiné. */
export interface Underlay {
  status: "loading" | "ready" | "missing" | "failed";
  image: UnderlayImage | null;
}
/** Une image, et la partie de la page qu'elle montre, en unités de la page. */
interface UnderlayImage {
  key: string;
  address: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ce que l'on montre autour du logement, en mètres. */
const AROUND = 1.6;
/** Plus grand côté de l'image, en pixels. */
const MAX_SIDE = 3200;
const NONE: ProjectDocument = { id: "", name: "", format: "pdf", size: 0, createdAt: "" };

/** Dessine la partie du plan importé qui se trouve sous le logement. Rien n'y est lu. */
export function useUnderlay(plan: Interior, documents: Documents): Underlay | null {
  const survey = plan.survey ?? null;
  const document = documents.documents.find((d) => d.id === survey?.document.id) ?? null;
  const load = usePlanLoader(document ?? NONE, documents);
  const [image, setImage] = useState<UnderlayImage | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const region = useMemo(() => (survey ? regionOf(survey, plan) : null), [survey, plan]);
  // Seuls le document et l'endroit regardé comptent : déplacer une cloison ne redessine rien.
  const key = survey && document && region ? JSON.stringify([document.id, survey.page, survey.rotation, region]) : null;

  useEffect(() => {
    if (!key || !document) return;
    const [, page, rotation, area] = JSON.parse(key) as [string, number, Survey["rotation"], ReturnType<typeof regionOf>];
    const controller = new AbortController();
    let file: PlanFile | null = null;
    let address: string | null = null;
    const draw = async () => {
      const blob = await load(controller.signal, () => {});
      file = await openPlan(blob, document.format);
      const sheet = await file.page(page);
      const size = rotatedSize(sheet.size, rotation);
      const [x, y] = [Math.max(0, area.x), Math.max(0, area.y)];
      const [width, height] = [Math.min(size.width, area.x + area.width) - x, Math.min(size.height, area.y + area.height) - y];
      if (width < 1 || height < 1) throw new Error("Le logement est hors de la page.");
      const scale = MAX_SIDE / Math.max(width, height);
      const canvas = window.document.createElement("canvas");
      await sheet.draw(canvas, { region: { x: x * scale, y: y * scale, width: width * scale, height: height * scale }, scale, rotation }).done;
      const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
      if (!picture) throw new Error("Image impossible.");
      if (controller.signal.aborted) return;
      address = URL.createObjectURL(picture);
      setImage({ key, address, x, y, width, height });
    };
    draw()
      .catch((cause) => {
        if (controller.signal.aborted) return;
        console.error("[plans] affichage sous le logement impossible :", cause);
        setFailedKey(key);
      })
      .finally(() => file?.close());
    return () => {
      controller.abort();
      if (address) URL.revokeObjectURL(address);
    };
    // `document` change quand on le renomme : `key` et `load` suffisent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load]);

  if (!survey) return null;
  if (!document) return { status: "missing", image: null };
  if (failedKey === key) return { status: "failed", image: null };
  const current = image?.key === key ? image : null;
  return { status: current ? "ready" : "loading", image: current };
}

/** Le rectangle de la page qui contient le logement, même incliné. */
function regionOf(survey: Survey, { width, depth }: Pick<Interior, "width" | "depth">) {
  const corners = [
    [-AROUND, -AROUND],
    [width + AROUND, -AROUND],
    [width + AROUND, depth + AROUND],
    [-AROUND, depth + AROUND],
  ].map(([x, y]) => toPage(survey, { x, y }));
  const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
  const [x, y] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
  return { x, y, width: Math.ceil(Math.max(...xs)) - x, height: Math.ceil(Math.max(...ys)) - y };
}
