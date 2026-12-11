/**
 * Symptom media persistence tests (Sprint Item P2-1): the browser stash is
 * the guest bridge between video capture and package creation. It must
 * round-trip storage paths exactly, tolerate corrupt data, and resolve to
 * null when nothing was captured.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearStashedSymptomMedia,
  readStashedSymptomMedia,
  resolveSessionMedia,
  stashSymptomMedia,
  SYMPTOM_MEDIA_STASH_KEY,
} from "@/lib/symptomMedia";

describe("symptom media stash", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("round-trips frame paths and the audio path", () => {
    stashSymptomMedia({
      framePaths: ["chat-a.jpg", "chat-b.jpg"],
      audioPath: "video-audio/c.wav",
    });
    expect(readStashedSymptomMedia()).toEqual({
      framePaths: ["chat-a.jpg", "chat-b.jpg"],
      audioPath: "video-audio/c.wav",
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
      framePaths: ["video-frames/a.jpg"],
      audioPath: "video-audio/b.wav",
    });
    await expect(resolveSessionMedia(null)).resolves.toEqual({
      framePaths: ["video-frames/a.jpg"],
      audioPath: "video-audio/b.wav",
    });
  });

  it("resolveSessionMedia returns null with no session and no stash", async () => {
    await expect(resolveSessionMedia(null)).resolves.toBeNull();
  });
});
