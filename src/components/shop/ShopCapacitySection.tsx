import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CAPACITY_FRESHNESS,
  agePhrase,
  fetchMyCapacity,
  groupFreshness,
  setMyCapacityState,
  type BacklogState,
  type BandState,
  type CapacityRecord,
  type UrgencyCapacity,
} from "@/lib/capacity";

type BacklogChoice = Exclude<BacklogState, "unknown">;
type BandChoice = Exclude<BandState, "unknown">;
type UrgencyChoice = Exclude<UrgencyCapacity, "unknown">;
type CapacityPatch = Parameters<typeof setMyCapacityState>[0];

const BACKLOG_OPTIONS: { value: BacklogChoice; label: string }[] = [
  { value: "taking_work", label: "Taking work" },
  { value: "tight", label: "Tight" },
  { value: "full", label: "Full this week" },
];

const BAND_OPTIONS: { value: BandChoice; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "tight", label: "Tight" },
  { value: "full", label: "Full" },
];

const URGENCY_OPTIONS: { value: UrgencyChoice; label: string }[] = [
  { value: "can_take_emergency_today", label: "Can take an emergency today" },
  { value: "no_emergency_today", label: "No emergency room today" },
];

function displayValue(value: number | null | undefined) {
  return value === null || value === undefined ? "Not set yet" : String(value);
}

export default function ShopCapacitySection() {
  const [record, setRecord] = useState<CapacityRecord | null>(null);
  const [nextOpening, setNextOpening] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    fetchMyCapacity()
      .then((loadedRecord) => {
        if (!active) return;
        setRecord(loadedRecord);
        setNextOpening(loadedRecord?.nextOpening ?? "");
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function save(patch: CapacityPatch, group: string) {
    setSaving(group);

    try {
      const updatedRecord = await setMyCapacityState(patch);
      setRecord(updatedRecord);
      setNextOpening(updatedRecord.nextOpening ?? "");
    } catch {
      toast.error("Could not save. Try again.");
    } finally {
      setSaving(null);
    }
  }

  if (loading || loadFailed) return null;

  const now = new Date();
  const isSaving = saving !== null;
  const backlogState = record?.backlogState ?? "unknown";
  const bandSmall = record?.bands.small?.state ?? "unknown";
  const bandLarge = record?.bands.large?.state ?? "unknown";
  const urgencyCapacity = record?.urgencyCapacity ?? "unknown";

  const structuralIsStale =
    groupFreshness(
      record?.structuralConfirmedAt ?? null,
      CAPACITY_FRESHNESS.structuralDays,
      now,
    ) === "stale";

  const backlogIsStale =
    groupFreshness(
      record?.backlogConfirmedAt ?? null,
      CAPACITY_FRESHNESS.stateDays,
      now,
    ) === "stale";

  const bandSmallIsStale =
    groupFreshness(
      record?.bands.small?.confirmedAt ?? null,
      CAPACITY_FRESHNESS.stateDays,
      now,
    ) === "stale";

  const bandLargeIsStale =
    groupFreshness(
      record?.bands.large?.confirmedAt ?? null,
      CAPACITY_FRESHNESS.stateDays,
      now,
    ) === "stale";

  const urgencyIsStale =
    groupFreshness(
      record?.urgencyConfirmedAt ?? null,
      CAPACITY_FRESHNESS.stateDays,
      now,
    ) === "stale";

  return (
    <section className="bg-card border border-border rounded-xl p-4">
      <div className="flex items-center gap-2 mb-1">
        <CalendarClock
          className="h-5 w-5 text-muted-foreground"
          aria-hidden="true"
        />
        <h2 className="font-bold text-foreground">Your capacity</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Wrenchli carries this record for you. Set it once here, or tell us on a
        check-in and we will record it. Change it any time; what a customer sees
        is only your next opening, never these numbers.
      </p>

      <div className="border-t border-border mt-4 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
          <h3 className="font-semibold text-foreground">Shop setup</h3>
          <span className="text-xs text-muted-foreground">
            {agePhrase(record?.structuralConfirmedAt ?? null, now)}
          </span>
        </div>
        <div className="space-y-1 text-sm text-muted-foreground">
          <p>Bays: {displayValue(record?.bays)}</p>
          <p>Technicians: {displayValue(record?.technicians)}</p>
          <p>
            Weekly job ceiling: {displayValue(record?.weeklyJobCeiling)}
          </p>
          <p>
            Referral ceiling override:{" "}
            {displayValue(record?.referralCeilingOverride)}
          </p>
        </div>
        {structuralIsStale && (
          <p className="text-sm text-muted-foreground mt-2">
            This is out of date. Mention it on your next check-in and we will
            refresh it.
          </p>
        )}
        <p className="text-sm text-muted-foreground mt-2">
          To change these, tell us on a check-in.
        </p>
      </div>

      <div className="border-t border-border mt-4 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
          <h3 className="font-semibold text-foreground">Your workload</h3>
          <span className="text-xs text-muted-foreground">
            {agePhrase(record?.backlogConfirmedAt ?? null, now)}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {BACKLOG_OPTIONS.map((option) => {
            const selected = backlogState === option.value;

            return (
              <Button
                key={option.value}
                type="button"
                size="lg"
                variant={selected ? "default" : "outline"}
                className={
                  selected
                    ? "bg-accent text-accent-foreground hover:bg-accent/90"
                    : ""
                }
                aria-pressed={selected}
                disabled={isSaving}
                onClick={() =>
                  void save({ backlog_state: option.value }, "backlog")
                }
              >
                {option.label}
              </Button>
            );
          })}
        </div>

        {backlogIsStale && (
          <p className="text-sm text-muted-foreground mt-2">
            Out of date: customers are not being shown an opening from this.
          </p>
        )}

        <div className="flex flex-col sm:flex-row sm:items-end gap-2 mt-4">
          <label className="text-sm text-muted-foreground flex-1">
            <span className="block mb-1">Next opening</span>
            <Input
              type="date"
              value={nextOpening}
              disabled={isSaving}
              onChange={(event) => setNextOpening(event.target.value)}
            />
          </label>
          <Button
            type="button"
            size="lg"
            disabled={isSaving}
            onClick={() =>
              void save(
                { next_opening: nextOpening || null },
                "next-opening",
              )
            }
          >
            Save
          </Button>
        </div>
      </div>

      <div className="border-t border-border mt-4 pt-4 space-y-4">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <h3 className="font-semibold text-foreground">Small jobs</h3>
            <span className="text-xs text-muted-foreground">
              {agePhrase(record?.bands.small?.confirmedAt ?? null, now)}
              {bandSmallIsStale ? ", out of date" : ""}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {BAND_OPTIONS.map((option) => {
              const selected = bandSmall === option.value;

              return (
                <Button
                  key={option.value}
                  type="button"
                  size="lg"
                  variant={selected ? "default" : "outline"}
                  className={
                    selected
                      ? "bg-accent text-accent-foreground hover:bg-accent/90"
                      : ""
                  }
                  aria-pressed={selected}
                  disabled={isSaving}
                  onClick={() =>
                    void save({ band_small: option.value }, "band-small")
                  }
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <h3 className="font-semibold text-foreground">Large jobs</h3>
            <span className="text-xs text-muted-foreground">
              {agePhrase(record?.bands.large?.confirmedAt ?? null, now)}
              {bandLargeIsStale ? ", out of date" : ""}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {BAND_OPTIONS.map((option) => {
              const selected = bandLarge === option.value;

              return (
                <Button
                  key={option.value}
                  type="button"
                  size="lg"
                  variant={selected ? "default" : "outline"}
                  className={
                    selected
                      ? "bg-accent text-accent-foreground hover:bg-accent/90"
                      : ""
                  }
                  aria-pressed={selected}
                  disabled={isSaving}
                  onClick={() =>
                    void save({ band_large: option.value }, "band-large")
                  }
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="border-t border-border mt-4 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
          <h3 className="font-semibold text-foreground">Emergency work</h3>
          <span className="text-xs text-muted-foreground">
            {agePhrase(record?.urgencyConfirmedAt ?? null, now)}
            {urgencyIsStale ? ", out of date" : ""}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {URGENCY_OPTIONS.map((option) => {
            const selected = urgencyCapacity === option.value;

            return (
              <Button
                key={option.value}
                type="button"
                size="lg"
                variant={selected ? "default" : "outline"}
                className={
                  selected
                    ? "bg-accent text-accent-foreground hover:bg-accent/90"
                    : ""
                }
                aria-pressed={selected}
                disabled={isSaving}
                onClick={() =>
                  void save({ urgency_capacity: option.value }, "urgency")
                }
              >
                {option.label}
              </Button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
