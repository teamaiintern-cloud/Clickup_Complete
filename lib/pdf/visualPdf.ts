// Zero-dependency PDF 1.4 generator that embeds a real JPEG raster XObject (/Subtype /Image /Filter /DCTDecode).
// Used by Whiteboard Studio PDF export and Gantt Schedule visual PDF export.

function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  return merged;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pdfEscape(text: string): string {
  return text.replace(/[\\()]/g, (m) => `\\${m}`).replace(/[^\x20-\x7e]/g, " ");
}

/**
 * Wraps raw JPEG bytes into a valid, spec-compliant PDF 1.4 document with an embedded Image XObject.
 * Fits the image into a Landscape Letter page (792 x 612 pt) with clean margins.
 */
export function jpegBytesToPdf(
  jpegBytes: Uint8Array,
  imgWidth: number,
  imgHeight: number,
  title = "Visual Export"
): Uint8Array {
  const pageW = 792;
  const pageH = 612;
  const margin = 24;
  const safeW = Math.max(1, Math.round(imgWidth));
  const safeH = Math.max(1, Math.round(imgHeight));

  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - 18;
  const scale = Math.min(availW / safeW, availH / safeH);
  const drawW = Math.max(1, Number((safeW * scale).toFixed(2)));
  const drawH = Math.max(1, Number((safeH * scale).toFixed(2)));
  const drawX = Number(((pageW - drawW) / 2).toFixed(2));
  const drawY = Number(((pageH - 18 - drawH) / 2).toFixed(2));

  const header = asciiBytes("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  const obj1 = asciiBytes("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  const obj2 = asciiBytes("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  const obj3 = asciiBytes(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  const imgDict = asciiBytes(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${safeW} /Height ${safeH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  const imgEnd = asciiBytes("\nendstream\nendobj\n");
  const obj4 = concatBytes([imgDict, jpegBytes, imgEnd]);

  const contentStream = [
    "q",
    "1 1 1 rg",
    `0 0 ${pageW} ${pageH} re f`,
    "0.2 0.2 0.25 rg",
    "BT /F1 10 Tf 24 594 Td",
    `(${pdfEscape(title)}) Tj ET`,
    `${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm`,
    "/Im0 Do",
    "Q",
  ].join("\n");
  const contentBytes = asciiBytes(contentStream);
  const obj5 = concatBytes([
    asciiBytes(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`),
    contentBytes,
    asciiBytes("\nendstream\nendobj\n"),
  ]);

  const obj6 = asciiBytes(
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
  );

  const objects = [obj1, obj2, obj3, obj4, obj5, obj6];
  const offsets: number[] = [];
  let cursor = header.length;
  for (const obj of objects) {
    offsets.push(cursor);
    cursor += obj.length;
  }

  const xrefOffset = cursor;
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n`,
    "0000000000 65535 f \n",
    ...offsets.map((off) => `${String(off).padStart(10, "0")} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ];

  return concatBytes([header, ...objects, asciiBytes(xrefLines.join(""))]);
}

/**
 * Converts an HTMLCanvasElement directly into a visual PDF containing the rendered canvas as a JPEG XObject.
 */
export function canvasToVisualPdf(canvas: HTMLCanvasElement, title = "Visual Export"): Uint8Array {
  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const base64 = dataUrl.split(",")[1] || "";
  const jpegBytes = decodeBase64ToBytes(base64);
  return jpegBytesToPdf(jpegBytes, canvas.width || 1200, canvas.height || 800, title);
}
