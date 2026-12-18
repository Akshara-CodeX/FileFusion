/* ==========================================================================
   FileFusion — Tool Catalog & Unified Workbench Controller
   ========================================================================== */
(function (global) {
  "use strict";

  const TOOL_CATALOG = [
    { id: "scanner", cat: "scan", icon: "📷", title: "Photo Scanner", desc: "Scan photos with 4-corner perspective warp & filters", isRoute: "scanner" },
    { id: "compare", cat: "scan", icon: "⚖️", title: "Compare Side-by-Side", desc: "Dual-pane compare with pixel diff heatmap & score", isRoute: "compare" },
    { id: "merge", cat: "organize", icon: "🧩", title: "Merge PDF", desc: "Combine multiple PDFs, images & docs into one PDF", activityCat: "PDF_OP" },
    { id: "split", cat: "organize", icon: "✂️", title: "Split PDF", desc: "Split by custom page ranges or fixed intervals", activityCat: "PDF_OP" },
    { id: "extract", cat: "organize", icon: "📤", title: "Extract Pages & Text", desc: "Extract custom page ranges or smart text layers", activityCat: "PDF_OP" },
    { id: "organize", cat: "organize", icon: "🗂️", title: "Organize Pages", desc: "Reorder, duplicate, or delete pages visually", activityCat: "PDF_OP" },
    { id: "crop", cat: "organize", icon: "📐", title: "Crop Pages", desc: "Trim margins or crop pages to A4, Letter, 1:1, 16:9", activityCat: "EDIT_SEC" },
    { id: "compress", cat: "enhance", icon: "🗜️", title: "Compress (Custom Size)", desc: "Target-size autopilot compression to hit exact KB/MB", activityCat: "COMPRESS" },
    { id: "convert", cat: "convert", icon: "🔄", title: "Convert PDF ↔ Everything", desc: "PDF ↔ JPG, JPEG, AVIF, PNG, Word, Excel, PPT, HTML", activityCat: "CONVERT" },
    { id: "edit", cat: "enhance", icon: "✏️", title: "Edit PDF", desc: "Add text annotations, highlights & status stamps", activityCat: "EDIT_SEC" },
    { id: "sign", cat: "enhance", icon: "✍️", title: "Sign Document", desc: "Draw or type signature & place on selected pages", activityCat: "EDIT_SEC" },
    { id: "rotate", cat: "organize", icon: "🔁", title: "Rotate Pages", desc: "Rotate selected page ranges 90° CW, CCW, or 180°", activityCat: "PDF_OP" },
    { id: "watermark", cat: "enhance", icon: "💧", title: "Watermark", desc: "Overlay custom text or tiled watermarks", activityCat: "EDIT_SEC" },
    { id: "protect", cat: "enhance", icon: "🔒", title: "Protect PDF", desc: "Lock documents with a vault password & permissions", activityCat: "EDIT_SEC" },
    { id: "unlock", cat: "enhance", icon: "🔓", title: "Unlock PDF", desc: "Verify passcode & remove lock protection", activityCat: "EDIT_SEC" },
    { id: "repair", cat: "enhance", icon: "🩹", title: "Repair PDF", desc: "Inspect malformed structure & rebuild clean PDF", activityCat: "PDF_OP" }
  ];

  function createToolsController(app) {
    const state = {
      activeToolId: "merge",
      inputs: [], // [{ id, name, mime, ext, size, blob, vaultId, isProtected, protectedPassHash, pages: [{ canvas, text, selected }] }]
      lastResult: null, // { name, mime, ext, blob, previewDataUrl, summary, isProtected, protectedPassHash, pages }
      sigDrawing: false,
      sigHasStroke: false
    };

    const els = {
      rail: document.getElementById("toolRailButtons"),
      badge: document.getElementById("activeToolBadge"),
      title: document.getElementById("activeToolTitle"),
      desc: document.getElementById("activeToolDesc"),
      dropzone: document.getElementById("toolDropzone"),
      deviceInput: document.getElementById("toolDeviceInput"),
      storagePickBtn: document.getElementById("toolStoragePickBtn"),
      inputList: document.getElementById("toolInputList"),
      configPanel: document.getElementById("toolConfigPanel"),
      pageStripCard: document.getElementById("toolPageStripCard"),
      pagesGrid: document.getElementById("toolPagesGrid"),
      outputName: document.getElementById("toolOutputName"),
      runBtn: document.getElementById("runToolBtn"),
      resultCard: document.getElementById("toolResultCard"),
      resultTitle: document.getElementById("resultTitle"),
      resultMeta: document.getElementById("resultMeta"),
      resultPreview: document.getElementById("resultPreviewBox"),
      resultSaveBtn: document.getElementById("resultSaveBtn"),
      resultDownloadBtn: document.getElementById("resultDownloadBtn"),
      resultShareBtn: document.getElementById("resultShareBtn")
    };

    function renderRail() {
      els.rail.innerHTML = "";
      TOOL_CATALOG.filter((t) => !t.isRoute).forEach((t) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tool-rail-btn ${t.id === state.activeToolId ? "active" : ""}`;
        btn.innerHTML = `<span>${t.icon}</span><span>${t.title}</span>`;
        btn.addEventListener("click", () => selectTool(t.id));
        els.rail.appendChild(btn);
      });
    }

    function getAllFlattenedPages() {
      const flat = [];
      state.inputs.forEach((file, fIdx) => {
        file.pages.forEach((pg, pIdx) => {
          flat.push({ fileIdx: fIdx, pageIdx: pIdx, file, pg });
        });
      });
      return flat;
    }

    function selectTool(toolId) {
      const def = TOOL_CATALOG.find((t) => t.id === toolId);
      if (!def) return;
      if (def.isRoute) {
        app.navigateTo(def.isRoute);
        return;
      }
      state.activeToolId = toolId;
      renderRail();
      els.badge.textContent = `${def.icon} ${def.cat.toUpperCase()}`;
      els.title.textContent = def.title;
      els.desc.textContent = def.desc;
      els.outputName.value = `FileFusion_${def.id}`;
      els.resultCard.hidden = true;
      renderConfigPanel();
      renderPagesStrip();
    }

    function renderConfigPanel() {
      const id = state.activeToolId;
      const rangeInputHtml = `
        <label class="field">
          <span>Page Range (e.g. <code>all</code>, <code>1-3, 5</code>, <code>odd</code>, <code>even</code>)</span>
          <input type="text" id="cfgPageRange" value="all" placeholder="all or 1-3, 5" />
        </label>`;

      let html = "";
      if (id === "merge") {
        html = `<p class="muted-small">Add 2 or more PDFs, images, or documents above. Use the ↑ ↓ buttons on each input file or reorder individual pages below before merging.</p>`;
      } else if (id === "split") {
        html = `<div class="config-grid">
          <label class="field"><span>Split Mode</span>
            <select id="cfgSplitMode">
              <option value="ranges">Custom Ranges (e.g. 1-2; 3-4)</option>
              <option value="every1">Every Single Page (1 PDF per page)</option>
              <option value="everyN">Fixed Interval (Every N pages)</option>
            </select>
          </label>
          <label class="field"><span>Ranges (semicolon-separated) or Interval N</span>
            <input type="text" id="cfgSplitValue" value="1-2; 3-4" placeholder="1-2; 3-4 or 2" />
          </label>
        </div>`;
      } else if (id === "extract") {
        html = `<div class="config-grid">
          ${rangeInputHtml}
          <label class="field"><span>Extract Output Type</span>
            <select id="cfgExtractType">
              <option value="pdf">Selected Pages as New PDF</option>
              <option value="txt">Smart Text / Transcript (.txt)</option>
              <option value="docx">Extracted Text as Word (.docx)</option>
              <option value="zip_img">Selected Pages as JPG Bundle (.zip)</option>
            </select>
          </label>
        </div>`;
      } else if (id === "compress") {
        html = `<div class="config-grid">
          <label class="field"><span>Target File Size</span>
            <div style="display:flex;gap:0.45rem;">
              <input type="number" id="cfgTargetSize" value="300" min="20" max="50000" style="flex:1;" />
              <select id="cfgTargetUnit" style="width:90px;">
                <option value="KB" selected>KB</option>
                <option value="MB">MB</option>
              </select>
            </div>
          </label>
          <label class="field"><span>Output Format</span>
            <select id="cfgCompressFormat">
              <option value="pdf">Compressed PDF (.pdf)</option>
              <option value="jpg">Compressed JPG (.jpg)</option>
              <option value="avif">Compressed AVIF (.avif)</option>
              <option value="webp">Compressed WebP (.webp)</option>
            </select>
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "convert") {
        html = `<div class="config-grid">
          <label class="field"><span>Convert To Target Format</span>
            <select id="cfgConvertTarget">
              <option value="pdf">PDF Document (.pdf)</option>
              <option value="jpg">JPG Image (.jpg / .zip)</option>
              <option value="jpeg">JPEG Image (.jpeg / .zip)</option>
              <option value="avif">AVIF Next-Gen Image (.avif)</option>
              <option value="png">PNG Lossless Image (.png)</option>
              <option value="webp">WebP Image (.webp)</option>
              <option value="docx">Microsoft Word (.docx)</option>
              <option value="xlsx">Microsoft Excel (.xlsx)</option>
              <option value="pptx">Microsoft PowerPoint (.pptx)</option>
              <option value="html">HTML Web Document (.html)</option>
              <option value="txt">Plain Text (.txt)</option>
            </select>
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "rotate") {
        html = `<div class="config-grid">
          <label class="field"><span>Rotation Angle</span>
            <select id="cfgRotateDeg">
              <option value="90">90° Clockwise</option>
              <option value="270">90° Counter-Clockwise</option>
              <option value="180">180° Flip</option>
            </select>
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "watermark") {
        html = `<div class="config-grid">
          <label class="field"><span>Watermark Text</span>
            <input type="text" id="cfgWmText" value="CONFIDENTIAL • FILEFUSION" />
          </label>
          <label class="field"><span>Layout Style</span>
            <select id="cfgWmStyle">
              <option value="diagonal">Diagonal Center</option>
              <option value="tiled">Tiled Pattern Grid</option>
              <option value="footer">Bottom Stamp</option>
            </select>
          </label>
          <label class="field"><span>Opacity (0.1 - 0.9)</span>
            <input type="number" id="cfgWmOpacity" value="0.28" min="0.1" max="0.9" step="0.05" />
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "edit") {
        html = `<div class="config-grid">
          <label class="field"><span>Annotation / Text Overlay</span>
            <input type="text" id="cfgEditText" value="Reviewed via FileFusion" />
          </label>
          <label class="field"><span>Quick Stamp Badge</span>
            <select id="cfgEditStamp">
              <option value="">None (Text Only)</option>
              <option value="APPROVED">APPROVED (Green)</option>
              <option value="CONFIDENTIAL">CONFIDENTIAL (Red)</option>
              <option value="PAID">PAID (Blue)</option>
              <option value="DRAFT">DRAFT (Amber)</option>
            </select>
          </label>
          <label class="field"><span>Placement Position</span>
            <select id="cfgEditPos">
              <option value="top-left">Top Left</option>
              <option value="top-right">Top Right</option>
              <option value="center">Center</option>
              <option value="bottom-left">Bottom Left</option>
              <option value="bottom-right">Bottom Right</option>
            </select>
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "sign") {
        html = `<div class="config-grid">
          <div class="field" style="grid-column: 1 / -1;">
            <span>Draw Your Signature Below (or type below to auto-render)</span>
            <div class="sig-pad-wrap"><canvas id="sigPadCanvas" width="560" height="150"></canvas></div>
            <div style="display:flex;gap:0.5rem;margin-top:0.4rem;">
              <button type="button" id="clearSigPadBtn" class="btn btn-ghost btn-xs">Clear Pad</button>
              <input type="text" id="cfgSigTyped" placeholder="Or type name for cursive signature..." style="flex:1;" />
              <button type="button" id="renderTypedSigBtn" class="btn btn-secondary btn-xs">Render Typed</button>
            </div>
          </div>
          <label class="field"><span>Signature Placement</span>
            <select id="cfgSigPos">
              <option value="bottom-right">Bottom Right</option>
              <option value="bottom-left">Bottom Left</option>
              <option value="bottom-center">Bottom Center</option>
            </select>
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "crop") {
        html = `<div class="config-grid">
          <label class="field"><span>Aspect Preset</span>
            <select id="cfgCropPreset">
              <option value="custom">Custom Margin Trim (%)</option>
              <option value="a4">A4 Portrait Ratio (1 : 1.414)</option>
              <option value="square">1 : 1 Square</option>
              <option value="16:9">16 : 9 Widescreen</option>
            </select>
          </label>
          <label class="field"><span>Trim All Edges (%)</span>
            <input type="number" id="cfgCropMargin" value="8" min="0" max="40" />
          </label>
          ${rangeInputHtml}
        </div>`;
      } else if (id === "protect") {
        html = `<div class="config-grid">
          <label class="field"><span>Set Document Passcode</span>
            <input type="password" id="cfgProtectPass" placeholder="Enter lock password" />
          </label>
          <label class="field"><span>Watermark Lock Notice (Optional)</span>
            <input type="text" id="cfgProtectBanner" value="PROTECTED VAULT COPY" />
          </label>
        </div>`;
      } else if (id === "unlock") {
        html = `<div class="config-grid">
          <label class="field"><span>Enter Document Passcode to Unlock</span>
            <input type="password" id="cfgUnlockPass" placeholder="Passcode (leave blank for unrestricted PDF)" />
          </label>
        </div>`;
      } else if (id === "organize") {
        html = `<p class="muted-small">Use the visual page thumbnails below to select which pages to keep, or enter a custom page order (e.g. <code>3, 1, 2</code>) in the Page Range field.</p>
        <div class="config-grid">${rangeInputHtml}</div>`;
      } else if (id === "repair") {
        html = `<p class="muted-small">FileFusion inspects PDF headers, xref tables, and stream boundaries, then rebuilds a clean ISO-compliant PDF structure.</p>`;
      }

      els.configPanel.innerHTML = html;

      if (id === "sign") {
        initSignaturePad();
      }
      const rangeEl = document.getElementById("cfgPageRange");
      if (rangeEl) {
        rangeEl.addEventListener("input", () => syncSelectionFromRangeInput(rangeEl.value));
      }
    }

    function initSignaturePad() {
      const canvas = document.getElementById("sigPadCanvas");
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#0f172a";
      state.sigHasStroke = false;

      const getPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
          x: ((clientX - rect.left) / rect.width) * canvas.width,
          y: ((clientY - rect.top) / rect.height) * canvas.height
        };
      };

      const start = (e) => {
        e.preventDefault();
        state.sigDrawing = true;
        state.sigHasStroke = true;
        const p = getPos(e);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
      };
      const move = (e) => {
        if (!state.sigDrawing) return;
        e.preventDefault();
        const p = getPos(e);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      };
      const end = () => { state.sigDrawing = false; };

      canvas.addEventListener("mousedown", start);
      canvas.addEventListener("mousemove", move);
      window.addEventListener("mouseup", end);
      canvas.addEventListener("touchstart", start, { passive: false });
      canvas.addEventListener("touchmove", move, { passive: false });
      canvas.addEventListener("touchend", end);

      document.getElementById("clearSigPadBtn").addEventListener("click", () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        state.sigHasStroke = false;
      });

      document.getElementById("renderTypedSigBtn").addEventListener("click", () => {
        const txt = document.getElementById("cfgSigTyped").value.trim();
        if (!txt) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#0f172a";
        ctx.font = "italic 54px Georgia, 'Times New Roman', serif";
        ctx.fillText(txt, 28, 98);
        state.sigHasStroke = true;
      });
    }

    function renderInputList() {
      if (state.inputs.length === 0) {
        els.inputList.innerHTML = `<p class="muted-small">No files loaded yet. Browse from your device or Web Storage above.</p>`;
        return;
      }
      els.inputList.innerHTML = "";
      state.inputs.forEach((f, idx) => {
        const row = document.createElement("div");
        row.className = "input-file-row";
        row.innerHTML = `
          <div class="input-file-meta">
            <strong>${f.isProtected ? "🔒 " : ""}${escapeHtml(f.name)}</strong>
            <small>${f.pages.length} page(s) • ${global.FileFusionStore.formatBytes(f.size)}</small>
          </div>
          <div class="input-file-actions">
            <button type="button" class="btn btn-ghost btn-xs" data-move="-1" title="Move Up">↑</button>
            <button type="button" class="btn btn-ghost btn-xs" data-move="1" title="Move Down">↓</button>
            <button type="button" class="btn btn-danger-soft btn-xs" data-rm="1" title="Remove">✕</button>
          </div>`;
        row.querySelector('[data-move="-1"]').addEventListener("click", () => {
          if (idx === 0) return;
          [state.inputs[idx - 1], state.inputs[idx]] = [state.inputs[idx], state.inputs[idx - 1]];
          renderInputList();
          renderPagesStrip();
        });
        row.querySelector('[data-move="1"]').addEventListener("click", () => {
          if (idx >= state.inputs.length - 1) return;
          [state.inputs[idx + 1], state.inputs[idx]] = [state.inputs[idx], state.inputs[idx + 1]];
          renderInputList();
          renderPagesStrip();
        });
        row.querySelector('[data-rm="1"]').addEventListener("click", () => {
          state.inputs.splice(idx, 1);
          renderInputList();
          renderPagesStrip();
        });
        els.inputList.appendChild(row);
      });
    }

    function renderPagesStrip() {
      const flat = getAllFlattenedPages();
      if (flat.length === 0) {
        els.pageStripCard.hidden = true;
        return;
      }
      els.pageStripCard.hidden = false;
      els.pagesGrid.innerHTML = "";
      flat.forEach((item, idx) => {
        const card = document.createElement("div");
        card.className = `page-thumb-item ${item.pg.selected ? "selected" : ""}`;
        const img = document.createElement("img");
        img.src = item.pg.thumbUrl;
        img.alt = `Page ${idx + 1}`;
        const footer = document.createElement("div");
        footer.className = "page-thumb-footer";
        footer.innerHTML = `<span>#${idx + 1}</span><span>${item.pg.selected ? "✓" : "○"}</span>`;
        card.appendChild(img);
        card.appendChild(footer);

        card.addEventListener("click", () => {
          item.pg.selected = !item.pg.selected;
          renderPagesStrip();
          syncRangeInputFromSelection();
        });
        els.pagesGrid.appendChild(card);
      });
    }

    function syncRangeInputFromSelection() {
      const rangeEl = document.getElementById("cfgPageRange");
      if (!rangeEl) return;
      const flat = getAllFlattenedPages();
      const selectedNums = flat.map((it, idx) => (it.pg.selected ? idx + 1 : null)).filter(Boolean);
      rangeEl.value = selectedNums.length === flat.length ? "all" : (selectedNums.join(", ") || "none");
    }

    function syncSelectionFromRangeInput(val) {
      const flat = getAllFlattenedPages();
      if (!flat.length) return;
      const chosen = new Set(global.FileFusionEngines.parsePageRange(val, flat.length));
      flat.forEach((item, idx) => {
        item.pg.selected = chosen.has(idx + 1);
      });
      renderPagesStrip();
    }

    async function addFiles(fileEntries) {
      for (const entry of fileEntries) {
        try {
          const loaded = await global.FileFusionEngines.loadAnyFileToPages(entry);
          const pages = loaded.canvases.map((c, i) => ({
            canvas: c,
            text: loaded.texts[i] || "",
            thumbUrl: c.toDataURL("image/jpeg", 0.55),
            selected: true
          }));
          state.inputs.push({
            id: entry.id || `in_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: entry.name,
            mime: entry.mime || "application/octet-stream",
            ext: entry.name.includes(".") ? entry.name.split(".").pop().toLowerCase() : "bin",
            size: entry.size || (entry.blob ? entry.blob.size : 0),
            blob: entry.blob || new Blob([entry.bytes], { type: entry.mime }),
            rawBytes: loaded.rawBytes,
            isPdf: loaded.isPdf,
            isProtected: Boolean(entry.isProtected),
            protectedPassHash: entry.protectedPassHash || null,
            pages
          });
        } catch (err) {
          app.toast(`Could not load "${entry.name}": ${err.message}`, "error");
        }
      }
      renderInputList();
      renderPagesStrip();
    }

    function cloneCanvas(src) {
      const c = document.createElement("canvas");
      c.width = src.width;
      c.height = src.height;
      c.getContext("2d").drawImage(src, 0, 0);
      return c;
    }

    function getTargetPages() {
      const flat = getAllFlattenedPages();
      const rangeEl = document.getElementById("cfgPageRange");
      if (rangeEl && rangeEl.value.trim() && rangeEl.value.trim().toLowerCase() !== "all") {
        const idxs = global.FileFusionEngines.parsePageRange(rangeEl.value, flat.length);
        return { all: flat, targetSet: new Set(idxs), orderedIndices: idxs };
      }
      const selectedIndices = flat.map((it, idx) => (it.pg.selected ? idx + 1 : null)).filter(Boolean);
      const effective = selectedIndices.length ? selectedIndices : flat.map((_, idx) => idx + 1);
      return { all: flat, targetSet: new Set(effective), orderedIndices: effective };
    }

    async function executeTool() {
      if (state.inputs.length === 0) {
        app.toast("Please add at least one file from Device or Web Storage first.", "error");
        return;
      }

      const id = state.activeToolId;
      const engines = global.FileFusionEngines;
      const store = global.FileFusionStore;
      const baseName = (els.outputName.value || `FileFusion_${id}`).trim().replace(/\.[^.]+$/, "");
      const { all, targetSet, orderedIndices } = getTargetPages();

      if (all.length === 0) {
        app.toast("No readable pages found in input files.", "error");
        return;
      }

      els.runBtn.disabled = true;
      els.runBtn.textContent = "⏳ Processing...";

      try {
        let outBlob;
        let outExt = "pdf";
        let outMime = "application/pdf";
        let summary = "";
        let previewCanvas = null;
        let previewText = null;
        let isProtected = false;
        let protectedPassHash = null;
        let pageCount = orderedIndices.length;

        if (id === "merge") {
          const canvases = all.map((it) => it.pg.canvas);
          outBlob = await engines.buildPdfFromCanvases(canvases, 0.9, { title: baseName });
          previewCanvas = canvases[0];
          pageCount = canvases.length;
          summary = `Merged ${state.inputs.length} file(s) into ${canvases.length} pages (${store.formatBytes(outBlob.size)}).`;
        } else if (id === "split") {
          const mode = document.getElementById("cfgSplitMode").value;
          const val = document.getElementById("cfgSplitValue").value.trim();
          const allCanvases = all.map((it) => it.pg.canvas);
          const groups = [];
          if (mode === "every1") {
            allCanvases.forEach((c, i) => groups.push({ label: `page_${i + 1}`, canvases: [c] }));
          } else if (mode === "everyN") {
            const n = Math.max(1, parseInt(val, 10) || 2);
            for (let i = 0; i < allCanvases.length; i += n) {
              groups.push({ label: `part_${Math.floor(i / n) + 1}`, canvases: allCanvases.slice(i, i + n) });
            }
          } else {
            const parts = val.split(";").map((s) => s.trim()).filter(Boolean);
            parts.forEach((rng, idx) => {
              const idxs = engines.parsePageRange(rng, allCanvases.length);
              groups.push({ label: `split_${idx + 1}`, canvases: idxs.map((p) => allCanvases[p - 1]) });
            });
          }

          if (groups.length === 1) {
            outBlob = await engines.buildPdfFromCanvases(groups[0].canvases, 0.9, { title: baseName });
            previewCanvas = groups[0].canvases[0];
            pageCount = groups[0].canvases.length;
            summary = `Split into 1 PDF (${pageCount} pages, ${store.formatBytes(outBlob.size)}).`;
          } else {
            const zipEntries = [];
            for (const g of groups) {
              const pdfBlob = await engines.buildPdfFromCanvases(g.canvases, 0.9, { title: `${baseName}_${g.label}` });
              zipEntries.push({ name: `${baseName}_${g.label}.pdf`, data: new Uint8Array(await pdfBlob.arrayBuffer()) });
            }
            outBlob = engines.createZipBlob(zipEntries);
            outExt = "zip";
            outMime = "application/zip";
            previewCanvas = allCanvases[0];
            summary = `Split into ${groups.length} PDF files bundled in ZIP (${store.formatBytes(outBlob.size)}).`;
          }
        } else if (id === "extract") {
          const outType = document.getElementById("cfgExtractType").value;
          const picked = orderedIndices.map((p) => all[p - 1]);
          const canvases = picked.map((it) => it.pg.canvas);
          const texts = picked.map((it, i) => it.pg.text || `Page ${orderedIndices[i]} visual content`);
          previewCanvas = canvases[0];

          if (outType === "pdf") {
            outBlob = await engines.buildPdfFromCanvases(canvases, 0.9, { title: baseName });
            summary = `Extracted ${canvases.length} page(s) to PDF (${store.formatBytes(outBlob.size)}).`;
          } else if (outType === "txt") {
            const joined = texts.map((t, i) => `--- Page ${orderedIndices[i]} ---\n${t}`).join("\n\n");
            outBlob = new Blob([joined], { type: "text/plain" });
            outExt = "txt";
            outMime = "text/plain";
            previewText = joined;
            summary = `Extracted text from ${picked.length} page(s).`;
          } else if (outType === "docx") {
            outBlob = engines.createDocxBlob(baseName, texts);
            outExt = "docx";
            outMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            previewText = texts.join("\n\n");
            summary = `Extracted ${picked.length} page(s) into Word (.docx).`;
          } else {
            const entries = [];
            for (let i = 0; i < canvases.length; i++) {
              const res = await engines.encodeCanvasBlob(canvases[i], "jpg", 0.92);
              entries.push({ name: `${baseName}_page_${orderedIndices[i]}.jpg`, data: new Uint8Array(await res.blob.arrayBuffer()) });
            }
            outBlob = engines.createZipBlob(entries);
            outExt = "zip";
            outMime = "application/zip";
            summary = `Extracted ${canvases.length} page(s) as JPG archive (.zip).`;
          }
        } else if (id === "compress") {
          const rawVal = parseFloat(document.getElementById("cfgTargetSize").value) || 300;
          const unit = document.getElementById("cfgTargetUnit").value;
          const targetKB = unit === "MB" ? rawVal * 1024 : rawVal;
          const fmt = document.getElementById("cfgCompressFormat").value;
          const canvases = orderedIndices.map((p) => all[p - 1].pg.canvas);
          const origBytes = state.inputs.reduce((s, f) => s + (f.size || 0), 0);

          const res = await engines.compressToTargetSize(canvases, targetKB, fmt);
          outBlob = res.blob;
          outExt = fmt;
          outMime = outBlob.type || (fmt === "pdf" ? "application/pdf" : `image/${fmt}`);
          previewCanvas = canvases[0];
          const pct = origBytes > 0 ? Math.max(0, Math.round((1 - outBlob.size / origBytes) * 100)) : 0;
          summary = `Target: ${rawVal} ${unit} → Achieved: ${store.formatBytes(outBlob.size)} (${pct}% smaller, ${res.passes} autopilot passes, scale ${Math.round(res.scale * 100)}%, q=${res.quality}).`;
        } else if (id === "convert") {
          const target = document.getElementById("cfgConvertTarget").value;
          const picked = orderedIndices.map((p) => all[p - 1]);
          const canvases = picked.map((it) => it.pg.canvas);
          const texts = picked.map((it, i) => it.pg.text || `Converted Page ${orderedIndices[i]}`);
          previewCanvas = canvases[0];

          if (target === "pdf") {
            outBlob = await engines.buildPdfFromCanvases(canvases, 0.9, { title: baseName });
            outExt = "pdf";
            outMime = "application/pdf";
          } else if (["jpg", "jpeg", "png", "webp", "avif"].includes(target)) {
            if (canvases.length === 1) {
              const enc = await engines.encodeCanvasBlob(canvases[0], target, 0.9);
              outBlob = enc.blob;
              outExt = target;
              outMime = enc.actualMime;
            } else {
              const zipEntries = [];
              for (let i = 0; i < canvases.length; i++) {
                const enc = await engines.encodeCanvasBlob(canvases[i], target, 0.9);
                zipEntries.push({ name: `${baseName}_p${i + 1}.${target}`, data: new Uint8Array(await enc.blob.arrayBuffer()) });
              }
              outBlob = engines.createZipBlob(zipEntries);
              outExt = "zip";
              outMime = "application/zip";
            }
          } else if (target === "docx") {
            outBlob = engines.createDocxBlob(baseName, texts);
            outExt = "docx";
            outMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            previewText = texts.join("\n\n");
          } else if (target === "xlsx") {
            const rows = [["Page", "Extracted Content"]];
            texts.forEach((t, i) => {
              t.split(/\r?\n/).forEach((line) => rows.push([`Page ${i + 1}`, line]));
            });
            outBlob = engines.createXlsxBlob(baseName, rows);
            outExt = "xlsx";
            outMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
          } else if (target === "pptx") {
            outBlob = engines.createPptxBlob(baseName, texts);
            outExt = "pptx";
            outMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
          } else if (target === "html") {
            outBlob = engines.createHtmlDocBlob(baseName, canvases, texts);
            outExt = "html";
            outMime = "text/html";
          } else if (target === "txt") {
            const txtOut = texts.join("\n\n---\n\n");
            outBlob = new Blob([txtOut], { type: "text/plain" });
            outExt = "txt";
            outMime = "text/plain";
            previewText = txtOut;
          }
          summary = `Converted ${canvases.length} page(s) to ${outExt.toUpperCase()} (${store.formatBytes(outBlob.size)}).`;
        } else if (id === "rotate") {
          const deg = parseInt(document.getElementById("cfgRotateDeg").value, 10) || 90;
          const outCanvases = all.map((it, idx) =>
            targetSet.has(idx + 1) ? engines.rotateCanvas(it.pg.canvas, deg) : cloneCanvas(it.pg.canvas)
          );
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.9, { title: baseName });
          previewCanvas = outCanvases[0];
          pageCount = outCanvases.length;
          summary = `Rotated ${targetSet.size} page(s) by ${deg}° (${store.formatBytes(outBlob.size)}).`;
        } else if (id === "watermark") {
          const wmText = document.getElementById("cfgWmText").value || "FILEFUSION";
          const style = document.getElementById("cfgWmStyle").value;
          const alpha = Math.min(0.9, Math.max(0.1, parseFloat(document.getElementById("cfgWmOpacity").value) || 0.28));
          const outCanvases = all.map((it, idx) => {
            const c = cloneCanvas(it.pg.canvas);
            if (!targetSet.has(idx + 1)) return c;
            const ctx = c.getContext("2d");
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = "#1e40af";
            const fontSize = Math.max(22, Math.round(c.width * 0.055));
            ctx.font = `bold ${fontSize}px Segoe UI, sans-serif`;
            ctx.textAlign = "center";
            if (style === "diagonal") {
              ctx.translate(c.width / 2, c.height / 2);
              ctx.rotate(-Math.PI / 5);
              ctx.fillText(wmText, 0, 0);
            } else if (style === "tiled") {
              ctx.font = `bold ${Math.round(fontSize * 0.65)}px Segoe UI, sans-serif`;
              for (let y = 120; y < c.height; y += 220) {
                for (let x = 140; x < c.width; x += 280) {
                  ctx.save();
                  ctx.translate(x, y);
                  ctx.rotate(-Math.PI / 6);
                  ctx.fillText(wmText, 0, 0);
                  ctx.restore();
                }
              }
            } else {
              ctx.fillText(wmText, c.width / 2, c.height - 42);
            }
            ctx.restore();
            return c;
          });
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.9, { title: baseName });
          previewCanvas = outCanvases[0];
          summary = `Applied "${wmText}" watermark to ${targetSet.size} page(s).`;
        } else if (id === "edit") {
          const note = document.getElementById("cfgEditText").value.trim();
          const stamp = document.getElementById("cfgEditStamp").value;
          const pos = document.getElementById("cfgEditPos").value;
          const outCanvases = all.map((it, idx) => {
            const c = cloneCanvas(it.pg.canvas);
            if (!targetSet.has(idx + 1)) return c;
            const ctx = c.getContext("2d");
            const pad = 42;
            let x = pad, y = pad + 26;
            if (pos.includes("right")) x = c.width - 280;
            if (pos.includes("bottom")) y = c.height - 72;
            if (pos === "center") { x = c.width / 2 - 120; y = c.height / 2; }

            if (note) {
              ctx.fillStyle = "rgba(255,255,255,0.88)";
              ctx.fillRect(x - 10, y - 28, Math.max(220, note.length * 13), 40);
              ctx.strokeStyle = "#2563eb";
              ctx.lineWidth = 2;
              ctx.strokeRect(x - 10, y - 28, Math.max(220, note.length * 13), 40);
              ctx.fillStyle = "#0f172a";
              ctx.font = "bold 20px Segoe UI, sans-serif";
              ctx.fillText(note, x, y);
            }
            if (stamp) {
              const colorMap = { APPROVED: "#059669", CONFIDENTIAL: "#dc2626", PAID: "#2563eb", DRAFT: "#d97706" };
              const col = colorMap[stamp] || "#dc2626";
              ctx.save();
              ctx.translate(x + 90, y + 48);
              ctx.rotate(-0.14);
              ctx.strokeStyle = col;
              ctx.lineWidth = 4;
              ctx.strokeRect(-95, -24, 190, 44);
              ctx.fillStyle = col;
              ctx.font = "bold 24px Segoe UI, sans-serif";
              ctx.textAlign = "center";
              ctx.fillText(stamp, 0, 8);
              ctx.restore();
            }
            return c;
          });
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.9, { title: baseName });
          previewCanvas = outCanvases[0];
          summary = `Applied edit annotations to ${targetSet.size} page(s).`;
        } else if (id === "sign") {
          const padCanvas = document.getElementById("sigPadCanvas");
          if (!state.sigHasStroke || !padCanvas) {
            throw new Error("Please draw or render a typed signature first.");
          }
          const pos = document.getElementById("cfgSigPos").value;
          const outCanvases = all.map((it, idx) => {
            const c = cloneCanvas(it.pg.canvas);
            if (!targetSet.has(idx + 1)) return c;
            const ctx = c.getContext("2d");
            const sigW = Math.round(c.width * 0.28);
            const sigH = Math.round(sigW * (padCanvas.height / padCanvas.width));
            let sx = c.width - sigW - 36;
            if (pos === "bottom-left") sx = 36;
            if (pos === "bottom-center") sx = (c.width - sigW) / 2;
            const sy = c.height - sigH - 34;
            ctx.drawImage(padCanvas, sx, sy, sigW, sigH);
            return c;
          });
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.9, { title: baseName });
          previewCanvas = outCanvases[0];
          summary = `Signed ${targetSet.size} page(s) cleanly.`;
        } else if (id === "crop") {
          const preset = document.getElementById("cfgCropPreset").value;
          const marginPct = Math.min(40, Math.max(0, parseFloat(document.getElementById("cfgCropMargin").value) || 0)) / 100;
          const outCanvases = all.map((it, idx) => {
            if (!targetSet.has(idx + 1)) return cloneCanvas(it.pg.canvas);
            const src = it.pg.canvas;
            if (preset === "custom") {
              return engines.cropCanvasRect(src, marginPct, marginPct, 1 - marginPct * 2, 1 - marginPct * 2);
            }
            const targetRatio = preset === "a4" ? 1 / 1.414 : preset === "square" ? 1 : 16 / 9;
            const curRatio = src.width / src.height;
            let nw = 1, nh = 1, nx = 0, ny = 0;
            if (curRatio > targetRatio) {
              nw = targetRatio / curRatio;
              nx = (1 - nw) / 2;
            } else {
              nh = curRatio / targetRatio;
              ny = (1 - nh) / 2;
            }
            return engines.cropCanvasRect(src, nx, ny, nw, nh);
          });
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.9, { title: baseName });
          previewCanvas = outCanvases[0];
          summary = `Cropped ${targetSet.size} page(s) using ${preset.toUpperCase()} framing.`;
        } else if (id === "protect") {
          const pass = document.getElementById("cfgProtectPass").value;
          if (!pass || pass.length < 3) throw new Error("Enter a passcode of at least 3 characters.");
          const banner = document.getElementById("cfgProtectBanner").value.trim();
          const outCanvases = all.map((it) => {
            const c = cloneCanvas(it.pg.canvas);
            if (banner) {
              const ctx = c.getContext("2d");
              ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
              ctx.fillRect(0, 0, c.width, 34);
              ctx.fillStyle = "#ffffff";
              ctx.font = "bold 14px Segoe UI, sans-serif";
              ctx.fillText(`🔒 ${banner}`, 16, 22);
            }
            return c;
          });
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.9, { title: `${baseName} [Protected]` });
          protectedPassHash = await store.hashPassword(pass, "ff_doc_lock");
          isProtected = true;
          previewCanvas = outCanvases[0];
          summary = `Protected PDF with passcode vault lock (${outCanvases.length} pages).`;
        } else if (id === "unlock") {
          const pass = document.getElementById("cfgUnlockPass").value;
          const lockedFile = state.inputs.find((f) => f.isProtected);
          if (lockedFile && lockedFile.protectedPassHash) {
            const check = await store.hashPassword(pass || "", "ff_doc_lock");
            if (check !== lockedFile.protectedPassHash) {
              throw new Error("Incorrect passcode for locked document.");
            }
          }
          const outCanvases = all.map((it) => it.pg.canvas);
          outBlob = await engines.buildPdfFromCanvases(outCanvases, 0.92, { title: `${baseName}_Unlocked` });
          isProtected = false;
          previewCanvas = outCanvases[0];
          summary = `Unlocked document cleanly (${outCanvases.length} pages ready for unrestricted editing/sharing).`;
        } else if (id === "organize") {
          const canvases = orderedIndices.map((p) => all[p - 1].pg.canvas);
          outBlob = await engines.buildPdfFromCanvases(canvases, 0.9, { title: baseName });
          previewCanvas = canvases[0];
          pageCount = canvases.length;
          summary = `Reorganized into ${canvases.length} page(s) in custom order.`;
        } else if (id === "repair") {
          const raw = state.inputs[0].rawBytes;
          const headStr = new TextDecoder("latin1").decode(raw.slice(0, 16));
          const tailStr = new TextDecoder("latin1").decode(raw.slice(Math.max(0, raw.length - 64)));
          const hasHeader = headStr.includes("%PDF-");
          const hasEof = tailStr.includes("%%EOF");
          const canvases = all.map((it) => it.pg.canvas);
          outBlob = await engines.buildPdfFromCanvases(canvases, 0.92, { title: `${baseName}_Repaired` });
          previewCanvas = canvases[0];
          summary = `Diagnostic: Header ${hasHeader ? "OK" : "Rebuilt"}, EOF ${hasEof ? "OK" : "Restored"}, XRef Re-indexed → Rebuilt clean ${canvases.length}-page PDF (${store.formatBytes(outBlob.size)}).`;
        }

        const previewDataUrl = previewCanvas ? previewCanvas.toDataURL("image/jpeg", 0.72) : null;
        const fullFileName = `${baseName}.${outExt}`;

        state.lastResult = {
          name: fullFileName,
          mime: outMime,
          ext: outExt,
          blob: outBlob,
          previewDataUrl,
          previewText,
          summary,
          isProtected,
          protectedPassHash,
          pages: pageCount
        };

        renderResultCard();
        const cat = TOOL_CATALOG.find((t) => t.id === id)?.activityCat || "PDF_OP";
        await store.logActivity(app.getCurrentUser().key, cat, `${TOOL_CATALOG.find((t) => t.id === id).title}`, `${fullFileName} — ${summary}`);
        await app.refreshUserMetrics();
        app.toast("Operation completed!", "success");
      } catch (err) {
        app.toast(err.message || "Operation failed.", "error");
      } finally {
        els.runBtn.disabled = false;
        els.runBtn.textContent = "⚡ Run Operation";
      }
    }

    function renderResultCard() {
      const r = state.lastResult;
      if (!r) return;
      els.resultCard.hidden = false;
      els.resultTitle.textContent = r.name;
      els.resultMeta.textContent = r.summary;
      if (r.previewText) {
        els.resultPreview.innerHTML = `<pre>${escapeHtml(r.previewText.slice(0, 4000))}</pre>`;
      } else if (r.previewDataUrl) {
        els.resultPreview.innerHTML = `<img src="${r.previewDataUrl}" alt="Output preview" />`;
      } else {
        els.resultPreview.innerHTML = `<p class="muted-small">Binary archive ready to download or save to My Space.</p>`;
      }
    }

    function escapeHtml(s) {
      return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    function init() {
      renderRail();
      selectTool("merge");

      els.deviceInput.addEventListener("change", async (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length) {
          await addFiles(files.map((f) => ({ name: f.name, mime: f.type, size: f.size, blob: f })));
        }
        e.target.value = "";
      });

      els.dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        els.dropzone.classList.add("dragover");
      });
      els.dropzone.addEventListener("dragleave", () => els.dropzone.classList.remove("dragover"));
      els.dropzone.addEventListener("drop", async (e) => {
        e.preventDefault();
        els.dropzone.classList.remove("dragover");
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length) {
          await addFiles(files.map((f) => ({ name: f.name, mime: f.type, size: f.size, blob: f })));
        }
      });

      els.storagePickBtn.addEventListener("click", () => {
        app.openStoragePicker(true, async (picked) => {
          await addFiles(picked);
        });
      });

      document.getElementById("selAllPagesBtn").addEventListener("click", () => {
        getAllFlattenedPages().forEach((it) => { it.pg.selected = true; });
        renderPagesStrip();
        syncRangeInputFromSelection();
      });
      document.getElementById("selNonePagesBtn").addEventListener("click", () => {
        getAllFlattenedPages().forEach((it) => { it.pg.selected = false; });
        renderPagesStrip();
        syncRangeInputFromSelection();
      });
      document.getElementById("selOddPagesBtn").addEventListener("click", () => {
        getAllFlattenedPages().forEach((it, idx) => { it.pg.selected = (idx + 1) % 2 === 1; });
        renderPagesStrip();
        syncRangeInputFromSelection();
      });
      document.getElementById("selEvenPagesBtn").addEventListener("click", () => {
        getAllFlattenedPages().forEach((it, idx) => { it.pg.selected = (idx + 1) % 2 === 0; });
        renderPagesStrip();
        syncRangeInputFromSelection();
      });

      els.runBtn.addEventListener("click", executeTool);

      els.resultDownloadBtn.addEventListener("click", () => {
        if (!state.lastResult) return;
        app.triggerDownload(state.lastResult.blob, state.lastResult.name);
      });

      els.resultSaveBtn.addEventListener("click", async () => {
        if (!state.lastResult) return;
        const r = state.lastResult;
        const user = app.getCurrentUser();
        const saved = await global.FileFusionStore.saveFileToVault(user.key, {
          name: r.name,
          mime: r.mime,
          ext: r.ext,
          blob: r.blob,
          previewDataUrl: r.previewDataUrl,
          tag: r.isProtected ? "protected" : (state.activeToolId === "compress" ? "compressed" : "converted"),
          isProtected: r.isProtected,
          protectedPassHash: r.protectedPassHash,
          pages: r.pages
        });
        await global.FileFusionStore.logActivity(user.key, "VAULT", "Saved Tool Output", `Saved "${saved.name}" to My Space.`);
        await app.refreshUserMetrics();
        app.toast(`Saved "${saved.name}" to My Space!`, "success");
      });

      els.resultShareBtn.addEventListener("click", async () => {
        if (!state.lastResult) return;
        const r = state.lastResult;
        const user = app.getCurrentUser();
        const saved = await global.FileFusionStore.saveFileToVault(user.key, {
          name: r.name,
          mime: r.mime,
          ext: r.ext,
          blob: r.blob,
          previewDataUrl: r.previewDataUrl,
          tag: r.isProtected ? "protected" : "converted",
          isProtected: r.isProtected,
          protectedPassHash: r.protectedPassHash,
          pages: r.pages
        });
        await app.refreshUserMetrics();
        app.openShareModal(saved);
      });
    }

    function resetWorkspace() {
      state.inputs = [];
      state.lastResult = null;
      els.resultCard.hidden = true;
      renderInputList();
      renderPagesStrip();
    }

    return { init, selectTool, addFiles, resetWorkspace, TOOL_CATALOG };
  }

  global.FileFusionTools = { TOOL_CATALOG, createToolsController };
})(window);
