import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";

/* The assessment page when the server asks for more detail: the real page, tabs and result section together.
   No live service is called: fetch and the garage are fakes. */

const { addDiagnosticEntry } = vi.hoisted(() => ({ addDiagnosticEntry: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  },
}));
vi.mock("@/hooks/useGarage", () => ({
  useGarage: () => ({
    findVehicle: (year: string) => (year ? { garageId: "garage-1" } : undefined),
    addDiagnosticEntry,
    vehicles: [],
  }),
}));
vi.mock("@/hooks/useKnownIssues", () => ({ useKnownIssuesBrandCount: () => 30 }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/useCloudVehicles", () => ({ useCloudVehicles: () => ({ vehicles: [] }) }));
vi.mock("@/components/AuthGateModal", () => ({ default: () => null }));
vi.mock("@/components/vehicle/VehicleIdentifier", () => ({ default: () => null }));
vi.mock("@/components/diagnosis/VehicleScanLoader", () => ({ default: () => <p>Loading</p> }));
vi.mock("@/components/diagnosis/DiagnosisCard", () => ({
  default: ({ diagnosis }: { diagnosis: { title: string } }) => <h3>{diagnosis.title}</h3>,
}));

import VehicleInsights from "../VehicleInsights";

const QUESTION = "Can you tell me a bit more about what you're noticing?";
const question = () => new Response(JSON.stringify({ needs_more_info: true, clarifying_question: QUESTION }));
const assessment = () =>
  new Response(JSON.stringify({
    diagnoses: [{ title: "Worn Tire", code: "", urgency: "high", whats_happening: "", common_causes: [], diy_feasibility: "advanced" }],
  }));

const CAR = "year=2018&make=Toyota&model=Camry";
const fetchMock = vi.fn();
const sent = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body) as { codes?: string; symptom?: string });
const textBox = () => document.querySelector<HTMLTextAreaElement>("#diagnosis-input textarea")!;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

/** Opens the page with these URL values, runs the assessment and waits for the question. */
async function runToQuestion(params: string) {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[`/vehicle-insights?${params}`]}>
        <VehicleInsights />
      </MemoryRouter>
    </HelmetProvider>,
  );
  click(/Run AI Assessment/);
  return await screen.findByRole("status");
}

describe("the assessment page when the server asks for more detail", () => {
  beforeEach(() => {
    localStorage.clear();
    addDiagnosticEntry.mockClear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => question());
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("after a code, Add More Detail opens the text box, ready to type after the code, and both are sent", async () => {
    await runToQuestion(`code=P0420&${CAR}`);
    expect(textBox()).toBeNull();
    const setCursor = vi.spyOn(HTMLTextAreaElement.prototype, "setSelectionRange");
    click("Add More Detail");
    expect(document.activeElement).toBe(textBox());
    expect(textBox().value).toBe("Code P0420: ");
    // Browsers put the cursor before the text in a box that has just appeared; the test's fake browser doesn't.
    expect(setCursor).toHaveBeenCalledWith(12, 12);
    setCursor.mockRestore();

    fireEvent.change(textBox(), { target: { value: `${textBox().value}rough idle when cold` } });
    click("Get Your Assessment");
    click(/Run AI Assessment/);
    await screen.findByRole("status");
    // The server ignores the text when a code is sent on its own, so the code travels in the text.
    expect(sent().map(({ codes, symptom }) => ({ codes, symptom }))).toEqual([
      { codes: "P0420", symptom: undefined },
      { codes: undefined, symptom: "Code P0420: rough idle when cold" },
    ]);
  });

  it("after a description, Add More Detail keeps the text as it is", async () => {
    await runToQuestion("symptom=noise");
    click("Add More Detail");
    expect(document.activeElement).toBe(textBox());
    expect(textBox().value).toBe("noise");
  });

  it("with the same text, Try Again asks again, and the box says it may just have been slow", async () => {
    const box = await runToQuestion("symptom=noise");
    expect(box.textContent).toContain("We couldn't finish your assessment yet");
    expect(box.textContent).toContain(QUESTION);
    expect(box.textContent).toContain("Try again: it may just have taken too long.");
    click("Try Again");
    await screen.findByRole("status");
    expect(sent().map((b) => b.symptom)).toEqual(["noise", "noise"]);
  });

  it("once the text has changed, Try Again is gone and the box points to Get Your Assessment", async () => {
    const box = await runToQuestion("symptom=noise");
    fireEvent.change(textBox(), { target: { value: "noise when braking, only after rain" } });
    expect(screen.queryByRole("button", { name: "Try Again" })).toBeNull();
    expect(box.textContent).toContain("To send your new details, tap Get Your Assessment.");
    expect(box.textContent).not.toContain("Try again");
    fireEvent.change(textBox(), { target: { value: "noise" } });
    expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy();
  });

  it("a question saves nothing to the garage; the assessment that follows is saved once", async () => {
    fetchMock.mockImplementationOnce(async () => question()).mockImplementationOnce(async () => assessment());
    await runToQuestion(`symptom=noise&${CAR}`);
    expect(addDiagnosticEntry).not.toHaveBeenCalled();
    click("Try Again");
    await screen.findByRole("heading", { name: "Worn Tire" });
    expect(addDiagnosticEntry.mock.calls).toEqual([
      ["garage-1", { type: "symptom", input: "noise", results: ["Worn Tire"] }],
    ]);
  });
});
