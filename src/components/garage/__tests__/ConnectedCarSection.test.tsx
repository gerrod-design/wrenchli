import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ConnectedCarSection from "@/components/garage/ConnectedCarSection";
import type { VehicleConnectionView } from "@/lib/connectedCar";

// The hook is mocked: these tests pin the section's rendering and the
// actions it offers in each connection state. The hook's own behavior
// against the edge function is covered by proofs/smartcar-connect-proof.

const hookState = {
  connection: null as VehicleConnectionView | null,
  live: false,
  loading: false,
  busy: false,
  notice: null as string | null,
  available: true,
  load: vi.fn(),
  startConnect: vi.fn(),
  refresh: vi.fn(),
  disconnect: vi.fn(),
};

vi.mock("@/hooks/useVehicleConnection", () => ({
  useVehicleConnection: () => hookState,
  readInvokeError: vi.fn(async () => null),
}));

function view(
  patch: Partial<VehicleConnectionView>,
): VehicleConnectionView {
  return {
    id: "conn-1",
    vehicle_id: "veh-1",
    provider: "smartcar",
    provider_vehicle_id: "sc-veh-1",
    scopes: [
      "read_vehicle_info",
      "read_odometer",
      "read_fuel",
      "read_battery",
      "read_tires",
    ],
    status: "connected",
    last_readings: null,
    last_reading_at: null,
    last_error: null,
    created_at: "2026-12-19T00:00:00Z",
    updated_at: "2026-12-19T00:00:00Z",
    ...patch,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  hookState.connection = null;
  hookState.live = false;
  hookState.loading = false;
  hookState.busy = false;
  hookState.notice = null;
  hookState.available = true;
});

describe("ConnectedCarSection — not connected", () => {
  it("shows the plain-language consent copy and one Connect button", () => {
    render(<ConnectedCarSection vehicleId="veh-1" />);
    expect(screen.getByText(/never sees that password/)).toBeTruthy();
    expect(screen.getByText(/never sold and never shared/)).toBeTruthy();
    expect(
      screen.getByText(/cannot lock, unlock, start, or locate your car/),
    ).toBeTruthy();
    expect(screen.getByText("Your mileage")).toBeTruthy();
    expect(screen.getByText("Your tire pressure")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Connect your car/ }));
    expect(hookState.startConnect).toHaveBeenCalledTimes(1);
  });

  it("shows the not-available note instead of the button when the function is unconfigured", () => {
    hookState.available = false;
    render(<ConnectedCarSection vehicleId="veh-1" />);
    expect(
      screen.getByText(/Connected-car linking is not available yet/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Connect your car/ })).toBeNull();
  });
});

describe("ConnectedCarSection — connected", () => {
  it("shows the connected state, the readings, and a two-step disconnect", () => {
    hookState.live = true;
    hookState.connection = view({
      last_reading_at: "2026-12-19T14:03:00.000Z",
      last_readings: {
        odometerMiles: 28123.46,
        fuel: { percentRemaining: 0.62, rangeMiles: 231.4, amountRemainingGallons: 13.1 },
        battery: null,
        tires: { frontLeftPsi: 36.2, frontRightPsi: 36.0, backLeftPsi: 38.9, backRightPsi: 39.1 },
        dataAge: "2026-12-19T14:03:00.000Z",
        fetchedAt: "2026-12-19T15:00:00.000Z",
      },
    });
    render(<ConnectedCarSection vehicleId="veh-1" />);
    expect(
      screen.getByText("Connected — mileage comes from your car."),
    ).toBeTruthy();
    expect(screen.getByText(/62%/)).toBeTruthy();
    expect(screen.getByText(/36 psi \/ 36 psi/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Disconnect/ }));
    expect(hookState.disconnect).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Readings already in your Garage stay in your history/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Yes, disconnect/ }));
    expect(hookState.disconnect).toHaveBeenCalledTimes(1);
  });
});

describe("ConnectedCarSection — manufacturer app link", () => {
  it("shows the maker's app link for a mapped make, marked as leaving Wrenchli", () => {
    render(<ConnectedCarSection vehicleId="veh-1" make="BMW" />);
    const link = screen.getByRole("link", { name: /Open My BMW/ });
    expect(link.getAttribute("href")).toBe("https://open.bmwusa.com");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByText(/leaves Wrenchli/)).toBeTruthy();
    expect(screen.getByText(/not part of it/)).toBeTruthy();
  });

  it("uses the brand-correct app for a GM brand", () => {
    render(<ConnectedCarSection vehicleId="veh-1" make="Cadillac" />);
    const link = screen.getByRole("link", { name: /Open myCadillac/ });
    expect(link.getAttribute("href")).toBe("https://my.cadillac.com");
  });

  it("shows no manufacturer link for an unmapped make or no make", () => {
    render(<ConnectedCarSection vehicleId="veh-1" make="Yugo" />);
    expect(screen.queryByRole("link", { name: /Open/ })).toBeNull();
  });

  it("shows the link alongside the connected state too", () => {
    hookState.live = true;
    hookState.connection = view({});
    render(<ConnectedCarSection vehicleId="veh-1" make="Mercedes-Benz" />);
    const link = screen.getByRole("link", { name: /Open Mercedes me/ });
    expect(link.getAttribute("href")).toBe("https://me.mercedes-benz.com");
  });
});

describe("ConnectedCarSection — error state", () => {
  it("falls back to manual with a reconnect affordance, not an alarm", () => {
    hookState.connection = view({
      status: "error",
      last_error: "Your car connection needs to be reconnected.",
    });
    render(<ConnectedCarSection vehicleId="veh-1" />);
    expect(
      screen.getByText(/needs to be reconnected/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Adding mileage by hand works as always/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Reconnect your car/ }));
    expect(hookState.startConnect).toHaveBeenCalledTimes(1);
  });
});
