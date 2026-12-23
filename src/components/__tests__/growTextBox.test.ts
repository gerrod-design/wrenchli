/**
 * The chat text boxes: no scrollbar while the text fits, a scrollbar once it doesn't.
 * jsdom has no layout, so scrollHeight is set by hand.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { growTextBox } from "@/components/chatbot/growTextBox";

const box = (scrollHeight: number) => {
  const el = document.createElement("textarea");
  Object.defineProperty(el, "scrollHeight", { value: scrollHeight, configurable: true });
  return el;
};

describe("growTextBox", () => {
  it("one line: fits the text and shows no scrollbar", () => {
    const el = box(40);
    growTextBox(el);
    expect(el.style.height).toBe("40px");
    expect(el.style.overflowY).toBe("hidden");
  });

  it("exactly the tallest size: still no scrollbar", () => {
    const el = box(120);
    growTextBox(el);
    expect(el.style.height).toBe("120px");
    expect(el.style.overflowY).toBe("hidden");
  });

  it("long text: stops at 120 px and can be scrolled", () => {
    const el = box(300);
    growTextBox(el);
    expect(el.style.height).toBe("120px");
    expect(el.style.overflowY).toBe("auto");
  });

  it("goes back to no scrollbar when a long text is cleared", () => {
    const el = box(300);
    growTextBox(el);
    Object.defineProperty(el, "scrollHeight", { value: 40, configurable: true });
    growTextBox(el);
    expect(el.style.height).toBe("40px");
    expect(el.style.overflowY).toBe("hidden");
  });

  it.each(["ChatBot", "InlineChatWidget"])("%s uses it for its text boxes", (name) => {
    const source = readFileSync(resolve(__dirname, `../${name}.tsx`), "utf8");
    expect(source).toMatch(/growTextBox\((el|ref\.current)\)/);
    expect(source).not.toContain("style.height =");
  });
});
