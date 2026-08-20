// open-screenshooter — fixed/sticky element detection (Stage 1)
// Pure helper: given element descriptors and the viewport, returns rects of
// fixed/sticky elements that overflow the viewport. Exported for unit testing;
// content.js wraps the DOM gathering with an equivalent inline routine.

export function detectFixedElements(elements, viewport) {
  const { innerHeight, innerWidth } = viewport;
  const rects = [];
  for (const el of elements) {
    const position = el.position;
    if (position !== "fixed" && position !== "sticky") continue;
    if (
      position === "sticky" &&
      (el.top === "auto" || el.top === "") &&
      (el.bottom === "auto" || el.bottom === "")
    )
      continue;
    const r = el.rect;
    const overflows =
      r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0;
    if (overflows) {
      rects.push({ top: r.top, left: r.left, width: r.width, height: r.height });
    }
  }
  return rects;
}

// Decide in which frame each detected fixed/sticky element must stay visible
// so it appears exactly once in the stitched image. A fixed element is
// captured in EVERY frame (it never leaves the viewport); hiding it in every
// frame but its "home" one prevents duplicates and reveals the content behind
// it. Top-anchored elements (headers) belong to the first frame (top of the
// page), bottom-anchored ones (bottom bars) to the last frame (bottom of the
// page). Frame indices are positions in the capture's frame list.
export function computeKeepFrames(rects, vh, frameCount) {
  if (frameCount <= 1) return rects.map(() => 0);
  return rects.map((r) =>
    r.top + r.height / 2 <= vh / 2 ? 0 : frameCount - 1
  );
}