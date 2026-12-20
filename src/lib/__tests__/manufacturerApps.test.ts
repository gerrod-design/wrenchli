import { describe, it, expect } from "vitest";
import {
  manufacturerAppForMake,
  manufacturerAppHref,
} from "@/lib/manufacturerApps";

// The manufacturer-app map is a trust surface: a wrong or dead link
// would put a stranger's app on the owner's own vehicle page. These
// tests pin the mapped makes, the brand-correct GM apps, the fallback
// rule (portal when no scheme is published), and the show-nothing rule
// for unmapped makes.

describe("manufacturerAppForMake", () => {
  it("resolves the makes in Gerrod's Garage", () => {
    expect(manufacturerAppForMake("BMW")?.appName).toBe("My BMW");
    expect(manufacturerAppForMake("Mercedes-Benz")?.appName).toBe(
      "Mercedes me",
    );
    expect(manufacturerAppForMake("Audi")?.appName).toBe("myAudi");
  });

  it("resolves the common connected brands", () => {
    expect(manufacturerAppForMake("Ford")?.appName).toBe("FordPass");
    expect(manufacturerAppForMake("Toyota")?.appName).toBe("Toyota app");
    expect(manufacturerAppForMake("Honda")?.appName).toBe("HondaLink");
    expect(manufacturerAppForMake("Hyundai")?.appName).toBe("MyHyundai");
    expect(manufacturerAppForMake("Kia")?.appName).toBe("Kia Access");
    expect(manufacturerAppForMake("Tesla")?.appName).toBe("Tesla app");
    expect(manufacturerAppForMake("Volkswagen")?.appName).toBe("myVW");
  });

  it("gives each GM brand its own app, not a generic GM link", () => {
    expect(manufacturerAppForMake("Chevrolet")?.appName).toBe("myChevrolet");
    expect(manufacturerAppForMake("GMC")?.appName).toBe("myGMC");
    expect(manufacturerAppForMake("Cadillac")?.appName).toBe("myCadillac");
    expect(manufacturerAppForMake("Buick")?.appName).toBe("myBuick");
    expect(manufacturerAppForMake("Chevrolet")?.webUrl).toContain(
      "chevrolet.com",
    );
    expect(manufacturerAppForMake("Cadillac")?.webUrl).toContain(
      "cadillac.com",
    );
  });

  it("tolerates spelling and case variants from decoders and owners", () => {
    expect(manufacturerAppForMake("mercedes benz")?.appName).toBe(
      "Mercedes me",
    );
    expect(manufacturerAppForMake("MERCEDES-BENZ")?.appName).toBe(
      "Mercedes me",
    );
    expect(manufacturerAppForMake("VW")?.appName).toBe("myVW");
    expect(manufacturerAppForMake(" bmw ")?.appName).toBe("My BMW");
  });

  it("returns null for unmapped makes and empty input — the UI shows nothing", () => {
    expect(manufacturerAppForMake("Yugo")).toBeNull();
    expect(manufacturerAppForMake("Rivian")).toBeNull();
    expect(manufacturerAppForMake("")).toBeNull();
    expect(manufacturerAppForMake(null)).toBeNull();
    expect(manufacturerAppForMake(undefined)).toBeNull();
  });

  it("labels every entry as an Open link and carries a source note", () => {
    for (const make of ["BMW", "Ford", "Tesla", "Kia"]) {
      const app = manufacturerAppForMake(make)!;
      expect(app.openLabel).toBe(`Open ${app.appName}`);
      expect(app.source.length).toBeGreaterThan(0);
      expect(app.webUrl.startsWith("https://")).toBe(true);
    }
  });
});

describe("manufacturerAppHref", () => {
  it("prefers the published app link and falls back to the portal", () => {
    const bmw = manufacturerAppForMake("BMW")!;
    expect(bmw.deepLink).toBe("https://open.bmwusa.com");
    expect(manufacturerAppHref(bmw)).toBe("https://open.bmwusa.com");

    const audi = manufacturerAppForMake("Audi")!;
    expect(audi.deepLink).toBeNull();
    expect(manufacturerAppHref(audi)).toBe("https://my.audi.com");
  });

  it("never produces a custom URL scheme — links are https only", () => {
    for (const make of [
      "BMW",
      "Mercedes-Benz",
      "Audi",
      "Ford",
      "Chevrolet",
      "GMC",
      "Cadillac",
      "Buick",
      "Toyota",
      "Honda",
      "Hyundai",
      "Kia",
      "Tesla",
      "Volkswagen",
    ]) {
      const app = manufacturerAppForMake(make)!;
      expect(manufacturerAppHref(app).startsWith("https://")).toBe(true);
    }
  });
});
