/*
 * ValuationScorecard.tsx
 * Module: Pulse CRM: Valuation Scorecard page
 * Access: Owner-only in the UI; enforced independently by RLS (crm.is_owner()).
 * Important: All goal figures are planning figures only.
 *   They are NOT a 409A valuation or a fair-market-value determination.
 *   Planning figures and 409A/FMV figures are never mixed here.
 */

import { useEffect, useMemo, useState } from "react";
import {
  fetchValuationGoals,
  fetchProofPoints,
  fetchStrategicPartners,
  updateProofPoint,
  updateValuationGoal,
  createStrategicPartner,
  updateStrategicPartner,
} from "@/lib/crm/api";
import type {
  ValuationGoal,
  ProofPoint,
  StrategicPartner,
} from "@/lib/crm/types";
import {
  goalKindLabel,
  proofStatusLabel,
  criticalityLabel,
  partnerCategoryLabel,
  partnerStatusLabel,
  groupProofPointsByGate,
  gateProgress,
  groupPartnersByCategory,
  formatMoney,
  linkedProofCount,
  goalBeyondProofHorizon,
  displayStatus,
  PARTNER_CATEGORY_LABELS,
  CRITICALITY_LABELS,
  PARTNER_STATUS_LABELS,
} from "@/lib/crm/scorecard";
import { useCrmAccess } from "./CrmGuard";
import { usePulseDataLoading } from "./CrmLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, ShieldAlert, Plus, Save } from "lucide-react";

const today = new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const selectClass =
  "h-9 rounded-md border border-input bg-background px-2 text-sm";
const textareaClass =
  "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm";

function OwnerOnly() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <Card className="max-w-md w-full">
        <CardHeader className="flex flex-row items-center gap-3">
          <ShieldAlert className="h-6 w-6 text-destructive" />
          <CardTitle>Owner only</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            The valuation scorecard is visible only to the Pulse owner.
            Operators and viewers do not see goals, proof points, or partner
            strategy.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Goals section
// ---------------------------------------------------------------------------

interface GoalRowProps {
  goal: ValuationGoal;
  points: ProofPoint[];
  onSaved: (updated: ValuationGoal) => void;
}

function GoalRow({ goal, points, onSaved }: GoalRowProps) {
  const [editing, setEditing] = useState(false);
  const [draftValue, setDraftValue] = useState(String(goal.target_value ?? ""));
  const [draftDate, setDraftDate] = useState(goal.target_date ?? "");
  const [draftNote, setDraftNote] = useState(goal.note ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const count = linkedProofCount(goal.id, points);
  const beyondHorizon = goalBeyondProofHorizon(goal, points);

  async function handleSave() {
    setSaving(true);
    setErr(null);
    try {
      const values = {
        target_value: draftValue !== "" ? Number(draftValue) : null,
        target_date: draftDate !== "" ? draftDate : null,
        note: draftNote !== "" ? draftNote : null,
      };
      await updateValuationGoal(goal.id, values);
      onSaved({ ...goal, ...values });
      setEditing(false);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border rounded-md p-3 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{goalKindLabel(goal.kind)}</Badge>
        <span className="font-medium text-sm">{goal.label}</span>
        {goal.target_value != null && (
          <span className="text-sm font-semibold">
            {formatMoney(goal.target_value)}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {goal.target_date ? goal.target_date : "No date set"}
        </span>
        {count > 0 && (
          <span className="text-xs text-muted-foreground">
            {count} linked proof {count === 1 ? "point" : "points"}
          </span>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={() => setEditing((v) => !v)}
        >
          {editing ? "Cancel" : "Edit"}
        </Button>
      </div>
      {goal.note && !editing && (
        <p className="text-xs text-muted-foreground">{goal.note}</p>
      )}
      {goal.kind === "exit_reference" && (
        <p className="text-xs text-amber-600 font-medium">Not a forecast.</p>
      )}
      {beyondHorizon && (
        <p className="text-xs text-muted-foreground italic">
          No proof points are scheduled beyond Dec 31, 2027 yet.
        </p>
      )}
      {editing && (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Target value</Label>
              <Input
                type="number"
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Target date</Label>
              <Input
                type="date"
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
                className="h-8 text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Note</Label>
            <textarea
              className={textareaClass}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              rows={2}
            />
          </div>
          {err && <p className="text-xs text-destructive">{err}</p>}
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 className="h-3 w-3 animate-spin mr-1" />
            ) : (
              <Save className="h-3 w-3 mr-1" />
            )}
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Proof points section
// ---------------------------------------------------------------------------

interface ProofPointRowProps {
  point: ProofPoint;
  onSaved: (updated: ProofPoint) => void;
}

function ProofPointRow({ point, onSaved }: ProofPointRowProps) {
  const [statusSaving, setStatusSaving] = useState(false);
  const [evidenceDraft, setEvidenceDraft] = useState(point.evidence ?? "");
  const [evidenceSaving, setEvidenceSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const derived = displayStatus(point, today);

  async function handleStatusChange(status: string) {
    setStatusSaving(true);
    setErr(null);
    try {
      const nextStatus = status as ProofPoint["status"];
      await updateProofPoint(point.id, { status: nextStatus });
      onSaved({
        ...point,
        status: nextStatus,
        status_updated_at: new Date().toISOString(),
        achieved_on:
          nextStatus === "met" && !point.achieved_on
            ? new Date().toISOString().slice(0, 10)
            : point.achieved_on,
      });
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Status save failed");
    } finally {
      setStatusSaving(false);
    }
  }

  async function handleEvidenceSave() {
    setEvidenceSaving(true);
    setErr(null);
    try {
      await updateProofPoint(point.id, { evidence: evidenceDraft });
      onSaved({ ...point, evidence: evidenceDraft });
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Evidence save failed");
    } finally {
      setEvidenceSaving(false);
    }
  }

  const statusBadgeLabel =
    derived === "overdue" ? "Overdue" : proofStatusLabel(point.status);

  const statusBadgeVariant =
    derived === "overdue" || derived === "missed"
      ? "destructive"
      : derived === "met"
      ? "default"
      : "secondary";

  return (
    <div className="border rounded-md p-3 space-y-1.5">
      <div className="flex flex-wrap items-start gap-2">
        <span className="font-medium text-sm flex-1 min-w-0">{point.label}</span>
        <Badge variant={statusBadgeVariant}>{statusBadgeLabel}</Badge>
      </div>
      {point.measure_label && (
        <p className="text-xs text-muted-foreground">
          {point.measure_label}: {point.actual_count ?? 0}
          {point.target_count != null ? ` of ${point.target_count}` : ""}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Label className="text-xs sr-only">Status</Label>
        <select
          className={selectClass}
          value={point.status}
          onChange={(e) => handleStatusChange(e.target.value)}
          disabled={statusSaving}
        >
          <option value="pending">Pending</option>
          <option value="at_risk">At risk</option>
          <option value="met">Met</option>
          <option value="missed">Missed</option>
        </select>
        {statusSaving && <Loader2 className="h-3 w-3 animate-spin" />}
      </div>
      {point.achieved_on && (
        <p className="text-xs text-muted-foreground">
          Achieved: {point.achieved_on}
        </p>
      )}
      <div className="flex gap-2 items-center">
        <Input
          value={evidenceDraft}
          onChange={(e) => setEvidenceDraft(e.target.value)}
          placeholder="Evidence link or note"
          className="h-7 text-xs flex-1"
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={handleEvidenceSave}
          disabled={evidenceSaving}
        >
          {evidenceSaving ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Save className="h-3 w-3" />
          )}
        </Button>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Partner row
// ---------------------------------------------------------------------------

interface PartnerRowProps {
  partner: StrategicPartner;
  goals: ValuationGoal[];
  points: ProofPoint[];
  onSaved: (updated: StrategicPartner) => void;
}

function PartnerRow({ partner, goals, points, onSaved }: PartnerRowProps) {
  const [editing, setEditing] = useState(false);
  const [d, setD] = useState({ ...partner });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const linkedGoal = goals.find((g) => g.id === partner.goal_id);
  const linkedPoint = points.find((p) => p.id === partner.proof_point_id);

  function update<K extends keyof StrategicPartner>(k: K, v: StrategicPartner[K]) {
    setD((prev) => ({ ...prev, [k]: v }));
  }

  async function handleSave() {
    setSaving(true);
    setErr(null);
    try {
      const values = {
        name: d.name,
        category: d.category,
        criticality: d.criticality,
        status: d.status,
        owner_label: d.owner_label,
        next_step: d.next_step,
        target_date: d.target_date,
        goal_id: d.goal_id,
        proof_point_id: d.proof_point_id,
        placeholder: d.placeholder,
        notes: d.notes,
      };
      await updateStrategicPartner(partner.id, values);
      onSaved({ ...partner, ...values });
      setEditing(false);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border rounded-md p-3 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">{partner.name}</span>
        <Badge variant="secondary">{criticalityLabel(partner.criticality)}</Badge>
        {partner.placeholder && (
          <Badge variant="outline">Placeholder</Badge>
        )}
        <span className="text-xs text-muted-foreground">
          {partnerStatusLabel(partner.status)}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={() => {
            setD({ ...partner });
            setEditing((v) => !v);
          }}
        >
          {editing ? "Cancel" : "Edit"}
        </Button>
      </div>
      {!editing && (
        <>
          {partner.owner_label && (
            <p className="text-xs text-muted-foreground">
              Owner: {partner.owner_label}
            </p>
          )}
          {partner.next_step && (
            <p className="text-xs text-muted-foreground">
              Next step: {partner.next_step}
            </p>
          )}
          {partner.target_date && (
            <p className="text-xs text-muted-foreground">
              Target: {partner.target_date}
            </p>
          )}
          {linkedGoal && (
            <p className="text-xs text-muted-foreground">
              Goal: {linkedGoal.label}
            </p>
          )}
          {linkedPoint && (
            <p className="text-xs text-muted-foreground">
              Proof point: {linkedPoint.label}
            </p>
          )}
        </>
      )}
      {editing && (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Name</Label>
              <Input
                value={d.name}
                onChange={(e) => update("name", e.target.value)}
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Category</Label>
              <select
                className={selectClass}
                value={d.category}
                onChange={(e) => update("category", e.target.value as StrategicPartner["category"])}
              >
                {Object.entries(PARTNER_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Criticality</Label>
              <select
                className={selectClass}
                value={d.criticality}
                onChange={(e) => update("criticality", e.target.value as StrategicPartner["criticality"])}
              >
                {Object.entries(CRITICALITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Status</Label>
              <select
                className={selectClass}
                value={d.status}
                onChange={(e) => update("status", e.target.value as StrategicPartner["status"])}
              >
                {Object.entries(PARTNER_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Owner label</Label>
              <Input
                value={d.owner_label ?? ""}
                onChange={(e) => update("owner_label", e.target.value || null)}
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Target date</Label>
              <Input
                type="date"
                value={d.target_date ?? ""}
                onChange={(e) => update("target_date", e.target.value || null)}
                className="h-8 text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Next step</Label>
            <Input
              value={d.next_step ?? ""}
              onChange={(e) => update("next_step", e.target.value || null)}
              className="h-8 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Linked goal</Label>
              <select
                className={selectClass}
                value={d.goal_id ?? ""}
                onChange={(e) => update("goal_id", e.target.value || null)}
              >
                <option value="">No linked goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>{g.label}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Linked proof point</Label>
              <select
                className={selectClass}
                value={d.proof_point_id ?? ""}
                onChange={(e) => update("proof_point_id", e.target.value || null)}
              >
                <option value="">No linked proof point</option>
                {points.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id={`placeholder-${partner.id}`}
              checked={d.placeholder ?? false}
              onChange={(e) => update("placeholder", e.target.checked)}
              className="h-4 w-4"
            />
            <Label htmlFor={`placeholder-${partner.id}`} className="text-xs">
              Placeholder (no specific firm identified yet)
            </Label>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Notes</Label>
            <textarea
              className={textareaClass}
              value={d.notes ?? ""}
              onChange={(e) => update("notes", e.target.value || null)}
              rows={2}
            />
          </div>
          {err && <p className="text-xs text-destructive">{err}</p>}
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? (
              <Loader2 className="h-3 w-3 animate-spin mr-1" />
            ) : (
              <Save className="h-3 w-3 mr-1" />
            )}
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add partner form
// ---------------------------------------------------------------------------

interface AddPartnerFormProps {
  onAdded: (partner: StrategicPartner) => void;
}

function AddPartnerForm({ onAdded }: AddPartnerFormProps) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(
    Object.keys(PARTNER_CATEGORY_LABELS)[0] ?? "investor"
  );
  const [criticality, setCriticality] = useState<string>(
    Object.keys(CRITICALITY_LABELS)[0] ?? "high"
  );
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleAdd() {
    if (!name.trim()) return;
    setAdding(true);
    setErr(null);
    try {
      const created = await createStrategicPartner({
        name: name.trim(),
        category: category as StrategicPartner["category"],
        criticality: criticality as StrategicPartner["criticality"],
      });
      onAdded(created);
      setName("");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Add failed");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="border rounded-md p-3 space-y-2 mt-4">
      <p className="text-sm font-medium">Add a partner</p>
      <div className="flex flex-wrap gap-2 items-end">
        <div className="space-y-1 flex-1 min-w-[140px]">
          <Label className="text-xs">Name</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Partner name"
            className="h-8 text-sm"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Category</Label>
          <select
            className={selectClass}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {Object.entries(PARTNER_CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Criticality</Label>
          <select
            className={selectClass}
            value={criticality}
            onChange={(e) => setCriticality(e.target.value)}
          >
            {Object.entries(CRITICALITY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <Button
          size="sm"
          onClick={handleAdd}
          disabled={adding || !name.trim()}
        >
          {adding ? (
            <Loader2 className="h-3 w-3 animate-spin mr-1" />
          ) : (
            <Plus className="h-3 w-3 mr-1" />
          )}
          Add
        </Button>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------

export default function ValuationScorecard() {
  const access = useCrmAccess();

  // Non-owner short-circuit — no data fetches below this
  if (access.role !== "owner") {
    return <OwnerOnly />;
  }

  return <ScorecardInner />;
}

function ScorecardInner() {
  const [goals, setGoals] = useState<ValuationGoal[]>([]);
  const [points, setPoints] = useState<ProofPoint[]>([]);
  const [partners, setPartners] = useState<StrategicPartner[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  usePulseDataLoading(loading);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFetchError(null);
    Promise.all([
      fetchValuationGoals(),
      fetchProofPoints(),
      fetchStrategicPartners(),
    ])
      .then(([g, p, s]) => {
        if (cancelled) return;
        setGoals(g);
        setPoints(p);
        setPartners(s);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setFetchError(e instanceof Error ? e.message : "Failed to load scorecard data");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  // Derived
  const currentGoal = useMemo(
    () => goals.find((g) => g.kind === "current") ?? null,
    [goals]
  );

  const sortedGoals = useMemo(
    () => [...goals].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
    [goals]
  );

  const gateGroups = useMemo(() => groupProofPointsByGate(points), [points]);
  const progressByGate = useMemo(
    () => new Map(gateProgress(points, today).map((row) => [row.dueDate, row])),
    [points]
  );
  const partnerGroups = useMemo(() => groupPartnersByCategory(partners), [partners]);

  function handleGoalSaved(updated: ValuationGoal) {
    setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
  }

  function handlePointSaved(updated: ProofPoint) {
    setPoints((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  function handlePartnerSaved(updated: StrategicPartner) {
    setPartners((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p))
    );
  }

  function handlePartnerAdded(partner: StrategicPartner) {
    setPartners((prev) => [...prev, partner]);
  }

  // Loading spinner
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Fetch error
  if (fetchError) {
    return (
      <div className="p-6">
        <p className="text-sm text-destructive font-medium">
          Error loading scorecard: {fetchError}
        </p>
      </div>
    );
  }

  // Empty state
  const isEmpty =
    goals.length === 0 && points.length === 0 && partners.length === 0;

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      {/* ------------------------------------------------------------------ */}
      {/* Header card                                                          */}
      {/* ------------------------------------------------------------------ */}
      <Card>
        <CardHeader>
          <CardTitle>Valuation scorecard</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {currentGoal && (
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-3xl font-bold">
                  {formatMoney(currentGoal.target_value)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {goalKindLabel(currentGoal.kind)}
                </span>
                {currentGoal.as_of && (
                  <span className="text-xs text-muted-foreground">
                    as of {currentGoal.as_of}
                  </span>
                )}
              </div>
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            Goal valuation for planning. These figures are not a 409A valuation
            or a fair-market-value determination, and the two are never mixed
            here.
          </p>
          <p className="text-sm font-medium bg-muted rounded-md px-3 py-2">
            Resource rule: every paid resource answers monthly which dated proof
            point it moved. If the answer is none, it is rescoped, paused, or
            cut.
          </p>
        </CardContent>
      </Card>

      {/* Empty state: the header above always renders, so the owner still
          sees the separation note and the resource rule; only the data
          sections below are replaced by this notice. */}
      {isEmpty && (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">
              No scorecard rows returned. If the scorecard migration has not
              been applied yet, this is expected; the module holds no data until
              it is.
            </p>
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Goals section                                                        */}
      {/* ------------------------------------------------------------------ */}
      {goals.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Valuation goals</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {sortedGoals.map((goal) => (
              <GoalRow
                key={goal.id}
                goal={goal}
                points={points}
                onSaved={handleGoalSaved}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Proof points section                                                 */}
      {/* ------------------------------------------------------------------ */}
      {points.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Proof points</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {gateGroups.map((group) => {
              const progress = progressByGate.get(group.dueDate) ?? {
                total: group.points.length,
                met: 0,
                atRisk: 0,
                overdue: 0,
                missed: 0,
                pending: 0,
              };
              const progressParts: string[] = [
                `${progress.met} of ${progress.total} met`,
              ];
              if (progress.atRisk > 0)
                progressParts.push(`${progress.atRisk} at risk`);
              if (progress.overdue > 0)
                progressParts.push(`${progress.overdue} overdue`);
              if (progress.missed > 0)
                progressParts.push(`${progress.missed} missed`);
              if (progress.pending > 0)
                progressParts.push(`${progress.pending} pending`);

              return (
                <div key={group.dueDate} className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-sm font-semibold">
                      Due {group.dueDate}
                    </h3>
                    <span className="text-xs text-muted-foreground">
                      {progressParts.join(" · ")}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {group.points.map((point) => (
                      <ProofPointRow
                        key={point.id}
                        point={point}
                        onSaved={handlePointSaved}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Partners section                                                     */}
      {/* ------------------------------------------------------------------ */}
      <Card>
        <CardHeader>
          <CardTitle>Strategic partners</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {partnerGroups.map((group) => (
            <div key={group.category} className="space-y-2">
              <h3 className="text-sm font-semibold">
                {partnerCategoryLabel(group.category)}
              </h3>
              <div className="space-y-2">
                {group.partners.map((partner) => (
                  <PartnerRow
                    key={partner.id}
                    partner={partner}
                    goals={goals}
                    points={points}
                    onSaved={handlePartnerSaved}
                  />
                ))}
              </div>
            </div>
          ))}
          {partnerGroups.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No strategic partners added yet.
            </p>
          )}
          <AddPartnerForm onAdded={handlePartnerAdded} />
        </CardContent>
      </Card>
    </div>
  );
}
