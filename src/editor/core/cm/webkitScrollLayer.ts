import { ViewPlugin } from "@codemirror/view";

// WebKit's GraphicsLayerCA::sizeRequiresTiledLayer switches backing at this size on macOS.
const TILE_THRESHOLD = 2048;

/** WebKit can retain the previous scroll layer each time an edit or fold crosses the tiling threshold. */
export const webkitScrollLayer = ViewPlugin.define((view) => {
  const scroller = view.scrollDOM;
  let tiled: boolean | undefined;
  let frame: number | undefined;

  function restore() {
    frame = undefined;
    scroller.classList.remove("cm-openidea-resetScrollLayer");
  }

  function cancel() {
    if (frame === undefined) return;
    cancelAnimationFrame(frame);
    restore();
  }

  // ResizeObserver runs after CodeMirror has scrolled the selection into view, before WebKit paints.
  const observer = new ResizeObserver(() => {
    if (!scroller.clientHeight) {
      tiled = undefined;
      cancel();
      return;
    }
    const previous = tiled;
    tiled = scroller.scrollHeight > TILE_THRESHOLD || scroller.scrollWidth > TILE_THRESHOLD;
    if (previous === undefined || previous === tiled || frame !== undefined || view.compositionStarted) return;

    // Hiding scrollbars for one frame can clamp the last few pixels of the scroll range.
    // Restore only an offset that WebKit clamped, so a new scroll or jump still wins.
    const { scrollTop, scrollLeft, scrollHeight, scrollWidth, offsetHeight, offsetWidth } = scroller;
    const maxTop = Math.max(0, scrollHeight - offsetHeight);
    const maxLeft = Math.max(0, scrollWidth - offsetWidth);
    scroller.classList.add("cm-openidea-resetScrollLayer");
    frame = requestAnimationFrame(() => {
      restore();
      if (scrollTop > maxTop && scroller.scrollTop === maxTop) scroller.scrollTop = scrollTop;
      if (scrollLeft > maxLeft && scroller.scrollLeft === maxLeft) scroller.scrollLeft = scrollLeft;
    });
  });
  observer.observe(view.contentDOM, { box: "border-box" });

  return {
    destroy() {
      observer.disconnect();
      cancel();
    },
  };
});
