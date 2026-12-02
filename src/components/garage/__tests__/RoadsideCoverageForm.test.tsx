/**
 * Mobility Brief 4 — the Garage roadside coverage entry.
 *
 * Contract under test:
 *  - The hard-rule line shows verbatim: Wrenchli never needs the
 *    membership number.
 *  - The provider-name input carries the mandated placeholder
 *    guidance at the point of entry.
 *  - Entry-time enforcement: "Progressive policy #88213" and
 *    "AAA 12345678" are rejected with the reason shown and CANNOT
 *    be saved (onSave never fires).
 *  - The saved shape has exactly three fields (hasCoverage,
 *    provider, providerName): no membership, policy, or account
 *    identifier field exists anywhere in it.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  RoadsideCoverageForm,
  type RoadsideCoverageValue,
} from "../VehicleRecordSections";

const NO_NUMBER_LINE =
  "Wrenchli doesn't need your membership number. You will use it with your provider directly.";
const PLACEHOLDER =
  "e.g. Good Sam, Allstate Motor Club. No numbers, please. Wrenchli never needs your membership number.";

function setup(onSave = vi.fn(async (_v: RoadsideCoverageValue) => {})) {
  render(<RoadsideCoverageForm onSave={onSave} />);
  fireEvent.click(
    screen.getByRole("checkbox", { name: /I have roadside coverage for this car/ })
  );
  return onSave;
}

function chooseProvider(label: string) {
  fireEvent.change(screen.getByLabelText(/Who provides it/), {
    target: { value: label },
  });
}

describe("RoadsideCoverageForm — Mobility Brief 4", () => {
  it("shows the hard-rule line verbatim", () => {
    render(<RoadsideCoverageForm onSave={vi.fn(async () => {})} />);
    expect(screen.getByText(NO_NUMBER_LINE)).toBeInTheDocument();
  });

  it("carries the mandated placeholder on the name input", () => {
    setup();
    chooseProvider("other");
    expect(screen.getByPlaceholderText(PLACEHOLDER)).toBeInTheDocument();
  });

  it("rejects a provider name carrying a policy number and cannot save it", async () => {
    const onSave = setup();
    chooseProvider("insurer");
    fireEvent.change(screen.getByLabelText(/Provider name/), {
      target: { value: "Progressive policy #88213" },
    });
    expect(
      await screen.findByText(/includes a number|no policy, membership, or account details/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save roadside coverage" }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("rejects a bare membership number after a provider name", async () => {
    const onSave = setup();
    chooseProvider("aaa");
    fireEvent.change(screen.getByLabelText(/Provider name/), {
      target: { value: "AAA 12345678" },
    });
    expect(
      await screen.findByText(/includes a number/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save roadside coverage" }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("requires a name for the 'other' provider kind", () => {
    const onSave = setup();
    chooseProvider("other");
    fireEvent.click(screen.getByRole("button", { name: "Save roadside coverage" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(
      screen.getByText("Enter the name of your roadside provider.")
    ).toBeInTheDocument();
  });

  it("saves a clean entry whose shape has no identifier field", async () => {
    const onSave = setup();
    chooseProvider("other");
    fireEvent.change(screen.getByLabelText(/Provider name/), {
      target: { value: "Good Sam" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save roadside coverage" }));

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0][0] as RoadsideCoverageValue;
    expect(saved).toEqual({
      hasCoverage: true,
      provider: "other",
      providerName: "Good Sam",
    });
    // Schema assertion: exactly the three recorded fields, and no
    // key anywhere in the saved shape names an identifier.
    expect(Object.keys(saved).sort()).toEqual([
      "hasCoverage",
      "provider",
      "providerName",
    ]);
    for (const key of Object.keys(saved)) {
      expect(key).not.toMatch(/membership|policy|account|number/i);
    }
  });

  it("saves an enum-only entry (AAA, no typed name)", async () => {
    const onSave = setup();
    chooseProvider("aaa");
    fireEvent.click(screen.getByRole("button", { name: "Save roadside coverage" }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toEqual({
      hasCoverage: true,
      provider: "aaa",
      providerName: "",
    });
  });
});
