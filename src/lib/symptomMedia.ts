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
  /**
   * S-2: the full video in the symptom-videos bucket. Carried only by the
   * browser's saved copy: the session row is not read for it, so a
   * database without the column yet cannot break the frames and audio.
   */
  videoPath?: string | null;
}

export const SYMPTOM_MEDIA_STASH_KEY = "wrenchli_symptom_media_v1";

interface StashedSymptomMedia extends SymptomMedia {
  capturedAt: string;
  /**
   * S-2 note 5.1: the recording this saved copy belongs to. Late writes
   * for another id (an old recording, a closed window) are ignored.
   */
  recordingId?: string;
  /** S-2: the full video is still uploading (Share waits for it). */
  videoPending?: boolean;
}

function readStashRaw(): Partial<StashedSymptomMedia> | null {
  try {
    const raw = localStorage.getItem(SYMPTOM_MEDIA_STASH_KEY);
    return raw ? (JSON.parse(raw) as Partial<StashedSymptomMedia>) : null;
  } catch {
    return null;
  }
}

function writeStash(payload: Partial<StashedSymptomMedia>): void {
  try {
    localStorage.setItem(SYMPTOM_MEDIA_STASH_KEY, JSON.stringify(payload));
  } catch {
    // Storage unavailable (private mode, quota): the stash is only a bridge.
  }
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

/**
 * Approved by Gerrod, Dec 16 (S-2 note section 6). Shown before the upload;
 * the same text is saved with the uploaded file.
 */
export const SYMPTOM_VIDEO_CONSENT =
  "This video will be shared only with the repair shop you choose.";

export const SYMPTOM_VIDEO_BUCKET = "symptom-videos";

/**
 * "video/webm;codecs=vp9,opus" -> "video/webm". The symptom-videos bucket
 * only accepts the plain type, and Chrome's recorder adds the codecs
 * (checked on a local copy, Dec 21).
 */
export function plainVideoType(type: string): string {
  return type.split(";")[0].trim().toLowerCase();
}

/**
 * File extension for the stored name. Null means the type is not one the
 * symptom-videos bucket accepts.
 */
export function videoExtension(type: string): "webm" | "mp4" | "mov" | null {
  switch (plainVideoType(type)) {
    case "video/webm":
      return "webm";
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    default:
      return null;
  }
}

/**
 * Upload the full symptom video (S-2) so the shop can watch it. Returns the
 * storage path `chat-<uuid>.<ext>`, or null when it fails, so the caller can
 * show an error with a retry (no silent failure).
 *
 * The `chat-` prefix is required: the bucket's upload rule only allows
 * names matching `chat-%`. The browser never reads the video back; shops
 * get a signed link made at view time by referral-media-sign.
 *
 * Consent is saved on the file itself (S-2 note section 6): the chat has no
 * session to record it on. Only called after the consent line was shown.
 */
export async function uploadSymptomVideoFile(
  video: Blob | File,
): Promise<string | null> {
  const ext = videoExtension(video.type);
  if (!ext) {
    console.error("[symptom media] unsupported video type:", video.type);
    return null;
  }
  try {
    const path = `chat-${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from(SYMPTOM_VIDEO_BUCKET)
      .upload(path, video, {
        contentType: plainVideoType(video.type),
        cacheControl: "3600",
        metadata: {
          consent_text: SYMPTOM_VIDEO_CONSENT,
          consent_at: new Date().toISOString(),
        },
      });
    if (error) {
      console.error("[symptom media] video upload failed:", error);
      return null;
    }
    return path;
  } catch (err) {
    console.error("[symptom media] video upload failed:", err);
    return null;
  }
}

/**
 * S-2 note 5.1: a new recording replaces any earlier saved copy, so an old
 * recording cannot travel with a later referral (problem 7). Returns the
 * new recording id.
 */
export function startSymptomRecording(withVideo: boolean): string {
  const recordingId = crypto.randomUUID();
  writeStash({
    recordingId,
    framePaths: [],
    audioPath: null,
    videoPending: withVideo,
    capturedAt: new Date().toISOString(),
  });
  return recordingId;
}

/**
 * Save the frame and audio paths. With a recording id, it writes only while
 * that recording is still the current one (not closed, cleared or
 * replaced). Without one (the chat's Upload Photo video and the older
 * analysis path), it starts a new saved copy, replacing any earlier one.
 */
export function stashSymptomMedia(
  media: SymptomMedia,
  recordingId?: string,
): void {
  if (recordingId) {
    const current = readStashRaw();
    if (current?.recordingId !== recordingId) return;
    writeStash({
      ...current,
      framePaths: media.framePaths,
      audioPath: media.audioPath,
    });
    return;
  }
  writeStash({
    ...media,
    recordingId: crypto.randomUUID(),
    capturedAt: new Date().toISOString(),
  });
}

/**
 * Upload the full video for a recording and add its path to the saved copy
 * once done, only if the copy still belongs to that recording (a late
 * result for an old recording is ignored). Also used by Retry. Never
 * rejects: a failure resolves to null.
 */
export async function uploadVideoForRecording(
  video: Blob | File,
  recordingId: string,
): Promise<string | null> {
  const before = readStashRaw();
  if (before?.recordingId === recordingId) {
    writeStash({ ...before, videoPending: true });
  }
  uploadsInFlight.add(recordingId);
  let path: string | null;
  try {
    path = await uploadSymptomVideoFile(video);
  } finally {
    uploadsInFlight.delete(recordingId);
  }
  const current = readStashRaw();
  if (current?.recordingId === recordingId) {
    writeStash({
      ...current,
      videoPending: false,
      ...(path ? { videoPath: path } : {}),
    });
  }
  return path;
}

/**
 * Clear the saved copy if it still belongs to this recording: the window
 * was closed before the result, or the analysis failed (no assessment).
 */
export function discardSymptomRecording(recordingId: string): void {
  if (readStashRaw()?.recordingId === recordingId) {
    clearStashedSymptomMedia();
  }
}

/**
 * "Used" = included in a sent package (S-2 note 5.1): clear the saved copy
 * when the package carried its frames.
 */
export function clearStashedSymptomMediaIfSent(sentFramePaths: string[]): void {
  if (matchesSavedFrames(readStashRaw(), sentFramePaths)) {
    clearStashedSymptomMedia();
  }
}

function matchesSavedFrames(
  saved: Partial<StashedSymptomMedia> | null,
  framePaths: string[],
): boolean {
  if (framePaths.length === 0) return false;
  const savedFrames = Array.isArray(saved?.framePaths) ? saved.framePaths : [];
  return (
    savedFrames.length === framePaths.length &&
    savedFrames.every((p) => framePaths.includes(p))
  );
}

/**
 * Video uploads running in THIS page. After a reload the upload has
 * stopped, so a saved "still uploading" mark alone must not make Share
 * wait (S-2 note 5.1: after a reload the video cannot be sent).
 */
const uploadsInFlight = new Set<string>();

export type SavedVideoWait =
  | { status: "ready"; videoPath: string }
  | { status: "none" }
  | { status: "timeout" };

/**
 * S-2 note 5.1, Share waits: for the saved recording with these frames,
 * wait up to `ms` for its video. "none" = no video is coming (no saved
 * copy for these frames, no upload running, or it failed).
 */
export async function waitForSavedVideo(
  framePaths: string[],
  ms: number,
  pollMs = 500,
): Promise<SavedVideoWait> {
  const end = Date.now() + ms;
  for (;;) {
    const saved = readStashRaw();
    if (!matchesSavedFrames(saved, framePaths)) return { status: "none" };
    if (typeof saved?.videoPath === "string") {
      return { status: "ready", videoPath: saved.videoPath };
    }
    if (!saved?.recordingId || !uploadsInFlight.has(saved.recordingId)) {
      return { status: "none" };
    }
    if (Date.now() >= end) return { status: "timeout" };
    await new Promise((resolve) => setTimeout(resolve, pollMs));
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
    const videoPath =
      typeof parsed.videoPath === "string" ? parsed.videoPath : null;
    // A video only rides along with frames or audio (S-2 note 5.3: the
    // signer relies on every video package also having frame paths).
    if (framePaths.length === 0 && !audioPath) return null;
    return videoPath
      ? { framePaths, audioPath, videoPath }
      : { framePaths, audioPath };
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
