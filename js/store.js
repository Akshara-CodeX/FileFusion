/* ==========================================================================
   FileFusion — Store, Multi-Account Auth, IndexedDB Vault & Audit Logger
   ========================================================================== */
(function (global) {
  "use strict";

  const DB_NAME = "FileFusionVaultDB";
  const DB_VERSION = 1;
  const ACCOUNTS_KEY = "ff_accounts_v1";
  const SESSION_KEY = "ff_active_user_v1";
  const VALID_THEMES = ["light", "blue", "dark"];
  const MAX_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB client-side vault space

  // Request persistent browser/WebView storage so IndexedDB can hold up to 1 GB safely
  async function requestPersistentStorage() {
    if (global.navigator && global.navigator.storage && global.navigator.storage.persist) {
      try {
        return await global.navigator.storage.persist();
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  function formatFullDateTime(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const datePart = d.toLocaleDateString(undefined, {
      weekday: "long",
      year: "numeric",
      month: "short",
      day: "numeric"
    });
    const timePart = d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    return {
      iso: d.toISOString(),
      datePart,
      timePart,
      full: `${datePart} • ${timePart}`
    };
  }

  function getTimeGreeting(dateInput) {
    const h = (dateInput ? new Date(dateInput) : new Date()).getHours();
    if (h >= 5 && h < 12) return "Good Morning";
    if (h >= 12 && h < 17) return "Good Afternoon";
    if (h >= 17 && h < 21) return "Good Evening";
    return "Good Night";
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  // Pure JS fallback hash (FNV-1a 64-bit style hex) when crypto.subtle is unavailable on file://
  function fallbackHash(str) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return ("00000000" + (h1 >>> 0).toString(16)).slice(-8) +
           ("00000000" + (h2 >>> 0).toString(16)).slice(-8);
  }

  async function hashPassword(password, salt) {
    const input = `${salt}::${password}`;
    if (global.crypto && global.crypto.subtle) {
      try {
        const enc = new TextEncoder().encode(input);
        const buf = await global.crypto.subtle.digest("SHA-256", enc);
        return Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      } catch (_) {
        return fallbackHash(input);
      }
    }
    return fallbackHash(input);
  }

  // IndexedDB wrapper with localStorage fallback if IDB fails
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!global.indexedDB) {
        resolve(null);
        return;
      }
      try {
        const req = global.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains("files")) {
            const fs = db.createObjectStore("files", { keyPath: "id" });
            fs.createIndex("owner", "owner", { unique: false });
          }
          if (!db.objectStoreNames.contains("activities")) {
            const act = db.createObjectStore("activities", { keyPath: "id" });
            act.createIndex("owner", "owner", { unique: false });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function abToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToAb(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  async function idbPut(storeName, record) {
    const db = await openDB();
    if (!db) {
      const lsKey = `ff_ls_${storeName}`;
      const copy = { ...record };
      if (copy.bytes instanceof ArrayBuffer) {
        copy._bytesB64 = abToB64(copy.bytes);
        delete copy.bytes;
      }
      const list = JSON.parse(localStorage.getItem(lsKey) || "[]").filter((r) => r.id !== record.id);
      list.push(copy);
      localStorage.setItem(lsKey, JSON.stringify(list));
      return record;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(storeName, id) {
    const db = await openDB();
    if (!db) {
      const lsKey = `ff_ls_${storeName}`;
      const list = JSON.parse(localStorage.getItem(lsKey) || "[]").filter((r) => r.id !== id);
      localStorage.setItem(lsKey, JSON.stringify(list));
      return;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbGetByOwner(storeName, owner) {
    const db = await openDB();
    if (!db) {
      const lsKey = `ff_ls_${storeName}`;
      return JSON.parse(localStorage.getItem(lsKey) || "[]")
        .filter((r) => r.owner === owner)
        .map((r) => {
          if (r._bytesB64 && !r.bytes) {
            r.bytes = b64ToAb(r._bytesB64);
            delete r._bytesB64;
          }
          return r;
        });
    }
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readonly");
      const idx = tx.objectStore(storeName).index("owner");
      const req = idx.getAll(owner);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  }

  function loadAccountsMap() {
    try {
      return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "{}");
    } catch (_) {
      return {};
    }
  }

  function saveAccountsMap(map) {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(map));
  }

  function getAccountsList() {
    const map = loadAccountsMap();
    return Object.values(map).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  }

  function getActiveUsername() {
    return localStorage.getItem(SESSION_KEY) || null;
  }

  function getActiveAccount() {
    const u = getActiveUsername();
    if (!u) return null;
    const map = loadAccountsMap();
    return map[u.toLowerCase()] || null;
  }

  function setSession(username) {
    if (username) {
      localStorage.setItem(SESSION_KEY, username.toLowerCase());
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  }

  async function logActivity(owner, category, action, details) {
    const ts = formatFullDateTime();
    const record = {
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      owner: owner.toLowerCase(),
      category, // ACCOUNT | SCAN | COMPRESS | CONVERT | PDF_OP | EDIT_SEC | VAULT
      action,
      details: details || "",
      timestampIso: ts.iso,
      formattedTime: ts.full,
      datePart: ts.datePart,
      timePart: ts.timePart
    };
    await idbPut("activities", record);
    return record;
  }

  async function createAccount(username, password, theme) {
    const cleanName = (username || "").trim();
    if (cleanName.length < 2) throw new Error("Username must be at least 2 characters.");
    if (!password || password.length < 4) throw new Error("Password must be at least 4 characters.");
    const key = cleanName.toLowerCase();
    const map = loadAccountsMap();
    if (map[key]) throw new Error("An account with this username already exists.");

    const salt = Math.random().toString(36).slice(2, 12);
    const passwordHash = await hashPassword(password, salt);
    const ts = formatFullDateTime();
    const chosenTheme = VALID_THEMES.includes(theme) ? theme : "light";

    const account = {
      key,
      username: cleanName,
      salt,
      passwordHash,
      theme: chosenTheme,
      createdAt: ts.iso,
      createdFormatted: ts.full,
      lastLoginAt: ts.iso,
      lastLoginFormatted: ts.full
    };
    map[key] = account;
    saveAccountsMap(map);
    setSession(key);
    await logActivity(key, "ACCOUNT", "Account Created", `Registered new FileFusion vault "${cleanName}" with ${chosenTheme} theme.`);
    return account;
  }

  async function loginAccount(username, password) {
    const key = (username || "").trim().toLowerCase();
    const map = loadAccountsMap();
    const acc = map[key];
    if (!acc) throw new Error("Account not found. Check username or create a new account.");
    const checkHash = await hashPassword(password, acc.salt);
    if (checkHash !== acc.passwordHash) throw new Error("Incorrect password for this account.");

    const ts = formatFullDateTime();
    acc.lastLoginAt = ts.iso;
    acc.lastLoginFormatted = ts.full;
    map[key] = acc;
    saveAccountsMap(map);
    setSession(key);
    await logActivity(key, "ACCOUNT", "Signed In", `Unlocked account "${acc.username}".`);
    return acc;
  }

  function updateAccountTheme(usernameKey, theme) {
    if (!VALID_THEMES.includes(theme)) return;
    const map = loadAccountsMap();
    if (map[usernameKey]) {
      map[usernameKey].theme = theme;
      saveAccountsMap(map);
    }
  }

  async function saveFileToVault(ownerKey, filePayload) {
    const ts = formatFullDateTime();
    const blob = filePayload.blob;
    const arrayBuffer = blob ? await blob.arrayBuffer() : filePayload.bytes;
    const byteLength = arrayBuffer ? arrayBuffer.byteLength : (filePayload.size || 0);
    const record = {
      id: filePayload.id || `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      owner: ownerKey.toLowerCase(),
      name: filePayload.name,
      mime: filePayload.mime || "application/octet-stream",
      ext: filePayload.ext || "bin",
      size: byteLength,
      bytes: arrayBuffer,
      previewDataUrl: filePayload.previewDataUrl || null,
      tag: filePayload.tag || "document", // scanned | converted | compressed | protected | uploaded
      protectedPassHash: filePayload.protectedPassHash || null,
      isProtected: Boolean(filePayload.isProtected),
      pages: filePayload.pages || 1,
      createdAt: ts.iso,
      createdFormatted: ts.full,
      updatedAt: ts.iso,
      updatedFormatted: ts.full
    };
    await idbPut("files", record);
    return record;
  }

  async function getVaultFiles(ownerKey) {
    const list = await idbGetByOwner("files", ownerKey.toLowerCase());
    return list.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }

  async function getVaultFileById(ownerKey, fileId) {
    const list = await getVaultFiles(ownerKey);
    return list.find((f) => f.id === fileId) || null;
  }

  async function renameVaultFile(ownerKey, fileId, newName) {
    const file = await getVaultFileById(ownerKey, fileId);
    if (!file) throw new Error("File not found.");
    const oldName = file.name;
    const clean = (newName || "").trim();
    if (!clean) throw new Error("File name cannot be empty.");
    const ts = formatFullDateTime();
    file.name = clean;
    file.updatedAt = ts.iso;
    file.updatedFormatted = ts.full;
    await idbPut("files", file);
    await logActivity(ownerKey, "VAULT", "Renamed File", `Renamed "${oldName}" → "${clean}".`);
    return file;
  }

  async function updateVaultFileRecord(record) {
    const ts = formatFullDateTime();
    record.updatedAt = ts.iso;
    record.updatedFormatted = ts.full;
    await idbPut("files", record);
    return record;
  }

  async function deleteVaultFile(ownerKey, fileId) {
    const file = await getVaultFileById(ownerKey, fileId);
    if (!file) return;
    await idbDelete("files", fileId);
    await logActivity(ownerKey, "VAULT", "Deleted File", `Removed "${file.name}" (${formatBytes(file.size)}) from My Space.`);
  }

  async function getActivities(ownerKey) {
    const list = await idbGetByOwner("activities", ownerKey.toLowerCase());
    return list.sort((a, b) => new Date(b.timestampIso) - new Date(a.timestampIso));
  }

  global.FileFusionStore = {
    MAX_QUOTA_BYTES,
    VALID_THEMES,
    formatFullDateTime,
    getTimeGreeting,
    formatBytes,
    hashPassword,
    getAccountsList,
    getActiveUsername,
    getActiveAccount,
    setSession,
    createAccount,
    loginAccount,
    updateAccountTheme,
    logActivity,
    saveFileToVault,
    getVaultFiles,
    getVaultFileById,
    renameVaultFile,
    updateVaultFileRecord,
    deleteVaultFile,
    getActivities,
    requestPersistentStorage
  };
})(window);
