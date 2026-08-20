import { test } from "node:test";
import assert from "node:assert/strict";
import { thumbnailSize } from "../js/thumb.js";

test("ST-12 thumbnailSize keeps small images unchanged", () => {
  assert.deepEqual(thumbnailSize(100, 100, 240), { w: 100, h: 100 });
  assert.deepEqual(thumbnailSize(200, 180, 240), { w: 200, h: 180 });
});

test("ST-12 thumbnailSize scales landscape down to max width", () => {
  assert.deepEqual(thumbnailSize(1200, 600, 240), { w: 240, h: 120 });
});

test("ST-12 thumbnailSize scales portrait down to max height", () => {
  assert.deepEqual(thumbnailSize(1200, 2400, 240), { w: 120, h: 240 });
});

test("ST-12 thumbnailSize never upscales and clamps degenerate input", () => {
  assert.deepEqual(thumbnailSize(0, 0, 240), { w: 0, h: 0 });
  assert.deepEqual(thumbnailSize(50, 0, 240), { w: 0, h: 0 });
  const r = thumbnailSize(4000, 3000, 240);
  assert.ok(r.w <= 240 && r.h <= 240 && r.w > 0 && r.h > 0);
});

test("ST-12 thumbnailSize respects a custom max", () => {
  assert.deepEqual(thumbnailSize(1000, 500, 100), { w: 100, h: 50 });
});
