import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useTextToSpeech } from "../useTextToSpeech";

// S-2 9.11 (B): when Describe issue opens, the chat stops speaking.
// "Stop" must also cover a reply whose audio is still loading.

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useTextToSpeech: stop covers speech that is still loading", () => {
  const voiceEnabledRef = { current: true };
  const onSpeechEnd = vi.fn();
  const mockFetch = vi.fn();
  let mockAudio: {
    play: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
    setAttribute: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
    onerror: (() => void) | null;
    src: string;
  };
  let mockSynthesis: { cancel: ReturnType<typeof vi.fn>; speak: ReturnType<typeof vi.fn>; speaking: boolean };

  beforeEach(() => {
    vi.useFakeTimers();
    voiceEnabledRef.current = true;
    onSpeechEnd.mockClear();
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
    mockAudio = {
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      setAttribute: vi.fn(),
      onended: null,
      onerror: null,
      src: "",
    };
    vi.stubGlobal("Audio", vi.fn(() => mockAudio));
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:fake"), revokeObjectURL: vi.fn() });
    mockSynthesis = { cancel: vi.fn(), speak: vi.fn(), speaking: false };
    Object.defineProperty(window, "speechSynthesis", { value: mockSynthesis, writable: true, configurable: true });
    vi.stubGlobal("SpeechSynthesisUtterance", vi.fn(() => ({ onend: null, onerror: null })));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a reply still loading when speech is stopped is not played, and the mic is not switched back on", async () => {
    const response = deferred<{ ok: boolean; status: number; headers: { get: () => string }; blob: () => Promise<Blob> }>();
    mockFetch.mockReturnValue(response.promise);

    const { result } = renderHook(() => useTextToSpeech(voiceEnabledRef, onSpeechEnd));

    let speaking: Promise<void> = Promise.resolve();
    act(() => {
      speaking = result.current.speak("Your engine mount may be worn.", "aiden");
    });

    // Describe issue opens while the audio is still on its way.
    act(() => {
      result.current.stopSpeaking();
    });

    await act(async () => {
      response.resolve({ ok: true, status: 200, headers: { get: () => "audio/mpeg" }, blob: () => Promise.resolve(new Blob(["audio"])) });
      await speaking;
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(mockAudio.play).not.toHaveBeenCalled();
    expect(onSpeechEnd).not.toHaveBeenCalled();
    expect(result.current.isSpeaking).toBe(false);
  });

  it("if the voice server fails after speech was stopped, the browser voice does not start instead", async () => {
    const response = deferred<never>();
    mockFetch.mockReturnValue(response.promise);

    const { result } = renderHook(() => useTextToSpeech(voiceEnabledRef, onSpeechEnd));

    let speaking: Promise<void> = Promise.resolve();
    act(() => {
      speaking = result.current.speak("Check the belt tension.", "aiden");
    });
    act(() => {
      result.current.stopSpeaking();
    });
    await act(async () => {
      response.reject(new Error("network"));
      await speaking;
    });

    expect(mockSynthesis.speak).not.toHaveBeenCalled();
    expect(onSpeechEnd).not.toHaveBeenCalled();
  });

  it("stopping cancels the browser voice when it is talking", () => {
    const { result } = renderHook(() => useTextToSpeech(voiceEnabledRef, onSpeechEnd));
    mockSynthesis.speaking = true;

    act(() => {
      result.current.stopSpeaking();
    });

    expect(mockSynthesis.cancel).toHaveBeenCalled();
  });

  it("a reply that is not stopped still plays as before", async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, headers: { get: () => "audio/mpeg" }, blob: () => Promise.resolve(new Blob(["audio"])) });
    const { result } = renderHook(() => useTextToSpeech(voiceEnabledRef, onSpeechEnd));

    act(() => {
      void result.current.speak("Normal reply.", "aiden");
    });
    await act(async () => {
      await vi.waitFor(() => expect(mockAudio.play).toHaveBeenCalled());
    });

    // It finishes normally, so the mic comes back as it does today.
    await act(async () => {
      mockAudio.onended?.();
      vi.advanceTimersByTime(500);
    });
    expect(onSpeechEnd).toHaveBeenCalledTimes(1);
  });
});
