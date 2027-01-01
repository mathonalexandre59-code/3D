import { entrance } from "@/server/auth/session";

/** Où mène l'entrée dans l'application, pour ce visiteur. La page de présentation, elle, est la même pour tous. */
export async function GET() {
  return Response.json(await entrance(), { headers: { "Cache-Control": "private, no-store" } });
}
