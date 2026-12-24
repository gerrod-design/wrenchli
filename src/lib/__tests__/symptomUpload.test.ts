/**
 * uploadSymptomVideo must hand the recorder's measured length to the frame
 * extractor. Chrome recordings carry no length in the file, so without it a
 * clip that passed the 3-second check fails at upload.
 *
 * S-2: it also starts the full video upload in parallel, and the
 * assessment must not wait for it.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const extractVideoFrames = vi.fn();
vi.mock("@/lib/videoFrameExtractor", () => ({
  extractVideoFrames: (...args: unknown[]) => extractVideoFrames(...args),
}));
vi.mock("@/lib/videoAudioExtractor", () => ({
  extractVideoAudio: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const media = vi.hoisted(() => ({
  uploadVideoForRecording: vi.fn(),
  discardSymptomRecording: vi.fn(),
  stashSymptomMedia: vi.fn(),
}));
vi.mock("@/lib/symptomMedia", () => ({
  startSymptomRecording: () => "rec-1",
  stashSymptomMedia: media.stashSymptomMedia,
  discardSymptomRecording: media.discardSymptomRecording,
  uploadSymptomAudio: vi.fn(),
  uploadVideoForRecording: media.uploadVideoForRecording,
}));

import { uploadSymptomVideo } from "@/lib/symptomUpload";
import type { SenseBundle } from "@/types/symptom";

const bundle = {} as SenseBundle;
const file = new File([new Uint8Array(10)], "clip.webm", { type: "video/webm" });

describe("uploadSymptomVideo: recorded length", () => {
  beforeEach(() => {
    extractVideoFrames.mockReset();
    extractVideoFrames.mockRejectedValue(new Error("stop here"));
    media.uploadVideoForRecording.mockReset();
    media.uploadVideoForRecording.mockResolvedValue(null);
  });

  it("passes the recorded length to the frame extractor", async () => {
    await expect(
      uploadSymptomVideo({ videoFile: file, bundle, durationSec: 9 }),
    ).rejects.toThrow("stop here");
    expect(extractVideoFrames).toHaveBeenCalledWith(file, 4, undefined, 9);
  });

  it("passes nothing when no length is known (native camera files)", async () => {
    await expect(uploadSymptomVideo({ videoFile: file, bundle })).rejects.toThrow(
      "stop here",
    );
    expect(extractVideoFrames).toHaveBeenCalledWith(file, 4, undefined, undefined);
  });
});

describe("uploadSymptomVideo: full video upload (S-2)", () => {
  beforeEach(() => {
    extractVideoFrames.mockReset();
    media.uploadVideoForRecording.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts the video upload before the frames, even if the frames fail", async () => {
    extractVideoFrames.mockRejectedValue(new Error("stop here"));
    media.uploadVideoForRecording.mockResolvedValue("chat-v.webm");

    await expect(uploadSymptomVideo({ videoFile: file, bundle })).rejects.toThrow(
      "stop here",
    );
    expect(media.uploadVideoForRecording).toHaveBeenCalledWith(file, "rec-1");
  });

  it("does not keep the saved copy when the analysis fails (note 5.1)", async () => {
    media.discardSymptomRecording.mockReset();
    extractVideoFrames.mockRejectedValue(new Error("stop here"));
    media.uploadVideoForRecording.mockResolvedValue(null);

    await expect(uploadSymptomVideo({ videoFile: file, bundle })).rejects.toThrow();
    expect(media.discardSymptomRecording).toHaveBeenCalledWith("rec-1");
  });

  it("saves the frames under this recording's id and returns it", async () => {
    media.stashSymptomMedia.mockReset();
    extractVideoFrames.mockResolvedValue([]);
    media.uploadVideoForRecording.mockResolvedValue(null);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ summary: "ok" }) }),
    );

    const result = await uploadSymptomVideo({ videoFile: file, bundle });

    expect(media.stashSymptomMedia).toHaveBeenCalledWith(
      { framePaths: [], audioPath: null },
      "rec-1",
    );
    expect(result.recordingId).toBe("rec-1");
  });

  it("returns the assessment without waiting for the video", async () => {
    extractVideoFrames.mockResolvedValue([]);
    // A video upload that never finishes.
    const pending = new Promise<string | null>(() => {});
    media.uploadVideoForRecording.mockReturnValue(pending);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ summary: "ok" }),
      }),
    );

    const result = await uploadSymptomVideo({ videoFile: file, bundle });

    expect(result).toMatchObject({ summary: "ok" });
    expect(result.videoUpload).toBe(pending);
  });
});
