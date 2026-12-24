import { useRef, useState } from 'react';
import type { SenseBundle, SymptomAnalysisResponse, SenseType } from '@/types/symptom';
import { FEATURE_NAME } from '@/data/senseChips';
import { SenseIntakeFlow } from './SenseIntakeFlow';
import { SymptomPrimer } from './SymptomPrimer';
import { SenseQuestionsStep } from './SenseQuestionsStep';
import { DirectedVideoPrompt } from './DirectedVideoPrompt';
import { SymptomResults } from './SymptomResults';
import { VideoSaveStatus } from './VideoSaveStatus';
import VideoCapture from '@/components/capture/VideoCapture';
import {
  uploadSymptomVideo,
  submitSymptomBundle,
  type SymptomUploadResult,
} from '@/lib/symptomUpload';
import {
  discardSymptomRecording,
  persistSymptomMediaToSession,
  uploadVideoForRecording,
} from '@/lib/symptomMedia';
import { generatePrimerPrompt } from '@/lib/symptomBundleBuilder';
import { Button } from '@/components/ui/button';

type FlowStep =
  | 'primer'
  | 'form'
  | 'directed'
  | 'recording'
  | 'questions'
  | 'uploading'
  | 'results'
  | 'error';

type FlowPath = 'fallback' | 'video-first' | 'bundle-first';

interface SymptomFlowModalProps {
  open: boolean;
  onClose: () => void;
  onResult: (result: SymptomAnalysisResponse, bundle: SenseBundle) => void;
  /**
   * When the caller has a diagnostic session, the captured media paths are
   * written onto it (P2-1) so they survive to package creation. Optional:
   * the upload layer also stashes the paths in this browser as the bridge
   * for flows without a session.
   */
  sessionId?: string | null;
}

export function SymptomFlowModal({ open, onClose, onResult, sessionId }: SymptomFlowModalProps) {
  const [step, setStep] = useState<FlowStep>('primer');
  const [path, setPath] = useState<FlowPath>('fallback');
  const [primer, setPrimer] = useState<SenseType | null>(null);
  const [bundle, setBundle] = useState<SenseBundle | null>(null);
  const [pendingVideo, setPendingVideo] = useState<File | null>(null);
  const [pendingVideoDuration, setPendingVideoDuration] = useState<number | undefined>(undefined);
  const [result, setResult] = useState<SymptomAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadHasVideo, setUploadHasVideo] = useState(false);
  // S-2: the video that was sent, and its full upload, for the save status
  // line and its Retry.
  const [sentVideo, setSentVideo] = useState<File | null>(null);
  const [videoUpload, setVideoUpload] = useState<Promise<string | null> | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  // S-2 note 5.1: each run gets a number; closing the window moves it on,
  // so a result that arrives after that is ignored.
  const runRef = useRef(0);

  const handleReset = () => {
    runRef.current += 1;
    setStep('primer');
    setPath('fallback');
    setPrimer(null);
    setBundle(null);
    setPendingVideo(null);
    setPendingVideoDuration(undefined);
    setResult(null);
    setError(null);
    setUploadHasVideo(false);
    setSentVideo(null);
    setVideoUpload(null);
    setRecordingId(null);
  };

  const handleClose = () => {
    handleReset();
    onClose();
  };

  const runUpload = async (
    call: () => Promise<SymptomAnalysisResponse>,
    submittedBundle: SenseBundle,
    hasVideo: boolean
  ) => {
    setUploadHasVideo(hasVideo);
    setStep('uploading');
    const run = ++runRef.current;
    try {
      const analysisResult = await call();
      if (run !== runRef.current) {
        // The window was closed before the result: ignore it, and do not
        // keep its saved copy (note 5.1).
        const lateId = (analysisResult as SymptomUploadResult).recordingId;
        if (lateId) discardSymptomRecording(lateId);
        return;
      }
      // Persist the captured media onto the session when there is one
      // (best-effort; the browser stash set by the upload layer is the
      // fallback). Bundle-only submissions carry no media.
      const media = (analysisResult as SymptomUploadResult).media;
      if (media && sessionId) {
        void persistSymptomMediaToSession(sessionId, media);
      }
      setVideoUpload((analysisResult as SymptomUploadResult).videoUpload ?? null);
      setRecordingId((analysisResult as SymptomUploadResult).recordingId ?? null);
      setResult(analysisResult);
      setStep('results');
      onResult(analysisResult, submittedBundle);
    } catch (err) {
      if (run !== runRef.current) return;
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
      setStep('error');
    }
  };

  if (!open) return null;

  const renderStep = () => {
    switch (step) {
      case 'primer':
        return (
          <SymptomPrimer
            onSelect={(sense) => {
              setPrimer(sense);
              if (sense === 'HEAR' || sense === 'SEE') {
                setPath('video-first');
                setStep('directed');
              } else {
                setPath('bundle-first');
                setStep('questions');
              }
            }}
            onFallback={() => {
              setPath('fallback');
              setStep('form');
            }}
          />
        );

      case 'form':
        return (
          <SenseIntakeFlow
            onComplete={(b) => {
              setBundle(b);
              setStep('directed');
            }}
            onCancel={handleClose}
          />
        );

      case 'directed': {
        if (path === 'fallback') {
          return (
            <DirectedVideoPrompt
              bundle={bundle}
              onStartRecording={() => setStep('recording')}
              onBack={() => setStep('form')}
            />
          );
        }
        if (path === 'video-first') {
          return (
            <DirectedVideoPrompt
              bundle={null}
              promptText={generatePrimerPrompt(primer as SenseType)}
              onStartRecording={() => setStep('recording')}
              onBack={() => setStep('primer')}
            />
          );
        }
        return (
          <DirectedVideoPrompt
            bundle={null}
            promptText={generatePrimerPrompt(primer as SenseType)}
            onStartRecording={() => setStep('recording')}
            onBack={() => setStep('questions')}
          />
        );
      }

      case 'recording':
        return (
          <VideoCapture
            mode="symptom"
            onCancel={() => setStep('directed')}
            onCaptured={(blob: Blob | File, info?: { durationSec?: number }) => {
              const file =
                blob instanceof File
                  ? blob
                  : new File([blob], 'symptom-video.webm', { type: blob.type });
              setSentVideo(file);

              if (path === 'video-first') {
                setPendingVideo(file);
                setPendingVideoDuration(info?.durationSec);
                setStep('questions');
              } else {
                runUpload(
                  () =>
                    uploadSymptomVideo({
                      videoFile: file,
                      bundle: bundle!,
                      durationSec: info?.durationSec,
                    }),
                  bundle!,
                  true
                );
              }
            }}
          />
        );

      case 'questions': {
        if (path === 'video-first') {
          const senseForPrimer = primer as SenseType;
          return (
            <SenseQuestionsStep
              title="Two things video can't catch"
              subtitle="The video got the picture and the sound. Smell and feel are up to you."
              sections={[
                { sense: 'SMELL', heading: 'Any smell?', escapeChip: 'No unusual smell' },
                { sense: 'FEEL', heading: 'How does it feel?', escapeChip: 'Feels normal' },
                {
                  sense: senseForPrimer,
                  heading:
                    senseForPrimer === 'HEAR'
                      ? 'Anything to add about the sound?'
                      : 'Anything to add about what you saw?',
                },
              ]}
              showTiming
              primaryLabel="Get my assessment"
              onSubmit={(b) => {
                setBundle(b);
                runUpload(
                  () =>
                    uploadSymptomVideo({
                      videoFile: pendingVideo!,
                      bundle: b,
                      durationSec: pendingVideoDuration,
                    }),
                  b,
                  true
                );
              }}
            />
          );
        }

        if (path === 'bundle-first' && primer === 'SMELL') {
          return (
            <SenseQuestionsStep
              title="Something smells — tell us more"
              sections={[
                { sense: 'SMELL', heading: 'What does it smell like?' },
                { sense: 'FEEL', heading: 'How does it feel?', escapeChip: 'Feels normal' },
              ]}
              showTiming
              requireSense="SMELL"
              primaryLabel="Get my assessment"
              onBack={() => setStep('primer')}
              secondaryAction={{
                label: 'Add a video',
                hint: 'Show us a leak, smoke, or a warning light — optional.',
                onAction: (b) => {
                  setBundle(b);
                  setStep('directed');
                },
              }}
              onSubmit={(b) => {
                setBundle(b);
                runUpload(() => submitSymptomBundle(b), b, false);
              }}
            />
          );
        }

        // path === 'bundle-first' && primer === 'FEEL'
        return (
          <SenseQuestionsStep
            title="It feels different — tell us more"
            sections={[
              { sense: 'FEEL', heading: 'How does it feel?' },
              { sense: 'SMELL', heading: 'Any smell?', escapeChip: 'No unusual smell' },
            ]}
            showTiming
            requireSense="FEEL"
            primaryLabel="Get my assessment"
            onBack={() => setStep('primer')}
            secondaryAction={{
              label: 'Add a video',
              hint: 'Only while parked, or mount the phone before you drive — never hold it while driving.',
              onAction: (b) => {
                setBundle(b);
                setStep('directed');
              },
            }}
            onSubmit={(b) => {
              setBundle(b);
              runUpload(() => submitSymptomBundle(b), b, false);
            }}
          />
        );
      }

      case 'uploading':
        return (
          <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
            <div className="w-16 h-16 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
            <h2 className="text-lg font-semibold mt-6">
              {uploadHasVideo ? 'Analyzing your video' : 'Analyzing your report'}
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              {uploadHasVideo
                ? 'Picture and sound together — this may take a moment…'
                : 'Putting your observations together — this may take a moment…'}
            </p>
          </div>
        );

      case 'results':
        return (
          result && (
            <>
              {videoUpload && sentVideo && recordingId && (
                <VideoSaveStatus
                  upload={videoUpload}
                  onRetry={() =>
                    setVideoUpload(uploadVideoForRecording(sentVideo, recordingId))
                  }
                />
              )}
              <SymptomResults result={result} onClose={handleClose} />
            </>
          )
        );

      case 'error':
        return (
          <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
            <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center text-3xl">
              ⚠️
            </div>
            <h2 className="text-lg font-semibold mt-6">Something went wrong</h2>
            <p className="text-sm text-muted-foreground mt-2">{error}</p>
            <div className="flex gap-3 mt-6">
              <Button variant="outline" onClick={handleClose}>
                Close
              </Button>
              <Button
                onClick={() => {
                  if (path === 'video-first' && pendingVideo) {
                    setStep('questions');
                  } else if (path === 'bundle-first') {
                    setStep('questions');
                  } else {
                    setStep('directed');
                  }
                }}
              >
                Try Again
              </Button>
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur overflow-y-auto">
      <div className="max-w-2xl mx-auto p-4">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-blue-600 flex items-center gap-2">
            🔍 {FEATURE_NAME}
          </h1>
          <Button variant="ghost" size="icon" onClick={handleClose}>
            <span>✕</span>
          </Button>
        </div>
        <div className="bg-card rounded-lg border shadow-sm">{renderStep()}</div>
      </div>
    </div>
  );
}
