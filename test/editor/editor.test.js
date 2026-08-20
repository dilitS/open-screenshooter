import { describe, it, expect } from "vitest";
import {
  ToolDefaults,
  createObject,
  snapshotState,
  historyPush,
  historyUndo,
  historyRedo,
  normalizeRect,
  rotatePoint,
  unrotatePoint,
  objectBounds,
  hitTest,
  hitTestHandles,
  transformObject,
  cropRegion,
  computeFlattenLayout,
  drawAnnotation,
  screenToImage,
  imageToScreen,
  computeFitScale,
} from "../../js/editor-core.js";

const rect = (x, y, w, h, extra = {}) => ({
  kind: "rect", x, y, w, h, color: "#f00", strokeWidth: 2, opacity: 1, fill: null, fillOpacity: 0, rotation: 0, ...extra,
});
const arrow = (x1, y1, x2, y2, extra = {}) => ({
  kind: "arrow", x1, y1, x2, y2, color: "#000", strokeWidth: 3, opacity: 1, headSize: 5, rotation: 0, ...extra,
});
const state0 = (annotations = [], cropRect = null) => ({ annotations, cropRect });

describe("ST-9 undo/redo (migrated to state-based API)", () => {
  it("historyPush snapshots state and caps the stack", () => {
    let history = [];
    const state = state0([rect(0, 0, 10, 10)]);
    history = historyPush(history, state);
    state.annotations.push(rect(5, 5, 2, 2));
    expect(history[0].annotations).toHaveLength(1);
    let small = [];
    for (let i = 0; i < 220; i++) small = historyPush(small, state0([rect(i, i, 1, 1)]));
    expect(small).toHaveLength(200);
  });

  it("undo/redo round-trips through 20+ operations", () => {
    let history = [];
    let redoStack = [];
    let state = state0([]);
    for (let i = 0; i < 25; i++) {
      history = historyPush(history, state);
      state = state0(state.annotations.concat(rect(i, 0, 1, 1)));
    }
    for (let i = 0; i < 10; i++) {
      const r = historyUndo(history, redoStack, state);
      state = r.state;
      history = r.history;
      redoStack = r.redoStack;
    }
    expect(state.annotations).toHaveLength(15);
    for (let i = 0; i < 10; i++) {
      const r = historyRedo(history, redoStack, state);
      state = r.state;
      history = r.history;
      redoStack = r.redoStack;
    }
    expect(state.annotations).toHaveLength(25);
  });

  it("undo/redo are no-ops on empty stacks", () => {
    const s = state0([rect(1, 1, 1, 1)]);
    const undo = historyUndo([], [], s);
    expect(undo.state.annotations).toEqual(s.annotations);
    const redo = historyRedo([], [], s);
    expect(redo.state.annotations).toEqual(s.annotations);
    expect(undo.history).toHaveLength(0);
    expect(redo.redoStack).toHaveLength(0);
  });

  it("historyPush leaves redoStack untouched; caller clears it on new commit", () => {
    let history = [];
    let redoStack = [];
    let state = state0([rect(0, 0, 1, 1)]);
    history = historyPush(history, state);
    let r = historyUndo(history, redoStack, state);
    history = r.history;
    redoStack = r.redoStack;
    state = r.state;
    expect(redoStack).toHaveLength(1);
    history = historyPush(history, state);
    expect(redoStack).toHaveLength(1);
    redoStack = []; // caller clears on new commit
    expect(redoStack).toHaveLength(0);
  });
});

describe("ST-10 normalizeRect", () => {
  it("handles drags in any direction", () => {
    expect(normalizeRect(10, 20, 30, 60)).toEqual({ x: 10, y: 20, w: 20, h: 40 });
    expect(normalizeRect(30, 60, 10, 20)).toEqual({ x: 10, y: 20, w: 20, h: 40 });
    expect(normalizeRect(30, 20, 10, 60)).toEqual({ x: 10, y: 20, w: 20, h: 40 });
    expect(normalizeRect(5, 5, 5, 5)).toEqual({ x: 5, y: 5, w: 0, h: 0 });
  });
});

describe("ST-11 drawAnnotation (v1, unchanged in M1)", () => {
  const recordCtx = (withFont = false) => {
    const calls = [];
    const ctx = {
      save: () => calls.push("save"),
      restore: () => calls.push("restore"),
      strokeRect: (...a) => calls.push(["strokeRect", a]),
      beginPath: () => calls.push("beginPath"),
      moveTo: () => calls.push("moveTo"),
      lineTo: () => calls.push("lineTo"),
      closePath: () => calls.push("closePath"),
      stroke: () => calls.push("stroke"),
      fill: () => calls.push("fill"),
      fillText: () => calls.push("fillText"),
    };
    if (withFont) {
      Object.defineProperty(ctx, "font", { set(v) { calls.push(["font", v]); } });
    }
    return { calls, ctx };
  };

  it("draws rect via strokeRect", () => {
    const { calls, ctx } = recordCtx();
    drawAnnotation(ctx, rect(4, 5, 6, 7));
    expect(calls.some((c) => Array.isArray(c) && c[0] === "strokeRect" && c[1][0] === 4 && c[1][2] === 6)).toBe(true);
  });

  it("draws arrow with moveTo/lineTo/closePath", () => {
    const { calls, ctx } = recordCtx();
    drawAnnotation(ctx, arrow(0, 0, 10, 10));
    expect(calls.includes("moveTo") && calls.includes("lineTo") && calls.includes("closePath") && calls.includes("fill")).toBe(true);
  });

  it("draws text via fillText with font size", () => {
    const { calls, ctx } = recordCtx(true);
    drawAnnotation(ctx, { kind: "text", x: 1, y: 2, text: "hi", color: "#000", fontSize: 16 });
    expect(calls.some((c) => Array.isArray(c) && c[0] === "font" && /16px/.test(c[1]))).toBe(true);
  });

  it("draws emoji with emoji font family", () => {
    const { calls, ctx } = recordCtx(true);
    drawAnnotation(ctx, { kind: "emoji", x: 1, y: 2, emoji: "👍", color: "#000", size: 28 });
    expect(calls.some((c) => Array.isArray(c) && c[0] === "font" && /Emoji/.test(c[1]))).toBe(true);
  });
});

describe("ET-1 object factories", () => {
  it("creates all kinds with defaults and unique ids", () => {
    const p = { x: 10, y: 20 };
    const r = createObject("rect", p, ToolDefaults);
    expect(r.kind).toBe("rect");
    expect(r.x).toBe(10);
    expect(r.y).toBe(20);
    expect(r.w).toBe(0);
    expect(r.h).toBe(0);
    expect(r.color).toBe("#ff0000");
    expect(r.strokeWidth).toBe(4);
    expect(r.fill).toBeNull();
    expect(r.rotation).toBe(0);

    const b = createObject("blur", p, ToolDefaults);
    expect(b.kind).toBe("blur");
    expect(b.x).toBe(10);
    expect(b.y).toBe(20);
    expect(b.w).toBe(0);
    expect(b.h).toBe(0);
    expect(b.blurMode).toBe("blur");
    expect(b.blurIntensity).toBe(12);

    const ar = createObject("arrow", p, ToolDefaults);
    expect(ar.x1).toBe(10);
    expect(ar.y1).toBe(20);
    expect(ar.x2).toBe(10);
    expect(ar.y2).toBe(20);
    expect(ar.headSize).toBe(18);

    const t = createObject("text", p, ToolDefaults);
    expect(t.text).toBe("");
    expect(t.fontSize).toBe(16);
    expect(t.fontFamily).toBe("sans-serif");

    const e = createObject("emoji", p, ToolDefaults);
    expect(e.emoji).toBe("");
    expect(e.size).toBe(28);

    expect(r.id).toBeTruthy();
    expect(b.id).toBeTruthy();
    expect(createObject("rect", p, ToolDefaults).id).not.toBe(r.id);
  });
});

describe("ET-2 normalizeRect (contract)", () => {
  it("normalizes reversed drags to {x,y,w,h}", () => {
    expect(normalizeRect(40, 90, 10, 20)).toEqual({ x: 10, y: 20, w: 30, h: 70 });
  });
});

describe("ET-3 hitTest rect", () => {
  const a = rect(10, 10, 20, 10);

  it("hits inside and at edges, misses outside", () => {
    expect(hitTest([a], { x: 20, y: 15 })).toBe(0);
    expect(hitTest([a], { x: 10, y: 15 })).toBe(0);
    expect(hitTest([a], { x: 30, y: 20 })).toBe(0);
    expect(hitTest([a], { x: 5, y: 5 })).toBe(-1);
  });

  it("respects rotation", () => {
    const rotated = rect(10, 10, 20, 10, { rotation: Math.PI / 4 });
    expect(hitTest([rotated], { x: 20, y: 15 })).toBe(0);
    expect(hitTest([rotated], { x: 30, y: 20 })).toBe(-1);
    expect(hitTest([rotated], { x: 25, y: 10 })).toBe(-1);
  });
});

describe("ET-4 hitTest arrow", () => {
  const a = arrow(0, 0, 10, 0);

  it("hits within tolerance of the segment and near the head", () => {
    expect(hitTest([a], { x: 5, y: 2 }, 3)).toBe(0);
    expect(hitTest([a], { x: 11, y: 2 }, 3)).toBe(0);
    expect(hitTest([a], { x: 5, y: 6 }, 3)).toBe(-1);
  });
});

describe("ET-5 hitTest text/emoji bounding box", () => {
  it("hits text within its estimated box", () => {
    const t = { kind: "text", x: 10, y: 20, text: "hi", color: "#000", fontSize: 16, rotation: 0 };
    expect(hitTest([t], { x: 15, y: 25 })).toBe(0);
    expect(hitTest([t], { x: 100, y: 100 })).toBe(-1);
  });

  it("hits emoji within its box", () => {
    const e = { kind: "emoji", x: 0, y: 0, emoji: "👍", color: "#000", size: 28, rotation: 0 };
    expect(hitTest([e], { x: 10, y: 10 })).toBe(0);
    expect(hitTest([e], { x: 60, y: 60 })).toBe(-1);
  });
});

describe("ET-6 hitTest z-order", () => {
  it("topmost overlapping object wins", () => {
    const a1 = rect(0, 0, 10, 10);
    const a2 = rect(0, 0, 10, 10);
    expect(hitTest([a1, a2], { x: 5, y: 5 })).toBe(1);
    expect(hitTest([a2, a1], { x: 5, y: 5 })).toBe(1);
  });
});

describe("ET-7 hitTestHandles", () => {
  const a = rect(0, 0, 100, 50);

  it("detects all 8 resize handles + rotate on an unrotated rect", () => {
    expect(hitTestHandles(a, { x: 0, y: 0 }, 8)).toBe("nw");
    expect(hitTestHandles(a, { x: 50, y: 0 }, 8)).toBe("n");
    expect(hitTestHandles(a, { x: 100, y: 0 }, 8)).toBe("ne");
    expect(hitTestHandles(a, { x: 100, y: 25 }, 8)).toBe("e");
    expect(hitTestHandles(a, { x: 100, y: 50 }, 8)).toBe("se");
    expect(hitTestHandles(a, { x: 50, y: 50 }, 8)).toBe("s");
    expect(hitTestHandles(a, { x: 0, y: 50 }, 8)).toBe("sw");
    expect(hitTestHandles(a, { x: 0, y: 25 }, 8)).toBe("w");
    expect(hitTestHandles(a, { x: 50, y: -14 }, 8)).toBe("rotate");
    expect(hitTestHandles(a, { x: 60, y: 30 }, 8)).toBeNull();
  });

  it("follows rotation", () => {
    const rot = rect(0, 0, 100, 50, { rotation: Math.PI / 2 });
    const c = { x: 50, y: 25 };
    const nw = rotatePoint({ x: 0, y: 0 }, c.x, c.y, Math.PI / 2);
    expect(hitTestHandles(rot, nw, 8)).toBe("nw");
  });
});

describe("ET-8 transformObject move", () => {
  it("moves a rect", () => {
    const moved = transformObject(rect(0, 0, 10, 10), "move", 5, 3);
    expect(moved.x).toBe(5);
    expect(moved.y).toBe(3);
    expect(moved.w).toBe(10);
  });

  it("moves an arrow by translating both endpoints", () => {
    const moved = transformObject(arrow(0, 0, 10, 10), "move", 5, 3);
    expect(moved.x1).toBe(5);
    expect(moved.y1).toBe(3);
    expect(moved.x2).toBe(15);
    expect(moved.y2).toBe(13);
  });
});

describe("ET-9 transformObject resize", () => {
  it("clamps to min 4px", () => {
    const r = transformObject(rect(0, 0, 10, 10), "resize-se", -30, -20);
    expect(r.w).toBe(4);
    expect(r.h).toBe(4);
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
  });

  it("keeps aspect ratio with aspect=true (SE corner)", () => {
    const r = transformObject(rect(0, 0, 10, 10), "resize-se", 10, 5, { aspect: true });
    expect(r.w).toBe(20);
    expect(r.h).toBe(20);
  });

  it("resizes a rotated object in its local frame and preserves rotation", () => {
    const r = transformObject(rect(0, 0, 10, 10, { rotation: Math.PI / 4 }), "resize-se", 10, 0);
    expect(r.rotation).toBe(Math.PI / 4);
    expect(Math.abs(r.w - (10 + 10 * Math.cos(Math.PI / 4))) < 1e-9).toBe(true);
    expect(r.h).toBe(4);
  });
});

describe("ET-10 transformObject rotate", () => {
  const a = rect(0, 0, 100, 50); // center (50,25), dist = max(20, 50/2+14) = 39

  it("rotates by the handle angle around the center", () => {
    const r = transformObject(a, "rotate", 39, 39); // handle moves to (89,25): 90° from above-center
    expect(r.rotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it("snaps to snapAngle", () => {
    const r = transformObject(a, "rotate", 20, 5, { snapAngle: Math.PI / 12 });
    expect(Math.abs(r.rotation - Math.PI / 6) < 1e-9).toBe(true);
  });
});

describe("ET-11 undo/redo state snapshots", () => {
  it("snapshots cropRect, caps at 200, redo cleared by caller on new action", () => {
    const s = state0([rect(0, 0, 5, 5)], { x: 10, y: 10, w: 20, h: 20 });
    let history = historyPush([], s, 200);
    let redoStack = [];

    const snap = snapshotState(s);
    s.annotations[0].x = 999;
    s.cropRect = null;
    expect(snap.annotations[0].x).toBe(0);
    expect(snap.cropRect).toEqual({ x: 10, y: 10, w: 20, h: 20 });

    const r = historyUndo(history, redoStack, s);
    expect(r.state.annotations).toHaveLength(1);
    expect(r.state.cropRect).toEqual({ x: 10, y: 10, w: 20, h: 20 });
    expect(r.redoStack).toHaveLength(1);

    const rr = historyRedo(r.history, r.redoStack, r.state);
    expect(rr.state.annotations[0].x).toBe(999);
    expect(rr.state.cropRect).toBeNull();
    expect(rr.redoStack).toHaveLength(0);

    let big = [];
    for (let i = 0; i < 201; i++) big = historyPush(big, state0([rect(i, i, 1, 1)]), 200);
    expect(big).toHaveLength(200);
  });
});

describe("ET-12 cropRegion", () => {
  it("clips a crop rect to the image bounds", () => {
    expect(cropRegion({ x: -10, y: -10, w: 200, h: 200 }, 100, 100)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    expect(cropRegion({ x: 10, y: 10, w: 200, h: 200 }, 100, 100)).toEqual({ x: 10, y: 10, w: 90, h: 90 });
  });

  it("null crop means the full image", () => {
    expect(cropRegion(null, 100, 80)).toEqual({ x: 0, y: 0, w: 100, h: 80 });
  });
});

describe("ET-13 drawAnnotation extended rendering", () => {
  const recordCtx = () => {
    const calls = [];
    const ctx = {
      save: () => calls.push(["save"]),
      restore: () => calls.push(["restore"]),
      translate: (x, y) => calls.push(["translate", x, y]),
      rotate: (r) => calls.push(["rotate", r]),
      fillRect: (x, y, w, h) => calls.push(["fillRect", x, y, w, h]),
      strokeRect: (x, y, w, h) => calls.push(["strokeRect", x, y, w, h]),
      beginPath: () => calls.push(["beginPath"]),
      moveTo: (x, y) => calls.push(["moveTo", x, y]),
      lineTo: (x, y) => calls.push(["lineTo", x, y]),
      closePath: () => calls.push(["closePath"]),
      stroke: () => calls.push(["stroke"]),
      fill: () => calls.push(["fill"]),
      fillText: (t) => calls.push(["fillText", t]),
    };
    for (const p of ["strokeStyle", "fillStyle", "lineWidth", "lineCap", "lineJoin", "globalAlpha", "font"]) {
      Object.defineProperty(ctx, p, { set(v) { calls.push([p, v]); } });
    }
    return { calls, ctx };
  };
  const setters = (calls, name) => calls.filter((c) => c[0] === name).map((c) => c[1]);
  const has = (calls, name) => calls.some((c) => c[0] === name);

  it("rect: opacity + fill with fillOpacity, fill before stroke, save/restore", () => {
    const { calls, ctx } = recordCtx();
    drawAnnotation(ctx, rect(0, 0, 10, 10, { fill: "#00ff00", fillOpacity: 0.5, opacity: 0.8 }));
    expect(has(calls, "save") && has(calls, "restore")).toBe(true);
    expect(setters(calls, "fillStyle").at(-1)).toBe("#00ff00");
    expect(setters(calls, "globalAlpha")).toEqual([0.8, 0.4, 0.8]);
    const fillIdx = calls.findIndex((c) => c[0] === "fillRect");
    const strokeIdx = calls.findIndex((c) => c[0] === "strokeRect");
    expect(fillIdx).toBeGreaterThan(-1);
    expect(strokeIdx).toBeGreaterThan(fillIdx);
    expect(calls[fillIdx]).toEqual(["fillRect", 0, 0, 10, 10]);
    expect(calls[strokeIdx]).toEqual(["strokeRect", 0, 0, 10, 10]);
  });

  it("rect: rotation translates/rotates around the center before drawing", () => {
    const { calls, ctx } = recordCtx();
    drawAnnotation(ctx, rect(10, 10, 20, 10, { rotation: Math.PI / 4 }));
    const trans = calls.filter((c) => c[0] === "translate").map((c) => [c[1], c[2]]);
    expect(trans).toEqual([[20, 15], [-20, -15]]);
    expect(calls.some((c) => c[0] === "rotate" && Math.abs(c[1] - Math.PI / 4) < 1e-9)).toBe(true);
  });

  it("arrow: headSize scales the arrowhead", () => {
    const { calls, ctx } = recordCtx();
    drawAnnotation(ctx, arrow(0, 0, 10, 0, { headSize: 10 }));
    const lineTos = calls.filter((c) => c[0] === "lineTo").map((c) => [c[1], c[2]]);
    expect(lineTos).toContainEqual([0, -5]);
    expect(lineTos).toContainEqual([0, 5]);
  });

  it("text: background rect drawn before text, font honors family/weight", () => {
    const { calls, ctx } = recordCtx();
    const t = { kind: "text", x: 5, y: 10, text: "hi", color: "#000", fontSize: 16, fontFamily: "Arial", fontWeight: "bold", background: "#ffff00", opacity: 0.9, rotation: 0 };
    drawAnnotation(ctx, t);
    const bgIdx = calls.findIndex((c) => c[0] === "fillRect" && c[1] === 5 && c[2] === 10);
    const textIdx = calls.findIndex((c) => c[0] === "fillText");
    expect(bgIdx).toBeGreaterThan(-1);
    expect(textIdx).toBeGreaterThan(bgIdx);
    expect(setters(calls, "fillStyle").at(-1)).toBe("#000");
    expect(setters(calls, "font").at(-1)).toBe("bold 16px Arial");
    expect(calls[textIdx]).toEqual(["fillText", "hi"]);
  });

  it("emoji: renders with opacity", () => {
    const { calls, ctx } = recordCtx();
    drawAnnotation(ctx, { kind: "emoji", x: 1, y: 2, emoji: "👍", color: "#000", size: 28, opacity: 0.6, rotation: 0 });
    expect(has(calls, "fillText")).toBe(true);
    expect(setters(calls, "globalAlpha")).toEqual([0.6]);
    expect(setters(calls, "font").at(-1)).toMatch(/Emoji/);
  });
});

describe("ET-15 screenToImage/imageToScreen round-trip (§3.3)", () => {
  const identity = { scale: 1, offset: { x: 0, y: 0 } };
  const scaled = { scale: 2, offset: { x: 10, y: -5 } };

  it("is identity for the M1 viewport (scale 1, offset 0)", () => {
    const p = { x: 123.4, y: 567.8 };
    expect(screenToImage(p, identity)).toEqual({ x: 123.4, y: 567.8 });
    expect(imageToScreen(p, identity)).toEqual({ x: 123.4, y: 567.8 });
  });

  it("round-trips through an arbitrary view", () => {
    const p = { x: 100, y: 200 };
    const img = screenToImage(p, scaled);
    expect(imageToScreen(img, scaled)).toEqual(p);
    const scr = imageToScreen(p, scaled);
    expect(screenToImage(scr, scaled)).toEqual(p);
  });

  it("applies offset and scale per §3.3", () => {
    expect(screenToImage({ x: 30, y: 5 }, scaled)).toEqual({ x: 10, y: 5 });
    expect(imageToScreen({ x: 10, y: 5 }, scaled)).toEqual({ x: 30, y: 5 });
  });
});

describe("ET-16 computeFlattenLayout (§3.6)", () => {
  it("no crop → full image clip, zero offset", () => {
    const l = computeFlattenLayout(state0([rect(0, 0, 10, 10)]), 200, 100);
    expect(l.clipRect).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(l.offsetX).toBe(0);
    expect(l.offsetY).toBe(0);
    expect(l.annotations).toHaveLength(1);
  });

  it("crop inside image → clip = cropRect, offset = -cropRect.x/y", () => {
    const l = computeFlattenLayout(state0([rect(0, 0, 10, 10), rect(5, 5, 2, 2)], { x: 20, y: 30, w: 50, h: 40 }), 200, 200);
    expect(l.clipRect).toEqual({ x: 20, y: 30, w: 50, h: 40 });
    expect(l.offsetX).toBe(-20);
    expect(l.offsetY).toBe(-30);
    expect(l.annotations).toHaveLength(2);
  });

  it("crop partially outside image → clip clamped to image, offset = -clamped origin", () => {
    const l = computeFlattenLayout(state0([], { x: -10, y: 5, w: 60, h: 40 }), 40, 40);
    expect(l.clipRect).toEqual({ x: 0, y: 5, w: 40, h: 35 });
    expect(l.offsetX).toBe(0);
    expect(l.offsetY).toBe(-5);
  });

  it("annotation coordinates are preserved (translation happens at flatten via offset)", () => {
    const a = rect(100, 100, 10, 10);
    const l = computeFlattenLayout(state0([a], { x: 20, y: 30, w: 50, h: 40 }), 200, 200);
    expect(l.annotations[0]).toBe(a);
    expect(l.annotations[0].x).toBe(100);
  });
});

describe("ET-17 computeFitScale", () => {
  it("wide image in narrow viewport → width-limited", () => {
    const s = computeFitScale(2000, 1000, 800, 600);
    expect(s).toBeCloseTo(0.4, 3);
  });

  it("tall image → height-limited", () => {
    const s = computeFitScale(1000, 2000, 800, 600);
    expect(s).toBeCloseTo(0.3, 3);
  });

  it("small image in large viewport → 1 (no upscale)", () => {
    const s = computeFitScale(800, 600, 2000, 1200);
    expect(s).toBe(1);
  });

  it("exact fit with no padding → 1", () => {
    const s = computeFitScale(800, 600, 800, 600);
    expect(s).toBe(1);
  });

  it("padding reduces scale", () => {
    const s = computeFitScale(800, 600, 800, 600, 32);
    expect(s).toBeLessThan(1);
    expect(s).toBeGreaterThan(0);
  });

  it("viewport too small → clamped to 0.01", () => {
    const s = computeFitScale(800, 600, 5, 5, 0);
    expect(s).toBe(0.01);
  });
});