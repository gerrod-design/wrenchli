# S-2 Design Note: Full audio and video capture, end to end

- **Lead:** Vijayaprathap P
- **Challenger:** Cyril Legaspi
- **Approver:** Gerrod Parchmon
- **Status:** Gerrod's decisions confirmed in writing, Dec 16 (section 10).
  Open for Cyril's challenge.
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
   repaired WebM, or an MP4) is rejected as "no sound" (3 out of 3 in
   Cyril's local Chromium check). Safari reports the same counter, so
   iPhone files need checking with Aiden's clips. Must be fixed before, or
   together with, any WebM header fix (section 5.5).
7. **A previous recording can travel with a later referral (Cyril, PR #42
   review).** The browser keeps the "last recording" (frame and audio
   paths) before the analysis and never clears it, so a later referral from
   the same browser, even for another car, can carry it
   (`symptomUpload.ts`, `symptomMedia.ts`). This existed before S-2, but
   S-2 sends the full video through the same path, and the consent line
   promises the video goes only to the shop the customer chooses.
   Recommended for step 1. Gerrod to decide.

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

- **Bucket:** reuse the private `damage-photos` bucket, or create a dedicated
  private `symptom-videos` bucket with its own size and file-type limits.
  (Open question for Cyril.)
- **Path:** follow the existing `chat-<uuid>.<ext>` naming and its storage
  policies.
- **Schema:** add a nullable `video_path TEXT` column to `referral_packages`
  in one migration. Existing rows stay `NULL`.

### 5.2 Upload

- Upload the original file **alongside** today's frame and audio extraction.
  The AI analysis path does not change.
- Keep the 60 s and 50 MB limits (confirmed Dec 16), pending the device size
  checks in section 8.1. If real files run larger, bring the numbers to
  Gerrod and adjust on evidence.
- Show upload progress. On failure, show a plain-language error with a retry
  button. No silent failures.

### 5.3 Signing and playback

- Extend `referral-media-sign` to sign `video_path`, with the same token and
  expiry check and the same 1-hour lifetime as frames and audio.
- In `ReferralPackage.tsx`, show `<video controls playsinline>` when a signed
  video URL exists. Otherwise fall back to today's frames and audio, so older
  packages keep working.
- **Link fallback (Gerrod, Dec 16):** if the shop's browser cannot play the
  file inline (the player raises an error), show an expiring link to the same
  file so the shop can open or download it. Same token and expiry check, same
  1-hour signed URL.
- PDF export: add a "Watch the video online" line.

### 5.4 Audio integrity

- If audio extraction returns nothing, tell the customer and offer a retake
  instead of silently sending a package without sound.
- The stored original video keeps its own audio track, so the shop hears the
  narration even if extraction for the AI step fails.
- Fix the "has sound" check so it does not depend on the duration scan
  (problem 6), for Chrome and iPhone files alike.

### 5.5 WebM duration during playback

WebM files recorded by Chrome have no duration in the header (see problem 1
in section 3). In a `<video>` player this breaks the progress bar and seeking.
Confirmed Dec 16 on desktop Chrome: it also affects the **customer's own
recording preview** (`VideoCapture.tsx`), not only the shop view. Two choices:
fix the header before upload with a small library, or resolve the real
duration in the player (as PR #42 does for validation). Planned for step 2
(section 9); playback itself works without it. (Open question for Cyril.)
If the header is fixed before upload, the "has sound" check must be fixed
first (problem 6), or every in-browser clip will be rejected as "no sound".

---

## 6. Privacy, consent and retention

- A symptom video can show a **face, a voice, a licence plate and a
  location**.
- **Access:** only with a valid, unexpired package token, through 1-hour
  signed URLs. Raw storage paths never leave the server.
- **Consent (approved by Gerrod, Dec 16):** shown before upload, exactly:
  "This video will be shared only with the repair shop you choose."
- **Retention (confirmed Dec 16):** delete the video when the referral
  package expires (`expires_at`) or after 90 days, **whichever comes first**.
  Deletion runs automatically (step 2, section 9); until it ships, test videos
  are cleaned up by hand after each test.

---

## 7. iPhone-specific risks

- iPhones often record **HEVC (.mov)**. Some desktop browsers cannot play
  HEVC. Test this first; if inline playback fails, the expiring-link fallback
  (section 5.3) applies. Option C only if a shop reports a file that will not
  play.
- iPhone uses the phone's own camera, so file sizes follow the camera, not
  the in-app recorder. A 60 s phone-camera clip may exceed 50 MB (section 8.1).
- Audio extraction from `.mov` in Safari: see problem 3 in section 3.
- The native picker's output format depends on the iOS version and the camera
  setting ("High Efficiency" or "Most Compatible").
- **Device access (settled Dec 16):** the S-2 lead has no iPhone. Aiden, the
  product tester, records two or three short iPhone videos this week for the
  format and size check, and runs the final iPhone acceptance test on
  wrenchli.net to the Test Shop while the lead watches on a call.

---

## 8. Test plan

| Device | Browser | Record and narrate | Upload | Shop view on desktop Chrome | Shop view on a phone |
|---|---|---|---|---|---|
| iPhone | Safari | [ ] | [ ] | [ ] | [ ] |
| Android | Chrome | [ ] | [ ] | [ ] | [ ] |
| Desktop | Chrome | [ ] | [ ] | [ ] | [ ] |

For every run:

- The audio is **complete** (the end is not cut off) and **in sync** (picture
  and sound match).
- Send the referral to **Wrenchli Test Shop (Internal)** only.
- Verify on **production**, then delete the test referral and its stored
  files, and list what was cleaned up in the daily handoff.

Automated tests: the video upload path, signing of `video_path`, the fallback
view for older packages, the link fallback, and the missing-audio error.

### 8.1 Device measurements (Dec 16)

| Test | Result |
|---|---|
| Android, phone camera app, 60 s | 131 MB, .mp4: over the 50 MB limit |
| Android, in-app recorder, 60 s | Pending |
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

**Step 1: working version** (goal: pass the acceptance test)
- Store the original video (migration, storage, upload with progress and a
  plain error with retry), carried through sharing, re-sending and the shop
  dossier link.
- Sign it and play it in the shop package view, with the expiring-link
  fallback and the frames-and-audio fallback for older packages.
- Consent line before upload.
- Clear the saved last recording once it has been used, so it can't reach
  another referral (problem 7, if Gerrod agrees).
- Acceptance test on production through the Test Shop (Android, then iPhone
  with Aiden), then cleanup.

**Step 2: polish and edge cases**
- Automatic deletion at expiry or 90 days, whichever comes first.
- Progress bar and seeking for Chrome WebM (section 5.5).
- Sound check that does not depend on the duration scan (problem 6), and no
  silent audio loss on iPhone (section 5.4).
- PDF "Watch the video online" line; edge cases from Cyril's challenge.

PRs stay small enough to review in one sitting.
- Nothing merges without Gerrod's approval. Production deploys only on merge
  to `main`.
- Older referral packages keep working through the fallback.
- For the first days after release, watch for upload failures and missing
  audio.

---

## 10. Decisions

**Gerrod (confirmed in writing, Dec 16)**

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
9. Open: clear the saved last recording in step 1 (problem 7)?
   Recommended: yes.

**Cyril (challenge)**

1. Reuse `damage-photos` or create a new private bucket?
2. Is the expiring-link fallback enough for HEVC until a shop reports a
   problem?
3. Fix WebM headers before upload, or accept the seeking limits for now?
4. What edge cases are missing?
5. Sound check: fix in step 2 together with the WebM header question
   (question 3), or earlier?
