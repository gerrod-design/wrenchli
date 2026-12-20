import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import VehicleSilhouette, {
  bodyGradientStops,
  mapBodyClass,
  type BodyType,
} from "@/components/vehicle/VehicleSilhouette";

const ALL_TYPES: BodyType[] = [
  "sedan",
  "suv",
  "truck",
  "coupe",
  "hatchback",
  "convertible",
  "wagon",
  "van",
  "minivan",
];

describe("VehicleSilhouette gradient IDs", () => {
  it("gives every instance unique gradient IDs, even for the same body type and color", () => {
    const { container } = render(
      <>
        <VehicleSilhouette bodyType="suv" color="#c0c0c0" />
        <VehicleSilhouette bodyType="suv" color="#c0c0c0" />
        <VehicleSilhouette bodyType="sedan" color="#b91c1c" />
      </>
    );

    const ids = Array.from(container.querySelectorAll("linearGradient")).map((g) => g.id);
    expect(ids.length).toBeGreaterThanOrEqual(9); // 3 gradients per instance
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("points each instance's body fill at a gradient defined in its own svg", () => {
    const { container } = render(
      <>
        <VehicleSilhouette bodyType="suv" color="#c0c0c0" />
        <VehicleSilhouette bodyType="suv" color="#1e40af" />
      </>
    );

    const svgs = Array.from(container.querySelectorAll("svg"));
    expect(svgs).toHaveLength(2);
    for (const svg of svgs) {
      const localIds = new Set(Array.from(svg.querySelectorAll("linearGradient")).map((g) => g.id));
      const fills = Array.from(svg.querySelectorAll("path"))
        .map((p) => p.getAttribute("fill") ?? "")
        .filter((f) => f.startsWith("url(#"));
      expect(fills.length).toBeGreaterThan(0);
      for (const fill of fills) {
        const ref = fill.slice(5, -1);
        expect(localIds.has(ref)).toBe(true);
      }
    }
  });
});

describe("VehicleSilhouette body types", () => {
  it("renders every supported body type", () => {
    for (const bodyType of ALL_TYPES) {
      const { container, unmount } = render(<VehicleSilhouette bodyType={bodyType} />);
      expect(container.querySelector("svg")).not.toBeNull();
      // Each drawing has at least the body, one glass segment, and two wheels.
      expect(container.querySelectorAll("path").length).toBeGreaterThanOrEqual(5);
      expect(container.querySelectorAll("circle").length).toBeGreaterThanOrEqual(6);
      unmount();
    }
  });

  it("falls back to the sedan drawing for an unknown body type", () => {
    const { container } = render(<VehicleSilhouette bodyType="hovercraft" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("bodyGradientStops", () => {
  it("returns four stops that run lighter at the top to darker at the bottom", () => {
    const stops = bodyGradientStops("#6b6b6b");
    expect(stops).toHaveLength(4);
    const lum = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return (n >> 16) + ((n >> 8) & 0xff) + (n & 0xff);
    };
    expect(lum(stops[0])).toBeGreaterThan(lum(stops[1]));
    expect(lum(stops[1])).toBeGreaterThan(lum(stops[2]));
    expect(lum(stops[2])).toBeGreaterThan(lum(stops[3]));
  });

  it("passes an invalid color through unchanged", () => {
    expect(bodyGradientStops("not-a-color")).toEqual([
      "not-a-color",
      "not-a-color",
      "not-a-color",
      "not-a-color",
    ]);
  });
});

describe("mapBodyClass", () => {
  it("still maps known classes and defaults to sedan", () => {
    expect(mapBodyClass("Sport Utility Vehicle")).toBe("suv");
    expect(mapBodyClass("Pickup Truck")).toBe("truck");
    expect(mapBodyClass("Motorcycle")).toBe("sedan");
  });
});
