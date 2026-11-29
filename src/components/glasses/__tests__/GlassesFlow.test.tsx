import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GlassesFlow } from "../GlassesFlow";
import { submitSymptomBundle } from "@/lib/symptomUpload";
import type { SenseBundle, SymptomAnalysisResponse } from "@/types/symptom";

vi.mock("@/lib/symptomUpload", () => ({
  submitSymptomBundle: vi.fn(),
  uploadSymptomVideo: vi.fn(),
}));

const mockedSubmit = vi.mocked(submitSymptomBundle);

const tier2Result: SymptomAnalysisResponse = {
  urgency: 2,
  urgencyReason: "A vibration that grows with speed should be checked soon.",
  systemAreas: ["steering", "suspension"],
  shopLanguageSummary: "Customer reports a vibration in the steering wheel at speed.",
  preliminaryAssessment:
    "A vibration in the steering wheel that grows with speed often points to a wheel balance or tire issue. A shop can check balance and tire condition quickly.",
  sensesCovered: ["FEEL"],
  frameCount: 0,
  hasAudio: false,
};

const tier3Result: SymptomAnalysisResponse = {
  urgency: 3,
  urgencyReason: "Grinding when braking can mean the pads are worn through.",
  systemAreas: ["brakes"],
  shopLanguageSummary: "Customer reports grinding when braking.",
  preliminaryAssessment:
    "Grinding under braking often means worn brake pads scoring the rotor.",
  sensesCovered: ["HEAR"],
  frameCount: 0,
  hasAudio: false,
};

beforeEach(() => {
  mockedSubmit.mockReset();
});

describe("GlassesFlow — primer and brand", () => {
  it("shows the brand header and the four sense choices, and never the banned word", () => {
    render(<GlassesFlow />);
    expect(screen.getByText("Wrenchli")).toBeInTheDocument();
    expect(screen.getByText("What's going on?")).toBeInTheDocument();
    for (const label of [
      "I hear something",
      "I see something",
      "It feels different",
      "Something smells",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(document.body.textContent ?? "").not.toMatch(/diagnos/i);
  });
});

describe("GlassesFlow — feel-first (bundle-first) path end to end", () => {
  it("walks questions, timing, and the optional-video choice, submits the same bundle shape, and pages the result", async () => {
    mockedSubmit.mockResolvedValue(tier2Result);
    render(<GlassesFlow />);

    fireEvent.click(screen.getByText("It feels different"));
    // FEEL is the required first section: Next stays disabled until a chip.
    const next = screen.getByRole("button", { name: "Next" });
    expect(next).toBeDisabled();
    fireEvent.click(screen.getByText("vibration in steering wheel"));
    expect(next).not.toBeDisabled();
    fireEvent.click(next);

    // SMELL section with its escape chip.
    expect(screen.getByText("Any smell?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("No unusual smell"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Timing.
    expect(screen.getByText("When did you notice it?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("just started"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Optional video choice — decline and submit.
    expect(screen.getByText("Add a video?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Get my assessment" }));

    const urgency = await screen.findByText(/Get it checked this week/);
    expect(urgency).toBeInTheDocument();

    // The submitted bundle carries the same shape the phone flow builds.
    expect(mockedSubmit).toHaveBeenCalledTimes(1);
    const bundle = mockedSubmit.mock.calls[0][0] as SenseBundle;
    const feel = bundle.observations.find((o) => o.sense === "FEEL");
    const smell = bundle.observations.find((o) => o.sense === "SMELL");
    expect(feel?.descriptors).toContain("vibration in steering wheel");
    expect(smell?.descriptors).toContain("No unusual smell");
    expect(bundle.timing).toContain("just started");

    // Result pages: urgency first (brand header present), then the
    // assessment, then the shop-ready summary. Done returns to the primer.
    expect(screen.getByText("Wrenchli")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(/Preliminary assessment/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByText("Summary ready to send to a shop")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/vibration in the steering wheel at speed/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText("What's going on?")).toBeInTheDocument();
  });
});

describe("GlassesFlow — hear-first (video-first) path and tier 3", () => {
  it("guides the recording step by step, carries the parked-only safety framing, and leads the result with do-not-drive", async () => {
    mockedSubmit.mockResolvedValue(tier3Result);
    render(<GlassesFlow />);

    fireEvent.click(screen.getByText("I hear something"));
    expect(
      screen.getByText("On your phone, start a video recording.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByText(/near where the noise is loudest/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "I'm ready to record" }));

    // Record screen: phone captures; safety framing present.
    expect(screen.getByText("Record on your phone")).toBeInTheDocument();
    expect(
      screen.getByText(/Never hold your phone while driving/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I've recorded it" }));

    // Questions after recording: smell, feel, then the primer sense.
    expect(screen.getByText("Any smell?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("No unusual smell"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByText("Feels normal"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByText("Anything to add about the sound?")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("grinding"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Timing, then submit straight from the timing screen.
    fireEvent.click(screen.getByRole("button", { name: "Get my assessment" }));

    expect(await screen.findByText("Don't drive it.")).toBeInTheDocument();
    expect(screen.getByText(/towed to a shop/)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/diagnos/i);
  });
});

describe("GlassesFlow — fallback questions path", () => {
  it("asks all four senses, then guides a recording from the bundle prompt before submitting", async () => {
    mockedSubmit.mockResolvedValue(tier2Result);
    render(<GlassesFlow />);

    fireEvent.click(
      screen.getByText("Can't record it? Answer questions instead")
    );
    expect(screen.getByText("What do you see?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("warning light on"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    // Timing, then the directed guide built from the bundle.
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.getByText("On your phone, start a video recording.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByText(/Point the camera at the warning light on/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "I'm ready to record" }));
    fireEvent.click(screen.getByRole("button", { name: "I've recorded it" }));
    expect(await screen.findByText(/Get it checked this week/)).toBeInTheDocument();
  });
});

describe("GlassesFlow — error path", () => {
  it("shows the error screen when the backend call fails", async () => {
    mockedSubmit.mockRejectedValue(new Error("Analysis failed: 500"));
    render(<GlassesFlow />);

    fireEvent.click(screen.getByText("Something smells"));
    fireEvent.click(screen.getByText("sweet"));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Get my assessment" }));

    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText(/Analysis failed: 500/)).toBeInTheDocument();
  });
});
