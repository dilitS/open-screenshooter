// open-screenshooter — settings model (Stage 2)
// Single source of truth for user settings. mergeSettings is pure so it can be
// unit-tested without chrome.storage.

export const SETTINGS_KEY = "settings";

export const DEFAULT_SETTINGS = {
  delay: 0,
  hideScrollbars: true,
  defaultFormat: "png",
  jpegQuality: 90,
  pdfPageSize: "letter",
  autoDownload: false,
  theme: "system",
};

const FORMATS = ["png", "jpeg"];
const PDF_SIZES = ["letter", "a4", "a3", "full"];
const THEMES = ["system", "light", "dark"];

function clampInt(value, min, max, fallback) {
  if (typeof value !== "number" || !isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

// Merge arbitrary stored input onto defaults, ignoring/clamping invalid fields.
export function mergeSettings(input) {
  const s = { ...DEFAULT_SETTINGS };
  if (!input || typeof input !== "object") return s;

  s.delay = clampInt(input.delay, 0, 60000, DEFAULT_SETTINGS.delay);
  if (typeof input.hideScrollbars === "boolean")
    s.hideScrollbars = input.hideScrollbars;
  if (FORMATS.includes(input.defaultFormat))
    s.defaultFormat = input.defaultFormat;
  s.jpegQuality = clampInt(
    input.jpegQuality,
    0,
    100,
    DEFAULT_SETTINGS.jpegQuality
  );
  if (PDF_SIZES.includes(input.pdfPageSize))
    s.pdfPageSize = input.pdfPageSize;
  if (typeof input.autoDownload === "boolean")
    s.autoDownload = input.autoDownload;
  if (THEMES.includes(input.theme)) s.theme = input.theme;

  return s;
}

export async function getSettings() {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const stored = await chrome.storage.local.get(SETTINGS_KEY);
      return mergeSettings(stored[SETTINGS_KEY]);
    }
  } catch {}
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return mergeSettings(s);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = mergeSettings({ ...current, ...partial });
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    }
  } catch {}
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}