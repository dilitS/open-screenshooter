// open-screenshooter — editor-interactions (M1)
// Pointer events + tool dispatcher + drag state machine + keyboard shortcuts (§3.10).
// All pointer coordinates are converted to image space via screenToImage (§3.3)
// before any editor logic runs — the editor never reasons in screen space.
// History: every committed mutation pushes a {annotations, cropRect} snapshot;
// crop commits go through the same undo stack as object edits.

import {
  createObject,
  normalizeRect,
  hitTest,
  hitTestHandles,
  transformObject,
  historyPush,
  historyUndo,
  historyRedo,
  screenToImage,
} from "./editor-core.js";

const MIN_CROP = 4; // §3.5: minimum crop selection
const MIN_DRAW = 2; // rect/arrow below this size are discarded
const SNAP_ANGLE = Math.PI / 12; // Shift snaps rotation to 15°

/** Keydown targets that must never trigger editor shortcuts (e.g. inline text inputs). */
function isEditableTarget(target) {
  return (
    !!target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable)
  );
}

export function createInteractions({
  canvas,
  renderer,
  onChange = null,
  onToolChange = null,
  defaults = null,
  onTextEdit = null,
  onEmojiPick = null,
}) {
  let tool = "select"; // select | crop | rect | arrow | text | emoji
  let drag = null;
  let history = [];
  let redoStack = [];
  const toolDefaults = defaults;

  const state = () => renderer.getState();
  const view = () => {
    const rect = canvas.getBoundingClientRect();
    return { scale: rect.width / canvas.width || 1, offset: { x: 0, y: 0 } };
  };

  function notify() {
    if (onChange) {
      onChange({
        tool,
        selection: state().selection,
        canUndo: history.length > 0,
        canRedo: redoStack.length > 0,
      });
    }
  }

  function pointerToImage(e) {
    const rect = canvas.getBoundingClientRect();
    return screenToImage({ x: e.clientX - rect.left, y: e.clientY - rect.top }, view());
  }

  function commit(before) {
    history = historyPush(history, before);
    redoStack = [];
    notify();
  }

  function setAnnotations(annotations) {
    renderer.setState({ annotations });
  }

  // ── Pointer handlers ──

  function onPointerDown(e) {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const p = pointerToImage(e);
    const s = state();

    if (tool === "select") {
      const sel = s.selection;
      let handle = null;
      if (sel != null) {
        handle = hitTestHandles(s.annotations[sel], p, 8 / view().scale);
      }
      if (handle) {
        const a = s.annotations[sel];
        renderer.setState({ selection: sel });
        notify();
        const before = state();
        if (handle === "rotate") {
          drag = { mode: "rotate", index: sel, start: p, last: p, moved: false, before };
        } else {
          drag = { mode: "resize", index: sel, handle, last: p, moved: false, before };
        }
        return;
      }
      const idx = hitTest(s.annotations, p);
      if (idx < 0) {
        renderer.setState({ selection: null });
        notify();
        return;
      }
      const a = s.annotations[idx];
      renderer.setState({ selection: idx });
      notify();
      const before = state();
      drag = { mode: "move", index: idx, last: p, moved: false, before };
      return;
    }

    if (tool === "crop") {
      drag = { mode: "crop", start: p, last: p };
      renderer.setState({ cropDraft: { x1: p.x, y1: p.y, x2: p.x, y2: p.y } });
      return;
    }

    if (tool === "text") {
      if (onTextEdit) {
        e.preventDefault(); // keep focus on the inline textarea — default mousedown would focus the canvas and blur it
        renderer.setState({ selection: null });
        notify();
        onTextEdit({
          x: p.x,
          y: p.y,
          initial: "",
          commit: (text) => {
            const t = text.trim();
            if (!t) return;
            const before = state();
            const obj = { ...createObject("text", p, toolDefaults), text: t };
            setAnnotations([...before.annotations, obj]);
            commit(before);
          },
          cancel: () => {},
        });
      }
      return;
    }

    if (tool === "emoji") {
      if (onEmojiPick) {
        renderer.setState({ selection: null });
        notify();
        onEmojiPick({
          x: p.x,
          y: p.y,
          commit: (emoji) => {
            const before = state();
            const obj = { ...createObject("emoji", p, toolDefaults), emoji };
            setAnnotations([...before.annotations, obj]);
            commit(before);
          },
          cancel: () => {},
        });
      }
      return;
    }

    const draft = createObject(tool, p, toolDefaults);
    renderer.setState({ draft, selection: null });
    notify();
    drag = { mode: "draw", kind: tool, start: p, draft };
  }

  function onPointerMove(e) {
    if (!drag) return;
    const p = pointerToImage(e);
    const s = state();

    if (drag.mode === "draw") {
      const d = drag.draft;
      if (d.kind === "rect" || d.kind === "blur") {
        const r = normalizeRect(drag.start.x, drag.start.y, p.x, p.y);
        renderer.setState({ draft: { ...d, x: r.x, y: r.y, w: r.w, h: r.h } });
      } else if (d.kind === "arrow") {
        renderer.setState({ draft: { ...d, x2: p.x, y2: p.y } });
      }
      return;
    }

    if (drag.mode === "crop") {
      renderer.setState({ cropDraft: { ...s.cropDraft, x2: p.x, y2: p.y } });
      return;
    }

    const a = s.annotations[drag.index];
    if (!a) return;
    const dx = p.x - drag.last.x;
    const dy = p.y - drag.last.y;
    if (dx || dy) drag.moved = true;
    drag.last = p;

    let next;
    if (drag.mode === "move") {
      next = transformObject(a, "move", dx, dy);
    } else if (drag.mode === "resize") {
      next = transformObject(a, `resize-${drag.handle}`, dx, dy, { aspect: e.shiftKey });
    } else if (drag.mode === "rotate") {
      const base = drag.before.annotations[drag.index];
      next = transformObject(base, "rotate", p.x - drag.start.x, p.y - drag.start.y, {
        snapAngle: e.shiftKey ? SNAP_ANGLE : null,
      });
    }
    setAnnotations(s.annotations.map((o, i) => (i === drag.index ? next : o)));
  }

  function onPointerUp() {
    if (!drag) return;
    const s = state();

    if (drag.mode === "draw") {
      const d = s.draft;
      renderer.setState({ draft: null });
      let next = null;
      if (d.kind === "rect" || d.kind === "blur") {
        if (d.w >= MIN_DRAW && d.h >= MIN_DRAW) next = d;
      } else if (d.kind === "arrow") {
        if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) >= MIN_DRAW) next = d;
      } else if (d.kind === "text") {
        if (d.text && d.text.trim()) next = d;
      } else if (d.kind === "emoji") {
        if (d.emoji) next = d;
      }
      if (next) {
        setAnnotations([...s.annotations, next]);
        commit(s);
      }
      drag = null;
      return;
    }

    if (drag.mode === "crop") {
      const d = s.cropDraft;
      const r = normalizeRect(d.x1, d.y1, d.x2, d.y2);
      if (r.w >= MIN_CROP && r.h >= MIN_CROP) {
        renderer.setState({ cropRect: { x: r.x, y: r.y, w: r.w, h: r.h }, cropDraft: null });
        commit(s);
      } else {
        renderer.setState({ cropDraft: null });
      }
      drag = null;
      return;
    }

    if (drag.moved) commit(drag.before); // move / resize / rotate
    drag = null;
  }

  function onPointerCancel() {
    const s = state();
    if (drag?.mode === "crop") renderer.setState({ cropDraft: null });
    else if (drag?.mode === "draw") renderer.setState({ draft: null });
    drag = null;
  }

  function onDblClick(e) {
    if (!onTextEdit) return;
    const p = pointerToImage(e);
    const s = state();
    const idx = hitTest(s.annotations, p);
    if (idx < 0 || s.annotations[idx].kind !== "text") return;
    const a = s.annotations[idx];
    renderer.setState({ selection: idx });
    notify();
    onTextEdit({
      x: a.x,
      y: a.y,
      initial: a.text,
      commit: (text) => {
        const t = text.trim();
        if (!t) return;
        updateSelected({ text: t });
      },
      cancel: () => {},
    });
  }

  // ── Keyboard shortcuts (§3.10) ──

  function setTool(next) {
    if (tool === next) return;
    tool = next;
    if (next !== "select") renderer.setState({ selection: null });
    if (onToolChange) onToolChange(next);
    notify();
  }

  /** Immutable per-object style update of the selected annotation + history push. */
  function updateSelected(patch) {
    const s = state();
    if (s.selection == null) return;
    const next = { ...s.annotations[s.selection], ...patch };
    setAnnotations(s.annotations.map((o, i) => (i === s.selection ? next : o)));
    commit(s);
  }

  function undo() {
    const s = state();
    const r = historyUndo(history, redoStack, s);
    if (r.history === history) return;
    history = r.history;
    redoStack = r.redoStack;
    const selection = (s.selection != null && s.selection < r.state.annotations.length) ? s.selection : null;
    renderer.setState({ ...r.state, selection, cropDraft: null });
    notify();
  }

  function redo() {
    const s = state();
    const r = historyRedo(history, redoStack, s);
    if (r.redoStack === redoStack) return;
    history = r.history;
    redoStack = r.redoStack;
    const selection = (s.selection != null && s.selection < r.state.annotations.length) ? s.selection : null;
    renderer.setState({ ...r.state, selection, cropDraft: null });
    notify();
  }

  function deleteSelection() {
    const s = state();
    if (s.selection == null) return;
    setAnnotations(s.annotations.filter((_, i) => i !== s.selection));
    renderer.setState({ selection: null });
    commit(s);
  }

  function nudge(dx, dy) {
    const s = state();
    if (s.selection == null) return;
    const a = s.annotations[s.selection];
    const next = transformObject(a, "move", dx, dy);
    setAnnotations(s.annotations.map((o, i) => (i === s.selection ? next : o)));
    commit(s);
  }

  function cancel() {
    const s = state();
    if (drag) {
      if (drag.mode === "crop") renderer.setState({ cropDraft: null });
      else if (drag.mode === "draw") renderer.setState({ draft: null });
      drag = null;
      return;
    }
    if (tool === "crop" && s.cropRect) {
      undo(); // §3.5: Esc cofa cropRect do poprzedniego
      return;
    }
    if (s.selection != null) {
      renderer.setState({ selection: null });
      notify();
    }
  }

  function onKeyDown(e) {
    if (isEditableTarget(e.target)) return;
    const k = e.key;
    const mod = e.ctrlKey || e.metaKey;

    if (mod && k === "z" && e.shiftKey) {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && k === "z") {
      e.preventDefault();
      undo();
      return;
    }
    if (mod && (k === "y" || k === "Y")) {
      e.preventDefault();
      redo();
      return;
    }
    if (mod) return;

    switch (k) {
      case "v":
      case "V":
        setTool("select");
        break;
      case "c":
      case "C":
        setTool("crop");
        break;
      case "r":
      case "R":
        setTool("rect");
        break;
      case "a":
      case "A":
        setTool("arrow");
        break;
      case "t":
      case "T":
        setTool("text");
        break;
      case "e":
      case "E":
        setTool("emoji");
        break;
      case "b":
      case "B":
        setTool("blur");
        break;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        deleteSelection();
        break;
      case "Escape":
        e.preventDefault();
        cancel();
        break;
      case "ArrowLeft":
        e.preventDefault();
        nudge(-(e.shiftKey ? 10 : 1), 0);
        break;
      case "ArrowRight":
        e.preventDefault();
        nudge(e.shiftKey ? 10 : 1, 0);
        break;
      case "ArrowUp":
        e.preventDefault();
        nudge(0, -(e.shiftKey ? 10 : 1));
        break;
      case "ArrowDown":
        e.preventDefault();
        nudge(0, e.shiftKey ? 10 : 1);
        break;
    }
  }

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("dblclick", onDblClick);
  window.addEventListener("keydown", onKeyDown);

  notify();

  return {
    setTool,
    getTool: () => tool,
    updateSelected,
    undo,
    redo,
    canUndo: () => history.length > 0,
    canRedo: () => redoStack.length > 0,
    destroy() {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("keydown", onKeyDown);
    },
  };
}