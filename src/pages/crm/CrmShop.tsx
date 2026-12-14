import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ArrowLeft, Check, Loader2, Plus, Sparkles } from "lucide-react";
import {
  approveStepChange,
  createReviewSnapshot,
  proposeStepChange,
  rejectStepChange,
  createCriterion,
  createDecline,
  createOutcome,
  createPerson,
  createPersonProfile,
  createPursuit,
  createShopProfile,
  createTask,
  fetchCriteria,
  fetchDeclines,
  fetchFeeSummary,
  fetchOutcomes,
  fetchPeople,
  fetchPersonProfiles,
  fetchPursuitSteps,
  fetchPursuitsForShop,
  fetchReviewSnapshots,
  fetchStepChangeRequests,
  fetchShop,
  fetchShopProfiles,
  fetchTasks,
  fetchTouches,
  updateCriterion,
  updateDecline,
  updateShop,
  updateTask,
} from "@/lib/crm/api";
import { computeFeeState } from "@/lib/crm/fees";
import { kindLabel, segmentLabel } from "@/lib/crm/labels";
import {
  LIFECYCLE_STEPS,
  STEP_ARTIFACTS,
  type CrmTask,
  type Decline,
  type LifecycleStep,
  type Outcome,
  type Person,
  type PersonProfile,
  type Pursuit,
  type PursuitStep,
  type Shop,
  type ShopFeeSummary,
  type ShopProfile,
  type ShopReviewSnapshot,
  type StepChangeRequest,
  type SuccessCriterion,
  type Touch,
} from "@/lib/crm/types";
import { useCrmAccess } from "./CrmGuard";
import { usePulseDataLoading } from "./CrmLayout";
import { FreshnessBadge, StepChip } from "./CrmBoard";
import { PreCallPlanSection } from "./PreCallPlanSection";
import { PrepareSection } from "./PrepareSection";
import OperatingCapacityPanel from "./OperatingCapacityPanel";
import { OutreachDraftSection } from "./OutreachDraftSection";
import { TimelineSection } from "./TimelineSection";
import { CallLog } from "./CallLog";
import { cadenceLabel, suggestedNextStepDate } from "@/lib/crm/cadence";
import { revisitState } from "@/lib/crm/revisits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

export default function CrmShop() {
  const { id } = useParams<{ id: string }>();
  const access = useCrmAccess();
  const canWrite = access.role === "operator" || access.role === "owner";
  const isOwner = access.role === "owner";

  const [shop, setShop] = useState<Shop | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [personProfiles, setPersonProfiles] = useState<Record<string, PersonProfile[]>>({});
  const [shopProfiles, setShopProfiles] = useState<ShopProfile[]>([]);
  const [pursuits, setPursuits] = useState<Pursuit[]>([]);
  const [steps, setSteps] = useState<Record<string, PursuitStep[]>>({});
  const [stepRequests, setStepRequests] = useState<Record<string, StepChangeRequest[]>>({});
  const [reviewSnapshots, setReviewSnapshots] = useState<ShopReviewSnapshot[]>([]);
  const [criteria, setCriteria] = useState<Record<string, SuccessCriterion[]>>({});
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [declines, setDeclines] = useState<Decline[]>([]);
  const [feeSummary, setFeeSummary] = useState<ShopFeeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const s = await fetchShop(id);
      setShop(s);
      const [ppl, profs, purs, tsk, tch, out, dec, fee, snaps] = await Promise.all([
        fetchPeople(id),
        fetchShopProfiles(id),
        fetchPursuitsForShop(id),
        fetchTasks(),
        fetchTouches(id),
        fetchOutcomes(id),
        fetchDeclines(id),
        fetchFeeSummary(id),
        fetchReviewSnapshots(id),
      ]);
      setReviewSnapshots(snaps);
      const mine = purs;
      setPeople(ppl);
      setShopProfiles(profs);
      setPursuits(mine);
      setTasks(tsk.filter((t) => t.shop_id === id));
      setTouches(tch);
      setOutcomes(out);
      setDeclines(dec);
      setFeeSummary(fee);

      const profMap: Record<string, PersonProfile[]> = {};
      await Promise.all(
        ppl.map(async (person) => {
          profMap[person.id] = await fetchPersonProfiles(person.id);
        }),
      );
      setPersonProfiles(profMap);

      const stepMap: Record<string, PursuitStep[]> = {};
      const critMap: Record<string, SuccessCriterion[]> = {};
      const reqMap: Record<string, StepChangeRequest[]> = {};
      await Promise.all(
        mine.map(async (p) => {
          stepMap[p.id] = await fetchPursuitSteps(p.id);
          critMap[p.id] = await fetchCriteria(p.id);
          reqMap[p.id] = await fetchStepChangeRequests(p.id);
        }),
      );
      setSteps(stepMap);
      setCriteria(critMap);
      setStepRequests(reqMap);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load the record.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const currentMonth = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const feeNow = useMemo(() => computeFeeState(outcomes, currentMonth), [outcomes, currentMonth]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading the record…
      </div>
    );
  }

  if (!shop) {
    return (
      <div className="space-y-3">
        <Link to="/crm" className="text-sm text-muted-foreground hover:underline inline-flex items-center gap-1">
          <ArrowLeft className="h-4 w-4" /> Back to the board
        </Link>
        <p className="text-muted-foreground">This shop is not in the record (or access does not cover it).</p>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Link to="/crm" className="text-sm text-muted-foreground hover:underline inline-flex items-center gap-1">
        <ArrowLeft className="h-4 w-4" /> Back to the board
      </Link>
      {error && <p className="text-sm text-destructive">{error}</p>}

      <div>
        <h1 className="font-heading text-2xl font-semibold">{shop.name}</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {[shop.address, shop.city, shop.state, shop.zip].filter(Boolean).join(", ") || "Address not recorded"}
          {shop.phone ? ` · ${shop.phone}` : ""}
          {shop.email ? ` · ${shop.email}` : ""}
        </p>
        {shop.phone && (
          <div className="mt-3">
            <CallLog
              shopId={shop.id}
              phone={shop.phone}
              label="the shop"
              canWrite={canWrite}
              onSaved={load}
              setError={setError}
            />
          </div>
        )}
        <div className="mt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              document
                .getElementById("crm-prepare")
                ?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            <Sparkles className="h-4 w-4" />
            <span className="ml-1.5">Prepare for the call</span>
          </Button>
        </div>
        <div className="flex gap-2 mt-2 flex-wrap">
          <Badge variant="secondary">{kindLabel(shop.kind)}</Badge>
          {shop.segment && segmentLabel(shop.segment) !== kindLabel(shop.kind) && (
            <Badge variant="outline">{segmentLabel(shop.segment)}</Badge>
          )}
          <FreshnessBadge confirmedAt={shop.capacity_confirmed_at} />
        </div>
        {shop.notes && <p className="text-sm mt-3 whitespace-pre-wrap">{shop.notes}</p>}
      </div>

      <ShopMediaSection shop={shop} />
      <ReviewsSection shop={shop} snapshots={reviewSnapshots} canWrite={canWrite} onSaved={load} setError={setError} />
      <CapacitySection shop={shop} canWrite={canWrite} onSaved={load} setError={setError} />
      <OperatingCapacityPanel serviceProviderId={shop.service_provider_id} />
      <PeopleSection
        shop={shop}
        people={people}
        profiles={personProfiles}
        canWrite={canWrite}
        onSaved={load}
        setError={setError}
      />
      <ShopProfilesSection shop={shop} profiles={shopProfiles} canWrite={canWrite} onSaved={load} setError={setError} />

      {pursuits.map((p) => (
        <div key={p.id} className="space-y-5">
          <PursuitSection
            shop={shop}
            pursuit={p}
            steps={steps[p.id] ?? []}
            stepRequests={stepRequests[p.id] ?? []}
            isOwner={isOwner}
            criteria={criteria[p.id] ?? []}
            tasks={tasks.filter((t) => t.pursuit_id === p.id)}
            canWrite={canWrite}
            onSaved={load}
            setError={setError}
          />
          <PreCallPlanSection shop={shop} pursuit={p} canWrite={canWrite} setError={setError} />
        </div>
      ))}
      {canWrite && <NewPursuit shop={shop} canWrite={canWrite} onSaved={load} setError={setError} />}

      <PrepareSection
        shop={shop}
        pursuits={pursuits}
        tasks={tasks}
        touches={touches}
        reviewSnapshots={reviewSnapshots}
        canWrite={canWrite}
        setError={setError}
      />

      <OutcomesSection
        shop={shop}
        outcomes={outcomes}
        feeNow={feeNow}
        feeSummary={feeSummary}
        currentMonth={currentMonth}
        canWrite={canWrite}
        onSaved={load}
        setError={setError}
      />
      <DeclinesSection shop={shop} declines={declines} canWrite={canWrite} onSaved={load} setError={setError} />
      <OutreachDraftSection
        shop={shop}
        pursuit={pursuits.find((p) => p.status === "open") ?? pursuits[0] ?? null}
        people={people}
        canWrite={canWrite}
        setError={setError}
      />
      <TimelineSection
        shop={shop}
        touches={touches}
        outcomes={outcomes}
        stepChanges={pursuits.flatMap((p) => stepRequests[p.id] ?? [])}
        steps={pursuits.flatMap((p) => steps[p.id] ?? [])}
        people={people}
        canWrite={canWrite}
        onSaved={load}
        setError={setError}
      />
    </div>
  );
}

type SectionProps = {
  shop: Shop;
  canWrite: boolean;
  onSaved: () => Promise<void>;
  setError: (s: string) => void;
};

function CapacitySection({ shop, canWrite, onSaved, setError }: SectionProps) {
  const [form, setForm] = useState({
    capacity_bays: shop.capacity_bays?.toString() ?? "",
    capacity_techs: shop.capacity_techs?.toString() ?? "",
    capacity_weekly_ceiling: shop.capacity_weekly_ceiling?.toString() ?? "",
    capacity_notes: shop.capacity_notes ?? "",
  });
  const [saving, setSaving] = useState(false);

  const save = async (confirmNow: boolean) => {
    setSaving(true);
    try {
      await updateShop(shop.id, {
        capacity_bays: form.capacity_bays ? parseInt(form.capacity_bays, 10) : null,
        capacity_techs: form.capacity_techs ? parseInt(form.capacity_techs, 10) : null,
        capacity_weekly_ceiling: form.capacity_weekly_ceiling
          ? parseInt(form.capacity_weekly_ceiling, 10)
          : null,
        capacity_notes: form.capacity_notes || null,
        ...(confirmNow ? { capacity_confirmed_at: new Date().toISOString() } : {}),
      });
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save capacity.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section
      title="Capacity"
      action={<FreshnessBadge confirmedAt={shop.capacity_confirmed_at} />}
    >
      <p className="text-sm text-muted-foreground">
        {shop.capacity_confirmed_at
          ? `Last confirmed ${new Date(shop.capacity_confirmed_at).toLocaleDateString()}. Stale capacity is shown as stale, never as available.`
          : "Never confirmed. Until the shop confirms it, this picture is not evidence of availability."}
      </p>
      {canWrite ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1">
            <Label>Bays</Label>
            <Input type="number" min="0" value={form.capacity_bays}
              onChange={(e) => setForm({ ...form, capacity_bays: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Techs</Label>
            <Input type="number" min="0" value={form.capacity_techs}
              onChange={(e) => setForm({ ...form, capacity_techs: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Weekly ceiling</Label>
            <Input type="number" min="0" value={form.capacity_weekly_ceiling}
              onChange={(e) => setForm({ ...form, capacity_weekly_ceiling: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Notes</Label>
            <Input value={form.capacity_notes}
              onChange={(e) => setForm({ ...form, capacity_notes: e.target.value })} />
          </div>
          <div className="col-span-2 sm:col-span-4 flex gap-2">
            <Button size="sm" variant="outline" disabled={saving} onClick={() => save(false)}>
              Save
            </Button>
            <Button size="sm" disabled={saving} onClick={() => save(true)}>
              <Check className="h-4 w-4 mr-1" /> Save and stamp as confirmed now
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm">
          Bays: {shop.capacity_bays ?? "—"} · Techs: {shop.capacity_techs ?? "—"} · Weekly ceiling:{" "}
          {shop.capacity_weekly_ceiling ?? "—"}
          {shop.capacity_notes ? ` · ${shop.capacity_notes}` : ""}
        </p>
      )}
    </Section>
  );
}

function PeopleSection({
  shop,
  people,
  profiles,
  canWrite,
  onSaved,
  setError,
}: SectionProps & { people: Person[]; profiles: Record<string, PersonProfile[]> }) {
  const [form, setForm] = useState({ full_name: "", role: "owner", title: "", email: "", phone: "" });
  const [profileForm, setProfileForm] = useState<Record<string, { platform: string; handle: string; url: string }>>({});

  const addPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createPerson({
        shop_id: shop.id,
        full_name: form.full_name.trim(),
        role: form.role as Person["role"],
        title: form.title || null,
        email: form.email || null,
        phone: form.phone || null,
      });
      setForm({ full_name: "", role: "owner", title: "", email: "", phone: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add the person.");
    }
  };

  const addProfile = async (personId: string) => {
    const f = profileForm[personId];
    if (!f?.url && !f?.handle) return;
    try {
      await createPersonProfile({
        person_id: personId,
        platform: (f.platform || "linkedin") as PersonProfile["platform"],
        handle: f.handle || null,
        url: f.url || null,
        snapshot_captured_at: new Date().toISOString().slice(0, 10),
      });
      setProfileForm({ ...profileForm, [personId]: { platform: "linkedin", handle: "", url: "" } });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add the profile link.");
    }
  };

  return (
    <Section title="People, in the roles that matter">
      {people.length === 0 && <p className="text-sm text-muted-foreground">No people recorded yet.</p>}
      {people.map((person) => (
        <div key={person.id} className="border rounded-md p-3 space-y-1">
          <p className="font-medium">
            {person.full_name}{" "}
            <Badge variant="outline" className="capitalize ml-1">{person.role.replace("_", " ")}</Badge>
            {person.title && <span className="text-sm text-muted-foreground ml-2">{person.title}</span>}
          </p>
          <p className="text-sm text-muted-foreground">
            {[person.email, person.phone].filter(Boolean).join(" · ") || "No contact details recorded"}
          </p>
          {person.phone && (
            <CallLog
              shopId={shop.id}
              personId={person.id}
              phone={person.phone}
              label={person.full_name}
              canWrite={canWrite}
              onSaved={onSaved}
              setError={setError}
            />
          )}
          {person.notes && <p className="text-sm whitespace-pre-wrap">{person.notes}</p>}
          {(profiles[person.id] ?? []).map((prof) => (
            <p key={prof.id} className="text-sm">
              <span className="capitalize font-medium">{prof.platform}</span>:{" "}
              {prof.url ? (
                <a href={prof.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                  {prof.handle || prof.url}
                </a>
              ) : (
                prof.handle
              )}
              {prof.snapshot_captured_at && (
                <span className="text-muted-foreground"> · snapshot {prof.snapshot_captured_at}</span>
              )}
            </p>
          ))}
          {canWrite && (
            <div className="flex gap-2 flex-wrap pt-1">
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                value={profileForm[person.id]?.platform ?? "linkedin"}
                onChange={(e) =>
                  setProfileForm({
                    ...profileForm,
                    [person.id]: { platform: e.target.value, handle: profileForm[person.id]?.handle ?? "", url: profileForm[person.id]?.url ?? "" },
                  })
                }
                aria-label="Profile platform"
              >
                {["linkedin", "facebook", "instagram", "x", "other"].map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <Input className="w-40 h-9" placeholder="Handle"
                value={profileForm[person.id]?.handle ?? ""}
                onChange={(e) =>
                  setProfileForm({
                    ...profileForm,
                    [person.id]: { platform: profileForm[person.id]?.platform ?? "linkedin", handle: e.target.value, url: profileForm[person.id]?.url ?? "" },
                  })
                } />
              <Input className="w-64 h-9" placeholder="Profile URL"
                value={profileForm[person.id]?.url ?? ""}
                onChange={(e) =>
                  setProfileForm({
                    ...profileForm,
                    [person.id]: { platform: profileForm[person.id]?.platform ?? "linkedin", handle: profileForm[person.id]?.handle ?? "", url: e.target.value },
                  })
                } />
              <Button size="sm" variant="outline" onClick={() => addProfile(person.id)}>
                <Plus className="h-4 w-4 mr-1" /> Link profile
              </Button>
            </div>
          )}
        </div>
      ))}
      {canWrite && (
        <form onSubmit={addPerson} className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2">
          <Input placeholder="Full name" required value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <select className={selectCls} value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })} aria-label="Role">
            <option value="owner">Owner (signs)</option>
            <option value="champion">Champion</option>
            <option value="day_to_day">Day to day</option>
            <option value="blocker">Can slow things down</option>
            <option value="other">Other</option>
          </select>
          <Input placeholder="Title" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input placeholder="Email" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input placeholder="Phone" value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <div className="col-span-2 sm:col-span-5">
            <Button type="submit" size="sm"><Plus className="h-4 w-4 mr-1" /> Add person</Button>
          </div>
        </form>
      )}
    </Section>
  );
}

function ShopMediaSection({ shop }: { shop: Shop }) {
  const photoIsUrl = !!shop.google_photo_reference && /^https?:\/\//i.test(shop.google_photo_reference);
  return (
    <Section title="The shop, as listed publicly (dated snapshot)">
      {photoIsUrl ? (
        <img
          src={shop.google_photo_reference as string}
          alt={`${shop.name} storefront, from its Google listing`}
          className="w-full max-w-md rounded-md border"
          loading="lazy"
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          No Google photo reference on file for this shop yet. Use the listing and Street View links
          for the outside view.
        </p>
      )}
      <div className="flex gap-3 flex-wrap text-sm">
        {shop.google_maps_url && (
          <a href={shop.google_maps_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            Google Maps listing
          </a>
        )}
        {shop.street_view_url && (
          <a href={shop.street_view_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            Street View
          </a>
        )}
      </div>
      {(shop.photo_source || shop.photo_captured_at) && (
        <p className="text-xs text-muted-foreground">
          {shop.photo_source ?? "Google listing"}
          {shop.photo_captured_at ? ` · captured ${shop.photo_captured_at}` : ""}. A dated external
          snapshot for recognition, not verified current condition.
        </p>
      )}
    </Section>
  );
}

function ReviewsSection({
  shop,
  snapshots,
  canWrite,
  onSaved,
  setError,
}: SectionProps & { snapshots: ShopReviewSnapshot[] }) {
  const [form, setForm] = useState({ rating: "", review_count: "", source: "Google (Places)", themes: "" });
  const latest = snapshots[0];
  const previous = snapshots[1];
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createReviewSnapshot({
        shop_id: shop.id,
        rating: form.rating ? Number(form.rating) : null,
        review_count: form.review_count ? Number(form.review_count) : null,
        source: form.source || "Google (Places)",
        themes: form.themes.trim()
          ? form.themes.split(",").map((t) => t.trim()).filter(Boolean)
          : null,
        captured_at: new Date().toISOString().slice(0, 10),
      });
      setForm({ rating: "", review_count: "", source: "Google (Places)", themes: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add the review snapshot.");
    }
  };
  return (
    <Section title="Customer reviews (public snapshot, not a Wrenchli verdict)">
      {snapshots.length === 0 && (
        <p className="text-sm text-muted-foreground">No review snapshot captured yet.</p>
      )}
      {latest && (
        <div className="space-y-1 text-sm">
          <p>
            <span className="font-heading text-lg font-semibold">
              {latest.rating != null ? Number(latest.rating).toFixed(1) : "—"}
            </span>{" "}
            from {latest.review_count ?? "—"} reviews · {latest.source} · captured {latest.captured_at}
            {previous && latest.rating != null && previous.rating != null && (
              <span className="text-muted-foreground">
                {" "}· movement: {Number(latest.rating) >= Number(previous.rating) ? "+" : ""}
                {(Number(latest.rating) - Number(previous.rating)).toFixed(1)} since {previous.captured_at}
                {latest.review_count != null && previous.review_count != null
                  ? ` (${latest.review_count - previous.review_count >= 0 ? "+" : ""}${latest.review_count - previous.review_count} reviews)`
                  : ""}
              </span>
            )}
          </p>
          {latest.themes && latest.themes.length > 0 && (
            <div className="flex gap-1.5 flex-wrap">
              {latest.themes.map((t) => (
                <Badge key={t} variant="outline">{t}</Badge>
              ))}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            What customers say publicly, dated. Pulse shows it as evidence, never as Wrenchli&apos;s
            own judgment of the shop. Full reviews live on the Google listing.
          </p>
        </div>
      )}
      {canWrite && (
        <form onSubmit={add} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Input placeholder="Rating (0-5)" inputMode="decimal" value={form.rating}
            onChange={(e) => setForm({ ...form, rating: e.target.value })} aria-label="Rating" />
          <Input placeholder="Review count" inputMode="numeric" value={form.review_count}
            onChange={(e) => setForm({ ...form, review_count: e.target.value })} aria-label="Review count" />
          <Input placeholder="Source" value={form.source}
            onChange={(e) => setForm({ ...form, source: e.target.value })} aria-label="Source" />
          <Input className="sm:col-span-2" placeholder="Themes, comma separated (optional)" value={form.themes}
            onChange={(e) => setForm({ ...form, themes: e.target.value })} aria-label="Themes" />
          <div className="col-span-2 sm:col-span-5">
            <Button type="submit" size="sm" variant="outline">
              <Plus className="h-4 w-4 mr-1" /> Add dated snapshot
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

function ShopProfilesSection({
  shop,
  profiles,
  canWrite,
  onSaved,
  setError,
}: SectionProps & { profiles: ShopProfile[] }) {
  const [form, setForm] = useState({ platform: "facebook", handle: "", url: "" });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createShopProfile({
        shop_id: shop.id,
        platform: form.platform as ShopProfile["platform"],
        handle: form.handle || null,
        url: form.url || null,
        snapshot_captured_at: new Date().toISOString().slice(0, 10),
      });
      setForm({ platform: "facebook", handle: "", url: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add the shop page link.");
    }
  };
  return (
    <Section title="Shop pages (linked, not embedded)">
      {profiles.length === 0 && (
        <p className="text-sm text-muted-foreground">No public business pages linked yet.</p>
      )}
      {profiles.map((p) => (
        <p key={p.id} className="text-sm">
          <span className="capitalize font-medium">{p.platform}</span>:{" "}
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              {p.handle || p.url}
            </a>
          ) : (
            p.handle
          )}
          {p.snapshot_captured_at && (
            <span className="text-muted-foreground"> · snapshot {p.snapshot_captured_at}</span>
          )}
        </p>
      ))}
      {canWrite && (
        <form onSubmit={add} className="flex gap-2 flex-wrap">
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}
            aria-label="Page platform">
            {["facebook", "instagram", "linkedin", "website", "other"].map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <Input className="w-40 h-9" placeholder="Handle" value={form.handle}
            onChange={(e) => setForm({ ...form, handle: e.target.value })} />
          <Input className="w-64 h-9" placeholder="Page URL" value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })} />
          <Button type="submit" size="sm" variant="outline">
            <Plus className="h-4 w-4 mr-1" /> Link page
          </Button>
        </form>
      )}
    </Section>
  );
}

function PursuitSection({
  shop,
  pursuit,
  steps,
  stepRequests,
  isOwner,
  criteria,
  tasks,
  canWrite,
  onSaved,
  setError,
}: SectionProps & {
  pursuit: Pursuit;
  steps: PursuitStep[];
  stepRequests: StepChangeRequest[];
  isOwner: boolean;
  criteria: SuccessCriterion[];
  tasks: CrmTask[];
}) {
  const doneSteps = new Set(steps.map((s) => s.step));
  const nextStep: LifecycleStep =
    LIFECYCLE_STEPS.find((s) => !doneSteps.has(s)) ?? pursuit.current_step;
  const [stepForm, setStepForm] = useState({ step: nextStep as string, artifact_note: "", artifact_url: "" });
  const [critForm, setCritForm] = useState({ measure: "", target: "", review_point: "" });
  const [taskForm, setTaskForm] = useState({ description: "", owner_label: "", due_date: "" });
  const [scores, setScores] = useState<Record<string, string>>({});
  const cadenceSuggestion = suggestedNextStepDate(pursuit, steps, tasks);
  const previousCadenceSuggestion = useRef("");

  useEffect(() => {
    setTaskForm((f) =>
      f.due_date === "" || f.due_date === previousCadenceSuggestion.current
        ? { ...f, due_date: cadenceSuggestion }
        : f,
    );
    previousCadenceSuggestion.current = cadenceSuggestion;
  }, [cadenceSuggestion]);

  useEffect(() => {
    setStepForm((f) => ({ ...f, step: nextStep }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps]);

  const submitStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepForm.artifact_note.trim()) {
      setError("A step is never claimed on a feeling: record its artifact first.");
      return;
    }
    try {
      await proposeStepChange({
        pursuit_id: pursuit.id,
        from_step: pursuit.current_step,
        to_step: stepForm.step as LifecycleStep,
        artifact_note: stepForm.artifact_note.trim(),
        artifact_url: stepForm.artifact_url || null,
      });
      setStepForm({ step: nextStep, artifact_note: "", artifact_url: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to propose the step change.");
    }
  };

  const decideStep = async (req: StepChangeRequest, approve: boolean) => {
    try {
      if (approve) await approveStepChange(req.id);
      else await rejectStepChange(req.id);
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record the decision.");
    }
  };

  const addCriterion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCriterion({
        pursuit_id: pursuit.id,
        measure: critForm.measure.trim(),
        target: critForm.target || null,
        review_point: critForm.review_point || null,
      });
      setCritForm({ measure: "", target: "", review_point: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add the criterion.");
    }
  };

  const scoreCriterion = async (c: SuccessCriterion) => {
    const result = scores[c.id];
    if (!result?.trim()) return;
    try {
      await updateCriterion(c.id, { result: result.trim(), scored_at: new Date().toISOString() });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to score the criterion.");
    }
  };

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createTask({
        pursuit_id: pursuit.id,
        shop_id: shop.id,
        description: taskForm.description.trim(),
        owner_label: taskForm.owner_label || null,
        due_date: taskForm.due_date || null,
      });
      setTaskForm({ description: "", owner_label: "", due_date: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add the next step.");
    }
  };

  const completeTask = async (t: CrmTask) => {
    try {
      await updateTask(t.id, { status: "done", completed_at: new Date().toISOString() });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete the task.");
    }
  };

  return (
    <Section
      title={`Pursuit: ${pursuit.title}`}
      action={
        <span className="flex gap-2 items-center">
          <Badge variant="secondary" className="capitalize">{pursuit.kind}</Badge>
          <Badge variant="outline" className="capitalize">{pursuit.status}</Badge>
          <StepChip step={pursuit.current_step} />
        </span>
      }
    >
      {pursuit.problem_statement && (
        <p className="text-sm whitespace-pre-wrap">
          <span className="font-medium">The problem, in the client&apos;s terms:</span>{" "}
          {pursuit.problem_statement}
        </p>
      )}
      {pursuit.decision_path && (
        <p className="text-sm whitespace-pre-wrap">
          <span className="font-medium">Decision path:</span> {pursuit.decision_path}
        </p>
      )}

      <div className="space-y-1">
        <p className="text-sm font-medium">Lifecycle</p>
        <ol className="space-y-1">
          {LIFECYCLE_STEPS.map((s) => {
            const rec = steps.find((x) => x.step === s);
            return (
              <li key={s} className="text-sm flex gap-2 items-start">
                <span className={rec ? "text-green-600" : "text-muted-foreground"}>
                  {rec ? <Check className="h-4 w-4 mt-0.5" /> : "○"}
                </span>
                <span>
                  <span className="capitalize font-medium">{s}</span>
                  {rec ? (
                    <span className="text-muted-foreground">
                      {" "}· {new Date(rec.completed_at).toLocaleDateString()} · {rec.artifact_note}
                      {rec.artifact_url && (
                        <>
                          {" "}·{" "}
                          <a href={rec.artifact_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                            artifact
                          </a>
                        </>
                      )}
                    </span>
                  ) : (
                    <span className="text-muted-foreground"> · needs: {STEP_ARTIFACTS[s]}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        {canWrite && (
          <form onSubmit={submitStep} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
            <select className={selectCls} value={stepForm.step}
              onChange={(e) => setStepForm({ ...stepForm, step: e.target.value })} aria-label="Step">
              {LIFECYCLE_STEPS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <Input className="sm:col-span-2" placeholder="Artifact (the real thing saved in the record)" required
              value={stepForm.artifact_note}
              onChange={(e) => setStepForm({ ...stepForm, artifact_note: e.target.value })} />
            <Input placeholder="Artifact link (optional)" value={stepForm.artifact_url}
              onChange={(e) => setStepForm({ ...stepForm, artifact_url: e.target.value })} />
            <div className="sm:col-span-4">
              <Button type="submit" size="sm">Propose step change for the owner&apos;s approval</Button>
              <p className="text-xs text-muted-foreground mt-1">
                A step change takes effect only when Gerrod approves it here in Pulse. Until then the
                pursuit stays where it is.
              </p>
            </div>
          </form>
        )}
        {stepRequests.length > 0 && (
          <div className="space-y-1 pt-2">
            <p className="text-sm font-medium">Step-change requests</p>
            {stepRequests.map((r) => (
              <div key={r.id} className="text-sm flex gap-2 items-center flex-wrap">
                <Badge
                  variant={r.status === "pending" ? "secondary" : r.status === "approved" ? "default" : "destructive"}
                  className="capitalize"
                >
                  {r.status}
                </Badge>
                <span>
                  <span className="capitalize">{r.from_step}</span> →{" "}
                  <span className="capitalize font-medium">{r.to_step}</span>
                  <span className="text-muted-foreground">
                    {" "}· proposed {new Date(r.requested_at).toLocaleDateString()} · {r.artifact_note}
                    {r.decided_at ? ` · decided ${new Date(r.decided_at).toLocaleDateString()}` : ""}
                  </span>
                </span>
                {isOwner && r.status === "pending" && (
                  <span className="flex gap-1">
                    <Button type="button" size="sm" onClick={() => decideStep(r, true)}>Approve</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => decideStep(r, false)}>
                      Reject
                    </Button>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Success criteria (agreed before signature; the same rows are the scorecard)</p>
        {criteria.length === 0 && (
          <p className="text-sm text-muted-foreground">None agreed yet.</p>
        )}
        {criteria.map((c) => (
          <div key={c.id} className="border rounded-md p-3 space-y-1">
            <p className="text-sm">
              <span className="font-medium">{c.measure}</span>
              {c.target && <span className="text-muted-foreground"> · target: {c.target}</span>}
              {c.review_point && <span className="text-muted-foreground"> · review: {c.review_point}</span>}
            </p>
            {c.result ? (
              <p className="text-sm">
                Score: {c.result}
                {c.scored_at && (
                  <span className="text-muted-foreground"> ({new Date(c.scored_at).toLocaleDateString()})</span>
                )}
              </p>
            ) : canWrite ? (
              <div className="flex gap-2">
                <Input className="h-9" placeholder="Score this criterion at the review point"
                  value={scores[c.id] ?? ""}
                  onChange={(e) => setScores({ ...scores, [c.id]: e.target.value })} />
                <Button size="sm" variant="outline" onClick={() => scoreCriterion(c)}>Score</Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Not scored yet.</p>
            )}
          </div>
        ))}
        {canWrite && (
          <form onSubmit={addCriterion} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <Input className="sm:col-span-2" placeholder="Measure" required value={critForm.measure}
              onChange={(e) => setCritForm({ ...critForm, measure: e.target.value })} />
            <Input placeholder="Target" value={critForm.target}
              onChange={(e) => setCritForm({ ...critForm, target: e.target.value })} />
            <Input placeholder="Review point" value={critForm.review_point}
              onChange={(e) => setCritForm({ ...critForm, review_point: e.target.value })} />
            <div className="sm:col-span-4">
              <Button type="submit" size="sm" variant="outline">
                <Plus className="h-4 w-4 mr-1" /> Add criterion
              </Button>
            </div>
          </form>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Next steps (dated, owned)</p>
        {tasks.filter((t) => t.status === "open").length === 0 && (
          <p className="text-sm text-destructive">No open next step. This pursuit is on the owed list.</p>
        )}
        {tasks.map((t) => (
          <div key={t.id} className="flex items-center gap-2 text-sm">
            <span className={t.status === "done" ? "line-through text-muted-foreground" : ""}>
              {t.description}
              {t.owner_label ? ` (${t.owner_label})` : ""}
              {t.due_date ? ` · due ${t.due_date}` : " · no date set"}
            </span>
            {canWrite && t.status === "open" && (
              <Button size="sm" variant="ghost" onClick={() => completeTask(t)}>
                <Check className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
        {canWrite && (
          <form onSubmit={addTask} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <Input className="sm:col-span-2" placeholder="Next step" required value={taskForm.description}
              onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
            <Input placeholder="Owner" value={taskForm.owner_label}
              onChange={(e) => setTaskForm({ ...taskForm, owner_label: e.target.value })} />
            <Input type="date" value={taskForm.due_date}
              onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
            <p className="text-xs text-muted-foreground sm:col-span-4">
              Cadence for {pursuit.current_step}: {cadenceLabel(pursuit.current_step)}. Suggested: {cadenceSuggestion} (edit before saving to confirm).
            </p>
            <div className="sm:col-span-4">
              <Button type="submit" size="sm" variant="outline">
                <Plus className="h-4 w-4 mr-1" /> Add next step
              </Button>
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}

function NewPursuit({ shop, onSaved, setError }: SectionProps) {
  const [form, setForm] = useState({ title: "", kind: "expansion" });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createPursuit({
        shop_id: shop.id,
        title: form.title.trim(),
        kind: form.kind as Pursuit["kind"],
      });
      setForm({ title: "", kind: "expansion" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open the pursuit.");
    }
  };
  return (
    <Card>
      <CardContent className="pt-4">
        <form onSubmit={add} className="flex gap-2 flex-wrap items-center">
          <Input className="w-72" placeholder="New pursuit on this account (e.g. second location)" required
            value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <select className="h-10 rounded-md border border-input bg-background px-2 text-sm"
            value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="Pursuit kind">
            <option value="expansion">Expansion</option>
            <option value="renewal">Renewal</option>
            <option value="initial">Initial</option>
          </select>
          <Button type="submit" size="sm">
            <Plus className="h-4 w-4 mr-1" /> Open pursuit
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function OutcomesSection({
  shop,
  outcomes,
  feeNow,
  feeSummary,
  currentMonth,
  canWrite,
  onSaved,
  setError,
}: SectionProps & {
  outcomes: Outcome[];
  feeNow: ReturnType<typeof computeFeeState>;
  feeSummary: ShopFeeSummary | null;
  currentMonth: string;
}) {
  const [form, setForm] = useState({
    referral_ref: "",
    status: "sent",
    reason: "",
    owner_confirmed: false,
  });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    try {
      await createOutcome({
        shop_id: shop.id,
        referral_ref: form.referral_ref || null,
        status: form.status as Outcome["status"],
        reason: form.reason || null,
        sent_at: now,
        completed_at: form.status === "completed" ? now : null,
        owner_confirmed: form.owner_confirmed && form.status === "completed",
        confirmed_at: form.owner_confirmed && form.status === "completed" ? now : null,
      });
      setForm({ referral_ref: "", status: "sent", reason: "", owner_confirmed: false });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record the outcome.");
    }
  };
  return (
    <Section title="Outcomes and fees (founding terms)">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
        <div className="border rounded-md p-3">
          <p className="text-2xl font-heading font-semibold">{feeSummary?.free_completions_remaining ?? 5}</p>
          <p className="text-xs text-muted-foreground">Free completions remaining</p>
        </div>
        <div className="border rounded-md p-3">
          <p className="text-2xl font-heading font-semibold">{feeNow.confirmedInMonth}</p>
          <p className="text-xs text-muted-foreground">Confirmed completions, {currentMonth}</p>
        </div>
        <div className="border rounded-md p-3">
          <p className="text-2xl font-heading font-semibold">${feeNow.feeOwed.toFixed(2)}</p>
          <p className="text-xs text-muted-foreground">Fee owed, {currentMonth}</p>
        </div>
        <div className="border rounded-md p-3">
          <p className="text-2xl font-heading font-semibold">${feeNow.distanceToCap.toFixed(2)}</p>
          <p className="text-xs text-muted-foreground">Distance to the $299 cap</p>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        First five owner-confirmed completions are free, then $50 each, capped at $299 a month.
        No fee is ever charged on an unconfirmed completion.
      </p>
      {outcomes.length === 0 && <p className="text-sm text-muted-foreground">No outcomes recorded yet.</p>}
      {outcomes.map((o) => (
        <p key={o.id} className="text-sm">
          <Badge variant="outline" className="capitalize mr-2">{o.status.replace("_", " ")}</Badge>
          {o.referral_ref || "Referral"}
          {o.owner_confirmed ? " · owner confirmed" : ""}
          {o.reason ? ` · ${o.reason}` : ""}
          <span className="text-muted-foreground"> · {new Date(o.created_at).toLocaleDateString()}</span>
        </p>
      ))}
      {canWrite && (
        <form onSubmit={add} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Input placeholder="Referral ref" value={form.referral_ref}
            onChange={(e) => setForm({ ...form, referral_ref: e.target.value })} />
          <select className={selectCls} value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })} aria-label="Outcome status">
            <option value="sent">Sent</option>
            <option value="accepted">Accepted</option>
            <option value="completed">Completed</option>
            <option value="not_completed">Not completed</option>
          </select>
          <Input placeholder="Reason (if known)" value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.owner_confirmed}
              onChange={(e) => setForm({ ...form, owner_confirmed: e.target.checked })} />
            Owner confirmed
          </label>
          <Button type="submit" size="sm"><Plus className="h-4 w-4 mr-1" /> Record outcome</Button>
        </form>
      )}
    </Section>
  );
}

function DeclinesSection({
  shop,
  declines,
  canWrite,
  onSaved,
  setError,
}: SectionProps & { declines: Decline[] }) {
  const [form, setForm] = useState({ category: "", reason: "", revisit_after: "" });
  const today = new Date().toISOString().slice(0, 10);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createDecline({
        shop_id: shop.id,
        category: form.category || null,
        reason: form.reason.trim(),
        revisit_after: form.revisit_after || null,
      });
      setForm({ category: "", reason: "", revisit_after: "" });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record the decline.");
    }
  };
  const resolveRevisit = async (d: Decline) => {
    try {
      await updateDecline(d.id, { revisit_resolved_at: new Date().toISOString() });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resolve the revisit.");
    }
  };
  return (
    <Section title="Declines (the objection log)">
      {declines.length === 0 && (
        <p className="text-sm text-muted-foreground">No declines recorded. Every no gets a reason in plain words.</p>
      )}
      {declines.map((d) => {
        const state = revisitState(d, today);
        return (
          <div key={d.id} className="flex items-center gap-2 flex-wrap text-sm">
            <p>
              {d.category && <Badge variant="outline" className="mr-2">{d.category}</Badge>}
              {d.reason}
              <span className="text-muted-foreground"> · {d.declined_on}</span>
              {d.revisit_after && (
                <span className="text-muted-foreground"> · Revisit after {d.revisit_after}</span>
              )}
              {state === "resolved" && (
                <span className="text-muted-foreground"> · Revisit resolved</span>
              )}
            </p>
            {state === "due" && <Badge variant="destructive">Revisit due</Badge>}
            {canWrite && d.revisit_after && state !== "resolved" && (
              <Button type="button" size="sm" variant="outline" onClick={() => resolveRevisit(d)}>
                Resolve revisit
              </Button>
            )}
          </div>
        );
      })}
      {canWrite && (
        <form onSubmit={add} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <Input placeholder="Category (optional)" value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })} />
          <Input className="sm:col-span-2" placeholder="Reason, in plain words" required value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <Input type="date" aria-label="Revisit after date (optional)" value={form.revisit_after}
            onChange={(e) => setForm({ ...form, revisit_after: e.target.value })} />
          <div className="sm:col-span-4">
            <Button type="submit" size="sm" variant="outline">
              <Plus className="h-4 w-4 mr-1" /> Record decline
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}
