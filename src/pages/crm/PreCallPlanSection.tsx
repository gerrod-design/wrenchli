import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  fetchPreCallPlan,
  fetchRecommendationLog,
  savePreCallPlan,
} from "@/lib/crm/api";
import { LIFECYCLE_STEPS } from "@/lib/crm/types";
import type { LifecycleStep, Pursuit, Shop } from "@/lib/crm/types";

type SavedPlan = NonNullable<
  Awaited<ReturnType<typeof fetchPreCallPlan>>
>;
type RecommendationSeed = Awaited<
  ReturnType<typeof fetchRecommendationLog>
>[number];

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function formatLifecycleStep(step: string) {
  const label = step.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function PreCallPlanSection({
  shop,
  pursuit,
  canWrite,
  setError,
}: {
  shop: Shop;
  pursuit: Pursuit;
  canWrite: boolean;
  setError: (s: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [plan, setPlan] = useState<SavedPlan | null>(null);
  const [seed, setSeed] = useState<RecommendationSeed | null>(null);
  const [recommendedStep, setRecommendedStep] = useState("");
  const [rationale, setRationale] = useState("");
  const [cheapest, setCheapest] = useState("");
  const [whatWouldChange, setWhatWouldChange] = useState("");
  const [savedVisible, setSavedVisible] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);

      try {
        const [savedPlan, recommendationLog] = await Promise.all([
          fetchPreCallPlan(pursuit.id),
          fetchRecommendationLog(),
        ]);

        if (!active) return;

        setPlan(savedPlan ?? null);

        if (savedPlan) {
          setRecommendedStep(savedPlan.recommended_step ?? "");
          setRationale(savedPlan.rationale ?? "");
          setCheapest(savedPlan.cheapest_next_observation ?? "");
          setWhatWouldChange(savedPlan.what_would_change ?? "");
        }

        const latestForShop =
          recommendationLog.find((entry) => entry.shop_id === shop.id) ?? null;
        setSeed(latestForShop);
      } catch (error) {
        if (active) {
          setError(
            errorMessage(error, "Failed to load the pre-call plan.")
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [pursuit.id, shop.id, setError]);

  function generateFromSeed() {
    if (!seed) return;

    setRecommendedStep(seed.recommended_step ?? "");
    setRationale(seed.rationale ?? "");
    setCheapest("");
    setWhatWouldChange("");
    setSavedVisible(false);
  }

  async function handleSave() {
    setSaving(true);
    setSavedVisible(false);

    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }

    try {
      const savedPlan = await savePreCallPlan({
        pursuit_id: pursuit.id,
        shop_id: shop.id,
        recommended_step: recommendedStep
          ? (recommendedStep as LifecycleStep)
          : null,
        rationale: rationale || null,
        cheapest_next_observation: cheapest || null,
        what_would_change: whatWouldChange || null,
      });

      setPlan(savedPlan);
      setSavedVisible(true);
      savedTimerRef.current = setTimeout(() => {
        setSavedVisible(false);
        savedTimerRef.current = null;
      }, 2000);
    } catch (error) {
      setError(errorMessage(error, "Failed to save the pre-call plan."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pre-call plan</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          The plan for the next conversation with this shop, generated from
          brief evidence and edited by hand. It is shown in the weekly brief
          queue.
        </p>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading the pre-call plan...</span>
          </div>
        ) : (
          <>
            {canWrite && !plan && !seed ? (
              <p className="text-sm text-muted-foreground">
                No plan saved yet. Generate one from the brief or write it
                directly.
              </p>
            ) : null}

            {canWrite && seed && !plan ? (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={generateFromSeed}
                >
                  Generate from latest brief recommendation
                </Button>
              </div>
            ) : null}

            <div className="space-y-1">
              <Label htmlFor="pre-call-recommended-step">
                Recommended next step
              </Label>
              <select
                id="pre-call-recommended-step"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={recommendedStep}
                onChange={(event) => setRecommendedStep(event.target.value)}
                disabled={!canWrite}
              >
                <option value="">Not set</option>
                {LIFECYCLE_STEPS.map((step) => (
                  <option key={step} value={step}>
                    {formatLifecycleStep(step)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="pre-call-rationale">
                Why this step, why now
              </Label>
              <textarea
                id="pre-call-rationale"
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
                disabled={!canWrite}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="pre-call-cheapest">
                Cheapest next observation
              </Label>
              <textarea
                id="pre-call-cheapest"
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={cheapest}
                onChange={(event) => setCheapest(event.target.value)}
                disabled={!canWrite}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="pre-call-what-would-change">
                What would change this call
              </Label>
              <textarea
                id="pre-call-what-would-change"
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={whatWouldChange}
                onChange={(event) => setWhatWouldChange(event.target.value)}
                disabled={!canWrite}
              />
            </div>

            {canWrite ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleSave()}
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save"}
                </Button>
                {savedVisible ? (
                  <span
                    className="text-sm text-muted-foreground"
                    aria-live="polite"
                  >
                    Saved.
                  </span>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
