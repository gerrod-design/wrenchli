import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  createPrepNote,
  fetchPrepNotes,
  generatePrepBrief,
} from "@/lib/crm/api";
import {
  assemblePrepareRequest,
  validateBrief,
  type PrepareBrief,
  type PrepareCoverage,
} from "@/lib/crm/prepareBrief";
import type {
  CrmTask,
  PrepNote,
  Pursuit,
  Shop,
  ShopReviewSnapshot,
  Touch,
} from "@/lib/crm/types";

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function CoverageBlock({ coverage }: { coverage: PrepareCoverage }) {
  return (
    <div className="rounded-md border border-border p-3 space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Intel coverage, pulled {coverage.pulled_at}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {coverage.pulled.map((label) => (
          <Badge key={label} variant="secondary">
            Pulled: {label}
          </Badge>
        ))}
        {coverage.not_pulled.map((label) => (
          <Badge key={label} variant="outline">
            Not pulled: {label}
          </Badge>
        ))}
      </div>
    </div>
  );
}

function BriefView({ brief }: { brief: PrepareBrief }) {
  return (
    <div className="space-y-4">
      <div>
        <h4 className="text-sm font-medium">Snapshot</h4>
        <p className="text-sm mt-1 whitespace-pre-wrap">{brief.snapshot_summary}</p>
      </div>

      {brief.intel_used.length > 0 && (
        <div>
          <h4 className="text-sm font-medium">Intel used</h4>
          <ul className="mt-1 space-y-1">
            {brief.intel_used.map((item, i) => (
              <li key={i} className="text-sm">
                {item.headline}
                <span className="text-muted-foreground">
                  {" "}
                  ({item.source}, {item.date})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h4 className="text-sm font-medium">Likely pains, ranked</h4>
        <ol className="mt-1 space-y-2 list-decimal list-inside">
          {brief.likely_pains.map((p, i) => (
            <li key={i} className="text-sm">
              <span className="font-medium">{p.pain}</span>{" "}
              <Badge variant="outline" className="ml-1">
                confidence: {p.confidence}
              </Badge>
              <p className="text-muted-foreground mt-0.5">{p.evidence}</p>
            </li>
          ))}
        </ol>
      </div>

      <div>
        <h4 className="text-sm font-medium">Opening questions</h4>
        <ol className="mt-1 space-y-1 list-decimal list-inside">
          {brief.opening_questions.map((q, i) => (
            <li key={i} className="text-sm">
              {q}
            </li>
          ))}
        </ol>
      </div>

      <div>
        <h4 className="text-sm font-medium">Talk track</h4>
        <p className="text-sm mt-1 whitespace-pre-wrap">{brief.talk_track}</p>
      </div>

      <div>
        <h4 className="text-sm font-medium">Objection prep</h4>
        <ul className="mt-1 space-y-2">
          {brief.objection_prep.map((o, i) => (
            <li key={i} className="text-sm">
              <span className="font-medium">“{o.objection}”</span>
              <p className="text-muted-foreground mt-0.5">{o.response}</p>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h4 className="text-sm font-medium">The ask ladder for this call</h4>
        <ol className="mt-1 space-y-1 list-decimal list-inside">
          {brief.ask_ladder.map((step, i) => (
            <li key={i} className="text-sm">
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function PrepareSection({
  shop,
  pursuits,
  tasks,
  touches,
  reviewSnapshots,
  canWrite,
  setError,
}: {
  shop: Shop;
  pursuits: Pursuit[];
  tasks: CrmTask[];
  touches: Touch[];
  reviewSnapshots: ShopReviewSnapshot[];
  canWrite: boolean;
  setError: (s: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [notes, setNotes] = useState<PrepNote[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const rows = await fetchPrepNotes(shop.id);
        if (active) setNotes(rows);
      } catch (error) {
        if (active) {
          setError(errorMessage(error, "Failed to load saved prep briefs."));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [shop.id, setError]);

  const request = assemblePrepareRequest({
    shop,
    pursuits,
    tasks,
    touches,
    reviewSnapshots,
  });
  const activePursuit =
    pursuits.find((p) => p.status === "open") ?? pursuits[0] ?? null;

  async function handleGenerate() {
    setGenerating(true);
    try {
      const { brief, model } = await generatePrepBrief(request);
      const validation = validateBrief(brief);
      if (!validation.ok) {
        setError(
          `The generated brief failed its checks and was not saved: ${validation.errors.join("; ")}`,
        );
        return;
      }
      const saved = await createPrepNote({
        shop_id: shop.id,
        pursuit_id: activePursuit?.id ?? null,
        brief: (validation.brief ?? brief) as unknown as Record<string, unknown>,
        coverage: request.coverage as unknown as Record<string, unknown>,
        model,
      });
      setNotes((prev) => [saved, ...prev]);
    } catch (error) {
      setError(errorMessage(error, "Failed to build the prep brief."));
    } finally {
      setGenerating(false);
    }
  }

  const latest = notes[0] ?? null;
  const latestValidation = latest ? validateBrief(latest.brief) : null;
  const latestCoverage = (latest?.coverage ?? null) as unknown as PrepareCoverage | null;

  return (
    <Card id="crm-prepare">
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">Prepare: the thinking partner</CardTitle>
        {canWrite && (
          <Button
            type="button"
            size="sm"
            onClick={() => void handleGenerate()}
            disabled={generating}
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span className="ml-1.5">
              {generating ? "Building the brief..." : "Prepare: build the call brief"}
            </span>
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          A call-prep brief for this shop, built from the record and the
          segment intel library. Every brief states what intel was pulled and
          what was not. Drafts for your preparation only; nothing here sends
          anywhere.
        </p>

        <CoverageBlock coverage={request.coverage} />

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading saved briefs...</span>
          </div>
        ) : latest && latestValidation?.ok && latestValidation.brief ? (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Latest brief, {new Date(latest.created_at).toLocaleString()}
              {latest.model ? ` · model ${latest.model}` : ""}
            </p>
            <BriefView brief={latestValidation.brief} />
            {latestCoverage && <CoverageBlock coverage={latestCoverage} />}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No brief saved yet for this shop.
          </p>
        )}

        {notes.length > 1 && (
          <div className="space-y-2">
            <h4 className="text-sm font-medium">Earlier briefs</h4>
            {notes.slice(1).map((note) => {
              const v = validateBrief(note.brief);
              return (
                <details key={note.id} className="rounded-md border border-border p-3">
                  <summary className="text-sm cursor-pointer">
                    {new Date(note.created_at).toLocaleString()}
                    {note.model ? ` · ${note.model}` : ""}
                  </summary>
                  <div className="mt-3">
                    {v.ok && v.brief ? (
                      <BriefView brief={v.brief} />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        This saved brief no longer passes the current checks
                        and is not shown.
                      </p>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
