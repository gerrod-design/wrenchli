import { describe, expect, it } from "vitest";
import {
  composeOutreachDraft,
  planFromBriefItem,
  type OutreachInput,
} from "../plans";
import type { BriefItem } from "../prospects";

function makeBriefItem(overrides: Partial<BriefItem> = {}): BriefItem {
  return {
    shopId: "shop-1",
    shopName: "Northside Auto",
    kind: "independent",
    pursuitId: null,
    currentStep: "target",
    recommendedStep: "engage",
    probability: 0.5,
    confidence: "medium",
    rationale: "The shop wants better-prepared customers.",
    cheapestNextObservation: "Whether customers understand estimates before approving work.",
    whatWouldChange: "Evidence that referred customers already arrive well prepared.",
    ...overrides,
  } as BriefItem;
}

type OutreachPlan = NonNullable<OutreachInput["plan"]>;

function makePlan(overrides: Partial<OutreachPlan> = {}): OutreachPlan {
  return {
    recommended_step: "engage",
    rationale: "The shop wants to improve how it educates new customers.",
    cheapest_next_observation: "How service advisors currently explain repair estimates.",
    what_would_change: "A consistent process that already prepares customers before approval.",
    ...overrides,
  };
}

function makeInput(overrides: Partial<OutreachInput> = {}): OutreachInput {
  return {
    shopName: "Northside Auto",
    city: "Detroit",
    kindLabel: "independent repair shop",
    personName: "Jordan",
    plan: makePlan(),
    ...overrides,
  };
}

describe("planFromBriefItem", () => {
  it("copies the plan fields from a brief item", () => {
    const item = makeBriefItem({
      recommendedStep: "engage",
      rationale: "Service advisors repeat the same explanations every day.",
      cheapestNextObservation: "Whether customers ask for a clearer repair breakdown.",
      whatWouldChange: "Customers consistently approve work with full understanding.",
    });

    expect(planFromBriefItem(item)).toEqual({
      recommended_step: "engage",
      rationale: "Service advisors repeat the same explanations every day.",
      cheapest_next_observation: "Whether customers ask for a clearer repair breakdown.",
      what_would_change: "Customers consistently approve work with full understanding.",
    });
  });

  it("preserves a null cheapest next observation", () => {
    const item = makeBriefItem({ cheapestNextObservation: null });

    const draft = planFromBriefItem(item);

    expect(draft.cheapest_next_observation).toBeNull();
    expect(draft).toEqual({
      recommended_step: item.recommendedStep,
      rationale: item.rationale,
      cheapest_next_observation: null,
      what_would_change: item.whatWouldChange,
    });
  });
});

describe("composeOutreachDraft email", () => {
  it("includes the subject, personal greeting, rationale, and cheapest observation", () => {
    const rationale = "The shop is looking for better-prepared first-time customers.";
    const observation = "How new customers currently learn about a recommended repair.";
    const result = composeOutreachDraft(
      "email",
      makeInput({
        shopName: "Northside Auto",
        personName: "Jordan",
        plan: makePlan({
          rationale,
          cheapest_next_observation: observation,
        }),
      }),
    );

    expect(result.subject).toBe("Introducing Wrenchli to Northside Auto");
    expect(result.body.startsWith("Hi Jordan,\n\n")).toBe(true);
    expect(result.body).toContain(rationale);
    expect(result.body).toContain(observation);
  });

  it("uses a generic greeting and the exact sign-off without a plan or person name", () => {
    const result = composeOutreachDraft(
      "email",
      makeInput({
        shopName: "Northside Auto",
        personName: null,
        plan: null,
      }),
    );

    expect(result.body.startsWith("Hello,\n\n")).toBe(true);
    expect(result.body).toContain("Northside Auto");
    expect(result.body.endsWith("Thanks for your time,\nWrenchli")).toBe(true);
  });
});

describe("composeOutreachDraft call_script", () => {
  it("returns a null subject and a script with all sections and plan prompts", () => {
    const result = composeOutreachDraft(
      "call_script",
      makeInput({
        plan: makePlan({
          what_would_change: "Referrals already understand the repair before calling.",
        }),
      }),
    );

    expect(result.subject).toBeNull();

    const lines = result.body.split("\n");
    expect(lines).toEqual(
      expect.arrayContaining([
        "Opening",
        "Why we are calling",
        "Questions to ask",
        "Close",
      ]),
    );
    expect(result.body).toContain("Listen for what would change their mind:");
    expect(result.body).toContain(
      "- How do new customers usually find the shop today?",
    );
  });
});

describe("outreach content checks", () => {
  for (const kind of ["email", "call_script"] as const) {
    for (const withPlan of [true, false]) {
      it(`${kind} ${withPlan ? "with" : "without"} a plan omits pricing and diagnostic language`, () => {
        const result = composeOutreachDraft(
          kind,
          makeInput({
            personName: withPlan ? "Jordan" : null,
            plan: withPlan ? makePlan() : null,
          }),
        );

        expect(result.body).not.toContain("$");
        expect(result.body).not.toMatch(/\$\s?\d/);
        expect(result.body).not.toMatch(/diagnose/i);
      });
    }
  }
});