import { useEffect, useState } from "react";
import ShopCard, { type Shop } from "./ShopCard";
import { getShopCapabilities } from "@/lib/journeyPlanData";
import { fetchShopOpenings, openingLine, type ShopOpening } from "@/lib/capacity";
import { Loader2, MapPinOff, MessageSquarePlus, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "react-router-dom";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Building2, Wrench, LayoutGrid } from "lucide-react";
import RecommendShopModal from "@/components/recommend/RecommendShopModal";

export type ShopFilter = "all" | "shops" | "dealers";

interface ShopListProps {
  shops: Shop[];
  loading?: boolean;
  onShopSelect?: (shop: Shop) => void;
  searchedZip?: string;
  filter?: ShopFilter;
  onFilterChange?: (filter: ShopFilter) => void;
}

export default function ShopList({ shops, loading, onShopSelect, searchedZip, filter = "all", onFilterChange }: ShopListProps) {
  const [recommendOpen, setRecommendOpen] = useState(false);
  // Declared shop capabilities (loaner cars, shuttle, pickup & delivery,
  // mobile service) — fetched per shop; a shop shows a capability badge only
  // when it has actually declared that capability.
  const [capabilitiesByShop, setCapabilitiesByShop] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        shops.map(async (s) => [s.id, await getShopCapabilities(s.id)] as const),
      );
      if (!cancelled) setCapabilitiesByShop(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [shops]);

  // Confirmed capacity openings (piece 1): a shop shows a capacity line only
  // when it has a capacity record. Any failure leaves the map empty and the
  // cards render exactly as before; this display must never break the list.
  const [openingsByShop, setOpeningsByShop] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    const ids = shops
      .map((s) => s.id)
      .filter((id) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
      );
    if (ids.length === 0) return;

    (async () => {
      try {
        const openings: Map<string, ShopOpening> = await fetchShopOpenings(ids);
        if (cancelled) return;
        const entries = Array.from(openings.entries()).map(
          ([shopId, opening]) => [shopId, openingLine(opening, new Date())] as const,
        );
        setOpeningsByShop(Object.fromEntries(entries));
      } catch {
        if (!cancelled) setOpeningsByShop({});
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shops]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-accent" />
      </div>
    );
  }

  if (shops.length === 0) {
    return (
      <div className="text-center py-12 px-4">
        <div className="mx-auto w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <MapPinOff className="h-8 w-8 text-muted-foreground" />
        </div>
        <h3 className="text-xl font-heading font-semibold mb-2">
          No Shops Found{searchedZip ? ` Near ${searchedZip}` : ""}
        </h3>
        <p className="text-muted-foreground max-w-md mx-auto mb-6">
          We're now enrolling independent shops and dealership service departments nationally in our free referral pilot — Wrenchli has no partner shops right now. The listings above are reference-only. Save your assessment to share with whichever qualified mechanic you trust.
        </p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center items-center mb-8">
          <Button variant="default" className="gap-2" onClick={() => setRecommendOpen(true)}>
            <MessageSquarePlus className="h-4 w-4" />
            Recommend a Shop
          </Button>
          <RecommendShopModal open={recommendOpen} onClose={() => setRecommendOpen(false)} />
          <Link to="/vehicle-insights">
            <Button variant="outline" className="gap-2">
              Get a Quote Instead
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>

      </div>
    );
  }

  const repairShops = shops.filter((s) => !s.is_dealer);
  const dealers = shops.filter((s) => s.is_dealer);

  const filteredShops = filter === "shops" ? repairShops
    : filter === "dealers" ? dealers
    : shops;

  return (
    <div className="space-y-4">
      {/* FTC Material Connection Disclosure */}
      <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
        Wrenchli is now enrolling shops in its free referral pilot. Wrenchli has no partner shops yet — any shops shown are for reference only, Wrenchli has no business relationship with them, and this does not affect the content of your symptom assessment.
      </p>
      
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
        <h2 className="font-heading text-xl font-semibold">
          {filteredShops.length} {filteredShops.length === 1 ? "Result" : "Results"} Found
          {dealers.length > 0 && filter === "all" && (
            <span className="text-sm font-normal text-muted-foreground ml-2">
              ({repairShops.length} shops · {dealers.length} dealers)
            </span>
          )}
        </h2>
        {onFilterChange && dealers.length > 0 && (
          <ToggleGroup
            type="single"
            value={filter}
            onValueChange={(v) => v && onFilterChange(v as ShopFilter)}
            className="bg-muted rounded-lg p-0.5"
          >
            <ToggleGroupItem value="all" aria-label="Show all" className="gap-1.5 text-xs px-3 h-8 data-[state=on]:bg-background data-[state=on]:shadow-sm rounded-md">
              <LayoutGrid className="h-3.5 w-3.5" />
              All
            </ToggleGroupItem>
            <ToggleGroupItem value="shops" aria-label="Shops only" className="gap-1.5 text-xs px-3 h-8 data-[state=on]:bg-background data-[state=on]:shadow-sm rounded-md">
              <Wrench className="h-3.5 w-3.5" />
              Shops
            </ToggleGroupItem>
            <ToggleGroupItem value="dealers" aria-label="Dealers only" className="gap-1.5 text-xs px-3 h-8 data-[state=on]:bg-background data-[state=on]:shadow-sm rounded-md">
              <Building2 className="h-3.5 w-3.5" />
              Dealers
            </ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>
      <div className="grid gap-4 md:gap-5">
        {filteredShops.map((shop) => (
          <div
            key={shop.id}
            onClick={() => onShopSelect?.(shop)}
            className={onShopSelect ? "cursor-pointer" : ""}
          >
            <ShopCard shop={shop} capabilities={capabilitiesByShop[shop.id]} capacityLine={openingsByShop[shop.id]} />
          </div>
        ))}
      </div>
    </div>
  );
}
