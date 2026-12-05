
/**
 * Pulse recommends and drafts; it never sends.
 *
 * Plans are generated from Engagement Brief evidence and then edited by the
 * operator; outreach drafts are composed from the plan and shop facts for the
 * operator to copy into their own mail or use on a call.
 */

import type {
  LifecycleStep,
  OutreachKind,
  Person,
  PreCallPlan,
  Shop,
} from "./types";
import type { BriefItem } from "./prospects";

export interface PlanDraft {
  recommended_step: LifecycleStep;
  rationale: string;
  cheapest_next_observation: string | null;
  what_would_change: string;
}

export function planFromBriefItem(item: BriefItem): PlanDraft {
  return {
    recommended_step: item.recommendedStep,
    rationale: item.rationale,
    cheapest_next_observation: item.cheapestNextObservation,
    what_would_change: item.whatWouldChange,
  };
}

export interface OutreachInput {
  shopName: Shop["name"];
  city: Shop["city"];
  kindLabel: string;
  personName: Person["full_name"] | null;
  plan: Pick<
    PreCallPlan,
    | "recommended_step"
    | "rationale"
    | "cheapest_next_observation"
    | "what_would_change"
  > | null;
}

function hasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function plainStep(step: LifecycleStep): string {
  return String(step).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function emailPlanParagraph(input: OutreachInput): string | null {
  const plan = input.plan;
  if (!plan) return null;

  const parts: string[] = [];

  if (plan.recommended_step) {
    parts.push(
      `We see ${plainStep(plan.recommended_step)} as a useful next step and would welcome the chance to explore it with you.`,
    );
  }

  if (hasText(plan.rationale)) {
    parts.push(`Why we are reaching out now: ${plan.rationale.trim()}`);
  }

  if (hasText(plan.cheapest_next_observation)) {
    parts.push(
      `One thing we would love to confirm with you: ${plan.cheapest_next_observation.trim()}`,
    );
  }

  return parts.length > 0 ? parts.join(" ") : null;
}

function composeEmail(input: OutreachInput): { subject: string; body: string } {
  const personName = hasText(input.personName) ? input.personName.trim() : null;
  const greeting = personName ? `Hi ${personName},` : "Hello,";
  const location = hasText(input.city) ? ` in ${input.city.trim()}` : "";
  const kindLabel = hasText(input.kindLabel) ? input.kindLabel.trim() : "";
  const shopIntroduction = kindLabel
    ? `We wanted to introduce Wrenchli to ${input.shopName}${location} and learn more about your work as a ${kindLabel}.`
    : `We wanted to introduce Wrenchli to ${input.shopName}${location} and learn more about how you serve new customers.`;

  const paragraphs = [
    greeting,
    `Wrenchli helps drivers understand a repair before they commit, and helps shops like yours receive better-prepared customers. ${shopIntroduction}`,
  ];

  const planParagraph = emailPlanParagraph(input);
  if (planParagraph) {
    paragraphs.push(planParagraph);
  }

  paragraphs.push(
    "If this sounds useful, would you be open to a short conversation in the next week or two? We would be glad to work around your schedule.",
    "Thanks for your time,\nWrenchli",
  );

  return {
    subject: `Introducing Wrenchli to ${input.shopName}`,
    body: paragraphs.join("\n\n"),
  };
}

function composeCallScript(input: OutreachInput): { subject: null; body: string } {
  const personName = hasText(input.personName) ? input.personName.trim() : null;
  const plan = input.plan;

  const opening = personName
    ? `Hi ${personName}, this is Wrenchli calling for ${input.shopName}; we help drivers understand a repair before they commit and help shops receive better-prepared customers.`
    : `Hello ${input.shopName} team, this is Wrenchli; we help drivers understand a repair before they commit and help shops receive better-prepared customers.`;

  const whyParts: string[] = [];
  if (hasText(plan?.rationale)) {
    whyParts.push(plan.rationale.trim());
  } else {
    whyParts.push(
      `We are calling to learn how ${input.shopName} handles new-customer referrals and whether there is a useful way for us to work together.`,
    );
  }

  if (plan?.recommended_step) {
    whyParts.push(
      `We would also like to explore ${plainStep(plan.recommended_step)} as a possible next step.`,
    );
  }

  const questions: string[] = [];
  if (hasText(plan?.cheapest_next_observation)) {
    questions.push(`- ${plan.cheapest_next_observation.trim()}`);
  }
  if (hasText(plan?.what_would_change)) {
    questions.push(
      `- Listen for what would change their mind: ${plan.what_would_change.trim()}`,
    );
  }
  questions.push("- How do new customers usually find the shop today?");

  const body = [
    "Opening",
    opening,
    "",
    "Why we are calling",
    whyParts.join(" "),
    "",
    "Questions to ask",
    ...questions,
    "",
    "Close",
    "Could we schedule a short follow-up conversation next week? Thank you for your time, and we would be glad to continue the discussion then.",
  ].join("\n");

  return { subject: null, body };
}

export function composeOutreachDraft(
  kind: OutreachKind,
  input: OutreachInput,
): { subject: string | null; body: string } {
  return kind === "email" ? composeEmail(input) : composeCallScript(input);
}
