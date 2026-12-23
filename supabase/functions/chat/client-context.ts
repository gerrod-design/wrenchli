// supabase/functions/chat/client-context.ts
//
// S-1 (design note 4.1 and 4.2 item 8): which chat screen sent the request,
// whether its reply will be spoken, and whether the browser can take spoken
// messages. The client sends three small values; they only CHOOSE between the
// fixed texts below. No client string is ever copied into the prompt.
//
// A missing or unknown value (pages opened before this update, the deploy
// smoke test) gets the general voice facts and no screen list.
//
// The screen lists are written as a phone shows them. If a capture control
// changes (S-2), update the list here and the photo/sound lines in the cached
// prompt (chat/index.ts); the label test (src/lib/__tests__/s1ClientContext.test.ts)
// checks every label below against the two screens.

export type ChatSurface = "chat_panel" | "inline_widget";

export interface ClientContext {
  /** null when missing or not a known screen. */
  surface: ChatSurface | null;
  /** true: this reply will be read aloud. null when missing or not a boolean. */
  voiceMode: boolean | null;
  /**
   * true: this browser has speech-to-text (it can still fail, e.g. a denied
   * mic). null when missing or not a boolean.
   */
  micAvailable: boolean | null;
}

const UNKNOWN: ClientContext = { surface: null, voiceMode: null, micAvailable: null };

/** Accepts only the known values; anything else becomes null (the safe default). */
export function parseClientContext(raw: unknown): ClientContext {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...UNKNOWN };
  const r = raw as Record<string, unknown>;
  return {
    surface: r.surface === "chat_panel" || r.surface === "inline_widget" ? r.surface : null,
    voiceMode: typeof r.voiceMode === "boolean" ? r.voiceMode : null,
    micAvailable: typeof r.micAvailable === "boolean" ? r.micAvailable : null,
  };
}

interface ScreenControls {
  /** Every on-screen label the text below names, exactly as the screen shows it. */
  labels: readonly string[];
  /** The fact lines for this screen. */
  text: string;
  /** The same, for a browser without speech-to-text: no "tap to speak". */
  textWithoutSpeechInput: string;
}

const PANEL_BUTTONS =
  "  - The buttons above the text box: Upload Photo and Take Photo (a photo or a short video; a video's sound is analysed too), Record Car Sound (records the noise only), Describe issue (films the problem with sound), and Scan VIN (the user types the 17-character VIN; there is no camera scan).";

const WIDGET_BUTTONS = [
  "  - The buttons above the text box: Upload Photo and Take Photo (a photo or a short video; a video's sound is analysed too), Scan VIN (the user types the 17-character VIN; there is no camera scan), and Record Car Sound (records the noise only).",
  "  - This screen has no Describe issue button.",
];

export const SCREEN_CONTROLS: Record<ChatSurface, ScreenControls> = {
  chat_panel: {
    labels: ["Voice", "Upload Photo", "Take Photo", "Record Car Sound", "Describe issue", "Scan VIN"],
    text: [
      "- this_screen: the chat panel.",
      '  - Voice: the mic icon at the top of the chat turns voice mode on and off (it says "Voice" on wide screens; while voice mode is on it shows a speaker icon). With voice mode on, a mic button appears next to the text box: tap it to speak a message.',
      PANEL_BUTTONS,
    ].join("\n"),
    textWithoutSpeechInput: [
      "- this_screen: the chat panel.",
      '  - Voice: the mic icon at the top of the chat turns voice mode on and off (it says "Voice" on wide screens; while voice mode is on it shows a speaker icon). In this browser, voice mode only reads replies aloud (it may stop after the first reply); the user types in the text box.',
      PANEL_BUTTONS,
    ].join("\n"),
  },
  inline_widget: {
    labels: ["Talk", "Tap to speak", "Type", "Upload Photo", "Take Photo", "Scan VIN", "Record Car Sound"],
    text: [
      "- this_screen: the chat built into this page (not the chat panel).",
      '  - Voice: the mic button next to Send turns voice mode on (it says "Talk" on wide screens). Voice mode swaps the text box for two buttons: Tap to speak (speak a message) and Type (back to typing, which turns voice mode off).',
      ...WIDGET_BUTTONS,
    ].join("\n"),
    textWithoutSpeechInput: [
      "- this_screen: the chat built into this page (not the chat panel).",
      '  - Voice: the button next to Send turns voice mode on (it says "Talk" on wide screens), but voice mode isn\'t useful here in this browser: the user can\'t speak a message, and replies may not be read aloud, whatever the voice line above says. It also hides the text box: to type again, the user taps Type, which turns voice mode off.',
      ...WIDGET_BUTTONS,
    ].join("\n"),
  },
};

/** Always present: what voice is, in words that fit both screens. */
export const VOICE_FACTS: string =
  "- voice: YES. In voice mode, your replies are read aloud and the user can speak a message instead of typing it; what they say is turned into text and sent like a typed message. Voice mode is turned on with a mic button on the chat screen itself. Speaking a message is not recording a car noise: for a noise, the user taps Record Car Sound, or sends a short video with Upload Photo or Take Photo.";

/** Always present: Aiden's main jobs, so "what can you do?" has an answer in this block. */
export const MAIN_JOBS: string =
  "- main_jobs: checking symptoms, explaining OBD2 trouble codes, cost ranges, what the car is worth, DIY help and repair guides, repair or replace, how repair financing works (Wrenchli doesn't offer financing yet), maintenance tips, and photo and sound checks.";

/** Always present: how to answer "what can you do?" and questions about voice or buttons. */
export const WHAT_CAN_YOU_DO_RULE: string =
  '- When the user asks what you can do: answer from main_jobs, voice and this_screen (when present) together, in full, in voice mode too. When they ask how voice works or which button to use: answer just that, from voice and this_screen (when present); if they also describe a car problem, your safety rules still come first. For repair shops and quotes, follow your main instructions. These facts override anything said earlier in this conversation.';

/** The capability-block lines for this request: voice facts, the screen's controls, the mic, the main jobs and the rule. */
export function buildCapabilityLines(ctx: ClientContext): string[] {
  const lines = [VOICE_FACTS];
  if (ctx.surface) {
    const screen = SCREEN_CONTROLS[ctx.surface];
    lines.push(ctx.micAvailable === false ? screen.textWithoutSpeechInput : screen.text);
  }
  if (ctx.micAvailable === false) {
    lines.push(
      "- speaking_a_message_in_this_browser: NO, whatever the voice line above says. This browser can't turn speech into a message, so the user types. Don't tell them to speak a message.",
    );
  }
  lines.push(MAIN_JOBS, WHAT_CAN_YOU_DO_RULE);
  return lines;
}

/**
 * 4.2 item 8: in voice mode, one per-request line asks for short spoken
 * replies. It sits in the uncached context, so the cached prompt never
 * changes with it.
 */
export const VOICE_REPLY_LINE: string =
  '- voice_mode: ON already, so never tell the user to turn it on. This reply will be read aloud, so keep it short for listening: two to four sentences. Always include in full, and don\'t count toward the four sentences: the required disclaimer, the price-book line, and the words "preliminary assessment" wherever your instructions require them. Answers to "what can you do?" are given in full.';

/** The session-state lines for this request (empty unless voice mode is known). */
export function buildVoiceStateLines(ctx: ClientContext): string[] {
  if (ctx.voiceMode === true) return [VOICE_REPLY_LINE];
  // Not "voice mode is off": the screen can show "Voice On" while the other
  // chat owns the voice. All we know is that this reply isn't read aloud here.
  if (ctx.voiceMode === false) return ["- This reply is shown on screen and not read aloud."];
  return [];
}
