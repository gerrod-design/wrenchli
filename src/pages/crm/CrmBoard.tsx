import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Plus } from "lucide-react";
import { createPursuit, createShop, fetchPursuits, fetchShopCount, fetchShops } from "@/lib/crm/api";
import PulseCheck from "./PulseCheck";
import { capacityFreshness } from "@/lib/crm/fees";
import type { Pursuit, Shop } from "@/lib/crm/types";
import { useCrmAccess } from "./CrmGuard";
import { usePulseDataLoading } from "./CrmLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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

/**
 * Prospecting board: the target universe, grouped by segment. Coverage is
 * the measure: what has been researched, touched, and decided, and what is
 * still untouched.
 */
export default function CrmBoard() {
  const access = useCrmAccess();
  const canWrite = access.role === "operator";
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopCount, setShopCount] = useState(0);
  const [pursuits, setPursuits] = useState<Pursuit[]>([]);
  const [loading, setLoading] = useState(true);
  usePulseDataLoading(loading);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: "", segment: "", city: "", state: "", zip: "", phone: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p, total] = await Promise.all([fetchShops(), fetchPursuits(), fetchShopCount()]);
      setShops(s);
      setShopCount(total);
      setPursuits(p);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load the board.");
    } finally {
      setLoading(false);
    }
  }, []);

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

  const groups = useMemo(() => {
    const map = new Map<string, Shop[]>();
    for (const s of shops) {
      const key = s.segment || "No segment yet";
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [shops]);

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
            {shopCount} {shopCount === 1 ? "account" : "accounts"} in the target universe.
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

      {groups.length === 0 && (
        <p className="text-muted-foreground">No accounts yet. Add the first target to begin.</p>
      )}

      {groups.map(([segment, list]) => (
        <section key={segment} className="space-y-3">
          <h2 className="font-heading text-lg font-medium">{segment}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {list.map((shop) => {
              const pursuit = stepByShop.get(shop.id);
              return (
                <Card key={shop.id} className="hover:shadow transition-shadow">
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
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
