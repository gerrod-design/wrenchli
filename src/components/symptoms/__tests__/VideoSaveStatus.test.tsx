/**
 * S-2: the line above the assessment that says whether the full video was
 * saved, with a Retry when it was not (no silent failure).
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { VideoSaveStatus } from "@/components/symptoms/VideoSaveStatus";

describe("VideoSaveStatus", () => {
  it("shows that the video is being saved", () => {
    render(<VideoSaveStatus upload={new Promise(() => {})} onRetry={() => {}} />);
    expect(screen.getByText("Saving your video…")).toBeInTheDocument();
  });

  it("shows that the video was saved", async () => {
    render(
      <VideoSaveStatus upload={Promise.resolve("chat-v.webm")} onRetry={() => {}} />,
    );
    expect(await screen.findByText("Video saved.")).toBeInTheDocument();
  });

  it("shows a plain error with a Retry when the upload fails", async () => {
    const onRetry = vi.fn();
    render(<VideoSaveStatus upload={Promise.resolve(null)} onRetry={onRetry} />);

    expect(
      await screen.findByText(
        "We couldn't save your video. Your assessment is not affected.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("ignores the old upload's result after a retry", async () => {
    let failOld: (v: string | null) => void = () => {};
    const oldUpload = new Promise<string | null>((r) => {
      failOld = r;
    });
    const { rerender } = render(
      <VideoSaveStatus upload={oldUpload} onRetry={() => {}} />,
    );

    rerender(
      <VideoSaveStatus upload={Promise.resolve("chat-v2.webm")} onRetry={() => {}} />,
    );
    expect(await screen.findByText("Video saved.")).toBeInTheDocument();

    failOld(null);
    await oldUpload;
    await Promise.resolve();
    expect(screen.getByText("Video saved.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
