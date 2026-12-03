import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render } from "@testing-library/react";
import PulseLogo, { EKG_TRACE_PATH, markPulseIntroPlayed, pulseIntroPlayed } from "../PulseLogo";

describe("PulseLogo", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("traces the EKG line from the real logo, spike included", () => {
    // Points read off wrenchli-logo.jpeg (100x100 logo space) and
    // visually verified against the asset.
    expect(EKG_TRACE_PATH.startsWith("M28 51.5")).toBe(true);
    expect(EKG_TRACE_PATH).toContain("L64.5 34"); // the spike peak
    expect(EKG_TRACE_PATH).toContain("L70.5 64"); // the deep trough
    expect(EKG_TRACE_PATH).toContain("L97.5 53.5"); // the flat tail
  });

  it("still mode renders the plain logo with no overlay", () => {
    const { container } = render(<PulseLogo mode="still" />);
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("loading mode overlays the trace on the logo", () => {
    const { container } = render(<PulseLogo mode="loading" />);
    const paths = container.querySelectorAll("svg path");
    expect(paths.length).toBeGreaterThan(0);
    expect(paths[0].getAttribute("d")).toBe(EKG_TRACE_PATH);
  });

  it("intro mode draws the trace and rides a dot along it", () => {
    const { container } = render(<PulseLogo mode="intro" />);
    expect(container.querySelectorAll("svg path").length).toBeGreaterThan(0);
    expect(container.querySelector("svg circle")).not.toBeNull();
  });

  it("remembers the intro for the rest of the session", () => {
    expect(pulseIntroPlayed()).toBe(false);
    markPulseIntroPlayed();
    expect(pulseIntroPlayed()).toBe(true);
  });

  describe("prefers-reduced-motion", () => {
    const original = window.matchMedia;
    afterEach(() => {
      window.matchMedia = original;
    });

    it("renders the static logo even in intro mode", () => {
      window.matchMedia = vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })) as unknown as typeof window.matchMedia;
      const { container } = render(<PulseLogo mode="intro" />);
      expect(container.querySelector("img")).not.toBeNull();
      expect(container.querySelector("svg")).toBeNull();
    });
  });
});
