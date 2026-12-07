import { describe, expect, it } from "vitest";
import {
  EMPTY_BOARD_FILTERS,
  UNSPECIFIED,
  categoryLabel,
  distinctFieldValues,
  filterShops,
  filtersActive,
  hasMissingField,
  kindLabel,
  segmentLabel,
  shopCategory,
  sortShops,
  type BoardFilters,
} from "../labels";
import type { Shop } from "../types";

function shop(partial: Partial<Shop>): Shop {
  return {
    id: partial.id ?? "s1",
    name: "Shop",
    kind: "shop",
    segment: null,
    address: null,
    city: null,
    state: null,
    zip: null,
    phone: null,
    email: null,
    website: null,
    capacity_bays: null,
    capacity_techs: null,
    capacity_weekly_ceiling: null,
    capacity_notes: null,
    capacity_confirmed_at: null,
    service_provider_id: null,
    county: null,
    brand: null,
    google_place_id: null,
    google_photo_reference: null,
    google_maps_url: null,
    street_view_url: null,
    photo_source: null,
    photo_captured_at: null,
    notes: null,
    created_at: "2026-12-03T00:00:00Z",
    updated_at: "2026-12-03T00:00:00Z",
    ...partial,
  };
}

describe("segment and kind labels", () => {
  it("maps the stored segment codes to display labels", () => {
    expect(segmentLabel("dealership")).toBe("Dealership");
    expect(segmentLabel("independent_repair")).toBe("Independent Repair");
  });

  it("maps shop kinds to the same category labels", () => {
    expect(kindLabel("dealer")).toBe("Dealership");
    expect(kindLabel("shop")).toBe("Independent Repair");
    expect(kindLabel("fleet")).toBe("Fleet");
  });

  it("never shows a raw code with an underscore", () => {
    for (const v of ["dealership", "independent_repair"]) {
      expect(segmentLabel(v)).not.toContain("_");
    }
    expect(kindLabel("shop")).not.toContain("_");
  });

  it("shows free-text segments as written and missing ones as unset", () => {
    expect(segmentLabel("East-side Detroit independents")).toBe(
      "East-side Detroit independents",
    );
    expect(segmentLabel(null)).toBe("No segment yet");
    expect(segmentLabel("")).toBe("No segment yet");
  });
});

describe("shopCategory and categoryLabel", () => {
  it("prefers the coded segment", () => {
    expect(shopCategory(shop({ segment: "dealership", kind: "shop" }))).toBe("dealership");
    expect(shopCategory(shop({ segment: "independent_repair", kind: "dealer" }))).toBe(
      "independent_repair",
    );
  });

  it("falls back to kind when the segment is missing or free text", () => {
    expect(shopCategory(shop({ segment: null, kind: "dealer" }))).toBe("dealership");
    expect(shopCategory(shop({ segment: "hand-written note", kind: "shop" }))).toBe(
      "independent_repair",
    );
    expect(shopCategory(shop({ segment: null, kind: "fleet" }))).toBeNull();
  });

  it("labels a shop with one category name", () => {
    expect(categoryLabel(shop({ segment: "dealership", kind: "dealer" }))).toBe("Dealership");
    expect(categoryLabel(shop({ segment: null, kind: "shop" }))).toBe("Independent Repair");
  });
});

const universe: Shop[] = [
  shop({ id: "a", name: "Alpha Auto", kind: "shop", segment: "independent_repair", city: "Detroit", county: "Wayne", brand: null }),
  shop({ id: "b", name: "Beta Motors", kind: "dealer", segment: "dealership", city: "Detroit", county: "Wayne", brand: "Ford" }),
  shop({ id: "c", name: "City Cars", kind: "dealer", segment: "dealership", city: "Ann Arbor", county: "Washtenaw", brand: null }),
  shop({ id: "d", name: "Delta Repair", kind: "shop", segment: null, city: null, county: null, brand: null }),
];

const withFilters = (partial: Partial<BoardFilters>): BoardFilters => ({
  ...EMPTY_BOARD_FILTERS,
  ...partial,
});

describe("filterShops", () => {
  it("returns the full set when no filter is active", () => {
    expect(filterShops(universe, EMPTY_BOARD_FILTERS)).toHaveLength(4);
    expect(filtersActive(EMPTY_BOARD_FILTERS)).toBe(false);
  });

  it("filters by category, using kind when segment is missing", () => {
    const dealers = filterShops(universe, withFilters({ category: "dealership" }));
    expect(dealers.map((s) => s.id)).toEqual(["b", "c"]);
    const independents = filterShops(universe, withFilters({ category: "independent_repair" }));
    expect(independents.map((s) => s.id)).toEqual(["a", "d"]);
  });

  it("filters by city and county", () => {
    expect(filterShops(universe, withFilters({ city: "Detroit" })).map((s) => s.id)).toEqual(["a", "b"]);
    expect(filterShops(universe, withFilters({ county: "Washtenaw" })).map((s) => s.id)).toEqual(["c"]);
  });

  it("brand Unspecified matches dealers with no brand recorded", () => {
    expect(filterShops(universe, withFilters({ brand: UNSPECIFIED })).map((s) => s.id)).toEqual(["a", "c", "d"]);
    expect(filterShops(universe, withFilters({ brand: "Ford" })).map((s) => s.id)).toEqual(["b"]);
  });

  it("combines filters", () => {
    const out = filterShops(universe, withFilters({ category: "dealership", city: "Detroit" }));
    expect(out.map((s) => s.id)).toEqual(["b"]);
    expect(filtersActive(withFilters({ city: "Detroit" }))).toBe(true);
  });

  it("searches by shop name, case-insensitively", () => {
    expect(filterShops(universe, withFilters({ search: "alpha" })).map((s) => s.id)).toEqual(["a"]);
    expect(filterShops(universe, withFilters({ search: "MOTORS" })).map((s) => s.id)).toEqual(["b"]);
    expect(filterShops(universe, withFilters({ search: "no such shop" }))).toHaveLength(0);
  });

  it("name search matches every query word in any order", () => {
    expect(filterShops(universe, withFilters({ search: "cars city" })).map((s) => s.id)).toEqual(["c"]);
    expect(filterShops(universe, withFilters({ search: "delta repair" })).map((s) => s.id)).toEqual(["d"]);
  });

  it("a blank search matches everything and does not activate the filters", () => {
    expect(filterShops(universe, withFilters({ search: "   " }))).toHaveLength(4);
    expect(filtersActive(withFilters({ search: "   " }))).toBe(false);
    expect(filtersActive(withFilters({ search: "alpha" }))).toBe(true);
  });

  it("name search composes with the other filters", () => {
    const out = filterShops(universe, withFilters({ search: "a", city: "Detroit" }));
    expect(out.map((s) => s.id)).toEqual(["a", "b"]);
    const none = filterShops(universe, withFilters({ search: "alpha", city: "Ann Arbor" }));
    expect(none).toHaveLength(0);
  });
});

describe("sortShops", () => {
  it("default keeps the incoming order and does not mutate", () => {
    const input = [universe[2], universe[0]];
    expect(sortShops(input, "default").map((s) => s.id)).toEqual(["c", "a"]);
    expect(input.map((s) => s.id)).toEqual(["c", "a"]);
  });

  it("sorts by name and by city then name, without mutating the input", () => {
    const input = [...universe];
    expect(sortShops(input, "name").map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    expect(sortShops(input, "city").map((s) => s.id)).toEqual(["d", "c", "a", "b"]);
    expect(input.map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("filter menu helpers", () => {
  it("lists distinct recorded values in order", () => {
    expect(distinctFieldValues(universe, "city")).toEqual(["Ann Arbor", "Detroit"]);
    expect(distinctFieldValues(universe, "brand")).toEqual(["Ford"]);
    expect(distinctFieldValues(universe, "county")).toEqual(["Washtenaw", "Wayne"]);
  });

  it("detects missing values", () => {
    expect(hasMissingField(universe, "city")).toBe(true);
    expect(hasMissingField(universe, "brand")).toBe(true);
    expect(hasMissingField([universe[0]], "city")).toBe(false);
  });
});
