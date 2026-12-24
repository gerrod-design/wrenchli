/**
 * S-2: the browser's saved copy carries the full video's path to Share.
 * Uses an in-memory storage so it runs on Node versions whose own
 * localStorage shadows jsdom's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  readStashedSymptomMedia,
  resolveSessionMedia,
  stashSymptomMedia,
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

describe("saved copy: video path (S-2)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the video path with the frames and audio", () => {
    stashSymptomMedia({
      framePaths: ["chat-a.jpg"],
      audioPath: "chat-audio-b.wav",
      videoPath: "chat-v.webm",
    });
    expect(readStashedSymptomMedia()).toEqual({
      framePaths: ["chat-a.jpg"],
      audioPath: "chat-audio-b.wav",
      videoPath: "chat-v.webm",
    });
  });

  it("reads an older saved copy without a video exactly as before", () => {
    stashSymptomMedia({ framePaths: ["chat-a.jpg"], audioPath: null });
    expect(readStashedSymptomMedia()).toEqual({
      framePaths: ["chat-a.jpg"],
      audioPath: null,
    });
  });

  it("drops a video path that is not text", () => {
    localStorage.setItem(
      SYMPTOM_MEDIA_STASH_KEY,
      JSON.stringify({ framePaths: ["chat-a.jpg"], audioPath: null, videoPath: 42 }),
    );
    expect(readStashedSymptomMedia()).toEqual({
      framePaths: ["chat-a.jpg"],
      audioPath: null,
    });
  });

  it("does not count a video alone, without frames or audio, as media", () => {
    localStorage.setItem(
      SYMPTOM_MEDIA_STASH_KEY,
      JSON.stringify({ framePaths: [], audioPath: null, videoPath: "chat-v.webm" }),
    );
    expect(readStashedSymptomMedia()).toBeNull();
  });

  it("reaches Share through resolveSessionMedia without a session", async () => {
    stashSymptomMedia({
      framePaths: ["chat-a.jpg"],
      audioPath: null,
      videoPath: "chat-v.mp4",
    });
    await expect(resolveSessionMedia(null)).resolves.toMatchObject({
      videoPath: "chat-v.mp4",
    });
  });
});
