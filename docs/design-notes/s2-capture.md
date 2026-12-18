# S-2 Design Note: Full audio and video capture, end to end

- **Lead:** Vijayaprathap P
- **Challenger:** Cyril Legaspi
- **Approver:** Gerrod Parchmon
- **Status:** Gerrod's decisions confirmed in writing, Dec 16. Cyril's
  challenge answered, Dec 17; his second review (four step 1 points)
  answered, Dec 18 (section 10). Cleanup answered by Gerrod, Dec 17; dev
  storage rules partly answered; one new question for Gerrod.
- **Target:** Accepted on production by Sat Jan 2, 2027 (CES-critical)

---

## 1. Goal and acceptance

From the sprint scope amendment (Dec 12, 2026):

- A person on a real phone records a full symptom video **while narrating at
  the same time**. Video and audio are captured completely and in sync.
- The shop's referral package **plays that media back complete**.
- **Acceptance:** a test referral built from a real-device recording (video
  with simultaneous spoken narration) shows playable media with complete,
  synced audio in the shop's package view, **verified on production, with the
  test data cleaned up**. Code checks alone do not close this item.

This note answers the question left open when P2-1 shipped on Dec 11:
**do we store and link the original video, or keep frames plus an audio clip
only?**

Scope: from the "Record the noise" capture to the shop's referral package
view. Ask Aiden's voice mode belongs to S-1 and is out of scope.
One overlap: voice mode must stay silent while a capture is open (S-1,
PR #44). Seen Dec 18 on Android Chrome: Aiden kept speaking during a
recording (clip not played back). With the recorder's filters off (problem
8), a spoken reply could be recorded into the customer's video.

---

## 2. How it works today

| Step | Where | What happens |
|---|---|---|
| Entry | `src/components/symptoms/SymptomFlowModal.tsx` | Renders `VideoCapture` in symptom mode |
| Strategy | `src/lib/videoCapture.ts` (`shouldUseNativeCapture`) | iOS uses the native camera picker; other devices with MediaRecorder use the in-browser recorder |
| Record | `src/hooks/useVideoRecorder.ts` | MediaRecorder, video and audio, stops at 60 s |
| Validate | `src/lib/videoValidation.ts` | At least 3 s, 50 KB to 50 MB, video MIME type, audio where detectable |
| Process | `src/lib/symptomUpload.ts`, `src/lib/videoFrameExtractor.ts`, `src/lib/videoAudioExtractor.ts` | Extracts 4 frames and a WAV audio clip in the browser |
| Store | `damage-photos` bucket (private) | Frames and the audio clip are stored as paths (`chat-` prefix) |
| Analyze | `analyze-video-combined` edge function | Frames and audio go to the AI assessment |
| Sign | `referral-media-sign` edge function | Checks the package token and expiry, then creates 1-hour signed URLs |
| Shop view | `src/pages/ReferralPackage.tsx` | Shows frames as `<img>` and the audio as a separate `<audio>` |

`referral_packages` stores `audio_clip_url` and `video_frame_urls`.
**The original video is never stored.**

---

## 3. Problems found

1. **Duration rejection (fixed in PR #42).** Chrome's MediaRecorder writes
   WebM files with no duration in the header. Validation read the duration as
   0 s and rejected every in-browser clip as "under 3 seconds." The fix
   resolves the real duration by seeking to the end, and falls back to the
   recorder's own timer. It still needs an end-to-end check on production
   after merge. Review follow-up (Cyril, PR #42): the recorder's timer now
   also reaches the upload step, so a clip that passes the 3-second check no
   longer fails at upload; Retake is disabled while the clip is being checked.
2. **Playback cannot be in sync by design.** Still frames plus a separate
   audio clip are not a video. The shop never sees motion, and sound and
   picture are not linked. This alone fails the acceptance bar.
3. **Risk of silent audio loss on iPhone.** Audio is extracted in the browser
   with `decodeAudioData`. If decoding fails or stalls, the extractor returns
   `null` and the customer sees no error. (To confirm on a real iPhone.)
4. **Incomplete media.** Only 4 sampled frames are kept from up to 60 s of
   video.
5. **No way to test end to end before merge (yet).** Production edge functions
   only accept requests from `wrenchli.net` (CORS), so the flow cannot be
   completed from localhost or Vercel previews. Update Dec 15: the CORS change
   for a dev project has shipped (`_shared/cors.ts`; production unchanged).
   Once the dev project exists, local and preview testing will work. Until
   then: develop locally, verify on production through "Wrenchli Test Shop
   (Internal)", and clean up after every test.
6. **The "has sound" check passes in Chrome by side effect (Cyril, PR #42
   review).** Validation reads how much audio the browser has decoded. In
   Chrome that is only non-zero because the duration fix makes the browser
   scan the file. A clip with sound whose length is already in the file (a
   repaired WebM, or an MP4) is rejected as "no sound" (3 out of 3 in a
   local Chromium check). Must be fixed before, or together with, any WebM
   header fix (section 5.5).
   **iPhone (before Dec 22):** iPhone files go through the same check
   (`VideoCapture.tsx` sends the picked file to `validateVideoFile`), and
   their length is already in the file, so the scan never runs. In a local
   Chromium check, an MP4 and a MOV test clip with sound (made on a PC, not
   a phone) were rejected as "no sound", on main and on PR #42. Safari may
   report the same counter; if it does not, the check falls back to the
   audio track list and passes. Aiden's one-minute check (section 7)
   settles it. If his clip is rejected, the iPhone acceptance test cannot
   pass, and the live site does the same today. The fix is small: when
   nothing has been decoded yet, do not call it "no sound"; go on to the
   audio track list, then "unknown". It would land before Aiden's
   acceptance run, in step 1 or as its own small fix (Gerrod's call,
   question 12).
7. **A previous recording can travel with a later referral (Cyril, PR #42
   review).** The browser keeps the "last recording" (frame and audio
   paths) before the analysis and never clears it (a `clearStashedSymptomMedia`
   helper exists in `symptomMedia.ts` but nothing calls it), so a later referral from
   the same browser, even for another car, can carry it
   (`symptomUpload.ts`, `symptomMedia.ts`). This existed before S-2, but
   S-2 sends the full video through the same path, and the consent line
   promises the video goes only to the shop the customer chooses.
   Gerrod decided Dec 16: fix it in step 1.
8. **The recorder filters out the noise (found Dec 17).** The in-app
   recorder asks for audio with the browser defaults (`audio: true` in
   `useVideoRecorder.ts`), which turn on phone-call filters: noise
   suppression, automatic gain and echo cancellation. They are built to
   remove steady background sound, which is exactly what a customer records.
   Side-by-side test on Android Chrome with a steady fan noise: the app's
   recording broke up for the first ~5 seconds and was very quiet after;
   the phone's own camera app recorded the same sound clearly. Fix: ask for
   audio with the three filters off. Step 1; confirmed by repeating the
   same test after the change.

---

## 4. Options

| Option | What | Meets acceptance? | Notes |
|---|---|---|---|
| **A. Store the original video (approved)** | Upload the original file to private storage and play it with `<video>` in the shop view, with an expiring-link fallback | Yes | Keeps today's frames and audio for the AI analysis unchanged |
| B. Frames and audio only (today) | No change | No | Cannot be "complete and in sync" |
| C. Option A plus server-side conversion | Convert uploads to H.264/MP4 | Yes | Not planned. No transcoding service or new vendor unless a shop actually reports a file that will not play |

**Decision (Gerrod, Dec 16): Option A.** The shop opens the package and
watches the driver's actual video, narration in sync, because it is one file.
Where a shop's browser cannot play the file inline, it gets an expiring link
to the same file (section 5.3). The iPhone format check (section 7) tells us
whether Option C is ever needed.

---

## 5. Recommended design (Option A)

### 5.1 Storage

- **Bucket (settled Dec 17, Cyril's challenge):** a new private
  `symptom-videos` bucket, created in a migration with its storage rules
  written there, so local, dev and production match (pattern:
  `garage-vehicle-media`, `20261012173000`). 50 MB limit. Allowed types
  include `video/webm` with codecs from the recorder, `video/mp4`, and
  `video/quicktime` from iPhones (tested on a local copy before merge). It
  also keeps cleanup simple.
- **Path:** `chat-<uuid>.<ext>`, as today.
- **Schema:** a nullable `video_path TEXT` column on `diagnostic_sessions`
  (like `symptom_frame_paths`) and on `referral_packages`. Existing rows stay
  `NULL`. The migration merges before any app code sends `video_path`,
  because the app deploys separately. The session column is kept to match
  frames and audio, but step 1 does not rely on it: the recorder is opened
  only from the chat (`ChatBot.tsx`), with no session, and guests can only
  insert sessions, not update them. So the chat never writes the session.
- **The browser's saved copy carries the recording to Share** (as today:
  `useSessionMedia` falls back to it). Because it is the link, the problem 7
  fix sets clear rules for it (step 1). Two paths write it today: the
  recorder (`symptomUpload.ts`) and a video sent with Upload Photo or Take
  Photo in the chat (`ChatBot.tsx`). The rules cover both:
  - each saved copy has a recording id and the time it was made, and
    belongs to the assessment made from that recording; Share attaches it
    only to that assessment, otherwise it sends without it;
  - "used" means included in a sent package: then it is cleared;
  - it is also cleared on sign-out and when a new recording starts;
  - a result that arrives after the window was closed is ignored and does
    not write the saved copy.
- **Carried the way frames and audio are (step 1),** so the video cannot
  silently drop: `SymptomMedia` and the browser's saved copy
  (`symptomMedia.ts`), `useSessionMedia`, the `ShareWithShopButton` props in
  `RecommendationStep` and `VehicleRecord`, the package insert
  (`ShareWithShopButton.tsx`), and the signer. The inspection-to-repair copy
  (`OwnerReferralStatus.tsx`) and the dossier link follow in step 2; both
  fall back to frames and audio until then.
- **Share waits for the upload, with a way out:** the saved copy marks that
  a video is on its way, and Share checks again while it waits. It waits at
  most a set time, then offers "Keep waiting" or "Send without the video".
  After a reload the video is no longer on the page, so it cannot be sent
  again. This is a small timer on the Share side (step 1); the upload's own
  stall limit stays in step 2.

### 5.2 Upload

- Upload the original file **alongside** today's frame and audio extraction,
  started in parallel once the consent line has been shown, so the AI result
  does not wait for it. The AI analysis path does not change.
- Keep the 60 s and 50 MB limits (confirmed Dec 16). Android in-app clips
  are well under (section 8.1); iPhone is checked with Aiden's clips. If
  real files run larger, bring the numbers to Gerrod and adjust on evidence.
- On failure, show a plain-language error with a retry button. No silent
  failures.
- Upload progress and cancel are step 2: the storage client in use (2.95.3)
  has no progress option, so a progress bar needs a signed upload link sent
  with XHR (or a resumable upload), plus a time limit if it stalls.

### 5.3 Signing and playback

- `referral-media-sign` looks up `video_path` itself and returns a signed
  link, with the same token and expiry check and the same 1-hour lifetime as
  frames and audio. `get_referral_package_by_token` stays as it is, so the
  shop's page never sees the storage path. This relies on every video
  package also having frame paths (true today); a test guards it.
- In `ReferralPackage.tsx`, show `<video controls playsinline>` when a signed
  video link exists. Otherwise fall back to today's frames and audio, so
  older packages keep working.
- **Link fallback (Gerrod, Dec 16):** an expiring link to the same file is
  **always shown under the player** ("Trouble playing? Open the video"). A
  file the browser cannot decode may play its sound over a black picture
  with no error at all (a local check), so waiting for an error is not
  enough. Same token and expiry check, same 1-hour signed link.
- Step 2: when a link expires mid-viewing, get a fresh one on the playback
  error and resume at the same point.
- PDF export: a "Watch the video online" line that goes to the package page,
  like the existing PDF link.

### 5.4 Audio integrity

- Record with the browser's phone-call filters off (problem 8), so the noise
  is kept, not suppressed. Step 1.
- If audio extraction finds **no audio track**, tell the customer and offer a
  retake. If it fails for another reason (could not decode, timed out),
  carry on: retaking would fail the same way, and the stored video keeps its
  own sound, so the shop still hears the narration.
- The AI hears only the first 30 seconds of audio (`videoAudioExtractor.ts`);
  the shop hears the whole video.
- Fix the "has sound" check so it does not depend on the duration scan
  (problem 6), for Chrome and iPhone files alike.

### 5.5 WebM duration during playback

WebM files recorded by Chrome have no duration in the header (see problem 1
in section 3). In a `<video>` player this breaks the progress bar and seeking.
Confirmed Dec 16 on desktop Chrome: it also affects the **customer's own
recording preview** (`VideoCapture.tsx`), not only the shop view. Two choices:
fix the header before upload with a small library, or resolve the real
duration in the player (as PR #42 does for validation). **Settled Dec 17
(Cyril's challenge):** step 2. First fix the "has sound" check (problem 6),
or every in-browser clip would be rejected as "no sound"; then patch the
duration after validation, just before upload. In a local check this fixed
the progress bar and total time, but skipping ahead stayed slow: with only
the duration patched, a skip to the end of a 60 s file over a simulated
10 Mbit/s link took about 22 seconds; adding a seek index (Cues) brought it
to about 1 second. So step 2 adds both. Playback itself works without it.

---

## 6. Privacy, consent and retention

- A symptom video can show a **face, a voice, a licence plate and a
  location**.
- **Access:** only with a valid, unexpired package token, through 1-hour
  signed links. Raw storage paths never leave the server; only the signer
  reads `video_path`. The same applies to the dossier link when it plays
  the video (step 2).
- **Consent (approved by Gerrod, Dec 16):** exactly "This video will be
  shared only with the repair shop you choose." The upload starts when the
  video is sent for the assessment ("Get my assessment", or right after
  "Use this video" on the other paths), before any shop is chosen and for
  guests too, so the line is shown **before that step**. The consent is
  recorded with the upload itself (step 1): the time and the wording shown,
  as metadata on the stored file. The chat has no session to record it on
  (section 5.1). The storage client takes a `metadata` option on upload;
  confirmed working in step 1.
- **Retention (confirmed Dec 16):** delete the video when the referral
  package expires (the package's `expires_at`, 30 days by default, not the
  shop's one-business-day response window) or after 90 days, **whichever
  comes first**. Videos never shared follow the 90-day rule only.
- **Deletion job:** one file can be referenced in several places (the
  session, the browser's saved copy, copied packages), and sent packages
  cannot be deleted as the tables stand. So the job deletes the file, then
  clears `video_path` on every record that points to it. Built by the S-2
  lead in step 2, live before the first video referrals expire (about 30
  days after step 1 ships). Until then, test videos are cleaned up after
  each test.
- **File metadata:** unlike today's frames and audio clip, the original file
  keeps its metadata (time, device, possibly location). Checked on Aiden's
  clips; if location is present, it is raised with Gerrod before step 1
  ships.

---

## 7. iPhone-specific risks

- iPhones often record **HEVC (.mov)**. Some desktop browsers cannot play
  HEVC. Test this first; if inline playback fails, the expiring-link fallback
  (section 5.3) applies. Option C only if a shop reports a file that will not
  play.
- iPhone uses the phone's own camera, so file sizes follow the camera, not
  the in-app recorder, and there is **no 60 s stop**: the 60 s limit lives
  only in the in-browser recorder (`useVideoRecorder.ts`). Only the 50 MB
  limit applies, which a default 1080p iPhone clip may reach at roughly 50
  seconds, sooner on "Most Compatible" or 4K (Cyril's estimate, not
  measured).
- Audio extraction from `.mov` in Safari: see problem 3 in section 3.
- The native picker's output format depends on the iOS version and the camera
  setting ("High Efficiency" or "Most Compatible").
- **Device access (settled Dec 16):** the S-2 lead has no iPhone. Aiden, the
  product tester, records iPhone videos this week for the format and size
  check, and runs the final iPhone acceptance test on wrenchli.net to the
  Test Shop while the lead watches on a call.
- **Aiden's clips (from Cyril's challenge):** record through the app's own
  "Record the noise" button as well as the Camera app (they can hand over
  different formats), on both camera settings ("High Efficiency" and "Most
  Compatible"), one clip of about 55-60 seconds, and one with Location on,
  recorded away from home.
  Send them **as files** (AirDrop, email or a shared drive): WhatsApp and
  iMessage re-compress video and would hide the format question. Then play
  them on Windows Chrome, Edge, Firefox and Android Chrome, and play an
  Android or desktop WebM on an iPhone.
- **Aiden's one-minute sound check (Cyril, Dec 17; Gerrod passes it on):**
  record a short clip with sound (about 10 seconds): "Describe issue" >
  "I hear something" > "Start Recording" > "Record video". Note what comes
  next: "Two things video can't catch" (passed) or "We couldn't hear any
  sound" (rejected, problem 6). Close without tapping "Get my assessment";
  on this path nothing uploads before that button. Send the result with
  the clips.

---

## 8. Test plan

| Device | Browser | Record and narrate | Upload | Shop view on desktop Chrome | Shop view on a phone |
|---|---|---|---|---|---|
| iPhone | Safari | [ ] | [ ] | [ ] | [ ] |
| Android | Chrome | [ ] | [ ] | [ ] | [ ] |
| Desktop | Chrome | [ ] | [ ] | [ ] | [ ] |

For every run:

- **Scripted run:** record 45-55 s counting aloud, clap at the start and
  near the end, and finish with a fixed phrase.
  - **Step 1 passes when**, in the shop view: the last phrase is audible;
    there is no visible offset at either clap; after a full play, the time
    shown is within about a second of the recording's length.
  - **Step 2 adds:** the total time shows before playing, and skipping to
    the end takes a second or two (section 5.5). Until the WebM fix, the
    player cannot show the length or skip ahead on Chrome and Android
    recordings, so step 1 does not test those.
- The background noise is as clear as in the phone's own camera app
  (problem 8).
- Send the referral to **Wrenchli Test Shop (Internal)** as the only shop
  chosen (the picker allows up to 3).
- Verify on **production**. Before each production test, list in the group
  what it will create; after it, post the exact files and records it
  created. Gerrod does the cleanup and reports the counts (decision 10).
- Android tests run on an HTTPS page (a Vercel preview or production): over
  plain http on the home network the phone gives the page no camera, and the
  app falls back to the phone's camera app.

Automated tests: the video upload path, the video path carried to the
package, signing of `video_path`, the fallback view for older packages, the
link fallback, and the missing-audio handling. No PR adds failing tests or
type errors (Gerrod's rule). The dev project will need the Gemini key
(`analyze-video-combined` returns an error without it).

### 8.1 Device measurements (Dec 16-17)

| Test | Result |
|---|---|
| Android, phone camera app, 60 s | 131 MB, .mp4: over the 50 MB limit |
| Android, in-app recorder, 60 s | **19.7 MB**: well under 50 MB. Auto-stops at 60 s |
| Android, in-app recorder, steady fan noise | Sound breaks up for the first ~5 s, then very quiet; the camera app records the same noise clearly (problem 8) |
| Desktop Chrome, in-app recorder, 60 s | Auto-stops at 60 s; accepted (PR #42 fix works on a full-length clip) |
| Desktop Chrome, recording preview | Progress bar and seeking broken (section 5.5) |
| iPhone | Pending: clips from Aiden this week |

On Android the app uses the in-browser recorder (1280 px wide), not the
camera app, so the 131 MB figure is not what Android customers upload. It
matters for iPhone, which uses the phone's own camera.

---

## 9. Rollout

Sequence agreed with Gerrod, Dec 16: start right after PR #42 merges and
passes its production test. Two steps; the working version does not wait on
the polish, and the quality bar does not change.

**Step 1: working version** (goal: pass the acceptance test; target Tue
Dec 22)
- Migration first: the new private bucket and the `video_path` columns,
  merged before any app code sends `video_path`.
- Record with the phone-call filters off, so the noise is kept (problem 8).
- Consent line before the upload starts, recorded with the upload (time
  and wording, section 6).
- Upload the original video in parallel, with a plain error and retry,
  carried through the main flow to the package (section 5.1); Share waits
  for the upload, at most a set time, then "Keep waiting" or "Send without
  the video".
- Sign it and play it in the shop package view, with the always-visible
  expiring link and the frames-and-audio fallback for older packages.
- Clear the saved last recording once it has been used, so it cannot reach
  another referral (problem 7, Gerrod's decision Dec 16), with the rules in
  section 5.1: tied to its assessment, cleared on use, sign-out and a new
  recording, and a late result ignored once the window is closed.
- If Aiden's one-minute check is rejected: the iPhone "has sound" fix
  (problem 6), before his acceptance run (Gerrod's call, question 12).
- Acceptance test on production through the Test Shop (Android, then iPhone
  with Aiden), then cleanup.

**Step 2: polish and edge cases**
- Automatic deletion at expiry or 90 days, whichever comes first (section
  6), live before the first video referrals expire.
- Sound check that does not depend on the duration scan (problem 6), if not
  already done in step 1, then the WebM duration patch and seek index
  (section 5.5).
- Missing-audio handling (section 5.4).
- Upload progress, cancel and a stall time limit (section 5.2).
- Fresh link when one expires mid-viewing (section 5.3).
- The inspection-to-repair copy and the dossier link carry the video.
- PDF "Watch the video online" line.
- A switch to turn video storage off, for CES week.

PRs stay small enough to review in one sitting.
- Nothing merges without Gerrod's approval. Production deploys only on merge
  to `main`.
- Older referral packages keep working through the fallback.
- For the first days after release, the S-2 lead watches for upload failures
  and missing audio in the function and storage logs, and reports them in
  the daily handoff.

---

## 10. Decisions

**Gerrod (confirmed in writing, Dec 16-17)**

1. Store the original video and let the shop play it (Option A): **Yes.**
2. Retention: **delete at referral expiry or after 90 days, whichever comes
   first.**
3. Consent wording: **approved:** "This video will be shared only with the
   repair shop you choose."
4. Limits: **keep 60 s and 50 MB**, pending the Android size check; adjust on
   evidence if real files run larger.
5. Pre-merge testing: a dev project is coming (Dec 15); until then, verify on
   production through the Test Shop after each merge.
6. iPhone testing: **Aiden** sends iPhone clips this week and runs the final
   iPhone acceptance test while the lead watches.
7. Playback fallback: **expiring link** to the same file where a shop cannot
   play it inline. No transcoding service or new vendor unless a shop reports
   a file that will not play.
8. Sequence: **start right after PR #42 merges** and passes its production
   test; working version first, polish second.
9. Clear the saved last recording (problem 7): **yes, in step 1** (Day 3
   recap, Dec 16).

10. Cleanup after production tests (Dec 17): **done by Gerrod after every
    test, with counts reported in the group.** Each tester flags what their
    test creates. The leftover frames from the earlier localhost attempt
    are cleaned before PR #42's production test.

**Open for Gerrod**

11. Storage rules on the dev project: **partly answered, Dec 17.** Its
    buckets are built with the same settings as production; Gerrod shares
    the exact configuration once the project exists, and it is checked
    against this note then. (The new video bucket brings its own rules, so
    it does not depend on them.)
12. If Aiden's one-minute check is rejected: does the iPhone "has sound" fix
    (problem 6) go in step 1, or as its own small fix before his acceptance
    run?

**Cyril's challenge (answered Dec 17)**

1. Bucket: **a new private bucket in a migration** (section 5.1). Adopted.
2. Link fallback for HEVC: Gerrod's decision stands. Adopted with the link
   **always shown** under the player, because an undecodable file can play
   sound over a black picture with no error (section 5.3).
3. WebM headers: **step 2**, after the "has sound" fix (section 5.5).
   Adopted.
4. Edge cases: folded into sections 5 to 9 (video path through the main
   flow, consent timing, deletion job, upload in parallel, missing audio,
   file metadata, iPhone length, test plan).
5. Sound check timing: answered by question 3.

**Cyril's second review (answered Dec 18)**

1. iPhone "has sound" check: Aiden's one-minute check before Dec 22; where
   the fix goes is question 12 (problem 6).
2. Scripted run: pass bar split into step 1 and step 2 (section 8).
3. Consent and the video path on the session: the chat has no session, so
   consent is recorded with the upload (section 6), and the saved copy has
   clear rules (section 5.1).
4. Share waits for the upload: a time limit with "Keep waiting" or "Send
   without the video" (section 5.1); ignoring a late result moves into
   step 1.
