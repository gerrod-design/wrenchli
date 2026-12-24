import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useGarage", () => ({ useGarage: () => ({ findVehicle: () => undefined, addDiagnosticEntry: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/hooks/useCloudVehicles", () => ({ useCloudVehicles: () => ({ vehicles: [] }) }));
vi.mock("@/components/AuthGateModal", () => ({ default: () => null }));
vi.mock("../diagnosis/VehicleScanLoader", () => ({ default: () => <p>Loading</p> }));
vi.mock("../diagnosis/DiagnosisCard", () => ({ default: ({ diagnosis }: { diagnosis: { title: string } }) => <h3>{diagnosis.title}</h3> }));

import DiagnosisResult from "../DiagnosisResult";

const QUESTION = "Can you tell me a bit more about what you're noticing?";
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const assessment = { title: "Worn Tire", code: "", urgency: "high", whats_happening: "", common_causes: [], diy_feasibility: "advanced" };
const fetchMock = vi.fn();

const runAssessment = () => {
  render(
    <MemoryRouter>
      <div id="diagnosis-input"><textarea aria-label="symptom" /></div>
      <DiagnosisResult symptom="The tire is bloated" year="2018" make="Toyota" model="Camry" />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Run AI Assessment/ }));
};

describe("DiagnosisResult when the reply has no assessment", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("shows the question the server sent", async () => {
    fetchMock.mockResolvedValueOnce(reply({ needs_more_info: true, clarifying_question: QUESTION }));
    runAssessment();
    expect((await screen.findByRole("status")).textContent).toContain(QUESTION);
    expect(screen.queryByText("Loading")).toBeNull();
  });

  it.each([["an empty list", { diagnoses: [] }], ["no list and no question", {}], ["an empty question", { needs_more_info: true, clarifying_question: "" }]])(
    "still shows a message for %s", async (_name, body) => {
      fetchMock.mockResolvedValueOnce(reply(body));
      runAssessment();
      expect((await screen.findByRole("status")).textContent).toMatch(/couldn't complete this assessment/);
    });

  it("Add More Detail goes back to the form and focuses the text box", async () => {
    fetchMock.mockResolvedValueOnce(reply({ needs_more_info: true, clarifying_question: QUESTION }));
    runAssessment();
    fireEvent.click(await screen.findByRole("button", { name: "Add More Detail" }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("symptom"));
  });

  it("Try Again asks again, and the question goes away when an assessment arrives", async () => {
    fetchMock.mockResolvedValueOnce(reply({ needs_more_info: true, clarifying_question: QUESTION }))
      .mockResolvedValueOnce(reply({ diagnoses: [assessment] }));
    runAssessment();
    fireEvent.click(await screen.findByRole("button", { name: "Try Again" }));
    expect(await screen.findByRole("heading", { name: "Worn Tire" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("an error still shows only the error", async () => {
    fetchMock.mockResolvedValueOnce(reply({ error: "AI service error" }, 500));
    runAssessment();
    expect(await screen.findByText("AI service error")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("an assessment shows no question", async () => {
    fetchMock.mockResolvedValueOnce(reply({ diagnoses: [assessment] }));
    runAssessment();
    expect(await screen.findByRole("heading", { name: "Worn Tire" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
