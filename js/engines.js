/* ==========================================================================
   FileFusion — Pure JS Document, Scanner, PDF, Office & Image Engines
   ========================================================================== */
(function (global) {
  "use strict";

  // Configure PDF.js worker if available
  function ensurePdfJsWorker() {
    if (global.pdfjsLib && global.pdfjsLib.GlobalWorkerOptions) {
      if (!global.pdfjsLib.GlobalWorkerOptions.workerSrc) {
        global.pdfjsLib.GlobalWorkerOptions.workerSrc =
          "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      }
    }
  }

  // ------------------------------------------------------------------------
  // 1. CRC32 & Pure-JS Store-ZIP Builder (powers .zip, .docx, .xlsx, .pptx)
  // ------------------------------------------------------------------------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function strToUint8(str) {
    return new TextEncoder().encode(str);
  }

  function createZipBlob(entries, mime = "application/zip") {
    // entries: [{ name: string, data: Uint8Array | string }]
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = strToUint8(entry.name);
      const dataBytes = typeof entry.data === "string" ? strToUint8(entry.data) : entry.data;
      const crc = crc32(dataBytes);

      const localHeader = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(localHeader);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // Store (no compression)
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      new Uint8Array(localHeader, 30).set(nameBytes);

      localParts.push(new Uint8Array(localHeader), dataBytes);

      const centralHeader = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(centralHeader);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(centralHeader, 46).set(nameBytes);

      centralParts.push(new Uint8Array(centralHeader));
      offset += 30 + nameBytes.length + dataBytes.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: mime });
  }

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ------------------------------------------------------------------------
  // 2. Real OOXML Builders (.docx, .xlsx, .pptx) + HTML Exporter
  // ------------------------------------------------------------------------
  function createDocxBlob(title, pagesTextArray) {
    const paragraphs = pagesTextArray.map((txt, idx) => {
      const safe = escapeXml(txt || `Page ${idx + 1}`);
      return `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Page ${idx + 1}</w:t></w:r></w:p>` +
             safe.split(/\r?\n/).map((line) => `<w:p><w:r><w:t xml:space="preserve">${line}</w:t></w:r></w:p>`).join("");
    }).join("");

    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>${escapeXml(title)}</w:t></w:r></w:p>
    ${paragraphs}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>
  </w:body>
</w:document>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    return createZipBlob([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rels },
      { name: "word/document.xml", data: docXml }
    ], "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }

  function createXlsxBlob(title, rows) {
    // rows: string[][]
    const rowXml = rows.map((cols, rIdx) => {
      const cells = cols.map((val, cIdx) => {
        const colLetter = String.fromCharCode(65 + (cIdx % 26));
        return `<c r="${colLetter}${rIdx + 1}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
      }).join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    }).join("");

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXml}</sheetData>
</worksheet>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${escapeXml(title.slice(0, 28) || "Sheet1")}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

    const wbRels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

    const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    return createZipBlob([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rels },
      { name: "xl/workbook.xml", data: workbookXml },
      { name: "xl/_rels/workbook.xml.rels", data: wbRels },
      { name: "xl/worksheets/sheet1.xml", data: sheetXml }
    ], "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }

  function createPptxBlob(title, slideTexts) {
    const entries = [];
    const slideIds = [];
    const presRels = [];
    const ctOverrides = [
      `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>`
    ];

    slideTexts.forEach((txt, i) => {
      const idx = i + 1;
      slideIds.push(`<p:sldId id="${255 + idx}" r:id="rId${idx}"/>`);
      presRels.push(`<Relationship Id="rId${idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${idx}.xml"/>`);
      ctOverrides.push(`<Override PartName="/ppt/slides/slide${idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);

      const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr/>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="SlideText"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="457200" y="457200"/><a:ext cx="8229600" cy="5486400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/>
        <a:p><a:r><a:rPr b="1" sz="2400"/><a:t>${escapeXml(title)} — Slide ${idx}</a:t></a:r></a:p>
        <a:p><a:r><a:rPr sz="1600"/><a:t>${escapeXml(txt || `Slide ${idx} content`)}</a:t></a:r></a:p>
      </p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:sld>`;
      entries.push({ name: `ppt/slides/slide${idx}.xml`, data: slideXml });
    });

    const presXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>${slideIds.join("")}</p:sldIdLst>
  <p:sldSz cx="9144000" cy="6858000"/>
</p:presentation>`;

    const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${ctOverrides.join("")}
</Types>`;

    entries.push(
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>` },
      { name: "ppt/presentation.xml", data: presXml },
      { name: "ppt/_rels/presentation.xml.rels", data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels.join("")}</Relationships>` }
    );

    return createZipBlob(entries, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  }

  function createHtmlDocBlob(title, canvases, extractedTexts) {
    const sections = canvases.map((c, idx) => {
      const dataUrl = c.toDataURL("image/jpeg", 0.88);
      const txt = extractedTexts && extractedTexts[idx] ? `<pre>${escapeXml(extractedTexts[idx])}</pre>` : "";
      return `<section class="page"><h3>Page ${idx + 1}</h3><img src="${dataUrl}" alt="Page ${idx + 1}"/>${txt}</section>`;
    }).join("\n");

    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><title>${escapeXml(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;margin:2rem auto;max-width:900px;padding:0 1rem}
.page{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:1rem;margin-bottom:1.5rem;box-shadow:0 2px 8px rgba(0,0,0,.05)}
img{max-width:100%;height:auto;border-radius:8px;display:block;margin:0 auto}pre{background:#f1f5f9;padding:.75rem;border-radius:8px;white-space:pre-wrap}</style>
</head><body><h1>${escapeXml(title)}</h1><p>Exported by FileFusion Document Studio</p>${sections}</body></html>`;
    return new Blob([html], { type: "text/html" });
  }

  // ------------------------------------------------------------------------
  // 3. Pure-JS Valid ISO PDF-1.4 Builder (Zero External Dependencies)
  // ------------------------------------------------------------------------
  function canvasToJpegBytes(canvas, quality = 0.88) {
    return new Promise((resolve) => {
      canvas.toBlob(async (blob) => {
        if (!blob) {
          resolve(new Uint8Array(0));
          return;
        }
        const buf = await blob.arrayBuffer();
        resolve(new Uint8Array(buf));
      }, "image/jpeg", quality);
    });
  }

  async function buildPdfFromCanvases(canvases, quality = 0.88, metadata = {}) {
    if (!canvases || canvases.length === 0) {
      throw new Error("No pages available to build PDF.");
    }
    const objects = []; // 1-indexed via objects.push(...)
    const addObj = (bodyBytesOrStr) => {
      objects.push(typeof bodyBytesOrStr === "string" ? strToUint8(bodyBytesOrStr) : bodyBytesOrStr);
      return objects.length;
    };

    const pageObjIds = [];
    const pagesContainerId = 2; // reserve 1=Catalog, 2=Pages
    objects.push(new Uint8Array(0)); // placeholder 1
    objects.push(new Uint8Array(0)); // placeholder 2

    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i];
      const w = Math.max(1, c.width);
      const h = Math.max(1, c.height);
      const jpgBytes = await canvasToJpegBytes(c, quality);

      // Fit proportionally onto standard PDF points (max width 595.28 A4 pt)
      const ptW = 595.28;
      const ptH = +(ptW * (h / w)).toFixed(2);

      const imgHeader = strToUint8(
        `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgBytes.length} >>\nstream\n`
      );
      const imgFooter = strToUint8(`\nendstream`);
      const imgCombined = new Uint8Array(imgHeader.length + jpgBytes.length + imgFooter.length);
      imgCombined.set(imgHeader, 0);
      imgCombined.set(jpgBytes, imgHeader.length);
      imgCombined.set(imgFooter, imgHeader.length + jpgBytes.length);
      const imgId = addObj(imgCombined);

      const contentStr = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im${i} Do\nQ\n`;
      const contentId = addObj(`<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream`);

      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesContainerId} 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageObjIds.push(pageId);
    }

    const infoId = addObj(
      `<< /Producer (FileFusion PureJS PDF Engine) /Title (${escapePdfText(metadata.title || "FileFusion Document")}) >>`
    );

    objects[0] = strToUint8(`<< /Type /Catalog /Pages ${pagesContainerId} 0 R >>`);
    objects[1] = strToUint8(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>`);

    const chunks = [strToUint8("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n")];
    const offsets = [0];
    let byteCursor = chunks[0].length;

    for (let i = 0; i < objects.length; i++) {
      offsets.push(byteCursor);
      const prefix = strToUint8(`${i + 1} 0 obj\n`);
      const suffix = strToUint8(`\nendobj\n`);
      chunks.push(prefix, objects[i], suffix);
      byteCursor += prefix.length + objects[i].length + suffix.length;
    }

    const xrefStart = byteCursor;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    chunks.push(strToUint8(xref));

    return new Blob(chunks, { type: "application/pdf" });
  }

  function escapePdfText(s) {
    return String(s || "").replace(/[()\\]/g, "\\$&");
  }

  // ------------------------------------------------------------------------
  // 4. Universal Input Loader -> Canvases + Extracted Text
  // ------------------------------------------------------------------------
  async function loadImageToCanvas(blobOrUrl) {
    const url = typeof blobOrUrl === "string" ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext("2d").drawImage(img, 0, 0);
      return c;
    } finally {
      if (typeof blobOrUrl !== "string") URL.revokeObjectURL(url);
    }
  }

  function renderTextToCanvases(text, title = "Document") {
    const lines = String(text || "").split(/\r?\n/);
    const linesPerPage = 38;
    const canvases = [];
    const total = Math.max(1, Math.ceil(lines.length / linesPerPage));

    for (let p = 0; p < total; p++) {
      const c = document.createElement("canvas");
      c.width = 840;
      c.height = 1188;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);

      ctx.fillStyle = "#1e293b";
      ctx.font = "bold 24px Segoe UI, sans-serif";
      ctx.fillText(title, 54, 64);
      ctx.strokeStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(54, 80);
      ctx.lineTo(786, 80);
      ctx.stroke();

      ctx.fillStyle = "#0f172a";
      ctx.font = "16px Consolas, monospace";
      const slice = lines.slice(p * linesPerPage, (p + 1) * linesPerPage);
      slice.forEach((line, idx) => {
        ctx.fillText(line.slice(0, 86), 54, 118 + idx * 26);
      });

      ctx.fillStyle = "#64748b";
      ctx.font = "13px Segoe UI, sans-serif";
      ctx.fillText(`FileFusion Rendered Page ${p + 1} / ${total}`, 54, 1146);
      canvases.push(c);
    }
    return canvases;
  }

  // Extract embedded JPEG streams from a PDF byte array as pure-JS offline fallback
  async function extractEmbeddedJpegsFromPdf(uint8) {
    const results = [];
    let i = 0;
    while (i < uint8.length - 4) {
      if (uint8[i] === 0xff && uint8[i + 1] === 0xd8 && uint8[i + 2] === 0xff) {
        let j = i + 3;
        while (j < uint8.length - 1) {
          if (uint8[j] === 0xff && uint8[j + 1] === 0xd9) {
            const jpgSlice = uint8.slice(i, j + 2);
            try {
              const c = await loadImageToCanvas(new Blob([jpgSlice], { type: "image/jpeg" }));
              results.push(c);
            } catch (_) {}
            i = j + 2;
            break;
          }
          j++;
        }
        if (j >= uint8.length - 1) break;
      } else {
        i++;
      }
    }
    return results;
  }

  // Extract readable strings from XML inside DOCX/XLSX/PPTX or HTML
  async function extractTextFromOfficeOrText(blob, ext) {
    if (["txt", "csv", "html", "htm", "md", "json", "xml"].includes(ext)) {
      const raw = await blob.text();
      if (ext === "html" || ext === "htm") {
        const doc = new DOMParser().parseFromString(raw, "text/html");
        return doc.body ? doc.body.innerText : raw.replace(/<[^>]+>/g, " ");
      }
      return raw;
    }
    // Lightweight ZIP central/local XML text scraper for .docx/.xlsx/.pptx
    const buf = new Uint8Array(await blob.arrayBuffer());
    const decoded = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    const matches = decoded.match(/<w:t[^>]*>([^<]+)<\/w:t>|<a:t>([^<]+)<\/a:t>|<t>([^<]+)<\/t>/g);
    if (matches && matches.length) {
      return matches.map((m) => m.replace(/<[^>]+>/g, "")).join("\n");
    }
    return `Imported ${ext.toUpperCase()} document (${blob.size} bytes).\nPrepared inside FileFusion Studio.`;
  }

  async function loadAnyFileToPages(fileObj) {
    // fileObj: { name, blob / bytes, mime }
    const name = fileObj.name || "document";
    const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
    const blob = fileObj.blob || new Blob([fileObj.bytes], { type: fileObj.mime || "application/octet-stream" });

    if (fileObj.mime?.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "avif", "gif", "bmp"].includes(ext)) {
      const c = await loadImageToCanvas(blob);
      return {
        canvases: [c],
        texts: [`[Image Page: ${name} (${c.width}x${c.height})]`],
        rawBytes: new Uint8Array(await blob.arrayBuffer()),
        isPdf: false
      };
    }

    if (fileObj.mime === "application/pdf" || ext === "pdf") {
      const rawBytes = new Uint8Array(await blob.arrayBuffer());
      ensurePdfJsWorker();
      if (global.pdfjsLib) {
        try {
          const doc = await global.pdfjsLib.getDocument({ data: rawBytes.slice() }).promise;
          const canvases = [];
          const texts = [];
          for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            const vp = page.getViewport({ scale: 1.45 });
            const c = document.createElement("canvas");
            c.width = Math.round(vp.width);
            c.height = Math.round(vp.height);
            await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
            canvases.push(c);
            const tc = await page.getTextContent();
            texts.push(tc.items.map((it) => it.str).join(" "));
          }
          return { canvases, texts, rawBytes, isPdf: true };
        } catch (_) {
          // fall through to pure-JS PDF extractor
        }
      }

      // Pure-JS Offline PDF Fallback
      const embedded = await extractEmbeddedJpegsFromPdf(rawBytes);
      if (embedded.length > 0) {
        return {
          canvases: embedded,
          texts: embedded.map((_, i) => `[PDF Page ${i + 1} extracted offline]`),
          rawBytes,
          isPdf: true
        };
      }
      const rawStr = new TextDecoder("latin1").decode(rawBytes);
      const textOps = (rawStr.match(/\(([^()]{2,120})\)\s*Tj/g) || [])
        .map((m) => m.replace(/^\(|\)\s*Tj$/g, ""))
        .join("\n");
      const fallbackCanvases = renderTextToCanvases(
        textOps || `PDF Document: ${name}\nSize: ${rawBytes.length} bytes\nRendered via FileFusion Offline Engine.`,
        name
      );
      return { canvases: fallbackCanvases, texts: [textOps || name], rawBytes, isPdf: true };
    }

    // Office / HTML / Text / CSV
    const text = await extractTextFromOfficeOrText(blob, ext);
    const canvases = renderTextToCanvases(text, name);
    return {
      canvases,
      texts: canvases.map((_, idx) => (idx === 0 ? text : "")),
      rawBytes: new Uint8Array(await blob.arrayBuffer()),
      isPdf: false
    };
  }

  // ------------------------------------------------------------------------
  // 5. Custom Page Range Parser
  // ------------------------------------------------------------------------
  function parsePageRange(rangeStr, totalPages) {
    if (!rangeStr || !rangeStr.trim() || rangeStr.trim().toLowerCase() === "all") {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const clean = rangeStr.trim().toLowerCase();
    if (clean === "odd") {
      return Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p % 2 === 1);
    }
    if (clean === "even") {
      return Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p % 2 === 0);
    }

    const pages = [];
    const seen = new Set();
    for (const part of rangeStr.split(",")) {
      const token = part.trim();
      if (!token) continue;
      if (token.includes("-")) {
        const [aRaw, bRaw] = token.split("-").map((x) => parseInt(x.trim(), 10));
        if (!Number.isNaN(aRaw) && !Number.isNaN(bRaw)) {
          const step = aRaw <= bRaw ? 1 : -1;
          for (let p = aRaw; step > 0 ? p <= bRaw : p >= bRaw; p += step) {
            if (p >= 1 && p <= totalPages && !seen.has(p)) {
              seen.add(p);
              pages.push(p);
            }
          }
        }
      } else {
        const num = parseInt(token, 10);
        if (!Number.isNaN(num) && num >= 1 && num <= totalPages && !seen.has(num)) {
          seen.add(num);
          pages.push(num);
        }
      }
    }
    return pages.length ? pages : Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  // ------------------------------------------------------------------------
  // 6. 4-Corner Perspective Warp (Homography) & Scanner Filters
  // ------------------------------------------------------------------------
  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(M[k][i]) > Math.abs(M[maxRow][i])) maxRow = k;
      }
      [M[i], M[maxRow]] = [M[maxRow], M[i]];
      const pivot = M[i][i] || 1e-10;
      for (let j = i; j <= n; j++) M[i][j] /= pivot;
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const factor = M[k][i];
        for (let j = i; j <= n; j++) M[k][j] -= factor * M[i][j];
      }
    }
    return M.map((row) => row[n]);
  }

  function computeHomography(dstPts, srcPts) {
    // Maps destination (rect) -> source (4 dragged corners)
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const x = dstPts[i].x;
      const y = dstPts[i].y;
      const u = srcPts[i].x;
      const v = srcPts[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      b.push(v);
    }
    const h = solveLinearSystem(A, b);
    return [...h, 1];
  }

  function perspectiveWarp(srcCanvas, corners) {
    // corners: [TL, TR, BR, BL] in source canvas pixel coordinates
    const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const outW = Math.max(120, Math.round(Math.max(dist(corners[0], corners[1]), dist(corners[3], corners[2]))));
    const outH = Math.max(120, Math.round(Math.max(dist(corners[0], corners[3]), dist(corners[1], corners[2]))));

    // Cap dimensions for snappy mobile performance
    const scaleCap = Math.min(1, 1400 / Math.max(outW, outH));
    const W = Math.round(outW * scaleCap);
    const H = Math.round(outH * scaleCap);

    const dstPts = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H }
    ];
    const Hmat = computeHomography(dstPts, corners);

    const srcCtx = srcCanvas.getContext("2d");
    const srcData = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
    const sd = srcData.data;
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;

    const outCanvas = document.createElement("canvas");
    outCanvas.width = W;
    outCanvas.height = H;
    const outCtx = outCanvas.getContext("2d");
    const outImg = outCtx.createImageData(W, H);
    const od = outImg.data;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const denom = Hmat[6] * x + Hmat[7] * y + 1;
        const sx = (Hmat[0] * x + Hmat[1] * y + Hmat[2]) / denom;
        const sy = (Hmat[3] * x + Hmat[4] * y + Hmat[5]) / denom;
        const ix = Math.floor(sx);
        const iy = Math.floor(sy);
        const outIdx = (y * W + x) * 4;
        if (ix >= 0 && ix < sw - 1 && iy >= 0 && iy < sh - 1) {
          const fx = sx - ix;
          const fy = sy - iy;
          const i00 = (iy * sw + ix) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + sw * 4;
          const i11 = i01 + 4;
          for (let ch = 0; ch < 3; ch++) {
            const v0 = sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx;
            const v1 = sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx;
            od[outIdx + ch] = Math.round(v0 * (1 - fy) + v1 * fy);
          }
          od[outIdx + 3] = 255;
        } else {
          od[outIdx] = 255;
          od[outIdx + 1] = 255;
          od[outIdx + 2] = 255;
          od[outIdx + 3] = 255;
        }
      }
    }
    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  function applyScannerFilter(srcCanvas, filterName = "original", brightness = 0, contrast = 0) {
    const c = document.createElement("canvas");
    c.width = srcCanvas.width;
    c.height = srcCanvas.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(srcCanvas, 0, 0);

    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const cFactor = (259 * (contrast + 255)) / (255 * (259 - contrast));
    const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      r = clamp(cFactor * (r - 128) + 128 + brightness);
      g = clamp(cFactor * (g - 128) + 128 + brightness);
      b = clamp(cFactor * (b - 128) + 128 + brightness);

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (filterName === "gray") {
        r = g = b = lum;
      } else if (filterName === "bw") {
        const val = lum > 142 ? 255 : lum < 92 ? 15 : (lum - 92) * 4.8;
        r = g = b = clamp(val);
      } else if (filterName === "magic") {
        // Lift paper whites & deepen ink saturation
        const lift = lum > 165 ? 24 : -10;
        r = clamp((r - lum) * 1.25 + lum + lift);
        g = clamp((g - lum) * 1.25 + lum + lift);
        b = clamp((b - lum) * 1.25 + lum + lift);
      } else if (filterName === "whiteboard") {
        if (lum > 155) {
          r = g = b = 252;
        } else {
          r = clamp(r * 0.85);
          g = clamp(g * 0.85);
          b = clamp(b * 0.85);
        }
      }

      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function rotateCanvas(srcCanvas, deg) {
    const rad = ((deg % 360) + 360) % 360;
    const out = document.createElement("canvas");
    if (rad === 90 || rad === 270) {
      out.width = srcCanvas.height;
      out.height = srcCanvas.width;
    } else {
      out.width = srcCanvas.width;
      out.height = srcCanvas.height;
    }
    const ctx = out.getContext("2d");
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((rad * Math.PI) / 180);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    return out;
  }

  function cropCanvasRect(srcCanvas, nx, ny, nw, nh) {
    // normalized 0..1 coordinates
    const sx = Math.max(0, Math.round(nx * srcCanvas.width));
    const sy = Math.max(0, Math.round(ny * srcCanvas.height));
    const sw = Math.max(20, Math.round(nw * srcCanvas.width));
    const sh = Math.max(20, Math.round(nh * srcCanvas.height));
    const out = document.createElement("canvas");
    out.width = sw;
    out.height = sh;
    out.getContext("2d").drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return out;
  }

  // ------------------------------------------------------------------------
  // 7. Target-Size Compression Autopilot (Exact KB/MB Binary Search)
  // ------------------------------------------------------------------------
  function scaleCanvas(c, scale) {
    if (scale >= 0.99) return c;
    const out = document.createElement("canvas");
    out.width = Math.max(60, Math.round(c.width * scale));
    out.height = Math.max(60, Math.round(c.height * scale));
    out.getContext("2d").drawImage(c, 0, 0, out.width, out.height);
    return out;
  }

  async function encodeCanvasBlob(canvas, format, quality) {
    const mimeMap = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      avif: "image/avif"
    };
    const targetMime = mimeMap[format] || "image/jpeg";
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve({ blob, actualMime: blob.type || targetMime });
        } else {
          // Fallback to JPEG/PNG if browser lacks AVIF encoder
          canvas.toBlob((fb) => resolve({ blob: fb, actualMime: "image/webp" }), "image/webp", quality);
        }
      }, targetMime, quality);
    });
  }

  async function compressToTargetSize(canvases, targetKB, outputKind = "pdf") {
    const targetBytes = Math.max(12 * 1024, targetKB * 1024);
    let lowQ = 0.14;
    let highQ = 0.94;
    let bestResult = null;
    let scale = 1.0;

    for (let pass = 1; pass <= 7; pass++) {
      const midQ = +((lowQ + highQ) / 2).toFixed(2);
      const scaled = canvases.map((c) => scaleCanvas(c, scale));
      let blob;
      if (outputKind === "pdf") {
        blob = await buildPdfFromCanvases(scaled, midQ, { title: "Compressed PDF" });
      } else {
        const res = await encodeCanvasBlob(scaled[0], outputKind, midQ);
        blob = res.blob;
      }

      if (!bestResult || Math.abs(blob.size - targetBytes) < Math.abs(bestResult.blob.size - targetBytes)) {
        bestResult = { blob, quality: midQ, scale, passes: pass };
      }
      if (blob.size <= targetBytes && blob.size >= targetBytes * 0.82) {
        bestResult = { blob, quality: midQ, scale, passes: pass };
        break;
      }
      if (blob.size > targetBytes) {
        highQ = midQ - 0.02;
        if (highQ < 0.22 && scale > 0.45) {
          scale = +(scale * 0.78).toFixed(2);
          lowQ = 0.25;
          highQ = 0.85;
        }
      } else {
        lowQ = midQ + 0.02;
      }
    }
    return bestResult;
  }

  // ------------------------------------------------------------------------
  // 8. Visual Pixel Diff for Side-by-Side Compare
  // ------------------------------------------------------------------------
  function computeCanvasDiff(canvasA, canvasB, diffOutCanvas) {
    const W = Math.min(820, Math.max(canvasA.width, canvasB.width));
    const H = Math.min(960, Math.max(canvasA.height, canvasB.height));

    const norm = (src) => {
      const t = document.createElement("canvas");
      t.width = W;
      t.height = H;
      const ctx = t.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(src, 0, 0, W, H);
      return ctx.getImageData(0, 0, W, H).data;
    };

    const a = norm(canvasA);
    const b = norm(canvasB);
    diffOutCanvas.width = W;
    diffOutCanvas.height = H;
    const dCtx = diffOutCanvas.getContext("2d");
    const out = dCtx.createImageData(W, H);
    const od = out.data;

    let diffCount = 0;
    const total = W * H;

    for (let i = 0; i < a.length; i += 4) {
      const delta = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (delta > 48) {
        diffCount++;
        // Highlight differences in vivid crimson/magenta
        od[i] = 239;
        od[i + 1] = 45;
        od[i + 2] = 86;
        od[i + 3] = 255;
      } else {
        // Muted grayscale background context
        const g = Math.round((a[i] + a[i + 1] + a[i + 2]) / 3);
        od[i] = Math.min(255, g + 30);
        od[i + 1] = Math.min(255, g + 30);
        od[i + 2] = Math.min(255, g + 30);
        od[i + 3] = 255;
      }
    }
    dCtx.putImageData(out, 0, 0);
    const similarityPct = Math.max(0, +(100 - (diffCount / total) * 100).toFixed(1));
    return { similarityPct, changedPixels: diffCount, totalPixels: total };
  }

  // ------------------------------------------------------------------------
  // 9. Deterministic Share Pass QR Matrix Renderer
  // ------------------------------------------------------------------------
  function drawShareQrMatrix(canvas, seedText) {
    const size = 21;
    const cell = Math.floor(canvas.width / size);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const drawFinder = (ox, oy) => {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const border = x === 0 || x === 6 || y === 0 || y === 6;
          const inner = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          if (border || inner) {
            ctx.fillStyle = "#0f172a";
            ctx.fillRect((ox + x) * cell, (oy + y) * cell, cell, cell);
          }
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(size - 7, 0);
    drawFinder(0, size - 7);

    let hash = 2166136261;
    for (let i = 0; i < seedText.length; i++) {
      hash ^= seedText.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const inFinder =
          (x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8);
        if (inFinder) continue;
        hash ^= (x * 31 + y * 17);
        hash = Math.imul(hash, 0x45d9f3b);
        if ((hash >>> 0) % 2 === 0) {
          ctx.fillStyle = "#0f172a";
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    }
  }

  global.FileFusionEngines = {
    createZipBlob,
    createDocxBlob,
    createXlsxBlob,
    createPptxBlob,
    createHtmlDocBlob,
    buildPdfFromCanvases,
    loadAnyFileToPages,
    loadImageToCanvas,
    renderTextToCanvases,
    parsePageRange,
    perspectiveWarp,
    applyScannerFilter,
    rotateCanvas,
    cropCanvasRect,
    encodeCanvasBlob,
    compressToTargetSize,
    computeCanvasDiff,
    drawShareQrMatrix
  };
})(window);
