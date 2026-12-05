import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Plus } from "lucide-react";
import {
  createPursuit,
  createSavedView,
  createShop,
  deleteSavedView,
  fetchAllShops,
  fetchAllTouches,
  fetchPursuits,
  fetchSavedViews,
  fetchShopCount,
  fetchTasks,
} from "@/lib/crm/api";
import PulseCheck from "./PulseCheck";
import { StalenessBadge } from "./StalenessBadge";
import { lastTouchAtByShop } from "@/lib/crm/staleness";
import { capacityFreshness } from "@/lib/crm/fees";
import {
  EMPTY_BOARD_FILTERS,
  UNSPECIFIED,
  distinctFieldValues,
  filterShops,
  filtersActive,
  hasMissingField,
  segmentLabel,
  sortShops,
  type BoardFilters,
  type BoardSort,
} from "@/lib/crm/labels";
import type { CrmTask, Pursuit, SavedView, Shop, Touch } from "@/lib/crm/types";
import { useCrmAccess } from "./CrmGuard";
import { usePulseDataLoading } from "./CrmLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectCls =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export function FreshnessBadge({ confirmedAt }: { confirmedAt: string | null }) {
  const state = capacityFreshness(confirmedAt);
  if (state === "never")
    return <Badge variant="destructive">Capacity never confirmed</Badge>;
  if (state === "stale") return <Badge variant="destructive">Capacity stale</Badge>;
  return <Badge variant="secondary">Capacity confirmed</Badge>;
}

export function StepChip({ step }: { step: string }) {
  return (
    <Badge variant="outline" className="capitalize">
      {step}
    </Badge>
  );
}

function ShopCard({
  shop,
  pursuit,
  tasks,
  lastTouchAt,
}: {
  shop: Shop;
  pursuit?: Pursuit;
  tasks: CrmTask[];
  lastTouchAt: string | null;
}) {
  return (
    <Card className="hover:shadow transition-shadow">
      <CardContent className="pt-4 space-y-2">
        {shop.google_photo_reference && /^https?:\/\//i.test(shop.google_photo_reference) && (
          <img
            src={shop.google_photo_reference}
            alt={`${shop.name} storefront, from its Google listing`}
            className="w-full h-28 object-cover rounded-md border"
            loading="lazy"
          />
        )}
        <Link to={`/crm/shops/${shop.id}`} className="font-heading font-semibold hover:underline">
          {shop.name}
        </Link>
        {(shop.google_maps_url || shop.street_view_url) && (
          <p className="text-xs text-muted-foreground flex gap-2">
            {shop.google_maps_url && (
              <a href={shop.google_maps_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                Google Maps
              </a>
            )}
            {shop.street_view_url && (
              <a href={shop.street_view_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                Street View
              </a>
            )}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {[shop.city, shop.state, shop.zip].filter(Boolean).join(", ") || "Location not recorded"}
          {shop.phone ? ` · ${shop.phone}` : ""}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          {pursuit ? <StepChip step={pursuit.current_step} /> : <Badge variant="destructive">No pursuit</Badge>}
          <FreshnessBadge confirmedAt={shop.capacity_confirmed_at} />
          {pursuit && (
            <StalenessBadge pursuit={pursuit} tasks={tasks} lastTouchAt={lastTouchAt} />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Prospecting board: the target universe, grouped by segment. Coverage is
 * the measure: what has been researched, touched, and decided, and what is
 * still untouched. Filters and sorting run against the full universe
 * (fetchAllShops), never against a single loaded page of it.
 */
export default function CrmBoard() {
  const access = useCrmAccess();
  const canWrite = access.role === "operator" || access.role === "owner";
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopCount, setShopCount] = useState(0);
  const [pursuits, setPursuits] = useState<Pursuit[]>([]);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: "", segment: "", city: "", state: "", zip: "", phone: "" });
  const [saving, setSaving] = useState(false);
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_BOARD_FILTERS);
  const [sort, setSort] = useState<BoardSort>("default");
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [views, setViews] = useState<SavedView[]>([]);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [viewName, setViewName] = useState("");
  const [savingView, setSavingView] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p, total, t, tch] = await Promise.all([
        fetchAllShops(),
        fetchPursuits(),
        fetchShopCount(),
        fetchTasks(),
        fetchAllTouches(),
      ]);
      setShops(s);
      setShopCount(total);
      setPursuits(p);
      setTasks(t);
      setTouches(tch);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load the board.");
    } finally {
      setLoading(false);
    }
    // Saved views are an enhancement layered on the board; a failure to
    // load them must never take the board itself down.
    fetchSavedViews()
      .then(setViews)
      .catch(() => setViews([]));
  }, []);

  const updateFilters = (f: BoardFilters) => {
    setFilters(f);
    setActiveViewId(null);
  };

  const applyView = (view: SavedView) => {
    setFilters({ ...EMPTY_BOARD_FILTERS, ...view.filters });
    setSort((view.sort as BoardSort) || "default");
    setActiveViewId(view.id);
  };

  const saveView = async () => {
    const name = viewName.trim();
    if (!name) return;
    setSavingView(true);
    try {
      const created = await createSavedView({ name, filters, sort });
      setViews((v) => [...v, created].sort((a, b) => a.name.localeCompare(b.name)));
      setActiveViewId(created.id);
      setViewName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save the view.");
    } finally {
      setSavingView(false);
    }
  };

  const removeView = async (view: SavedView) => {
    try {
      await deleteSavedView(view.id);
      setViews((v) => v.filter((x) => x.id !== view.id));
      if (activeViewId === view.id) setActiveViewId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete the view.");
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  const stepByShop = useMemo(() => {
    const map = new Map<string, Pursuit>();
    for (const p of pursuits) {
      if (p.status !== "open") continue;
      const existing = map.get(p.shop_id);
      if (!existing || p.created_at > existing.created_at) map.set(p.shop_id, p);
    }
    return map;
  }, [pursuits]);

  const lastTouchByShop = useMemo(() => lastTouchAtByShop(touches), [touches]);

  const filterOptions = useMemo(
    () => ({
      cities: distinctFieldValues(shops, "city"),
      counties: distinctFieldValues(shops, "county"),
      brands: distinctFieldValues(shops, "brand"),
      cityMissing: hasMissingField(shops, "city"),
      countyMissing: hasMissingField(shops, "county"),
    }),
    [shops],
  );

  const filtering = filtersActive(filters);
  const visible = useMemo(
    () => sortShops(filterShops(shops, filters), sort),
    [shops, filters, sort],
  );

  const groups = useMemo(() => {
    const map = new Map<string, Shop[]>();
    for (const s of visible) {
      const key = s.segment || "No segment yet";
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.entries()].sort((a, b) =>
      segmentLabel(a[0]).localeCompare(segmentLabel(b[0])),
    );
  }, [visible]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const shop = await createShop({
        name: form.name.trim(),
        segment: form.segment.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        zip: form.zip.trim() || null,
        phone: form.phone.trim() || null,
      });
      await createPursuit({ shop_id: shop.id, title: `${shop.name} pilot`, kind: "initial" });
      setForm({ name: "", segment: "", city: "", state: "", zip: "", phone: "" });
      setShowForm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to add the shop.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Loading the target universe…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Prospecting board</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {filtering ? (
              <>
                {visible.length} of {shopCount}{" "}
                {shopCount === 1 ? "account" : "accounts"} in the target universe match
                the current filters.
              </>
            ) : (
              <>
                {shopCount} {shopCount === 1 ? "account" : "accounts"} in the target universe.
              </>
            )}{" "}
            A shop with no pursuit has not been decided yet.
          </p>
        </div>
        {canWrite && (
          <Button onClick={() => setShowForm((v) => !v)}>
            <Plus className="h-4 w-4 mr-1" /> Add target
          </Button>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <PulseCheck />

      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="space-y-1">
            <Label htmlFor="bf-search">Search by name</Label>
            <Input
              id="bf-search"
              type="search"
              placeholder="Type a shop name…"
              value={filters.search}
              onChange={(e) => updateFilters({ ...filters, search: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <Label htmlFor="bf-category">Category</Label>
              <select
                id="bf-category"
                className={selectCls}
                value={filters.category}
                onChange={(e) => updateFilters({ ...filters, category: e.target.value })}
              >
                <option value="all">All categories</option>
                <option value="dealership">Dealership</option>
                <option value="independent_repair">Independent Repair</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bf-city">City</Label>
              <select
                id="bf-city"
                className={selectCls}
                value={filters.city}
                onChange={(e) => updateFilters({ ...filters, city: e.target.value })}
              >
                <option value="all">All cities</option>
                {filterOptions.cities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
                {filterOptions.cityMissing && <option value={UNSPECIFIED}>Not recorded</option>}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bf-county">County</Label>
              <select
                id="bf-county"
                className={selectCls}
                value={filters.county}
                onChange={(e) => updateFilters({ ...filters, county: e.target.value })}
              >
                <option value="all">All counties</option>
                {filterOptions.counties.map((county) => (
                  <option key={county} value={county}>
                    {county}
                  </option>
                ))}
                {filterOptions.countyMissing && <option value={UNSPECIFIED}>Not recorded</option>}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bf-brand">Brand</Label>
              <select
                id="bf-brand"
                className={selectCls}
                value={filters.brand}
                onChange={(e) => updateFilters({ ...filters, brand: e.target.value })}
              >
                <option value="all">All brands</option>
                {filterOptions.brands.map((brand) => (
                  <option key={brand} value={brand}>
                    {brand}
                  </option>
                ))}
                <option value={UNSPECIFIED}>Unspecified</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bf-sort">Sort</Label>
              <select
                id="bf-sort"
                className={selectCls}
                value={sort}
                onChange={(e) => { setSort(e.target.value as BoardSort); setActiveViewId(null); }}
              >
                <option value="default">Default ranking</option>
                <option value="name">Name</option>
                <option value="city">City</option>
              </select>
            </div>
          </div>
          {filtering && (
            <div className="mt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => updateFilters(EMPTY_BOARD_FILTERS)}
              >
                Clear filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap" role="tablist" aria-label="Saved views">
          <Button
            size="sm"
            variant={activeViewId === null ? "default" : "outline"}
            onClick={() => {
              setActiveViewId(null);
              setFilters(EMPTY_BOARD_FILTERS);
              setSort("default");
            }}
          >
            All shops
          </Button>
          {views.map((view) => (
            <span key={view.id} className="inline-flex items-center gap-1">
              <Button
                size="sm"
                variant={activeViewId === view.id ? "default" : "outline"}
                onClick={() => applyView(view)}
              >
                {view.name}
              </Button>
              {canWrite && activeViewId === view.id && (
                <Button size="sm" variant="ghost" onClick={() => removeView(view)} aria-label={`Delete view ${view.name}`}>
                  Delete
                </Button>
              )}
            </span>
          ))}
        </div>
        {canWrite && (
          <div className="flex items-center gap-2 flex-wrap">
            <Input
              className="max-w-xs"
              placeholder="Name this view, e.g. Detroit independents, not yet engaged"
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              aria-label="Saved view name"
            />
            <Button size="sm" variant="outline" onClick={saveView} disabled={savingView || !viewName.trim()}>
              {savingView ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save current view"}
            </Button>
          </div>
        )}
      </div>

      {showForm && canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">New target account</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label htmlFor="nb-name">Shop name</Label>
                <Input id="nb-name" required value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="nb-segment">Segment</Label>
                <Input id="nb-segment" value={form.segment}
                  onChange={(e) => setForm({ ...form, segment: e.target.value })}
                  placeholder="e.g. Independent repair shop, east-side Detroit" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="nb-phone">Phone</Label>
                <Input id="nb-phone" value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="nb-city">City</Label>
                <Input id="nb-city" value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="nb-state">State</Label>
                <Input id="nb-state" value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="nb-zip">ZIP</Label>
                <Input id="nb-zip" value={form.zip}
                  onChange={(e) => setForm({ ...form, zip: e.target.value })} />
              </div>
              <div className="sm:col-span-3">
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add to the universe"}
                </Button>
                <p className="text-xs text-muted-foreground mt-2">
                  Adding a target also opens its first pursuit at the Target step. Unknowns stay blank.
                </p>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {shops.length === 0 && (
        <p className="text-muted-foreground">No accounts yet. Add the first target to begin.</p>
      )}

      {shops.length > 0 && visible.length === 0 && (
        <p className="text-muted-foreground">No accounts match the current filters.</p>
      )}

      {sort === "default"
        ? groups.map(([segment, list]) => (
            <section key={segment} className="space-y-3">
              <h2 className="font-heading text-lg font-medium">{segmentLabel(segment)}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {list.map((shop) => (
                  <ShopCard
                    key={shop.id}
                    shop={shop}
                    pursuit={stepByShop.get(shop.id)}
                    tasks={stepByShop.get(shop.id) ? tasks.filter((t) => t.pursuit_id === stepByShop.get(shop.id)?.id) : []}
                    lastTouchAt={lastTouchByShop.get(shop.id) ?? null}
                  />
                ))}
              </div>
            </section>
          ))
        : visible.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-heading text-lg font-medium">
                {sort === "name" ? "Sorted by name" : "Sorted by city"}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {visible.map((shop) => (
                  <ShopCard
                    key={shop.id}
                    shop={shop}
                    pursuit={stepByShop.get(shop.id)}
                    tasks={stepByShop.get(shop.id) ? tasks.filter((t) => t.pursuit_id === stepByShop.get(shop.id)?.id) : []}
                    lastTouchAt={lastTouchByShop.get(shop.id) ?? null}
                  />
                ))}
              </div>
            </section>
          )}
    </div>
  );
}
