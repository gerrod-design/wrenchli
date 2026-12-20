import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import GarageVehicleCard from "@/components/garage/GarageVehicleCard";
import type { GarageVehicle } from "@/hooks/useGarage";

// Same resolution contract as the main card: storage paths become signed
// URLs, direct http(s) URLs pass through, null stays null.
vi.mock("@/hooks/useVehicleOwnerPhoto", () => ({
  useResolvedVehiclePhoto: (photoUrl: string | null | undefined) => ({
    url: !photoUrl
      ? null
      : photoUrl.startsWith("http")
        ? photoUrl
        : "https://signed.example/thumb.jpg",
    loading: false,
  }),
}));

vi.mock("@/hooks/useRecallCount", () => ({
  useRecallCount: () => ({ count: null, loading: false }),
}));

const baseVehicle: GarageVehicle = {
  garageId: "local-1",
  year: "2022",
  make: "BMW",
  model: "M850i",
  trim: "xDrive GC",
  nickname: "",
  vin: "WBAGV8C0XNCH32006",
  color: "#1e40af",
  bodyType: "coupe",
  diagnosticHistory: [],
  savedAt: "2026-10-01T00:00:00Z",
  lastUsed: "2026-10-01T00:00:00Z",
};

function renderCard(vehicle: GarageVehicle) {
  return render(
    <MemoryRouter>
      <GarageVehicleCard vehicle={vehicle} onRemove={vi.fn()} onRename={vi.fn()} />
    </MemoryRouter>,
  );
}

describe("GarageVehicleCard photo vs silhouette (Direction C)", () => {
  it("shows the drawn silhouette when the vehicle has no photo", () => {
    const { container } = renderCard({ ...baseVehicle, photoUrl: null });
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("shows the owner photo thumbnail when photoUrl is a direct URL", () => {
    const { container } = renderCard({
      ...baseVehicle,
      photoUrl: "https://example.com/my-car.jpg",
    });
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://example.com/my-car.jpg");
    expect(img?.getAttribute("alt")).toBe("2022 BMW M850i xDrive GC");
  });

  it("resolves a storage path to a signed URL for the thumbnail", () => {
    const { container } = renderCard({
      ...baseVehicle,
      photoUrl: "user-1/veh-1/123-owner-photo.jpg",
    });
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://signed.example/thumb.jpg");
  });
});
