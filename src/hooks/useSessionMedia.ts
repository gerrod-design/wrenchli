import { useEffect, useState } from "react";
import {
  resolveSessionMedia,
  type SymptomMedia,
} from "@/lib/symptomMedia";

/**
 * Resolve the symptom-video media (frame paths + audio path) captured for a
 * diagnostic session, so package creation can carry the recording to the
 * shop (P2-1). Session columns first, browser stash as the guest bridge.
 * Returns null until resolved or when no media exists.
 */
export function useSessionMedia(
  sessionId: string | null | undefined,
): SymptomMedia | null {
  const [media, setMedia] = useState<SymptomMedia | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!sessionId) {
      // No session: the browser stash is the only possible source.
      void resolveSessionMedia(null).then((resolved) => {
        if (!cancelled) setMedia(resolved);
      });
      return () => {
        cancelled = true;
      };
    }
    void resolveSessionMedia(sessionId).then((resolved) => {
      if (!cancelled) setMedia(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  return media;
}
