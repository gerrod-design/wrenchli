/**
 * Symptom media persistence tests (Sprint Item P2-1): the browser stash is
 * the guest bridge between video capture and package creation. It must
 * round-trip storage paths exactly, tolerate corrupt data, and resolve to
 * null when nothing was captured.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  from: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: storage.from } },
}));

import {
  clearStashedSymptomMedia,
  plainVideoType,
  readStashedSymptomMedia,
  resolveSessionMedia,
  stashSymptomMedia,
  SYMPTOM_MEDIA_STASH_KEY,
  SYMPTOM_VIDEO_BUCKET,
  SYMPTOM_VIDEO_CONSENT,
  uploadSymptomVideoFile,
  videoExtension,
} from "@/lib/symptomMedia";

describe("symptom media stash", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("round-trips frame paths and the audio path", () => {
    stashSymptomMedia({
      framePaths: ["chat-a.jpg", "chat-b.jpg"],
      audioPath: "chat-audio-c.wav",
    });
    expect(readStashedSymptomMedia()).toEqual({
      framePaths: ["chat-a.jpg", "chat-b.jpg"],
      audioPath: "chat-audio-c.wav",
    });
  });

  it("keeps frames when there is no audio", () => {
    stashSymptomMedia({ framePaths: ["chat-a.jpg"], audioPath: null });
    expect(readStashedSymptomMedia()).toEqual({
      framePaths: ["chat-a.jpg"],
      audioPath: null,
    });
  });

  it("returns null when nothing is stashed", () => {
    expect(readStashedSymptomMedia()).toBeNull();
  });

  it("returns null for corrupt stash data", () => {
    localStorage.setItem(SYMPTOM_MEDIA_STASH_KEY, "{not json");
    expect(readStashedSymptomMedia()).toBeNull();
  });

  it("returns null when the stash holds no media", () => {
    localStorage.setItem(
      SYMPTOM_MEDIA_STASH_KEY,
      JSON.stringify({ framePaths: [], audioPath: null }),
    );
    expect(readStashedSymptomMedia()).toBeNull();
  });

  it("clears the stash", () => {
    stashSymptomMedia({ framePaths: ["chat-a.jpg"], audioPath: null });
    clearStashedSymptomMedia();
    expect(readStashedSymptomMedia()).toBeNull();
  });

  it("resolveSessionMedia falls back to the stash without a session", async () => {
    stashSymptomMedia({
      framePaths: ["chat-a.jpg"],
      audioPath: "chat-audio-b.wav",
    });
    await expect(resolveSessionMedia(null)).resolves.toEqual({
      framePaths: ["chat-a.jpg"],
      audioPath: "chat-audio-b.wav",
    });
  });

  it("resolveSessionMedia returns null with no session and no stash", async () => {
    await expect(resolveSessionMedia(null)).resolves.toBeNull();
  });
});

describe("symptom video upload (S-2)", () => {
  beforeEach(() => {
    storage.from.mockReset();
    storage.upload.mockReset();
    storage.from.mockReturnValue({ upload: storage.upload });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("drops the codecs from Chrome's recorder type", () => {
    expect(plainVideoType("video/webm;codecs=vp9,opus")).toBe("video/webm");
    expect(plainVideoType("video/webm; codecs=vp8")).toBe("video/webm");
    expect(plainVideoType("video/mp4")).toBe("video/mp4");
  });

  it("maps each accepted video type to its extension", () => {
    expect(videoExtension("video/webm;codecs=vp9,opus")).toBe("webm");
    expect(videoExtension("video/mp4")).toBe("mp4");
    expect(videoExtension("video/quicktime")).toBe("mov");
    expect(videoExtension("image/jpeg")).toBeNull();
    expect(videoExtension("")).toBeNull();
  });

  it("uploads to symptom-videos with a chat- name and the plain type", async () => {
    storage.upload.mockResolvedValue({ error: null });
    const video = new Blob(["x"], { type: "video/webm;codecs=vp9,opus" });

    const path = await uploadSymptomVideoFile(video);

    expect(storage.from).toHaveBeenCalledWith(SYMPTOM_VIDEO_BUCKET);
    expect(SYMPTOM_VIDEO_BUCKET).toBe("symptom-videos");
    expect(path).toMatch(/^chat-[0-9a-f-]{36}\.webm$/);
    const [uploadedPath, body, options] = storage.upload.mock.calls[0];
    expect(uploadedPath).toBe(path);
    expect(body).toBe(video);
    expect(options).toMatchObject({ contentType: "video/webm" });
  });

  it("saves the consent wording and time on the file", async () => {
    storage.upload.mockResolvedValue({ error: null });
    const before = Date.now();

    await uploadSymptomVideoFile(new Blob(["x"], { type: "video/webm" }));

    const options = storage.upload.mock.calls[0][2];
    expect(options.metadata.consent_text).toBe(SYMPTOM_VIDEO_CONSENT);
    expect(SYMPTOM_VIDEO_CONSENT).toBe(
      "This video will be shared only with the repair shop you choose.",
    );
    const at = Date.parse(options.metadata.consent_at);
    expect(at).toBeGreaterThanOrEqual(before - 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("names iPhone and Android files .mov and .mp4", async () => {
    storage.upload.mockResolvedValue({ error: null });
    await expect(
      uploadSymptomVideoFile(new Blob(["x"], { type: "video/quicktime" })),
    ).resolves.toMatch(/^chat-[0-9a-f-]{36}\.mov$/);
    await expect(
      uploadSymptomVideoFile(new Blob(["x"], { type: "video/mp4" })),
    ).resolves.toMatch(/^chat-[0-9a-f-]{36}\.mp4$/);
  });

  it("returns null when storage refuses the upload", async () => {
    storage.upload.mockResolvedValue({ error: { message: "denied" } });
    await expect(
      uploadSymptomVideoFile(new Blob(["x"], { type: "video/webm" })),
    ).resolves.toBeNull();
  });

  it("returns null when the upload throws", async () => {
    storage.upload.mockRejectedValue(new Error("network"));
    await expect(
      uploadSymptomVideoFile(new Blob(["x"], { type: "video/webm" })),
    ).resolves.toBeNull();
  });

  it("does not upload a file that is not a video", async () => {
    await expect(
      uploadSymptomVideoFile(new Blob(["x"], { type: "image/jpeg" })),
    ).resolves.toBeNull();
    expect(storage.upload).not.toHaveBeenCalled();
  });
});
