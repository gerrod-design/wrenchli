/**
 * S-2 note 5.1 (problem 7): the browser's saved copy belongs to one
 * recording. A new recording replaces it, a late result for an old
 * recording is ignored, and it is cleared once used. Uses an in-memory
 * storage so it runs on Node versions whose own localStorage shadows jsdom's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ upload }) } },
}));

import {
  clearStashedSymptomMediaIfSent,
  discardSymptomRecording,
  readStashedSymptomMedia,
  startSymptomRecording,
  stashSymptomMedia,
  uploadVideoForRecording,
  waitForSavedVideo,
  SYMPTOM_MEDIA_STASH_KEY,
} from "@/lib/symptomMedia";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

const video = new File([new Uint8Array(4)], "clip.webm", { type: "video/webm" });
const frames = { framePaths: ["chat-a.jpg", "chat-b.jpg"], audioPath: "chat-audio-c.wav" };

function rawStash(): Record<string, unknown> | null {
  const raw = localStorage.getItem(SYMPTOM_MEDIA_STASH_KEY);
  return raw ? JSON.parse(raw) : null;
}

describe("saved copy rules (S-2 note 5.1)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    upload.mockReset();
    upload.mockResolvedValue({ error: null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a new recording replaces the earlier saved copy", () => {
    stashSymptomMedia({ framePaths: ["chat-old.jpg"], audioPath: null });
    startSymptomRecording(true);
    expect(readStashedSymptomMedia()).toBeNull();
    expect(rawStash()).toMatchObject({ videoPending: true, framePaths: [] });
  });

  it("saves frames only for the current recording", () => {
    const first = startSymptomRecording(true);
    const second = startSymptomRecording(true);
    stashSymptomMedia(frames, first);
    expect(readStashedSymptomMedia()).toBeNull();
    stashSymptomMedia(frames, second);
    expect(readStashedSymptomMedia()).toEqual(frames);
  });

  it("adds the video path once its upload finishes", async () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    const path = await uploadVideoForRecording(video, id);
    expect(path).toMatch(/^chat-.+\.webm$/);
    expect(readStashedSymptomMedia()).toEqual({ ...frames, videoPath: path });
    expect(rawStash()).toMatchObject({ videoPending: false });
  });

  it("ignores a late video path for an old recording", async () => {
    const old = startSymptomRecording(true);
    let finish!: (v: { error: null }) => void;
    upload.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const late = uploadVideoForRecording(video, old);

    const current = startSymptomRecording(false);
    stashSymptomMedia(frames, current);
    finish({ error: null });
    await late;

    expect(readStashedSymptomMedia()).toEqual(frames);
  });

  it("marks the video no longer pending when the upload fails, with no path", async () => {
    upload.mockResolvedValue({ error: { message: "nope" } });
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    await expect(uploadVideoForRecording(video, id)).resolves.toBeNull();
    expect(readStashedSymptomMedia()).toEqual(frames);
    expect(rawStash()).toMatchObject({ videoPending: false });
  });

  it("Retry marks the video pending again, then adds the path", async () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    let finish!: (v: { error: null }) => void;
    upload.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const retry = uploadVideoForRecording(video, id);
    expect(rawStash()).toMatchObject({ videoPending: true });
    finish({ error: null });
    const path = await retry;
    expect(readStashedSymptomMedia()).toMatchObject({ videoPath: path });
  });

  it("discard clears only the matching recording", () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    discardSymptomRecording("another-id");
    expect(readStashedSymptomMedia()).toEqual(frames);
    discardSymptomRecording(id);
    expect(rawStash()).toBeNull();
  });

  it("is cleared once a package carried its frames", () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    clearStashedSymptomMediaIfSent(["chat-b.jpg", "chat-a.jpg"]);
    expect(rawStash()).toBeNull();
  });

  it("is kept when the package carried other frames, or none", () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    clearStashedSymptomMediaIfSent([]);
    clearStashedSymptomMediaIfSent(["chat-other.jpg"]);
    clearStashedSymptomMediaIfSent(["chat-a.jpg"]);
    expect(readStashedSymptomMedia()).toEqual(frames);
  });

  it("Share wait: ready once the video upload finishes", async () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    let finish!: (v: { error: null }) => void;
    upload.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const uploading = uploadVideoForRecording(video, id);

    const waiting = waitForSavedVideo(frames.framePaths, 5_000, 5);
    finish({ error: null });
    const path = await uploading;

    await expect(waiting).resolves.toEqual({ status: "ready", videoPath: path });
  });

  it("Share wait: times out while the upload is still running", async () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    upload.mockReturnValueOnce(new Promise(() => {}));
    void uploadVideoForRecording(video, id);

    await expect(waitForSavedVideo(frames.framePaths, 30, 5)).resolves.toEqual({
      status: "timeout",
    });
  });

  it("Share wait: does not wait after a reload (marked uploading, nothing running)", async () => {
    localStorage.setItem(
      SYMPTOM_MEDIA_STASH_KEY,
      JSON.stringify({ ...frames, recordingId: "from-before-reload", videoPending: true }),
    );
    await expect(waitForSavedVideo(frames.framePaths, 5_000, 5)).resolves.toEqual({
      status: "none",
    });
  });

  it("Share wait: nothing to wait for when the frames are not the saved ones", async () => {
    const id = startSymptomRecording(true);
    stashSymptomMedia(frames, id);
    upload.mockReturnValueOnce(new Promise(() => {}));
    void uploadVideoForRecording(video, id);
    await expect(waitForSavedVideo(["chat-other.jpg"], 5_000, 5)).resolves.toEqual({
      status: "none",
    });
  });

  it("reads an older saved copy (no recording id) as before", () => {
    localStorage.setItem(
      SYMPTOM_MEDIA_STASH_KEY,
      JSON.stringify({ ...frames, capturedAt: "2026-12-01T00:00:00Z" }),
    );
    expect(readStashedSymptomMedia()).toEqual(frames);
  });
});
