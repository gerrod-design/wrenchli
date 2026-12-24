/**
 * 9.11 (B): while Describe issue is open, the chat's speech and mic stay off.
 */
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useVoiceOffWhileOpen } from "@/hooks/useVoiceOffWhileOpen";

function controls(over: Partial<{ isListening: boolean; isSpeaking: boolean }> = {}) {
  return {
    isListening: false,
    isSpeaking: false,
    stopListening: vi.fn(),
    stopSpeaking: vi.fn(),
    ...over,
  };
}

describe("useVoiceOffWhileOpen (9.11)", () => {
  it("stops the mic and speech when the window opens", () => {
    const voice = controls({ isListening: true, isSpeaking: true });
    renderHook(({ open }) => useVoiceOffWhileOpen(open, voice), {
      initialProps: { open: true },
    });
    expect(voice.stopListening).toHaveBeenCalledWith();
    expect(voice.stopSpeaking).toHaveBeenCalled();
  });

  it("switches the mic off again if it turns itself back on while open", () => {
    const voice = controls();
    const { rerender } = renderHook(
      ({ listening }) => useVoiceOffWhileOpen(true, { ...voice, isListening: listening }),
      { initialProps: { listening: false } },
    );
    expect(voice.stopListening).not.toHaveBeenCalled();
    rerender({ listening: true });
    expect(voice.stopListening).toHaveBeenCalledTimes(1);
  });

  it("leaves voice alone while the window is closed", () => {
    const voice = controls({ isListening: true, isSpeaking: true });
    renderHook(() => useVoiceOffWhileOpen(false, voice));
    expect(voice.stopListening).not.toHaveBeenCalled();
    expect(voice.stopSpeaking).not.toHaveBeenCalled();
  });

  it("reports open, so a reply arriving meanwhile is not spoken", () => {
    const voice = controls();
    const { result, rerender } = renderHook(({ open }) => useVoiceOffWhileOpen(open, voice), {
      initialProps: { open: false },
    });
    expect(result.current.current).toBe(false);
    rerender({ open: true });
    expect(result.current.current).toBe(true);
  });
});
