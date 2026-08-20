// open-screenshooter — editor-render (M1)
// Layered rendering over two image-space canvases (§3.3):
//   #baseCanvas — source image (full; crop applied only at flatten, §3.5)
//   #overlayCanvas — annotations, selection, crop overlay (dim outside crop)
// State changes repaint only the overlay (dirty-flag + rAF batch); the base
// canvas repaints only when the crop changes.

import { drawAnnotation, cropRegion, normalizeRect, objectBounds, handlePoints, rotateHandlePoint } from "./editor-core.js";

export function renderBase(ctx, image, cropRect = null) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!image) return;
  ctx.drawImage(image, 0, 0);
}

function drawSelection(ctx, a, scale = 1) {
  const b = objectBounds(a);
  const handles = handlePoints(a);
  const rh = rotateHandlePoint(a);
  ctx.save();
  ctx.strokeStyle = "#4285f4";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(b.x, b.y, b.w, b.h);
  ctx.setLineDash([]);
  const hs = 4 / scale; // half-handle size in image space → ≈8px on screen
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#4285f4";
  ctx.lineWidth = 1.5 / scale; // proportional outline
  for (let i = 0; i < handles.length; i++) {
    const h = handles[i];
    ctx.fillRect(h.x - hs, h.y - hs, hs * 2, hs * 2);
    ctx.strokeRect(h.x - hs, h.y - hs, hs * 2, hs * 2);
  }
  ctx.fillRect(rh.x - hs, rh.y - hs, hs * 2, hs * 2);
  ctx.strokeRect(rh.x - hs, rh.y - hs, hs * 2, hs * 2);
  ctx.restore();
}

export function renderOverlay(ctx, { annotations, cropRect, selection, cropDraft, draft }, opts = {}) {
  const { imageW = ctx.canvas.width, imageH = ctx.canvas.height, scale = 1, baseImage = null } = opts;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  const dim = cropDraft ? normalizeRect(cropDraft.x1, cropDraft.y1, cropDraft.x2, cropDraft.y2) : cropRect;
  if (dim && dim.w > 0 && dim.h > 0) {
    const r = cropRegion(dim, imageW, imageH);
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "#4285f4";
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  for (const a of annotations) drawAnnotation(ctx, a, baseImage);
  if (draft) drawAnnotation(ctx, draft, baseImage);

  if (selection != null && annotations[selection]) {
    drawSelection(ctx, annotations[selection], scale);
  }
}

export function createEditorRenderer({ baseCanvas, overlayCanvas, image = null, scale = 1 }) {
  const baseCtx = baseCanvas.getContext("2d");
  const overlayCtx = overlayCanvas.getContext("2d");
  let state = { annotations: [], cropRect: null, selection: null, cropDraft: null };
  let baseDirty = true;
  let overlayDirty = true;
  let rafId = 0;

  function flush() {
    rafId = 0;
    if (baseDirty) {
      renderBase(baseCtx, image, state.cropRect);
      baseDirty = false;
    }
    if (overlayDirty) {
      renderOverlay(overlayCtx, state, {
        imageW: baseCanvas.width,
        imageH: baseCanvas.height,
        scale,
        baseImage: image || baseCanvas,
      });
      overlayDirty = false;
    }
  }

  function schedule() {
    if (rafId) return;
    rafId = requestAnimationFrame(flush);
  }

  return {
    setImage(img) {
      image = img;
      baseCanvas.width = img.naturalWidth;
      baseCanvas.height = img.naturalHeight;
      overlayCanvas.width = img.naturalWidth;
      overlayCanvas.height = img.naturalHeight;
      baseDirty = true;
      overlayDirty = true;
      schedule();
    },
    setState(next) {
      if (next.cropRect !== undefined && next.cropRect !== state.cropRect) baseDirty = true;
      state = { ...state, ...next };
      overlayDirty = true;
      schedule();
    },
    getState: () => state,
    setScale(s) {
      scale = s;
      overlayDirty = true;
      schedule();
    },
    getImage: () => image,
    flush,
    size: () => ({ w: baseCanvas.width, h: baseCanvas.height }),
  };
}