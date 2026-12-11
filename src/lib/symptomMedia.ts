import { supabase } from "@/integrations/supabase/client";

/**
 * Symptom-video media persistence (Sprint Item P2-1).
 *
 * The video flow extracts frames + an audio clip and uploads them to the
 * private `damage-photos` bucket. What survives is the STORAGE PATHS, never
 * signed URLs (they die in an hour). Paths are written onto the diagnostic
 * session (durable) and stashed in this browser as the bridge for guest
 * flows, whose sessions cannot be updated under RLS. Referral packages copy
 * the paths into `video_frame_urls` / `audio_clip_url`; view-time edge
 * functions mint fresh signed URLs for the shop.
 */
export interface SymptomMedia {
  framePaths: string[];
  audioPath: string | null;
}

export const SYMPTOM_MEDIA_STASH_KEY = "wrenchli_symptom_media_v1";

interface StashedSymptomMedia extends SymptomMedia {
  capturedAt: string;
}

/**
 * Upload the extracted audio clip so it survives the analysis call.
 * Best-effort: returns the storage path, or null when the upload fails
 * (the analysis itself must not fail because the clip could not be kept).
 *
 * The `chat-` name prefix is required, not cosmetic: the damage-photos
 * bucket's anonymous/authenticated insert policies only allow object names
 * matching `chat-%` (or an owner-uid folder for signed-in users). A
 * `video-audio/...` path is rejected by RLS for every caller.
 */
export async function uploadSymptomAudio(
  audio: Blob | File,
): Promise<string | null> {
  try {
    const path = `chat-audio-${crypto.randomUUID()}.wav`;
    const { error } = await supabase.storage
      .from("damage-photos")
      .upload(path, audio, { contentType: "audio/wav", cacheControl: "3600" });
    if (error) {
      console.error("[symptom media] audio upload failed:", error);
      return null;
    }
    return path;
  } catch (err) {
    console.error("[symptom media] audio upload failed:", err);
    return null;
  }
}

export function stashSymptomMedia(media: SymptomMedia): void {
  try {
    const payload: StashedSymptomMedia = {
      ...media,
      capturedAt: new Date().toISOString(),
    };
    localStorage.setItem(SYMPTOM_MEDIA_STASH_KEY, JSON.stringify(payload));
  } catch {
    // Storage unavailable (private mode, quota) — the session write is the
    // durable path; the stash is only a bridge.
  }
}

export function readStashedSymptomMedia(): SymptomMedia | null {
  try {
    const raw = localStorage.getItem(SYMPTOM_MEDIA_STASH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StashedSymptomMedia>;
    const framePaths = Array.isArray(parsed.framePaths)
      ? parsed.framePaths.filter((p): p is string => typeof p === "string")
      : [];
    const audioPath =
      typeof parsed.audioPath === "string" ? parsed.audioPath : null;
    if (framePaths.length === 0 && !audioPath) return null;
    return { framePaths, audioPath };
  } catch {
    return null;
  }
}

export function clearStashedSymptomMedia(): void {
  try {
    localStorage.removeItem(SYMPTOM_MEDIA_STASH_KEY);
  } catch {
    // ignore
  }
}

/**
 * Write media paths onto the diagnostic session row. Best-effort: returns
 * false when the write is not permitted (anonymous sessions are insert-only
 * under RLS) or fails; callers keep the browser stash as the fallback.
 */
export async function persistSymptomMediaToSession(
  sessionId: string,
  media: SymptomMedia,
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("diagnostic_sessions")
      .update({
        symptom_frame_paths: media.framePaths,
        symptom_audio_path: media.audioPath,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any)
      .eq("id", sessionId);
    return !error;
  } catch {
    return false;
  }
}

/**
 * Resolve the media for a session: the session row's columns first (durable,
 * works across browsers for signed-in owners), then this browser's stash
 * (the guest bridge). Returns null when neither has media.
 */
export async function resolveSessionMedia(
  sessionId: string | null | undefined,
): Promise<SymptomMedia | null> {
  if (sessionId) {
    try {
      const { data, error } = await supabase
        .from("diagnostic_sessions")
        .select("symptom_frame_paths, symptom_audio_path")
        .eq("id", sessionId)
        .maybeSingle();
      if (!error && data) {
        const row = data as unknown as {
          symptom_frame_paths?: string[] | null;
          symptom_audio_path?: string | null;
        };
        const framePaths = Array.isArray(row.symptom_frame_paths)
          ? row.symptom_frame_paths
          : [];
        const audioPath = row.symptom_audio_path ?? null;
        if (framePaths.length > 0 || audioPath) {
          return { framePaths, audioPath };
        }
      }
    } catch {
      // Fall through to the stash.
    }
  }
  return readStashedSymptomMedia();
}
