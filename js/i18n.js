// open-screenshooter — i18n helper
// chrome.i18n.getMessage wrapper. Falls back to embedded English messages when
// chrome.i18n is not available or a key is missing.

const FALLBACK_MESSAGES = {
  extension_name: "open-screenshooter",
  extension_description: "Full-page screenshots with a built-in editor. Free, open source, private.",
  action_capture: "Capture full page",
  popup_tagline: "Full-page screenshot, ready in a moment.",
  popup_hint: "Alt+Shift+P works without opening this popup.",
  editor_back: "Back",
  editor_download: "Export",
  editor_save: "Save to history",
  edit_open: "Edit",
  editor_properties: "Properties",
  editor_hint: "Select an object or pick a tool.",
  editor_edited: "Edited",
  editor_select: "Select",
  editor_crop: "Crop",
  editor_rect: "Rectangle",
  editor_arrow: "Arrow",
  editor_text: "Text",
  editor_emoji: "Emoji",
  editor_blur: "Redact / Blur",
  editor_undo: "Undo",
  editor_redo: "Redo",
  action_copy: "Copy to clipboard (Ctrl+C)",
  tool_select: "Select (V)",
  tool_crop: "Crop (C)",
  tool_rect: "Rectangle (R)",
  tool_arrow: "Arrow (A)",
  tool_text: "Text (T)",
  tool_emoji: "Emoji (E)",
  tool_blur: "Redact / Blur (B)",
  tool_undo: "Undo (Ctrl+Z)",
  tool_redo: "Redo (Ctrl+Shift+Z)",
  theme_system: "Auto",
  theme_light: "Light",
  theme_dark: "Dark",
  theme_toggle: "Toggle theme",
  field_color: "Color",
  field_stroke: "Stroke",
  field_opacity: "Opacity",
  field_fill: "Fill",
  field_fill_opacity: "Fill opacity",
  field_arrow_head: "Arrow head",
  field_size: "Size",
  field_font: "Font",
  field_weight: "Weight",
  field_background: "Background",
  field_blur_mode: "Mode",
  field_blur_intensity: "Intensity",
  mode_blur: "Blur",
  mode_pixelate: "Pixelate",
  status_ready: "Ready to edit",
  status_saved: "Saved to library",
  status_copied: "Copied image to clipboard.",
  status_copy_error: "Failed to copy: $1.",
  status_save_error: "Save failed: $1.",
  status_downloaded: "Exported as $1",
  status_downloaded_files: "Exported as $1 ($2 files)",
  status_export_error: "Export failed: $1.",
  status_no_id: "No screenshot specified.",
  status_not_found: "Screenshot not found.",
  status_load_error: "Failed to load screenshot.",
  status_load_failed: "Failed to load: $1.",
  editor_zoom_out: "Zoom out (−)",
  editor_zoom_in: "Zoom in (+)",
  editor_fit: "Fit to screen",
  editor_zoom_level: "Zoom level",
  history_title: "History",
  options_title: "Settings",
  options_delay_label: "Delay before capture",
  options_delay_hint: "ms — wait for animations/fonts to settle",
  options_hide_scrollbars: "Hide scrollbars",
  options_hide_scrollbars_hint: "Hide page scrollbars while capturing",
  options_format: "Default format",
  options_format_hint: "Used when downloading / auto-downloading",
  options_quality: "JPEG quality",
  options_quality_hint: "0–100 (higher = better)",
  options_pdf_size: "PDF page size",
  options_pdf_size_hint: "letter / a4 / a3 / full (paginated)",
  options_auto_download: "Auto-download",
  options_auto_download_hint: "Download after each capture",
  capture_stitching: "Stitching your screenshot…",
  capture_clear_all: "Clear all",
  capture_close: "Close",
  capture_history_empty: "No saved screenshots yet.",
};

export function t(key, substitutions) {
  let msg = "";
  try {
    msg = chrome?.i18n?.getMessage?.(key, substitutions);
  } catch {
    msg = "";
  }
  if (msg) return msg;

  let fallback = FALLBACK_MESSAGES[key];
  if (!fallback) return key;

  if (substitutions != null) {
    const subs = Array.isArray(substitutions) ? substitutions : [substitutions];
    subs.forEach((sub, i) => {
      fallback = fallback.replace(new RegExp(`\\$${i + 1}`, "g"), String(sub));
    });
  }
  return fallback;
}