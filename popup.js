// open-screenshooter — popup trigger & progress manager
import { initTheme } from "./js/theme.js";
import { t } from "./js/i18n.js";

const stateCapturing = document.getElementById("stateCapturing");
const stateError = document.getElementById("stateError");

const retryBtn = document.getElementById("retryBtn");
const progressBar = document.getElementById("progressBar");
const frameCounter = document.getElementById("frameCounter");
const errorMessage = document.getElementById("errorMessage");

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

function showView(view) {
  stateCapturing.hidden = view !== "capturing";
  stateError.hidden = view !== "error";
}

async function startCapture() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;

  if (!canCapture(tab.url)) {
    errorMessage.textContent = "Internal Chrome pages cannot be captured.";
    showView("error");
    return;
  }

  showView("capturing");
  progressBar.style.width = "15%";
  frameCounter.textContent = "Connecting to page…";

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
  } catch (err) {
    console.error("[os] inject failed", err);
    errorMessage.textContent = err?.message || "Capture failed to start.";
    showView("error");
  }
}

// Listen for progress and done events during capture
chrome.runtime.onMessage.addListener((message) => {
  if (!message || !message.type) return;

  if (message.type === "captureProgress") {
    const percent = Math.round((message.current / message.total) * 100);
    progressBar.style.width = `${Math.max(15, percent)}%`;
    frameCounter.textContent = `Capturing frame ${message.current} of ${message.total}…`;
  } else if (message.type === "captureDone") {
    progressBar.style.width = "100%";
    frameCounter.textContent = "Stitching screenshot…";
    setTimeout(() => {
      window.close();
    }, 400);
  } else if (message.type === "captureError") {
    errorMessage.textContent = message.message || "Capture error occurred.";
    showView("error");
  }
});

retryBtn.addEventListener("click", startCapture);

async function init() {
  await initTheme();
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  // Auto-start capture immediately on popup open
  startCapture();
}

init();