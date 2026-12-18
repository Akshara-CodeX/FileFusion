/* ==========================================================================
   FileFusion — Main Application Controller
   ========================================================================== */
(function (global) {
  "use strict";

  const store = global.FileFusionStore;
  const engines = global.FileFusionEngines;

  const appState = {
    user: null,
    theme: "light",
    vaultFiles: [],
    activities: [],
    toolsCtrl: null,
    // Scanner state
    scanBaseCanvas: null,
    scanFilteredCanvas: null,
    scanCorners: [], // 4 points in canvas px
    scanDragIdx: -1,
    scanFilter: "original",
    scanStream: null,
    scanBatch: [], // [{ canvas, thumbUrl }]
    // Compare state
    compareA: null,
    compareB: null,
    // Flow state
    flowFiles: [],
    // Modals state
    pickerMulti: true,
    pickerCallback: null,
    renameTargetId: null,
    switchTargetUsername: null,
    vaultFilter: "all"
  };

  // ------------------------------------------------------------------------
  // Utilities & Toast
  // ------------------------------------------------------------------------
  function escapeHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function toast(msg, type = "info") {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function applyTheme(themeName) {
    const valid = store.VALID_THEMES.includes(themeName) ? themeName : "light";
    appState.theme = valid;
    document.documentElement.setAttribute("data-theme", valid);
    document.querySelectorAll("[data-theme-btn]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-theme-btn") === valid);
    });
    if (appState.user) {
      store.updateAccountTheme(appState.user.key, valid);
    }
  }

  // ------------------------------------------------------------------------
  // Live Greeting & Real-Time Clock
  // ------------------------------------------------------------------------
  function updateLiveClocks() {
    const now = new Date();
    const greeting = store.getTimeGreeting(now);
    const fmt = store.formatFullDateTime(now);

    const authGreet = document.getElementById("authGreetingLabel");
    const authDate = document.getElementById("authLiveDate");
    const authClock = document.getElementById("authLiveClock");
    if (authGreet) authGreet.textContent = `${greeting} • Welcome to FileFusion`;
    if (authDate) authDate.textContent = fmt.datePart;
    if (authClock) authClock.textContent = fmt.timePart;

    const liveGreetingText = document.getElementById("liveGreetingText");
    const liveClockText = document.getElementById("liveClockText");
    if (liveGreetingText && appState.user) {
      liveGreetingText.textContent = `${greeting}, ${appState.user.username}`;
    }
    if (liveClockText) {
      liveClockText.textContent = `${fmt.datePart} • ${fmt.timePart}`;
    }
  }

  // ------------------------------------------------------------------------
  // Authentication & Multi-Account Access
  // ------------------------------------------------------------------------
  function renderAuthAccountsList() {
    const accounts = store.getAccountsList();
    document.getElementById("savedAccCount").textContent = String(accounts.length);
    const container = document.getElementById("authAccountList");
    if (accounts.length === 0) {
      container.innerHTML = `<p class="muted-small">No saved accounts yet. Use "Create Account" to set up your first vault.</p>`;
      return;
    }
    container.innerHTML = "";
    accounts.forEach((acc) => {
      const card = document.createElement("div");
      card.className = "saved-acc-card";
      card.innerHTML = `
        <div class="saved-acc-info">
          <span class="avatar">${escapeHtml(acc.username.charAt(0).toUpperCase())}</span>
          <div>
            <strong>${escapeHtml(acc.username)}</strong>
            <small>Created: ${escapeHtml(acc.createdFormatted)}</small>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-xs">Select</button>`;
      card.querySelector("button").addEventListener("click", () => {
        switchAuthTab("login");
        document.getElementById("loginUsername").value = acc.username;
        document.getElementById("loginPassword").focus();
      });
      container.appendChild(card);
    });
  }

  function switchAuthTab(tabName) {
    document.querySelectorAll(".auth-tab").forEach((t) => {
      t.classList.toggle("active", t.getAttribute("data-auth-tab") === tabName);
    });
    document.getElementById("signupForm").classList.toggle("active", tabName === "signup");
    document.getElementById("loginForm").classList.toggle("active", tabName === "login");
    document.getElementById("savedAccountsPane").classList.toggle("active", tabName === "accounts");
  }

  function clearTransientWorkspaces() {
    appState.scanBaseCanvas = null;
    appState.scanFilteredCanvas = null;
    appState.scanCorners = [];
    appState.scanBatch = [];
    appState.compareA = null;
    appState.compareB = null;
    appState.flowFiles = [];
    if (appState.toolsCtrl && appState.toolsCtrl.resetWorkspace) {
      appState.toolsCtrl.resetWorkspace();
    }
    const sc = document.getElementById("scannerCanvas");
    if (sc) sc.getContext("2d").clearRect(0, 0, sc.width, sc.height);
    const emptySt = document.getElementById("scannerEmptyState");
    if (emptySt) emptySt.hidden = false;
    renderScanBatch();
    document.getElementById("compareViewportA").innerHTML = `<p class="muted-small">Select Document A from Device or Web Storage.</p>`;
    document.getElementById("compareViewportB").innerHTML = `<p class="muted-small">Select Document B from Device or Web Storage.</p>`;
    document.getElementById("compareNameA").textContent = "No document selected";
    document.getElementById("compareNameB").textContent = "No document selected";
    document.getElementById("compareSimilarity").textContent = "--%";
    document.getElementById("compareDiffSummary").textContent = "Load both A & B to compare";
    document.getElementById("compareDiffPanel").hidden = true;
    document.getElementById("flowInputList").textContent = "No files queued yet.";
  }

  async function enterAppSession(account) {
    clearTransientWorkspaces();
    appState.user = account;
    applyTheme(account.theme || "light");
    document.getElementById("authGate").hidden = true;
    document.getElementById("appShell").hidden = false;

    document.getElementById("accountAvatar").textContent = account.username.charAt(0).toUpperCase();
    document.getElementById("accountNameLabel").textContent = account.username;
    document.getElementById("dropUser").textContent = account.username;
    document.getElementById("dropCreated").textContent = `Created: ${account.createdFormatted}`;
    document.getElementById("dashWelcomeTitle").textContent = `${store.getTimeGreeting()}, ${account.username}! Ready to scan & fuse documents?`;
    document.getElementById("dashAccountMeta").textContent = `Account created on ${account.createdFormatted} • Last sign-in: ${account.lastLoginFormatted}`;

    updateLiveClocks();
    renderDropdownAccounts();
    await refreshUserMetrics();
    navigateTo("dashboard");
  }

  function renderDropdownAccounts() {
    const accounts = store.getAccountsList();
    const list = document.getElementById("dropdownAccountsList");
    list.innerHTML = "";
    accounts.forEach((acc) => {
      const isCur = appState.user && acc.key === appState.user.key;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `drop-acc-item ${isCur ? "current" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(acc.username)}</span><small>${isCur ? "Active" : "Switch"}</small>`;
      if (!isCur) {
        btn.addEventListener("click", () => {
          document.getElementById("accountDropdown").hidden = true;
          appState.switchTargetUsername = acc.username;
          document.getElementById("switchTargetUser").textContent = acc.username;
          document.getElementById("switchTargetPass").value = "";
          document.getElementById("switchTargetErr").hidden = true;
          openModal("switchVerifyModal");
        });
      }
      list.appendChild(btn);
    });
  }

  function signOutToPortal(defaultTab = "login") {
    stopScannerCamera();
    clearTransientWorkspaces();
    store.setSession(null);
    appState.user = null;
    document.getElementById("appShell").hidden = true;
    document.getElementById("authGate").hidden = false;
    renderAuthAccountsList();
    switchAuthTab(defaultTab);
  }

  // ------------------------------------------------------------------------
  // Navigation & Dashboard Tools Grid
  // ------------------------------------------------------------------------
  function navigateTo(viewId) {
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById(`view-${viewId}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-item, .mob-nav-btn").forEach((n) => {
      n.classList.toggle("active", n.getAttribute("data-nav") === viewId);
    });

    // Close mobile sidebar after navigating
    document.getElementById("sidebar").classList.remove("open");

    if (viewId === "storage") renderVaultGrid();
    if (viewId === "activity") renderActivityLog();
  }

  function renderDashboardTools(filterCat = "all", query = "") {
    const grid = document.getElementById("dashboardToolsGrid");
    const q = query.trim().toLowerCase();
    const items = global.FileFusionTools.TOOL_CATALOG.filter((t) => {
      const matchCat = filterCat === "all" || t.cat === filterCat;
      const matchQ = !q || t.title.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    grid.innerHTML = "";
    items.forEach((t) => {
      const card = document.createElement("article");
      card.className = "tool-card";
      card.innerHTML = `
        <div class="tool-card-top">
          <span class="tool-ico">${t.icon}</span>
          <span class="pill-tag">${t.cat}</span>
        </div>
        <h4>${escapeHtml(t.title)}</h4>
        <p>${escapeHtml(t.desc)}</p>`;
      card.addEventListener("click", () => {
        if (t.isRoute) {
          navigateTo(t.isRoute);
        } else {
          navigateTo("tools");
          appState.toolsCtrl.selectTool(t.id);
        }
      });
      grid.appendChild(card);
    });
  }

  async function refreshUserMetrics() {
    if (!appState.user) return;
    appState.vaultFiles = await store.getVaultFiles(appState.user.key);
    appState.activities = await store.getActivities(appState.user.key);

    const totalBytes = appState.vaultFiles.reduce((s, f) => s + (f.size || 0), 0);
    const pct = Math.min(100, Math.round((totalBytes / store.MAX_QUOTA_BYTES) * 100));
    const scansCount = appState.activities.filter((a) => a.category === "SCAN").length;

    document.getElementById("statFiles").textContent = String(appState.vaultFiles.length);
    document.getElementById("statScans").textContent = String(scansCount);
    document.getElementById("statActions").textContent = String(appState.activities.length);
    document.getElementById("statSpace").textContent = store.formatBytes(totalBytes);
    document.getElementById("storageCountBadge").textContent = String(appState.vaultFiles.length);
    document.getElementById("accountStorageMini").textContent = `${store.formatBytes(totalBytes)} used`;

    document.getElementById("sidebarStoragePct").textContent = `${pct}%`;
    document.getElementById("sidebarStorageBar").style.width = `${Math.max(pct, totalBytes > 0 ? 3 : 0)}%`;
    document.getElementById("sidebarStorageText").textContent = `${store.formatBytes(totalBytes)} of 1 GB used`;

    renderVaultGrid();
    renderActivityLog();
  }

  // ------------------------------------------------------------------------
  // Smart Photo & Document Scanner (4-Corner Perspective Warp)
  // ------------------------------------------------------------------------
  function setScannerImage(srcCanvas) {
    appState.scanBaseCanvas = srcCanvas;
    document.getElementById("scannerEmptyState").hidden = true;
    const padX = Math.round(srcCanvas.width * 0.08);
    const padY = Math.round(srcCanvas.height * 0.08);
    appState.scanCorners = [
      { x: padX, y: padY },
      { x: srcCanvas.width - padX, y: padY },
      { x: srcCanvas.width - padX, y: srcCanvas.height - padY },
      { x: padX, y: srcCanvas.height - padY }
    ];
    refreshScannerRender();
  }

  function refreshScannerRender() {
    if (!appState.scanBaseCanvas) return;
    const bright = parseInt(document.getElementById("scanBright").value, 10) || 0;
    const contrast = parseInt(document.getElementById("scanContrast").value, 10) || 0;
    document.getElementById("scanBrightVal").textContent = String(bright);
    document.getElementById("scanContrastVal").textContent = String(contrast);

    const filtered = engines.applyScannerFilter(appState.scanBaseCanvas, appState.scanFilter, bright, contrast);
    appState.scanFilteredCanvas = filtered;

    const viewCanvas = document.getElementById("scannerCanvas");
    viewCanvas.width = filtered.width;
    viewCanvas.height = filtered.height;
    const ctx = viewCanvas.getContext("2d");
    ctx.drawImage(filtered, 0, 0);

    // Draw 4-corner perspective polygon overlay
    const pts = appState.scanCorners;
    if (pts.length === 4) {
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = Math.max(2, Math.round(filtered.width / 240));
      ctx.fillStyle = "rgba(37, 99, 235, 0.12)";
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const handleR = Math.max(10, Math.round(filtered.width / 42));
      pts.forEach((p, idx) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, handleR, 0, Math.PI * 2);
        ctx.fillStyle = "#2563eb";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${Math.max(11, Math.round(handleR * 0.9))}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(idx + 1), p.x, p.y);
      });
      ctx.restore();
    }
  }

  function stopScannerCamera() {
    if (appState.scanStream) {
      appState.scanStream.getTracks().forEach((t) => t.stop());
      appState.scanStream = null;
    }
    const overlay = document.getElementById("cameraOverlay");
    if (overlay) overlay.hidden = true;
  }

  function generateSampleAngledReceipt() {
    const c = document.createElement("canvas");
    c.width = 760;
    c.height = 960;
    const ctx = c.getContext("2d");
    // Desk backdrop
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(0, 0, c.width, c.height);

    // Tilted paper sheet
    ctx.save();
    ctx.translate(380, 480);
    ctx.rotate(-0.07);
    ctx.fillStyle = "#fffdf7";
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 24;
    ctx.fillRect(-245, -360, 490, 720);
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 28px Segoe UI, sans-serif";
    ctx.fillText("FILEFUSION STUDIO RECEIPT", -205, -290);
    ctx.font = "18px Consolas, monospace";
    const lines = [
      "Invoice #: FF-2026-8841",
      "Date:      Wednesday, Dec 2, 2026",
      "----------------------------------------",
      "1x Smart Document Scan            $0.00",
      "1x Perspective Homography         $0.00",
      "1x Target-Size Autopilot          $0.00",
      "1x Vault Encryption & Share       $0.00",
      "----------------------------------------",
      "TOTAL:                         VERIFIED",
      "",
      "Tip: Drag the 4 blue corners onto the",
      "paper edges, then press Apply Perspective",
      "Crop + Magic Color or Crisp B&W Doc!"
    ];
    lines.forEach((ln, i) => ctx.fillText(ln, -205, -225 + i * 36));
    ctx.restore();

    setScannerImage(c);
    // Pre-place corners slightly inset on tilted sheet so user can tweak or warp immediately
    appState.scanCorners = [
      { x: 112, y: 138 },
      { x: 598, y: 104 },
      { x: 648, y: 822 },
      { x: 162, y: 856 }
    ];
    refreshScannerRender();
    toast("Sample receipt loaded! Drag corners or click Apply Perspective Crop.", "info");
  }

  function renderScanBatch() {
    const list = document.getElementById("scanBatchList");
    document.getElementById("scanBatchCount").textContent = String(appState.scanBatch.length);
    if (appState.scanBatch.length === 0) {
      list.innerHTML = `<p class="muted-small">Add 1 or more scanned pages to export as PDF, DOCX, HTML, or Images.</p>`;
      return;
    }
    list.innerHTML = "";
    appState.scanBatch.forEach((item, idx) => {
      const box = document.createElement("div");
      box.className = "batch-thumb";
      box.innerHTML = `<img src="${item.thumbUrl}" alt="Scan ${idx + 1}"/><span class="pg-num">P${idx + 1}</span><button type="button" class="rm-btn">✕</button>`;
      box.querySelector(".rm-btn").addEventListener("click", () => {
        appState.scanBatch.splice(idx, 1);
        renderScanBatch();
      });
      list.appendChild(box);
    });
  }

  async function buildScannerOutput() {
    const pages = appState.scanBatch.length
      ? appState.scanBatch.map((b) => b.canvas)
      : (appState.scanFilteredCanvas ? [appState.scanFilteredCanvas] : []);

    if (pages.length === 0) throw new Error("Scan or load a photo first.");
    const docName = (document.getElementById("scanDocName").value || "Scanned_Document").trim().replace(/\.[^.]+$/, "");
    const fmt = document.getElementById("scanExportFormat").value;

    let blob, ext = fmt, mime = "application/pdf";
    if (fmt === "pdf") {
      blob = await engines.buildPdfFromCanvases(pages, 0.9, { title: docName });
    } else if (fmt === "docx") {
      blob = engines.createDocxBlob(docName, pages.map((_, i) => `Scanned Page ${i + 1} (${pages[i].width}x${pages[i].height}) captured via FileFusion Scanner.`));
      mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    } else if (fmt === "html") {
      blob = engines.createHtmlDocBlob(docName, pages, pages.map((_, i) => `Scanned Page ${i + 1}`));
      mime = "text/html";
    } else {
      if (pages.length === 1) {
        const enc = await engines.encodeCanvasBlob(pages[0], fmt, 0.92);
        blob = enc.blob;
        mime = enc.actualMime;
      } else {
        const entries = [];
        for (let i = 0; i < pages.length; i++) {
          const enc = await engines.encodeCanvasBlob(pages[i], fmt, 0.92);
          entries.push({ name: `${docName}_p${i + 1}.${fmt}`, data: new Uint8Array(await enc.blob.arrayBuffer()) });
        }
        blob = engines.createZipBlob(entries);
        ext = "zip";
        mime = "application/zip";
      }
    }

    return {
      name: `${docName}.${ext}`,
      mime,
      ext,
      blob,
      previewDataUrl: pages[0].toDataURL("image/jpeg", 0.72),
      pages: pages.length
    };
  }

  function initScannerEvents() {
    const canvas = document.getElementById("scannerCanvas");
    const getCanvasPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: ((cx - rect.left) / rect.width) * canvas.width,
        y: ((cy - rect.top) / rect.height) * canvas.height
      };
    };

    const down = (e) => {
      if (!appState.scanBaseCanvas) return;
      const p = getCanvasPos(e);
      const hitRadius = Math.max(24, canvas.width / 20);
      let best = -1, bestD = hitRadius;
      appState.scanCorners.forEach((c, idx) => {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < bestD) { bestD = d; best = idx; }
      });
      if (best !== -1) {
        e.preventDefault();
        appState.scanDragIdx = best;
      }
    };
    const move = (e) => {
      if (appState.scanDragIdx === -1) return;
      e.preventDefault();
      const p = getCanvasPos(e);
      appState.scanCorners[appState.scanDragIdx] = {
        x: Math.max(0, Math.min(canvas.width, p.x)),
        y: Math.max(0, Math.min(canvas.height, p.y))
      };
      refreshScannerRender();
    };
    const up = () => { appState.scanDragIdx = -1; };

    canvas.addEventListener("mousedown", down);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    canvas.addEventListener("touchstart", down, { passive: false });
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", up);

    document.getElementById("scanFileInput").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      for (let i = 0; i < files.length; i++) {
        const c = await engines.loadImageToCanvas(files[i]);
        if (i === 0) setScannerImage(c);
        if (files.length > 1) {
          appState.scanBatch.push({ canvas: c, thumbUrl: c.toDataURL("image/jpeg", 0.55) });
        }
      }
      if (files.length > 1) renderScanBatch();
      e.target.value = "";
    });

    document.getElementById("scanFromStorageBtn").addEventListener("click", () => {
      openStoragePicker(false, async (picked) => {
        if (!picked.length) return;
        const loaded = await engines.loadAnyFileToPages(picked[0]);
        if (loaded.canvases.length) setScannerImage(loaded.canvases[0]);
      });
    });

    document.getElementById("scanDemoBtn").addEventListener("click", generateSampleAngledReceipt);

    document.getElementById("scanCameraBtn").addEventListener("click", async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        toast("Live camera API unavailable here — upload a photo or try Sample Receipt.", "error");
        return;
      }
      try {
        appState.scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const video = document.getElementById("cameraVideo");
        video.srcObject = appState.scanStream;
        document.getElementById("cameraOverlay").hidden = false;
      } catch (err) {
        toast(`Camera permission denied or unavailable: ${err.message}`, "error");
      }
    });

    document.getElementById("captureFrameBtn").addEventListener("click", () => {
      const video = document.getElementById("cameraVideo");
      if (!video.videoWidth) return;
      const c = document.createElement("canvas");
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      setScannerImage(c);
      stopScannerCamera();
      toast("Photo captured into scanner!", "success");
    });

    document.getElementById("stopCameraBtn").addEventListener("click", stopScannerCamera);

    document.getElementById("resetCornersBtn").addEventListener("click", () => {
      if (appState.scanBaseCanvas) setScannerImage(appState.scanBaseCanvas);
    });

    document.getElementById("applyWarpBtn").addEventListener("click", () => {
      if (!appState.scanBaseCanvas) return toast("Load a photo first.", "error");
      const warped = engines.perspectiveWarp(appState.scanBaseCanvas, appState.scanCorners);
      setScannerImage(warped);
      // Reset corners to full rectangle after warp
      appState.scanCorners = [
        { x: 0, y: 0 },
        { x: warped.width, y: 0 },
        { x: warped.width, y: warped.height },
        { x: 0, y: warped.height }
      ];
      refreshScannerRender();
      toast("Perspective crop applied!", "success");
    });

    document.getElementById("rotateScanBtn").addEventListener("click", () => {
      if (!appState.scanBaseCanvas) return;
      setScannerImage(engines.rotateCanvas(appState.scanBaseCanvas, 90));
    });

    document.querySelectorAll("#scanFilterChips .filter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("#scanFilterChips .filter-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        appState.scanFilter = chip.getAttribute("data-filter");
        refreshScannerRender();
      });
    });

    document.getElementById("scanBright").addEventListener("input", refreshScannerRender);
    document.getElementById("scanContrast").addEventListener("input", refreshScannerRender);

    document.getElementById("addScanPageBtn").addEventListener("click", () => {
      if (!appState.scanFilteredCanvas) return toast("Scan or load a photo first.", "error");
      const snap = document.createElement("canvas");
      snap.width = appState.scanFilteredCanvas.width;
      snap.height = appState.scanFilteredCanvas.height;
      snap.getContext("2d").drawImage(appState.scanFilteredCanvas, 0, 0);
      appState.scanBatch.push({ canvas: snap, thumbUrl: snap.toDataURL("image/jpeg", 0.55) });
      renderScanBatch();
      toast(`Added page #${appState.scanBatch.length} to scan batch.`, "success");
    });

    document.getElementById("clearBatchBtn").addEventListener("click", () => {
      appState.scanBatch = [];
      renderScanBatch();
    });

    document.getElementById("saveScanToStorageBtn").addEventListener("click", async () => {
      try {
        const out = await buildScannerOutput();
        await store.saveFileToVault(appState.user.key, {
          name: out.name,
          mime: out.mime,
          ext: out.ext,
          blob: out.blob,
          previewDataUrl: out.previewDataUrl,
          tag: "scanned",
          pages: out.pages
        });
        await store.logActivity(appState.user.key, "SCAN", "Saved Scanned Document", `Scanned & saved "${out.name}" (${out.pages} page(s), filter: ${appState.scanFilter}).`);
        await refreshUserMetrics();
        toast(`Saved "${out.name}" to My Space!`, "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("downloadScanBtn").addEventListener("click", async () => {
      try {
        const out = await buildScannerOutput();
        triggerDownload(out.blob, out.name);
        await store.logActivity(appState.user.key, "SCAN", "Exported Scanned Document", `Downloaded scanned "${out.name}" (${out.pages} page(s)).`);
        await refreshUserMetrics();
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  // ------------------------------------------------------------------------
  // Side-by-Side Compare Controller
  // ------------------------------------------------------------------------
  async function loadCompareSide(side, fileEntry) {
    const loaded = await engines.loadAnyFileToPages(fileEntry);
    const data = { name: fileEntry.name, canvases: loaded.canvases, texts: loaded.texts };
    if (side === "A") {
      appState.compareA = data;
      document.getElementById("compareNameA").textContent = `${data.name} (${data.canvases.length} pg)`;
      document.getElementById("comparePageA").textContent = `${data.canvases.length} page(s)`;
    } else {
      appState.compareB = data;
      document.getElementById("compareNameB").textContent = `${data.name} (${data.canvases.length} pg)`;
      document.getElementById("comparePageB").textContent = `${data.canvases.length} page(s)`;
    }
    renderCompareViewports();
  }

  function renderCompareViewports() {
    const zoom = parseInt(document.getElementById("compareZoom").value, 10) / 100;
    document.getElementById("compareZoomVal").textContent = `${Math.round(zoom * 100)}%`;

    const paintPane = (vpId, doc) => {
      const vp = document.getElementById(vpId);
      if (!doc) return;
      vp.innerHTML = "";
      doc.canvases.forEach((c) => {
        const img = document.createElement("img");
        img.src = c.toDataURL("image/jpeg", 0.85);
        img.style.width = `${Math.round(520 * zoom)}px`;
        vp.appendChild(img);
      });
    };

    paintPane("compareViewportA", appState.compareA);
    paintPane("compareViewportB", appState.compareB);

    if (appState.compareA && appState.compareB) {
      const diffCanvas = document.getElementById("compareDiffCanvas");
      const stats = engines.computeCanvasDiff(appState.compareA.canvases[0], appState.compareB.canvases[0], diffCanvas);
      document.getElementById("compareSimilarity").textContent = `${stats.similarityPct}%`;
      document.getElementById("compareDiffSummary").textContent = `${stats.changedPixels.toLocaleString()} differing pixels on Page 1`;
      document.getElementById("compareDiffPanel").hidden = !document.getElementById("compareDiffToggle").checked;
    }
  }

  function initCompareEvents() {
    document.getElementById("compareInputA").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (f) await loadCompareSide("A", { name: f.name, mime: f.type, blob: f });
      e.target.value = "";
    });
    document.getElementById("compareInputB").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (f) await loadCompareSide("B", { name: f.name, mime: f.type, blob: f });
      e.target.value = "";
    });
    document.getElementById("compareStorageA").addEventListener("click", () => {
      openStoragePicker(false, async (picked) => { if (picked[0]) await loadCompareSide("A", picked[0]); });
    });
    document.getElementById("compareStorageB").addEventListener("click", () => {
      openStoragePicker(false, async (picked) => { if (picked[0]) await loadCompareSide("B", picked[0]); });
    });

    document.getElementById("compareZoom").addEventListener("input", renderCompareViewports);
    document.getElementById("compareDiffToggle").addEventListener("change", renderCompareViewports);

    const vpA = document.getElementById("compareViewportA");
    const vpB = document.getElementById("compareViewportB");
    let syncing = false;
    const syncScroll = (src, dst) => {
      if (!document.getElementById("compareSyncScroll").checked || syncing) return;
      syncing = true;
      dst.scrollTop = src.scrollTop;
      dst.scrollLeft = src.scrollLeft;
      requestAnimationFrame(() => { syncing = false; });
    };
    vpA.addEventListener("scroll", () => syncScroll(vpA, vpB));
    vpB.addEventListener("scroll", () => syncScroll(vpB, vpA));
  }

  // ------------------------------------------------------------------------
  // Fusion Flows (Automated Batch Pipeline)
  // ------------------------------------------------------------------------
  function initFlowsEvents() {
    const renderFlowQueue = () => {
      const el = document.getElementById("flowInputList");
      el.textContent = appState.flowFiles.length
        ? appState.flowFiles.map((f) => f.name).join(", ")
        : "No files queued yet.";
    };

    document.getElementById("flowDeviceInput").addEventListener("change", (e) => {
      const files = Array.from(e.target.files || []);
      appState.flowFiles = files.map((f) => ({ name: f.name, mime: f.type, blob: f }));
      renderFlowQueue();
      e.target.value = "";
    });

    document.getElementById("flowStorageBtn").addEventListener("click", () => {
      openStoragePicker(true, (picked) => {
        appState.flowFiles = picked;
        renderFlowQueue();
      });
    });

    document.getElementById("runFlowBtn").addEventListener("click", async () => {
      if (!appState.flowFiles.length) return toast("Select at least one input file for the flow.", "error");
      const logBox = document.getElementById("flowExecutionLog");
      logBox.innerHTML = "";
      const addLog = (msg) => {
        const div = document.createElement("div");
        div.className = "telemetry-step";
        div.textContent = msg;
        logBox.appendChild(div);
      };

      const doRotate = document.getElementById("flowRotateCheck").checked;
      const doWm = document.getElementById("flowWatermarkCheck").checked;
      const wmText = document.getElementById("flowWatermarkText").value || "FILEFUSION";
      const doCompress = document.getElementById("flowCompressCheck").checked;
      const targetKB = parseInt(document.getElementById("flowCompressKB").value, 10) || 350;
      const doProtect = document.getElementById("flowProtectCheck").checked;
      const pass = document.getElementById("flowProtectPass").value;

      try {
        let allCanvases = [];
        for (const f of appState.flowFiles) {
          addLog(`📥 Loaded "${f.name}"`);
          const loaded = await engines.loadAnyFileToPages(f);
          allCanvases.push(...loaded.canvases);
        }

        if (doRotate) {
          allCanvases = allCanvases.map((c) => engines.rotateCanvas(c, 90));
          addLog(`🔁 Rotated ${allCanvases.length} page(s) 90° CW`);
        }

        if (doWm) {
          allCanvases = allCanvases.map((c) => {
            const ctx = c.getContext("2d");
            ctx.save();
            ctx.globalAlpha = 0.25;
            ctx.fillStyle = "#1d4ed8";
            ctx.font = `bold ${Math.max(22, Math.round(c.width * 0.05))}px sans-serif`;
            ctx.textAlign = "center";
            ctx.translate(c.width / 2, c.height / 2);
            ctx.rotate(-Math.PI / 5);
            ctx.fillText(wmText, 0, 0);
            ctx.restore();
            return c;
          });
          addLog(`💧 Applied watermark "${wmText}"`);
        }

        let finalBlob;
        if (doCompress) {
          const res = await engines.compressToTargetSize(allCanvases, targetKB, "pdf");
          finalBlob = res.blob;
          addLog(`🗜️ Compressed via Autopilot (${res.passes} passes) → ${store.formatBytes(finalBlob.size)}`);
        } else {
          finalBlob = await engines.buildPdfFromCanvases(allCanvases, 0.9, { title: "FusionFlow_Output" });
          addLog(`📄 Built PDF (${store.formatBytes(finalBlob.size)})`);
        }

        let isProtected = false;
        let protectedPassHash = null;
        if (doProtect && pass) {
          protectedPassHash = await store.hashPassword(pass, "ff_doc_lock");
          isProtected = true;
          addLog(`🔒 Applied Vault Lock Protection`);
        }

        const outName = `FusionFlow_${Date.now().toString().slice(-4)}.pdf`;
        await store.saveFileToVault(appState.user.key, {
          name: outName,
          mime: "application/pdf",
          ext: "pdf",
          blob: finalBlob,
          previewDataUrl: allCanvases[0].toDataURL("image/jpeg", 0.65),
          tag: isProtected ? "protected" : "converted",
          isProtected,
          protectedPassHash,
          pages: allCanvases.length
        });

        await store.logActivity(appState.user.key, "PDF_OP", "Executed Fusion Flow", `Processed ${appState.flowFiles.length} file(s) → saved "${outName}" (${store.formatBytes(finalBlob.size)}).`);
        await refreshUserMetrics();
        addLog(`✅ Saved "${outName}" to My Space!`);
        toast("Fusion Flow completed & saved to My Space!", "success");
      } catch (err) {
        addLog(`❌ Error: ${err.message}`);
        toast(err.message, "error");
      }
    });
  }

  // ------------------------------------------------------------------------
  // My Space / Web Storage, Rename, Preview, Unlock & Share Vault
  // ------------------------------------------------------------------------
  function renderVaultGrid() {
    const grid = document.getElementById("vaultGrid");
    const q = (document.getElementById("vaultSearchInput").value || "").trim().toLowerCase();
    const f = appState.vaultFilter;

    const files = appState.vaultFiles.filter((item) => {
      const matchQ = !q || item.name.toLowerCase().includes(q);
      if (!matchQ) return false;
      if (f === "all") return true;
      if (f === "scanned") return item.tag === "scanned";
      if (f === "pdf") return item.ext === "pdf" || item.mime === "application/pdf";
      if (f === "image") return ["jpg", "jpeg", "png", "webp", "avif"].includes(item.ext);
      if (f === "office") return ["docx", "xlsx", "pptx", "html", "txt"].includes(item.ext);
      if (f === "protected") return item.isProtected;
      return true;
    });

    if (files.length === 0) {
      grid.innerHTML = `<div class="empty-stage" style="grid-column:1/-1;margin:2rem auto;">
        <div class="empty-ico">🗄️</div>
        <h4>No files in this view yet</h4>
        <p class="muted-small">Upload files, scan documents with the Photo Scanner, or run any PDF tool and save outputs to My Space.</p>
      </div>`;
      return;
    }

    grid.innerHTML = "";
    files.forEach((file) => {
      const card = document.createElement("article");
      card.className = "vault-card";
      const thumbHtml = file.previewDataUrl
        ? `<img src="${file.previewDataUrl}" alt="${escapeHtml(file.name)}"/>`
        : `<span class="doc-badge">${escapeHtml((file.ext || "DOC").toUpperCase())}</span>`;

      card.innerHTML = `
        <div class="vault-thumb">${thumbHtml}</div>
        <div class="vault-title">${file.isProtected ? "🔒 " : ""}${escapeHtml(file.name)}</div>
        <div class="vault-meta">
          <span>${store.formatBytes(file.size)} • ${file.pages || 1} pg • <strong style="text-transform:uppercase;">${escapeHtml(file.tag)}</strong></span>
          <span>Saved: ${escapeHtml(file.updatedFormatted)}</span>
        </div>
        <div class="vault-actions">
          <button type="button" class="btn btn-secondary btn-xs" data-act="preview">👁️ Open</button>
          <button type="button" class="btn btn-ghost btn-xs" data-act="rename">✏️ Rename</button>
          <button type="button" class="btn btn-ghost btn-xs" data-act="share">🔗 Share</button>
          <button type="button" class="btn btn-ghost btn-xs" data-act="dl">⬇️</button>
          <button type="button" class="btn btn-danger-soft btn-xs" data-act="del">🗑️</button>
        </div>`;

      card.querySelector(".vault-thumb").addEventListener("click", () => openPreviewModal(file));
      card.querySelector('[data-act="preview"]').addEventListener("click", () => openPreviewModal(file));
      card.querySelector('[data-act="rename"]').addEventListener("click", () => {
        appState.renameTargetId = file.id;
        document.getElementById("renameInput").value = file.name;
        openModal("renameModal");
      });
      card.querySelector('[data-act="share"]').addEventListener("click", () => openShareModal(file));
      card.querySelector('[data-act="dl"]').addEventListener("click", async () => {
        const blob = new Blob([file.bytes], { type: file.mime });
        triggerDownload(blob, file.name);
        await store.logActivity(appState.user.key, "VAULT", "Downloaded File", `Downloaded "${file.name}" from My Space.`);
        await refreshUserMetrics();
      });
      card.querySelector('[data-act="del"]').addEventListener("click", async () => {
        await store.deleteVaultFile(appState.user.key, file.id);
        await refreshUserMetrics();
        toast(`Deleted "${file.name}"`, "info");
      });
      grid.appendChild(card);
    });
  }

  async function openPreviewModal(file) {
    document.getElementById("previewModalTitle").textContent = `${file.isProtected ? "🔒 " : ""}${file.name}`;
    const body = document.getElementById("previewModalBody");

    if (file.isProtected) {
      body.innerHTML = `<div style="max-width:340px;margin:1rem auto;">
        <p class="form-hint">This document is protected. Enter its passcode to preview or unlock it.</p>
        <input type="password" id="unlockPreviewInput" placeholder="Enter passcode" style="width:100%;margin-bottom:0.75rem;" />
        <button type="button" id="unlockPreviewBtn" class="btn btn-primary btn-block">🔓 Unlock &amp; Preview</button>
      </div>`;
      openModal("previewModal");
      document.getElementById("unlockPreviewBtn").addEventListener("click", async () => {
        const pass = document.getElementById("unlockPreviewInput").value;
        const hash = await store.hashPassword(pass, "ff_doc_lock");
        if (hash !== file.protectedPassHash) {
          toast("Incorrect passcode.", "error");
          return;
        }
        file.isProtected = false;
        await store.updateVaultFileRecord(file);
        await store.logActivity(appState.user.key, "EDIT_SEC", "Unlocked Vault File", `Unlocked "${file.name}".`);
        await refreshUserMetrics();
        renderUnlockedPreview(file, body);
      });
      return;
    }

    renderUnlockedPreview(file, body);
    openModal("previewModal");
  }

  function renderUnlockedPreview(file, body) {
    const blob = new Blob([file.bytes], { type: file.mime });
    const url = URL.createObjectURL(blob);
    if (file.mime.startsWith("image/")) {
      body.innerHTML = `<img src="${url}" alt="${escapeHtml(file.name)}"/>`;
    } else if (file.mime === "application/pdf" || file.ext === "pdf") {
      body.innerHTML = `<iframe src="${url}" title="PDF Preview"></iframe>`;
    } else if (file.mime === "text/html" || file.ext === "html") {
      body.innerHTML = `<iframe src="${url}" title="HTML Preview"></iframe>`;
    } else if (file.previewDataUrl) {
      body.innerHTML = `<img src="${file.previewDataUrl}" alt="Preview"/><p class="muted-small">Created: ${escapeHtml(file.createdFormatted)}</p>`;
    } else {
      body.innerHTML = `<p class="muted-small">${escapeHtml(file.name)} (${store.formatBytes(file.size)}) — ready to download or open in FileFusion Tools.</p>`;
    }
  }

  function openShareModal(file) {
    const token = `filefusion://vault/${appState.user.key}/${file.id}?name=${encodeURIComponent(file.name)}`;
    document.getElementById("shareFileName").textContent = file.name;
    document.getElementById("shareFileMeta").textContent = `${store.formatBytes(file.size)} • Saved on ${file.updatedFormatted}`;
    document.getElementById("shareLinkInput").value = token;

    engines.drawShareQrMatrix(document.getElementById("shareQrCanvas"), token);

    const emailBody = encodeURIComponent(`Shared via FileFusion Document Studio\nFile: ${file.name}\nSize: ${store.formatBytes(file.size)}\nTimestamp: ${file.updatedFormatted}\nVault Token: ${token}`);
    document.getElementById("emailShareAnchor").href = `mailto:?subject=${encodeURIComponent("Shared File: " + file.name)}&body=${emailBody}`;

    const copyBtn = document.getElementById("copyShareLinkBtn");
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(token);
      } catch (_) {}
      await store.logActivity(appState.user.key, "VAULT", "Shared File Link", `Copied share token for "${file.name}".`);
      await refreshUserMetrics();
      toast("Share link copied to clipboard!", "success");
    };

    const nativeBtn = document.getElementById("nativeShareBtn");
    nativeBtn.onclick = async () => {
      const blob = new Blob([file.bytes], { type: file.mime });
      const shareFile = new File([blob], file.name, { type: file.mime });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [shareFile] })) {
        try {
          await navigator.share({ title: file.name, text: "Shared via FileFusion", files: [shareFile] });
          await store.logActivity(appState.user.key, "VAULT", "System Shared File", `Shared "${file.name}" via Web Share.`);
          await refreshUserMetrics();
          return;
        } catch (_) {}
      }
      toast("System file share unsupported in this browser — use Copy Link or Download HTML Share Card!", "info");
    };

    const cardBtn = document.getElementById("downloadSharePassBtn");
    cardBtn.onclick = async () => {
      const b64 = await blobToBase64(new Blob([file.bytes], { type: file.mime }));
      const cardHtml = `<!DOCTYPE html><html><head><meta charset="UTF-8"/><title>FileFusion Share Pass - ${escapeHtml(file.name)}</title>
        <style>body{font-family:system-ui,sans-serif;background:#eff6ff;display:flex;justify-content:center;padding:2rem}
        .card{background:#fff;border-radius:16px;padding:1.5rem;max-width:520px;box-shadow:0 10px 30px rgba(0,0,0,.1)}
        a.dl{display:inline-block;margin-top:1rem;padding:.7rem 1.2rem;background:#2563eb;color:#fff;border-radius:10px;text-decoration:none;font-weight:700}</style>
        </head><body><div class="card"><h2>📄 FileFusion Share Pass</h2><p><strong>File:</strong> ${escapeHtml(file.name)}</p>
        <p><strong>Shared By:</strong> ${escapeHtml(appState.user.username)}</p><p><strong>Date &amp; Time:</strong> ${escapeHtml(store.formatFullDateTime().full)}</p>
        <a class="dl" download="${escapeHtml(file.name)}" href="data:${escapeHtml(file.mime)};base64,${b64}">⬇️ Download Shared File</a></div></body></html>`;
      triggerDownload(new Blob([cardHtml], { type: "text/html" }), `${file.name}_SharePass.html`);
      await store.logActivity(appState.user.key, "VAULT", "Generated Share Card", `Created portable HTML Share Pass for "${file.name}".`);
      await refreshUserMetrics();
      toast("Downloaded portable HTML Share Card!", "success");
    };

    openModal("shareModal");
  }

  function blobToBase64(blob) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || "").split(",")[1] || "");
      reader.readAsDataURL(blob);
    });
  }

  // ------------------------------------------------------------------------
  // Activity & Real-Time Audit Timeline
  // ------------------------------------------------------------------------
  function renderActivityLog() {
    if (!appState.user) return;
    document.getElementById("auditAccName").textContent = appState.user.username;
    document.getElementById("auditAccCreated").textContent = appState.user.createdFormatted;
    document.getElementById("auditLastLogin").textContent = appState.user.lastLoginFormatted;
    document.getElementById("auditTotalEvents").textContent = String(appState.activities.length);

    const q = (document.getElementById("activitySearchInput").value || "").trim().toLowerCase();
    const cat = document.getElementById("activityTypeFilter").value;
    const filtered = appState.activities.filter((a) => {
      const mCat = cat === "all" || a.category === cat;
      const mQ = !q || a.action.toLowerCase().includes(q) || a.details.toLowerCase().includes(q) || a.formattedTime.toLowerCase().includes(q);
      return mCat && mQ;
    });

    const timeline = document.getElementById("activityTimeline");
    if (filtered.length === 0) {
      timeline.innerHTML = `<p class="muted-small">No matching activity records.</p>`;
      return;
    }

    const icoMap = {
      ACCOUNT: "👤",
      SCAN: "📷",
      COMPRESS: "🗜️",
      CONVERT: "🔄",
      PDF_OP: "🛠️",
      EDIT_SEC: "🔒",
      VAULT: "🗄️"
    };

    timeline.innerHTML = "";
    filtered.forEach((act) => {
      const row = document.createElement("div");
      row.className = "activity-row";
      row.innerHTML = `
        <div class="activity-left">
          <span class="activity-ico">${icoMap[act.category] || "📌"}</span>
          <div>
            <strong>${escapeHtml(act.action)}</strong>
            <p>${escapeHtml(act.details)}</p>
          </div>
        </div>
        <div class="activity-time">
          <div>${escapeHtml(act.datePart)}</div>
          <small>${escapeHtml(act.timePart)}</small>
        </div>`;
      timeline.appendChild(row);
    });
  }

  // ------------------------------------------------------------------------
  // Shared Modals & Storage Picker
  // ------------------------------------------------------------------------
  function openModal(id) {
    document.getElementById(id).hidden = false;
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
  }

  function openStoragePicker(multi, callback) {
    appState.pickerMulti = multi;
    appState.pickerCallback = callback;
    const list = document.getElementById("storagePickerList");
    if (appState.vaultFiles.length === 0) {
      list.innerHTML = `<p class="muted-small">Your My Space vault is empty. Upload or scan a file first, or browse from your device.</p>`;
    } else {
      list.innerHTML = "";
      appState.vaultFiles.forEach((f) => {
        const label = document.createElement("label");
        label.className = "picker-item";
        label.innerHTML = `
          <input type="${multi ? "checkbox" : "radio"}" name="storagePickItem" value="${f.id}" />
          <div>
            <strong>${f.isProtected ? "🔒 " : ""}${escapeHtml(f.name)}</strong>
            <div class="muted-small">${store.formatBytes(f.size)} • ${escapeHtml(f.updatedFormatted)}</div>
          </div>`;
        list.appendChild(label);
      });
    }
    openModal("storagePickerModal");
  }

  // ------------------------------------------------------------------------
  // Bootstrap
  // ------------------------------------------------------------------------
  async function boot() {
    appState.toolsCtrl = global.FileFusionTools.createToolsController({
      navigateTo,
      toast,
      triggerDownload,
      openStoragePicker,
      openShareModal,
      refreshUserMetrics,
      getCurrentUser: () => appState.user
    });
    appState.toolsCtrl.init();

    initScannerEvents();
    initCompareEvents();
    initFlowsEvents();
    renderDashboardTools();

    // Theme Switchers (Auth + Topbar)
    document.querySelectorAll("[data-theme-btn]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.getAttribute("data-theme-btn")));
    });

    // Auth Tabs
    document.querySelectorAll(".auth-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchAuthTab(tab.getAttribute("data-auth-tab")));
    });

    // Sign Up
    document.getElementById("signupForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("signupError");
      errBox.hidden = true;
      try {
        const u = document.getElementById("signupUsername").value;
        const p = document.getElementById("signupPassword").value;
        const th = document.getElementById("signupTheme").value;
        const acc = await store.createAccount(u, p, th);
        e.target.reset();
        await enterAppSession(acc);
        toast(`Welcome ${acc.username}! Account created.`, "success");
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });

    // Sign In
    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("loginError");
      errBox.hidden = true;
      try {
        const u = document.getElementById("loginUsername").value;
        const p = document.getElementById("loginPassword").value;
        const acc = await store.loginAccount(u, p);
        e.target.reset();
        await enterAppSession(acc);
        toast(`Signed in as ${acc.username}.`, "success");
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });

    // Topbar Account Dropdown
    document.getElementById("accountBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const dd = document.getElementById("accountDropdown");
      dd.hidden = !dd.hidden;
    });
    document.addEventListener("click", (e) => {
      const wrap = document.querySelector(".account-menu-wrap");
      if (wrap && !wrap.contains(e.target)) {
        document.getElementById("accountDropdown").hidden = true;
      }
    });

    document.getElementById("addAnotherAccBtn").addEventListener("click", () => {
      document.getElementById("accountDropdown").hidden = true;
      signOutToPortal("signup");
    });

    document.getElementById("signOutBtn").addEventListener("click", async () => {
      if (appState.user) {
        await store.logActivity(appState.user.key, "ACCOUNT", "Signed Out", `Signed out of "${appState.user.username}".`);
      }
      document.getElementById("accountDropdown").hidden = true;
      signOutToPortal("login");
    });

    document.getElementById("confirmSwitchBtn").addEventListener("click", async () => {
      const errBox = document.getElementById("switchTargetErr");
      errBox.hidden = true;
      try {
        const pass = document.getElementById("switchTargetPass").value;
        const acc = await store.loginAccount(appState.switchTargetUsername, pass);
        closeModal("switchVerifyModal");
        await enterAppSession(acc);
        toast(`Switched to ${acc.username}.`, "success");
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    });

    // Navigation & Quick Tool Links
    document.querySelectorAll("[data-nav]").forEach((el) => {
      el.addEventListener("click", () => navigateTo(el.getAttribute("data-nav")));
    });
    document.querySelectorAll("[data-open-tool]").forEach((el) => {
      el.addEventListener("click", () => {
        navigateTo("tools");
        appState.toolsCtrl.selectTool(el.getAttribute("data-open-tool"));
      });
    });

    document.getElementById("mobileMenuBtn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
    });

    // Dashboard tool search & category filters
    let currentCat = "all";
    document.querySelectorAll("#toolCategoryPills .cat-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#toolCategoryPills .cat-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        currentCat = pill.getAttribute("data-cat");
        renderDashboardTools(currentCat, document.getElementById("toolSearchInput").value);
      });
    });
    document.getElementById("toolSearchInput").addEventListener("input", (e) => {
      renderDashboardTools(currentCat, e.target.value);
    });

    // Vault upload, search & filters
    document.getElementById("vaultUploadInput").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      for (const f of files) {
        let previewDataUrl = null;
        if (f.type.startsWith("image/")) {
          const c = await engines.loadImageToCanvas(f);
          previewDataUrl = c.toDataURL("image/jpeg", 0.65);
        }
        await store.saveFileToVault(appState.user.key, {
          name: f.name,
          mime: f.type || "application/octet-stream",
          ext: f.name.includes(".") ? f.name.split(".").pop().toLowerCase() : "bin",
          blob: f,
          previewDataUrl,
          tag: "uploaded",
          pages: 1
        });
        await store.logActivity(appState.user.key, "VAULT", "Uploaded File", `Uploaded "${f.name}" (${store.formatBytes(f.size)}) to My Space.`);
      }
      await refreshUserMetrics();
      if (files.length) toast(`Uploaded ${files.length} file(s) to My Space!`, "success");
      e.target.value = "";
    });

    document.getElementById("vaultSearchInput").addEventListener("input", renderVaultGrid);
    document.querySelectorAll("#vaultFilterPills .cat-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        document.querySelectorAll("#vaultFilterPills .cat-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        appState.vaultFilter = pill.getAttribute("data-vfilter");
        renderVaultGrid();
      });
    });

    // Activity search & CSV export
    document.getElementById("activitySearchInput").addEventListener("input", renderActivityLog);
    document.getElementById("activityTypeFilter").addEventListener("change", renderActivityLog);
    document.getElementById("exportActivityCsvBtn").addEventListener("click", () => {
      const rows = [["Weekday & Date", "Time", "Category", "Action", "Details"]];
      appState.activities.forEach((a) => {
        rows.push([a.datePart, a.timePart, a.category, a.action, a.details]);
      });
      const csv = rows.map((r) => r.map((c) => `"${String(c || "").replace(/"/g, '""')}"`).join(",")).join("\n");
      triggerDownload(new Blob([csv], { type: "text/csv" }), `FileFusion_Activity_${appState.user.username}.csv`);
    });

    // Modal close buttons
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
    });

    document.getElementById("confirmRenameBtn").addEventListener("click", async () => {
      try {
        const newName = document.getElementById("renameInput").value;
        await store.renameVaultFile(appState.user.key, appState.renameTargetId, newName);
        closeModal("renameModal");
        await refreshUserMetrics();
        toast("File renamed!", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("confirmStoragePickBtn").addEventListener("click", () => {
      const checked = Array.from(document.querySelectorAll('input[name="storagePickItem"]:checked')).map((el) => el.value);
      const picked = appState.vaultFiles
        .filter((f) => checked.includes(f.id))
        .map((f) => ({
          id: f.id,
          name: f.name,
          mime: f.mime,
          size: f.size,
          bytes: f.bytes,
          blob: new Blob([f.bytes], { type: f.mime }),
          isProtected: f.isProtected,
          protectedPassHash: f.protectedPassHash
        }));
      closeModal("storagePickerModal");
      if (appState.pickerCallback && picked.length) {
        appState.pickerCallback(picked);
      }
    });

    // Clock tick
    updateLiveClocks();
    setInterval(updateLiveClocks, 1000);

    // Ask browser / Android WebView for persistent storage up to 1 GB
    store.requestPersistentStorage();

    // Check existing session
    const activeAcc = store.getActiveAccount();
    if (activeAcc) {
      await enterAppSession(activeAcc);
    } else {
      renderAuthAccountsList();
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})(window);
