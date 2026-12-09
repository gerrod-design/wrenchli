import { useState, useEffect, useRef } from "react";
import { MessageCircle, AlertTriangle, ArrowLeft } from "lucide-react";
import VehicleStep from "./steps/VehicleStep";
import SymptomStep from "./steps/SymptomStep";
import DiagnosisStep from "./steps/DiagnosisStep";
import RecommendationStep from "./steps/RecommendationStep";
import { logFunnelEvent, flushPendingFunnelEvents } from "@/lib/funnelTracking";
import { trackPlausibleEvent } from "@/lib/analytics";
import { buildSnapshotFromWizard, createAssessmentHandoff, setPendingHandoff } from "@/lib/handoff";
import { resolveStampVehicleId } from "@/lib/handoffLink";
import { useSearchParams } from "react-router-dom";
import type { HandoffRef } from "@/lib/handoff";

export type WizardStep = "vehicle" | "symptoms" | "diagnosing" | "recommendation";

export interface VehicleData {
  year: number;
  make: string;
  model: string;
  mileage: number;
  trim?: string;
  vin?: string;
}

export interface SymptomData {
  primary_symptom: string;
  symptom_location?: string;
  when_it_happens?: string;
  severity?: "minor" | "moderate" | "urgent" | "do_not_drive";
  warning_lights?: string[];
  /** Brief 5: OBD codes the owner already has (scanner / parts store), format-validated in the symptom step. */
  codes?: string[];
  raw_description?: string;
}

export interface PossibleCause {
  name: string;
  probability: number;
  // R-68 book-only pricing: cost fields are null when the cause matched no
  // price-book entry (price_status "not_in_book"); renderers then show the
  // honest no-price state instead of a figure.
  estimated_cost_low: number | null;
  estimated_cost_high: number | null;
  diy_parts_cost_low: number | null;
  diy_parts_cost_high: number | null;
  diy_time: string | null;
  shop_parts_cost_low: number | null;
  shop_parts_cost_high: number | null;
  shop_labor_cost_low: number | null;
  shop_labor_cost_high: number | null;
  shop_time: string;
  diy_difficulty: "easy" | "moderate" | "professional_only";
  notes?: string;
  rate_source?: string | null;
  price_status?: "book" | "not_in_book";
}

export interface DiagnosisResult {
  diagnosis_id: string;
  confidence: "low" | "medium" | "high";
  urgency: "monitor" | "schedule" | "soon" | "immediate";
  explanation: string;
  possible_causes: PossibleCause[];
}

export interface RecommendationResult {
  recommendation_id: string;
  action: string;
  next_steps: string[];
  questions_to_ask_mechanic: string[];
  parts_likely_needed: string[];
  diy_steps_by_part: { part_name: string; steps: string[] }[];
}

export default function DiagnosticWizard() {
  const [step, setStep] = useState<WizardStep>("vehicle");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<VehicleData | null>(null);
  const [symptoms, setSymptoms] = useState<SymptomData | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnosisResult | null>(null);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  // Continuity Phase 1: server-side snapshot of this completed assessment.
  // The bridge offers continuity ONLY when the snapshot write succeeded
  // (spec SS1.1) — a null ref leaves the bridge exactly as it was.
  const [handoffRef, setHandoffRef] = useState<HandoffRef | null>(null);
  const handoffAttemptedRef = useRef<string | null>(null);

  // R-70: a Garage card launch carries the vehicle id + its YMM; guests and direct visits have no launch identity
  const [searchParams] = useSearchParams();
  const launchRef = useRef<{ userVehicleId: string; year: number; make: string; model: string } | null>(null);
  const launchCapturedRef = useRef(false);
  if (!launchCapturedRef.current) {
    launchCapturedRef.current = true;
    const userVehicleId = searchParams.get("vehicleId");
    const yearParam = searchParams.get("year");
    const make = searchParams.get("make");
    const model = searchParams.get("model");
    const year = yearParam ? parseInt(yearParam, 10) : NaN;
    launchRef.current =
      userVehicleId && Number.isFinite(year) && make && model
        ? { userVehicleId, year, make, model }
        : null;
  }

  useEffect(() => {
    if (step !== "recommendation" || !vehicle || !symptoms || !diagnosis) return;
    const key = sessionId ?? diagnosis.diagnosis_id ?? "anon";
    if (handoffAttemptedRef.current === key) return;
    handoffAttemptedRef.current = key;
    let cancelled = false;
    void createAssessmentHandoff(
      buildSnapshotFromWizard({
        vehicle,
        symptoms: symptoms as unknown as Record<string, unknown>,
        assessment: diagnosis,
      }),
      diagnosis.diagnosis_id,
      resolveStampVehicleId(launchRef.current, vehicle) ?? undefined,
    ).then((ref) => {
      if (!cancelled) setHandoffRef(ref);
    });
    return () => {
      cancelled = true;
    };
  }, [step, vehicle, symptoms, diagnosis, sessionId]);
  const [validationMessage, setValidationMessage] = useState<string | null>(null);

  const stepIndex = ["vehicle", "symptoms", "diagnosing", "recommendation"].indexOf(step);

  const STEP_MAP: Record<WizardStep, { number: number; name: string }> = {
    vehicle: { number: 1, name: "vehicle_entry" },
    symptoms: { number: 2, name: "symptom_entry" },
    diagnosing: { number: 3, name: "assessment_generating" },
    recommendation: { number: 5, name: "recommendation_shown" },
  };

  // Track step changes
  const prevStep = useRef<WizardStep | null>(null);
  useEffect(() => {
    if (prevStep.current === step) return;
    prevStep.current = step;

    const info = STEP_MAP[step];
    if (!info) return;

    logFunnelEvent(sessionId, info.number, info.name);

    // When diagnosing starts, also log step 4 when diagnosis arrives
    // (handled below via diagnosis effect)
  }, [step, sessionId]);

  // The assessment starts when the vehicle step is submitted and the session is
  // created; the start event fires exactly once per session.
  const startedSessionRef = useRef<string | null>(null);

  // Track step 4 when diagnosis result is set
  const diagnosisLogged = useRef(false);
  useEffect(() => {
    if (diagnosis && !diagnosisLogged.current) {
      diagnosisLogged.current = true;
      logFunnelEvent(sessionId, 4, "results_shown");
      // Funnel event of record: the assessment completed (results shown).
      // Only the vehicle make goes to Plausible — never symptoms or the VIN.
      trackPlausibleEvent(
        "assessment_completed",
        vehicle?.make ? { vehicle_make: vehicle.make } : undefined
      );
    }
  }, [diagnosis, sessionId, vehicle]);

  // Flush pending events once sessionId is available
  useEffect(() => {
    if (sessionId) {
      flushPendingFunnelEvents(sessionId);
    }
  }, [sessionId]);

  return (
    <div className="relative rounded-xl overflow-hidden" style={{ background: "#1A1D27", border: "1px solid #2A2D37", WebkitTransform: "translate3d(0,0,0)" }}>
      {/* Step indicator */}
      <div className="flex border-b" style={{ borderColor: "#2A2D37" }}>
        {["Vehicle", "Symptoms", "Assessment", "Plan"].map((label, i) => (
          <div
            key={label}
            className="flex-1 text-center py-3 text-xs font-mono transition-colors"
            style={{
              background: i <= stepIndex ? "#E07B3915" : "transparent",
              color: i <= stepIndex ? "#E07B39" : "#4B5563",
              borderBottom: i === stepIndex ? "2px solid #E07B39" : "2px solid transparent",
            }}
          >
            {i + 1}. {label}
          </div>
        ))}
      </div>

      <div className="p-5">
        {step === "vehicle" && (
          <VehicleStep
            onNext={(v, sid) => {
              if (startedSessionRef.current !== sid) {
                trackPlausibleEvent("assessment_started");
                startedSessionRef.current = sid;
              }
              setVehicle(v);
              setSessionId(sid);
              setStep("symptoms");
            }}
          />
        )}
        {step === "symptoms" && vehicle && sessionId && (
          <SymptomStep
            vehicle={vehicle}
            sessionId={sessionId}
            onNext={(s, d) => {
              setSymptoms(s);
              setDiagnosis(d);
              setValidationMessage(null);
              setStep("diagnosing");
            }}
            onVehicleInvalid={(msg) => {
              setValidationMessage(msg);
              setStep("symptoms");
            }}
            onBack={() => setStep("vehicle")}
          />
        )}
        {step === "symptoms" && validationMessage && (
          <div className="mt-4 rounded-lg p-4 space-y-3" style={{ background: "#F59E0B10", border: "1px solid #F59E0B40" }}>
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" style={{ color: "#F59E0B" }} />
              <p className="text-sm leading-relaxed" style={{ color: "#F5F5F5" }}>
                {validationMessage}
              </p>
            </div>
            <button
              onClick={() => {
                setValidationMessage(null);
                setStep("vehicle");
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
              style={{ background: "#E07B39", color: "#0F1117" }}
            >
              <ArrowLeft className="h-4 w-4" />
              Edit Vehicle Details
            </button>
          </div>
        )}
        {step === "diagnosing" && diagnosis && vehicle && sessionId && (
          <DiagnosisStep
            diagnosis={diagnosis}
            vehicle={vehicle}
            sessionId={sessionId}
            onNext={(r) => {
              setRecommendation(r);
              setStep("recommendation");
            }}
            onBack={() => setStep("symptoms")}
          />
        )}
        {step === "recommendation" && recommendation && diagnosis && vehicle && sessionId && (
          <RecommendationStep
            recommendation={recommendation}
            diagnosis={diagnosis}
            vehicle={vehicle}
            sessionId={sessionId}
            onRestart={() => {
              setStep("vehicle");
              setVehicle(null);
              setSymptoms(null);
              setDiagnosis(null);
              setRecommendation(null);
              setSessionId(null);
              setHandoffRef(null);
              handoffAttemptedRef.current = null;
            }}
          />
        )}
      </div>

      {/* Chat bridge */}
      <button
        onClick={() => {
          if (handoffRef) setPendingHandoff(handoffRef);
          const chatTrigger = document.querySelector<HTMLElement>('[data-chat-trigger]');
          if (chatTrigger) {
            chatTrigger.click();
          } else {
            // Chat is already open — scroll it into view
            const chatPanel = document.querySelector('[data-chat-panel]');
            if (chatPanel) chatPanel.scrollIntoView({ behavior: 'smooth' });
          }
        }}
        className="flex items-center justify-center gap-2 w-full py-3 rounded-b-xl text-sm font-medium transition-colors"
        style={{ background: "#141720", borderTop: "1px solid #2A2D37", color: "#9CA3AF" }}
        onMouseEnter={(e) => { e.currentTarget.style.color = "#E07B39"; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = "#9CA3AF"; }}
      >
        <MessageCircle className="h-4 w-4" />
        Prefer to talk it through? Chat with our advisor
      </button>
    </div>
  );
}
