/**
 * uploadSymptomVideo must hand the recorder's measured length to the frame
 * extractor. Chrome recordings carry no length in the file, so without it a
 * clip that passed the 3-second check fails at upload.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const extractVideoFrames = vi.fn();
vi.mock("@/lib/videoFrameExtractor", () => ({
  extractVideoFrames: (...args: unknown[]) => extractVideoFrames(...args),
}));
vi.mock("@/lib/videoAudioExtractor", () => ({
  extractVideoAudio: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { uploadSymptomVideo } from "@/lib/symptomUpload";
import type { SenseBundle } from "@/types/symptom";

const bundle = {} as SenseBundle;
const file = new File([new Uint8Array(10)], "clip.webm", { type: "video/webm" });

describe("uploadSymptomVideo: recorded length", () => {
  beforeEach(() => {
    extractVideoFrames.mockReset();
    extractVideoFrames.mockRejectedValue(new Error("stop here"));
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
