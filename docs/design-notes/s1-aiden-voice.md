# S-1 design note: Ask Aiden voice, correct end to end

- **Status:** draft pull request, updated in place (Gerrod, 17 Dec). Friday's version is the one Vijay challenges.
- **Lead:** Cyril Legaspi. **Challenger:** Vijayaprathap P. **Approver:** Gerrod Parchmon.
- **Date:** 15 Dec 2026, updated 16 and 17 Dec
- **How it was written:** drafted and updated with Claude Code (AI) from reading the code; Cyril reads each version
  before it goes up and owns it.
- **Source of scope:** Sprint scope amendment, item S-1 (12 Dec 2026), the deliverables plan (14 Dec 2026), and
  Gerrod's decisions of 16 Dec (testing, the dev project, the test standard, this folder) and of 17 Dec (draft pull
  requests, rabbit holes and boundaries)
- **Code read at:** `main` @ `92f628e`. Since the first draft (`35e7bfc`), the only change that matters for S-1 is the
  CORS helper (section 5).
- **How these findings were made:** most by reading the code. A few were run in tests (Vitest, in a simulated
  browser) and say so. None has been seen on a device yet. Each one gets marked "seen on a device" once checked on
  the iPhone; findings that need the test keys or the iPhone setup stay "read in the code only" until those exist.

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
  spoken anyway when it finishes (`ChatBot.tsx:503-511`; `streamChat` can't be cancelled from outside).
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

## 4. Proposed changes

### 4.1 Capabilities (server, plus one client field)

1. **Fix `chat/index.ts:308`,** and bring the other control lines in the cached prompt (`:300-302`, `:309`) in line in
   the same change. For noises: **Record Car Sound** records sound only; a video sent with **Upload Photo** or **Take
   Photo** keeps its sound (both screens); in the chat panel, **Describe issue** films the noise with sound. The input
   mic is for speaking a message and appears only in voice mode.
2. **One list of controls per screen, written as a phone shows it.** The client sends a small `clientContext` with each
   chat request (`streamChat.ts`, for both screens): `surface` (`chat_panel` or `inline_widget`), `voiceMode` (true or
   false) and `micAvailable` (true or false). The server holds the wording:
   - **Chat panel:** the mic icon at the top turns voice on ("Voice" on wide screens; a speaker icon while on), then a
     mic button appears by the text box. **Record Car Sound**, **Upload Photo** and **Take Photo** (photo or video),
     **Scan VIN** (type the VIN), **Describe issue**.
   - **Inline widget:** the mic button next to Send ("Talk" on wide screens) turns voice on and swaps the text box for
     **Tap to speak** and **Type**. **Record Car Sound**, **Upload Photo** and **Take Photo** (photo or video), **Scan
     VIN** (type the VIN).

   Client values only choose between fixed texts; no client string is ever copied into the prompt. A missing or
   unknown value (old open tabs, the deploy smoke test) gets the general voice facts and no screen list.
3. **Extend the existing capability block, don't add a second one.** The voice facts, the screen's controls and a
   one-line list of Aiden's main jobs go into the "answer from this block only" block (`handoff-context.ts:213-219`).
   That block tells Aiden to decline anything outside it (`:214`), and the main jobs are listed today only in the
   cached prompt (`chat/index.ts:182-188`): checking symptoms, cost ranges, DIY help and repair guides, repair or
   replace, how repair financing works, maintenance tips, and photo and sound checks. One rule: "what can you do?" is
   answered from all three, and they override anything said earlier in the conversation. The per-request part sits
   in the uncached context (`chat/index.ts:899`, added at `:907`), so the cached prompt changes only once, with item 1.
4. **One list, one place.** The lists live in one module (for example `chat/client-context.ts`), with a test that every
   label matches the screens, so S-2 updates it, and the prompt's capture lines (item 1), if it changes the capture
   controls.

### 4.2 "Speaking…" follows real playback (client and server)

1. **Split the state.** Use `idle`, then `loading` (fetching audio), then `playing`. "Speaking…" shows only in
   `playing`, from the audio's `playing` event until `ended`, `error` or stop. During `loading` the bar shows
   "Preparing voice…" with the same Skip button, and `loading` has its own deadline, from `speak()` until playback
   starts.
2. **Each reply belongs to its turn.** Each message sent gets a turn number. Closing the chat, a new chat, switching
   chats and Stop move it on. A reply speaks only if its turn is still current, checked when streaming ends, not only
   inside `speak()`. A new `speak()` aborts the previous audio request (`AbortController`).
3. **Time limits.** The client aborts the audio request after about 15 s; `azure-tts` aborts its call to Azure after
   about 12 s and returns an error. `azure-tts` builds the whole MP3 before answering, so the final numbers come from a
   measured worst case once the test keys exist.
4. **Watchdog.** While playing, if the audio's position hasn't moved for about 5 s, end the speech and clear the
   indicator. Browser-voice fallback gets a limit based on text length.
5. **Fix the retry.** Keep the one audio element (the code reuses it on purpose: iPhone unlocks audio per element). Put
   the reply back after unlocking, and count audio as unlocked only when that element played, unmuted, inside a tap;
   the retry never sets it. If
   `play()` is still refused, show "Tap to hear the reply", which plays it inside the tap.
6. **Stop means stop.** `stopAudio()` also cancels browser speech and detaches its handlers.
7. **One owner at a time, and stop on leave.** The shared voice state belongs to the screen whose mic was last turned
   on (extending the owner the speech hook already keeps). Closing the chat, in-chat links, a new chat, switching
   chats, the inline widget leaving the page, and the page going to the background stop speech and the mic for that
   owner. After close, no recognition starts and nothing is
   sent. Starting any capture (Record Car Sound, Upload Photo, Take Photo, Describe issue) stops speech and the mic
   first; for Describe issue at its button, so S-2's flow is untouched.
8. **Long replies.** Speak up to about 4,500 characters, cut at a sentence end. The full text stays on screen.
9. **Every turn ends somewhere visible.** A reply played, an audio error, a time limit, the watchdog, a browser-voice
   failure, a repeated reply and a chat error each either listen again or show "Tap the mic to talk". **Open** (9.9):
   should analysis replies (car sound, video) be spoken too?
10. **Tests** for each item above (5.1 lists the ones that must fail without the fix), and the two failing voice tests
    fixed.

### 4.3 Live mic (client)

1. **Say why the mic stopped**, with one toast and a "Try again" that works inside the tap. No automatic retries after
   the mic has started; the existing automatic retries are cancelled on success, close and voice off.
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

Reply outcomes (played, timed out, fell back, stalled; no words) also go to the existing voice telemetry, so failures
show up after release.

**Open:** acceptance runs on the live site, so the panel ships either way. Keep it behind the flag, or remove it in a
follow-up pull request after acceptance (section 10)?

## 5. Testing

1. **Unit tests** in `src/lib/__tests__` and next to the hooks. Server code that S-1 changes moves into small modules
   Vitest can import, the way `aiden-guard.test.ts` does it (`chat/index.ts` and `azure-tts/index.ts` can't be imported
   as they are), so no test calls a live service. Tests that must fail
   without the fix: "Speaking…" only after playback starts; a hung audio request ends; the retry plays the reply; a
   silent fallback clears; Stop cancels browser speech; an old turn never speaks; closing mid-stream neither speaks nor
   listens; turning voice on after another voice update starts the mic; each error code's message, and `aborted`
   silent; a missing `clientContext` gets the safe default; the cached prompt is unchanged by `clientContext`; the
   control labels match the screens. The two failing tests need fakes that send headers and fire `ended`, and a
   fallback fake that ends.
2. **Counts:** no CI runs the tests or the type check on pull requests yet, so each pull request states the counts
   before and after.
3. **Desktop, local copy (no real data).** Without keys, the throwaway copy's `chat` and `azure-tts` functions are
   replaced by stubs (a canned reply, a short MP3, a reply that hangs, an error), so 4.2 to 4.4 can be tested before
   any keys, on the desktop and on the iPhone (5.4). Use `http://localhost:8080` exactly, with `ENVIRONMENT=development`
   set for the local functions (the CORS helper allows local addresses only then, and doesn't list 127.0.0.1). Once
   test keys are agreed (9.2), kept outside the repo folder: Aiden's real replies, Azure timing, the "what can you
   do?" check, and the deploy smoke test's two turns (4.1 rewrites the noise line it uses), all against a local `chat`
   function.
4. **iPhone 14 Safari before merge.** Gerrod allows local copies, including the iPhone on my own network (16 Dec), and
   is confirming the iPhone arrangement this week (17 Dec). Until then, my proposal (not tried yet):
   - HTTPS for both the app and the local backend, on an address the phone can reach. Today the app's backend address
     is fixed when it starts and points at 127.0.0.1, which on the phone is the phone itself, and an HTTPS page can't
     call a plain-HTTP backend. Safari also allows the mic only on HTTPS pages.
   - First try: the app's dev server serves HTTPS and passes backend calls through to the local backend, so the phone
     sees one address and one certificate, and no CORS change is needed. Otherwise the backend's HTTPS address goes in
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
   - ★ three hands-free turns: sound from the speaker, not the earpiece, and "Speaking…" only while sound plays;
   - ★ voice off, then on again after a spoken turn;
   - ★ Skip; closing the chat mid-reply and while the reply is still streaming;
   - ★ a long reply, and a forced browser-voice fallback;
   - ★ the Ring/Silent switch on silent, on both paths;
   - ★ airplane mode during "Preparing voice…"; switching apps and locking the screen mid-reply;
   - Record Car Sound, Take Photo and Describe issue while voice is on;
   - both chats on the homepage (the floating panel and the inline widget);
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
     chat on both screens, and in a chat-panel chat saved before the merge (the widget keeps no saved chats). Pass: it
     names Aiden's main jobs and that screen's voice path, keeps Record Car Sound separate, denies nothing on the list,
     and names no control that isn't on screen. Before merge, the same questions run five times per screen locally,
     since answers vary.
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
  and S-2 updates the list, and the prompt's capture lines, if it changes them.
- Choosing Aiden's final voice. "Davis" is a placeholder; changing it is a separate decision.
- Replacing the browser's speech recognition with a server service.
- Voice on browsers other than iPhone Safari and desktop Chrome (Android included), and the iPhone home-screen app,
  beyond a quick check (unless 9.3 shows the 12 Dec test ran in the home-screen app).
- Pulse voice in the CRM: no new features. It shares the hooks, so it gets the S-1 fixes and a regression check (5.5).
- Figures and prices: nothing in S-1 changes what Aiden quotes or the written disclaimer, even if voice mode asks for
  shorter replies (8.3).
- Making Aiden's replies faster: that's 2a and 2b.
- Tests already failing on `main`, other than the two voice tests.

## 7. Timeline (proposed)

- **Thu 17 Dec:** this note as a draft pull request (Gerrod's direction), updated in place; findings that need keys or
  the iPhone setup stay "read in the code only".
- **Fri 18 Dec:** the version Vijay challenges, with his review within 24 hours.
- **From Mon 21 Dec, once Vijay's challenge is answered and Gerrod gives the go:** the build. The capabilities pull
  request first, so the checker's questions can be tried as soon as it's live, then the voice pull request (25 Dec
  off).
- **Week of 28 Dec:** the voice pull request up, then merges, deploys and the acceptance run before the Sat 2 Jan list
  (1 Jan off). This leaves little room for a second fix round.
- If the go, the iPhone setup, the test keys or a merge slips far enough to threaten 2 Jan, I tell Gerrod the same day
  and we re-plan together.
- **If time runs short:** hands-free turns give first (tap-to-talk, 9.5); the capabilities fix, "Speaking…" following
  real playback, and stopping on close come first.

## 8. Points for Vijay to challenge

1. The server holds the list per screen; the client reports which screen, voice mode and mic support. Is trusting
   those three values OK?
2. The time limits: 15 s for the request, 12 s for Azure, 5 s for a stall, and the "Preparing voice…" deadline.
3. Long replies: cut at about 4,500 characters, speak them in chunks, or ask Aiden for shorter replies in voice mode?
4. Overlap with S-2: if S-2 changes the capture buttons, the control lists in 4.1 must change with it.
5. One owner of voice when both chats are on the homepage (4.2 item 7): is "the screen whose mic was last turned on"
   right?
6. The HTTPS setup for the local backend on the home network (5.4).
7. Anything in section 3 that's wrong or missing.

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
   which gives first (section 7)?
9. Should analysis replies (car sound, video) be spoken in voice mode (4.2 item 9)? My default: no; they stay on
   screen, and the screen shows "Tap the mic to talk".

## 10. Pull requests

1. This design note.
2. **Capabilities:** the `chat` function (4.1) plus the `clientContext` field in `streamChat.ts`, with tests. Merging
   either half first is safe: a missing field gets the default, and today's `chat` function ignores the new field.
3. **Voice:** hooks, chat panel, inline widget, a Pulse check, and the `azure-tts` time limit (4.2, 4.3, 4.4), with
   tests.
4. If the answer to 9.4 is "remove": a small pull request that removes the debug panel after acceptance, once CES
   week is over, so the live site doesn't change just before CES.

Each pull request: no new test or type failures, with the counts. Before acceptance: the deploy succeeded and the new
build is live.
