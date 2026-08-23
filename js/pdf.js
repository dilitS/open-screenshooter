// open-screenshooter — PDF export (Stage 2)
// Dependency-free PDF writer. The screenshot is embedded as JPEG (DCTDecode),
// paginated for "full" mode. composePdf() is a pure serializer (no DOM/chrome)
// so it is unit-testable in Node; exportPdf() builds the page list from a canvas.

const PAGE_SIZES = {
  letter: [612, 792],
  a4: [595, 842],
  a3: [842, 1191],
};

const FULL_BAND_PT = 1191;

// page = {
//   jpeg: Uint8Array, jpegW, jpegH,
//   mediaW, mediaH,            // page MediaBox
//   drawW, drawH, drawX, drawY // image placement (cm matrix)
// }
export function composePdf(pages) {
  if (!pages.length) throw new Error("composePdf: no pages");
  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let total = 0;

  const writeBytes = (b) => {
    chunks.push(b);
    total += b.length;
  };
  const writeStr = (s) => writeBytes(enc.encode(s));
  const header = (id) => {
    offsets[id] = total;
    writeStr(`${id} 0 obj\n`);
  };

  writeStr("%PDF-1.4\n");

  // 1: Catalog, 2: Pages. Page/image/content objects follow sequentially.
  header(1);
  writeStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  const pageIds = [];
  let nextId = 3;
  for (let i = 0; i < pages.length; i++) {
    const pageId = nextId++;
    const imgId = nextId++;
    const contentId = nextId++;
    pageIds.push({ pageId, imgId, contentId });
  }

  header(2);
  const kids = pageIds.map((p) => `${p.pageId} 0 R`).join(" ");
  writeStr(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`);

  pageIds.forEach((p, i) => {
    const page = pages[i];

    header(p.pageId);
    writeStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.mediaW} ${page.mediaH}] ` +
        `/Resources << /XObject << /Im${i} ${p.imgId} 0 R >> >> /Contents ${p.contentId} 0 R >>\nendobj\n`
    );

    header(p.imgId);
    writeStr(
      `<< /Type /XObject /Subtype /Image /Width ${page.jpegW} /Height ${page.jpegH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`
    );
    writeBytes(page.jpeg);
    writeStr("\nendstream\nendobj\n");

    const content = `q ${page.drawW} 0 0 ${page.drawH} ${page.drawX} ${page.drawY} cm /Im${i} Do Q\n`;
    header(p.contentId);
    writeStr(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
  });

  const xrefOffset = total;
  const size = nextId;
  writeStr(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let id = 1; id < size; id++) {
    const off = offsets[id] || 0;
    writeStr(`${String(off).padStart(10, "0")} 00000 n \n`);
  }
  writeStr(
    `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function dataUrlToBytes(dataUrl) {
  const comma = dataUrl.indexOf(",");
  const b64 = dataUrl.slice(comma + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function canvasToJpeg(canvas, quality) {
  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (blob) {
      const buffer = await blob.arrayBuffer();
      return new Uint8Array(buffer);
    }
  }
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return dataUrlToBytes(dataUrl);
}

function sliceCanvas(canvas, sx, sy, sw, sh) {
  const tmp = document.createElement("canvas");
  tmp.width = sw;
  tmp.height = sh;
  tmp.getContext("2d").drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return tmp;
}

function containFit(imgW, imgH, pageW, pageH) {
  const scale = Math.min(pageW / imgW, pageH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  return {
    drawW,
    drawH,
    drawX: (pageW - drawW) / 2,
    drawY: (pageH - drawH) / 2,
  };
}

// canvas → PDF bytes (Uint8Array). quality is 0-100, pageSize one of PAGE_SIZES + "full".
export async function exportPdf(canvas, opts = {}) {
  const pageSize = opts.pageSize || "letter";
  const quality = (opts.quality ?? 92) / 100;
  const imgW = canvas.width;
  const imgH = canvas.height;

  if (pageSize === "full") {
    const pages = [];
    for (let y = 0; y < imgH; y += FULL_BAND_PT) {
      const h = Math.min(FULL_BAND_PT, imgH - y);
      const band = sliceCanvas(canvas, 0, y, imgW, h);
      const jpeg = await canvasToJpeg(band, quality);
      const mediaW = Math.round(imgW * 72 / 96);
      const mediaH = Math.round(h * 72 / 96);
      pages.push({
        jpeg,
        jpegW: imgW,
        jpegH: h,
        mediaW,
        mediaH,
        drawW: mediaW,
        drawH: mediaH,
        drawX: 0,
        drawY: 0,
      });
    }
    return composePdf(pages);
  }

  const [pageW, pageH] = PAGE_SIZES[pageSize] || PAGE_SIZES.letter;
  const jpeg = await canvasToJpeg(canvas, quality);
  const fit = containFit(imgW, imgH, pageW, pageH);
  return composePdf([
    {
      jpeg,
      jpegW: imgW,
      jpegH: imgH,
      mediaW: pageW,
      mediaH: pageH,
      ...fit,
    },
  ]);
}