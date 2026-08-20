import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeSettings, DEFAULT_SETTINGS } from "../js/settings.js";

test("ST-8 returns defaults for null/undefined/non-object", () => {
  assert.deepEqual(mergeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(mergeSettings(undefined), { ...DEFAULT_SETTINGS });
  assert.deepEqual(mergeSettings(42), { ...DEFAULT_SETTINGS });
  assert.deepEqual(mergeSettings({}), { ...DEFAULT_SETTINGS });
});

test("ST-8 overrides defaults with valid partial settings", () => {
  const s = mergeSettings({ delay: 500, defaultFormat: "jpeg", autoDownload: true });
  assert.equal(s.delay, 500);
  assert.equal(s.defaultFormat, "jpeg");
  assert.equal(s.autoDownload, true);
  assert.equal(s.hideScrollbars, DEFAULT_SETTINGS.hideScrollbars);
  assert.equal(s.jpegQuality, DEFAULT_SETTINGS.jpegQuality);
});

test("ST-8 clamps numeric ranges", () => {
  const s = mergeSettings({ delay: -50, jpegQuality: 250 });
  assert.equal(s.delay, 0, "delay min 0");
  assert.equal(s.jpegQuality, 100, "quality max 100");
  const s2 = mergeSettings({ delay: 999999, jpegQuality: -5 });
  assert.equal(s2.delay, 60000, "delay max 60000");
  assert.equal(s2.jpegQuality, 0, "quality min 0");
});

test("ST-8 ignores invalid enum values", () => {
  const s = mergeSettings({ defaultFormat: "gif", pdfPageSize: "b0" });
  assert.equal(s.defaultFormat, DEFAULT_SETTINGS.defaultFormat);
  assert.equal(s.pdfPageSize, DEFAULT_SETTINGS.pdfPageSize);
});

test("ST-8 theme: valid values pass through, garbage falls back to system", () => {
  assert.equal(DEFAULT_SETTINGS.theme, "system");
  assert.equal(mergeSettings({ theme: "dark" }).theme, "dark");
  assert.equal(mergeSettings({ theme: "light" }).theme, "light");
  assert.equal(mergeSettings({ theme: "system" }).theme, "system");
  assert.equal(mergeSettings({ theme: "neon" }).theme, "system");
  assert.equal(mergeSettings({}).theme, "system");
});

test("ST-8 ignores wrong types but keeps boolean false", () => {
  const s = mergeSettings({ hideScrollbars: "yes", autoDownload: false });
  assert.equal(s.hideScrollbars, DEFAULT_SETTINGS.hideScrollbars);
  assert.equal(s.autoDownload, false);
});