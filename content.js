// open-screenshooter — content capture pipeline (Stage 1)
// Injected via chrome.scripting.executeScript. Auto-runs the capture loop on
// load: measures the page, scrolls through it, and ships each viewport frame
// to the background service worker. Frames are NEVER held here.

const SETTINGS_DEFAULTS = {
  delay: 0,
  hideScrollbars: true,
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function nextFrame() {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
}

// Chrome throttles chrome.tabs.captureVisibleTab to 2 calls/sec; spacing frames
// by 500ms keeps every capture under that quota.
const FRAME_INTERVAL_MS = 500;

async function getSettings() {
  const { settings = {} } = await chrome.storage.local.get("settings");
  return { ...SETTINGS_DEFAULTS, ...settings };
}

// Tags that never participate in fixed/sticky viewport positioning.
// Skipping these avoids calling getComputedStyle on thousands of DOM nodes,
// preventing layout thrashing and unwanted font/resource requests from the host page.
const IGNORED_TAGS = new Set([
  "SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "TEMPLATE",
  "SVG", "PATH", "G", "CIRCLE", "RECT", "POLYGON", "LINE", "DEFS",
  "BR", "WBR", "B", "I", "U", "STRONG", "EM", "SPAN", "CODE"
]);

// Fixed/sticky detection (mirrors the pure helpers in js/fixed.js so they can
// be unit-tested without a classic-script context). Returns items carrying both
// the DOM element and its rect: the capture loop needs the element to hide it.
function collectFixedDescriptors(doc) {
  const out = [];
  const elements = doc.querySelectorAll("*");
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (IGNORED_TAGS.has(el.tagName)) continue;
    const cs = getComputedStyle(el);
    const position = cs.position;
    if (position !== "fixed" && position !== "sticky") continue;
    const rect = el.getBoundingClientRect();
    out.push({
      el,
      position,
      top: cs.top,
      bottom: cs.bottom,
      rect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  }
  return out;
}

function detectFixed(doc, viewport) {
  const { innerHeight, innerWidth } = viewport;
  const items = [];
  for (const d of collectFixedDescriptors(doc)) {
    const position = d.position;
    if (
      position === "sticky" &&
      (d.top === "auto" || d.top === "") &&
      (d.bottom === "auto" || d.bottom === "")
    )
      continue;
    const r = d.rect;
    const overflows =
      r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0;
    if (overflows) {
      items.push({
        el: d.el,
        rect: { top: r.top, left: r.left, width: r.width, height: r.height },
      });
    }
  }
  return items;
}

// Mirrors computeKeepFrames in js/fixed.js (see note above): every detected
// element stays visible only in its "home" frame — top-anchored elements in
// the first frame (top of the page), bottom-anchored ones in the last frame.
function computeKeepFrames(rects, vh, frameCount) {
  if (frameCount <= 1) return rects.map(() => 0);
  return rects.map((r) =>
    r.top + r.height / 2 <= vh / 2 ? 0 : frameCount - 1
  );
}

async function runCapture() {
  const settings = await getSettings();
  const doc = document.documentElement;
  const body = document.body;
  const scrollingEl = document.scrollingElement || doc || body;

  const totalHeight = Math.max(
    scrollingEl ? scrollingEl.scrollHeight : 0,
    doc ? doc.scrollHeight : 0,
    body ? body.scrollHeight : 0,
    scrollingEl ? scrollingEl.offsetHeight : 0,
    doc ? doc.offsetHeight : 0,
    body ? body.offsetHeight : 0,
    scrollingEl ? scrollingEl.clientHeight : 0,
    doc ? doc.clientHeight : 0,
    window.innerHeight || 0
  );

  const width = Math.max(
    scrollingEl ? scrollingEl.clientWidth : 0,
    doc ? doc.clientWidth : 0,
    body ? body.clientWidth : 0,
    window.innerWidth || 0
  );

  const dpr = window.devicePixelRatio || 1;
  const vh = window.innerHeight;

  let hideScrollbars = false;
  let scrollbarStyle = null;

  // Always disable smooth scrolling during capture so scrollTo jumps instantly
  scrollbarStyle = document.createElement("style");
  scrollbarStyle.textContent = `
    html.os-hide-scrollbars { scrollbar-width: none !important; }
    html.os-hide-scrollbars::-webkit-scrollbar { display: none !important; }
    html, body { scroll-behavior: auto !important; }
  `;
  (document.head || document.documentElement).appendChild(scrollbarStyle);
  if (settings.hideScrollbars) {
    doc.classList.add("os-hide-scrollbars");
    hideScrollbars = true;
  }

  const emergencyCleanup = () => {
    if (hideScrollbars && doc) doc.classList.remove("os-hide-scrollbars");
    if (scrollbarStyle) scrollbarStyle.remove();
  };
  window.addEventListener("beforeunload", emergencyCleanup);

  let fixedItems = [];
  let originalVisibility = [];
  let frameCount = 0;

  try {
    if (settings.delay > 0) await sleep(settings.delay);

    fixedItems = detectFixed(document, {
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
    });
    const fixedRects = fixedItems.map(({ rect }) => rect);

    // Frames: full viewport strips while a full strip fits, plus one final strip
    // aligned to the page bottom (covers a partial last screen and short pages).
    const frameYs = [];
    if (totalHeight <= vh) {
      frameYs.push(0);
    } else {
      for (let y = 0; y + vh <= totalHeight; y += vh) frameYs.push(y);
      const tail = Math.max(0, totalHeight - vh);
      if (!frameYs.length || frameYs[frameYs.length - 1] < tail) frameYs.push(tail);
    }

    // A fixed/sticky element is captured in EVERY frame (it never leaves the
    // viewport), which would repeat it once per screen height in the stitched
    // image. Keep each element visible only in its home frame and hide it in the
    // others with visibility:hidden — no layout reflow (safe for sticky too),
    // and the real content behind it is captured in those frames.
    const keepFrames = computeKeepFrames(fixedRects, vh, frameYs.length);
    originalVisibility = fixedItems.map(({ el }) => el.style.visibility);

    for (let i = 0; i < frameYs.length; i++) {
      const y = frameYs[i];
      for (let j = 0; j < fixedItems.length; j++) {
        fixedItems[j].el.style.visibility =
          keepFrames[j] === i ? originalVisibility[j] : "hidden";
      }

      window.scrollTo({ left: 0, top: y, behavior: "instant" });
      if (scrollingEl) scrollingEl.scrollTop = y;
      if (doc) doc.scrollTop = y;
      if (body) body.scrollTop = y;

      await nextFrame();
      await sleep(100); // Allow DOM and lazy images to settle after scroll

      // Broadcast progress to popup
      chrome.runtime.sendMessage({
        type: "captureProgress",
        current: i + 1,
        total: frameYs.length,
      }).catch(() => {});

      const reply = await chrome.runtime.sendMessage({
        type: "captureFrame",
        y,
        height: vh,
        width,
        dpr,
        index: i,
      });
      if (!reply || !reply.ok) {
        throw new Error(reply?.error || "frame capture failed");
      }
      frameCount++;
      if (i < frameYs.length - 1) await sleep(FRAME_INTERVAL_MS);
    }
    await chrome.runtime.sendMessage({
      type: "captureDone",
      url: location.href,
      title: document.title || location.hostname,
      width,
      totalHeight,
      dpr,
      frameCount,
      fixedRects,
    });
  } catch (err) {
    await chrome.runtime.sendMessage({
      type: "captureError",
      message: String(err?.message || err),
    }).catch(() => {});
    throw err;
  } finally {
    window.removeEventListener("beforeunload", emergencyCleanup);
    for (let i = 0; i < fixedItems.length; i++) {
      if (fixedItems[i]?.el?.style) {
        fixedItems[i].el.style.visibility = originalVisibility[i];
      }
    }
    if (hideScrollbars && doc) doc.classList.remove("os-hide-scrollbars");
    if (scrollbarStyle) scrollbarStyle.remove();
    window.scrollTo({ left: 0, top: 0, behavior: "instant" });
    if (scrollingEl) scrollingEl.scrollTop = 0;
  }
}

runCapture().catch((err) => console.warn("[os] capture finished with issue:", err?.message || err));