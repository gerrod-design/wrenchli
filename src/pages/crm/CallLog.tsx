import { useState } from "react";
import { Loader2, Phone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createTouch } from "@/lib/crm/api";

// Pulse logs calls but never dials. The outcome is written into the touch
// notes so the timeline shows it without any new schema.
const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

const OUTCOMES = {
  reached: "Reached",
  voicemail: "Voicemail",
  wrong_number: "Wrong number",
  notes_only: "Notes only",
} as const;

type Outcome = keyof typeof OUTCOMES;

export function CallLog({ shopId, personId, phone, label, canWrite, onSaved, setError }: {
  shopId: string;
  personId?: string | null;
  phone: string;
  label: string;
  canWrite: boolean;
  onSaved: () => Promise<void>;
  setError: (s: string) => void;
}) {
  const [showLog, setShowLog] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>("reached");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const closeLog = () => {
    setShowLog(false);
    setOutcome("reached");
    setNotes("");
  };

  const save = async () => {
    const trimmed = notes.trim();
    const composed = outcome === "notes_only"
      ? trimmed || "Call logged."
      : `Call outcome: ${OUTCOMES[outcome]}.${trimmed ? ` ${trimmed}` : ""}`;

    setSaving(true);
    try {
      await createTouch({
        shop_id: shopId,
        person_id: personId ?? null,
        kind: "call",
        notes: composed,
      });
      closeLog();
      await onSaved();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Failed to log the call.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={`tel:${phone}`}
          className="inline-flex items-center h-9 px-3 rounded-md border border-input bg-background text-sm hover:bg-secondary"
        >
          <Phone className="mr-2 h-4 w-4" aria-hidden="true" />
          Call {label}
        </a>
        {canWrite && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={showLog}
            disabled={saving}
            onClick={() => (showLog ? closeLog() : setShowLog(true))}
          >
            Log call
          </Button>
        )}
      </div>

      {canWrite && showLog && (
        <div className="space-y-2 rounded-md border p-3">
          <select
            aria-label="Call outcome"
            className={selectCls}
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as Outcome)}
          >
            {(Object.keys(OUTCOMES) as Outcome[]).map((value) => (
              <option key={value} value={value}>
                {OUTCOMES[value]}
              </option>
            ))}
          </select>
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What was said / what happens next"
          />
          <Button type="button" size="sm" onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
