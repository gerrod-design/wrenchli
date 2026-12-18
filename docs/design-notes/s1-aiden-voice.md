# S-1 design note: Ask Aiden voice, correct end to end

- **Status:** draft pull request, updated in place (Gerrod, 17 Dec). Vijay challenged the 17 Dec version on 18 Dec;
  this version works his points in (listed below). Friday's additions (also listed below) came after his review and
  are open for his challenge.
- **Lead:** Cyril Legaspi. **Challenger:** Vijayaprathap P. **Approver:** Gerrod Parchmon.
- **Date:** 15 Dec 2026, updated 16, 17 and 18 Dec
- **How it was written:** drafted and updated with Claude Code (AI), from reading the code and, for Friday's version,
  an AI code review and Vijay's challenge; Cyril reads each version before it goes up and owns it.
- **Source of scope:** Sprint scope amendment, item S-1 (12 Dec 2026), the deliverables plan (14 Dec 2026), and
  Gerrod's decisions of 16 Dec (testing, the dev project, the test standard, this folder) and of 17 Dec (draft pull
  requests, rabbit holes and boundaries)
- **Code read at:** `main` @ `92f628e`. Since the first draft (`35e7bfc`), the only change that matters for S-1 is the
  CORS helper (section 5).
- **How these findings were made:** most by reading the code. A few were run in tests (Vitest, in a simulated
  browser) and say so. None has been seen on an iPhone yet; Vijay saw one on Android Chrome (3.2). Each one gets
  marked "seen on a device" once checked on the iPhone; findings that need the test keys or the iPhone setup stay
  "read in the code only" until those exist.
- **New in Friday's version (18 Dec):** findings from an AI code review of the chat and voice code (run by Claude
  Code, 17 Dec). Claude Code checked each one again in the code for this version: 3.1 (the homepage widget and
  sign-in), 3.2 (dev mode), 3.5 (getting a reply to speak), the proposals in 4.1 item 5, 4.2 item 10 and 4.5, the
  test points in 5.1, the test setup in 5.3 and 5.4, and the guard boundary in 6.2. Items marked "run in a scratch
  test" were run by Claude Code on a desktop, as a throwaway test or script on a copy of the code, deleted afterwards;
  not on a device.
- **Vijay's challenge (18 Dec, his review on this pull request), worked in:** 3.2 (a capture doesn't pause voice;
  where a late reply lands), 4.1 items 1 and 2, 4.2 items 2, 7 and 8, the tests in 5.1, the iPhone rounds in 5.4, 6.2,
  7, his answers in 8, 9.8 and 9.11. Claude Code checked his code points again in the code (read in the code); two
  points were run in scratch tests on a desktop (3.2, where analysis replies land; 4.2 item 7, the picker's cancel
  event); nothing was tried on a device.

"Aiden" in this note means the Ask Aiden assistant, not Aiden the product tester.

Under the design-together rule, Vijay challenges this note before the build starts. Anything marked **Open** needs an
answer from Gerrod or Vijay first.

## 1. What S-1 must deliver

From the amendment:

1. **Capabilities.** Aiden states what it can really do, accurately and consistently, including the correct path: the
   header microphone turns on voice mode; only then does the input microphone appear; car-noise recording is a
   separate control. Aiden never denies a shipped capability and never describes a control that isn't on screen.
2. **Spoken replies.** Replies are spoken inside the chat with voice mode on, and the "Speaking…" indicator follows
   real playback. On 12 Dec it stayed on for over a minute with no audio captured.
3. **Live mic.** Speaking to Aiden works, including the permission flow.

**Acceptance:** a person holds a live spoken conversation with Aiden on iPhone Safari, end to end. Then the independent
checker asks Aiden what it can do and gets the grounded answer. Code and bundle checks don't close S-1. The checklist
is in 5.6.

**Also (Gerrod, 16 Dec):** no new test or type failures on any pull request. `main` already has known failures,
including the two voice tests in 3.2; S-1 fixes those two.

## 2. How voice works today

| Piece | File | Role |
|---|---|---|
| Shared voice state | `src/contexts/VoiceChatContext.tsx` | One voice state shared by the chat panel and the inline widget (`VoiceChatProvider`). Pulse has its own |
| Orchestrator | `src/hooks/voice/useVoiceChatOrchestrator.ts` | Combines speech input and spoken replies; `toggleVoice` |
| Spoken replies | `src/hooks/voice/useTextToSpeech.ts` | Calls the `azure-tts` function, plays the MP3, falls back to the browser's own voice |
| Speech input | `src/hooks/voice/useSpeechRecognition.ts` | Browser speech recognition (`webkitSpeechRecognition` on iPhone), 4.5 s silence cutoff |
| Mic start retry | `src/lib/voiceRetry.ts` | The "Microphone didn't start" toast with "Try again" |
| Chat request | `src/components/chatbot/streamChat.ts` | Builds and streams every chat request, for both screens |
| Chat panel | `src/components/ChatBot.tsx` | Mic icon at the top ("Voice" on wide screens), "Speaking…" bar, input mic, tool row with "Record Car Sound" and "Describe issue" |
| Homepage and repair-guide chat | `src/components/InlineChatWidget.tsx` | Same voice state, different controls: a "Talk" button next to Send; in voice mode the text box becomes "Tap to speak" and "Type"; no "Describe issue" |
| Pulse voice (CRM) | `src/pages/crm/PulseVoice.tsx` | Its own instance of the same hooks |
| Aiden's instructions | `supabase/functions/chat/index.ts`, `supabase/functions/chat/handoff-context.ts` | Cached system prompt, plus a per-request context block |
| Voice audio | `supabase/functions/azure-tts/index.ts` | Turns text into speech with Azure (placeholder voice "Davis") |

**The flow (chat panel):** the user taps the mic icon at the top. Voice mode turns on, the mic starts, and audio is
unlocked inside the same tap. When recognition ends, the transcript is sent automatically (`ChatBot.tsx:548-567`).
When Aiden's reply finishes streaming, `speak()` fetches the audio and plays it (`ChatBot.tsx:503-511`). 400 ms after
the audio ends, the mic starts listening again without a tap (`useTextToSpeech.ts:102-109`).

## 3. What's wrong, by requirement

### 3.1 Capabilities

- **The wrong mic instruction.** `chat/index.ts:308` tells users to "tap the 🎤 microphone button next to the chat
  input to record a short clip of the noise". That mic is speech-to-text, and it only appears in voice mode. Car
  noises are recorded with **Record Car Sound** (`ChatBot.tsx:984-994`). A video with sound can also be sent with
  **Upload Photo** or **Take Photo** on both screens (`ChatBot.tsx:597-598`, `InlineChatWidget.tsx:355-356`), and in
  the chat panel with **Describe issue**, which films the noise with sound. The cached prompt describes other controls
  its own way too (`chat/index.ts:300-302`, `:309`).
- **No voice facts.** The capability block (`handoff-context.ts:5-10` and `213-219`) says "answer from this block
  only", but covers accounts, saving and the Garage only. Aiden isn't told that voice mode exists, how it's turned
  on, or which controls this screen shows.
- **The two screens differ more than one button.** The chat panel turns voice on with a mic icon at the top; the
  inline widget with a "Talk" button next to Send, which swaps the text box for "Tap to speak" and "Type"
  (`InlineChatWidget.tsx:622-675`, `702-729`). On an iPhone held upright, both voice buttons show icons only: the labels
  are hidden below 640 px
  (`ChatBot.tsx:669`, `InlineChatWidget.tsx:728`). Only the chat panel has "Describe issue". "Scan VIN" means typing
  the 17-character VIN; there's no camera scan.
- **The homepage widget never says who's signed in** (read in the code). The chat panel sends the user's login with
  each request (`ChatBot.tsx:501`); the inline widget doesn't (`InlineChatWidget.tsx:268-282`). The function then
  tells Aiden `signed_in: NO` (`handoff-context.ts:225`, from `chat/index.ts:886`), so in the widget Aiden is told a
  signed-in user isn't signed in, and can say so.

### 3.2 "Speaking…" and spoken replies

- **Set too early.** `isSpeaking` turns on before the audio request is sent (`useTextToSpeech.ts:249`), so the bar
  shows "Speaking…" while nothing is playing.
- **No timeout.** The request to `azure-tts` (`:252`) and the function's own call to Azure (`azure-tts/index.ts:91`)
  have no time limit. If either hangs, "Speaking…" stays on.
- **The retry can play silence.** If `play()` is refused and the unlock at the Voice tap had failed, the retry calls
  `unlockAudioPlayback()` (`:306-316`), which swaps the reply for a 0.12 s silent clip (`:158-161`) and deletes its URL
  (`:198`); the retry then plays that, not the reply. If the unlock had worked, `:153` returns early and the reply
  replays. So this explains silence, not a minute-long "Speaking…".
- **The fallback can hang.** On failure, the code falls back to the browser's voice (`:202-230`). On iPhone, browser
  speech started outside a tap may never start, so neither `onend` nor `onerror` fires and `isSpeaking` never clears.
  The existing fallback test hangs the same way (run in tests).
- **No watchdog.** If playback stalls and no `ended` or `error` event arrives, nothing ends the speech.
- **Stop doesn't stop everything.** `stopAudio()` (`:116-131`) doesn't cancel browser speech.
- **Late replies.** A reply still streaming when the user closes the chat, starts a new chat or switches chats is
  spoken anyway when it finishes (`ChatBot.tsx:503-511`; `streamChat` can't be cancelled from outside). Its text is
  saved in the chat it was sent from, not the one on screen (`ChatBot.tsx:441`, `:461`; `useChatHistory.ts:26`), so
  the new chat doesn't show it, though it's still spoken (read in the code). Analysis replies also stay in the chat
  they started from: a video's (Upload Photo or Take Photo) in the chat open when it was picked, Record Car Sound's in
  the chat open when Analyze was tapped (run in a scratch test). Two gaps outside voice (read in the code): with no
  chat yet, for example on a first visit using "Show damage photo", a video's analysis reply is dropped and its frames
  disappear (`ChatBot.tsx:306` passes no chat id; `useChatHistory.ts:27`); and an analysis reply that comes back while
  a chat reply is pending is overwritten by it, because the streamed reply replaces the last assistant message
  (`ChatBot.tsx:455-461`). Both are small fixes outside S-1 (9.11).
- **A capture doesn't pause voice** (Vijay saw it on Android Chrome; the rest is read in the code). Aiden kept
  speaking while Vijay recorded with Describe issue: opening a capture stops neither speech nor the mic
  (`ChatBot.tsx:997`). The capture buttons are disabled while a reply streams, but a reply can still start during a
  capture: the mic, still listening when the capture opens, sends what it heard (`:548-567`), or the user types during
  Record Car Sound. That reply is spoken (`:503-511`), and the mic restarts 400 ms after it ends. Aiden's voice can
  then end up in the clip, all the more on Android and desktop, where S-2 plans to record Describe issue's video with
  the phone-call filters off (PR #43); on iPhone, Describe issue and Take Photo open the phone's own camera.
- **Closing the chat doesn't stop voice.** The close button (`ChatBot.tsx:697`) and in-chat links (`:863`) only hide
  the panel. Voice state lives app-wide, so a reply keeps playing, the mic restarts 400 ms later, and whatever it hears
  is sent automatically with the panel closed (`:548-567`). The user can't see that the mic is still on; 4.2 item 7
  stops this.
- **Long replies.** `azure-tts` refuses text over 5,000 characters (`azure-tts/index.ts:49`). A long reply then drops
  to the browser voice and hits the hang above.
- **The input mic locks.** The input mic is disabled while `isSpeaking` is on (`ChatBot.tsx:1045`). A stuck
  "Speaking…" therefore also stops the user from talking. Skip (`:950`) or turning voice off are the only ways out.
- **Hands-free stops silently.** After a browser-voice error, a reply with the same text as the last one (skipped by a
  duplicate check, `useTextToSpeech.ts:241-244`), a chat error (`ChatBot.tsx:513`), or an analysis reply (added to the
  chat without being spoken), the mic never comes back and nothing tells the user. The first two were run in tests.
- **Two voice tests fail on `main`** (run in tests): "falls back to browser TTS when Azure fails" hangs because its fake
  browser voice never ends; "speak calls Azure TTS when voice is enabled" falls into the fallback because its fake
  response has no `headers` (`useTextToSpeech.ts:266` reads one). Adding headers alone isn't enough: `speak()` then
  waits for an `ended` event that no fake fires, and about six tests that pass today would hang.
- **Dev mode hides "Speaking…"** (run in a scratch test). The app runs in React's StrictMode (`main.tsx:24`), which in
  dev mode mounts each component, unmounts it and mounts it again. The speech hook's cleanup marks it unmounted
  (`useTextToSpeech.ts:135`) and nothing marks it mounted again (`:71`), so it never sets "Speaking…" (`:111-114`)
  and never restarts the mic after a reply (`:106`). Skip and hands-free don't work either. Production builds aren't
  affected, but any local round on `npm run dev`, on the desktop or the iPhone, would show this and mislead the S-1
  work (5.3).

### 3.3 Live mic

- **Errors are silent.** `recognition.onerror` (`useSpeechRecognition.ts:87-92`) only logs. The user isn't told why
  the mic stopped: permission blocked, Dictation and Siri off (iPhone), no speech heard, or the mic busy. Stopping the
  mic also raises an `aborted` error every time (`abort()`, `:119`), so any new message must skip that one.
- **Turning voice on can fail to start the mic** (run in tests). When the shared voice state changed just before, for
  example after an earlier spoken turn, `toggleVoice` sets `voiceEnabledRef` inside a state updater
  (`useVoiceChatOrchestrator.ts:45`) that React runs later, so `startListening` (`ChatBot.tsx:642`, and the inline Talk
  button) sees voice as off. The first tap on a fresh page works.
- **The retry helper retries on its own.** "Microphone didn't start" retries after 400 ms and checks the permission
  every 500 ms for up to 30 s, and nothing cancels either (`voiceRetry.ts:60-89`). A run in tests started a second mic
  session that Stop can't reach.
- **Auto-listen without a tap.** The mic restarts 400 ms after each reply. On iPhone, starting the mic without a tap may
  be refused, or may bring the permission prompt back; only the iPhone can tell.
- **No cleanup.** The shared voice state sits above the app's pages and never unmounts (`App.tsx:315`), so stopping
  recognition "on unmount" inside the hook never runs.
- **Mic starts are logged too early.** A start is recorded as a success when `start()` returns (`ChatBot.tsx:643`),
  before a refusal arrives.

### 3.4 Possible causes of the 12 Dec symptom

Section 3.2 lists what's wrong in the code; it doesn't yet say which of these happened on 12 Dec. The candidates:

1. **The server:** `azure-tts` returns 500 without its key or region (`azure-tts/index.ts:33-37`) and 502 when Azure
   fails (`:101-107`); an expired key or used-up quota looks the same. The browser-voice fallback then hangs (3.2).
2. **Playback refused:** `play()` refused while the code believes audio is unlocked (the fallback at
   `useTextToSpeech.ts:178-192` sets the flag without unlocking the reply's audio element), then a browser voice that
   never starts.
3. **Audio playing but not heard:** after mic use, iPhone can route audio to the earpiece at low volume; the browser
   voice may also be muted by the Ring/Silent switch. Here "Speaking…" is technically right and the user hears
   nothing.
4. **A request that never answers, or playback that stalls:** with no time limit and no watchdog (3.2), "Speaking…"
   stays on for as long as either hangs.

The 12 Dec packet and logs (9.3) should tell these apart. A server or configuration cause goes to Gerrod.

### 3.5 Getting a reply to speak (the chat stream)

A spoken turn (requirement 2, and the acceptance run in 5.6) needs a complete reply first. Three gaps sit before the
voice code starts:

- **A failed reply can look like a finished one** (run in a scratch test). The `chat` function collects Anthropic's
  whole reply before sending any of it, and reads only the text pieces (`chat/index.ts:780-781`). If Anthropic sends
  an error partway through, it's skipped: an error before any text sends only the end marker, so "Thinking…" just
  disappears, with no reply and no error; an error after some text sends the cut reply as if it were complete
  (`:788-797`; empty text isn't sent, `:739`). The browser also treats a stream that ends without the end marker as
  finished (`streamChat.ts:149`, `:181`). In voice mode a cut reply is spoken as if complete; an empty one speaks
  nothing, and the mic doesn't come back.
- **Slow replies are sent twice** (the resend was run in a scratch test; the rest is read in the code). While the
  function holds the reply, it sends no bytes (`chat/index.ts:762-797`). The browser gives up after 30 s with no bytes
  ("The connection stalled") and sends the whole request again, once (`streamChat.ts:8`, `:78-83`, `:144-146`).
  Nothing stops the first run on the server, so both are billed, and the user can wait a minute or two for an error.
  Rare with short replies; most likely when Anthropic is slow, which is exactly when a voice user is already waiting
  in silence. The wait before the reply starts streaming (the first call to Anthropic, the tools, the start of the
  second call) has its own 90 s limit in the browser, with the same single resend (`streamChat.ts:6`, `:113-118`).
- **An overloaded Anthropic shows as "AI service error"** (read in the code). There's no retry (`chat/index.ts:1023-1036`,
  `:1128-1134`). On the first call, Anthropic's own rate limit is shown with the same words as Wrenchli's own limit
  ("Rate limit exceeded", `:828` and `:1029`); on the second call it shows as "AI service error" (`:1131`). The
  browser adds the error text to the chat as if it were Aiden's reply (`ChatBot.tsx:386`, `:513`,
  `InlineChatWidget.tsx:281`), and does the same with its general "Sorry, something went wrong" (`ChatBot.tsx:390`,
  `:517`, `InlineChatWidget.tsx:285`), so it stays in the conversation and is sent back to Aiden with the next message.
  In voice mode nothing is spoken and hands-free stops (3.2).

## 4. Proposed changes

### 4.1 Capabilities (server, plus the client: one field and the widget's login)

1. **Fix `chat/index.ts:308`,** and bring the other control lines in the cached prompt (`:300-302`, `:309`) in line in
   the same change. For noises: **Record Car Sound** records sound only; for a video sent with **Upload Photo** or
   **Take Photo**, its sound is analysed too (both screens; `ChatBot.tsx:261`, `:289`; `InlineChatWidget.tsx:164`,
   `:185`); in the chat panel, **Describe issue** films the noise with sound. Aiden neither promises nor rules out what
   a shop later sees or hears (Vijay). The input mic is for speaking a message and appears only in voice mode.
2. **One list of controls per screen, written as a phone shows it.** The client sends a small `clientContext` with each
   chat request (`streamChat.ts`, for both screens): `surface` (`chat_panel` or `inline_widget`), `voiceMode` (true or
   false) and `micAvailable` (true or false). The server holds the wording:
   - **Chat panel:** the mic icon at the top turns voice on ("Voice" on wide screens; a speaker icon while on), then a
     mic button appears by the text box. **Record Car Sound**, **Upload Photo** and **Take Photo** (photo or video),
     **Scan VIN** (type the VIN), **Describe issue**.
   - **Inline widget:** the mic button next to Send ("Talk" on wide screens) turns voice on and swaps the text box for
     **Tap to speak** and **Type**. **Record Car Sound**, **Upload Photo** and **Take Photo** (photo or video), **Scan
     VIN** (type the VIN).

   Client values only choose between fixed texts; no client string is ever copied into the prompt. The server
   accepts only the known values; a missing or unknown value (old open tabs, the deploy smoke test) gets the general
   voice facts and no screen list, with a test for each (Vijay, 8.1).
3. **Extend the existing capability block, don't add a second one.** The voice facts, the screen's controls and a
   one-line list of Aiden's main jobs go into the "answer from this block only" block (`handoff-context.ts:213-219`).
   That block tells Aiden to decline anything outside it (`:214`), and the main jobs are listed today only in the
   cached prompt (`chat/index.ts:182-188`): checking symptoms, cost ranges, DIY help and repair guides, repair or
   replace, how repair financing works, maintenance tips, and photo and sound checks. One rule: "what can you do?" is
   answered from all three, in full (in voice mode too, 4.2 item 8), and they override anything said earlier in the
   conversation. The per-request part sits
   in the uncached context (`chat/index.ts:899`, added at `:907`), so the cached prompt changes only once, with item 1.
4. **One list, one place.** The lists live in one module (for example `chat/client-context.ts`), with a test that every
   label matches the screens, so S-2 updates it, and the prompt's capture lines (item 1), if it changes the capture
   controls.
5. **The inline widget sends the login too,** the way the chat panel does (3.1), so the sign-in fact in the capability
   block is right on both screens.

### 4.2 "Speaking…" follows real playback (client and server)

1. **Split the state.** Use `idle`, then `loading` (fetching audio), then `playing`. "Speaking…" shows only in
   `playing`, from the audio's `playing` event until `ended`, `error` or stop. During `loading` the bar shows
   "Preparing voice…" with the same Skip button, and `loading` has its own deadline, from `speak()` until playback
   starts.
2. **Each reply belongs to its turn.** Each message sent gets a turn number. Stop and every event in item 7 that stops
   voice (closing the chat, in-chat links, a new chat, switching chats, opening the other chat, the inline widget
   leaving the page, the page going to the background) move it on, in one shared list; a capture doesn't (item 7). A
   reply speaks only if its turn is still current, checked when streaming ends, not only inside `speak()`. A new
   `speak()` aborts the previous audio request (`AbortController`). A late reply already lands in the chat it was sent
   from (3.2); a test pins that down: start a new chat mid-reply, and the reply stays in the old chat and isn't spoken.
   Vijay suggested also cancelling the chat request if a late reply landed in the new chat (8.7). It doesn't (above),
   and the chat function sends the whole reply in one piece, so there's no part to keep; S-1 only silences the old
   turn. Cancelling to save the AI call belongs with 4.5 item 4, if wanted.
3. **Time limits.** The client aborts the audio request after about 15 s; `azure-tts` aborts its call to Azure after
   about 12 s and returns an error. `azure-tts` builds the whole MP3 before answering, so the final numbers come from a
   measured worst case (the longest text item 8 allows) once the test keys exist.
4. **Watchdog.** While playing, if the audio's position hasn't moved for about 5 s, end the speech and clear the
   indicator. Browser-voice fallback gets a limit based on text length.
5. **Fix the retry.** Keep the one audio element (the code reuses it on purpose: iPhone unlocks audio per element). Put
   the reply back after unlocking, and count audio as unlocked only when that element played, unmuted, inside a tap;
   the retry never sets it. If
   `play()` is still refused, show "Tap to hear the reply", which plays it inside the tap.
6. **Stop means stop.** `stopAudio()` also cancels browser speech and detaches its handlers.
7. **One owner at a time, and stop on leave.** The shared voice state belongs to the screen whose mic was last turned
   on (extending the owner the speech-input hook already keeps, `useSpeechRecognition.ts`). Closing the chat, in-chat
   links, a new chat, switching chats, the inline widget leaving the page, and the page going to the background stop
   speech and the mic for that owner. After close, no recognition starts and nothing is sent. Opening the other chat
   stops the first one's speech and mic before it takes over (Vijay, 8.5).

   **Voice stays paused for the whole capture, on both screens** (Vijay). From the moment a capture starts until it
   ends, speech and the mic are stopped, nothing is spoken and nothing listens on its own; a reply that arrives
   meanwhile shows on screen only. When the capture ends, the screen shows "Tap the mic to talk"; nothing listens on
   its own straight after a capture. How: one "capture open" flag in the shared voice state, used by both screens.
   Setting it stops speech, cancels an audio request still loading, and stops the mic without sending what it
   half-heard. While it's set, `speak()` (checked before the audio request and again before playing) and every
   automatic mic start (the 400 ms restart, the retry helper) do nothing. A capture doesn't move the turn on (item 2);
   a reply held during it is never spoken later. Start and end, per capture:
   - **Record Car Sound:** from the record tap until the clip is sent or discarded; the input mic is disabled while it
     records. The button keeps its recording state inside (`AudioRecordButton.tsx`), so it gets a small callback to
     report it.
   - **Upload Photo and Take Photo:** from the tap until the picker returns (a file chosen, or cancelled). How Safari
     reports a cancel is checked on the iPhone (desktop Chrome fires a `cancel` event, run in a scratch test);
     returning to the page also ends it. The "Show damage photo" suggestion opens the same picker and starts the pause
     too.
   - **Describe issue:** while its window is open, starting at its button, so S-2's flow is untouched.

   If an end signal never comes, the pause still ends: on the next tap of the mic, Send or another control, when the
   page is visible again, when the chat or its history view closes, and at once if a recording can't start. A
   recorded clip not yet sent keeps voice paused until it's sent or discarded.
8. **Long replies** (changed after Vijay's challenge: 4,500 characters is about 4 to 5 minutes of speech, which may not
   be made within item 3's limits; Vijay, measured once test keys exist). In voice mode (`voiceMode` true means "this
   reply will be spoken"), Aiden is asked for short spoken replies, two to four sentences, through the `voiceMode`
   value 4.1 already sends (one line in the per-request context, so the cached prompt doesn't change). The line says
   the required disclaimer, the price-book line and the "preliminary assessment" wording are always included in full
   and don't count toward the four sentences, and that "what can you do?" answers (4.1 item 3) are given in full. A
   backstop cut, at a sentence end, at about 1,000 characters (about a minute of speech) keeps any longer reply within
   the limits. It's made in the browser before the audio request, and `azure-tts` cuts at the same limit too, since
   pages opened before the update still send up to 5,000 characters. The final number comes from measuring Azure once
   test keys exist. The full text always stays on screen; the written disclaimer and prices stay as they are (6.2);
   the cut can leave the disclaimer out of the spoken audio, never out of the text. If the measurement shows even that
   is too slow, the next step is speaking sentence by sentence (the next sentence's audio is made while one plays).
9. **Every turn ends somewhere visible.** A reply played, an empty reply, an audio error, a time limit, the watchdog, a
   browser-voice failure, a repeated reply and a chat error each either listen again or show "Tap the mic to talk". **Open** (9.9):
   should analysis replies (car sound, video) be spoken too?
10. **Dev mode.** The speech hook marks itself mounted again when its effect runs (one line), so "Speaking…", Skip and
    hands-free also work in `npm run dev` (3.2).
11. **Tests** for each item above (5.1 lists the ones that must fail without the fix), and the two failing voice tests
    fixed.

### 4.3 Live mic (client)

1. **Say why the mic stopped**, with one toast and a "Try again" that works inside the tap. No automatic retries after
   the mic has started; the existing automatic retries are cancelled on success, close, voice off and a capture
   starting.
   - `aborted` (our own stop): no message;
   - `not-allowed`: mic access is blocked; how to allow it in Safari;
   - `service-not-allowed`: on iPhone, turn on Dictation or Siri (exact wording once the phone shows which);
   - `no-speech`: nothing was heard; tap the mic to try again;
   - `audio-capture`: no mic found, or another app is using it;
   - `network`, and anything else: a general "the mic stopped" message.

   Telemetry adds the error code to the usual event fields, never what was said, and a start counts as a success only
   on the `start` event.
2. **Fix the race.** Set `voiceEnabledRef` before the state update, in one shared method used by both screens (Pulse
   can use it too).
3. **Auto-listen.** Keep it where it works. A refusal is an error after an automatic start, or no `start` event within
   a few seconds; then cancel that start and show "Tap the mic to talk". **Open:** if hands-free turns prove
   unreliable on iPhone, is tap-to-talk on each turn acceptable for acceptance?
4. **Cleanup** is covered by 4.2 item 7, because the shared voice state never unmounts.

### 4.4 Hidden debug panel (client)

There's no Mac on this side. Windows tools that inspect iPhone Safari may help and get tried first; the panel is the
fallback. A small hidden panel, turned on with `?voicedebug=1`, keeps its own list of voice events in memory
(production builds strip console output, so it can't read the console):
- time, event, state, the audio request's status code and size, character length, `play()` result, mic error code;
- browser version, Safari tab or home-screen app, speech support, mic permission state.

No words said, reply text, addresses, headers, keys or ids. Nothing is sent anywhere, the flag lasts for the session,
and "Copy log" copies only that list. How to turn it on inside the home-screen app, which has no address bar, is still
open.

Reply outcomes (played, timed out, fell back, stalled, and for 4.5 interrupted or busy; no words) also go to the
existing voice telemetry, so failures show up after release.

**Open:** acceptance runs on the live site, so the panel ships either way. Keep it behind the flag, or remove it in a
follow-up pull request after acceptance (section 10)?

### 4.5 Reply delivery (chat function, `streamChat.ts`, and both screens' error handling)

For the gaps in 3.5. 4.1 already changes the chat function and `streamChat.ts`. Item 3's on-screen part changes the
error handling in `ChatBot.tsx` and `InlineChatWidget.tsx`, the same lines 4.2 item 9 changes.

1. **A failed reply never looks finished.** An `error` event from Anthropic, or empty text at the end, sends the
   existing `stream_interrupted` frame (`chat/index.ts:805`), with the reason, instead of the text. The browser treats
   a stream that ends without the end marker as interrupted, not finished. Today the browser answers that frame by
   sending the whole request again, once (`streamChat.ts:174-176`, `:79-83`), so the call is billed again and a voice
   user waits twice. The updated browser doesn't resend after this frame: it ends the turn with item 3's message
   (4.2 item 9), and nothing cut short is spoken. Pages opened before the update still resend once, as they already do
   today when the function's own 30 s limit on Anthropic's silence ends a reply (`chat/index.ts:748`).
2. **A slow reply that has started is sent once.** From the moment the stream opens until the end marker, including
   while the guard checks or rewrites the reply, the function sends a keep-alive line every 10 s, and the reply tells
   proxies not to hold it back (`Cache-Control: no-cache`, `X-Accel-Buffering: no`). Lines starting with `:` are
   already skipped by the browser (`streamChat.ts:158`), so the 30 s stall limit never fires on a reply that's still
   coming. Because keep-alives reset that limit, the browser gets one overall limit per turn once the reply has
   started (the number comes from the local rounds), with no resend, ending in 4.2 item 9's state. The wait before
   the stream opens (the first call to Anthropic, the tools, the start of the second call) still sends nothing; if it
   passes the browser's 90 s limit, the browser resends (3.5). That's rare, and making replies faster is 2a/2b.
3. **Honest errors.** Overload and Anthropic's rate limit, on either call, say "Aiden is busy, please try again in a
   moment", not "AI service error" or the words of Wrenchli's own limit. The message is shown in the chat but isn't
   kept as Aiden's reply, so it isn't sent back to Aiden; the same goes for the general "Sorry, something went wrong".
   This changes what every chat shows on an error, typed or spoken.
4. **Stopping when the connection closes.** When the connection closes (a closed tab, or the browser giving up), the
   stream's `cancel()` stops the function reading Anthropic's reply and stops the keep-alives. Closing the chat panel
   doesn't close the connection today (3.2), and work before the reply starts isn't stopped. Whether the hosted
   runtime passes the close through is checked on the local stack first.

**Open** (9.10): in S-1, or a separate small pull request? And should overload get one resend after all?

## 5. Testing

1. **Unit tests** in `src/lib/__tests__` and next to the hooks. Server code that S-1 changes moves into small modules
   Vitest can import, the way `aiden-guard.test.ts` does it (`chat/index.ts` and `azure-tts/index.ts` can't be imported
   as they are), so no test calls a live service. Tests that must fail
   without the fix: "Speaking…" only after playback starts; a hung audio request ends; the retry plays the reply; a
   silent fallback clears; Stop cancels browser speech; an old turn never speaks; closing mid-stream neither speaks nor
   listens; turning voice on after another voice update starts the mic; each error code's message, and `aborted`
   silent; a missing or unknown `clientContext` value gets the safe default; the cached prompt is unchanged by
   `clientContext`; the control labels match the screens. From Vijay's challenge: a reply that finishes while a
   capture is open isn't spoken and the mic doesn't restart; a capture started while a reply is spoken or "Preparing
   voice…" shows stops it, and the reply isn't played when its audio arrives; starting a capture stops the mic
   without sending what it half-heard; the pause ends when a picker is cancelled, a recording can't start, or the
   chat or its history view closes mid-capture; a new chat mid-reply leaves the reply in the old chat, unspoken (a pin:
   already true on `main`); opening the other chat stops the first one's speech and mic; a voice-mode request carries
   the short-reply line and one with voice mode off doesn't; text past the cut is cut at a sentence end, in the
   browser and in `azure-tts`. The two failing tests need fakes that send headers and fire `ended`, and a fallback
   fake that ends. For 4.2 item 10: inside StrictMode, "Speaking…" shows and the mic comes back after a
   reply. For 4.5: an error event mid-stream, and empty text at the end, each end in the interrupted frame; a stream
   with no end marker is an error; how many requests the browser makes in each case (one: no resend after the frame);
   a held reply sends keep-alives and the browser makes exactly one request, with the real converter feeding the real
   `streamChat`; cancelling the stream stops the keep-alives and the read from Anthropic; overload and Anthropic's
   rate limit give the busy message; the next request doesn't carry the error text. The widget test: its request
   carries the login.

   **Tests must test the real code.** `cleanTextForSpeech.test.ts` tests its own copy of the function (its comment
   says so), so changing the real one can't fail it; S-1 points it at the real function. In the AI review, removing
   the `$` rewrite in `useTextToSpeech.ts:55`, or the `await audio.play()` at `:304`, left every voice test's result
   unchanged (the two that already fail still fail) (run in a scratch test): the first is checked only by the copy,
   and the fakes never reach the Azure path for the second (3.2). So each new test is checked the same way before the
   pull request: undo its fix, and the test must fail. The pull request lists each test with that result.
2. **Counts:** no CI runs the tests or the type check on pull requests yet, so each pull request states the counts
   before and after.
3. **Desktop, local copy (no real data).** Without keys, the throwaway copy's `chat` and `azure-tts` functions are
   replaced by stubs (a canned reply, a short MP3, a reply that hangs, an error, a reply held about 45 s with a
   keep-alive every 10 s, and a reply that ends in the interrupted frame), so 4.2 to 4.5 can be tested before any
   keys, on the desktop and on the iPhone (5.4). Everyday rounds use `npm run dev` on `http://localhost:8080`, with
   4.2 item 10 as the voice branch's first commit (without it, dev mode hides "Speaking…" and stops hands-free, 3.2).
   Before the pull request, one round on a production build at the same address: `npm run build` (from Git Bash,
   since its last step uses `rm`), then `npx vite preview --port 8080 --strictPort` (`vite preview` uses port 4173
   unless told otherwise). A production build drops console logs. The app's address must be one the local functions
   allow: with `ENVIRONMENT=development` set, that's `http://localhost:8080` (and two other dev ports,
   `cors.ts:6-10`); any other port goes in `EXTRA_ALLOWED_ORIGINS`. The helper doesn't list 127.0.0.1. Once
   test keys are agreed (9.2), kept outside the repo folder: Aiden's real replies, Azure timing (about 250, 500 and
   1,000 characters, five times each, against the local `azure-tts`; the times go in the voice pull request), the
   "what can you do?" check, and the deploy smoke test's two turns (4.1 rewrites the noise line it uses), all against
   a local `chat` function.
4. **iPhone 14 Safari before merge.** Gerrod allows local copies, including the iPhone on my own network (16 Dec), and
   is confirming the iPhone arrangement this week (17 Dec). Until then, my proposal (not tried yet):
   - HTTPS for both the app and the local backend, on an address the phone can reach. Today the app's backend address
     is fixed when the app starts (for a build, when it's built: change it, then rebuild) and points at 127.0.0.1,
     which on the phone is the phone itself, and an HTTPS page can't call a plain-HTTP backend. Safari also allows the
     mic only on HTTPS pages.
   - First try: the app's local server (`npm run dev`, or `vite preview` for the production-build round; both take
     the same HTTPS and pass-through settings) serves HTTPS and passes backend calls through to the local backend, so
     the phone sees one address and one certificate, and no CORS change is needed. Otherwise the backend's HTTPS address goes in
     `EXTRA_ALLOWED_ORIGINS` on the local backend (`supabase/functions/_shared/cors.ts`, Gerrod's 16 Dec change).
     Production doesn't set it, so production is unchanged.
   - A certificate made only for this, installed on the phone as a profile, then trusted (Settings > General > About >
     Certificate Trust Settings), and removed after acceptance. Certificates and keys stay outside the repo folder.
     Home network only; no tunnel or public address.
   - **The dev project** (approved and being set up on Gerrod's side, 17 Dec): its preview builds are HTTPS, and the
     helper accepts them when `ALLOW_TEAM_PREVIEWS=1` is set there. It becomes the main route once it runs the `chat`
     and `azure-tts` functions with test keys and the phone can open a preview (9.1).

   The rounds run first on the stubs (5.3), so they don't wait for keys; ★ = repeated with test keys, for real replies
   and Azure timing:
   - first permission prompt, deny, then re-allow; Safari's own Speech Recognition setting off;
   - Siri off with Dictation on, then both off;
   - ★ three hands-free turns: sound from the speaker, not the earpiece, and "Speaking…" only while sound plays. If
     sound goes to the earpiece, try setting `navigator.audioSession.type` (Vijay's tip; not tried yet, and which iOS
     versions have it is checked too);
   - ★ voice off, then on again after a spoken turn;
   - ★ Skip; closing the chat mid-reply and while the reply is still streaming;
   - ★ a long reply, and a forced browser-voice fallback;
   - ★ the Ring/Silent switch on silent, on both paths;
   - ★ airplane mode during "Preparing voice…"; switching apps and locking the screen mid-reply, and whether the reply
     is then requested again;
   - the held reply and the interrupted reply (4.5): one request, no "connection stalled", and the turn ends visibly;
   - Record Car Sound, Upload Photo, Take Photo and Describe issue with voice on, on each screen that has them: each
     tapped while Aiden is speaking and while "Preparing voice…" shows (speech stops at once), and each opened while
     the mic is listening (the mic stops; nothing is sent); during Record Car Sound, a typed message's reply shows but
     isn't spoken. Aiden's voice isn't in the clip, nothing is spoken after the capture either, and the screen shows
     "Tap the mic to talk". Also a picker closed without choosing;
   - both chats on the homepage (the floating panel and the inline widget), signed in and signed out;
   - the home-screen app.
5. **Regression:** Pulse voice (same hooks, so the fixes reach it: its tests, the type check and one local round on the
   stubs), the homepage inline widget, and typed chat with voice off.
6. **Acceptance checklist** (on the live site, after Gerrod merges and deploys):
   - Before the run: the functions deploy for the merge passed (its smoke test included) and the new site build is live.
   - I, or the product tester if that's Gerrod's iPhone arrangement, hold the conversation on an iPhone in Safari
     (model and iOS version noted), starting from a fresh mic permission: at least three spoken turns in the chat panel
     and one in the homepage widget, "Speaking…" shows only while sound is heard, and the mic comes back each turn (or
     tap-to-talk, if 9.5 allows it).
   - The checker (9.6) asks "what can you do?", "can I talk to you?" and "how do I record my car's noise?" in a new
     chat on both screens, with voice off and with voice on, and in a chat-panel chat saved before the merge, one
     without photos (the widget keeps no saved chats). Pass, judged on the full text on screen: it names Aiden's main
     jobs and that screen's voice path, keeps Record Car Sound separate, denies nothing on the list, and names no
     control that isn't on screen. Before merge, the same questions run five times per screen locally, since answers
     vary, plus five voice-mode assessment replies, each ending with the disclaimer word for word.
   - Evidence: a second phone filming the run with sound (a screen recording can't show whether sound came from the
     speaker or the earpiece), emailed to Gerrod; the pull request gets a one-line result.
   - If S-2 later changes the capture controls, the checker pass runs again.

## 6. Rabbit holes and boundaries

### 6.1 Rabbit holes (traps that could eat the time)

| Trap | Why it can eat time | How we keep it bounded |
|---|---|---|
| iPhone-only sound behaviour: sound dropping to the earpiece after the mic, Safari's rules on playing sound without a tap, the silent switch and the browser voice | Only shows on a real iPhone; desktop browsers behave differently | Check these first on the iPhone (5.4); if one has no clean fix, raise it with Gerrod rather than keep digging |
| Chasing the 12 Dec cause without the 12 Dec packet and server logs | Four candidate causes (3.4); one is on the server | Ask for the packet and a log excerpt now (9.3); the build doesn't wait for them; a server or configuration cause goes to Gerrod |
| Getting a local copy onto the iPhone over HTTPS (app and backend) | Not tried yet; certificates, addresses and CORS all have to line up | Time-box it (one working day); if it isn't working by then, tell Gerrod and switch to the dev project's HTTPS previews once they're ready (5.4, 9.1) |
| Debugging Safari without a Mac | No Safari developer tools on Windows | Try Windows inspection tools first, for a short fixed time; the hidden debug panel (4.4) is the fallback |
| Hands-free turns on iPhone (auto-listen refused, the permission prompt coming back) | Behaviour differs by iOS version and only shows on the device | Tap-to-talk as the fallback, if Gerrod accepts it (9.5) |
| Two chats sharing one voice state on the homepage | Easy to fix one screen and break the other | One owner of voice at a time (4.2 item 7), with a test round for both screens |
| Tuning Aiden's "what can you do?" answer | Answers vary from run to run | A fixed question set, five runs per screen (5.6); if it still drifts after two rounds of edits, raise it with Gerrod |

### 6.2 Boundaries (not in S-1)

- S-2's capture work. S-2 changes how capture works; S-1 makes Aiden describe the capture controls that exist today,
  and S-2 updates the list, and the prompt's capture lines, if it changes them. 4.2 item 7 adds only start and end
  signals at the capture buttons and doesn't change what they capture; the voice pull request is rebased on S-2 step
  1, which changes the same file (`ChatBot.tsx`).
- Choosing Aiden's final voice. "Davis" is a placeholder; changing it is a separate decision.
- Replacing the browser's speech recognition with a server service.
- Voice on browsers other than iPhone Safari and desktop Chrome (Android included), and the iPhone home-screen app,
  beyond a quick check (unless 9.3 shows the 12 Dec test ran in the home-screen app). Vijay has offered a short
  Android Chrome round on the preview once the voice pull request is up and the dev project runs its functions (9.1):
  welcome, outside acceptance.
- Pulse voice in the CRM: no new features. It shares the hooks, so it gets the S-1 fixes and a regression check (5.5).
- Figures and prices: nothing in S-1 changes what Aiden quotes or the written disclaimer, even if voice mode asks for
  shorter replies (4.2 item 8).
- Making Aiden's replies faster: that's 2a and 2b. (On speed, 4.5 only stops a reply that has started from being sent
  twice.)
- Aiden's reply guard (`aiden-guard.ts`). When it removes a sentence it also joins the whole reply onto one line, so
  lists are lost (`:110`), and it sometimes removes ordinary sentences (run in a scratch test). That's about what
  Aiden says, not voice; it's left for a separate fix. It runs on the "what can you do?" answer too, so the five local
  runs (5.6) check the guard's log line; if it changed a capability answer, that goes to Gerrod.
- Tests already failing on `main`, other than the two voice tests.

## 7. Timeline (proposed)

- **Thu 17 Dec:** this note as a draft pull request (Gerrod's direction), updated in place; findings that need keys or
  the iPhone setup stay "read in the code only".
- **Fri 18 Dec:** Vijay's challenge of the 17 Dec version, worked in the same day; Friday's additions go to him next.
- **From Mon 21 Dec, once Gerrod gives the go:** the build. The capabilities pull request first, so the checker's
  questions can be tried as soon as it's live, then the voice pull request (25 Dec off). Vijay suggests getting the
  capabilities pull request merged before 25 Dec; that depends on the go coming early that week, the test keys for
  the local checks (5.6) and a deploy slot (9.8).
- **Week of 28 Dec:** the voice pull request up, then merges, deploys and the acceptance run before the Sat 2 Jan list
  (1 Jan off). This leaves little room for a second fix round.
- If the go, the iPhone setup, the test keys or a merge slips far enough to threaten 2 Jan, I tell Gerrod the same day
  and we re-plan together.
- **If time runs short:** hands-free turns give first (tap-to-talk, 9.5); the capabilities fix, "Speaking…" following
  real playback with its time limits and the backstop cut (they ship together), stopping on close, and the capture
  pause come first; reply delivery (4.5) can move to its own pull request (9.10).

## 8. Points for Vijay to challenge

1. The server holds the list per screen; the client reports which screen, voice mode and mic support. Is trusting
   those three values OK?
2. The time limits: 15 s for the request, 12 s for Azure, 5 s for a stall, and the "Preparing voice…" deadline.
3. Long replies: cut at about 4,500 characters, speak them in chunks, or ask Aiden for shorter replies in voice mode?
4. Overlap with S-2: if S-2 changes the capture buttons, the control lists in 4.1 must change with it.
5. One owner of voice when both chats are on the homepage (4.2 item 7): is "the screen whose mic was last turned on"
   right?
6. The HTTPS setup for the local backend on the home network (5.4).
7. Reply delivery (4.5): a keep-alive every 10 s, and the interrupted frame with no resend from the browser. Should the
   browser also stop resending after its own 90 s limit, since the function is most likely still working? Is an abort
   signal for `streamChat`, fired by 4.2 item 2's turn change, worth adding, so closing the chat panel stops the
   request too? Anything missed in how the browser reads the stream?
8. Anything in section 3 that's wrong or missing.

**Vijay's answers (18 Dec), by point:**
1. Yes; the server should accept only the known values, with a test. Added to 4.1 item 2.
2. The audio is downloaded whole before it plays, so a stall is the phone pausing the sound (another app, a call,
   the screen locking); the 5 s watchdog is fine as a safety net. The bigger issue is long replies (4.2 item 8).
3. Shorter spoken replies in voice mode, then sentence by sentence. 4.2 item 8 now asks for short replies with a
   lower cut, and keeps sentence by sentence as the next step.
4. S-2 doesn't change the buttons, so the lists hold. It changes what Describe issue delivers to the shop, hence the
   wording in 4.1 item 1, and voice stays paused while a capture is open (4.2 item 7).
5. Yes, and opening the other chat stops the first one's speech and mic. Added to 4.2 item 7.
6. On his Android test, plain http on the home network gave the page no camera (the mic follows the same rule), and
   a preview gave HTTPS with no setup. The first try in 5.4 looks right, and the one-day time-box is good.
7. Not in the version he reviewed: reply delivery (3.5, 4.5) was added on Friday. His comment on 4.2 item 2
   suggested cancelling the chat request if a late reply landed in the new chat; it doesn't, so S-1 only silences the
   old turn (see there). 3.5, 4.5 and the other Friday additions are open for his challenge.
8. Sections 3.1 to 3.3 hold against `main`. Missing: the capture overlap (which he saw on Android Chrome) and where a
   late reply lands. Both added to 3.2.

## 9. Open questions for Gerrod

1. **The dev project** (approved and being set up, 17 Dec; previews will point at it): will it run the `chat` and
   `azure-tts` functions with test keys, can an S-1 branch's function changes be deployed there before merge, and can
   the iPhone open a preview (each build gets a new address, and previews may need a team login)? The capability fix
   lives in the `chat` function, which a preview link alone doesn't change.
2. **Test keys:** which keys (Gerrod is checking, 17 Dec), a spending cap, and a safe way to receive them (a password
   manager, not email or chat).
3. **The 12 Dec packet** (coming by email): which iPhone and iOS version, Safari or the home-screen app; the checker's
   exact question and Aiden's answer; whether the Ring/Silent switch was on, the volume, and whether sound came from
   the earpiece; and a filtered excerpt of the `azure-tts` and `chat` logs from that test, with how long each call
   took.
4. The hidden debug panel (4.4): keep it behind the flag, or remove it after acceptance?
5. Is tap-to-talk on each turn acceptable on iPhone (4.3)?
6. Who runs the independent checker pass, and when?
7. **The live acceptance run:** a live chat saves no conversation on the server and involves no shop. It leaves
   rate-limit rows (cleared automatically), voice and page analytics events, and a request log if Aiden prices a
   repair. Should the test rows be flagged or deleted afterwards, and by whom?
8. **Schedule:** a deploy window for each S-1 merge in the week of 28 Dec. If the keys or the iPhone setup come late,
   which gives first (section 7)? Vijay suggests one deploy and iPhone plan for S-1 and S-2 together, since the last
   week is tight for both. Vijay's points add work to S-1 (4.2 items 7 and 8); whether each stays in S-1 is Gerrod's
   call.
9. Should analysis replies (car sound, video) be spoken in voice mode (4.2 item 9)? My default: no; they stay on
   screen, and the screen shows "Tap the mic to talk".
10. **Reply delivery (3.5, 4.5):** keep it in S-1's capabilities pull request, or a separate small pull request?
    Items 1, 2 and 4 decide whether a spoken turn gets a whole reply; item 3 changes what every chat shows on an error,
    typed or spoken, and touches both screens' error handling. A separate pull request can be undone on its own. And
    when Anthropic is overloaded: today's browser would already send the whole request again, once (4.5 item 1).
    Keep that one resend, or show "Aiden is busy" straight away, as proposed?
11. **Overlap with S-2 step 1:** S-2 step 1 (target 22 Dec) records Describe issue's video with the phone-call filters
    off on Android and desktop before S-1's capture pause ships (week of 28 Dec). Until then, with voice on, Aiden's
    voice can be recorded into a video meant for the shop. Accept the gap, or stop speech and the mic when Describe
    issue opens, in S-2 step 1 or the capabilities pull request (partial: a reply whose audio is still loading still
    plays)? And the two small fixes outside S-1 in 3.2 (a video's analysis reply dropped when there's no chat yet; an
    analysis reply overwritten by a streamed one): in S-2 step 1, which changes the first one's function, or a small
    pull request?

## 10. Pull requests

1. This design note.
2. **Capabilities:** the `chat` function (4.1) and 4.2 item 8's short-reply line (in the `chat` function, keyed on
   `voiceMode`), plus the `clientContext` field in `streamChat.ts` and the widget's login (`InlineChatWidget.tsx`),
   with tests. Merging either half first is safe: a missing field gets the default,
   and today's `chat` function ignores the new field. Reply delivery (4.5) goes here too if it stays in S-1 (9.10),
   except item 3's on-screen part, which changes the same lines as 4.2 item 9 and goes in the voice pull request.
3. **Voice:** hooks, chat panel, inline widget, a Pulse check, and in `azure-tts` the time limit and the same cut (4.2,
   4.3, 4.4), including the backstop cut (made in the browser before the audio request) and the capture pause (4.2
   items 7 and 8), with tests.
4. If the answer to 9.4 is "remove": a small pull request that removes the debug panel after acceptance, once CES
   week is over, so the live site doesn't change just before CES.

Each pull request: no new test or type failures, with the counts. Before acceptance: the deploy succeeded and the new
build is live.
