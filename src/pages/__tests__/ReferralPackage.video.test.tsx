/**
 * S-2 (note 5.3): the shop package plays the full video when the signer
 * returns a link, with an always-visible "Open the video" link. Without a
 * video, the frames and audio show exactly as before.
 */
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  payload: null as Record<string, unknown> | null,
  signed: null as Record<string, unknown> | null,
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
    functions: {
      invoke: vi.fn(async () => ({ data: state.signed, error: null })),
    },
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

const FRAMES_AND_AUDIO = {
  video_frame_urls: ["chat-a.jpg", "chat-b.jpg"],
  audio_clip_url: "chat-audio-c.wav",
};

describe("ReferralPackage: full video (S-2)", () => {
  beforeEach(() => {
    state.payload = payload(FRAMES_AND_AUDIO);
  });

  it("plays the video, with the always-visible link, instead of frames and audio", async () => {
    state.signed = {
      status: "ok",
      frame_urls: ["https://signed/a.jpg", "https://signed/b.jpg"],
      audio_url: "https://signed/c.wav",
      video_url: "https://signed/v.webm?token=x",
    };
    const { container } = renderPage();

    const link = await screen.findByRole("link", { name: "Trouble playing? Open the video" });
    expect(link).toHaveAttribute("href", "https://signed/v.webm?token=x");
    expect(link).toHaveAttribute("target", "_blank");
    const video = container.querySelector("video");
    expect(video).toHaveAttribute("src", "https://signed/v.webm?token=x");
    expect(video).toHaveAttribute("playsinline");
    expect(screen.queryByText(/Video Frames/)).toBeNull();
    expect(screen.queryByText("Car Noise Recording")).toBeNull();
  });

  it("shows the frames and audio as before when there is no video", async () => {
    state.signed = {
      status: "ok",
      frame_urls: ["https://signed/a.jpg", "https://signed/b.jpg"],
      audio_url: "https://signed/c.wav",
      video_url: null,
    };
    const { container } = renderPage();

    expect(await screen.findByText(/Video Frames \(2\)/)).toBeInTheDocument();
    expect(screen.getByText("Car Noise Recording")).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByText("Trouble playing? Open the video")).toBeNull();
  });

  it("still works with a signer that does not send a video field (older function)", async () => {
    state.signed = {
      status: "ok",
      frame_urls: ["https://signed/a.jpg", "https://signed/b.jpg"],
      audio_url: null,
    };
    const { container } = renderPage();

    expect(await screen.findByText(/Video Frames \(2\)/)).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
  });

  it("drops unsigned paths and shows no player when the signer fails", async () => {
    state.signed = { status: "unavailable" };
    const { container } = renderPage();

    expect(await screen.findByText("Engine will not start")).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByText(/Video Frames/)).toBeNull();
  });
});
