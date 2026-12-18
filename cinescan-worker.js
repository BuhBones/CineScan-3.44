async function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sendMessageWhenReady(tabId, message) {
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (error) {
      lastError = error;
      if (attempt < 3) await wait(80 * (attempt + 1));
    }
  }
  throw lastError || new Error("CineScan content script did not respond.");
}

async function activateCineScan(tabId, messageType) {
  try {
    await ensureContentScript(tabId);
    await sendMessageWhenReady(tabId, { type: messageType });
  } catch (error) {
    // Restricted pages, closed tabs, and page-navigation races should not leave
    // an unhandled service-worker error in chrome://extensions.
    console.warn("[CineScan] Could not activate on this tab:", error?.message || error);
  }
}

chrome.action.onClicked.addListener((tab) => {
  if (!tab.id) return;
  void activateCineScan(tab.id, "FSO_TOGGLE_APP");
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab?.id) return;
  const map = {
    "toggle-toolbar": "FSO_TOGGLE_TOOLBAR",
    "toggle-overlay": "FSO_TOGGLE_OVERLAY",
    "screenshot-both": "FSO_SCREENSHOT_BOTH"
  };
  const messageType = map[command];
  if (!messageType) return;
  void activateCineScan(tab.id, messageType);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "FSO_GET_COMMAND_SHORTCUTS") {
    chrome.commands.getAll(commands => {
      if (chrome.runtime.lastError) { sendResponse({ ok:false, commands:[] }); return; }
      sendResponse({ ok:true, commands:commands || [] });
    });
    return true;
  }

  if (message?.type === "FSO_CAPTURE_VISIBLE_TAB") {
    const windowId = sender.tab?.windowId;
    chrome.tabs.captureVisibleTab(windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      sendResponse({ ok: true, dataUrl });
    });
    return true;
  }

  if (message?.type === "FSO_DOWNLOAD_FILE") {
    chrome.downloads.download({
      url: message.url,
      filename: message.filename,
      saveAs: Boolean(message.saveAs),
      conflictAction: "uniquify"
    }, downloadId => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      chrome.downloads.search({ id: downloadId }, items => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: true, downloadId });
          return;
        }
        const item = Array.isArray(items) ? items[0] : null;
        sendResponse({ ok: true, downloadId, filename: item?.filename || "" });
      });
    });
    return true;
  }

  if (message?.type === "FSO_SHOW_SAVE_DIRECTORY") {
    (async () => {
      try {
        const downloadId = Number(message.downloadId);
        if (Number.isFinite(downloadId) && downloadId > 0) {
          const items = await chrome.downloads.search({ id: downloadId });
          const item = items?.[0];
          if (item?.state === "complete" && item.exists !== false) {
            await chrome.downloads.show(downloadId);
            sendResponse({ ok: true, revealed: "file" });
            return;
          }
        }
        await chrome.downloads.showDefaultFolder();
        sendResponse({ ok: true, revealed: "downloads" });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || String(error) });
      }
    })();
    return true;
  }
});

async function ensureContentScript(tabId) {
  let cineScanReady = false;
  try {
    await chrome.tabs.sendMessage(tabId, { type: "FSO_PING" });
    cineScanReady = true;
  } catch (_) {}

  let timelineReady = false;
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: "CINESCAN_PING_TIMELINE_CAPTURE" });
    timelineReady = Boolean(response?.ok);
  } catch (_) {}

  if (!timelineReady) {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["timeline-capture.css", "theme-tokens.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["timeline-capture.js"] });
  }
  if (!cineScanReady) {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["content.css", "theme-tokens.css", "gif-maker.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["gif-maker.js"] });
  }
}

/* Timeline Capture 0.85 background integration */
const DEFAULT_SETTINGS = {
  enabled: false,
  intervalSeconds: 5,
  captureSize: "medium",
  captureFormat: "jpeg",
  fastCaptureHoldMs: -1,
  panelPosition: null
};

const DB_NAME = "cinescan-capture-timeline-extension";
const DB_VERSION = 1;
const STORE_NAME = "frames";
const PENDING_SEEK_PREFIX = "captureTimelinePendingSeek:";
const SOURCE_LAUNCH_PREFIX = "captureTimelineSourceLaunch:";

const IMAGE_BANK_DB_NAME = "CineScanImageBankPG";
const IMAGE_BANK_DB_VERSION = 1;
const IMAGE_BANK_MOVIES_STORE = "movies";
const IMAGE_BANK_IMAGES_STORE = "images";
const TIMELINE_BANK_MOVIE_PREFIX = "timeline-bank:";
const DEBUG_LOG_KEY = "timelineCaptureDebugLog";
const DEBUG_LOG_MAX = 500;
let debugWriteChain = Promise.resolve();

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get("captureTimelineSettings");
  if (!current.captureTimelineSettings) {
    await chrome.storage.local.set({ captureTimelineSettings: DEFAULT_SETTINGS });
  }

  try {
    await navigator.storage?.persist?.();
  } catch (error) {
    console.warn("Timeline Capture could not request persistent storage.", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = String(message?.type || "");
  if (!type.startsWith("CSCT_")) return false;
  void handleMessage(message, sender)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => {
      console.warn("Timeline Capture background action failed.", error);
      sendResponse({ ok: false, error: error?.message || String(error) });
    });
  return true;
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case "CSCT_CAPTURE_VISIBLE_TAB_FRAME":
      return captureVisibleTabFrame(sender);

    case "CSCT_CAPTURE_VISIBLE_TAB_FAST":
      return captureVisibleTabFast(sender, message);

    case "CSCT_OPEN_IMAGE_BANK":
      return openImageBank();

    case "CSCT_SYNC_ALL_TO_IMAGE_BANK":
      await syncAllFramesToImageBank();
      return true;

    case "CSCT_IMAGE_BANK_PUT_FRAME":
      await retryAsync(() => syncFrameToImageBank(message.frame), 3, 140);
      return { bankSaved: true };

    case "CSCT_DB_PUT_FRAME":
      return saveFrameWithDiagnostics(message.frame);

    case "CSCT_DB_FRAME_EXISTS":
      return frameExists(message.id);

    case "CSCT_DB_GET_ALL_METADATA": {
      const frames = await getAllFrames();
      return frames
        .map(stripFrameData)
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    }

    case "CSCT_DB_GET_FRAME_DATA": {
      const frame = await getFrame(message.id);
      return frame?.dataUrl || null;
    }

    case "CSCT_DB_DELETE_FRAME":
      await deleteFrame(message.id);
      await deleteImageBankFrame(message.id);
      return true;

    case "CSCT_DELETE_FRAME_EVERYWHERE":
      await deleteFrame(message.id);
      await deleteImageBankFrame(message.id);
      return true;

    case "CSCT_DOWNLOAD_IMAGE_BANK_IMAGE":
      return downloadImageBankImage(message.image, Boolean(message.reveal));

    case "CSCT_DB_CLEAR_ALL":
      await clearAllFrames();
      await clearTimelineFramesFromImageBank();
      return true;

    case "CSCT_NAVIGATE_TO_FRAME":
      return navigateToFrame(message.frame, sender);

    case "CSCT_PRELOAD_SOURCE_FRAME":
      return preloadSourceFrame(message.frame, sender);

    case "CSCT_SOURCE_PAGE_READY":
      return markSourcePageReady(message.launchId, sender);

    case "CSCT_ACTIVATE_PRELOADED_SOURCE":
      return activatePreloadedSource(message.launchId);

    case "CSCT_GET_PENDING_SEEK":
      return getPendingSeek(sender);

    case "CSCT_CLEAR_PENDING_SEEK":
      await clearPendingSeek(sender);
      return true;

    case "CSCT_DEBUG_APPEND":
      await appendDebugEntry(message.entry);
      return true;

    case "CSCT_DEBUG_GET_DATA":
      return getDebugData();

    case "CSCT_DEBUG_CLEAR":
      await chrome.storage.local.remove(DEBUG_LOG_KEY);
      return true;

    case "CSCT_DEBUG_DOWNLOAD":
      return downloadDebugText(message.text);

    default:
      throw new Error(`Unknown message type: ${message?.type || "missing"}`);
  }
}

async function saveFrameWithDiagnostics(frame) {
  const result = {
    timelineSaved: false,
    bankSaved: false,
    timelineError: "",
    bankError: ""
  };

  try {
    await putFrame(frame);
    result.timelineSaved = true;
  } catch (error) {
    result.timelineError = error?.message || String(error);
    await appendDebugEntry({
      timestamp: Date.now(),
      version: chrome.runtime.getManifest().version,
      stage: "background-storage",
      status: "timeline-failed",
      detail: result.timelineError,
      platform: "service-worker"
    });
    return result;
  }

  try {
    await retryAsync(() => syncFrameToImageBank(frame), 3, 140);
    result.bankSaved = true;
  } catch (error) {
    result.bankError = error?.message || String(error);
    await appendDebugEntry({
      timestamp: Date.now(),
      version: chrome.runtime.getManifest().version,
      stage: "background-storage",
      status: "bank-failed",
      detail: result.bankError,
      platform: "service-worker"
    });
  }

  return result;
}

async function retryAsync(operation, attempts, delayMs) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
  throw lastError || new Error("Operation failed");
}

async function appendDebugEntry(entry) {
  if (!entry || typeof entry !== "object") return;
  const safeEntry = {
    timestamp: Number(entry.timestamp) || Date.now(),
    sessionId: String(entry.sessionId || ""),
    version: String(entry.version || chrome.runtime.getManifest().version),
    stage: String(entry.stage || "event").slice(0, 80),
    status: String(entry.status || "info").slice(0, 80),
    detail: String(entry.detail || "").slice(0, 1200),
    url: String(entry.url || "").slice(0, 1800),
    platform: String(entry.platform || "").slice(0, 160)
  };

  debugWriteChain = debugWriteChain.then(async () => {
    const stored = await chrome.storage.local.get(DEBUG_LOG_KEY);
    const entries = Array.isArray(stored[DEBUG_LOG_KEY]) ? stored[DEBUG_LOG_KEY] : [];
    entries.push(safeEntry);
    if (entries.length > DEBUG_LOG_MAX) entries.splice(0, entries.length - DEBUG_LOG_MAX);
    await chrome.storage.local.set({ [DEBUG_LOG_KEY]: entries });
  }).catch((error) => console.warn("Timeline Capture could not persist a debug event.", error));

  return debugWriteChain;
}

async function getDebugData() {
  await debugWriteChain.catch(() => {});
  const stored = await chrome.storage.local.get(DEBUG_LOG_KEY);
  const entries = Array.isArray(stored[DEBUG_LOG_KEY]) ? stored[DEBUG_LOG_KEY] : [];
  const [timelineFrames, bankCounts] = await Promise.all([
    countTimelineFrames().catch(() => -1),
    countImageBankRecords().catch(() => ({ bankFrames: -1, bankMovies: -1 }))
  ]);
  return {
    entries,
    counts: {
      timelineFrames,
      bankFrames: bankCounts.bankFrames,
      bankMovies: bankCounts.bankMovies
    }
  };
}

async function countTimelineFrames() {
  const db = await openDatabase();
  try {
    return await countStore(db, STORE_NAME);
  } finally {
    db.close();
  }
}

async function countImageBankRecords() {
  const db = await openImageBankDatabase();
  try {
    const [bankFrames, bankMovies] = await Promise.all([
      countStore(db, IMAGE_BANK_IMAGES_STORE),
      countStore(db, IMAGE_BANK_MOVIES_STORE)
    ]);
    return { bankFrames, bankMovies };
  } finally {
    db.close();
  }
}

function countStore(db, storeName) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).count();
    request.onsuccess = () => resolve(Number(request.result) || 0);
    request.onerror = () => reject(request.error || new Error(`Could not count ${storeName}`));
  });
}

async function downloadDebugText(text) {
  const payload = String(text || "");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const url = `data:text/plain;charset=utf-8,${encodeURIComponent(payload)}`;
  const downloadId = await chrome.downloads.download({
    url,
    filename: `Timeline Capture/Debug/Timeline Capture Debug ${stamp}.txt`,
    conflictAction: "uniquify",
    saveAs: false
  });
  if (!Number.isFinite(Number(downloadId))) throw new Error("Chrome did not start the debug log download.");
  return { downloadId: Number(downloadId) };
}

async function openImageBank() {
  const imageBankUrl = chrome.runtime.getURL("image-bank/index.html");

  try {
    const existingTabs = await chrome.tabs.query({ url: imageBankUrl });
    const existing = existingTabs.find((tab) => tab.id);
    if (existing?.id) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId !== undefined) {
        await chrome.windows.update(existing.windowId, { focused: true });
      }
      return { opened: true, reused: true };
    }
  } catch (error) {
    console.warn("Timeline Capture could not reuse the existing Image Bank tab.", error);
  }

  const tab = await chrome.tabs.create({ url: imageBankUrl, active: true });
  return { opened: true, reused: false, tabId: tab.id || null };
}

async function captureVisibleTabFrame(sender) {
  const tab = sender.tab;
  if (!tab?.id || tab.windowId === undefined) {
    throw new Error("The video tab could not be identified.");
  }

  const [activeTab] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!activeTab || activeTab.id !== tab.id) {
    throw new Error("Keep the video tab active while Timeline Capture is running.");
  }

  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  if (!dataUrl) throw new Error("Chrome returned an empty tab capture.");
  return dataUrl;
}

async function captureVisibleTabFast(sender, message) {
  const tab = sender.tab;
  if (!tab?.id || tab.windowId === undefined) {
    throw new Error("The video tab could not be identified.");
  }

  const [activeTab] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!activeTab || activeTab.id !== tab.id) {
    throw new Error("Keep the video tab active while Timeline Capture is running.");
  }

  const sourceFormat = message?.format === "jpeg" ? "jpeg" : "png";
  const options = sourceFormat === "jpeg"
    ? { format: "jpeg", quality: Math.max(1, Math.min(100, Number(message?.quality) || 90)) }
    : { format: "png" };

  // Invoke captureVisibleTab before notifying the content script. The content
  // script can then restore the clean state after a short hold while Chrome
  // continues producing the screenshot in the background.
  const backgroundStartedAt = Date.now();
  const capturePromise = chrome.tabs.captureVisibleTab(tab.windowId, options);

  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: "CSCT_CAPTURE_VISIBLE_TAB_STARTED",
      token: message?.token || "",
      backgroundStartedAt,
      sourceFormat
    });
  } catch {
    // The originating request still receives the capture result. The content
    // script has its own acknowledgement timeout and will restore safely.
  }

  const dataUrl = await capturePromise;
  if (!dataUrl) throw new Error("Chrome returned an empty tab capture.");
  return { dataUrl, backgroundStartedAt, sourceFormat };
}

function stripFrameData(frame) {
  if (!frame) return null;
  const { dataUrl, ...metadata } = frame;
  return metadata;
}

async function navigateToFrame(frame, sender) {
  const launch = await preloadSourceFrame(frame, sender);
  await activatePreloadedSource(launch.launchId);
  return { navigating: true, ...launch };
}

function validatedSourcePageUrl(value) {
  const url = new URL(String(value || ''));
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Not a supported source-video URL.');
  return url.href;
}

function waitForSourceTab(tabId, timeoutMs = 22000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      error ? reject(error) : resolve();
    };
    const onUpdated = (updatedId, changeInfo) => {
      if (updatedId === tabId && changeInfo.status === 'complete') finish();
    };
    const onRemoved = (removedId) => {
      if (removedId === tabId) finish(new Error('Source tab was closed.'));
    };
    const timer = setTimeout(() => finish(new Error('Source page did not load in time.')), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    chrome.tabs.get(tabId).then(tab => {
      if (tab.status === 'complete') finish();
    }, finish);
  });
}

async function preloadSourceFrame(frame, sender) {
  const pageUrl = validatedSourcePageUrl(frame?.pageUrl);
  const sourceTab = sender.tab;
  const launchId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  const safeTime = Math.max(0, Number(frame.time) || 0);
  const tab = await chrome.tabs.create({
    url: pageUrl,
    active: false,
    windowId: sourceTab?.windowId
  });
  if (!tab.id) throw new Error('Chrome could not create the source video tab.');

  const pending = {
    id: frame.id,
    pageUrl,
    pageKey: frame.pageKey,
    sourceLabel: frame.sourceLabel,
    title: frame.title,
    time: safeTime,
    timeLabel: frame.timeLabel,
    launchId,
    requestedAt: Date.now()
  };
  const launch = {
    launchId,
    tabId: tab.id,
    windowId: tab.windowId,
    ready: false,
    createdAt: Date.now()
  };

  // The new tab does NOT automatically receive the unpacked extension's
  // timeline script. Register the seek request first, then inject the script
  // after navigation, so its startup can resume the exact timestamp.
  await chrome.storage.session.set({
    [`${PENDING_SEEK_PREFIX}${tab.id}`]: pending,
    [`${SOURCE_LAUNCH_PREFIX}${launchId}`]: launch
  });
  try {
    await waitForSourceTab(tab.id);
    await ensureContentScript(tab.id);
  } catch (error) {
    await chrome.storage.session.remove([
      `${PENDING_SEEK_PREFIX}${tab.id}`,
      `${SOURCE_LAUNCH_PREFIX}${launchId}`
    ]);
    try { await chrome.tabs.remove(tab.id); } catch {}
    throw error;
  }
  return { launchId, tabId: tab.id };
}

async function markSourcePageReady(launchId, sender) {
  const tabId = sender.tab?.id;
  if (!launchId || !tabId) return false;
  const key = `${SOURCE_LAUNCH_PREFIX}${launchId}`;
  const stored = await chrome.storage.session.get(key);
  const launch = stored[key];
  if (!launch || launch.tabId !== tabId) return false;
  await chrome.storage.session.set({
    [key]: { ...launch, ready: true, readyAt: Date.now() }
  });
  return true;
}

async function activatePreloadedSource(launchId) {
  if (!launchId) throw new Error("The source-video launch ID is missing.");
  const key = `${SOURCE_LAUNCH_PREFIX}${launchId}`;
  const startedAt = Date.now();
  let launch = null;

  while (Date.now() - startedAt < 18000) {
    const stored = await chrome.storage.session.get(key);
    launch = stored[key] || null;
    if (!launch) throw new Error("The preloaded source tab is no longer available.");
    if (launch.ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  if (!launch?.tabId) throw new Error("The preloaded source tab could not be identified.");
  const tab = await chrome.tabs.update(launch.tabId, { active: true });
  if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.storage.session.remove(key);
  return { activated: true, tabId: launch.tabId, ready: Boolean(launch.ready) };
}

async function getPendingSeek(sender) {
  const tabId = sender.tab?.id;
  if (!tabId) return null;
  const key = `${PENDING_SEEK_PREFIX}${tabId}`;
  const result = await chrome.storage.session.get(key);
  return result[key] || null;
}

async function clearPendingSeek(sender) {
  const tabId = sender.tab?.id;
  if (!tabId) return;
  await chrome.storage.session.remove(`${PENDING_SEEK_PREFIX}${tabId}`);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("pageKey", "pageKey", { unique: false });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB failed to open"));
  });
}

async function putFrame(frame) {
  if (!frame?.id || !frame?.dataUrl) throw new Error("The captured frame is incomplete.");
  const db = await openDatabase();
  await runTransaction(db, "readwrite", (store) => store.put(frame));
  db.close();
}

async function frameExists(id) {
  const db = await openDatabase();
  const exists = await new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getKey(id);
    request.onsuccess = () => resolve(request.result !== undefined);
    request.onerror = () => reject(request.error || new Error("Frame lookup failed"));
  });
  db.close();
  return exists;
}

async function getFrame(id) {
  const db = await openDatabase();
  const frame = await new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Frame read failed"));
  });
  db.close();
  return frame;
}

async function getAllFrames() {
  const db = await openDatabase();
  const frames = await new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error("Frame library read failed"));
  });
  db.close();
  return frames;
}

async function deleteFrame(id) {
  const db = await openDatabase();
  await runTransaction(db, "readwrite", (store) => store.delete(id));
  db.close();
}

async function clearAllFrames() {
  const db = await openDatabase();
  await runTransaction(db, "readwrite", (store) => store.clear());
  db.close();
}


function timelineMovieIdForFrame(frame) {
  return `${TIMELINE_BANK_MOVIE_PREFIX}${hashString(frame.pageKey || frame.pageUrl || frame.title || frame.id)}`;
}

function cleanStoredVideoTitle(value) {
  return String(value || '')
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*[\-–—|]\s*(YouTube|Netflix|Max|HBO Max|Prime Video|Amazon Prime Video|Disney\+|Hulu|Apple TV\+?|Peacock|Criterion Channel|Paramount\+|MUBI)\s*$/i, '')
    .trim();
}

function chooseTimelineMovieTitle(frame) {
  const ordered = [];
  const addUnique = (value) => {
    const cleaned = cleanStoredVideoTitle(value);
    if (!cleaned) return;
    if (ordered.some((item) => item.toLowerCase() === cleaned.toLowerCase())) return;
    ordered.push(cleaned);
  };
  addUnique(frame.showTitle);
  addUnique(frame.episodeTitle);
  addUnique(frame.seasonName);
  const episodeNumber = String(frame.episodeNumber || '').replace(/\D/g, '');
  const seasonNumber = String(frame.seasonNumber || '').replace(/\D/g, '');
  if (episodeNumber) ordered.push(`E${episodeNumber}`);
  if (seasonNumber) ordered.push(`S${seasonNumber}`);
  if (ordered.length) return ordered.join(' — ');

  const raw = cleanStoredVideoTitle(frame.title || frame.sourceLabel);
  if (!raw) {
    try { return new URL(frame.pageUrl).hostname.replace(/^www\./, ''); } catch { return 'Timeline Capture'; }
  }
  return raw.replace(/^www\.[^·]+\s*·\s*/i, '').trim() || raw;
}

function chooseTimelineMovieSource(frame) {
  try {
    return new URL(frame.pageUrl).hostname.replace(/^www\./, '');
  } catch {
    const source = String(frame.sourceLabel || '').split('·')[0].trim();
    return source || 'Timeline Capture';
  }
}

function hashString(value) {
  const text = String(value || '');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

async function dataUrlToBlob(dataUrl) {
  const response = await fetch(dataUrl);
  return response.blob();
}

function timeLabelToSortableSeconds(label, fallback = 0) {
  if (!label) return fallback;
  const parts = String(label).split(':').map(Number);
  if (parts.some((value) => !Number.isFinite(value))) return fallback;
  while (parts.length < 3) parts.unshift(0);
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

async function openImageBankDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IMAGE_BANK_DB_NAME, IMAGE_BANK_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IMAGE_BANK_IMAGES_STORE)) db.createObjectStore(IMAGE_BANK_IMAGES_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(IMAGE_BANK_MOVIES_STORE)) db.createObjectStore(IMAGE_BANK_MOVIES_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Image Bank database failed to open'));
  });
}

async function syncFrameToImageBank(frame) {
  if (!frame?.id || !frame?.dataUrl) return;
  const db = await openImageBankDatabase();
  try {
    const isTimelineCapture = frame.timelineCapture !== false;
    const isManualScreenshot = Boolean(frame.manualScreenshot);
    const movieId = timelineMovieIdForFrame(frame);
    const blob = await dataUrlToBlob(frame.dataUrl);
    const createdAt = frame.createdAt || Date.now();
    const movieTitle = chooseTimelineMovieTitle(frame);
    const movieRecord = {
      id: movieId,
      title: movieTitle,
      source: chooseTimelineMovieSource(frame),
      started: new Date(createdAt).toISOString().slice(0, 10),
      favorite: false,
      cover: frame.id,
      imported: true,
      timelineCapture: isTimelineCapture,
      manualScreenshot: isManualScreenshot,
      pageUrl: frame.pageUrl || '',
      pageKey: frame.pageKey || '',
      showTitle: frame.showTitle || '',
      episodeTitle: frame.episodeTitle || '',
      seasonName: frame.seasonName || '',
      episodeNumber: frame.episodeNumber || '',
      seasonNumber: frame.seasonNumber || ''
    };
    const imageRecord = {
      id: frame.id,
      movieId,
      order: Number.isFinite(Number(frame.time)) ? Math.max(0, Number(frame.time))
        : timeLabelToSortableSeconds(frame.timeLabel, frame.wholeSecond || 0),
      sourceTime: Number.isFinite(Number(frame.time)) ? Math.max(0, Number(frame.time)) : null,
      timecode: frame.timeLabel || '00:00:00',
      favorite: false,
      tags: [],
      dominant: [128,128,128],
      dominantAnalyzed: false,
      width: frame.width || 0,
      height: frame.height || 0,
      sourceWidth: frame.sourceWidth || frame.width || 0,
      sourceHeight: frame.sourceHeight || frame.height || 0,
      totalVideoFrames: frame.totalVideoFrames || 0,
      droppedVideoFrames: frame.droppedVideoFrames || 0,
      corruptedVideoFrames: frame.corruptedVideoFrames || 0,
      decodedVideoBytes: frame.decodedVideoBytes || 0,
      estimatedVideoBitrateBps: frame.estimatedVideoBitrateBps || 0,
      bitrateSampleSeconds: frame.bitrateSampleSeconds || 0,
      bitrateSource: frame.bitrateSource || "",
      captureFileBytes: frame.captureFileBytes || blob.size || 0,
      captureMethod: frame.captureMethod || "",
      mimeType: frame.mimeType || "",
      blob,
      imported: true,
      timelineCapture: isTimelineCapture,
      manualScreenshot: isManualScreenshot,
      pageUrl: frame.pageUrl || '',
      pageKey: frame.pageKey || '',
      sourceLabel: frame.sourceLabel || '',
      title: movieTitle,
      showTitle: frame.showTitle || '',
      episodeTitle: frame.episodeTitle || '',
      seasonName: frame.seasonName || '',
      episodeNumber: frame.episodeNumber || '',
      seasonNumber: frame.seasonNumber || '',
      createdAt
    };

    await new Promise((resolve, reject) => {
      const tx = db.transaction([IMAGE_BANK_MOVIES_STORE, IMAGE_BANK_IMAGES_STORE], 'readwrite');
      const movieStore = tx.objectStore(IMAGE_BANK_MOVIES_STORE);
      const imageStore = tx.objectStore(IMAGE_BANK_IMAGES_STORE);
      const getMovie = movieStore.get(movieId);
      getMovie.onsuccess = () => {
        const existing = getMovie.result;
        if (existing) movieStore.put({
          ...existing,
          ...movieRecord,
          title: isManualScreenshot ? (existing.title || movieRecord.title) : movieRecord.title,
          source: isManualScreenshot ? (existing.source || movieRecord.source) : movieRecord.source,
          showTitle: isManualScreenshot ? (existing.showTitle || movieRecord.showTitle) : movieRecord.showTitle,
          episodeTitle: isManualScreenshot ? (existing.episodeTitle || movieRecord.episodeTitle) : movieRecord.episodeTitle,
          seasonName: isManualScreenshot ? (existing.seasonName || movieRecord.seasonName) : movieRecord.seasonName,
          episodeNumber: isManualScreenshot ? (existing.episodeNumber || movieRecord.episodeNumber) : movieRecord.episodeNumber,
          seasonNumber: isManualScreenshot ? (existing.seasonNumber || movieRecord.seasonNumber) : movieRecord.seasonNumber,
          cover: existing.cover || movieRecord.cover,
          timelineCapture: Boolean(existing.timelineCapture || movieRecord.timelineCapture),
          manualScreenshot: Boolean(existing.manualScreenshot || movieRecord.manualScreenshot)
        });
        else movieStore.put(movieRecord);

        const getExistingImage = imageStore.get(frame.id);
        getExistingImage.onsuccess = () => {
          const prior = getExistingImage.result;
          imageStore.put({
            ...prior,
            ...imageRecord,
            favorite: prior?.favorite ?? imageRecord.favorite,
            tags: Array.isArray(prior?.tags) ? prior.tags : imageRecord.tags,
            dominant: Array.isArray(prior?.dominant) ? prior.dominant : imageRecord.dominant,
            dominantAnalyzed: prior?.dominantAnalyzed === true
          });
        };
        getExistingImage.onerror = () => reject(getExistingImage.error || new Error('Timeline Capture could not refresh the Image Bank frame.'));
      };
      getMovie.onerror = () => reject(getMovie.error || new Error('Timeline Capture could not read the Image Bank folder.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Timeline Capture could not sync into the Image Bank.'));
      tx.onabort = () => reject(tx.error || new Error('Timeline Capture could not sync into the Image Bank.'));
    });
  } finally {
    db.close();
  }
}

async function deleteImageBankFrame(id) {
  if (!id) return;
  const db = await openImageBankDatabase();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction([IMAGE_BANK_IMAGES_STORE, IMAGE_BANK_MOVIES_STORE], 'readwrite');
      const imageStore = tx.objectStore(IMAGE_BANK_IMAGES_STORE);
      const movieStore = tx.objectStore(IMAGE_BANK_MOVIES_STORE);
      const getImage = imageStore.get(id);
      getImage.onsuccess = () => {
        const image = getImage.result;
        if (!image) return;
        const movieId = image.movieId;
        imageStore.delete(id);
        const getAllImages = imageStore.getAll();
        getAllImages.onsuccess = () => {
          const remaining = (getAllImages.result || []).filter((item) => item.movieId === movieId);
          if (!remaining.length) {
            movieStore.delete(movieId);
            return;
          }
          const sorted = remaining.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
          const getMovie = movieStore.get(movieId);
          getMovie.onsuccess = () => {
            const movie = getMovie.result;
            if (movie) movieStore.put({ ...movie, cover: sorted[0]?.id || movie.cover });
          };
        };
      };
      getImage.onerror = () => reject(getImage.error || new Error('Image Bank capture lookup failed.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Image Bank capture delete failed.'));
      tx.onabort = () => reject(tx.error || new Error('Image Bank capture delete failed.'));
    });
  } finally {
    db.close();
  }
}

async function getImageBankImageAndMovie(imageId) {
  const db = await openImageBankDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([IMAGE_BANK_IMAGES_STORE, IMAGE_BANK_MOVIES_STORE], 'readonly');
      const imageStore = tx.objectStore(IMAGE_BANK_IMAGES_STORE);
      const movieStore = tx.objectStore(IMAGE_BANK_MOVIES_STORE);
      const imageRequest = imageStore.get(imageId);
      imageRequest.onsuccess = () => {
        const image = imageRequest.result || null;
        if (!image?.movieId) {
          resolve({ image, movie: null });
          return;
        }
        const movieRequest = movieStore.get(image.movieId);
        movieRequest.onsuccess = () => resolve({ image, movie: movieRequest.result || null });
        movieRequest.onerror = () => reject(movieRequest.error || new Error('Image Bank folder lookup failed.'));
      };
      imageRequest.onerror = () => reject(imageRequest.error || new Error('Image Bank image lookup failed.'));
      tx.onerror = () => reject(tx.error || new Error('Image Bank lookup failed.'));
    });
  } finally {
    db.close();
  }
}

function sanitizeDownloadSegment(value, fallback = 'Untitled') {
  const clean = String(value || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  return (clean || fallback).slice(0, 120);
}

function extensionForMime(mimeType = '') {
  const value = String(mimeType).toLowerCase();
  if (value.includes('png')) return 'png';
  if (value.includes('webp')) return 'webp';
  if (value.includes('gif')) return 'gif';
  return 'jpg';
}

function safeTimecodeFilename(value = '00:00:00') {
  const parts = String(value).split(':').map((part) => String(part).padStart(2, '0'));
  while (parts.length < 3) parts.unshift('00');
  return `${parts[0]}h${parts[1]}m${parts[2]}s`;
}

async function blobToDataUrl(blob) {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    binary += String.fromCharCode(...buffer.subarray(offset, offset + chunkSize));
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}

async function waitForDownloadComplete(downloadId, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const items = await chrome.downloads.search({ id: downloadId });
    const item = items[0];
    if (item?.state === 'complete') return item;
    if (item?.state === 'interrupted') throw new Error(item.error || 'The download was interrupted.');
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  return null;
}

async function revealDownloadedFile(downloadId) {
  try {
    if (Number.isFinite(Number(downloadId))) {
      await chrome.downloads.show(Number(downloadId));
      return true;
    }
  } catch (error) {
    console.warn('Timeline Capture could not reveal the individual download.', error);
  }
  try {
    await chrome.downloads.showDefaultFolder();
    return true;
  } catch (error) {
    console.warn('Timeline Capture could not open the default Downloads folder.', error);
    return false;
  }
}

async function downloadImageBankImage(payload, revealInFolder) {
  if (!payload?.id) throw new Error('No Image Bank frame was selected.');
  const storageKey = `imageBankDownload:${payload.id}`;

  if (revealInFolder) {
    const saved = await chrome.storage.local.get(storageKey);
    const previousId = Number(saved[storageKey]?.downloadId);
    if (Number.isFinite(previousId)) {
      const matches = await chrome.downloads.search({ id: previousId });
      const existing = matches[0];
      if (existing?.state === 'complete' && existing.exists !== false) {
        await revealDownloadedFile(previousId);
        return { downloadId: previousId, filename: saved[storageKey]?.filename || existing.filename, reused: true };
      }
    }
  }

  const { image, movie } = await getImageBankImageAndMovie(payload.id);
  const originalFrame = await getFrame(payload.id).catch(() => null);
  let url = originalFrame?.dataUrl || null;
  let blob = image?.blob || null;

  if (!url && blob) url = await blobToDataUrl(blob);
  if (!url && payload.src) {
    const response = await fetch(payload.src);
    if (!response.ok) throw new Error('The selected image could not be read for download.');
    blob = await response.blob();
    url = await blobToDataUrl(blob);
  }
  if (!url) throw new Error('The selected image is not available for download.');

  const mimeType = originalFrame?.mimeType || image?.mimeType || payload.mimeType || blob?.type || 'image/jpeg';
  const extension = extensionForMime(mimeType);
  const movieTitle = sanitizeDownloadSegment(movie?.title || payload.movieTitle, 'Untitled Video');
  const timecode = safeTimecodeFilename(image?.timecode || payload.timecode);
  const filename = `Timeline Capture/${movieTitle}/${timecode}.${extension}`;
  const downloadId = await chrome.downloads.download({
    url,
    filename,
    conflictAction: 'uniquify',
    saveAs: false
  });
  if (!Number.isFinite(Number(downloadId))) throw new Error('Chrome did not start the image download.');

  const completed = await waitForDownloadComplete(Number(downloadId), 30000);
  if (!completed) throw new Error('The image download did not finish in time.');

  await chrome.storage.local.set({
    [storageKey]: { downloadId: Number(downloadId), filename, savedAt: Date.now() }
  });

  if (revealInFolder) await revealDownloadedFile(Number(downloadId));
  return { downloadId: Number(downloadId), filename, reused: false };
}

async function syncAllFramesToImageBank() {
  const frames = await getAllFrames();
  for (const frame of frames) {
    await syncFrameToImageBank(frame);
  }
}

async function clearTimelineFramesFromImageBank() {
  const db = await openImageBankDatabase();
  try {
    const images = await new Promise((resolve, reject) => {
      const tx = db.transaction(IMAGE_BANK_IMAGES_STORE, 'readonly');
      const request = tx.objectStore(IMAGE_BANK_IMAGES_STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error('Image Bank image read failed.'));
    });
    const retainedMovieIds = new Set(
      images.filter((record) => !record?.timelineCapture).map((record) => record?.movieId).filter(Boolean)
    );

    await new Promise((resolve, reject) => {
      const tx = db.transaction([IMAGE_BANK_IMAGES_STORE, IMAGE_BANK_MOVIES_STORE], 'readwrite');
      const imageStore = tx.objectStore(IMAGE_BANK_IMAGES_STORE);
      const movieStore = tx.objectStore(IMAGE_BANK_MOVIES_STORE);
      images.forEach((record) => {
        if (record?.timelineCapture) imageStore.delete(record.id);
      });
      const getMovies = movieStore.getAll();
      getMovies.onsuccess = () => {
        (getMovies.result || []).forEach((record) => {
          const timelineMovie = record?.timelineCapture || String(record?.id || '').startsWith(TIMELINE_BANK_MOVIE_PREFIX);
          if (timelineMovie && !retainedMovieIds.has(record.id)) movieStore.delete(record.id);
          else if (timelineMovie && retainedMovieIds.has(record.id)) movieStore.put({ ...record, timelineCapture: false, manualScreenshot: true });
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Timeline Capture could not clear Image Bank captures.'));
      tx.onabort = () => reject(tx.error || new Error('Timeline Capture could not clear Image Bank captures.'));
    });
  } finally {
    db.close();
  }
}

function runTransaction(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    operation(store);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
  });
}
