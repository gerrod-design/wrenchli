import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VehicleStep from "../steps/VehicleStep";

const { insertPayloads } = vi.hoisted(() => ({
  insertPayloads: {} as Record<string, unknown[]>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
    },
    from: vi.fn((table: string) => ({
      insert: vi.fn(async (payload: unknown) => {
        (insertPayloads[table] ??= []).push(payload);
        return { error: null };
      }),
    })),
  },
}));

vi.mock("@/lib/anonSession", () => ({
  getAnonSessionId: vi.fn(() => "anon-test"),
}));

function fillVehicleFields() {
  fireEvent.change(screen.getByPlaceholderText("Year (e.g. 2019)"), {
    target: { value: "2019" },
  });
  fireEvent.change(screen.getByPlaceholderText("Mileage"), {
    target: { value: "50000" },
  });
  fireEvent.change(screen.getByPlaceholderText("Make (e.g. Honda)"), {
    target: { value: "Honda" },
  });
  fireEvent.change(screen.getByPlaceholderText("Model (e.g. Civic)"), {
    target: { value: "Civic" },
  });
}

function submitVehicleForm() {
  fillVehicleFields();
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
}

describe("VehicleStep diagnostic session tracking", () => {
  beforeEach(() => {
    for (const table of Object.keys(insertPayloads)) {
      delete insertPayloads[table];
    }
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it("records non-test traffic when the test flag is absent", async () => {
    const onNext = vi.fn();
    render(<VehicleStep onNext={onNext} />);

    submitVehicleForm();

    await vi.waitFor(() => {
      expect(insertPayloads.diagnostic_sessions?.[0]).toEqual(
        expect.objectContaining({
          status: "intake",
          is_test_traffic: false,
        }),
      );
    });
    await vi.waitFor(() => {
      expect(onNext).toHaveBeenCalledTimes(1);
    });
  });

  it("records test traffic when the session flag is set", async () => {
    sessionStorage.setItem("wl_test_traffic", "1");
    const onNext = vi.fn();
    render(<VehicleStep onNext={onNext} />);

    submitVehicleForm();

    await vi.waitFor(() => {
      expect(insertPayloads.diagnostic_sessions?.[0]).toEqual(
        expect.objectContaining({
          status: "intake",
          is_test_traffic: true,
        }),
      );
    });
  });
});
