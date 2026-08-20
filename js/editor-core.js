// open-screenshooter — editor-core
// Pure, DOM-free editor logic: annotation data model, undo/redo state machine,
// hit-testing, transformations (move / resize / rotate), and canvas drawing.
// Unit-tested with Vitest.

export const ToolDefaults = {
  color: "#ff0000",
  strokeWidth: 4,
  opacity: 1,
  fill: null,
  fillOpacity: 0,
  headSize: 18, // prominent arrow head (18px)
  fontSize: 16,
  fontFamily: "sans-serif",
  fontWeight: "normal",
  background: null,
  size: 28,
  blurMode: "blur", // "blur" | "pixelate"
  blurIntensity: 12,
};

/** Create a fresh annotation of the given kind at `point`. */
export function createObject(kind, point, defaults = ToolDefaults) {
  const id = crypto.randomUUID();
  const base = {
    id,
    kind,
    color: defaults.color,
    strokeWidth: defaults.strokeWidth,
    opacity: defaults.opacity,
  };
  switch (kind) {
    case "rect":
      return { ...base, x: point.x, y: point.y, w: 0, h: 0, fill: defaults.fill, fillOpacity: defaults.fillOpacity, rotation: 0 };
    case "blur":
      return { ...base, x: point.x, y: point.y, w: 0, h: 0, blurMode: defaults.blurMode ?? "blur", blurIntensity: defaults.blurIntensity ?? 12, rotation: 0 };
    case "arrow":
      return { ...base, x1: point.x, y1: point.y, x2: point.x, y2: point.y, headSize: defaults.headSize, rotation: 0 };
    case "text":
      return { ...base, x: point.x, y: point.y, text: "", fontSize: defaults.fontSize, fontFamily: defaults.fontFamily, fontWeight: defaults.fontWeight, background: defaults.background, rotation: 0 };
    case "emoji":
      return { ...base, x: point.x, y: point.y, emoji: "", size: defaults.size, rotation: 0 };
    default:
      throw new Error(`Unknown annotation kind: ${kind}`);
  }
}

/** Shallow-copy an EditorState (annotations AND cropRect) so history entries are immutable. */
export function snapshotState(s) {
  return {
    annotations: s.annotations.map((a) => ({ ...a })),
    cropRect: s.cropRect ? { ...s.cropRect } : null,
  };
}

/** Push a snapshot of `state` onto the undo stack; cap at maxLen (drop oldest). */
export function historyPush(history, state, maxLen = 200) {
  const next = history.slice();
  next.push(snapshotState(state));
  if (next.length > maxLen) next.shift();
  return next;
}

/** Pop the last snapshot; current state moves to redoStack. No-op on empty stack. */
export function historyUndo(history, redoStack, state) {
  if (!history.length) return { state, history, redoStack };
  const nextHistory = history.slice();
  const nextRedo = redoStack.slice();
  nextRedo.push(snapshotState(state));
  return { state: nextHistory.pop(), history: nextHistory, redoStack: nextRedo };
}

/** Restore the most recent redo snapshot; current state moves back to history. No-op on empty stack. */
export function historyRedo(history, redoStack, state) {
  if (!redoStack.length) return { state, history, redoStack };
  const nextHistory = history.slice();
  nextHistory.push(snapshotState(state));
  const nextRedo = redoStack.slice();
  return { state: nextRedo.pop(), history: nextHistory, redoStack: nextRedo };
}

/** Normalize a drag (x1,y1)-(x2,y2) in any direction to {x,y,w,h}. */
export function normalizeRect(x1, y1, x2, y2) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

/** Rotate `p` around (cx, cy) by `angle` (radians, clockwise in canvas coords). */
export function rotatePoint(p, cx, cy, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/** Inverse of rotatePoint. */
export function unrotatePoint(p, cx, cy, angle) {
  return rotatePoint(p, cx, cy, -angle);
}

function textEmojiSize(a) {
  if (a.kind === "text") {
    return { w: Math.max(a.fontSize * 0.6 * a.text.length, 1), h: a.fontSize * 1.2 };
  }
  return { w: a.size, h: a.size }; // emoji
}

function objectCenter(a) {
  if (a.kind === "rect" || a.kind === "blur") return { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  if (a.kind === "arrow") return { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 };
  const s = textEmojiSize(a);
  return { x: a.x + s.w / 2, y: a.y + s.h / 2 };
}

/** Axis-aligned bounding box of the object's rotated shape. Text/emoji use an estimated box. */
export function objectBounds(a) {
  let x, y, w, h;
  if (a.kind === "rect" || a.kind === "blur") {
    x = a.x; y = a.y; w = a.w; h = a.h;
  } else if (a.kind === "arrow") {
    const c = objectCenter(a);
    const p1 = rotatePoint({ x: a.x1, y: a.y1 }, c.x, c.y, a.rotation ?? 0);
    const p2 = rotatePoint({ x: a.x2, y: a.y2 }, c.x, c.y, a.rotation ?? 0);
    return {
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      w: Math.abs(p2.x - p1.x),
      h: Math.abs(p2.y - p1.y),
    };
  } else {
    const s = textEmojiSize(a);
    x = a.x; y = a.y; w = s.w; h = s.h;
  }
  const cx = x + w / 2;
  const cy = y + h / 2;
  const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
    .map(([px, py]) => rotatePoint({ x: px, y: py }, cx, cy, a.rotation ?? 0));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

function distPoint(p, q) {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distPoint(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return distPoint(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function hitTestOne(a, point, tolerance) {
  if (a.kind === "rect" || a.kind === "blur") {
    if (a.w <= 0 || a.h <= 0) return false;
    const c = objectCenter(a);
    const local = unrotatePoint(point, c.x, c.y, a.rotation ?? 0);
    return local.x >= a.x && local.x <= a.x + a.w && local.y >= a.y && local.y <= a.y + a.h;
  }
  if (a.kind === "arrow") {
    if (distToSegment(point, { x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }) <= tolerance) return true;
    return distPoint(point, { x: a.x2, y: a.y2 }) <= Math.max(tolerance, a.headSize ?? 0);
  }
  const b = objectBounds(a);
  return point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h;
}

/** Index of the TOPMOST annotation hit by `point` (z-order = array order), or -1. */
export function hitTest(annotations, point, tolerance = 4) {
  for (let i = annotations.length - 1; i >= 0; i--) {
    if (hitTestOne(annotations[i], point, tolerance)) return i;
  }
  return -1;
}

/** All selection-handle anchor points (image space, rotation applied). */
export function handlePoints(a) {
  if (a.kind === "arrow") {
    return [
      { id: "nw", x: a.x1, y: a.y1 },
      { id: "se", x: a.x2, y: a.y2 },
    ];
  }
  let { x, y, w, h } = a;
  if (a.kind !== "rect" && a.kind !== "blur") {
    const s = textEmojiSize(a);
    w = s.w;
    h = s.h;
  }
  const c = objectCenter(a);
  const local = {
    nw: { x, y },
    n: { x: x + w / 2, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: y + h / 2 },
    se: { x: x + w, y: y + h },
    s: { x: x + w / 2, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: y + h / 2 },
  };
  return Object.entries(local).map(([id, p]) => ({ id, ...rotatePoint(p, c.x, c.y, a.rotation ?? 0) }));
}

/** The rotate handle anchor (above top-center of the rotated shape). */
export function rotateHandlePoint(a) {
  const c = objectCenter(a);
  const dist = rotateDist(a);
  return rotatePoint({ x: c.x, y: c.y - dist }, c.x, c.y, a.rotation ?? 0);
}

function rotateDist(a) {
  let h = a.h;
  if (a.kind === "text" || a.kind === "emoji") h = textEmojiSize(a).h;
  return a.kind === "arrow" ? 20 : Math.max(20, (h ?? 0) / 2 + 14);
}

/**
 * Which handle is under `point`? "nw"|"n"|"ne"|"e"|"se"|"s"|"sw"|"w"|"rotate"|null.
 * Handles sit on the rotated shape (corners + edge midpoints, rotate above top-center).
 * Arrows expose only nw (start) / se (end) + rotate.
 */
export function hitTestHandles(a, point, handleSize = 8) {
  for (const h of handlePoints(a)) {
    if (distPoint(point, h) <= handleSize) return h.id;
  }
  if (distPoint(point, rotateHandlePoint(a)) <= handleSize) return "rotate";
  return null;
}

/**
 * Immutable transform of an annotation.
 * - "move": translate (arrow translates both endpoints).
 * - "resize-<handle>": drag in the object's LOCAL (unrotated) frame; min clamp 4px.
 *   Arrow: nw = start, se = end; other handles are no-ops.
 *   `aspect` keeps the w/h ratio (edge handles keep the unchanged axis).
 * - "rotate": (dx, dy) is the rotate-handle displacement from its drag-start
 *   position (assumed directly above the object center). Delta angle is
 *   measured around the object center; `snapAngle` snaps the total rotation.
 */
export function transformObject(a, mode, dx, dy, { aspect = false, snapAngle = null } = {}) {
  if (mode === "move") {
    if (a.kind === "arrow") {
      return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy };
    }
    return { ...a, x: a.x + dx, y: a.y + dy };
  }
  if (mode === "rotate") {
    const c = objectCenter(a);
    const hs = rotateHandlePoint(a);
    const startAngle = Math.atan2(hs.y - c.y, hs.x - c.x);
    const ang = Math.atan2(hs.y + dy - c.y, hs.x + dx - c.x);
    let rot = (a.rotation ?? 0) + (ang - startAngle);
    if (snapAngle) rot = Math.round(rot / snapAngle) * snapAngle;
    return { ...a, rotation: rot };
  }
  if (mode.startsWith("resize-")) {
    const handle = mode.slice("resize-".length);
    if (a.kind === "arrow") {
      if (handle === "nw") return { ...a, x1: a.x1 + dx, y1: a.y1 + dy };
      if (handle === "se") return { ...a, x2: a.x2 + dx, y2: a.y2 + dy };
      return a;
    }
    const rot = a.rotation ?? 0;
    const c = objectCenter(a);
    const localAnchors = {
      nw: { x: a.x, y: a.y },
      n: { x: a.x + a.w / 2, y: a.y },
      ne: { x: a.x + a.w, y: a.y },
      e: { x: a.x + a.w, y: a.y + a.h / 2 },
      se: { x: a.x + a.w, y: a.y + a.h },
      s: { x: a.x + a.w / 2, y: a.y + a.h },
      sw: { x: a.x, y: a.y + a.h },
      w: { x: a.x, y: a.y + a.h / 2 },
    };
    if (!localAnchors[handle]) return a;
    // Screen-space drag → local (unrotated) frame.
    const d = unrotatePoint({ x: dx, y: dy }, 0, 0, rot);
    let x1 = a.x, y1 = a.y, x2 = a.x + a.w, y2 = a.y + a.h;
    if (handle.includes("w")) x1 += d.x;
    if (handle.includes("e")) x2 += d.x;
    if (handle.includes("n")) y1 += d.y;
    if (handle.includes("s")) y2 += d.y;
    if (x2 - x1 < 4) { if (handle.includes("w")) x1 = x2 - 4; else x2 = x1 + 4; }
    if (y2 - y1 < 4) { if (handle.includes("n")) y1 = y2 - 4; else y2 = y1 + 4; }
    let w = x2 - x1;
    let h = y2 - y1;
    if (aspect) {
      const ratio = a.h / a.w || 1;
      const movedX = handle.includes("e") || handle.includes("w");
      const movedY = handle.includes("s") || handle.includes("n");
      if (movedX && movedY) {
        if (Math.abs(w - a.w) >= Math.abs(h - a.h)) h = w * ratio;
        else w = h / ratio;
      } else if (movedX) {
        h = w * ratio;
      } else if (movedY) {
        w = h / ratio;
      }
      if (w < 4) { w = 4; h = w * ratio; }
      if (h < 4) { h = 4; w = h / ratio; }
    }
    return { ...a, x: x1, y: y1, w, h };
  }
  return a;
}

/** Clip a crop rect to the image bounds; null crop = full image. */
export function cropRegion(cropRect, imageW, imageH) {
  if (!cropRect) return { x: 0, y: 0, w: imageW, h: imageH };
  const x = Math.max(0, cropRect.x);
  const y = Math.max(0, cropRect.y);
  const right = Math.min(imageW, cropRect.x + cropRect.w);
  const bottom = Math.min(imageH, cropRect.y + cropRect.h);
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

/**
 * Flatten layout for export (§3.6): the crop defines the output clip and the
 * translation applied to annotations — the crop is a view transform, never
 * destructive (§3.5). Annotations keep their image-space coordinates; the
 * caller translates by (offsetX, offsetY) before drawing.
 */
export function computeFlattenLayout(state, imageW, imageH) {
  const clipRect = cropRegion(state.cropRect, imageW, imageH);
  return {
    clipRect,
    offsetX: -clipRect.x || 0,
    offsetY: -clipRect.y || 0,
    annotations: state.annotations,
  };
}

/** Compute the scale to fit an image of `imageW×imageH` into a viewport of `viewportW×viewportH` with `padding` inset, never upscale past 1. */
export function computeFitScale(imageW, imageH, viewportW, viewportH, padding = 0) {
  const maxW = Math.max(viewportW - 2 * padding, 1);
  const maxH = Math.max(viewportH - 2 * padding, 1);
  if (imageW <= 0 || imageH <= 0) return 1;
  const scaleW = maxW / imageW;
  const scaleH = maxH / imageH;
  const scale = Math.min(scaleW, scaleH, 1);
  return Math.max(scale, 0.01);
}

/** Screen-space point (CSS px) → image-space (source pixels), viewport transform (§3.3). */
export function screenToImage(p, view) {
  return {
    x: (p.x - view.offset.x) / view.scale,
    y: (p.y - view.offset.y) / view.scale,
  };
}

/** Image-space point → screen-space, inverse of screenToImage (§3.3). */
export function imageToScreen(p, view) {
  return {
    x: p.x * view.scale + view.offset.x,
    y: p.y * view.scale + view.offset.y,
  };
}

// ── Canvas drawing (rotation, opacity, fill, headSize, background) ──

export function drawAnnotation(ctx, a, baseImage = null) {
  ctx.save();
  ctx.strokeStyle = a.color;
  ctx.fillStyle = a.color;
  ctx.lineWidth = a.strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = a.opacity ?? 1;

  const rot = a.rotation ?? 0;
  if (rot) {
    const c = objectCenter(a);
    ctx.translate(c.x, c.y);
    ctx.rotate(rot);
    ctx.translate(-c.x, -c.y);
  }

  if (a.kind === "rect") {
    if (a.fill) {
      ctx.fillStyle = a.fill;
      ctx.globalAlpha = (a.opacity ?? 1) * (a.fillOpacity ?? 0);
      ctx.fillRect(a.x, a.y, a.w, a.h);
    }
    ctx.globalAlpha = a.opacity ?? 1;
    ctx.strokeRect(a.x, a.y, a.w, a.h);
  } else if (a.kind === "blur") {
    const bw = a.w || 0;
    const bh = a.h || 0;
    if (bw > 0 && bh > 0 && baseImage) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(a.x, a.y, bw, bh);
      ctx.clip();

      const intensity = Math.max(1, a.blurIntensity ?? 12);
      if (a.blurMode === "pixelate") {
        const downW = Math.max(1, Math.floor(bw / intensity));
        const downH = Math.max(1, Math.floor(bh / intensity));
        const offscreen = typeof document !== "undefined" ? document.createElement("canvas") : null;
        if (offscreen) {
          offscreen.width = downW;
          offscreen.height = downH;
          const octx = offscreen.getContext("2d");
          if (octx) {
            octx.imageSmoothingEnabled = true;
            octx.drawImage(baseImage, a.x, a.y, bw, bh, 0, 0, downW, downH);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(offscreen, 0, 0, downW, downH, a.x, a.y, bw, bh);
          }
        }
      } else {
        ctx.filter = `blur(${intensity}px)`;
        ctx.drawImage(baseImage, 0, 0);
      }
      ctx.restore();
    }
  } else if (a.kind === "arrow") {
    const dx = a.x2 - a.x1;
    const dy = a.y2 - a.y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    ctx.beginPath();
    ctx.moveTo(a.x1, a.y1);
    ctx.lineTo(a.x2, a.y2);
    ctx.stroke();
    const size = a.headSize ?? a.strokeWidth + 2;
    ctx.beginPath();
    ctx.moveTo(a.x2, a.y2);
    ctx.lineTo(a.x2 - ux * size + uy * size * 0.5, a.y2 - uy * size - ux * size * 0.5);
    ctx.lineTo(a.x2 - ux * size - uy * size * 0.5, a.y2 - uy * size + ux * size * 0.5);
    ctx.closePath();
    ctx.fill();
  } else if (a.kind === "text") {
    ctx.textBaseline = "top";
    ctx.font = `${a.fontWeight ?? "normal"} ${a.fontSize}px ${a.fontFamily ?? "sans-serif"}`;
    if (a.background) {
      ctx.fillStyle = a.background;
      const s = textEmojiSize(a);
      ctx.fillRect(a.x, a.y, s.w, s.h);
    }
    ctx.fillStyle = a.color;
    ctx.fillText(a.text, a.x, a.y);
  } else if (a.kind === "emoji") {
    ctx.textBaseline = "top";
    ctx.font = `${a.size}px Apple Color Emoji, Segoe UI Emoji, sans-serif`;
    ctx.fillText(a.emoji, a.x, a.y);
  }
  ctx.restore();
}