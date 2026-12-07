import { useEffect, useState, type ReactNode } from "react";
import {
  fetchOperatingCapacity,
  groupFreshness,
  agePhrase,
  CAPACITY_FRESHNESS,
  type CapacityRecord,
} from "@/lib/capacity";

function sourceLabel(source: CapacityRecord["structuralSource"]): string {
  if (source === "shop_override") return "Shop override";
  if (source === "specialist_recorded") return "Specialist recorded";
  if (source === "declared_window") return "Declared window";
  if (source === "inferred") return "Inferred";
  if (source === "sync") return "Sync";
  return "No source";
}

function backlogLabel(state: CapacityRecord["backlogState"]): string {
  if (state === "taking_work") return "Taking work";
  if (state === "tight") return "Tight";
  if (state === "full") return "Full";
  return "Not confirmed";
}

function bandStateLabel(state: string | undefined | null): string {
  if (state === "open") return "Open";
  if (state === "tight") return "Tight";
  if (state === "full") return "Full";
  return "Not confirmed";
}

function urgencyLabel(state: CapacityRecord["urgencyCapacity"]): string {
  if (state === "can_take_emergency_today") return "Can take an emergency today";
  if (state === "no_emergency_today") return "No emergency room today";
  return "Not confirmed";
}

function StaleMarker() {
  return (
    <span className="text-xs font-medium text-amber-600 ml-1">
      STALE: treated as unknown
    </span>
  );
}

function InfoLine({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="text-sm text-foreground">
      <span className="text-muted-foreground">{label}: </span>
      {value}
    </div>
  );
}

function MetaLine({
  source,
  confirmedAt,
  now,
  windowDays,
  showStale,
}: {
  source: CapacityRecord["structuralSource"];
  confirmedAt: string | null | undefined;
  now: Date;
  windowDays: number;
  showStale: boolean;
}) {
  const freshness = groupFreshness(confirmedAt ?? null, windowDays, now);
  const age = agePhrase(confirmedAt ?? null, now);
  return (
    <div className="text-xs text-muted-foreground mt-0.5">
      Source: {sourceLabel(source)}, {age}
      {showStale && freshness === "stale" && <StaleMarker />}
    </div>
  );
}

function GroupBlock({ children }: { children: ReactNode }) {
  return <div className="space-y-1">{children}</div>;
}

function GroupHeading({ children }: { children: ReactNode }) {
  return <div className="text-sm font-semibold text-foreground">{children}</div>;
}

function RecordView({ record }: { record: CapacityRecord }) {
  const now = new Date();
  const { structuralDays, stateDays } = CAPACITY_FRESHNESS;

  const structuralFreshness = groupFreshness(
    record.structuralConfirmedAt ?? null,
    structuralDays,
    now
  );
  const backlogFreshness = groupFreshness(
    record.backlogConfirmedAt ?? null,
    stateDays,
    now
  );
  const urgencyFreshness = groupFreshness(
    record.urgencyConfirmedAt ?? null,
    stateDays,
    now
  );

  const smallBand = record.bands?.small ?? null;
  const largeBand = record.bands?.large ?? null;
  const smallFreshness = groupFreshness(
    smallBand?.confirmedAt ?? null,
    stateDays,
    now
  );
  const largeFreshness = groupFreshness(
    largeBand?.confirmedAt ?? null,
    stateDays,
    now
  );

  const nextOpeningDisplay = record.nextOpening
    ? (() => {
        const [y, m, d] = record.nextOpening.split("-").map(Number);
        return new Date(y, m - 1, d).toLocaleDateString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
        });
      })()
    : "None stated";

  return (
    <div className="space-y-4">
      {/* Setup */}
      <GroupBlock>
        <GroupHeading>
          Setup
          {structuralFreshness === "stale" && <StaleMarker />}
        </GroupHeading>
        <InfoLine label="Bays" value={record.bays ?? "Not set"} />
        <InfoLine label="Technicians" value={record.technicians ?? "Not set"} />
        <InfoLine
          label="Weekly job ceiling"
          value={record.weeklyJobCeiling ?? "Not set"}
        />
        <InfoLine
          label="Referral ceiling override"
          value={
            record.referralCeilingOverride != null
              ? record.referralCeilingOverride
              : "Not set"
          }
        />
        <MetaLine
          source={record.structuralSource}
          confirmedAt={record.structuralConfirmedAt}
          now={now}
          windowDays={structuralDays}
          showStale={true}
        />
      </GroupBlock>

      {/* Workload */}
      <GroupBlock>
        <GroupHeading>
          Workload
          {backlogFreshness === "stale" && <StaleMarker />}
        </GroupHeading>
        <InfoLine label="Backlog" value={backlogLabel(record.backlogState)} />
        <InfoLine label="Next opening" value={nextOpeningDisplay} />
        <MetaLine
          source={record.backlogSource}
          confirmedAt={record.backlogConfirmedAt}
          now={now}
          windowDays={stateDays}
          showStale={true}
        />
      </GroupBlock>

      {/* Job size bands */}
      <GroupBlock>
        <GroupHeading>Job size bands</GroupHeading>
        <div className="text-sm text-foreground">
          <span className="text-muted-foreground">Small jobs: </span>
          {bandStateLabel(smallBand?.state)}
          {smallFreshness === "stale" && <StaleMarker />}
        </div>
        {smallBand && (
          <MetaLine
            source={smallBand.source as CapacityRecord["structuralSource"]}
            confirmedAt={smallBand.confirmedAt}
            now={now}
            windowDays={stateDays}
            showStale={false}
          />
        )}
        <div className="text-sm text-foreground mt-1">
          <span className="text-muted-foreground">Large jobs: </span>
          {bandStateLabel(largeBand?.state)}
          {largeFreshness === "stale" && <StaleMarker />}
        </div>
        {largeBand && (
          <MetaLine
            source={largeBand.source as CapacityRecord["structuralSource"]}
            confirmedAt={largeBand.confirmedAt}
            now={now}
            windowDays={stateDays}
            showStale={false}
          />
        )}
      </GroupBlock>

      {/* Emergency room */}
      <GroupBlock>
        <GroupHeading>
          Emergency room
          {urgencyFreshness === "stale" && <StaleMarker />}
        </GroupHeading>
        <InfoLine label="Status" value={urgencyLabel(record.urgencyCapacity)} />
        <MetaLine
          source={record.urgencySource}
          confirmedAt={record.urgencyConfirmedAt}
          now={now}
          windowDays={stateDays}
          showStale={true}
        />
      </GroupBlock>
    </div>
  );
}

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "loaded"; record: CapacityRecord | null };

export default function OperatingCapacityPanel({
  serviceProviderId,
}: {
  serviceProviderId: string | null;
}) {
  const [state, setState] = useState<LoadState>({ status: "idle" });

  useEffect(() => {
    if (serviceProviderId === null) return;
    let cancelled = false;
    setState({ status: "loading" });
    fetchOperatingCapacity(serviceProviderId)
      .then((record) => {
        if (!cancelled) setState({ status: "loaded", record });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [serviceProviderId]);

  return (
    <section className="bg-card border border-border border-l-4 border-l-accent rounded-xl p-4">
      <h2 className="font-bold text-foreground mb-1">
        Operating capacity (portal record)
      </h2>

      {serviceProviderId === null ? (
        <p className="text-sm text-muted-foreground">
          No linked portal shop record yet. When this shop signs and its portal
          record is linked, its operating capacity shows here. The scouting
          notes above stay separate.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground mb-3">
            Read-only. This is the record routing reads, kept by the shop and
            the onboarding specialist. It is separate from the scouting capacity
            notes on this page.
          </p>

          {state.status === "idle" || state.status === "loading" ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : state.status === "error" ? (
            <p className="text-sm text-muted-foreground">
              Could not load the operating capacity record.
            </p>
          ) : state.record === null ? (
            <p className="text-sm text-muted-foreground">
              This shop has no capacity record yet. It is created at onboarding
              or the shop's first portal sign-in.
            </p>
          ) : (
            <RecordView record={state.record} />
          )}
        </>
      )}
    </section>
  );
}
