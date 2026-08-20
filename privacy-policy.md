# Privacy Policy — open-screenshooter

**Last updated:** 2026-08-18

## Summary

open-screenshooter collects **no data**, transmits **nothing** over the network, and stores screenshots **only on your device**. There is no advertising, no analytics, and no monetization.

## Data collection

- **No account, no sign-in.** We do not create or request any account.
- **No network requests.** The extension makes zero `fetch` / `XMLHttpRequest` calls (v1).
- **No analytics.** No usage telemetry, no error reporting to third parties.
- **No data shared.** Nothing is sent to any server, ever.

## Data storage

All data stays on your machine:

| Data | Where | When |
|---|---|---|
| Screenshot frames (during capture) | IndexedDB (`osdb`) | temporary, deleted immediately after stitching |
| Active session pointer | `chrome.storage.session` | temporary, cleared when capture finishes or browser closes |
| Saved screenshots & history | IndexedDB (`osdb`) | until you delete them |
| Settings | `chrome.storage.local` | until you change or reset them |
| Exported files | your local disk | only when you choose to export |

`chrome.storage.session` holds only the active session identifier and is cleared on browser close. IndexedDB stores temporary frames during capture and your saved screenshot library until you remove items or uninstall the extension.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | Temporary access to the active tab to capture its visible screen. Never stored. |
| `scripting` | Injects the capture pipeline into the page (user gesture only). |
| `storage` | Saves your settings and temporary capture frames locally. |
| `downloads` *(optional)* | Saves exported files to disk — requested only when you use the export feature. |

## Children

This extension is not directed at children under 13.

## Changes

If this policy changes, the new version will be published at the same public URL and the "Last updated" date above will be updated.

## Contact

This is a solo open-source project. Questions can be filed as issues on the public repository.