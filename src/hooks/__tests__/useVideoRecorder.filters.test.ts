/**
 * S-2 problem 8: the recorder asks for the sound with the browser's
 * phone-call filters off, so the car's steady noise is kept.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVideoRecorder } from "@/hooks/useVideoRecorder";

describe("useVideoRecorder: audio filters off (problem 8)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for audio with echo cancellation, noise suppression and auto gain off", async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new Error("stop here"));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });

    const { result } = renderHook(() => useVideoRecorder());
    await act(async () => {
      await result.current.start();
    });

    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      }),
    );
  });
});
