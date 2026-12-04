// Display labels for shop category codes, plus the prospecting board's
// filter and sort helpers. The database stores segment and kind as codes
// ("dealership", "independent_repair", "dealer", "shop"); the CRM UI must
// never show those raw codes, so every surface that names a shop's
// category goes through this one mapping.

import type { Shop } from "./types";

export const SEGMENT_LABELS: Record<string, string> = {
  dealership: "Dealership",
  independent_repair: "Independent Repair",
};

export const KIND_LABELS: Record<string, string> = {
  dealer: "Dealership",
  shop: "Independent Repair",
  fleet: "Fleet",
  insurer: "Insurer",
  other: "Other",
};

/** Label for a stored segment value. Free-text segments (entered by hand
 * before segments were coded) are shown as written; a missing segment
 * reads as "No segment yet". */
export function segmentLabel(segment: string | null | undefined): string {
  if (!segment) return "No segment yet";
  return SEGMENT_LABELS[segment] ?? segment;
}

/** Label for a stored shop kind. */
export function kindLabel(kind: string | null | undefined): string {
  if (!kind) return "Unspecified";
  return KIND_LABELS[kind] ?? kind;
}

export type ShopCategory = "dealership" | "independent_repair";

/** The board's two filterable categories for a shop: the coded segment
 * wins; the kind is the fallback for shops whose segment is missing or
 * free text. Returns null for shops in neither category (fleet, insurer). */
export function shopCategory(shop: Pick<Shop, "segment" | "kind">): ShopCategory | null {
  if (shop.segment === "dealership" || shop.segment === "independent_repair") {
    return shop.segment;
  }
  if (shop.kind === "dealer") return "dealership";
  if (shop.kind === "shop") return "independent_repair";
  return null;
}

/** The single category label a surface should show for a shop. */
export function categoryLabel(shop: Pick<Shop, "segment" | "kind">): string {
  const category = shopCategory(shop);
  if (category) return SEGMENT_LABELS[category];
  const seg = segmentLabel(shop.segment);
  return seg !== "No segment yet" ? seg : kindLabel(shop.kind);
}

// --- Prospecting board filters and sorting -------------------------------

/** Filter value meaning "the field is not recorded for this shop". */
export const UNSPECIFIED = "__unspecified";

export interface BoardFilters {
  category: string; // "all" or a ShopCategory
  city: string; // "all", a city name, or UNSPECIFIED
  county: string; // "all", a county name, or UNSPECIFIED
  brand: string; // "all", a brand name, or UNSPECIFIED
  search: string; // free text matched against the shop name; "" matches all
}

export const EMPTY_BOARD_FILTERS: BoardFilters = {
  category: "all",
  city: "all",
  county: "all",
  brand: "all",
  search: "",
};

export function filtersActive(filters: BoardFilters): boolean {
  return (
    filters.category !== "all" ||
    filters.city !== "all" ||
    filters.county !== "all" ||
    filters.brand !== "all" ||
    filters.search.trim() !== ""
  );
}

/** Name search: every word of the query must appear in the shop's name,
 *  case-insensitively and in any order, so "clinic royal" finds
 *  "Royal Auto Clinic". An empty or blank query matches every shop. */
export function nameMatches(name: string, query: string): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = name.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function fieldMatches(value: string | null, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === UNSPECIFIED) return !value;
  return value === filter;
}

export function filterShops(shops: Shop[], filters: BoardFilters): Shop[] {
  return shops.filter((shop) => {
    if (filters.category !== "all" && shopCategory(shop) !== filters.category) return false;
    if (!fieldMatches(shop.city, filters.city)) return false;
    if (!fieldMatches(shop.county, filters.county)) return false;
    if (!fieldMatches(shop.brand, filters.brand)) return false;
    if (!nameMatches(shop.name, filters.search)) return false;
    return true;
  });
}

export type BoardSort = "default" | "name" | "city";

/** "default" keeps the board's existing order (name order from the query,
 * grouped by segment at render). "name" and "city" return a flat sorted
 * copy; the input array is never mutated. */
export function sortShops(shops: Shop[], sort: BoardSort): Shop[] {
  if (sort === "default") return shops;
  const sorted = [...shops];
  if (sort === "name") {
    sorted.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    sorted.sort(
      (a, b) =>
        (a.city ?? "").localeCompare(b.city ?? "") || a.name.localeCompare(b.name),
    );
  }
  return sorted;
}

/** Sorted distinct recorded values of a shop field, for filter menus. */
export function distinctFieldValues(
  shops: Shop[],
  field: "city" | "county" | "brand",
): string[] {
  const values = new Set<string>();
  for (const shop of shops) {
    const v = shop[field];
    if (v) values.add(v);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

/** Whether any shop has no recorded value for the field (the filter menu
 * then needs its "Unspecified" entry). */
export function hasMissingField(shops: Shop[], field: "city" | "county" | "brand"): boolean {
  return shops.some((shop) => !shop[field]);
}
