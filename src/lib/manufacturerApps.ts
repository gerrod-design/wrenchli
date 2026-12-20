// Manufacturer app links for the Garage vehicle page.
//
// The owner of a connected-era car usually already has the maker's own
// app (My BMW, Mercedes me, FordPass…). The Garage links out to it so
// the two sit side by side: Wrenchli keeps the record; the maker's app
// talks to the car. This is a plain outbound link — it never implies
// Wrenchli controls, is affiliated with, or can see inside the maker's
// app, and it is separate from the Smartcar connection.
//
// Link policy (auditable, per entry `source`):
// - A deep link is used ONLY where the maker publishes the scheme or
//   universal-link domain itself.
// - Otherwise the entry links to the maker's official owner portal or
//   official app page — never a guessed URL scheme, never a third-party
//   download site.
// - A make with no entry resolves to null and the UI shows nothing:
//   no dead links, no placeholder buttons.

export interface ManufacturerApp {
  /** The maker's brand name as owners know it, e.g. "BMW". */
  makerName: string;
  /** The app's public name, e.g. "My BMW". */
  appName: string;
  /** Button text, e.g. "Open My BMW". */
  openLabel: string;
  /** Maker-published app/universal link, or null when none is published. */
  deepLink: string | null;
  /** The maker's official owner portal or app page. Always present. */
  webUrl: string;
  /** Where the link comes from, so the entry can be re-checked. */
  source: string;
}

type Entry = Omit<ManufacturerApp, "openLabel">;

function entry(e: Entry): ManufacturerApp {
  return { ...e, openLabel: `Open ${e.appName}` };
}

const ENTRIES: Record<string, ManufacturerApp> = {
  bmw: entry({
    makerName: "BMW",
    appName: "My BMW",
    // BMW's own in-car and email flows send owners to open.bmwusa.com,
    // BMW's published app-link domain: it opens My BMW when installed
    // and BMW's download page when it is not.
    deepLink: "https://open.bmwusa.com",
    webUrl: "https://www.bmwusa.com/explore/connecteddrive.html",
    source:
      "Deep link: open.bmwusa.com, the app-link domain BMW itself uses in its owner flows. Fallback: BMW USA ConnectedDrive page, bmwusa.com.",
  }),
  mercedesbenz: entry({
    makerName: "Mercedes-Benz",
    appName: "Mercedes me",
    deepLink: null,
    webUrl: "https://me.mercedes-benz.com",
    source:
      "Mercedes me portal, me.mercedes-benz.com — Mercedes-Benz's official owner portal for the Mercedes me app. No third-party URL scheme is published by Mercedes-Benz, so the portal is the link.",
  }),
  audi: entry({
    makerName: "Audi",
    appName: "myAudi",
    deepLink: null,
    webUrl: "https://my.audi.com",
    source:
      "myAudi portal, my.audi.com — Audi's official owner portal for the myAudi app. No third-party URL scheme is published by Audi, so the portal is the link.",
  }),
  ford: entry({
    makerName: "Ford",
    appName: "FordPass",
    deepLink: null,
    webUrl: "https://www.ford.com/support/fordpass",
    source:
      "FordPass page on ford.com, Ford's official support home for the FordPass app. No third-party URL scheme is published by Ford, so the official page is the link.",
  }),
  chevrolet: entry({
    makerName: "Chevrolet",
    appName: "myChevrolet",
    deepLink: null,
    webUrl: "https://my.chevrolet.com",
    source:
      "myChevrolet portal, my.chevrolet.com — GM's official owner portal for the myChevrolet app.",
  }),
  gmc: entry({
    makerName: "GMC",
    appName: "myGMC",
    deepLink: null,
    webUrl: "https://my.gmc.com",
    source:
      "myGMC portal, my.gmc.com — GM's official owner portal for the myGMC app.",
  }),
  cadillac: entry({
    makerName: "Cadillac",
    appName: "myCadillac",
    deepLink: null,
    webUrl: "https://my.cadillac.com",
    source:
      "myCadillac portal, my.cadillac.com — GM's official owner portal for the myCadillac app.",
  }),
  buick: entry({
    makerName: "Buick",
    appName: "myBuick",
    deepLink: null,
    webUrl: "https://my.buick.com",
    source:
      "myBuick portal, my.buick.com — GM's official owner portal for the myBuick app.",
  }),
  toyota: entry({
    makerName: "Toyota",
    appName: "Toyota app",
    deepLink: null,
    webUrl: "https://www.toyota.com/owners",
    source:
      "Toyota Owners portal, toyota.com/owners — Toyota's official owner home for the Toyota app and connected services.",
  }),
  honda: entry({
    makerName: "Honda",
    appName: "HondaLink",
    deepLink: null,
    webUrl: "https://owners.honda.com",
    source:
      "Honda Owners portal, owners.honda.com — Honda's official owner home for HondaLink.",
  }),
  hyundai: entry({
    makerName: "Hyundai",
    appName: "MyHyundai",
    deepLink: null,
    webUrl: "https://owners.hyundaiusa.com",
    source:
      "MyHyundai owners portal, owners.hyundaiusa.com — Hyundai USA's official owner home for the MyHyundai app with Bluelink.",
  }),
  kia: entry({
    makerName: "Kia",
    appName: "Kia Access",
    deepLink: null,
    webUrl: "https://owners.kia.com",
    source:
      "Kia owners portal, owners.kia.com — Kia America's official owner home for the Kia Access app (Kia Connect).",
  }),
  tesla: entry({
    makerName: "Tesla",
    appName: "Tesla app",
    deepLink: null,
    webUrl: "https://www.tesla.com/support/tesla-app",
    source:
      "Tesla App support page, tesla.com/support/tesla-app — Tesla's official page for its app. A tesla:// scheme exists in the wild but Tesla does not publish it for third-party linking, so the official page is the link rather than a guessed scheme.",
  }),
  volkswagen: entry({
    makerName: "Volkswagen",
    appName: "myVW",
    deepLink: null,
    webUrl: "https://www.vw.com/owners/",
    source:
      "VW Owners portal, vw.com/owners — Volkswagen of America's official owner home for the myVW app.",
  }),
};

// Spelling variants owners and VIN decoders produce, mapped to the
// canonical keys above.
const ALIASES: Record<string, string> = {
  mercedes: "mercedesbenz",
  vw: "volkswagen",
};

function makeKey(make: string): string {
  return make.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The manufacturer's app entry for a vehicle make, or null when the
 * make has no mapped app (the UI then shows nothing).
 */
export function manufacturerAppForMake(
  make: string | null | undefined,
): ManufacturerApp | null {
  if (!make) return null;
  const key = makeKey(make);
  if (!key) return null;
  return ENTRIES[ALIASES[key] ?? key] ?? null;
}

/** The URL the link should open: the app link when published, else the portal. */
export function manufacturerAppHref(app: ManufacturerApp): string {
  return app.deepLink ?? app.webUrl;
}
