# S-2 Design Note: Full audio and video capture, end to end

- **Lead:** Vijayaprathap P
- **Challenger:** Cyril Legaspi
- **Approver:** Gerrod Parchmon
- **Status:** Draft. Section 10 decisions discussed on the Dec 16 call and
  requested in writing the same day; open until Gerrod confirms.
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
   after merge.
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

---

## 4. Options

| Option | What | Meets acceptance? | Notes |
|---|---|---|---|
| **A. Store the original video (recommended)** | Upload the original file to private storage and play it with `<video>` in the shop view | Yes | Keeps today's frames and audio for the AI analysis unchanged |
| B. Frames and audio only (today) | No change | No | Cannot be "complete and in sync" |
| C. Option A plus server-side conversion | Convert uploads to H.264/MP4 | Yes | Only needed if shops cannot play iPhone HEVC; adds a server-side conversion step and extra build time |

**Recommendation: Option A.** Move to Option C only if device testing shows
that shop browsers cannot play iPhone recordings.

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
- Keep the 50 MB and 60 s limits unless we decide otherwise. (To measure: the
  typical size of a 60 s iPhone clip and a 60 s Android clip.)
- Show upload progress. On failure, show a plain-language error with a retry
  button. No silent failures.

### 5.3 Signing and playback

- Extend `referral-media-sign` to sign `video_path`, with the same token and
  expiry check and the same 1-hour lifetime as frames and audio.
- In `ReferralPackage.tsx`, show `<video controls playsinline>` when a signed
  video URL exists. Otherwise fall back to today's frames and audio, so older
  packages keep working.
- PDF export: add a "Watch the video online" line.

### 5.4 Audio integrity

- If audio extraction returns nothing, tell the customer and offer a retake
  instead of silently sending a package without sound.
- The stored original video keeps its own audio track, so the shop hears the
  narration even if extraction for the AI step fails.

### 5.5 WebM duration during playback

WebM files recorded by Chrome have no duration in the header (see problem 1
in section 3). In a `<video>` player this can break the progress bar and
seeking. Two choices: fix the header before upload with a small library, or
accept the limitation for the first release. (Open question for Cyril.)

---

## 6. Privacy, consent and retention

- A symptom video can show a **face, a voice, a licence plate and a
  location**.
- **Access:** only with a valid, unexpired package token, through 1-hour
  signed URLs. Raw storage paths never leave the server.
- **Consent:** a short statement before upload. Draft: "This video will be
  shared with the repair shop you choose." (Open question: who approves the
  wording? Proposed: Gerrod.)
- **Retention:** how long videos are kept, and how they are deleted.
  Proposal: delete the video with the referral package at `expires_at`, or
  after 90 days. (Open question for Gerrod.)

---

## 7. iPhone-specific risks

- iPhones often record **HEVC (.mov)**. Some desktop browsers cannot play
  HEVC. Test this first; if playback fails, we move to Option C.
- Audio extraction from `.mov` in Safari: see problem 3 in section 3.
- The native picker's output format depends on the iOS version and the camera
  setting ("High Efficiency" or "Most Compatible").
- **Device access:** the S-2 lead has no iPhone. Requested Dec 16: either
  iPhone test clips from the team now, or a team member running the final
  acceptance flow on an iPhone while the lead observes.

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
view for older packages, and the missing-audio error.

---

## 9. Rollout

- Three separate PRs: (1) the duration fix, PR #42; (2) storage, migration and
  signing; (3) shop playback. Each is small enough to review in one sitting.
- Nothing merges without Gerrod's approval. Production deploys only on merge
  to `main`.
- Older referral packages keep working through the fallback.
- For the first days after release, watch for upload failures and missing
  audio.

---

## 10. Decisions needed

**Gerrod**

1. Do you approve storing the original video (Option A)?
2. What retention period and deletion rule should we use?
3. Who approves the consent wording?
4. Do we keep the 60 s and 50 MB limits?
5. Pre-merge testing: answered Dec 15. A dev project is coming; until then,
   verify on production through the Test Shop after each merge.
6. iPhone testing: who can provide iPhone clips now, and run the final
   acceptance test on an iPhone?

**Cyril (challenge)**

1. Reuse `damage-photos` or create a new private bucket?
2. Is the HEVC risk real enough to plan Option C now?
3. Fix WebM headers before upload, or accept the seeking limits for now?
4. What edge cases are missing?
