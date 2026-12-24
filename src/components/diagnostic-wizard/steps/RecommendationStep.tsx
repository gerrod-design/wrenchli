import { useState, useEffect } from "react";
import { CheckCircle2, ChevronRight, RotateCcw, Wrench, Clock, ShoppingCart, AlertTriangle, MapPin } from "lucide-react";
import type { VehicleData, DiagnosisResult, RecommendationResult } from "../DiagnosticWizard";
import { showDIY } from "@/lib/diyVisibility";
import { NOT_IN_BOOK_MESSAGE } from "@/lib/priceBook";
import { buildAmazonSearchLink } from "@/data/adRecommendations";
import { trackAdClick } from "@/lib/adClickTracker";
import AffiliateDisclosure from "@/components/AffiliateDisclosure";
import DIYOutcomePrompt from "./DIYOutcomePrompt";
import ShareWithShopButton from "@/components/ShareWithShopButton";
import { useSessionMedia } from "@/hooks/useSessionMedia";
import SaveAssessmentPrompt from "@/components/diagnosis/SaveAssessmentPrompt";
import RecallEmailCapture from "@/components/diagnosis/RecallEmailCapture";
import AssessmentDisclaimer from "@/components/diagnosis/AssessmentDisclaimer";

interface Props {
  recommendation: RecommendationResult;
  diagnosis: DiagnosisResult;
  vehicle: VehicleData;
  sessionId: string;
  onRestart: () => void;
}

export default function RecommendationStep({ recommendation, diagnosis, vehicle, sessionId, onRestart }: Props) {
  // Symptom-video media captured for this session (P2-1): carried into the
  // referral package so the shop gets the recording, not just the text.
  const sessionMedia = useSessionMedia(sessionId);
  const diyEligible = showDIY(diagnosis.urgency, diagnosis.possible_causes);
  const topDIYCause = diyEligible
    ? diagnosis.possible_causes.find(
        (c) => c.diy_difficulty === "easy" || c.diy_difficulty === "moderate"
      )
    : null;

  const vehicleStr = `${vehicle.year} ${vehicle.make} ${vehicle.model}`;
  const timeEstimate = topDIYCause?.diy_time ?? null;
  const diyPartsWithSteps = recommendation.parts_likely_needed
    .map((part) => ({
      part,
      guide: recommendation.diy_steps_by_part?.find(
        (item) => item.part_name.trim().toLowerCase() === part.trim().toLowerCase()
      ),
    }))
    .filter((item) => item.guide && item.guide.steps.length > 0);

  // Check if outcome prompt should show (session older than 3 days)
  const [showOutcome, setShowOutcome] = useState(false);
  const [outcomeExists, setOutcomeExists] = useState(true);

  useEffect(() => {
    // We show the outcome prompt as a demo in design-preview;
    // in production this would check session.created_at and outcome_reports
    if (diyEligible && sessionId) {
      setShowOutcome(true);
      setOutcomeExists(false);
    }
  }, [diyEligible, sessionId]);

  const handlePartsClick = (partName: string, destination: string, url: string) => {
    trackAdClick({
      click_type: "diy_parts",
      item_title: partName,
      part_name: partName,
      destination,
      session_id: sessionId,
      vehicle_year: String(vehicle.year),
      vehicle_make: vehicle.make,
      vehicle_model: vehicle.model,
    });
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="text-xs font-mono mb-1" style={{ color: "#E07B39" }}>STEP 4 — YOUR PLAN</div>
        <h3 className="text-lg font-semibold" style={{ color: "#F5F5F5" }}>
          {vehicle.year} {vehicle.make} {vehicle.model}
        </h3>
      </div>

      {diyEligible && topDIYCause && (
        <div className="rounded-lg overflow-hidden" style={{ border: "1px solid #2A2D37" }}>
          <div className="px-4 py-2 text-xs font-mono" style={{ background: "#141720", color: "#E07B39" }}>DIY VS. SHOP</div>
          {/* R-68: cost fields are null on a price-book miss; show the honest state. */}
          {topDIYCause.estimated_cost_low == null || topDIYCause.estimated_cost_high == null ? (
            <p className="p-4 text-sm leading-relaxed" style={{ color: "#9CA3AF" }}>{NOT_IN_BOOK_MESSAGE}</p>
          ) : (
          <div className="grid grid-cols-2 divide-x" style={{ borderColor: "#2A2D37" }}>
            <div className="p-4 space-y-2">
              <p className="text-sm font-semibold" style={{ color: "#22C55E" }}>DIY</p>
              <p className="text-xs" style={{ color: "#9CA3AF" }}>Parts: <span style={{ color: "#F5F5F5" }}>{topDIYCause.diy_parts_cost_low != null && topDIYCause.diy_parts_cost_high != null ? `$${topDIYCause.diy_parts_cost_low}–$${topDIYCause.diy_parts_cost_high}` : "Not available"}</span></p>
              <p className="text-xs" style={{ color: "#9CA3AF" }}>Time: <span style={{ color: "#F5F5F5" }}>{topDIYCause.diy_time}</span></p>
            </div>
            <div className="p-4 space-y-2">
              <p className="text-sm font-semibold" style={{ color: "#E07B39" }}>SHOP</p>
              <p className="text-xs" style={{ color: "#9CA3AF" }}>Parts: <span style={{ color: "#F5F5F5" }}>${topDIYCause.shop_parts_cost_low}–${topDIYCause.shop_parts_cost_high}</span></p>
              <p className="text-xs" style={{ color: "#9CA3AF" }}>Labor: <span style={{ color: "#F5F5F5" }}>${topDIYCause.shop_labor_cost_low}–${topDIYCause.shop_labor_cost_high}</span></p>
              <p className="text-xs" style={{ color: "#9CA3AF" }}>Estimated total: <span style={{ color: "#F5F5F5" }}>${topDIYCause.estimated_cost_low}–${topDIYCause.estimated_cost_high}</span></p>
              <p className="text-xs" style={{ color: "#9CA3AF" }}>Time: <span style={{ color: "#F5F5F5" }}>{topDIYCause.shop_time}</span></p>
            </div>
          </div>
          )}
        </div>
      )}

      {/* Primary action */}
      <div className="rounded-lg p-4 flex items-start gap-3" style={{ background: "#E07B3915", border: "1px solid #E07B39" }}>
        <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0" style={{ color: "#E07B39" }} />
        <p className="text-sm font-medium" style={{ color: "#F5F5F5" }}>{recommendation.action}</p>
      </div>

      {/* Next steps */}
      <div className="rounded-lg p-4" style={{ background: "#0F1117", border: "1px solid #2A2D37" }}>
        <div className="text-xs font-mono mb-3" style={{ color: "#E07B39" }}>NEXT STEPS</div>
        <ol className="space-y-2">
          {recommendation.next_steps.map((step, i) => (
            <li key={i} className="flex items-start gap-2 text-sm" style={{ color: "#9CA3AF" }}>
              <span className="flex items-center justify-center h-5 w-5 rounded-full text-xs font-bold shrink-0 mt-0.5" style={{ background: "#E07B3920", color: "#E07B39" }}>
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>

      {/* Questions for mechanic */}
      {recommendation.questions_to_ask_mechanic.length > 0 && (
        <div className="rounded-lg p-4" style={{ background: "#0F1117", border: "1px solid #2A2D37" }}>
          <div className="text-xs font-mono mb-3" style={{ color: "#E07B39" }}>QUESTIONS FOR YOUR MECHANIC</div>
          <ul className="space-y-2">
            {recommendation.questions_to_ask_mechanic.map((q, i) => (
              <li key={i} className="flex items-start gap-2 text-sm" style={{ color: "#9CA3AF" }}>
                <ChevronRight className="h-4 w-4 mt-0.5 shrink-0" style={{ color: "#E07B39" }} />
                "{q}"
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Get This Fixed CTA — urgency-gated */}
      {(diagnosis.urgency === "immediate" || diagnosis.urgency === "soon") && (
        <div className="rounded-lg p-4 space-y-3" style={{ background: "#E07B3910", border: "1px solid #E07B39" }}>
          <h4 className="text-sm font-heading font-bold" style={{ color: "#F5F5F5" }}>
            Ready to get this fixed?
          </h4>
          <p className="text-xs leading-relaxed" style={{ color: "#9CA3AF" }}>
            Take your Wrenchli assessment to a qualified repair shop. You'll walk in knowing what's likely wrong and what it should cost — no sticker shock.
          </p>
          <a
            href="/find-shops"
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg text-sm font-bold transition-opacity hover:opacity-90"
            style={{ background: "#E07B39", color: "#0F1117" }}
          >
            <MapPin className="h-4 w-4" />
            Find a Shop Near Me
          </a>
        </div>
      )}
      {diagnosis.urgency === "schedule" && (
        <div className="rounded-lg p-3" style={{ background: "#0F1117", border: "1px solid #2A2D37" }}>
          <p className="text-xs leading-relaxed" style={{ color: "#9CA3AF" }}>
            When you're ready, bring your assessment to a qualified shop.{" "}
            <a href="/find-shops" className="underline font-medium" style={{ color: "#E07B39" }}>
              Find a Shop
            </a>
          </p>
        </div>
      )}

      {/* Send to a shop — Referral Lifecycle Phase 1 pilot control.
          Addressed, sequential send: the owner picks an ordered list of
          up to 3 shops; the package goes to one shop at a time. */}
      <ShareWithShopButton
        pilot
        sessionId={sessionId}
        diagnosisTitle={diagnosis.possible_causes[0]?.name ?? "Vehicle assessment"}
        diagnosisUrgency={diagnosis.urgency}
        diagnosisDetails={{
          explanation: diagnosis.explanation,
          confidence: diagnosis.confidence,
          possible_causes: diagnosis.possible_causes,
        }}
        vehicleYear={String(vehicle.year)}
        vehicleMake={vehicle.make}
        vehicleModel={vehicle.model}
        vehicleTrim={vehicle.trim ?? null}
        vin={vehicle.vin ?? null}
        estimatedCostLow={diagnosis.possible_causes[0]?.estimated_cost_low ?? null}
        estimatedCostHigh={diagnosis.possible_causes[0]?.estimated_cost_high ?? null}
        videoFrameUrls={sessionMedia?.framePaths}
        audioClipUrl={sessionMedia?.audioPath ?? undefined}
        videoPath={sessionMedia?.videoPath ?? undefined}
      />

      {/* Mobile inspection — Mobility Brief 2. Same assessment,
          sent to a mobile inspector instead of a shop. */}
      <ShareWithShopButton
        pilot
        mode="inspection"
        sessionId={sessionId}
        diagnosisTitle={diagnosis.possible_causes[0]?.name ?? "Vehicle assessment"}
        diagnosisUrgency={diagnosis.urgency}
        diagnosisDetails={{
          explanation: diagnosis.explanation,
          confidence: diagnosis.confidence,
          possible_causes: diagnosis.possible_causes,
        }}
        vehicleYear={String(vehicle.year)}
        vehicleMake={vehicle.make}
        vehicleModel={vehicle.model}
        vehicleTrim={vehicle.trim ?? null}
        vin={vehicle.vin ?? null}
        estimatedCostLow={diagnosis.possible_causes[0]?.estimated_cost_low ?? null}
        estimatedCostHigh={diagnosis.possible_causes[0]?.estimated_cost_high ?? null}
        videoFrameUrls={sessionMedia?.framePaths}
        audioClipUrl={sessionMedia?.audioPath ?? undefined}
        videoPath={sessionMedia?.videoPath ?? undefined}
      />

      {/* Parts needed */}
      {recommendation.parts_likely_needed.length > 0 && (
        <div className="rounded-lg p-4" style={{ background: "#0F1117", border: "1px solid #2A2D37" }}>
          <div className="text-xs font-mono mb-3" style={{ color: "#E07B39" }}>PARTS LIKELY NEEDED</div>
          <div className="flex flex-wrap gap-2">
            {recommendation.parts_likely_needed.map((part, i) => (
              <span key={i} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium" style={{ background: "#2A2D37", color: "#F5F5F5" }}>
                <Wrench className="h-3 w-3" style={{ color: "#E07B39" }} />
                {part}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* DIY Option Card — only when eligible */}
      {diyEligible && topDIYCause && (
        <div className="rounded-lg p-4 space-y-3" style={{ background: "#0F1117", border: "1px solid #22C55E40" }}>
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4" style={{ color: "#22C55E" }} />
            <div className="text-xs font-mono" style={{ color: "#22C55E" }}>DIY OPTION</div>
          </div>

          <div>
            <p className="text-sm font-medium" style={{ color: "#F5F5F5" }}>{topDIYCause.name}</p>
            {topDIYCause.notes && (
              <p className="text-xs mt-1" style={{ color: "#9CA3AF" }}>{topDIYCause.notes}</p>
            )}
          </div>

          {/* Difficulty badge + time estimate */}
          <div className="flex items-center gap-3">
            <span
              className="px-2 py-0.5 rounded text-xs font-bold"
              style={{
                background: topDIYCause.diy_difficulty === "easy" ? "#22C55E20" : "#F59E0B20",
                color: topDIYCause.diy_difficulty === "easy" ? "#22C55E" : "#F59E0B",
                border: `1px solid ${topDIYCause.diy_difficulty === "easy" ? "#22C55E40" : "#F59E0B40"}`,
              }}
            >
              {topDIYCause.diy_difficulty === "easy" ? "Easy" : "Moderate"}
            </span>
            {timeEstimate && (
              <span className="flex items-center gap-1 text-xs" style={{ color: "#9CA3AF" }}>
                <Clock className="h-3 w-3" />
                {timeEstimate}
              </span>
            )}
          </div>

          {/* Parts links */}
          {diyPartsWithSteps.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-mono" style={{ color: "#E07B39" }}>ORDER PARTS</p>
              {diyPartsWithSteps.map(({ part, guide }, i) => {
                const amazonUrl = buildAmazonSearchLink(part, vehicleStr);
                const rockautoUrl = `https://www.rockauto.com/en/catalog/${vehicle.make.toLowerCase()},${vehicle.model.toLowerCase()},${vehicle.year}`;
                return (
                  <div key={i} className="space-y-2 rounded p-2" style={{ background: "#141720" }}>
                    <div className="flex items-center gap-2 text-xs">
                      <ShoppingCart className="h-3 w-3 shrink-0" style={{ color: "#E07B39" }} />
                      <span style={{ color: "#F5F5F5" }}>{part}</span>
                      <button onClick={() => handlePartsClick(part, "amazon", amazonUrl)} className="underline ml-auto" style={{ color: "#F59E0B" }}>Amazon</button>
                      <button onClick={() => handlePartsClick(part, "rockauto", rockautoUrl)} className="underline" style={{ color: "#3B82F6" }}>RockAuto</button>
                    </div>
                    <ol className="space-y-1 pl-5 list-decimal text-[11px]" style={{ color: "#9CA3AF" }}>
                      {guide?.steps.map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}
                    </ol>
                  </div>
                );
              })}
            </div>
          )}

          <AffiliateDisclosure />

          {/* Safety disclaimer */}
          <div className="flex gap-2 pt-2" style={{ borderTop: "1px solid #2A2D3750" }}>
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" style={{ color: "#F59E0B" }} />
            <p className="text-[11px]" style={{ color: "#6B7280" }}>
              Wrenchli is not a licensed mechanic. This is informational only. If you are not confident performing this repair, take your vehicle to a qualified shop.
            </p>
          </div>
        </div>
      )}

      {/* Shop Transparency */}
      <div className="rounded-lg p-4" style={{ background: "#0F1117", border: "1px solid #2A2D37" }}>
        <h4 className="text-xs font-mono mb-2" style={{ color: "#E07B39" }}>ABOUT REFERRALS TO PARTNER SHOPS</h4>
        <p className="text-xs leading-relaxed" style={{ color: "#6B7280" }}>
          Wrenchli is now enrolling independent shops and dealership service departments nationally in a free referral pilot — free for each shop until it completes its first five referred repairs. Partner shops earn placement through verified repair outcomes, not paid placement.
        </p>
      </div>

      {/* DIY Outcome Capture */}
      {diyEligible && showOutcome && !outcomeExists && (
        <DIYOutcomePrompt sessionId={sessionId} />
      )}

      {/* Recall Email Capture — delayed prompt for guests */}
      <RecallEmailCapture
        vehicleYear={vehicle.year}
        vehicleMake={vehicle.make}
        vehicleModel={vehicle.model}
        sessionId={sessionId}
      />

      {/* Deferred Account Creation */}
      <SaveAssessmentPrompt />

      <AssessmentDisclaimer />

      {/* Restart */}
      <button
        onClick={onRestart}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-medium"
        style={{ background: "#0F1117", border: "1px solid #2A2D37", color: "#9CA3AF" }}
      >
        <RotateCcw className="h-4 w-4" />
        Start New Assessment
      </button>
    </div>

  );
}
