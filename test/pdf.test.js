import { test } from "node:test";
import assert from "node:assert/strict";
import { composePdf } from "../js/pdf.js";

function fakeJpeg(bytes = [0xff, 0xd8, 0xff, 0xd9]) {
  return Uint8Array.from(bytes);
}

const page = (over = {}) => ({
  jpeg: fakeJpeg(),
  jpegW: 100,
  jpegH: 50,
  mediaW: 612,
  mediaH: 792,
  drawW: 100,
  drawH: 50,
  drawX: 0,
  drawY: 0,
  ...over,
});

test("ST-7 single-page PDF has a valid skeleton", () => {
  const pdf = composePdf([page()]);
  const text = Buffer.from(pdf).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"), "header");
  assert.ok(text.includes("/Type /Catalog"), "catalog");
  assert.ok(text.includes("/Type /Pages"), "pages");
  assert.ok(text.includes("/Count 1"), "one page");
  assert.ok(text.includes("/Subtype /Image"), "image xobject");
  assert.ok(text.includes("/DCTDecode"), "jpeg filter");
  assert.ok(text.trimEnd().endsWith("%%EOF"), "EOF");
  assert.equal(
    (text.match(/\/Type \/Page[^s]/g) || []).length,
    1,
    "exactly one Page (not Pages)"
  );
});

test("ST-7 multi-page PDF reports correct count and xref", () => {
  const pdf = composePdf([
    page({ jpegW: 100, jpegH: 50, mediaW: 100, mediaH: 50, drawW: 100, drawH: 50 }),
    page({ jpegW: 200, jpegH: 80, mediaW: 200, mediaH: 80, drawW: 200, drawH: 80 }),
  ]);
  const text = Buffer.from(pdf).toString("latin1");
  assert.ok(text.includes("/Count 2"), "two pages");
  assert.ok(text.includes("xref"), "xref table");
  assert.ok(text.includes("trailer"), "trailer");
  assert.equal(
    (text.match(/\/Type \/Page[^s]/g) || []).length,
    2,
    "two Page objects"
  );
});

test("ST-7 throws on empty pages", () => {
  assert.throws(() => composePdf([]), /no pages/);
});