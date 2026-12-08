import { useEffect, useState } from "react";
import { fetchAnimeBanner, peekAnimeBanner } from "./anime-banner";

/** Keep unresolved artwork separate from a confirmed absence, including across route changes. */
export function useAnimeBanner(malId: number, preview?: string) {
  const [result, setResult] = useState<{ id: number; image: string | null } | null>(null);
  const valid = Number.isInteger(malId) && malId > 0;
  const cached = peekAnimeBanner(malId);
  const image = preview ?? (result?.id === malId ? result.image : cached);
  useEffect(() => {
    if (preview || !Number.isInteger(malId) || malId <= 0) return;
    let active = true;
    void fetchAnimeBanner(malId)
      .then((image) => { if (active) setResult({ id: malId, image }); })
      .catch(() => { if (active) setResult({ id: malId, image: null }); });
    return () => { active = false; };
  }, [malId, preview]);
  return { image: image ?? null, loading: valid && image === undefined };
}
