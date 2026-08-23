// open-screenshooter — shared export/download (Stage 2 + 3)
// downloadCanvas handles PNG/JPEG/PDF + the optional downloads permission +
// large-page splitting. Reused by capture.html and editor.html so the two
// viewers cannot drift on export behavior.
import { exportPdf } from "./pdf.js";
import { getSettings } from "./settings.js";
import { splitIntoPasses, MAX_CANVAS_PX } from "./stitch.js";

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

async function ensureDownloads() {
  if (await chrome.permissions.contains({ permissions: ["downloads"] }))
    return true;
  try {
    return await chrome.permissions.request({ permissions: ["downloads"] });
  } catch {
    return false;
  }
}

async function downloadBlob(blob, filename) {
  if (!(await ensureDownloads())) {
    return { ok: false, reason: "permission" };
  }
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename, saveAs: true });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function sliceCanvas(canvas, sx, sy, sw, sh) {
  const tmp = document.createElement("canvas");
  tmp.width = sw;
  tmp.height = sh;
  tmp.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return tmp;
}

// opts: { format, quality, pdfPageSize, filename }
// Returns { ok, kind, reason?, split? }
export async function downloadCanvas(canvas, opts = {}) {
  const settings = await getSettings();
  const format = opts.format || settings.defaultFormat;
  const quality = opts.quality ?? settings.jpegQuality;
  const filename = opts.filename || `open-screenshooter-${timestamp()}`;

  if (format === "pdf") {
    const bytes = await exportPdf(canvas, {
      pageSize: opts.pdfPageSize || settings.pdfPageSize,
      quality,
    });
    const r = await downloadBlob(
      new Blob([bytes], { type: "application/pdf" }),
      `${filename}.pdf`
    );
    return r.ok ? { ok: true, kind: "pdf" } : { ok: false, kind: "pdf", reason: r.reason };
  }

  const mime = format === "jpeg" ? "image/jpeg" : "image/png";
  const ext = format;
  if (canvas.height <= MAX_CANVAS_PX && canvas.width <= MAX_CANVAS_PX) {
    const blob = await canvasToBlob(canvas, mime, quality / 100);
    if (!blob) return { ok: false, kind: ext, reason: "no blob" };
    const r = await downloadBlob(blob, `${filename}.${ext}`);
    return r.ok ? { ok: true, kind: ext } : { ok: false, kind: ext, reason: r.reason };
  }

  const passes = splitIntoPasses(canvas.height, 1, MAX_CANVAS_PX);
  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const slice = sliceCanvas(canvas, 0, p.startY, canvas.width, p.endY - p.startY);
    const blob = await canvasToBlob(slice, mime, quality / 100);
    if (blob) await downloadBlob(blob, `${filename}-${i + 1}.${ext}`);
  }
  return { ok: true, kind: ext, split: passes.length };
}