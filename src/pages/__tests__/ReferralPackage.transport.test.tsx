/**
 * Mobility Brief 4 — the shop-facing transport section of the
 * referral package view.
 *
 * Contract under test:
 *  - Under owner-arranged, the transport section LEADS with the
 *    brief's exact statement (provider as recorded in the
 *    owner's Garage) and the shop's transport action controls
 *    are hidden — no double dispatch — while the thread status
 *    stays visible.
 *  - The outcome form shows no shop transport charge field for
 *    an owner-arranged tow.
 *  - Under shop-arranged, everything is exactly as Brief 3 left
 *    it: status select, charge input, update button, and the
 *    outcome transport cost field.
 */
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const state = {
  payload: null as Record<string, unknown> | null,
};

vi.mock("@/components/SEO", () => ({ default: () => null }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async (name: string) => {
      if (name === "get_referral_package_by_token") {
        return { data: state.payload, error: null };
      }
      return { data: { ok: true }, error: null };
    }),
  },
}));

import ReferralPackage from "../ReferralPackage";

function payload(partial: Record<string, unknown>) {
  return {
    id: "pkg-1",
    token: "tok-1",
    user_id: "user-1",
    created_at: "2026-11-28T10:00:00Z",
    expires_at: "2027-06-01T00:00:00Z",
    vehicle_year: "2021",
    vehicle_make: "Ford",
    vehicle_model: "F-150",
    vehicle_trim: null,
    vin: "VIN-1",
    diagnosis_title: "Engine will not start",
    diagnosis_code: null,
    diagnosis_urgency: "high",
    diagnosis_details: {},
    diy_feasibility: null,
    estimated_cost_low: 300,
    estimated_cost_high: 600,
    cost_estimate_details: {},
    metro_area: "detroit",
    zip_code: "48201",
    photo_urls: [],
    audio_clip_url: null,
    video_frame_urls: [],
    chat_summary: null,
    customer_notes: null,
    transport_requested: true,
    transport_note: "In the driveway",
    transport_mode: "shop_arranged",
    roadside_coverage: null,
    quote_request_id: null,
    view_count: 1,
    pdf_download_count: 0,
    referral_count: 1,
    active_referral: {
      id: "hop-1",
      shop_id: "shop-1",
      status: "accepted",
      preference_order: 1,
      sent_at: "2026-11-28T10:00:00Z",
      viewed_at: "2026-11-28T10:30:00Z",
      responded_at: "2026-11-28T11:00:00Z",
      window_expires_at: null,
      outcome_found: null,
      outcome_did: null,
      outcome_cost: null,
      outcome_transport_cost: null,
      outcome_reported_at: null,
      outcome_reported_by: null,
      completion_confirmed_by: null,
      completion_confirmed_at: null,
      founder_flagged: false,
      disputed_at: null,
      transport_status: "arranged",
      transport_charge_stated: null,
      referral_kind: "repair",
    },
    shop: { id: "shop-1", name: "Test Auto Repair", offers_pickup_delivery: true },
    inspection: null,
    visit_minimum: null,
    inspection_report: null,
    pre_assessment: null,
    ...partial,
  };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/referral/tok-1"]}>
      <Routes>
        <Route path="/referral/:token" element={<ReferralPackage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("ReferralPackage — Mobility Brief 4 shop transport view", () => {
  it("owner-arranged: exact lead line, controls hidden, thread visible, no outcome transport field", async () => {
    state.payload = payload({
      transport_mode: "owner_arranged",
      roadside_coverage: { provider: "aaa", provider_name: null },
      active_referral: {
        ...(payload({}).active_referral as Record<string, unknown>),
        transport_status: "owner_booked",
      },
    });
    renderPage();

    expect(
      await screen.findByText(
        "Owner is arranging their own tow (roadside coverage: AAA, as recorded in their Garage). Do not dispatch a tow for this vehicle."
      )
    ).toBeInTheDocument();

    // The thread stays visible (status as recorded by the owner).
    expect(screen.getByText(/Transport status:/)).toBeInTheDocument();
    expect(screen.getByText("Tow booked with your provider")).toBeInTheDocument();
    expect(screen.getByText(/Owner.s note: In the driveway/)).toBeInTheDocument();

    // The shop's transport action controls are gone.
    expect(
      screen.queryByRole("button", { name: "Update transport status" })
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Update transport status")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/Your pickup\/delivery charge/)
    ).not.toBeInTheDocument();

    // No shop transport charge field on the outcome form either.
    expect(
      screen.queryByLabelText(/Pickup\/delivery cost \(USD, optional\)/)
    ).not.toBeInTheDocument();
  });

  it("owner-arranged with a typed provider name shows the name as recorded", async () => {
    state.payload = payload({
      transport_mode: "owner_arranged",
      roadside_coverage: { provider: "other", provider_name: "Good Sam" },
    });
    renderPage();

    expect(
      await screen.findByText(
        "Owner is arranging their own tow (roadside coverage: Good Sam, as recorded in their Garage). Do not dispatch a tow for this vehicle."
      )
    ).toBeInTheDocument();
  });

  it("shop-arranged: Brief 3 controls and outcome transport field unchanged", async () => {
    state.payload = payload({ transport_mode: "shop_arranged" });
    renderPage();

    expect(
      await screen.findByText(/The owner is asking your shop to arrange pickup and delivery/)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Do not dispatch a tow for this vehicle/)
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Update transport status" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Update transport status")).toBeInTheDocument();
    expect(
      screen.getByLabelText(/Your pickup\/delivery charge/)
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/Pickup\/delivery cost \(USD, optional\)/)
    ).toBeInTheDocument();
  });
});
