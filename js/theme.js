// open-screenshooter — shared theme logic
// Applies theme to document.documentElement.dataset.theme and syncs across pages.

import { getSettings, saveSettings, DEFAULT_SETTINGS } from "./settings.js";

let currentTheme = DEFAULT_SETTINGS.theme;
let mediaQuery = null;
let storageListenerAttached = false;

function resolveTheme(theme) {
  if (theme === "system") {
    return mediaQuery?.matches ? "dark" : "light";
  }
  return theme;
}

function applyTheme(theme) {
  currentTheme = theme;
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.theme = resolved;
}

export async function initTheme() {
  const settings = await getSettings();
  currentTheme = settings.theme;
  applyTheme(currentTheme);

  // Listen for system theme changes
  mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  mediaQuery.addEventListener?.("change", () => {
    if (currentTheme === "system") {
      applyTheme("system");
    }
  });

  // Listen for storage changes (theme changed in another page)
  if (!storageListenerAttached && typeof chrome !== "undefined" && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.settings) {
        const newSettings = changes.settings.newValue;
        if (newSettings?.theme && newSettings.theme !== currentTheme) {
          currentTheme = newSettings.theme;
          applyTheme(currentTheme);
        }
      }
    });
    storageListenerAttached = true;
  }
}

export function getCurrentTheme() {
  return currentTheme;
}

export function getResolvedTheme() {
  return resolveTheme(currentTheme);
}

// For pages that need to cycle theme (editor, etc.)
export async function cycleTheme() {
  const themes = ["system", "light", "dark"];
  const next = themes[(themes.indexOf(currentTheme) + 1) % themes.length];
  await saveSettings({ theme: next });
  currentTheme = next;
  applyTheme(currentTheme);
  return next;
}