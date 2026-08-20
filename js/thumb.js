// open-screenshooter — thumbnail helper (Stage 4)
// Pure size math (testable) + DOM image downscaling so the history list never
// holds a full-resolution dataURL in the DOM (memory-leak guard from docs/03).

export function thumbnailSize(w, h, max = 240) {
  if (!w || !h) return { w: 0, h: 0 };
  const longest = Math.max(w, h);
  if (longest <= max) return { w, h };
  const factor = max / longest;
  return {
    w: Math.max(1, Math.round(w * factor)),
    h: Math.max(1, Math.round(h * factor)),
  };
}

export function makeThumbnail(dataUrl, max = 240) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { w, h } = thumbnailSize(img.naturalWidth, img.naturalHeight, max);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => resolve("");
    img.src = dataUrl;
  });
}
