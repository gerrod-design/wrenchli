import { useEffect, useRef } from "react";

interface VoiceControls {
  isListening: boolean;
  isSpeaking: boolean;
  stopListening: (owner?: string) => void;
  stopSpeaking: () => void;
}

/**
 * Gerrod's 9.11 ruling (B): when the customer opens Describe issue, the
 * chat's speech and mic stop. One input mode at a time. While the window
 * is open, a mic that turns itself back on (auto-listen after speech) is
 * switched off again, and so is any speech. Uses only the voice system's
 * existing stop calls; the voice hooks themselves are not changed.
 *
 * Returns a ref that is true while the window is open, so the chat can
 * skip speaking a reply that arrives meanwhile.
 */
export function useVoiceOffWhileOpen(open: boolean, voice: VoiceControls) {
  const openRef = useRef(open);
  openRef.current = open;

  const { isListening, isSpeaking, stopListening, stopSpeaking } = voice;

  useEffect(() => {
    if (!open) return;
    // No owner: stop the mic whoever started it.
    if (isListening) stopListening();
    if (isSpeaking) stopSpeaking();
  }, [open, isListening, isSpeaking, stopListening, stopSpeaking]);

  return openRef;
}
