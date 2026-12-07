// JSON-LD structured data for the prerendered public pages.
//
// Every object here is built from the same source the page itself renders
// (FAQ entries from src/data/faq.ts, blog metadata from src/lib/blog.ts,
// homepage copy from src/pages/DesignPreview.tsx), so the structured data
// describes the visible page content and cannot drift from it.
//
// Copy rules (standing): Wrenchli performs a preliminary symptom
// assessment — never "diagnose"; the assessment is always free; the
// service is available nationally; the referral pilot is open nationally
// to independent shops and dealership service departments. Wrenchli
// is not a repair shop, so no
// LocalBusiness / AutoRepair types are used.

import { consumerFaqs, shopFaqs } from "@/data/faq";
import { getPostBySlug, type BlogPost } from "@/lib/blog";

export const SITE_BASE = "https://www.wrenchli.net";

const organization = {
  "@type": "Organization",
  "@id": `${SITE_BASE}/#organization`,
  name: "Wrenchli",
  legalName: "Wrenchli, Inc.",
  founder: { "@type": "Person", name: "Gerrod Parchmon" },
  telephone: "+1-248-463-8905",
  sameAs: ["https://www.linkedin.com/company/wrenchli/", "https://www.facebook.com/Wrenchli", "https://www.instagram.com/getwrenchli/", "https://www.youtube.com/@Wrenchli"],
  url: `${SITE_BASE}/`,
  logo: `${SITE_BASE}/icon-512.png`,
  email: "gerrod@wrenchli.net",
  description:
    "Wrenchli is a free vehicle symptom assessment platform for vehicle owners across the United States, providing likely causes, urgency levels, and fair cost ranges before they visit a repair shop.",
};

const website = {
  "@type": "WebSite",
  "@id": `${SITE_BASE}/#website`,
  name: "Wrenchli",
  url: `${SITE_BASE}/`,
  publisher: { "@id": `${SITE_BASE}/#organization` },
  inLanguage: "en-US",
};

// Describes the free symptom assessment offered on the homepage, in the
// homepage's own words ("Free, instant symptom assessment. Describe
// what's wrong and get a structured report with likelihood scores, cost
// estimates, and exactly what to ask your shop.").
const assessmentService = {
  "@type": "Service",
  "@id": `${SITE_BASE}/#assessment`,
  name: "Free Vehicle Symptom Assessment",
  serviceType: "Vehicle symptom assessment",
  provider: { "@id": `${SITE_BASE}/#organization` },
  url: `${SITE_BASE}/`,
  description:
    "Free, instant symptom assessment. Describe what's wrong and get a structured report with likelihood scores, cost estimates, and exactly what to ask your shop. This is a preliminary symptom assessment, not a professional inspection.",
  areaServed: { "@type": "Country", name: "United States" },
  audience: { "@type": "Audience", audienceType: "Vehicle owners" },
  isAccessibleForFree: true,
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
  },
};

// Describes the referral pilot offered on /for-shops, in the page's own
// words ("Free Referral Pilot for Independent Shops and Dealership
// Service Departments... free until your
// shop completes its first five referred repairs. Customers arrive
// pre-assessed with symptoms, likely causes, and a fair cost range.").
// The pilot is free through a shop's first five completed referred
// repairs. The page also states the settled founding rate after the free
// first five ($50 per completed repair, $299 monthly cap; outside-in
// OI-007); this object describes the free pilot offer itself, whose
// terms are unchanged.
const shopPilotService = {
  "@type": "Service",
  "@id": `${SITE_BASE}/for-shops#pilot`,
  name: "Free Referral Pilot for Independent Shops and Dealership Service Departments",
  serviceType: "Repair shop referral pilot",
  provider: { "@id": `${SITE_BASE}/#organization` },
  url: `${SITE_BASE}/for-shops`,
  description:
    "Free referral pilot for independent auto repair shops and dealership service departments: free until your shop completes its first five referred repairs. Customers arrive pre-assessed with symptoms, likely causes, and a fair cost range. No exclusivity and no volume commitments.",
  areaServed: { "@type": "Country", name: "United States" },
  audience: { "@type": "Audience", audienceType: "Independent auto repair shops and dealership service departments" },
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
    description: "Free until the shop completes its first five referred repairs.",
  },
};

// The /about page describes the company itself (its own summary:
// "Wrenchli helps vehicle owners understand what is likely wrong before
// paying for a repair. Built in Michigan by Gerrod Parchmon."), so the
// page is typed AboutPage about the same Organization the homepage
// publishes.
const aboutPage = {
  "@type": "AboutPage",
  "@id": `${SITE_BASE}/about#webpage`,
  url: `${SITE_BASE}/about`,
  name: "About Wrenchli",
  description:
    "Wrenchli helps vehicle owners understand what is likely wrong before paying for a repair. Built in Michigan by Gerrod Parchmon.",
  about: { "@id": `${SITE_BASE}/#organization` },
  publisher: { "@id": `${SITE_BASE}/#organization` },
  inLanguage: "en-US",
};

function faqPage() {
  return {
    "@type": "FAQPage",
    "@id": `${SITE_BASE}/faq#webpage`,
    url: `${SITE_BASE}/faq`,
    mainEntity: [...consumerFaqs, ...shopFaqs].map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: { "@type": "Answer", text: faq.a },
    })),
  };
}

function article(post: BlogPost) {
  const url = `${SITE_BASE}/blog/${post.slug}`;
  return {
    "@type": "Article",
    "@id": `${url}#article`,
    headline: post.title,
    description: post.excerpt,
    datePublished: post.date,
    // The article's own modification date (outside-in OI-012): its
    // recorded `updated` frontmatter date when one exists, otherwise its
    // publication date. This field once carried the figures-verification
    // date instead, which made articles published after a verification
    // round claim a modification date before their publication date.
    // The two dates are now kept separate: this one is the article's
    // edit history, and the figures date lives in isBasedOn below.
    dateModified:
      post.updatedDate && post.updatedDate > post.date ? post.updatedDate : post.date,
    // Price provenance (outside-in OI-004; price credibility rule): when a
    // post's figures_verified frontmatter date is set, the cost figures in
    // the article come from Wrenchli's shared repair-rate table (the same
    // table the assessment API names as wrenchli_editorial_rate_table_v1),
    // and the isBasedOn date is when those figures were last verified
    // under the price-data credibility methodology. No date, no
    // provenance claim.
    ...(post.figuresVerified
      ? {
          isBasedOn: {
            "@type": "CreativeWork",
            name: "Wrenchli shared repair-rate table",
            identifier: "wrenchli_editorial_rate_table_v1",
            dateModified: post.figuresVerified,
          },
        }
      : {}),
    author: { "@type": "Organization", name: post.author },
    publisher: {
      "@type": "Organization",
      name: "Wrenchli",
      logo: { "@type": "ImageObject", url: `${SITE_BASE}/icon-512.png` },
    },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    image: `${SITE_BASE}/og-default.png`,
    keywords: post.tags.join(", "),
    inLanguage: "en-US",
  };
}

/** JSON-LD documents to embed in the prerendered HTML for a route. */
export function jsonLdForRoute(path: string): Record<string, unknown>[] {
  if (path === "/") {
    return [
      { "@context": "https://schema.org", ...organization },
      { "@context": "https://schema.org", ...website },
      { "@context": "https://schema.org", ...assessmentService },
    ];
  }
  if (path === "/faq") {
    return [{ "@context": "https://schema.org", ...faqPage() }];
  }
  if (path === "/for-shops") {
    return [{ "@context": "https://schema.org", ...shopPilotService }];
  }
  if (path === "/about") {
    return [
      { "@context": "https://schema.org", ...organization },
      { "@context": "https://schema.org", ...aboutPage },
    ];
  }
  if (path.startsWith("/blog/")) {
    const post = getPostBySlug(path.slice("/blog/".length));
    if (post) return [{ "@context": "https://schema.org", ...article(post) }];
  }
  return [];
}
