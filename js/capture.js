// open-screenshooter — capture viewer (Stage 1 + 2)
// Parses the session id, stitches frames into a canvas, shows the result with
// zoom, saves to IndexedDB, and exports PNG/JPEG/PDF via the shared
// downloadCanvas (js/export.js). Edit sends the shot to the editor page.

import { stitchInto } from "./stitch.js";
import { addScreenshot, listScreenshots, deleteScreenshot, clearScreenshots, getCaptureMeta } from "./storage.js";
import { getSettings } from "./settings.js";
import { downloadCanvas } from "./export.js";
import { makeThumbnail } from "./thumb.js";
import { initTheme } from "./theme.js";
import { t } from "./i18n.js";

const params = new URLSearchParams(location.search);
const sessionId = params.get("session");

const placeholder = document.getElementById("placeholder");
const canvasWrap = document.getElementById("canvasWrap");
const canvasEl = document.getElementById("shot");
const statusEl = document.getElementById("status");
const editBtn = document.getElementById("editBtn");
const copyBtn = document.getElementById("copyBtn");
const saveBtn = document.getElementById("saveBtn");
const optionsBtn = document.getElementById("optionsBtn");
const downloadBtn = document.getElementById("downloadBtn");
const menuItems = document.querySelector(".menu-items");
const zoomIn = document.getElementById("zoomIn");
const zoomOut = document.getElementById("zoomOut");
const zoomLabel = document.getElementById("zoomLabel");
const historyBtn = document.getElementById("historyBtn");
const historyPanel = document.getElementById("historyPanel");
const historyList = document.getElementById("historyList");
const historyEmpty = document.getElementById("historyEmpty");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");
const closeHistoryBtn = document.getElementById("closeHistoryBtn");

let zoom = 1;
let stitchedCanvas = null;
let settings = null;
let savedId = null;

let statusTimer = null;
function showStatus(msg, isError = false) {
  clearTimeout(statusTimer);
  statusEl.hidden = false;
  statusEl.textContent = msg;
  statusEl.className = "status show " + (isError ? "err" : "ok");

  if (!isError) {
    statusTimer = setTimeout(() => {
      statusEl.classList.remove("show");
    }, 3500);
  }
}

async function copyCanvasToClipboard(canvas) {
  if (!canvas) return;
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Failed to create blob from canvas");
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blob }),
    ]);
    showStatus(t("status_copied") || "Copied image to clipboard.");
  } catch (err) {
    showStatus(t("status_copy_error", [String(err?.message || err)]) || `Failed to copy: ${err}`, true);
  }
}

function applyZoom() {
  canvasEl.style.transform = `scale(${zoom})`;
  canvasEl.style.transformOrigin = "top center";
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
}

function wireDownloadMenu() {
  downloadBtn.disabled = false;
  const items = menuItems.querySelectorAll(".item");
  items.forEach((b) => (b.disabled = false));

  downloadBtn.addEventListener("click", () => {
    menuItems.hidden = !menuItems.hidden;
  });
  document.addEventListener("click", (e) => {
    if (!menuItems.hidden && !e.target.closest(".menu")) menuItems.hidden = true;
  });

  items.forEach((btn) => {
    btn.addEventListener("click", async () => {
      menuItems.hidden = true;
      const fmt = btn.dataset.fmt;
      try {
        const r = await downloadCanvas(stitchedCanvas, { format: fmt });
        if (!r.ok) {
          showStatus(
            r.reason === "permission"
              ? "Download permission denied — enable it in extension settings."
              : `Export failed: ${r.reason}`,
            true
          );
          return;
        }
        showStatus(`Exported as ${fmt.toUpperCase()}${r.split ? ` (${r.split} files)` : ""}.`);
      } catch (err) {
        showStatus(`Export failed: ${String(err?.message || err)}`, true);
      }
    });
  });
}

let currentMeta = null;

function saveShot() {
  return addScreenshot({
    url: currentMeta?.url || "",
    title: currentMeta?.title || "Screenshot",
    createdAt: Date.now(),
    width: stitchedCanvas.width,
    height: stitchedCanvas.height,
    dpr: currentMeta?.dpr || 1,
    type: "png",
    dataUrl: stitchedCanvas.toDataURL("image/png"),
    chunked: false,
    format: "png",
  });
}

let loadedShots = [];
const selectedIds = new Set();

const selectAllHistory = document.getElementById("selectAllHistory");
const historyBulkActions = document.getElementById("historyBulkActions");
const historyNormalActions = document.getElementById("historyNormalActions");
const bulkCount = document.getElementById("bulkCount");
const bulkDownloadBtn = document.getElementById("bulkDownloadBtn");
const bulkDeleteBtn = document.getElementById("bulkDeleteBtn");
const historyCount = document.getElementById("historyCount");

function updateBulkUI() {
  const count = selectedIds.size;
  if (count > 0) {
    if (historyBulkActions) historyBulkActions.hidden = false;
    if (historyNormalActions) historyNormalActions.hidden = true;
    if (bulkCount) bulkCount.textContent = `${count} selected`;
  } else {
    if (historyBulkActions) historyBulkActions.hidden = true;
    if (historyNormalActions) historyNormalActions.hidden = false;
  }
  if (selectAllHistory) {
    selectAllHistory.checked = loadedShots.length > 0 && count === loadedShots.length;
    selectAllHistory.indeterminate = count > 0 && count < loadedShots.length;
  }
}

function quickDownloadShot(shot) {
  const a = document.createElement("a");
  a.href = shot.dataUrl;
  const safeName = (formatHistoryTitle(shot) || "screenshot")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  a.download = `${safeName || "screenshot"}-${shot.id}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function formatHistoryTitle(shot) {
  if (shot.url) {
    try {
      const parsed = new URL(shot.url);
      const host = parsed.hostname.replace(/^www\./, "");
      if (host) return host;
    } catch {}
  }
  if (shot.title && shot.title !== "Screenshot" && shot.title !== "(untitled)") {
    return shot.title;
  }
  return "Screenshot";
}

function formatHistoryDate(ts) {
  try {
    const d = new Date(ts);
    const dateStr = d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const timeStr = d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${dateStr}, ${timeStr}`;
  } catch {
    return "";
  }
}

function renderHistoryItem(shot) {
  const card = document.createElement("div");
  card.className = "shot-card" + (selectedIds.has(shot.id) ? " selected" : "");

  // Custom Checkbox
  const chkWrap = document.createElement("label");
  chkWrap.className = "custom-checkbox";
  chkWrap.title = "Select";

  const chk = document.createElement("input");
  chk.type = "checkbox";
  chk.className = "shot-checkbox";
  chk.checked = selectedIds.has(shot.id);

  const checkmark = document.createElement("span");
  checkmark.className = "checkmark";
  checkmark.innerHTML = `
    <svg viewBox="0 0 12 12">
      <polyline points="2 6 4.5 9 10 3"></polyline>
    </svg>
  `;

  chkWrap.append(chk, checkmark);

  chk.addEventListener("change", (e) => {
    e.stopPropagation();
    if (chk.checked) {
      selectedIds.add(shot.id);
      card.classList.add("selected");
    } else {
      selectedIds.delete(shot.id);
      card.classList.remove("selected");
    }
    updateBulkUI();
  });

  const img = document.createElement("img");
  img.alt = shot.title || "screenshot";
  img.loading = "lazy";
  makeThumbnail(shot.dataUrl).then((t) => { img.src = t; });

  const meta = document.createElement("div");
  meta.className = "shot-meta";
  const title = document.createElement("div");
  title.className = "title";
  const displayTitle = formatHistoryTitle(shot);
  title.textContent = displayTitle;
  title.title = `${displayTitle} — ${shot.url || ""}`;

  const sub = document.createElement("div");
  sub.className = "sub";
  const dateText = formatHistoryDate(shot.createdAt);
  sub.textContent = `${dateText} · ${shot.width}×${shot.height} px`;
  sub.title = `${dateText} · ${shot.width}×${shot.height} px`;
  meta.append(title, sub);

  const actions = document.createElement("div");
  actions.className = "shot-actions";

  // Edit icon button
  const editBtn = document.createElement("button");
  editBtn.className = "shot-icon-btn";
  editBtn.title = "Open in Studio";
  editBtn.setAttribute("aria-label", "Open in Studio");
  editBtn.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
    </svg>
  `;
  editBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    location.href = `editor.html?id=${shot.id}`;
  });

  // Quick Download icon button
  const dlBtn = document.createElement("button");
  dlBtn.className = "shot-icon-btn";
  dlBtn.title = "Download PNG";
  dlBtn.setAttribute("aria-label", "Download PNG");
  dlBtn.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
    </svg>
  `;
  dlBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    quickDownloadShot(shot);
    showStatus("Downloaded PNG.");
  });

  // Delete icon button
  const delBtn = document.createElement("button");
  delBtn.className = "shot-icon-btn danger";
  delBtn.title = "Delete";
  delBtn.setAttribute("aria-label", "Delete");
  delBtn.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
    </svg>
  `;
  delBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await deleteScreenshot(shot.id);
    selectedIds.delete(shot.id);
    loadHistory();
    showStatus("Screenshot deleted.");
  });

  actions.append(editBtn, dlBtn, delBtn);

  card.append(chkWrap, img, meta, actions);
  return card;
}

async function loadHistory() {
  const list = await listScreenshots();
  loadedShots = list;
  historyList.replaceChildren();
  if (historyCount) historyCount.textContent = list.length ? `${list.length}` : "";
  if (!list.length) {
    historyEmpty.hidden = false;
    selectedIds.clear();
    updateBulkUI();
    return;
  }
  historyEmpty.hidden = true;
  const existingIds = new Set(list.map((s) => s.id));
  for (const id of selectedIds) {
    if (!existingIds.has(id)) selectedIds.delete(id);
  }
  const frag = document.createDocumentFragment();
  for (const shot of list) frag.appendChild(renderHistoryItem(shot));
  historyList.appendChild(frag);
  updateBulkUI();
}

function wireHistory() {
  historyBtn.disabled = false;
  const historyBackdrop = document.getElementById("historyBackdrop");
  historyBtn.addEventListener("click", () => {
    historyPanel.hidden = false;
    loadHistory();
  });
  closeHistoryBtn.addEventListener("click", () => {
    historyPanel.hidden = true;
  });
  if (historyBackdrop) {
    historyBackdrop.addEventListener("click", () => {
      historyPanel.hidden = true;
    });
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !historyPanel.hidden) {
      historyPanel.hidden = true;
    }
  });

  if (selectAllHistory) {
    selectAllHistory.addEventListener("change", () => {
      if (selectAllHistory.checked) {
        loadedShots.forEach((s) => selectedIds.add(s.id));
      } else {
        selectedIds.clear();
      }
      document.querySelectorAll(".shot-card").forEach((card, idx) => {
        const shot = loadedShots[idx];
        if (shot) {
          const chk = card.querySelector(".shot-checkbox");
          if (chk) chk.checked = selectedIds.has(shot.id);
          card.classList.toggle("selected", selectedIds.has(shot.id));
        }
      });
      updateBulkUI();
    });
  }

  if (bulkDownloadBtn) {
    bulkDownloadBtn.addEventListener("click", async () => {
      const selected = loadedShots.filter((s) => selectedIds.has(s.id));
      for (const shot of selected) {
        quickDownloadShot(shot);
        await new Promise((r) => setTimeout(r, 200));
      }
      showStatus(`Downloaded ${selected.length} screenshots.`);
    });
  }

  if (bulkDeleteBtn) {
    bulkDeleteBtn.addEventListener("click", async () => {
      const count = selectedIds.size;
      if (!confirm(`Delete ${count} selected screenshots? This cannot be undone.`)) return;
      for (const id of selectedIds) {
        await deleteScreenshot(id);
      }
      selectedIds.clear();
      loadHistory();
      showStatus(`Deleted ${count} screenshots.`);
    });
  }

  clearHistoryBtn.addEventListener("click", async () => {
    if (!confirm("Delete all saved screenshots? This cannot be undone.")) return;
    await clearScreenshots();
    selectedIds.clear();
    loadHistory();
    showStatus("All history cleared.");
  });
}

async function init() {
  wireHistory();
  await initTheme();
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const tip = t(el.dataset.i18nTitle);
    const tipEl = el.querySelector(".tip");
    if (tipEl) tipEl.textContent = tip;
    el.setAttribute("aria-label", tip);
    el.removeAttribute("title");
  });
  settings = await getSettings();

  if (!sessionId) {
    placeholder.hidden = true;
    showStatus("No capture session specified.", true);
    return;
  }

  try {
    const meta = await getCaptureMeta(sessionId);
    if (!meta) {
      placeholder.hidden = true;
      showStatus("Capture session expired or not found.", true);
      return;
    }
    currentMeta = meta;

    const canvas = await stitchInto(sessionId);
    stitchedCanvas = canvas;
    placeholder.hidden = true;
    canvasWrap.hidden = false;
    canvasEl.width = canvas.width;
    canvasEl.height = canvas.height;
    canvasEl.getContext("2d").drawImage(canvas, 0, 0);

    const dim = `${meta.width} × ${meta.totalHeight} px`;
    showStatus(`Screenshot ready (${dim}).`);

    saveBtn.disabled = false;
    editBtn.disabled = false;
    if (copyBtn) {
      copyBtn.disabled = false;
      copyBtn.addEventListener("click", () => copyCanvasToClipboard(stitchedCanvas));
    }

    saveBtn.addEventListener("click", async () => {
      try {
        if (!savedId) savedId = await saveShot();
        showStatus("Saved to library.");
        saveBtn.disabled = true;
      } catch (err) {
        showStatus(`Save failed: ${String(err?.message || err)}`, true);
      }
    });

    editBtn.addEventListener("click", async () => {
      try {
        if (!savedId) savedId = await saveShot();
        location.href = `editor.html?id=${savedId}`;
      } catch (err) {
        showStatus(`Edit failed: ${String(err?.message || err)}`, true);
      }
    });

    wireDownloadMenu();

    if (settings.autoDownload) {
      try {
        const r = await downloadCanvas(canvas, { format: settings.defaultFormat });
        if (r.ok) showStatus(`Auto-downloaded ${settings.defaultFormat.toUpperCase()}.`);
        else showStatus(`Auto-download failed: ${r.reason}`, true);
      } catch (err) {
        showStatus(`Auto-download failed: ${String(err?.message || err)}`, true);
      }
    }
  } catch (err) {
    placeholder.hidden = true;
    showStatus(`Failed to stitch: ${String(err?.message || err)}`, true);
  }
}

zoomIn.addEventListener("click", () => {
  zoom = Math.min(4, zoom + 0.25);
  applyZoom();
});
zoomOut.addEventListener("click", () => {
  zoom = Math.max(0.25, zoom - 0.25);
  applyZoom();
});
optionsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());

window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
    if (document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    if (stitchedCanvas) {
      e.preventDefault();
      copyCanvasToClipboard(stitchedCanvas);
    }
  }
});

init();