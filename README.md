<div align="center">

<img src="icons/logo.svg" alt="open-screenshooter logo" width="80" height="80" />

# open-screenshooter

**The privacy-first, full-page screenshot extension for Chrome with a powerful built-in editor.**

[![CI](https://github.com/dilitS/open-screenshooter/actions/workflows/ci.yml/badge.svg)](https://github.com/dilitS/open-screenshooter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-success.svg)](manifest.json)
[![Privacy First](https://img.shields.io/badge/Privacy-100%25%20Offline-green.svg)](privacy-policy.md)
[![Zero Telemetry](https://img.shields.io/badge/Telemetry-Zero%20Tracking-brightgreen.svg)](privacy-policy.md)
[![Tests](https://img.shields.io/badge/Tests-Passing%20(100%25)-brightgreen.svg)](test/)

[Features](#-key-features) • [Screenshots](#️-screenshots--highlights) • [Why open-screenshooter?](#-why-open-screenshooter) • [Shortcuts](#️-keyboard-shortcuts) • [Installation](#-installation) • [Privacy](#-privacy-commitment)

<br />

<img src="assets/demo.gif" alt="open-screenshooter demo" width="840" style="border-radius: 8px; max-width: 100%;" />

</div>

---

## 🌟 Overview

**open-screenshooter** is a clean, modern, open-source Chrome extension that captures full web pages from top to bottom and opens them directly in a built-in visual editor. 

Unlike most alternatives, **open-screenshooter has zero paywalls, zero accounts, and zero tracking**. Everything runs locally on your machine.

---

## ✨ Key Features

- 📜 **Full-Page Screenshot Capture**
  - Smoothly scrolls through the entire document and seamlessly stitches frames together.
  - Native **Device Pixel Ratio (Retina/High-DPI)** support for pixel-perfect clarity.
  - **Smart Fixed/Sticky Element Handling**: Detects floating headers, navbars, and banners to prevent duplication artifacts in the final stitched image.
  - Automatic multi-pass canvas slicing for ultra-long pages to safely navigate browser canvas limits (~16,000 px).

- 🎨 **Built-in Visual Editor**
  - **Annotation Tools**: Draw rectangles, arrows, callout text, and emojis.
  - **Redact / Blur / Pixelate**: Quickly obscure sensitive personal data, emails, or API keys before sharing.
  - **Non-Destructive Crop**: Freely crop to any area with full bounding-box transformation.
  - **Full Undo / Redo**: Instant snapshot history for all edits.
  - **Dark & Light Mode**: High-contrast theme toggle with support for system preferences.

- 💾 **Versatile Export Options**
  - Save as **lossless PNG** or **compressed JPEG** (with customizable quality).
  - Export to **Paginated PDF** (Letter, A4, A3, or Single Full-Page) without external server dependencies.
  - One-click **Copy to Clipboard**.

- 📚 **Local History & Gallery**
  - Saved captures are stored in **IndexedDB** on your computer.
  - Browse past screenshots, view thumbnails, and perform bulk downloads or deletions.

- 🔒 **Privacy-First by Architecture**
  - **100% Offline**: Makes zero network requests (`fetch`/`XHR`).
  - **No Accounts or Logins**: No subscriptions, telemetry, or external analytics.
  - **Local Storage**: All frames and screenshots stay entirely within your browser sandbox.

---

## 🖼️ Screenshots & Highlights

<div align="center">

| Built-in Visual Editor | Non-Destructive Cropping | Local History & Gallery |
| :---: | :---: | :---: |
| <img src="assets/editor-preview.png" width="380" /> | <img src="assets/crop-preview.png" width="380" /> | <img src="assets/history-preview.png" width="380" /> |
| *Annotations, text, arrows & blur redaction* | *Crop freely without losing original pixels* | *Search, view and manage past captures* |

</div>

---

## 🎯 Why open-screenshooter?

| Feature | open-screenshooter | Typical Screenshot Extensions |
|---|:---:|:---:|
| **Cost & Monetization** | **100% Free & Open-Source (MIT)** | Freemium, paid tiers, subscriptions |
| **Privacy & Security** | **100% Offline (Zero Network Requests)** | Cloud uploads, tracking & third-party analytics |
| **Account Required** | **None (Instant Use)** | Requires login / registration |
| **Full-Page Stitching** | **Smart Auto-Stitch with Fixed-Element Anti-Duplication** | Often duplicates floating headers or cuts off |
| **Built-in Editor** | **Full vector layer (rectangles, arrows, text, blur)** | Limited or locked behind paywalls |
| **Export Formats** | **PNG, JPEG, Paginated PDF, Clipboard** | Paywalled PDF / downscaled image quality |

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Context | Action |
|---|---|---|
| <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd> | Browser | Instant full-page screenshot of the active tab |
| <kbd>V</kbd> | Editor | Select & Move tool |
| <kbd>C</kbd> | Editor | Crop tool |
| <kbd>R</kbd> | Editor | Rectangle tool |
| <kbd>A</kbd> | Editor | Arrow tool |
| <kbd>T</kbd> | Editor | Text tool |
| <kbd>E</kbd> | Editor | Emoji tool |
| <kbd>B</kbd> | Editor | Redact / Blur tool |
| <kbd>Ctrl</kbd> / <kbd>Cmd</kbd> + <kbd>Z</kbd> | Editor | Undo |
| <kbd>Ctrl</kbd> / <kbd>Cmd</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd> | Editor | Redo |
| <kbd>Ctrl</kbd> / <kbd>Cmd</kbd> + <kbd>C</kbd> | Editor & Viewer | Copy image to clipboard |
| <kbd>+</kbd> / <kbd>−</kbd> | Editor & Viewer | Zoom in / Zoom out |

---

## 🚀 Installation

### Option 1: Chrome Web Store
> *Install directly from the [Chrome Web Store](https://chrome.google.com/webstore) (link coming soon).*

### Option 2: Install from Source (Developer Mode)

1. Download or clone this repository:
   ```bash
   git clone https://github.com/dilitS/open-screenshooter.git
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the `open-screenshooter` folder.
5. Pin the extension icon to your browser bar for one-click full-page screenshots!

---

## 🛡 Privacy Commitment

We believe utilities should be completely transparent and respect user privacy:
- 🚫 **No Tracking / Zero Telemetry**: We do not collect, log, or transmit any data.
- 🚫 **Zero External Network Requests**: 100% of processing and image stitching happens locally in your browser.
- 📁 **Your Data is Yours**: Screenshots and settings never leave your computer.

Read our complete [Privacy Policy](privacy-policy.md).

---

## 📄 License
 
Distributed under the **MIT License**. Free for personal, commercial, and open-source use. See [LICENSE](LICENSE) for details.