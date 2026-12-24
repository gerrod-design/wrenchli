/**
 * S-2: the package carries the full video's path only when there is one.
 * Without a video the insert must not name the column at all, so Share
 * keeps working on a database where the migration has not run yet.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SHOP = {
  id: "shop-1",
  name: "Zebra Auto",
  address: "9 Ninth St",
  city: "Detroit",
  state: "MI",
  zip_code: "48202",
  lat: 42.36,
  lng: -83.07,
  offers_loaner: false,
  offers_shuttle: false,
  offers_pickup_delivery: false,
  mobility_notes: null,
};

const inserts: { referral_packages: any[] } = { referral_packages: [] };

vi.mock("@/lib/analytics", () => ({
  trackPlausibleEvent: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } } })),
    },
    from: vi.fn((table: string) => {
      if (table === "service_providers") {
        return {
          select: vi.fn(() => ({
            order: vi.fn(async () => ({ data: [SHOP], error: null })),
          })),
        };
      }
      if (table === "referral_packages") {
        return {
          insert: vi.fn((payload: any) => {
            inserts.referral_packages.push(payload);
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: { id: "pkg-1", token: "tok-1" },
                  error: null,
                })),
              })),
            };
          }),
        };
      }
      return { insert: vi.fn(async () => ({ error: null })) };
    }),
  },
}));

const wait = vi.hoisted(() => vi.fn());
vi.mock("@/lib/symptomMedia", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/symptomMedia")>()),
  waitForSavedVideo: (...args: unknown[]) => wait(...args),
}));

import ShareWithShopButton, { SHARE_VIDEO_WAIT_MS } from "../ShareWithShopButton";
import { readStashedSymptomMedia, stashSymptomMedia } from "@/lib/symptomMedia";

async function send() {
  await screen.findByText("Zebra Auto");
  fireEvent.click(screen.getByRole("button", { name: /Zebra Auto/ }));
  fireEvent.click(screen.getByRole("button", { name: /Send to first-choice shop/ }));
  await screen.findByText("Referral Package Created!");
}

describe("ShareWithShopButton: full video (S-2)", () => {
  beforeEach(() => {
    inserts.referral_packages.length = 0;
    wait.mockReset();
    wait.mockResolvedValue({ status: "none" });
  });

  it("waits for a video still uploading, then sends it (note 5.1)", async () => {
    wait.mockResolvedValue({ status: "ready", videoPath: "chat-late.webm" });
    render(
      <ShareWithShopButton pilot diagnosisTitle="Squeal" videoFrameUrls={["chat-a.jpg"]} />,
    );
    await send();
    expect(wait).toHaveBeenCalledWith(["chat-a.jpg"], SHARE_VIDEO_WAIT_MS);
    expect(inserts.referral_packages[0]).toMatchObject({ video_path: "chat-late.webm" });
  });

  it("after the time limit, 'Send without the video' sends without it", async () => {
    wait.mockResolvedValue({ status: "timeout" });
    render(
      <ShareWithShopButton pilot diagnosisTitle="Squeal" videoFrameUrls={["chat-a.jpg"]} />,
    );
    await screen.findByText("Zebra Auto");
    fireEvent.click(screen.getByRole("button", { name: /Zebra Auto/ }));
    fireEvent.click(screen.getByRole("button", { name: /Send to first-choice shop/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Send without the video" }));
    await screen.findByText("Referral Package Created!");
    expect(inserts.referral_packages[0]).not.toHaveProperty("video_path");
  });

  it("'Keep waiting' waits again and sends the video when it arrives", async () => {
    wait
      .mockResolvedValueOnce({ status: "timeout" })
      .mockResolvedValueOnce({ status: "ready", videoPath: "chat-slow.webm" });
    render(
      <ShareWithShopButton pilot diagnosisTitle="Squeal" videoFrameUrls={["chat-a.jpg"]} />,
    );
    await screen.findByText("Zebra Auto");
    fireEvent.click(screen.getByRole("button", { name: /Zebra Auto/ }));
    fireEvent.click(screen.getByRole("button", { name: /Send to first-choice shop/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep waiting" }));
    await screen.findByText("Referral Package Created!");
    expect(wait).toHaveBeenCalledTimes(2);
    expect(inserts.referral_packages[0]).toMatchObject({ video_path: "chat-slow.webm" });
  });

  it("sends at once, without a video, when none is coming", async () => {
    render(
      <ShareWithShopButton pilot diagnosisTitle="Squeal" videoFrameUrls={["chat-a.jpg"]} />,
    );
    await send();
    expect(screen.queryByText("Keep waiting")).toBeNull();
    expect(inserts.referral_packages[0]).not.toHaveProperty("video_path");
  });

  it("writes video_path on the package when there is a video", async () => {
    render(
      <ShareWithShopButton
        pilot
        diagnosisTitle="Squeal when braking"
        videoFrameUrls={["chat-a.jpg"]}
        videoPath="chat-v.webm"
      />,
    );
    await send();
    expect(inserts.referral_packages[0]).toMatchObject({
      video_frame_urls: ["chat-a.jpg"],
      video_path: "chat-v.webm",
    });
  });

  it("leaves the column out entirely when there is no video", async () => {
    render(<ShareWithShopButton pilot diagnosisTitle="Squeal when braking" />);
    await send();
    expect(inserts.referral_packages[0]).not.toHaveProperty("video_path");
  });

  it("clears the saved recording once the package is sent (note 5.1)", async () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      get length() {
        return data.size;
      },
      clear: () => data.clear(),
      getItem: (k: string) => data.get(k) ?? null,
      key: (i: number) => [...data.keys()][i] ?? null,
      removeItem: (k: string) => void data.delete(k),
      setItem: (k: string, v: string) => void data.set(k, String(v)),
    });
    stashSymptomMedia({ framePaths: ["chat-a.jpg"], audioPath: null, videoPath: "chat-v.webm" });

    render(
      <ShareWithShopButton
        pilot
        diagnosisTitle="Squeal when braking"
        videoFrameUrls={["chat-a.jpg"]}
        videoPath="chat-v.webm"
      />,
    );
    await send();

    expect(readStashedSymptomMedia()).toBeNull();
    vi.unstubAllGlobals();
  });
});
