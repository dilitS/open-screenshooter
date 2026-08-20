// open-screenshooter — editor (M1, Stage 3 rebuild)
// Loads a screenshot from IndexedDB (?id=) and drives the layered editor:
//   js/editor-render.js      — base + overlay canvases (§3.3)
//   js/editor-interactions.js — pointer events, tool dispatcher, shortcuts (§3.10)
//   js/editor-core.js        — pure object model + history
// Export/save flatten base+overlay onto a temporary canvas at full image size
// (crop is applied later via computeFlattenLayout).

import { getScreenshot, addScreenshot, putScreenshot } from "./storage.js";
import { downloadCanvas } from "./export.js";
import { getSettings, saveSettings } from "./settings.js";
import { t } from "./i18n.js";
import { createEditorRenderer } from "./editor-render.js";
import { createInteractions } from "./editor-interactions.js";
import { ToolDefaults, imageToScreen, computeFitScale, computeFlattenLayout, drawAnnotation } from "./editor-core.js";
import { EMOJI_SET } from "./emoji-set.js";
import { initTheme, cycleTheme as themeCycle } from "./theme.js";

const params = new URLSearchParams(location.search);
const shotId = params.get("id");

const baseCanvas = document.getElementById("baseCanvas");
const overlayCanvas = document.getElementById("overlayCanvas");
const stageCanvas = document.getElementById("stageCanvas");
const stageEl = document.getElementById("stageEl");
const statusEl = document.getElementById("status");
const backBtn = document.getElementById("backBtn");
const copyBtn = document.getElementById("copyBtn");
const saveBtn = document.getElementById("saveBtn");
const downloadBtn = document.getElementById("downloadBtn");
const themeBtn = document.getElementById("themeBtn");
const menuItems = document.querySelector(".menu-items");
const undoBtn = document.getElementById("undoBtn");
const redoBtn = document.getElementById("redoBtn");

// Zoom state (§3.11)
const MIN_ZOOM = 0.01;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
const FIT_PADDING = 32;

let img = null; // image element, set in init()
let scale = 1; // current zoom scale, CSS sizing only; canvas buffers stay at natural size
let fitScale = 1; // the scale that was fit-to-screen; used by window-resize logic

// ── Zoom ──────────────────────────────────────────────────────────
function applyZoom(nextScale) {
  if (!img) return;
  // clamp (no early return here: the initial fit can equal the default scale=1,
  // and skipping the style writes would leave .stage-canvas at 0×0, clipping the canvas)
  const s = Math.min(Math.max(nextScale, MIN_ZOOM), MAX_ZOOM);

  // set CSS width/height on both canvases AND the stage div
  const naturalW = img.naturalWidth;
  const naturalH = img.naturalHeight;
  const cssW = naturalW * s;
  const cssH = naturalH * s;
  baseCanvas.style.width = `${cssW}px`;
  baseCanvas.style.height = `${cssH}px`;
  overlayCanvas.style.width = `${cssW}px`;
  overlayCanvas.style.height = `${cssH}px`;
  stageCanvas.style.width = `${cssW}px`;
  stageCanvas.style.height = `${cssH}px`;

  scale = s;
  // trigger repaint so overlay handles redraw at new scale via setScale
  renderer.setScale(s);
  updateZoomIndicator();
}

function fitToScreen() {
  if (!img) return;
  const viewportW = stageEl.clientWidth - 2 * FIT_PADDING;
  const viewportH = stageEl.clientHeight - 2 * FIT_PADDING;
  const computed = computeFitScale(img.naturalWidth, img.naturalHeight, viewportW, viewportH, FIT_PADDING);
  fitScale = computed;
  applyZoom(computed);
  // reset stage scroll so image stays top-left
  stageEl.scrollLeft = 0;
  stageEl.scrollTop = 0;
  updateZoomIndicator();
}

function zoomIn() {
  applyZoom(scale * ZOOM_STEP);
}

function zoomOut() {
  applyZoom(scale / ZOOM_STEP);
}

function updateZoomIndicator() {
  const percent = Math.round(scale * 100);
  zoomLevel.textContent = `${percent}%`;
}

const renderer = createEditorRenderer({ baseCanvas, overlayCanvas });
const panelBody = document.getElementById("panelBody");

let currentShot = null; // source screenshot record when opened via ?id=
let toolDefaults = { ...ToolDefaults }; // per-session tool defaults (§3.9 panel)

// Control map per tool (§3.9): which style fields the panel shows for each kind.
// Labels are i18n keys resolved via t().
const FIELD_DEFS = {
  rect: [
    { key: "color", label: "field_color", type: "color" },
    { key: "strokeWidth", label: "field_stroke", type: "number", min: 1, max: 30 },
    { key: "opacity", label: "field_opacity", type: "range", min: 0, max: 1, step: 0.05 },
    { key: "fill", label: "field_fill", type: "color-optional" },
    { key: "fillOpacity", label: "field_fill_opacity", type: "range", min: 0, max: 1, step: 0.05 },
  ],
  arrow: [
    { key: "color", label: "field_color", type: "color" },
    { key: "strokeWidth", label: "field_stroke", type: "number", min: 1, max: 30 },
    { key: "opacity", label: "field_opacity", type: "range", min: 0, max: 1, step: 0.05 },
    { key: "headSize", label: "field_arrow_head", type: "number", min: 4, max: 40 },
  ],
  text: [
    { key: "color", label: "field_color", type: "color" },
    { key: "fontSize", label: "field_size", type: "number", min: 8, max: 72 },
    { key: "fontFamily", label: "field_font", type: "font-family" },
    { key: "fontWeight", label: "field_weight", type: "font-weight" },
    { key: "background", label: "field_background", type: "color-optional" },
    { key: "opacity", label: "field_opacity", type: "range", min: 0, max: 1, step: 0.05 },
  ],
  emoji: [
    { key: "size", label: "field_size", type: "number", min: 8, max: 120 },
    { key: "opacity", label: "field_opacity", type: "range", min: 0, max: 1, step: 0.05 },
  ],
  blur: [
    { key: "blurMode", label: "field_blur_mode", type: "blur-mode" },
    { key: "blurIntensity", label: "field_blur_intensity", type: "range", min: 4, max: 40, step: 2 },
  ],
};

function makePanelInput(def, getValue, setValue) {
  switch (def.type) {
    case "color": {
      const input = document.createElement("input");
      input.type = "color";
      input.value = getValue() || "#000000";
      input.addEventListener("input", () => setValue(input.value));
      return input;
    }
    case "blur-mode": {
      const input = document.createElement("select");
      const optBlur = document.createElement("option");
      optBlur.value = "blur";
      optBlur.textContent = t("mode_blur") || "Blur";
      const optPixel = document.createElement("option");
      optPixel.value = "pixelate";
      optPixel.textContent = t("mode_pixelate") || "Pixelate";
      input.append(optBlur, optPixel);
      input.value = getValue() || "blur";
      input.addEventListener("change", () => setValue(input.value));
      return input;
    }
    case "number": {
      const input = document.createElement("input");
      input.type = "number";
      input.min = def.min;
      input.max = def.max;
      input.value = getValue();
      input.addEventListener("change", () => setValue(Number(input.value)));
      return input;
    }
    case "range": {
      const input = document.createElement("input");
      input.type = "range";
      input.min = def.min;
      input.max = def.max;
      input.step = def.step;
      input.value = getValue();
      input.addEventListener("input", () => setValue(Number(input.value)));
      return input;
    }
    case "font-family": {
      const input = document.createElement("select");
      for (const f of ["sans-serif", "serif", "monospace", "Arial", "Georgia", "Courier New", "Impact"]) {
        const o = document.createElement("option");
        o.value = f;
        o.textContent = f;
        input.append(o);
      }
      input.value = getValue();
      input.addEventListener("change", () => setValue(input.value));
      return input;
    }
    case "font-weight": {
      const input = document.createElement("select");
      for (const w of ["normal", "bold", "lighter", "bolder"]) {
        const o = document.createElement("option");
        o.value = w;
        o.textContent = w;
        input.append(o);
      }
      input.value = getValue();
      input.addEventListener("change", () => setValue(input.value));
      return input;
    }
    case "color-optional": {
      const wrap = document.createElement("span");
      wrap.className = "field-row";
      const check = document.createElement("input");
      check.type = "checkbox";
      const color = document.createElement("input");
      color.type = "color";
      const v = getValue();
      check.checked = !!v;
      color.value = v || "#ffffff";
      color.disabled = !check.checked;
      const sync = () => setValue(check.checked ? color.value : null);
      check.addEventListener("change", () => {
        color.disabled = !check.checked;
        sync();
      });
      color.addEventListener("input", sync);
      wrap.append(check, color);
      return wrap;
    }
  }
}

function panelField(labelText, input) {
  const wrap = document.createElement("label");
  wrap.className = "field";
  const span = document.createElement("span");
  span.textContent = labelText;
  wrap.append(span, input);
  return wrap;
}

function renderPanel() {
  const s = renderer.getState();
  const sel = s.selection != null ? s.annotations[s.selection] : null;
  panelBody.replaceChildren();

  if (sel) {
    for (const def of FIELD_DEFS[sel.kind] ?? []) {
      panelBody.append(
        panelField(t(def.label), makePanelInput(def, () => sel[def.key], (v) => interactions.updateSelected({ [def.key]: v }))),
      );
    }
    return;
  }

  if (!FIELD_DEFS[currentTool]) {
    const p = document.createElement("p");
    p.className = "panel-hint";
    p.textContent = t("editor_hint");
    panelBody.append(p);
    return;
  }

  for (const def of FIELD_DEFS[currentTool]) {
    panelBody.append(
      panelField(t(def.label), makePanelInput(def, () => toolDefaults[def.key], (v) => { toolDefaults[def.key] = v; })),
    );
  }
}

let statusTimer = null;
function showStatus(msg, ok = true) {
  clearTimeout(statusTimer);
  statusEl.textContent = msg;
  statusEl.className = "status show " + (ok ? "ok" : "err");

  if (ok) {
    statusTimer = setTimeout(() => {
      statusEl.classList.remove("show");
    }, 3500);
  }
}

/** Flattened export canvas: crop applied (clip + annotation translation, §3.6). */
function flatten() {
  const { w, h } = renderer.size();
  const { annotations, cropRect } = renderer.getState();
  const layout = computeFlattenLayout({ annotations, cropRect }, w, h);

  const out = document.createElement("canvas");
  out.width = layout.clipRect.w;
  out.height = layout.clipRect.h;
  const ctx = out.getContext("2d");

  ctx.drawImage(
    baseCanvas,
    layout.clipRect.x, layout.clipRect.y, layout.clipRect.w, layout.clipRect.h,
    0, 0, layout.clipRect.w, layout.clipRect.h,
  );

  ctx.save();
  ctx.translate(layout.offsetX, layout.offsetY);
  for (const a of layout.annotations) {
    ctx.save();
    ctx.rect(0, 0, out.width, out.height);
    ctx.clip();
    drawAnnotation(ctx, a, baseCanvas);
    ctx.restore();
  }
  ctx.restore();
  return out;
}

let currentTool = "select";

const interactions = createInteractions({
  canvas: overlayCanvas,
  renderer,
  defaults: toolDefaults,
  onTextEdit: (opts) => openInlineText(opts),
  onEmojiPick: (opts) => openEmojiPalette(opts),
  onChange: ({ tool, canUndo, canRedo }) => {
    currentTool = tool;
    document.querySelectorAll(".tool[data-tool]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === tool);
    });
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;
    renderPanel();
  },
});

// ── Inline text editing ──

let textEditor = null;

function openInlineText({ x, y, initial, commit, cancel }) {
  closeTextEditor();
  const el = document.createElement("textarea");
  el.className = "inline-text";
  el.spellcheck = false;
  el.value = initial;

  const rect = overlayCanvas.getBoundingClientRect();
  const scale = rect.width / overlayCanvas.width || 1;
  const pt = imageToScreen({ x, y }, { scale, offset: { x: 0, y: 0 } });
  const selected = renderer.getState().selection;
  const font = selected != null ? renderer.getState().annotations[selected] : null;
  const fontSize = font?.fontSize ?? toolDefaults.fontSize;
  const fontFamily = font?.fontFamily ?? toolDefaults.fontFamily;
  const fontWeight = font?.fontWeight ?? toolDefaults.fontWeight;
  const color = font?.color ?? toolDefaults.color;
  const stageW = stageCanvas.clientWidth || rect.width;
  const stageH = stageCanvas.clientHeight || rect.height;
  const safeX = Math.max(8, Math.min(pt.x, stageW - 100));
  const safeY = Math.max(8, Math.min(pt.y, stageH - 40));
  const maxW = Math.max(120, stageW - safeX - 16);

  el.style.left = `${safeX}px`;
  el.style.top = `${safeY}px`;
  el.style.maxWidth = `${maxW}px`;
  el.style.font = `${fontWeight} ${fontSize * scale}px ${fontFamily}`;
  el.style.color = color;

  stageCanvas.append(el);
  el.focus();
  el.select();

  function autosize() {
    el.style.height = "auto";
    el.style.width = `${Math.min(maxW, Math.max(80, el.scrollWidth + 16))}px`;
    el.style.height = `${el.scrollHeight + 8}px`;
  }
  el.addEventListener("input", autosize);
  autosize();

  let done = false;
  function finish(ok) {
    if (done) return;
    done = true;
    const text = el.value;
    el.remove();
    textEditor = null;
    if (ok && text.trim()) commit(text);
    else cancel();
  }
  el.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finish(false);
    }
  });
  el.addEventListener("blur", () => finish(true));
  textEditor = { el, commit, cancel, finish };
}

function closeTextEditor() {
  if (textEditor) textEditor.finish(false);
}

// ── Emoji palette ──

let emojiPalette = null;

function openEmojiPalette({ x, y, commit, cancel }) {
  closeEmojiPalette();
  const el = document.createElement("div");
  el.className = "emoji-palette";
  for (const emoji of EMOJI_SET) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = emoji;
    b.addEventListener("click", () => {
      el.remove();
      emojiPalette = null;
      document.removeEventListener("click", outside);
      commit(emoji);
    });
    el.append(b);
  }

  const rect = overlayCanvas.getBoundingClientRect();
  const scale = rect.width / overlayCanvas.width || 1;
  const pt = imageToScreen({ x, y }, { scale, offset: { x: 0, y: 0 } });
  el.style.left = `${rect.left + pt.x}px`;
  el.style.top = `${rect.top + pt.y}px`;
  el.style.position = "fixed";

  const bounds = el.getBoundingClientRect();
  el.style.left = `${Math.max(4, Math.min(rect.left + pt.x, window.innerWidth - bounds.width - 4))}px`;
  el.style.top = `${Math.max(4, Math.min(rect.top + pt.y, window.innerHeight - bounds.height - 4))}px`;

  function outside(e) {
    if (!el.contains(e.target)) {
      el.remove();
      emojiPalette = null;
      document.removeEventListener("click", outside);
      cancel();
    }
  }
  // Register on the next tick so the click that just opened the palette
  // (pointerdown → pointerup → click) does not immediately close it.
  setTimeout(() => document.addEventListener("click", outside), 0);

  document.body.append(el);
  emojiPalette = { el, cancel };
}

function closeEmojiPalette() {
  if (emojiPalette) {
    emojiPalette.el.remove();
    emojiPalette.cancel();
    emojiPalette = null;
  }
}

window.addEventListener("keydown", (e) => {
  if (emojiPalette && e.key === "Escape") closeEmojiPalette();
});

// ── Toolbar ──

document.querySelectorAll(".tool[data-tool]").forEach((btn) => {
  btn.addEventListener("click", () => interactions.setTool(btn.dataset.tool));
});

undoBtn.addEventListener("click", () => interactions.undo());
redoBtn.addEventListener("click", () => interactions.redo());

// ── Download menu ──

function wireDownloadMenu() {
  downloadBtn.disabled = false;
  const items = menuItems.querySelectorAll(".item");
  items.forEach((b) => (b.disabled = false));
  downloadBtn.addEventListener("click", () => { menuItems.hidden = !menuItems.hidden; });
  document.addEventListener("click", (e) => { if (!menuItems.hidden && !e.target.closest(".menu")) menuItems.hidden = true; });
  items.forEach((btn) => {
    btn.addEventListener("click", async () => {
      menuItems.hidden = true;
      try {
        const r = await downloadCanvas(flatten(), { format: btn.dataset.fmt });
        if (r.ok) {
          showStatus(r.split ? t("status_downloaded_files", [r.kind.toUpperCase(), String(r.split)]) : t("status_downloaded", [r.kind.toUpperCase()]));
        } else {
          showStatus(t("status_export_error", [r.reason]), false);
        }
      } catch (err) { showStatus(t("status_export_error", [String(err || err)]), false); }
    });
  });
}

// ── Save ──

function wireSave() {
  saveBtn.addEventListener("click", async () => {
    const img = flatten();
    const dataUrl = img.toDataURL("image/png");
    const record = {
      url: currentShot?.url ?? "",
      title: currentShot?.title ?? t("editor_edited"),
      createdAt: Date.now(),
      width: img.width,
      height: img.height,
      dpr: currentShot?.dpr ?? 1,
      type: "png",
      dataUrl,
      chunked: false,
      format: "png",
    };
    try {
      let id;
      if (shotId) {
        await putScreenshot({ ...record, id: Number(shotId) });
        id = Number(shotId);
      } else {
        id = await addScreenshot(record);
      }
      showStatus(t("status_saved", [String(id)]), true);
    } catch (err) {
      showStatus(t("status_save_error", [String(err)]), false);
    }
  });
}

async function copyCanvasToClipboard() {
  try {
    const flattened = flatten();
    const blob = await new Promise((resolve) => flattened.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Failed to export image blob");
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blob }),
    ]);
    showStatus(t("status_copied") || "Copied image to clipboard.", true);
  } catch (err) {
    showStatus(t("status_copy_error", [String(err?.message || err)]), false);
  }
}

function wireCopy() {
  if (copyBtn) {
    copyBtn.addEventListener("click", copyCanvasToClipboard);
  }
}

function wireBack() {
  backBtn.addEventListener("click", () => history.back());
}

// ── Theme (shared module) ──

themeBtn.addEventListener("click", async () => {
  await themeCycle();
});

async function init() {
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const tip = t(el.dataset.i18nTitle);
    const tipEl = el.querySelector(".tip");
    if (tipEl) {
      tipEl.textContent = tip;
      el.setAttribute("aria-label", tip);
      el.removeAttribute("title");
    } else {
      el.title = tip;
    }
  });
  await initTheme();
  wireDownloadMenu();
  wireSave();
  wireCopy();
  wireBack();
  if (!shotId) { showStatus(t("status_no_id"), false); return; }
  try {
    const shot = await getScreenshot(Number(shotId));
    if (!shot) { showStatus(t("status_not_found"), false); return; }
    currentShot = shot;
    img = new Image();
    img.onload = () => {
      renderer.setImage(img);
      fitToScreen();
      showStatus(t("status_ready"), true);
    };
    img.onerror = () => showStatus(t("status_load_error"), false);
    img.src = shot.dataUrl;
  } catch (err) {
    showStatus(t("status_load_failed", [String(err || err)]), false);
  }
}

// ── Ctrl+wheel zoom on the stage ────────────────────────────────────
stageEl.addEventListener("wheel", (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const rect = stageCanvas.getBoundingClientRect();
  const oldScale = scale;
  const clientX = e.clientX - rect.left;
  const clientY = e.clientY - rect.top;
  // zoom step: wheel up = in, wheel down = out
  const step = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
  applyZoom(scale * step);
  // preserve the point under the cursor: adjust stage scroll
  const newScale = scale;
  // compute the image-space point before zoom
  const imgX = (clientX + stageEl.scrollLeft) / oldScale;
  const imgY = (clientY + stageEl.scrollTop) / oldScale;
  // after zoom, set scroll so the same image point stays under the cursor
  stageEl.scrollLeft = imgX * newScale - clientX;
  stageEl.scrollTop = imgY * newScale - clientY;
}, { passive: false });

// ── Window resize (debounced via rAF) ───────────────────────────────
let resizeRAF = 0;
window.addEventListener("resize", () => {
  cancelAnimationFrame(resizeRAF);
  resizeRAF = requestAnimationFrame(() => {
    // if user is still at fit scale, re-fit; otherwise keep current zoom
    if (scale === fitScale) fitToScreen();
  });
}, { passive: false });

// ── Toolbar zoom buttons ────────────────────────────────────────────
const zoomOutBtn = document.getElementById("zoomOutBtn");
const zoomInBtn = document.getElementById("zoomInBtn");
const fitBtn = document.getElementById("fitBtn");
const zoomLevel = document.getElementById("zoomLevel");

zoomOutBtn.addEventListener("click", zoomOut);
zoomInBtn.addEventListener("click", zoomIn);
fitBtn.addEventListener("click", fitToScreen);

// keyboard shortcuts: Ctrl+0 fit, Ctrl+=/Ctrl+- zoom, Ctrl+C copy
window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (document.querySelector(".inline-text")) return;
    e.preventDefault();
    copyCanvasToClipboard();
    return;
  }
  if (e.key === "0" && e.ctrlKey) {
    e.preventDefault();
    fitToScreen();
  }
  if (e.key === "=" && e.ctrlKey) {
    e.preventDefault();
    zoomIn();
  }
  if (e.key === "-" && e.ctrlKey) {
    e.preventDefault();
    zoomOut();
  }
});

init();