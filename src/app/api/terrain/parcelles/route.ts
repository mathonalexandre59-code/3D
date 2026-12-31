import { z } from "zod";
import { requireSession } from "@/server/auth/session";
import { parcelsIn } from "@/server/land/service";

const boundsSchema = z
  .string()
  .max(120)
  .transform((text) => text.split(",").map(Number))
  .pipe(z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85), z.number().min(-180).max(180), z.number().min(-85).max(85)]))
  .refine(([west, south, east, north]) => west < east && south < north);

/** Les parcelles visibles sur la carte. Des données publiques, réservées aux personnes connectées. */
export async function GET(request: Request) {
  await requireSession();
  const bounds = boundsSchema.safeParse(new URL(request.url).searchParams.get("cadre") ?? "");
  if (!bounds.success) return Response.json({ status: "unavailable" }, { status: 400 });
  const answer = await parcelsIn(bounds.data);
  return Response.json(answer, { headers: { "Cache-Control": answer.status === "ok" ? "private, max-age=600" : "no-store" } });
}
