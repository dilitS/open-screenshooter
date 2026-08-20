// open-screenshooter — options page logic (Stage 2)
// Loads settings into the form, persists changes (debounced) via js/settings.js.
import { getSettings, saveSettings, DEFAULT_SETTINGS } from "./settings.js";
import { initTheme } from "./theme.js";
import { t } from "./i18n.js";

const els = {
  delay: document.getElementById("delay"),
  hideScrollbars: document.getElementById("hideScrollbars"),
  defaultFormat: Array.from(document.getElementsByName("defaultFormat")),
  jpegQuality: document.getElementById("jpegQuality"),
  qualityVal: document.getElementById("qualityVal"),
  pdfPageSize: document.getElementById("pdfPageSize"),
  autoDownload: document.getElementById("autoDownload"),
  status: document.getElementById("status"),
};

function currentFormat() {
  const checked = els.defaultFormat.find((r) => r.checked);
  return checked ? checked.value : DEFAULT_SETTINGS.defaultFormat;
}

function applyToUI(s) {
  els.delay.value = s.delay;
  els.hideScrollbars.checked = s.hideScrollbars;
  els.defaultFormat.forEach((r) => (r.checked = r.value === s.defaultFormat));
  els.jpegQuality.value = s.jpegQuality;
  els.qualityVal.textContent = s.jpegQuality;
  els.pdfPageSize.value = s.pdfPageSize;
  els.autoDownload.checked = s.autoDownload;
}

let saveTimer = null;
function onChanged() {
  const next = {
    delay: Number(els.delay.value),
    hideScrollbars: els.hideScrollbars.checked,
    defaultFormat: currentFormat(),
    jpegQuality: Number(els.jpegQuality.value),
    pdfPageSize: els.pdfPageSize.value,
    autoDownload: els.autoDownload.checked,
  };
  els.qualityVal.textContent = next.jpegQuality;
  els.status.textContent = "Saving…";
  els.status.className = "status-pill";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const saved = await saveSettings(next);
    applyToUI(saved);
    els.status.textContent = "Saved";
    els.status.className = "status-pill ok";
    setTimeout(() => {
      if (els.status.textContent === "Saved") els.status.textContent = "";
    }, 2000);
  }, 250);
}

function bind() {
  els.delay.addEventListener("input", onChanged);
  els.hideScrollbars.addEventListener("change", onChanged);
  els.defaultFormat.forEach((r) => r.addEventListener("change", onChanged));
  els.jpegQuality.addEventListener("input", onChanged);
  els.pdfPageSize.addEventListener("change", onChanged);
  els.autoDownload.addEventListener("change", onChanged);
}

async function init() {
  await initTheme();
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  applyToUI(await getSettings());
  bind();
}

init();