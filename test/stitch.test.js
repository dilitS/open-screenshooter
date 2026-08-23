import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeCanvasSize,
  computeFrameRect,
  needsChunk,
  splitIntoPasses,
  MAX_CANVAS_PX,
} from "../js/stitch.js";

test("MAX_CANVAS_PX is standardized to 16000", () => {
  assert.equal(MAX_CANVAS_PX, 16000);
});

// ST-1: dpr=1, three 800px frames, totalHeight=2400 -> canvas 2400px tall,
// frames contiguous with no gaps/seams.
test("ST-1 three 800px frames at dpr=1 are contiguous, no gaps", () => {
  const width = 1200;
  const totalHeight = 2400;
  const dpr = 1;
  const size = computeCanvasSize(width, totalHeight, dpr);
  assert.equal(size.width, 1200);
  assert.equal(size.height, 2400);

  const frames = [0, 1, 2].map((i) => ({
    index: i,
    y: i * 800,
    height: 800,
    width,
  }));

  let prevEnd = 0;
  for (const f of frames) {
    const r = computeFrameRect(f, totalHeight, dpr);
    assert.equal(r.dy, prevEnd, `frame ${f.index} starts where previous ended`);
    assert.equal(r.dh, 800);
    prevEnd = r.dy + r.dh;
  }
  assert.equal(prevEnd, totalHeight);
});

// ST-2: dpr=2, logical width 1200 -> canvas width 2400 (2x scale).
test("ST-2 dpr=2 scales canvas dimensions by 2", () => {
  const size = computeCanvasSize(1200, 2400, 2);
  assert.equal(size.width, 2400);
  assert.equal(size.height, 4800);
});

// ST-3: last frame shorter than viewport. lastY=2000, total=2300 -> clipped to 300px.
test("ST-3 last partial frame is clipped to totalHeight - y", () => {
  const frame = { index: 2, y: 2000, height: 800, width: 1200 };
  const r = computeFrameRect(frame, 2300, 1);
  assert.equal(r.dy, 2000);
  assert.equal(r.dh, 300);
  assert.equal(r.dy + r.dh, 2300);
});

// ST-4: seam continuity — union of frames covers [0,total] with no gaps.
// The final partial frame intentionally overlaps the previous one (identical
// bottom-strip content), so overlaps are allowed; only gaps are failures.
test("ST-4 all frames cover [0,total] with no gaps", () => {
  const vh = 800;
  const total = 2300;
  const width = 1200;
  const ys = [0, 800, 1600, total - vh];
  const frames = ys.map((y, i) => ({ index: i, y, height: vh, width }));

  const rects = frames.map((f) => computeFrameRect(f, total, 1));
  rects.sort((a, b) => a.dy - b.dy);

  assert.equal(rects[0].dy, 0, "first frame starts at 0");
  let maxEnd = 0;
  for (const r of rects) {
    assert.ok(r.dy <= maxEnd, `no gap before frame at dy=${r.dy}`);
    maxEnd = Math.max(maxEnd, r.dy + r.dh);
  }
  assert.equal(maxEnd, total, "covers full height");
});

// ST-5: very long page exceeds canvas limit -> needsChunk true and passes split
// into bands each within the limit.
// ST-5: very long page exceeds canvas limit -> needsChunk true and passes split
// into bands each within the limit.
test("ST-5 long page needsChunk + splitIntoPasses stays within limit", () => {
  assert.equal(needsChunk(40000, 1, 16000), true);
  assert.equal(needsChunk(1000, 1, 16000), false);

  const passes = splitIntoPasses(40000, 1, 16000);
  assert.ok(passes.length >= 3, "splits into multiple bands");
  for (const p of passes) {
    assert.ok(
      p.endY - p.startY <= 16000,
      `band ${p.startY}-${p.endY} within limit`
    );
  }
  assert.equal(passes[0].startY, 0);
  assert.equal(passes[passes.length - 1].endY, 40000);
});

// ST-6: regression — a frame missing `width` (background dropped it when
// persisting frames) used to yield NaN drawImage args, silently drawing
// nothing. Must throw loudly instead.
test("ST-6 frame without width throws instead of drawing blank", () => {
  const frame = { index: 0, y: 0, height: 800 }; // no width
  assert.throws(
    () => computeFrameRect(frame, 2300, 2),
    /invalid geometry/
  );
});
