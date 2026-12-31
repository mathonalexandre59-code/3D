import { useState } from "react";
import type { Commune, MarketProfile } from "@/domain/market";
import { chooseCommune } from "@/server/market/actions";

/** Les données de marché du projet, et le choix de sa commune. */
export function useMarket(projectId: string, initial: MarketProfile | null) {
  const [market, setMarket] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Renvoie vrai si la commune est enregistrée. */
  const choose = async ({ code }: Pick<Commune, "code">): Promise<boolean> => {
    setSaving(true);
    setError(null);
    const result = await chooseCommune({ projectId, code })
      .catch(() => ({ status: "error" as const, message: "La connexion a échoué. Vérifiez votre réseau, puis réessayez." }))
      .finally(() => setSaving(false));
    if (result.status === "error") {
      setError(result.message);
      return false;
    }
    setMarket(result.market);
    return true;
  };

  return { market, saving, error, choose };
}
export type Market = ReturnType<typeof useMarket>;
