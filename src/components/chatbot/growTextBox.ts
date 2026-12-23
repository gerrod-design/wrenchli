/** The tallest a chat text box gets before it scrolls inside. */
const MAX_HEIGHT = 120;

/**
 * Fits a chat text box to its text, up to MAX_HEIGHT, then lets it scroll inside.
 * Below that it can't scroll: scrollHeight leaves out the borders, so the box is
 * 2 px short and Windows browsers would show a scrollbar in an empty box.
 */
export function growTextBox(el: HTMLTextAreaElement): void {
  el.style.overflowY = "hidden";
  el.style.height = "auto";
  const needed = el.scrollHeight;
  el.style.height = `${Math.min(needed, MAX_HEIGHT)}px`;
  if (needed > MAX_HEIGHT) el.style.overflowY = "auto";
}
