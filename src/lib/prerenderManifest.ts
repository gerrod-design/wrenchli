// Build-time prerender + sitemap manifest.
//
// The route lists are derived from the app's real public routes and the
// blog content source (src/lib/blog.ts reads src/content/blog/*.md), not
// maintained by hand: adding a markdown file to src/content/blog adds
// both a prerendered page and a sitemap URL on the next build.

import { getAllPosts } from "@/lib/blog";

/** Public content routes rendered to static HTML at build time. */
export const STATIC_PRERENDER_PATHS = [
  "/",
  "/for-shops",
  "/for-shops/talk",
  "/for-dealers",
  "/faq",
  "/blog",
  "/about",
  "/privacy",
  "/warranty-guide",
  "/shops",
  "/nominate",
  "/partners/journey",
  "/subprocessors",
  "/developers",
  "/developers/price-check",
  "/developers/code-lookup",
  "/diy",
  // /garage is the signed-in account home. Its SSR output is the real
  // signed-out state (a sign-in prompt describing the Garage), which is
  // the honest raw HTML for the route: no-JS fetchers must not receive
  // the homepage shell for it. The client still boots over it exactly
  // as before, so signed-in behavior is unchanged.
  "/garage",
  // Front-door fix 2 (Nov 13, 2026 review): these public routes were
  // missing from the prerender list, so no-JS fetchers received the
  // homepage shell for them. They are real content pages and are now
  // rendered to static HTML like the rest.
  "/terms",
  "/accessibility",
  "/investors",
  "/vehicle-insights",
  // Repair financing partner surface (shipped Nov 14, 2026): a real
  // public content page, registry-driven, rendered to static HTML and
  // advertised in the sitemap like the other public routes. Before this
  // ship the route answered 404 (outside-in problem item OI-002).
  "/financing",
  // CES 2027 landing page (shipped Dec 10, 2026): the destination of the
  // QR codes printed on the CES tread-depth gauge and badge card. A real
  // public content page, rendered to static HTML and advertised in the
  // sitemap like the other public routes.
  "/ces",
] as const;

/**
 * Primary source files behind each sitemap route, used by the prerender
 * step to stamp the sitemap with each page's real last-changed date
 * (the newest commit touching any of its source files) instead of the
 * build date (front-door fix 6). Blog routes are handled from the blog
 * content source itself, so they are not listed here.
 */
export const SITEMAP_SOURCE_FILES: Record<string, string[]> = {
  "/": ["src/pages/DesignPreview.tsx"],
  "/for-shops": ["src/pages/ForShops.tsx"],
  "/for-shops/talk": ["src/pages/ForShopsTalk.tsx"],
  "/for-dealers": ["src/pages/ForDealers.tsx"],
  "/faq": ["src/pages/FAQ.tsx", "src/data/faq.ts"],
  "/about": ["src/pages/About.tsx"],
  "/privacy": ["src/pages/Privacy.tsx"],
  "/warranty-guide": ["src/pages/WarrantyGuide.tsx"],
  "/shops": ["src/pages/Shops.tsx"],
  "/nominate": ["src/pages/Nominate.tsx"],
  "/partners/journey": ["src/pages/PartnersJourney.tsx"],
  "/subprocessors": ["src/pages/Subprocessors.tsx"],
  "/developers": ["src/pages/Developers.tsx"],
  "/developers/price-check": ["src/pages/McpPriceCheckTool.tsx"],
  "/developers/code-lookup": ["src/pages/McpCodeLookupTool.tsx"],
  "/diy": ["src/pages/DIYTutorials.tsx"],
  "/garage": ["src/pages/Garage.tsx"],
  "/terms": ["src/pages/Terms.tsx"],
  "/accessibility": ["src/pages/Accessibility.tsx"],
  "/investors": ["src/pages/Investors.tsx"],
  "/vehicle-insights": ["src/pages/VehicleInsights.tsx"],
  "/financing": ["src/pages/Financing.tsx"],
  "/ces": ["src/pages/Ces.tsx"],
};

/**
 * Routes whose app behavior is a client-side redirect. The prerendered
 * file carries the destination page's rendered content (its canonical
 * points at the destination), so no-JS fetchers land on real content
 * while the SPA keeps redirecting exactly as before.
 */
export const REDIRECT_PRERENDER_PATHS: Record<string, string> = {
  "/for-shops/onboarding": "/for-shops",
};

/**
 * Paths with no content page of their own in the app today. /partners
 * has no route (the partner page is /partners/journey, prerendered
 * above) and /for-shops/talk's page arrives with the shop inbound
 * build, so the SPA currently answers both with its 404 page.
 * Prerendering that real 404 output keeps no-JS fetchers from
 * receiving the homepage shell for these URLs, without changing what
 * browsers see. Deliberately excluded from the sitemap: a 404 URL is
 * not a page to advertise. When the inbound build ships the talk page,
 * move /for-shops/talk into STATIC_PRERENDER_PATHS.
 */
export const NOTFOUND_PRERENDER_PATHS = ["/partners", "/for-shops/talk"] as const;

const blogPrerenderPaths = () => getAllPosts().map((post) => `/blog/${post.slug}`);

export function getPrerenderPaths(): string[] {
  return [
    ...STATIC_PRERENDER_PATHS,
    ...blogPrerenderPaths(),
    ...Object.keys(REDIRECT_PRERENDER_PATHS),
    ...NOTFOUND_PRERENDER_PATHS,
  ];
}

/**
 * Every URL in the generated sitemap: the public prerendered routes.
 * Redirect routes are prerendered (so no-JS fetchers land on the real
 * destination content) but deliberately NOT listed here: a redirect
 * route's canonical is its destination, and a sitemap must list only
 * canonical URLs (outside-in OI-011 — /for-shops/onboarding was listed
 * while canonicalizing to /for-shops, which is already listed).
 */
export function getSitemapPaths(): string[] {
  return [...STATIC_PRERENDER_PATHS, ...blogPrerenderPaths()];
}
