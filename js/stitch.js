// open-screenshooter — frame stitching (Stage 1)
// Reads frames from IndexedDB (captureFrames store) and assembles them into one
// canvas. Pure helpers (computeCanvasSize, computeFrameRect, needsChunk,
// splitIntoPasses) are exported so they can be unit-tested without DOM/chrome.

import { getCaptureMeta, getCaptureFrames, clearCapture } from "./storage.js";

export const MAX_CANVAS_PX = 16000;

export function computeCanvasSize(width, totalHeight, dpr) {
  return {
    width: Math.round(width * dpr),
    height: Math.round(totalHeight * dpr),
  };
}

// Draw target/source rectangle for a single frame. The last frame is clipped
// to (totalHeight - y) so no empty strip appears at the bottom.
export function computeFrameRect(frame, totalHeight, dpr) {
  if (
    !Number.isFinite(frame.width) ||
    !Number.isFinite(frame.height) ||
    !Number.isFinite(frame.y)
  ) {
    // A frame missing width/height previously produced NaN drawImage args,
    // which the canvas API silently ignores -> blank output with no error.
    throw new TypeError(`frame ${frame.index} has invalid geometry`);
  }
  const h = Math.min(frame.height, totalHeight - frame.y);
  const dh = Math.round(h * dpr);
  const dw = Math.round(frame.width * dpr);
  return {
    dx: 0,
    dy: Math.round(frame.y * dpr),
    dw,
    dh,
    sx: 0,
    sy: 0,
    sw: dw,
    sh: dh,
  };
}

export function needsChunk(totalHeight, dpr, maxCanvasPx = MAX_CANVAS_PX) {
  return Math.round(totalHeight * dpr) > maxCanvasPx;
}

export function splitIntoPasses(totalHeight, dpr, maxCanvasPx = MAX_CANVAS_PX) {
  const maxLogical = Math.floor(maxCanvasPx / dpr);
  const passes = [];
  let startY = 0;
  while (startY < totalHeight) {
    const endY = Math.min(startY + maxLogical, totalHeight);
    passes.push({ startY, endY });
    startY = endY;
  }
  return passes;
}

// Decode a data: URL into an ImageBitmap with no network call.
async function dataUrlToImageBitmap(dataUrl) {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return createImageBitmap(blob);
  } catch {
    const comma = dataUrl.indexOf(",");
    const meta = dataUrl.slice(0, comma);
    const b64 = dataUrl.slice(comma + 1);
    const mime = /data:([^;]+)/.exec(meta)?.[1] || "image/png";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return createImageBitmap(new Blob([bytes], { type: mime }));
  }
}

export async function stitchInto(sessionId) {
  const meta = await getCaptureMeta(sessionId);
  if (!meta) throw new Error("missing session metadata");

  const { totalHeight, width, dpr, frameCount } = meta;
  if (frameCount === 0) {
    throw new Error("no capture frames found (empty session)");
  }
  const frames = await getCaptureFrames(sessionId, frameCount);

  const size = computeCanvasSize(width, totalHeight, dpr);
  if (size.width > MAX_CANVAS_PX || size.height > MAX_CANVAS_PX) {
    throw new Error(`screenshot size (${size.width}x${size.height}) exceeds canvas limit (${MAX_CANVAS_PX}px)`);
  }
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  for (const f of frames) {
    const img = await dataUrlToImageBitmap(f.dataUrl);
    const r = computeFrameRect(f, totalHeight, dpr);
    ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
    img.close();
  }

  await clearCapture(sessionId);

  return canvas;
}

// Multi-pass stitching for ultra-long pages. Returns array of canvases, each within maxCanvasPx.
export async function stitchPasses(sessionId, maxCanvasPx = MAX_CANVAS_PX) {
  const meta = await getCaptureMeta(sessionId);
  if (!meta) throw new Error("missing session metadata");

  const { totalHeight, width, dpr, frameCount } = meta;
  if (frameCount === 0) {
    throw new Error("no capture frames found (empty session)");
  }
  const frames = await getCaptureFrames(sessionId, frameCount);
  const passes = splitIntoPasses(totalHeight, dpr, maxCanvasPx);
  const canvases = [];

  for (let i = 0; i < passes.length; i++) {
    const p = passes[i];
    const passW = Math.round(width * dpr);
    const passH = Math.round((p.endY - p.startY) * dpr);
    const canvas = document.createElement("canvas");
    canvas.width = passW;
    canvas.height = passH;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.translate(0, -Math.round(p.startY * dpr));

    for (const f of frames) {
      const frameEndY = f.y + f.height;
      if (frameEndY <= p.startY || f.y >= p.endY) continue;

      const img = await dataUrlToImageBitmap(f.dataUrl);
      const r = computeFrameRect(f, totalHeight, dpr);
      ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
      img.close();
    }
    ctx.restore();
    canvases.push(canvas);
  }

  await clearCapture(sessionId);

  return canvases;
}