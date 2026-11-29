import { useState } from 'react';
import type {
  SenseObservation,
  SenseType,
  SymptomAnalysisResponse,
  TimingDescriptor,
} from '@/types/symptom';
import { SENSE_CHIPS, SENSE_ORDER, TIMING_CHIPS } from '@/data/senseChips';
import {
  buildSenseBundle,
  generateDirectedPrompt,
} from '@/lib/symptomBundleBuilder';
import { submitSymptomBundle } from '@/lib/symptomUpload';
import markUrl from '@/assets/wrenchli-mark.png';
import './glasses.css';

/**
 * "Use Your Senses on the Lens" — Ray-Ban Display prototype.
 *
 * A display-optimized web view of the existing symptom flow, loaded on the
 * glasses from its HTTPS URL in Developer Mode. It mirrors the phone flow's
 * state machine (SymptomFlowModal) with the same content sources: the four
 * primer choices (SymptomPrimer), the directed-capture prompts
 * (generatePrimerPrompt / generateDirectedPrompt), the same chips and escape
 * options (SENSE_CHIPS / SenseQuestionsStep sections), the same sense bundle
 * (buildSenseBundle), and the same analyze-video-combined backend through
 * the existing bundle submission path (submitSymptomBundle).
 *
 * Capture still happens on the phone: the lens guides the recording and
 * shows the result. The bundle is what crosses to the backend from here;
 * attaching the phone-recorded video file across devices is the DAT
 * companion-app spike, out of scope for this prototype.
 *
 * One idea per screen. Brand appears only as a small header on the primer
 * and result screens (Gerrod, Nov 29, 2026: value first — the placement
 * costs the wearer nothing; the four choices and the urgency stay dominant).
 */

type FlowPath = 'video-first' | 'bundle-first' | 'fallback';

type Stage =
  | 'primer'
  | 'guide'
  | 'record'
  | 'question'
  | 'timing'
  | 'videoChoice'
  | 'sending'
  | 'result'
  | 'error';

interface QuestionSection {
  sense: SenseType;
  heading: string;
  escapeChip?: string;
  required?: boolean;
}

const PRIMER_CARDS: { sense: SenseType; label: string; hint: string }[] = [
  { sense: 'HEAR', label: 'I hear something', hint: 'A noise, rattle, squeal, or knock' },
  { sense: 'SEE', label: 'I see something', hint: 'A leak, smoke, damage, or a warning light' },
  { sense: 'FEEL', label: 'It feels different', hint: 'Vibration, pulling, or a soft brake pedal' },
  { sense: 'SMELL', label: 'Something smells', hint: 'Sweet, burning, fuel, or another odor' },
];

/**
 * Directed-capture steps for the video-first primer paths, split from the
 * phone flow's generatePrimerPrompt text into one idea per screen.
 */
function guideStepsFor(sense: SenseType): string[] {
  switch (sense) {
    case 'HEAR':
      return [
        'On your phone, start a video recording.',
        'Hold the phone near where the noise is loudest.',
        'Record about 10 seconds while the sound is happening.',
      ];
    case 'SEE':
      return [
        'On your phone, start a video recording.',
        'Point the camera at what you see.',
        'Hold steady for about 10 seconds.',
      ];
    case 'FEEL':
      return [
        'Only record while parked, or with the phone mounted on the dash before you drive.',
        'Never hold your phone while driving.',
        'If you can record safely, capture about 10 seconds at the speed where you feel it.',
      ];
    case 'SMELL':
      return [
        'On your phone, start a video recording.',
        'Point the camera at a leak, smoke, or a warning light.',
        'Hold steady for about 10 seconds. Under the hood: engine off and cool first.',
      ];
  }
}

/** Question sections per path — the same sections the phone flow builds. */
function sectionsFor(path: FlowPath, primer: SenseType | null): QuestionSection[] {
  if (path === 'video-first' && primer) {
    return [
      { sense: 'SMELL', heading: 'Any smell?', escapeChip: 'No unusual smell' },
      { sense: 'FEEL', heading: 'How does it feel?', escapeChip: 'Feels normal' },
      {
        sense: primer,
        heading:
          primer === 'HEAR'
            ? 'Anything to add about the sound?'
            : 'Anything to add about what you saw?',
      },
    ];
  }
  if (path === 'bundle-first' && primer === 'SMELL') {
    return [
      { sense: 'SMELL', heading: 'What does it smell like?', required: true },
      { sense: 'FEEL', heading: 'How does it feel?', escapeChip: 'Feels normal' },
    ];
  }
  if (path === 'bundle-first' && primer === 'FEEL') {
    return [
      { sense: 'FEEL', heading: 'How does it feel?', required: true },
      { sense: 'SMELL', heading: 'Any smell?', escapeChip: 'No unusual smell' },
    ];
  }
  // Fallback (questions instead of recording): every sense, as in
  // SenseIntakeFlow. Conditions/locations chip groups are a documented
  // prototype simplification — the bundle still builds with timing only.
  return [
    { sense: 'SEE', heading: 'What do you see?' },
    { sense: 'HEAR', heading: 'What do you hear?' },
    { sense: 'SMELL', heading: 'Any smell?' },
    { sense: 'FEEL', heading: 'How does it feel?' },
  ];
}

const URGENCY_LABEL: Record<number, string> = {
  1: 'Looks safe to drive — schedule a shop visit soon.',
  2: 'Get it checked this week.',
  3: "Don't drive it.",
};

/** Split the assessment into short pages — no scrolling walls of text. */
function paginateAssessment(text: string): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["']?|\S[^.!?]*$/g) ?? [text];
  const pages: string[] = [];
  let current = '';
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (current && (current + ' ' + sentence).length > 200) {
      pages.push(current);
      current = sentence;
    } else {
      current = current ? current + ' ' + sentence : sentence;
    }
  }
  if (current) pages.push(current);
  return pages.length > 0 ? pages : [text];
}

function BrandHeader() {
  return (
    <div className="gl-brand" aria-hidden="true">
      <img src={markUrl} alt="" className="gl-brand-mark" />
      <span className="gl-brand-word">Wrenchli</span>
    </div>
  );
}

export function GlassesFlow() {
  const [stage, setStage] = useState<Stage>('primer');
  const [path, setPath] = useState<FlowPath>('fallback');
  const [primer, setPrimer] = useState<SenseType | null>(null);
  const [guideSteps, setGuideSteps] = useState<string[]>([]);
  const [guideIndex, setGuideIndex] = useState(0);
  const [sections, setSections] = useState<QuestionSection[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selected, setSelected] = useState<Record<SenseType, string[]>>({
    SEE: [],
    HEAR: [],
    SMELL: [],
    FEEL: [],
  });
  const [timing, setTiming] = useState<string[]>([]);
  const [result, setResult] = useState<SymptomAnalysisResponse | null>(null);
  const [resultPage, setResultPage] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setStage('primer');
    setPath('fallback');
    setPrimer(null);
    setGuideSteps([]);
    setGuideIndex(0);
    setSections([]);
    setQuestionIndex(0);
    setSelected({ SEE: [], HEAR: [], SMELL: [], FEEL: [] });
    setTiming([]);
    setResult(null);
    setResultPage(0);
    setError(null);
  };

  const buildBundle = () => {
    const observations: SenseObservation[] = SENSE_ORDER.map((sense) => ({
      sense,
      descriptors: selected[sense],
    }));
    return buildSenseBundle(observations, timing as TimingDescriptor[], [], []);
  };

  const submit = async () => {
    setStage('sending');
    try {
      const analysis = await submitSymptomBundle(buildBundle());
      setResult(analysis);
      setResultPage(0);
      setStage('result');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Something went wrong. Please try again.'
      );
      setStage('error');
    }
  };

  const startGuide = (steps: string[]) => {
    setGuideSteps(steps);
    setGuideIndex(0);
    setStage('guide');
  };

  const handlePrimerSelect = (sense: SenseType) => {
    setPrimer(sense);
    if (sense === 'HEAR' || sense === 'SEE') {
      setPath('video-first');
      setSections(sectionsFor('video-first', sense));
      startGuide(guideStepsFor(sense));
    } else {
      setPath('bundle-first');
      setSections(sectionsFor('bundle-first', sense));
      setQuestionIndex(0);
      setStage('question');
    }
  };

  const handleFallback = () => {
    setPath('fallback');
    setPrimer(null);
    setSections(sectionsFor('fallback', null));
    setQuestionIndex(0);
    setStage('question');
  };

  /** After the guide's last step: the record screen. After recording:
   *  video-first goes on to the questions; the other paths submit. */
  const handleRecorded = () => {
    if (path === 'video-first') {
      setQuestionIndex(0);
      setStage('question');
    } else {
      void submit();
    }
  };

  const toggleChip = (sense: SenseType, value: string, escapeChip?: string) => {
    setSelected((prev) => {
      const current = prev[sense];
      let next: string[];
      if (escapeChip && value === escapeChip) {
        next = current.includes(value) ? [] : [value];
      } else {
        const withoutEscape = escapeChip
          ? current.filter((c) => c !== escapeChip)
          : current;
        next = withoutEscape.includes(value)
          ? withoutEscape.filter((c) => c !== value)
          : [...withoutEscape, value];
      }
      return { ...prev, [sense]: next };
    });
  };

  const toggleTiming = (value: string) => {
    setTiming((prev) =>
      prev.includes(value) ? prev.filter((t) => t !== value) : [...prev, value]
    );
  };

  const handleQuestionNext = () => {
    if (questionIndex < sections.length - 1) {
      setQuestionIndex(questionIndex + 1);
    } else {
      setStage('timing');
    }
  };

  const handleTimingNext = () => {
    if (path === 'bundle-first') {
      setStage('videoChoice');
    } else if (path === 'fallback') {
      startGuide([
        'On your phone, start a video recording.',
        generateDirectedPrompt(buildBundle()),
      ]);
    } else {
      void submit();
    }
  };

  const renderStage = () => {
    switch (stage) {
      case 'primer':
        return (
          <>
            <BrandHeader />
            <div className="gl-body gl-body-primer">
              <h1 className="gl-title">What's going on?</h1>
              {PRIMER_CARDS.map((card) => (
                <button
                  key={card.sense}
                  type="button"
                  className="gl-choice"
                  onClick={() => handlePrimerSelect(card.sense)}
                >
                  <span className="gl-choice-label">{card.label}</span>
                  <span className="gl-choice-hint">{card.hint}</span>
                </button>
              ))}
            </div>
            <div className="gl-actions">
              <button
                type="button"
                className="gl-btn gl-btn-secondary"
                onClick={handleFallback}
              >
                Can't record it? Answer questions instead
              </button>
            </div>
          </>
        );

      case 'guide':
        return (
          <>
            <div className="gl-body">
              <h1 className="gl-title">Let's capture what's happening</h1>
              <p className="gl-text">{guideSteps[guideIndex]}</p>
            </div>
            <div className="gl-stepdots">
              Step {guideIndex + 1} of {guideSteps.length}
            </div>
            <div className="gl-actions">
              {guideIndex < guideSteps.length - 1 ? (
                <button
                  type="button"
                  className="gl-btn"
                  onClick={() => setGuideIndex(guideIndex + 1)}
                >
                  Next
                </button>
              ) : (
                <button
                  type="button"
                  className="gl-btn"
                  onClick={() => setStage('record')}
                >
                  I'm ready to record
                </button>
              )}
            </div>
          </>
        );

      case 'record':
        return (
          <>
            <div className="gl-body">
              <h1 className="gl-title">Record on your phone</h1>
              <p className="gl-text">
                Your phone captures the video and sound together. The lens
                guides you.
              </p>
              <div className="gl-safety">
                <p>
                  Record only while parked, or with the phone mounted before
                  you drive. Never hold your phone while driving.
                </p>
              </div>
            </div>
            <div className="gl-actions">
              <button
                type="button"
                className="gl-btn gl-btn-secondary"
                onClick={handleRecorded}
              >
                Skip video
              </button>
              <button type="button" className="gl-btn" onClick={handleRecorded}>
                I've recorded it
              </button>
            </div>
          </>
        );

      case 'question': {
        const section = sections[questionIndex];
        if (!section) return null;
        const options = [
          ...SENSE_CHIPS[section.sense],
          ...(section.escapeChip ? [section.escapeChip] : []),
        ];
        const canContinue =
          !section.required || selected[section.sense].length > 0;
        const isLast = questionIndex === sections.length - 1;
        return (
          <>
            <div className="gl-body gl-body-scroll">
              <h1 className="gl-title">{section.heading}</h1>
              {options.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="gl-chip"
                  aria-pressed={selected[section.sense].includes(option)}
                  onClick={() => toggleChip(section.sense, option, section.escapeChip)}
                >
                  {option}
                </button>
              ))}
            </div>
            <div className="gl-stepdots">
              Question {questionIndex + 1} of {sections.length}
            </div>
            <div className="gl-actions">
              <button
                type="button"
                className="gl-btn"
                disabled={!canContinue}
                onClick={handleQuestionNext}
              >
                {isLast && path !== 'video-first' ? 'Continue' : 'Next'}
              </button>
            </div>
          </>
        );
      }

      case 'timing':
        return (
          <>
            <div className="gl-body gl-body-scroll">
              <h1 className="gl-title">When did you notice it?</h1>
              {TIMING_CHIPS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="gl-chip"
                  aria-pressed={timing.includes(option)}
                  onClick={() => toggleTiming(option)}
                >
                  {option}
                </button>
              ))}
            </div>
            <div className="gl-actions">
              <button type="button" className="gl-btn" onClick={handleTimingNext}>
                {path === 'video-first' ? 'Get my assessment' : 'Continue'}
              </button>
            </div>
          </>
        );

      case 'videoChoice':
        return (
          <>
            <div className="gl-body">
              <h1 className="gl-title">Add a video?</h1>
              <p className="gl-text">
                Optional. A short video can show a leak, smoke, or a warning
                light.
              </p>
            </div>
            <div className="gl-actions">
              <button
                type="button"
                className="gl-btn gl-btn-secondary"
                onClick={() => void submit()}
              >
                Get my assessment
              </button>
              <button
                type="button"
                className="gl-btn"
                onClick={() => primer && startGuide(guideStepsFor(primer))}
              >
                Add a video
              </button>
            </div>
          </>
        );

      case 'sending':
        return (
          <div className="gl-body gl-center">
            <div className="gl-spinner" aria-hidden="true" />
            <h1 className="gl-title">Analyzing your report</h1>
            <p className="gl-small">
              Putting your observations together — this may take a moment…
            </p>
          </div>
        );

      case 'result': {
        if (!result) return null;
        const assessmentPages = paginateAssessment(result.preliminaryAssessment);
        const totalPages = assessmentPages.length + 2; // urgency + assessment + summary
        const isLastPage = resultPage === totalPages - 1;
        return (
          <>
            <BrandHeader />
            <div className="gl-body">
              {resultPage === 0 && (
                <>
                  <div className={`gl-urgency gl-urgency-${result.urgency}`}>
                    <p className="gl-urgency-label">{URGENCY_LABEL[result.urgency]}</p>
                  </div>
                  {result.urgency === 3 && (
                    <p className="gl-text">
                      Consider having your vehicle towed to a shop rather than
                      driving it.
                    </p>
                  )}
                  {result.urgency !== 3 && result.urgencyReason && (
                    <p className="gl-text">{result.urgencyReason}</p>
                  )}
                  {result.urgency === 3 && result.urgencyReason && (
                    <p className="gl-small" style={{ marginTop: 12 }}>
                      {result.urgencyReason}
                    </p>
                  )}
                </>
              )}
              {resultPage >= 1 && resultPage <= assessmentPages.length && (
                <>
                  <h1 className="gl-title">Preliminary assessment</h1>
                  <p className="gl-text">{assessmentPages[resultPage - 1]}</p>
                </>
              )}
              {isLastPage && (
                <>
                  <h1 className="gl-title">Summary ready to send to a shop</h1>
                  <p className="gl-text">{result.shopLanguageSummary}</p>
                </>
              )}
            </div>
            <div className="gl-stepdots">
              {resultPage + 1} of {totalPages}
            </div>
            <div className="gl-actions">
              {isLastPage ? (
                <button type="button" className="gl-btn" onClick={reset}>
                  Done
                </button>
              ) : (
                <button
                  type="button"
                  className="gl-btn"
                  onClick={() => setResultPage(resultPage + 1)}
                >
                  Next
                </button>
              )}
            </div>
          </>
        );
      }

      case 'error':
        return (
          <>
            <div className="gl-body gl-center">
              <h1 className="gl-title">Something went wrong</h1>
              <p className="gl-small">{error}</p>
            </div>
            <div className="gl-actions">
              <button
                type="button"
                className="gl-btn gl-btn-secondary"
                onClick={reset}
              >
                Start over
              </button>
              <button type="button" className="gl-btn" onClick={() => void submit()}>
                Try again
              </button>
            </div>
          </>
        );

      default:
        return null;
    }
  };

  return (
    <div className="gl-viewport">
      <div className="gl-stage">{renderStage()}</div>
    </div>
  );
}
