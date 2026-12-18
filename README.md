# FileFusion — Smart Document Scanner & PDF Studio

**FileFusion** is a responsive, zero-build **HTML, CSS, and vanilla JavaScript** document scanner, converter, editor, comparator, and personal web storage vault. It brings iLovePDF-style document operations together with a 4-corner perspective photo scanner, multi-account access, 1 GB client-side storage, real-time timestamped audit logging, and mobile/APK-ready ergonomics.

---

## Key Features

### 1. Multi-Account Vault, Greetings & Themes
- **Multi-Account System**: Register multiple accounts with username and salted password hashing, switch accounts from the topbar or login portal, and keep every account's files and activity completely isolated.
- **Time-Based Greetings & Live Clock**: Dynamic greetings (`Good Morning`, `Good Afternoon`, `Good Evening`, `Good Night`) with live weekday, calendar date, and clock.
- **3 Curated Themes**:
  1. **White Light** (`light`) — Crisp studio white surface
  2. **Light Blue** (`blue`) — Airy sky-blue palette
  3. **Dark Shade** (`dark`) — Midnight obsidian dark mode

### 2. Smart Photo & Document Scanner
- Live camera capture (`getUserMedia`), device photo upload, Web Storage import, or a built-in angled receipt demo.
- **4-Corner Perspective Homography Crop**: Drag the 4 corner handles onto document edges and flatten angled photos into crisp rectangular scans.
- **Enhancement Filters**: `Original`, `Magic Color`, `Crisp B&W Doc`, `Grayscale`, and `Whiteboard Boost` plus Brightness & Contrast sliders.
- **Multi-Page Batch Export**: Build multi-page scan batches and export or save to My Space as **PDF**, **DOCX**, **HTML**, **JPG**, **AVIF**, or **PNG**.

### 3. Complete iLovePDF-Style Toolkit (Device + Web Storage Inputs)
Every tool supports **Browse Device** (drag-and-drop or file picker) **and Browse Web Storage** (`My Space`), plus **Custom Page Selection / Page Ranges** (`all`, `odd`, `even`, `1-3, 5`, or clickable visual page thumbnails):
- **Merge PDF** — Combine multiple PDFs, images, and documents in custom order.
- **Split PDF** — Split by custom ranges (`1-2; 3-4`), fixed intervals, or single pages.
- **Extract Pages & Text** — Extract selected page ranges to PDF, JPG ZIP, `.txt`, or `.docx`.
- **Compress (Custom Target Size)** — Enter an exact KB/MB budget and let the autopilot binary-search optimizer hit your target size.
- **Bidirectional Convert** — Convert **PDF ↔ JPG, JPEG, AVIF, PNG, WebP, Word (`.docx`), Excel (`.xlsx`), PowerPoint (`.pptx`), HTML (`.html`), and Plain Text (`.txt`)**.
- **Edit** — Overlay custom annotations and status stamps (`APPROVED`, `CONFIDENTIAL`, `PAID`, `DRAFT`).
- **Sign** — Interactive signature pad (draw with mouse/touch or render typed cursive signatures).
- **Rotate** — Rotate selected page ranges 90° CW, 90° CCW, or 180°.
- **Watermark** — Diagonal, tiled grid, or footer watermarks with adjustable opacity.
- **Crop** — Margin trim or aspect presets (`A4`, `1:1`, `16:9`).
- **Organize** — Visually select, reorder, and rebuild pages.
- **Protect & Unlock** — Set vault passcode protection or unlock protected documents.
- **Repair PDF** — Inspect malformed headers/xref/EOF markers and rebuild a clean ISO-compliant PDF.

### 4. Top 6 Masterpiece Innovations
1. **4-Corner Perspective Warp & Magic Ink Enhance**
2. **Target-Size Compression Autopilot** (exact KB/MB binary-search loop)
3. **Synchronized Side-by-Side Compare & Visual Pixel Diff Heatmap** (with similarity percentage score)
4. **Smart Text / Transcript & Page Range Extractor**
5. **Fusion Flows** — Automated multi-step pipeline builder (Rotate → Watermark → Compress → Protect)
6. **QR Share Vault & Portable Share Pass** — System Web Share, copyable vault link, visual QR matrix, email intent, and downloadable self-contained HTML Share Pass

### 5. 1 GB Personal Web Storage & Timestamped Activity Log
- **1 GB Client-Side Space (`My Space`)**: Uses **IndexedDB** (`FileFusionVaultDB`) with `navigator.storage.persist()` requested automatically so large PDFs and high-resolution scanned photos fit within the **1 GB** vault quota (note: browsers restrict `localStorage` itself to ~5–10 MB, so IndexedDB handles binary storage while `localStorage` stores lightweight account metadata and fallback records).
- **File Management**: Preview, Rename, Download, Delete, Unlock, and Share any saved or scanned file.
- **Real-Time Audit Log**: Tracks account creation date/day/time, sign-ins, scans, compressions, conversions, renames, shares, and deletions with exact weekday, date, and time, plus 1-click **Export Audit CSV**.

---

## Project Structure

```text
FileFusion/
├── index.html          # Main responsive HTML shell & mobile bottom navigation
├── styles.css          # 3 themes (White Light, Light Blue, Dark Shade) + APK/mobile breakpoints
├── README.md           # Documentation & APK packaging guide
└── js/
    ├── store.js        # Multi-account auth, 1 GB IndexedDB vault, & timestamped activity log
    ├── engines.js      # Pure-JS PDF, ZIP/OOXML (.docx/.xlsx/.pptx), warp, compress & diff engines
    ├── tools.js        # Unified controller for all PDF & document tools
    └── app.js          # App bootstrap, scanner, compare, Fusion Flows, storage & audit UI
```

---

## Running Locally

Because FileFusion uses standard `<script defer>` files without ES-module CORS restrictions, you can:
1. Double-click `index.html` to open it directly in Chrome, Edge, Firefox, or Safari, **or**
2. Serve the folder with any static server (recommended for live camera permissions on `localhost`):
   ```bash
   npx serve .
   ```

---

## Converting FileFusion to an Android APK

FileFusion is built with `viewport-fit=cover`, safe-area inset padding, `40px–48px` touch targets, zero horizontal overflow, and a mobile bottom navigation bar so it adapts cleanly inside an Android WebView APK:

### Option A: Capacitor (Recommended)
```bash
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init FileFusion com.filefusion.studio --web-dir .
npx cap add android
npx cap open android
```
*(In `android/app/src/main/AndroidManifest.xml`, add `<uses-permission android:name="android.permission.CAMERA" />` if you want live camera scanning inside the APK.)*

### Option B: Cordova / WebIntoApp / PWABuilder
Point the web root directory to `FileFusion/` (with `index.html` as the entry point) and enable DOM Storage + Camera permissions in the WebView settings.


Feedbacks are always welcomed


Developed by 

AKSHARA💜