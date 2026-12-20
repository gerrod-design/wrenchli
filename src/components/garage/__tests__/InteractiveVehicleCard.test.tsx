import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import InteractiveVehicleCard from "@/components/garage/InteractiveVehicleCard";
import type { CloudVehicle } from "@/hooks/useCloudVehicles";
import type { MileageReading } from "@/lib/mileage";

const mockSetPhoto = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useVehicleOwnerPhoto", () => ({
  useResolvedVehiclePhoto: (photoUrl: string | null) => ({
    url: !photoUrl ? null : photoUrl.startsWith("http") ? photoUrl : "https://signed.example/hero.jpg",
    loading: false,
  }),
  useVehicleOwnerPhoto: () => ({
    setPhoto: mockSetPhoto,
    removePhoto: vi.fn(),
    busy: false,
  }),
}));

const baseVehicle: CloudVehicle = {
  id: "veh-1",
  user_id: "user-1",
  year: 2022,
  make: "BMW",
  model: "M850i",
  trim: "xDrive GC",
  nickname: null,
  vin: "WBAGV8C0XNCH32006",
  is_active: true,
  is_primary: false,
  photo_url: null,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
  vin_decoded_line: "M850i",
  vin_decoded_trim: "xDrive GC",
  vin_trim_known_gap: false,
} as CloudVehicle;

const latestReading: MileageReading = {
  id: "reading-1",
  vehicle_id: "veh-1",
  owner_user_id: "user-1",
  odometer_value: 27930,
  unit: "mi",
  odometer_miles: 27930,
  reading_date: "2026-10-17",
  source: "owner_reported",
  source_detail: "Seeded value — no source (R-50)",
  layer: "reported",
  status: "current",
  superseded_by: null,
  unsupported: true,
  outlier_confirmed: false,
  evidence_media: [],
  created_at: "2026-10-17T00:00:00Z",
};

function renderCard(vehicle: CloudVehicle, onDelete = vi.fn(), onEdit = vi.fn(), reading: MileageReading | null = latestReading) {
  return render(
    <MemoryRouter>
      <InteractiveVehicleCard
        vehicle={vehicle}
        latestReading={reading}
        unreadRecalls={0}
        onDelete={onDelete}
        onEdit={onEdit}
      />
    </MemoryRouter>,
  );
}

describe("InteractiveVehicleCard photo rendering", () => {
  beforeEach(() => {
    mockSetPhoto.mockReset();
    mockSetPhoto.mockResolvedValue("user-1/veh-1/123-owner-photo.jpg");
  });

  it("shows the Direction C invitation empty state when there is no owner photo", () => {
    const { container } = renderCard({ ...baseVehicle, photo_url: null });

    expect(screen.getByTestId("vehicle-photo-fallback")).toBeInTheDocument();
    expect(screen.getByText("Make it yours")).toBeInTheDocument();
    expect(screen.getByText(/Add a photo of your M850i/)).toBeInTheDocument();
    expect(screen.getByText("Take photo")).toBeInTheDocument();
    expect(screen.getByText("Upload photo")).toBeInTheDocument();
    // The redrawn silhouette stands in for the photo inside the frame.
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("renders the owner photo directly when photo_url is a plain url", () => {
    const { container } = renderCard({
      ...baseVehicle,
      photo_url: "https://example.com/my-car.jpg",
    });

    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://example.com/my-car.jpg");
    expect(screen.queryByTestId("vehicle-photo-fallback")).toBeNull();
  });

  it("renders the resolved signed url when photo_url is a storage path", () => {
    const { container } = renderCard({
      ...baseVehicle,
      photo_url: "user-1/veh-1/1792279882602-owner-photo.jpg",
    });

    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://signed.example/hero.jpg");
    expect(screen.queryByTestId("vehicle-photo-fallback")).toBeNull();
  });

  it("uploads through the existing photo flow when a file is chosen in the empty state", async () => {
    const { container } = renderCard({ ...baseVehicle, photo_url: null });

    const fileInputs = container.querySelectorAll('input[type="file"]');
    expect(fileInputs).toHaveLength(2);
    const file = new File(["fake-image"], "car.jpg", { type: "image/jpeg" });
    // The second input is Upload photo (the first is Take photo / camera).
    fireEvent.change(fileInputs[1], { target: { files: [file] } });

    await waitFor(() => expect(mockSetPhoto).toHaveBeenCalledWith(file));
    // The uploaded path resolves to a signed URL and the photo hero shows.
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "https://signed.example/hero.jpg",
    );
    expect(screen.queryByTestId("vehicle-photo-fallback")).toBeNull();
  });
});

describe("InteractiveVehicleCard mileage face (Batch 5, spec Q1)", () => {
  it("shows the sourced reading value and its date", () => {
    renderCard(baseVehicle);
    expect(screen.getByText("27,930 mi · Oct 17, 2026")).toBeInTheDocument();
  });

  it("shows the honest empty state when the ledger has no reading", () => {
    renderCard(baseVehicle, vi.fn(), vi.fn(), null);
    expect(screen.getByText("No reading on record yet")).toBeInTheDocument();
  });
});
