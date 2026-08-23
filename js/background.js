// open-screenshooter — background service worker (Stage 1)
// Orchestrates capture: receives frames from the content script, captures the
// visible tab, persists each frame to IndexedDB (never in memory, never in
// chrome.storage.session — its ~10 MB quota can't hold full-page PNG frames),
// updates the badge progress, and opens the capture viewer on completion.

import { putCaptureFrame, putCaptureMeta, clearCapture } from "./storage.js";

const SESSION_PREFIX = "capture:";
const ACTIVE_PREFIX = "capture:active:";
const capturingTabs = new Set();

console.log("[os] background loaded");

async function getOrCreateSession(tabId) {
  const key = ACTIVE_PREFIX + tabId;
  const stored = await chrome.storage.session.get(key);
  if (stored[key]) return stored[key];
  const sessionId = `${SESSION_PREFIX}${tabId}-${Date.now()}`;
  await chrome.storage.session.set({ [key]: sessionId });
  return sessionId;
}

async function getActiveSession(tabId) {
  const stored = await chrome.storage.session.get(ACTIVE_PREFIX + tabId);
  return stored[ACTIVE_PREFIX + tabId] || null;
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log(`[os] installed: ${details.reason}`);
});

function canCapture(url) {
  if (!url) return false;
  return (
    !url.startsWith("chrome://") &&
    !url.startsWith("chrome-extension://") &&
    !url.startsWith("edge://") &&
    !url.startsWith("about:") &&
    !url.includes("chrome.google.com/webstore") &&
    !url.includes("chromewebstore.google.com")
  );
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  if (!canCapture(tab.url)) {
    await chrome.action.setBadgeBackgroundColor({ color: "#EA4335" });
    await chrome.action.setBadgeText({ text: "!" });
    chrome.action.setTitle({
      title: "open-screenshooter: cannot capture internal browser pages",
    });
    setTimeout(() => {
      chrome.action.setBadgeText({ text: "" });
      chrome.action.setTitle({ title: "" });
    }, 3000);
    return;
  }

  if (capturingTabs.has(tab.id)) return;
  capturingTabs.add(tab.id);

  try {
    await chrome.action.setBadgeBackgroundColor({ color: "#4285F4" });
    await chrome.action.setBadgeText({ text: "..." });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
  } catch (err) {
    capturingTabs.delete(tab.id);
    console.error("[os] capture trigger failed:", err);
    await chrome.action.setBadgeBackgroundColor({ color: "#EA4335" });
    await chrome.action.setBadgeText({ text: "!" });
    chrome.action.setTitle({
      title: `open-screenshooter: ${err?.message || "failed to start capture"}`,
    });
    setTimeout(() => {
      chrome.action.setBadgeText({ text: "" });
      chrome.action.setTitle({ title: "" });
    }, 3000);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (!message || !message.type) {
        sendResponse({ ok: false, error: "missing message type" });
        return;
      }
      const tabId = sender.tab?.id;
      const windowId = sender.tab?.windowId;

      switch (message.type) {
        case "captureFrame": {
          if (tabId == null) {
            sendResponse({ ok: false, error: "missing tabId" });
            return;
          }
          const sessionId = await getOrCreateSession(tabId);
          // captureVisibleTab takes an optional windowId (integer) with retry backoff
          let dataUrl = null;
          let attempts = 3;
          while (attempts > 0) {
            try {
              dataUrl = windowId != null
                ? await chrome.tabs.captureVisibleTab(windowId, { format: "png" })
                : await chrome.tabs.captureVisibleTab({ format: "png" });
              break;
            } catch (err) {
              attempts--;
              if (attempts === 0) throw err;
              await new Promise((r) => setTimeout(r, 350));
            }
          }
          await putCaptureFrame(sessionId, {
            index: message.index,
            y: message.y,
            height: message.height,
            width: message.width,
            dataUrl,
          });
          await chrome.action.setBadgeBackgroundColor({ color: "#4285F4" });
          await chrome.action.setBadgeText({ text: `${message.index + 1}` });
          sendResponse({ ok: true });
          break;
        }
        case "captureDone": {
          if (tabId == null) {
            sendResponse({ ok: false, error: "missing tabId" });
            return;
          }
          const sessionId = await getActiveSession(tabId);
          if (!sessionId) {
            capturingTabs.delete(tabId);
            sendResponse({ ok: false, error: "missing session" });
            return;
          }
          await putCaptureMeta(sessionId, {
            url: message.url || sender.tab?.url || "",
            title: message.title || sender.tab?.title || "Screenshot",
            totalHeight: message.totalHeight,
            width: message.width,
            dpr: message.dpr,
            frameCount: message.frameCount,
            createdAt: Date.now(),
            fixedRects: message.fixedRects || [],
          });
          await chrome.action.setBadgeText({ text: "" });
          await chrome.tabs.create({
            url: chrome.runtime.getURL(`capture.html?session=${sessionId}`),
          });
          capturingTabs.delete(tabId);
          await chrome.storage.session.remove(ACTIVE_PREFIX + tabId);
          sendResponse({ ok: true, sessionId });
          break;
        }
        case "captureError": {
          await chrome.action.setBadgeBackgroundColor({ color: "#EA4335" });
          await chrome.action.setBadgeText({ text: "!" });
          const reason = message.message || "unknown error";
          chrome.action.setTitle({ title: `open-screenshooter: capture failed — ${reason}` });
          console.error("[os] capture error:", reason);
          // Drop the active-session pointer and any half-written frames so a
          // failed capture cannot route the next one into stale data.
          if (tabId != null) {
            capturingTabs.delete(tabId);
            const sessionId = await getActiveSession(tabId);
            if (sessionId) await clearCapture(sessionId);
            await chrome.storage.session.remove(ACTIVE_PREFIX + tabId);
          }
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: "unknown message type" });
      }
    } catch (err) {
      if (tabId != null) {
        capturingTabs.delete(tabId);
      }
      console.error("[os] handler error", err);
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
  })();
  return true;
});

chrome.tabs.onRemoved.addListener((closedTabId) => {
  capturingTabs.delete(closedTabId);
});