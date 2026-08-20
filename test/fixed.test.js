import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFixedElements, computeKeepFrames } from "../js/fixed.js";

// ST-6: fixed/sticky detection. A fixed header overflowing the viewport is
// reported; a normal in-flow element is not.
test("ST-6 detects fixed/sticky elements overflowing the viewport", () => {
  const viewport = { innerHeight: 800, innerWidth: 1200 };
  const elements = [
    {
      position: "fixed",
      top: "0px",
      bottom: "auto",
      rect: { top: 0, left: 0, right: 1200, bottom: 60, width: 1200, height: 60 },
    },
    {
      position: "static",
      top: "auto",
      bottom: "auto",
      rect: { top: 200, left: 0, right: 1200, bottom: 400, width: 1200, height: 200 },
    },
    {
      position: "sticky",
      top: "0px",
      bottom: "auto",
      rect: { top: 0, left: 0, right: 1200, bottom: 50, width: 1200, height: 50 },
    },
  ];

  const rects = detectFixedElements(elements, viewport);
  assert.equal(rects.length, 2);
  assert.deepEqual(rects[0], { top: 0, left: 0, width: 1200, height: 60 });

  // A fixed element that does NOT overflow the viewport (below the fold, off-screen) is ignored.
  const offscreen = [
    {
      position: "fixed",
      top: "auto",
      bottom: "auto",
      rect: { top: 5000, left: 0, right: 200, bottom: 5100, width: 200, height: 100 },
    },
  ];
  assert.equal(detectFixedElements(offscreen, viewport).length, 0);

  // Sticky without top/bottom is not treated as a pinned overlay.
  const stickyNoAnchor = [
    {
      position: "sticky",
      top: "auto",
      bottom: "auto",
      rect: { top: 100, left: 0, right: 1200, bottom: 300, width: 1200, height: 200 },
    },
  ];
  assert.equal(detectFixedElements(stickyNoAnchor, viewport).length, 0);
});

// ST-6b: computeKeepFrames — a fixed/sticky element is kept visible in exactly
// one frame so the stitched image shows it once: top-anchored elements in the
// first frame (top of the page), bottom-anchored ones in the last frame.
test("computeKeepFrames keeps a top header only in frame 0", () => {
  const vh = 800;
  const rects = [{ top: 0, left: 0, width: 1200, height: 60 }];
  assert.deepEqual(computeKeepFrames(rects, vh, 5), [0]);
});

test("computeKeepFrames keeps a bottom bar only in the last frame", () => {
  const vh = 800;
  const rects = [{ top: 740, left: 0, width: 1200, height: 60 }];
  assert.deepEqual(computeKeepFrames(rects, vh, 5), [4]);
});

test("computeKeepFrames keeps everything visible for a single frame", () => {
  const vh = 800;
  const rects = [
    { top: 0, left: 0, width: 1200, height: 60 },
    { top: 740, left: 0, width: 1200, height: 60 },
  ];
  assert.deepEqual(computeKeepFrames(rects, vh, 1), [0, 0]);
});

test("computeKeepFrames treats a center-boundary element as top-anchored", () => {
  const vh = 800; // boundary: top + height/2 === vh/2
  const rects = [{ top: 370, left: 0, width: 1200, height: 60 }];
  assert.deepEqual(computeKeepFrames(rects, vh, 6), [0]);
});

test("computeKeepFrames maps mixed elements to their own frames", () => {
  const vh = 800;
  const rects = [
    { top: 0, left: 0, width: 1200, height: 60 }, // header
    { top: 740, left: 0, width: 1200, height: 60 }, // bottom bar
    { top: 100, left: 0, width: 200, height: 40 }, // second header
  ];
  assert.deepEqual(computeKeepFrames(rects, vh, 6), [0, 5, 0]);
});