import { StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openideaTheme } from "./theme";
import { webkitScrollLayer } from "./webkitScrollLayer";

let view: EditorView;
let resize: () => void;
const disconnect = vi.fn();

beforeEach(() => {
  disconnect.mockClear();
  vi.useFakeTimers();
  view = new EditorView({ parent: document.body, extensions: [openideaTheme] });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private notify: () => void) {}
      observe(element: Element) {
        if (element === view.contentDOM) resize = this.notify;
      }
      disconnect = disconnect;
    },
  );
  view.dispatch({ effects: StateEffect.appendConfig.of(webkitScrollLayer) });
});

afterEach(() => {
  view.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function layout(height: number, width = 1200) {
  Object.defineProperties(view.scrollDOM, {
    scrollHeight: { configurable: true, value: height },
    scrollWidth: { configurable: true, value: width },
    clientHeight: { configurable: true, value: height ? 700 : 0 },
  });
  resize();
  return getComputedStyle(view.scrollDOM).overflow === "hidden";
}

it("resets the scroller for one frame on either crossing, leaving its offsets alone", () => {
  const scroller = view.scrollDOM;
  scroller.scrollLeft = 284;
  scroller.scrollTop = 654;
  expect(layout(2032, 2001)).toBe(false);
  expect(layout(2048, 2001)).toBe(false);
  expect(layout(2054, 2001)).toBe(true);
  vi.advanceTimersToNextFrame();
  expect(layout(2076, 2001)).toBe(false);
  expect(layout(2032, 2001)).toBe(true);
  vi.advanceTimersToNextFrame();
  expect(getComputedStyle(scroller).overflow).not.toBe("hidden");
  expect([scroller.scrollLeft, scroller.scrollTop]).toEqual([284, 654]);
});

it("keeps a wide document tiled when its height changes", () => {
  expect(layout(2032, 2421)).toBe(false);
  expect(layout(2054, 2421)).toBe(false);
  expect(layout(2032, 2421)).toBe(false);
  expect(layout(2032, 2001)).toBe(true);
});

it("keeps the last line visible above the horizontal scrollbar without overriding a new jump", () => {
  const scroller = view.scrollDOM;
  Object.defineProperty(scroller, "offsetHeight", { value: 710 });
  layout(2032, 2001);
  scroller.scrollTop = 1354;
  layout(2054, 2001);
  scroller.scrollTop = 1344;
  vi.advanceTimersToNextFrame();
  expect(scroller.scrollTop).toBe(1354);

  scroller.scrollTop = 1332;
  layout(2032, 2001);
  scroller.scrollTop = 120;
  vi.advanceTimersToNextFrame();
  expect(scroller.scrollTop).toBe(120);
});

it("skips composition and forgets the old size while detached", () => {
  layout(2032);
  const composing = vi.spyOn(view, "compositionStarted", "get").mockReturnValue(true);
  expect(layout(2054)).toBe(false);
  composing.mockReturnValue(false);
  expect(layout(0)).toBe(false);
  expect(layout(2032)).toBe(false);
});

it("clears a pending reset when a tab is closed", () => {
  layout(2032);
  expect(layout(2054)).toBe(true);
  const scroller = view.scrollDOM;
  view.destroy();
  expect(disconnect).toHaveBeenCalled();
  expect(scroller.classList.contains("cm-openidea-resetScrollLayer")).toBe(false);
});
