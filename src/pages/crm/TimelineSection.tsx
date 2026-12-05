import { useMemo, useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createTouch } from "@/lib/crm/api";
import {
  buildTimeline,
  filterTimeline,
  TIMELINE_FILTERS,
  type TimelineFilter,
} from "@/lib/crm/timeline";
import type {
  Outcome,
  Person,
  PursuitStep,
  Shop,
  StepChangeRequest,
  Touch,
} from "@/lib/crm/types";

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

const typeLabels: Record<string, string> = {
  call: "Call",
  visit: "Visit",
  note: "Note",
  outcome: "Outcome",
  stage_change: "Stage",
};

const emptyForm = { kind: "call", person_id: "", notes: "" };

export function TimelineSection({
  shop,
  touches,
  outcomes,
  stepChanges,
  steps,
  people,
  canWrite,
  onSaved,
  setError,
}: {
  shop: Shop;
  touches: Touch[];
  outcomes: Outcome[];
  stepChanges: StepChangeRequest[];
  steps: PursuitStep[];
  people: Person[];
  canWrite: boolean;
  onSaved: () => Promise<void>;
  setError: (s: string) => void;
}) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const entries = useMemo(
    () =>
      filterTimeline(
        buildTimeline({ touches, outcomes, stepChanges, steps }),
        filter
      ),
    [touches, outcomes, stepChanges, steps, filter]
  );

  const hasAnyEntries = useMemo(
    () => buildTimeline({ touches, outcomes, stepChanges, steps }).length > 0,
    [touches, outcomes, stepChanges, steps]
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canWrite || saving) return;

    setSaving(true);
    setError("");
    try {
      await createTouch({
        shop_id: shop.id,
        kind: form.kind as Touch["kind"],
        person_id: form.person_id || null,
        notes: form.notes || null,
      });
      setForm(emptyForm);
      await onSaved();
    } catch (error) {
      setError(
        error instanceof Error && error.message
          ? error.message
          : "Failed to log the touch."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Timeline</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {TIMELINE_FILTERS.map((item) => (
            <Button
              key={item.value}
              type="button"
              size="sm"
              variant={filter === item.value ? "default" : "outline"}
              onClick={() => setFilter(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>

        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {hasAnyEntries
              ? "Nothing of this type yet."
              : "Nothing on the timeline yet."}
          </p>
        ) : (
          <div className="space-y-2">
            {entries.map((entry, index) => (
              <p key={`${entry.at}-${index}`} className="text-sm">
                <Badge variant="outline" className="mr-2 capitalize">
                  {typeLabels[entry.type] ?? entry.type}
                </Badge>
                {new Date(entry.at).toLocaleDateString()} ·{" "}
                <span className="font-medium">{entry.title}</span>
                {entry.detail ? ` · ${entry.detail}` : ""}
              </p>
            ))}
          </div>
        )}

        {canWrite && (
          <form
            className="grid grid-cols-1 gap-2 sm:grid-cols-4"
            onSubmit={(event) => void handleSubmit(event)}
          >
            <select
              className={selectCls}
              aria-label="Touch kind"
              value={form.kind}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  kind: event.target.value,
                }))
              }
            >
              <option value="call">call</option>
              <option value="email">email</option>
              <option value="visit">visit</option>
              <option value="intro">intro</option>
              <option value="message">message</option>
              <option value="other">other</option>
            </select>

            <select
              className={selectCls}
              aria-label="Person"
              value={form.person_id}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  person_id: event.target.value,
                }))
              }
            >
              <option value="">No specific person</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name}
                </option>
              ))}
            </select>

            <Input
              className="sm:col-span-2"
              placeholder="What happened / who introduced us"
              value={form.notes}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  notes: event.target.value,
                }))
              }
            />

            <div className="sm:col-span-4">
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={saving}
              >
                {saving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-2 h-4 w-4" />
                )}
                Log touch
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
