/**
 * Mobility Brief 4 (owner-arranged tow via roadside coverage)
 * tests for the Garage referral view.
 *
 * Contract under test:
 *  - The owner-arranged branch shows the brief's owner liability
 *    line instead of the shop liability line, never shows a shop
 *    transport charge, and gives the owner advance controls
 *    (owner_booked, then picked_up) that write through the owner
 *    RPC — the Phase 1 owner-write pattern.
 *  - At owner_booked the extended safety line (addressed to the
 *    provider) shows.
 *  - The unable fallback: a shop-arranged thread at 'unable' with
 *    roadside coverage on file for the car LEADS with the
 *    coverage line and a one-tap switch to owner-arranged.
 *  - Unable with NO coverage on file keeps today's copy and
 *    behavior exactly.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const SHOP = {
  id: "shop-1",
  name: "Test Auto Repair",
  address: "123 Main St",
  city: "Detroit",
  state: "MI",
  zip_code: "48201",
  lat: 42.35,
  lng: -83.06,
  offers_loaner: false,
  offers_shuttle: false,
  offers_pickup_delivery: true,
  mobility_notes: null,
};

function hopRow(partial: Record<string, unknown>) {
  return {
    id: "hop-1",
    package_id: "pkg-1",
    shop_id: "shop-1",
    chain_id: "chain-1",
    preference_order: 1,
    escalated_from: null,
    status: "accepted",
    sent_at: "2026-11-28T10:00:00Z",
    responded_at: "2026-11-28T11:00:00Z",
    window_expires_at: null,
    outcome_found: null,
    outcome_did: null,
    outcome_cost: null,
    outcome_transport_cost: null,
    transport_status: null,
    transport_charge_stated: null,
    referral_kind: "repair",
    outcome_reported_at: null,
    completion_confirmed_by: null,
    completion_confirmed_at: null,
    founder_flagged: false,
    disputed_at: null,
    created_at: "2026-11-28T10:00:00Z",
    updated_at: "2026-11-28T11:00:00Z",
    ...partial,
  };
}

const state = {
  rows: [] as ReturnType<typeof hopRow>[],
  packages: [] as Record<string, unknown>[],
  vehicles: [] as Record<string, unknown>[],
  rpcCalls: [] as { name: string; args: unknown }[],
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } } })),
    },
    rpc: vi.fn(async (name: string, args?: unknown) => {
      state.rpcCalls.push({ name, args });
      return { data: { ok: true }, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === "shop_referrals") {
        return {
          select: vi.fn(() => ({
            order: vi.fn(async () => ({ data: state.rows, error: null })),
          })),
        };
      }
      if (table === "service_providers") {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({ data: [SHOP], error: null })),
          })),
        };
      }
      if (table === "user_vehicles") {
        return {
          select: vi.fn(async () => ({ data: state.vehicles, error: null })),
        };
      }
      if (table === "inspection_reports" || table === "inspection_details") {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({ data: [], error: null })),
          })),
        };
      }
      // referral_packages
      return {
        select: vi.fn(() => ({
          in: vi.fn(async () => ({ data: state.packages, error: null })),
        })),
      };
    }),
  },
}));

import OwnerReferralStatus from "../OwnerReferralStatus";

const SHOP_LIABILITY =
  "The shop arranges pickup and delivery; you'll confirm the details and any charge with the shop before pickup";
const OWNER_LIABILITY =
  "You arrange the tow with your provider; the shop is expecting your vehicle.";

const COVERED_VEHICLE = {
  id: "veh-1",
  vin: "VIN-1",
  has_roadside_coverage: true,
  roadside_provider: "aaa",
  roadside_provider_name: null,
};

function pkg(partial: Record<string, unknown>) {
  return {
    id: "pkg-1",
    zip_code: "48201",
    transport_requested: true,
    transport_note: null,
    transport_mode: "shop_arranged",
    vin: "VIN-1",
    ...partial,
  };
}

describe("OwnerReferralStatus — Mobility Brief 4 roadside coverage", () => {
  it("owner-arranged branch: owner liability line, no shop charge, owner_booked advance control", async () => {
    state.rows = [
      hopRow({ transport_status: "requested", transport_charge_stated: 75 }),
    ];
    state.packages = [pkg({ transport_mode: "owner_arranged" })];
    state.vehicles = [COVERED_VEHICLE];
    state.rpcCalls = [];
    render(<OwnerReferralStatus />);

    expect(await screen.findByText("Pickup requested")).toBeInTheDocument();
    expect(screen.getByText(OWNER_LIABILITY)).toBeInTheDocument();
    expect(screen.queryByText(SHOP_LIABILITY)).not.toBeInTheDocument();
    // Money hygiene: no shop transport charge anywhere in owner mode.
    expect(
      screen.queryByText(/Pickup\/delivery charge set by the shop/)
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Tow booked with your provider" })
    );
    await vi.waitFor(() => {
      expect(
        state.rpcCalls.some((c) => c.name === "set_owner_referral_transport")
      ).toBe(true);
    });
    const call = state.rpcCalls.find(
      (c) => c.name === "set_owner_referral_transport"
    );
    expect(call?.args).toMatchObject({
      p_referral_id: "hop-1",
      p_status: "owner_booked",
    });
  });

  it("owner-arranged at owner_booked: extended safety line and the picked_up control", async () => {
    state.rows = [hopRow({ transport_status: "owner_booked" })];
    state.packages = [pkg({ transport_mode: "owner_arranged" })];
    state.vehicles = [COVERED_VEHICLE];
    state.rpcCalls = [];
    render(<OwnerReferralStatus />);

    expect(
      await screen.findByText("Tow booked with your provider")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/confirm the name of the towing operator with your provider/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Car picked up" }));
    await vi.waitFor(() => {
      expect(
        state.rpcCalls.some(
          (c) =>
            c.name === "set_owner_referral_transport" &&
            (c.args as { p_status?: string })?.p_status === "picked_up"
        )
      ).toBe(true);
    });
  });

  it("unable with coverage on file leads with the coverage line and a one-tap switch", async () => {
    state.rows = [
      hopRow({ transport_status: "unable", transport_charge_stated: 75 }),
    ];
    state.packages = [pkg({ transport_mode: "shop_arranged" })];
    state.vehicles = [COVERED_VEHICLE];
    state.rpcCalls = [];
    render(<OwnerReferralStatus />);

    expect(
      await screen.findByText(
        "The shop could not arrange pickup. You have AAA roadside coverage on file for this car."
      )
    ).toBeInTheDocument();
    // The generic unable copy is replaced by the lead, not stacked.
    expect(
      screen.queryByText(/Your repair referral is still in place/)
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Arrange my own tow with my provider" })
    );
    await vi.waitFor(() => {
      expect(
        state.rpcCalls.some(
          (c) => c.name === "switch_referral_transport_to_owner"
        )
      ).toBe(true);
    });
    const call = state.rpcCalls.find(
      (c) => c.name === "switch_referral_transport_to_owner"
    );
    expect(call?.args).toMatchObject({ p_referral_id: "hop-1" });
  });

  it("unable with coverage recorded under a typed name shows the name as recorded", async () => {
    state.rows = [hopRow({ transport_status: "unable" })];
    state.packages = [pkg({ transport_mode: "shop_arranged" })];
    state.vehicles = [
      {
        ...COVERED_VEHICLE,
        roadside_provider: "insurer",
        roadside_provider_name: "Progressive",
      },
    ];
    render(<OwnerReferralStatus />);

    expect(
      await screen.findByText(
        "The shop could not arrange pickup. You have Progressive roadside coverage on file for this car."
      )
    ).toBeInTheDocument();
  });

  it("unable with NO coverage on file keeps today's copy and behavior unchanged", async () => {
    state.rows = [hopRow({ transport_status: "unable" })];
    state.packages = [pkg({ transport_mode: "shop_arranged" })];
    state.vehicles = [];
    render(<OwnerReferralStatus />);

    expect(
      await screen.findByText(
        /The shop could not arrange pickup and delivery\. Your repair referral is still in place\./
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/roadside coverage on file for this car/)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Arrange my own tow with my provider" })
    ).not.toBeInTheDocument();
  });

  it("unable with coverage for a DIFFERENT car does not surface the fallback", async () => {
    state.rows = [hopRow({ transport_status: "unable" })];
    state.packages = [pkg({ transport_mode: "shop_arranged", vin: "VIN-OTHER" })];
    state.vehicles = [COVERED_VEHICLE];
    render(<OwnerReferralStatus />);

    expect(
      await screen.findByText(/Your repair referral is still in place/)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/roadside coverage on file for this car/)
    ).not.toBeInTheDocument();
  });
});
