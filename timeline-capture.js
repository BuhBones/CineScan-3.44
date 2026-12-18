(() => {
  "use strict";

  if (window.top !== window) return;

  const SCRIPT_VERSION = "0.85.3-cinescan";
  const ROOT_ID = "cinescan-capture-timeline-root";
  const previousController = window.__cinescanTimelineCaptureController;

  if (previousController?.version === SCRIPT_VERSION) return;

  try {
    previousController?.destroy?.();
  } catch (error) {
    console.warn("Timeline Capture could not fully clean up an older page instance.", error);
  }

  document.getElementById(ROOT_ID)?.remove();
  window.__cinescanCaptureTimelinePGLoaded = true;
  const SETTINGS_KEY = "captureTimelineSettings";
  const ALLOWED_INTERVALS = [1, 2, 3, 5, 10, 30];
  const STANDARD_INTERVALS = [5, 10, 30];
  const BETA_INTERVALS = [1, 2, 3];
  const PLAYER_UI_IDLE_DELAY_MS = 5000;
  const SIZE_PRESETS = {
    small: { maxWidth: 640, quality: 0.77, gridWidth: 138, label: "Small · 640×360" },
    medium: { maxWidth: 1280, quality: 0.84, gridWidth: 176, label: "Medium · 1280×720" },
    large: { maxWidth: 1920, quality: 0.9, gridWidth: 226, label: "Large · 1920×1080" },
    original: { maxWidth: Number.POSITIVE_INFINITY, quality: 0.92, gridWidth: 250, label: "Original · full frame" }
  };
  const TAB_CAPTURE_HOSTS = [
    "max.com",
    "hbomax.com",
    "netflix.com",
    "disneyplus.com",
    "hulu.com",
    "primevideo.com",
    "amazon.com",
    "tv.apple.com",
    "peacocktv.com"
  ];

  // Timeline Capture 0.74 retains the 0.64 reconnaissance helpers, but the
  // production fallback returns to the exact CineScan 2.61 clean-tab method.
  // These selectors identify player chrome, but candidates are only hidden when
  // they are visible, intersect the detected picture, and do not contain the video.
  const MINIMAL_OVERLAY_SELECTORS = {
    max: [
      '[data-testid*="control" i]',
      '[data-testid*="scrim" i]',
      '[data-testid*="overlay" i]',
      '[data-testid*="gradient" i]',
      '[class*="control" i]',
      '[class*="scrim" i]',
      '[class*="overlay" i]',
      '[class*="gradient" i]'
    ],
    netflix: [
      '.PlayerControlsNeo__layout',
      '.watch-video--player-view .controls',
      '[data-uia*="control" i]',
      '[class*="control" i]',
      '[class*="gradient" i]'
    ],
    amazon: [
      '.atvwebplayersdk-hideabletopbuttons-container',
      '.atvwebplayersdk-player-controls-container',
      '.atvwebplayersdk-bottompanel-container',
      '.atvwebplayersdk-overlays-container',
      '[class*="control" i]',
      '[class*="overlay" i]',
      '[class*="gradient" i]'
    ],
    youtube: [
      '.ytp-chrome-top', '.ytp-chrome-bottom', '.ytp-gradient-top',
      '.ytp-gradient-bottom', '.ytp-bezel', '.ytp-pause-overlay',
      '.ytp-cards-teaser', '.ytp-ce-element', '.ytp-spinner', '.ytp-tooltip'
    ],
    generic: [
      '[data-testid*="control" i]',
      '[data-testid*="scrim" i]',
      '[data-testid*="overlay" i]',
      '[class*="control" i]',
      '[class*="scrim" i]',
      '[class*="overlay" i]',
      '[class*="gradient" i]'
    ]
  };

  const state = {
    root: null,
    panel: null,
    visible: false,
    gridOpen: false,
    bankOpen: false,
    bankVideoWasPlaying: false,
    bankPausedVideo: null,
    bankPausedAt: null,
    capturing: false,
    intervalSeconds: 5,
    betaIntervalsEnabled: false,
    captureSize: "medium",
    captureFormat: "png",
    fastCaptureHoldMs: -1,
    panelPosition: null,
    pageKey: makePageKey(),
    sourceLabel: "",
    frames: [],
    libraryLoaded: false,
    activeFrame: null,
    timer: null,
    nextCaptureTime: null,
    lastVideoTime: null,
    trackedVideo: null,
    trackedSeekingHandler: null,
    isCapturingFrame: false,
    captureTickActive: false,
    lastVisibleTabRequestAt: 0,
    drag: null,
    imageObserver: null,
    imageDataCache: new Map(),
    playbackByteSamples: new WeakMap(),
    initialized: false,
    initializationPromise: null,
    titleCacheKey: "",
    titleInfo: null,
    captureResumeAt: 0,
    captureRetryAt: 0,
    consecutiveCaptureErrors: 0,
    lastCaptureErrorToastAt: 0,
    watchdogTimer: null,
    trackedResumeHandler: null,
    debugOpen: false,
    debugEntries: [],
    debugRenderTimer: null,
    debugLastVideoState: "",
    debugLastCaptureAttempt: null,
    debugLastCaptureSuccess: null,
    debugLastTimelineSave: null,
    debugLastBankSave: null,
    debugLastBankSavedFrameId: "",
    debugBankFrameReady: false,
    debugBankRefreshQueued: false,
    debugBankRefreshSequence: 0,
    debugBankRefreshTimeout: null,
    debugBankRefreshRequestId: "",
    debugBankDisplayStatus: "NOT CHECKED",
    debugBankDatabaseCount: null,
    debugBankLoadedCount: null,
    debugBankMovieCount: null,
    debugBankExpectedFramePresent: null,
    debugBankExpectedFrameRendered: null,
    debugBankVisibleImageCount: null,
    debugBankLastRefreshAt: null,
    debugBankLastError: "",
    bankMessageListenerAttached: false,
    debugLastError: "",
    debugLastMethod: "",
    debugCaptureArchitecture: "standalone-cinescan-stable-full-request-0.85",
    debugDirectCanvasFrames: 0,
    debugCleanTabFrames: 0,
    debugCleanModeActive: false,
    debugCleanModeEnteredAt: null,
    debugCleanModeEntries: 0,
    debugCleanModeExits: 0,
    debugLastCleanModeDurationMs: null,
    debugMaxCleanModeDurationMs: 0,
    debugMinimalCandidatesFound: 0,
    debugMinimalLastCandidateCount: 0,
    debugMinimalElementsHidden: 0,
    debugMinimalElementsRestored: 0,
    debugMinimalFramesWithOverlays: 0,
    debugMinimalFramesWithoutOverlays: 0,
    debugMinimalLastElements: [],
    debugMinimalLastDiscoveryMs: null,
    debugMinimalLastApplyMs: null,
    debugMinimalLastPaintMs: null,
    debugMinimalLastScreenshotMs: null,
    debugMinimalLastRestoreMs: null,
    debugMinimalLastTotalMs: null,
    debugMinimalMaxTotalMs: 0,
    debugMinimalTimelineHideEntries: 0,
    debugMinimalTimelineHideExits: 0,
    debugMinimalVideoLayerChanges: 0,
    debugMinimalPlayerAncestorChanges: 0,
    debugSkippedBacklogFrames: 0,
    debugTickLockSkips: 0,
    debugVisibleTabRequests: 0,
    debugVisibleTabThrottleWaitMs: 0,
    debugVisibleTabQuotaErrors: 0,
    debugReconRuns: 0,
    debugReconLastAt: null,
    debugReconElementsScanned: 0,
    debugReconIntersecting: 0,
    debugReconShadowRoots: 0,
    debugReconCandidates: [],
    debugReconPointSamples: [],
    debugReconVideoRect: null,
    debugReconLastError: "",
    debugReconHighlightCount: 0,
    debugPlayerUiAwake: false,
    debugLastPlayerUiAwake: null,
    playerUiPauseActive: false,
    debugPlayerUiPauseEntries: 0,
    debugPlayerUiPauseExits: 0,
    debugPlayerUiIntervalsSkipped: 0,
    debugPlayerUiPausedAt: null,
    fastCaptureAckWaiters: new Map(),
    debugFastDispatches: 0,
    debugFastAckReceived: 0,
    debugFastAckTimeouts: 0,
    debugFastLastAckMs: null,
    debugFastLastHoldMs: null,
    debugFastLastUiHiddenMs: null,
    debugFastLastScreenshotMs: null,
    debugFastLastTotalMs: null,
    debugFastMaxUiHiddenMs: 0,
    debugFastRestoredBeforeResult: null,
    debugFastFalseColorSuspends: 0,
    debugFastFalseColorRestores: 0,
    debugFastUiClassEntries: 0,
    debugFastUiClassExits: 0,
    debugFastSourceFormat: "—",
    debugSessionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    bankOpeningPromise: null,
    bankStudyToolState: null,
    lifecycleListenersAttached: false,
    videoObserver: null,
    videoWatchTimer: null,
    lastLifecycleWakeAt: 0,
    globalUiListenersAttached: false,
    lastPlayerUiActivityAt: Date.now()
  };

  state.sourceLabel = makeSourceLabel();

  function onRuntimeMessage(message, sender, sendResponse) {
    const type = message?.type;

    if (type === "CINESCAN_PING_TIMELINE_CAPTURE") {
      sendResponse?.({ ok: true, version: SCRIPT_VERSION });
      return false;
    }

    if (type === "CINESCAN_TOGGLE_TIMELINE_CAPTURE" || type === "CINESCAN_TOGGLE_CAPTURE_TIMELINE") {
      void togglePanel()
        .then(() => sendResponse?.({ ok: true }))
        .catch((error) => sendResponse?.({ ok: false, error: error?.message || String(error) }));
      return true;
    }

    if (type === "CSCT_CAPTURE_VISIBLE_TAB_STARTED" && message?.token) {
      const waiter = state.fastCaptureAckWaiters.get(message.token);
      if (waiter) {
        state.fastCaptureAckWaiters.delete(message.token);
        waiter.resolve({
          token: message.token,
          backgroundStartedAt: Number(message.backgroundStartedAt) || Date.now(),
          sourceFormat: message.sourceFormat || "png"
        });
      }
      sendResponse?.({ ok: true });
      return false;
    }

    return false;
  }

  chrome.runtime.onMessage.addListener(onRuntimeMessage);

  async function ensureEmbeddedUi() {
    await initialize();
    if (!state.root) await createUI();
    if (state.panel) state.panel.classList.add("csct-hidden");
    state.visible = false;
    return state.root;
  }

  function getEmbeddedState() {
    return {
      ready: state.initialized,
      capturing: state.capturing,
      intervalSeconds: state.intervalSeconds,
      betaIntervalsEnabled: state.betaIntervalsEnabled,
      captureSize: state.captureSize,
      captureFormat: state.captureFormat,
      bankOpen: state.bankOpen,
      frameCount: state.frames.length,
      sourceLabel: state.sourceLabel,
      lastCaptureError: state.debugLastError || "",
      lastCaptureTime: state.debugLastCaptureSuccess,
      nextCaptureTime: state.nextCaptureTime
    };
  }

  async function setEmbeddedInterval(seconds) {
    const value = Number(seconds);
    if (!ALLOWED_INTERVALS.includes(value)) return getEmbeddedState();
    if (!state.betaIntervalsEnabled && BETA_INTERVALS.includes(value)) state.betaIntervalsEnabled = true;
    state.intervalSeconds = value;
    resetCaptureSchedule();
    await saveSettings();
    refreshIntervalOptions();
    updateCaptureUI();
    if (state.capturing) ensureCaptureLoop();
    return getEmbeddedState();
  }

  async function setEmbeddedSize(size) {
    if (!SIZE_PRESETS[size]) return getEmbeddedState();
    state.captureSize = size;
    await saveSettings();
    if (state.root) {
      const select = state.root.querySelector(".csct-size");
      if (select) select.value = size;
    }
    return getEmbeddedState();
  }

  async function setEmbeddedFormat(format) {
    state.captureFormat = format === "png" ? "png" : "jpeg";
    await saveSettings();
    if (state.root) {
      const select = state.root.querySelector(".csct-format");
      if (select) select.value = state.captureFormat;
    }
    return getEmbeddedState();
  }

  window.__cinescanTimelineCaptureController = {
    version: SCRIPT_VERSION,
    toggle: () => togglePanel(),
    show: async () => {
      await initialize();
      if (!state.root) await createUI();
      if (!state.visible) await togglePanel();
    },
    ensureUi: () => ensureEmbeddedUi(),
    getState: () => getEmbeddedState(),
    setCapturing: async (enabled) => {
      await ensureEmbeddedUi();
      await setCapturing(Boolean(enabled));
      return getEmbeddedState();
    },
    toggleCapture: async () => {
      await ensureEmbeddedUi();
      await setCapturing(!state.capturing);
      return getEmbeddedState();
    },
    setInterval: (seconds) => setEmbeddedInterval(seconds),
    setSize: (size) => setEmbeddedSize(size),
    setFormat: (format) => setEmbeddedFormat(format),
    openImageBank: async () => {
      await ensureEmbeddedUi();
      await openImageBank();
      return getEmbeddedState();
    },
    closeImageBank: async () => {
      if (state.bankOpen) await closeImageBank();
      return getEmbeddedState();
    },
    updateImageBankTools: (payload) => {
      state.bankStudyToolState = payload && typeof payload === "object" ? payload : null;
      sendImageBankToolState();
      return getEmbeddedState();
    },
    getDebugSnapshot: () => buildDebugSnapshot(),
    scanPlayerUi: () => runOverlayReconnaissance(),
    runCaptureTest: () => runDebugCaptureTest(),
    copyDebugReport: () => copyDebugReport(),
    downloadDebugReport: () => downloadDebugReport(),
    clearDebugLog: () => clearDebugLog(),
    destroy: () => {
      try { chrome.runtime.onMessage.removeListener(onRuntimeMessage); } catch {}
      try { stopCaptureLoop(); } catch {}
      try { detachTrackedVideo(); } catch {}
      try { state.imageObserver?.disconnect?.(); } catch {}
      try { detachPlayerActivityListeners(); } catch {}
      try { stopCaptureWatchdog(); } catch {}
      try { removeCaptureLifecycleListeners(); } catch {}
      try { stopVideoWatcher(); } catch {}
      try { detachGlobalUiListeners(); } catch {}
      try { stopDebugRenderer(); } catch {}
      try { detachBankMessageListener(); } catch {}
      try { window.clearTimeout(state.debugBankRefreshTimeout); } catch {}
      try {
        for (const waiter of state.fastCaptureAckWaiters.values()) waiter.resolve?.({ cancelled: true });
        state.fastCaptureAckWaiters.clear();
      } catch {}
      try { state.root?.remove?.(); } catch {}
      state.root = null;
      state.panel = null;
      state.visible = false;
      state.bankOpen = false;
      state.bankVideoWasPlaying = false;
      state.bankPausedVideo = null;
      state.initialized = false;
      state.initializationPromise = null;
    }
  };

  void initialize();

  async function initialize() {
    if (state.initializationPromise) return state.initializationPromise;

    state.initializationPromise = (async () => {
      await loadSettings();
      await saveSettings();
      attachPlayerActivityListeners();
      attachCaptureLifecycleListeners();
      attachBankMessageListener();
      startVideoWatcher();
      startCaptureWatchdog();
      await resumePendingSeek();
      if (state.capturing) ensureCaptureLoop();
      state.initialized = true;
      logDebug("engine", "ready", `Initialized on ${location.hostname || "local page"}`);
    })();

    try {
      await state.initializationPromise;
    } catch (error) {
      state.initializationPromise = null;
      state.initialized = false;
      throw error;
    }
  }

  async function togglePanel() {
    await initialize();

    if (!state.root) {
      await createUI();
    }

    state.visible = !state.visible;
    state.panel.classList.toggle("csct-hidden", !state.visible);

    if (state.visible) {
      updateVideoStatus();
      if (!state.libraryLoaded || state.gridOpen) await loadFrames();
    } else {
      closeContextMenu();
      if (state.bankOpen) void closeImageBank();
    }
  }

  async function createUI() {
    const root = document.createElement("div");
    root.id = ROOT_ID;
    root.innerHTML = `
      <section class="csct-panel csct-hidden" aria-label="Timeline Capture">
        <div class="csct-bar">
          <div class="csct-sp">
            <div class="csct-brand csct-grip" title="Drag CineScan" aria-label="Drag Timeline Capture">
              <svg class="csct-brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path d="M8 4H6a2 2 0 0 0-2 2v2M16 4h2a2 2 0 0 1 2 2v2M8 20H6a2 2 0 0 1-2-2v-2M16 20h2a2 2 0 0 0 2-2v-2"></path>
                <circle cx="12" cy="12" r="3.2"></circle>
              </svg>
              <span class="csct-brand-name">CineScan</span>
            </div>

            <span class="csct-divider" aria-hidden="true"></span>

            <div class="csct-identity">
              <svg class="csct-timeline-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="8.5"></circle>
                <path d="M12 7v5l3 2"></path>
              </svg>
              <div class="csct-identity-copy">
                <div class="csct-title">Timeline Capture <span class="csct-version">0.85</span></div>
                <div class="csct-status">
                  <span class="csct-status-dot" aria-hidden="true"></span>
                  <span class="csct-status-text">Off</span>
                </div>
              </div>
            </div>

            <button class="csct-icon-btn csct-power" type="button" aria-label="Turn Timeline Capture on" title="Capture on or off">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
                <path d="M12 3v9"></path><path d="M7.3 5.8A8 8 0 1 0 16.7 5.8"></path>
              </svg>
            </button>

            <label class="csct-select-wrap csct-interval-wrap" title="Capture interval">
              <span class="csct-visually-hidden">Interval</span>
              <select class="csct-interval" aria-label="Capture interval">
                <option value="5">5s</option>
                <option value="10">10s</option>
                <option value="30">30s</option>
              </select>
            </label>

            <label class="csct-select-wrap csct-size-wrap" title="Capture resolution. Aspect ratio is preserved.">
              <span class="csct-visually-hidden">Capture resolution</span>
              <select class="csct-size" aria-label="Capture resolution">
                <option value="small">Small · 640×360</option>
                <option value="medium">Medium · 1280×720</option>
                <option value="large">Large · 1920×1080</option>
                <option value="original">Original · full frame</option>
              </select>
            </label>

            <button class="csct-icon-btn csct-grid-button" type="button" aria-label="Open Image Bank" title="Open Image Bank">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <rect x="4" y="4" width="6" height="6" rx="1"></rect>
                <rect x="14" y="4" width="6" height="6" rx="1"></rect>
                <rect x="4" y="14" width="6" height="6" rx="1"></rect>
                <rect x="14" y="14" width="6" height="6" rx="1"></rect>
              </svg>
            </button>

            <button class="csct-icon-btn csct-debug-button" type="button" aria-label="Open Timeline Capture diagnostics" title="Diagnostics">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path d="M9 4h6M10 4V2m4 2V2M8 8H5m3 4H4m4 4H5m11-8h3m-3 4h4m-4 4h3"></path>
                <rect x="8" y="6" width="8" height="14" rx="4"></rect>
                <path d="M10.5 10h3M10.5 14h3"></path>
              </svg>
            </button>
          </div>

        </div>

        <div class="csct-debug-shell" aria-hidden="true">
          <div class="csct-debug-clip">
            <div class="csct-debug-body">
              <div class="csct-debug-header">
                <div>
                  <strong>Capture Diagnostics</strong>
                  <span>Shows Capture → database save → Bank reload → Bank display separately.</span>
                </div>
                <button class="csct-icon-btn csct-debug-close" type="button" aria-label="Close diagnostics" title="Close diagnostics">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"></path></svg>
                </button>
              </div>

              <div class="csct-debug-status-grid" aria-live="polite">
                <div><span>Capture button</span><strong data-debug="capture">—</strong></div>
                <div><span>Engine</span><strong data-debug="engine">—</strong></div>
                <div><span>Video</span><strong data-debug="video">—</strong></div>
                <div><span>Player time</span><strong data-debug="time">—</strong></div>
                <div><span>Next interval</span><strong data-debug="next">—</strong></div>
                <div><span>Last attempted</span><strong data-debug="attempt">—</strong></div>
                <div><span>Last captured</span><strong data-debug="captured">—</strong></div>
                <div><span>Timeline storage</span><strong data-debug="timeline">—</strong></div>
                <div><span>Bank database</span><strong data-debug="bank">—</strong></div>
                <div><span>Bank display</span><strong data-debug="bank-display">—</strong></div>
                <div><span>Bank DB / loaded</span><strong data-debug="bank-counts">—</strong></div>
                <div><span>Latest frame loaded</span><strong data-debug="bank-latest">—</strong></div>
                <div><span>Bank view</span><strong data-debug="bank-open">—</strong></div>
                <div><span>Tab</span><strong data-debug="visibility">—</strong></div>
                <div><span>Last method</span><strong data-debug="method">—</strong></div>
                <div><span>Capture architecture</span><strong data-debug="architecture">—</strong></div>
                <div><span>CineScan clean cycle</span><strong data-debug="clean-cycle">—</strong></div>
                <div><span>Clean hold</span><strong data-debug="overlay-candidates">—</strong></div>
                <div><span>UI restore</span><strong data-debug="overlay-restores">—</strong></div>
                <div><span>Phase timing</span><strong data-debug="phase-timing">—</strong></div>
                <div><span>Screenshot safety</span><strong data-debug="layer-invariants">—</strong></div>
                <div><span>Frame paths</span><strong data-debug="frame-paths">—</strong></div>
                <div><span>Player UI</span><strong data-debug="player-ui">—</strong></div>
                <div><span>Capture serialization</span><strong data-debug="serialization">—</strong></div>
                <div><span>Recon scan</span><strong data-debug="recon-status">—</strong></div>
                <div><span>Recon candidates</span><strong data-debug="recon-candidates">—</strong></div>
              </div>

              <div class="csct-debug-error" hidden>
                <span>Latest error</span>
                <strong class="csct-debug-error-text">None</strong>
              </div>

              <div class="csct-debug-actions">
                <div class="csct-debug-hold-control" title="The clean state remains active until Chrome returns the completed screenshot.">
                  <span>Clean hold</span>
                  <strong>Full screenshot request</strong>
                </div>
                <button class="csct-debug-action csct-debug-scan" type="button">Scan Visible Player UI</button>
                <button class="csct-debug-action csct-debug-test" type="button">Run Stable CineScan Test</button>
                <button class="csct-debug-action csct-debug-copy" type="button">Copy Report</button>
                <button class="csct-debug-action csct-debug-download" type="button">Download Log</button>
                <button class="csct-debug-action csct-debug-clear" type="button">Clear Log</button>
              </div>

              <div class="csct-debug-log" role="log" aria-label="Recent Timeline Capture diagnostic events"></div>
            </div>
          </div>
        </div>

        <div class="csct-grid-shell">
          <div class="csct-grid-clip">
            <div class="csct-grid-body">
              <div class="csct-grid-toolbar">
                <div class="csct-grid-heading">
                  <strong>Timeline Capture Frames</strong>
                  <span>Captured frames stored locally by Timeline Capture.</span>
                </div>

                <label class="csct-format-wrap" title="Captured image file format">
                  <span>Format</span>
                  <select class="csct-format" aria-label="Captured image file format">
                    <option value="jpeg">JPEG</option>
                    <option value="png">PNG</option>
                  </select>
                </label>

                <span class="csct-chip csct-source-chip">All Videos</span>
                <span class="csct-chip csct-frame-count">0 frames</span>

                <button class="csct-icon-btn csct-export-button" type="button" aria-label="Export all captured frames" title="Export all frames as a ZIP">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <path d="M12 4v10"></path><path d="m8 10 4 4 4-4"></path><path d="M5 19h14"></path>
                  </svg>
                </button>

                <button class="csct-icon-btn csct-clear-button" type="button" aria-label="Clear all captured frames" title="Clear the entire capture library">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <path d="M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12"></path>
                  </svg>
                </button>

                <button class="csct-icon-btn csct-close-grid" type="button" aria-label="Close Image Bank" title="Close Image Bank">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
                    <path d="m7 7 10 10M17 7 7 17"></path>
                  </svg>
                </button>
              </div>

              <div class="csct-grid-scroll">
                <div class="csct-grid"></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="csct-context-menu" hidden>
        <button class="csct-go-scene" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
            <path d="M5 12h12M13 8l4 4-4 4"></path><path d="M19 5v14"></path>
          </svg>
          <span>Open source at scene</span>
        </button>
        <button class="csct-download-frame" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
            <path d="M12 4v10"></path><path d="m8 10 4 4 4-4"></path><path d="M5 19h14"></path>
          </svg>
          <span>Download image</span>
        </button>
        <button class="csct-remove-frame" type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
            <path d="M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12"></path>
          </svg>
          <span>Delete frame</span>
        </button>
      </div>

      <div class="csct-toast" role="status" aria-live="polite"></div>

      <section class="csct-bank-mp" aria-label="CineScan Image Bank" aria-hidden="true">
        <iframe class="csct-bank-frame" title="CineScan Image Bank"></iframe>
        <button class="csct-bank-close" type="button" aria-label="Close Image Bank" title="Close Image Bank">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
            <path d="m7 7 10 10M17 7 7 17"></path>
          </svg>
        </button>
      </section>
    `;

    document.documentElement.appendChild(root);
    state.root = root;
    state.panel = root.querySelector(".csct-panel");

    const intervalSelect = root.querySelector(".csct-interval");
    const sizeSelect = root.querySelector(".csct-size");
    const formatSelect = root.querySelector(".csct-format");
    refreshIntervalOptions();
    intervalSelect.value = String(state.intervalSeconds);
    sizeSelect.value = state.captureSize;
    formatSelect.value = state.captureFormat;
    updateGridSize();
    applySavedPosition();
    bindUIEvents();
    updateCaptureUI();
    renderFrames();
    await loadFrames();
  }

  function bindUIEvents() {
    const root = state.root;
    const intervalSelect = root.querySelector(".csct-interval");
    const sizeSelect = root.querySelector(".csct-size");
    const formatSelect = root.querySelector(".csct-format");
    const powerButton = root.querySelector(".csct-power");
    const gridButton = root.querySelector(".csct-grid-button");
    const closeGridButton = root.querySelector(".csct-close-grid");
    const clearButton = root.querySelector(".csct-clear-button");
    const exportButton = root.querySelector(".csct-export-button");
    const grip = root.querySelector(".csct-grip");
    const contextMenu = root.querySelector(".csct-context-menu");
    const bankCloseButton = root.querySelector(".csct-bank-close");
    const debugButton = root.querySelector(".csct-debug-button");
    const debugCloseButton = root.querySelector(".csct-debug-close");

    intervalSelect.addEventListener("change", async () => {
      const previousInterval = state.intervalSeconds;
      state.intervalSeconds = Number(intervalSelect.value);
      logDebug("settings", "interval-changed", `${previousInterval}s → ${state.intervalSeconds}s`);
      resetCaptureSchedule();
      await saveSettings();
      updateCaptureUI();
    });

    sizeSelect.addEventListener("change", async () => {
      state.captureSize = sizeSelect.value;
      updateGridSize();
      await saveSettings();
      const preset = SIZE_PRESETS[state.captureSize] || SIZE_PRESETS.medium;
      showToast(`Capture size: ${preset.label}.`);
    });

    formatSelect.addEventListener("change", async () => {
      state.captureFormat = formatSelect.value === "png" ? "png" : "jpeg";
      await saveSettings();
      showToast(`New captures will save as ${state.captureFormat === "png" ? "PNG" : "JPEG"}.`);
    });

    powerButton.addEventListener("click", () => {
      void setCapturing(!state.capturing);
    });

    gridButton.addEventListener("click", () => {
      void openImageBank();
    });


    closeGridButton.addEventListener("click", () => {
      void setGridOpen(false);
    });

    bankCloseButton.addEventListener("click", () => {
      void closeImageBank();
    });

    debugButton.addEventListener("click", () => setDebugOpen(!state.debugOpen));
    debugCloseButton.addEventListener("click", () => setDebugOpen(false));
    root.querySelector(".csct-debug-scan").addEventListener("click", () => void runOverlayReconnaissance());
    root.querySelector(".csct-debug-test").addEventListener("click", () => void runDebugCaptureTest());
    root.querySelector(".csct-debug-copy").addEventListener("click", () => void copyDebugReport());
    root.querySelector(".csct-debug-download").addEventListener("click", () => void downloadDebugReport());
    root.querySelector(".csct-debug-clear").addEventListener("click", () => void clearDebugLog());

    clearButton.addEventListener("click", () => {
      void clearTimeline();
    });

    exportButton.addEventListener("click", () => {
      void exportAllFrames();
    });

    root.querySelector(".csct-go-scene").addEventListener("click", () => {
      void goToActiveScene();
    });

    root.querySelector(".csct-download-frame").addEventListener("click", () => {
      void downloadActiveFrame();
    });

    root.querySelector(".csct-remove-frame").addEventListener("click", () => {
      void removeActiveFrame();
    });

    contextMenu.addEventListener("click", (event) => event.stopPropagation());
    attachGlobalUiListeners();
    grip.addEventListener("pointerdown", startPanelDrag);
  }

  function handleDocumentPointerDown(event) {
    if (!state.root) return;
    const menu = state.root.querySelector(".csct-context-menu");
    if (!menu.hidden && !menu.contains(event.target)) closeContextMenu();
  }

  function attachGlobalUiListeners() {
    if (state.globalUiListenersAttached) return;
    state.globalUiListenersAttached = true;
    document.addEventListener("pointerdown", handleDocumentPointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", keepPanelInViewport);
  }

  function detachGlobalUiListeners() {
    if (!state.globalUiListenersAttached) return;
    state.globalUiListenersAttached = false;
    document.removeEventListener("pointerdown", handleDocumentPointerDown, true);
    document.removeEventListener("keydown", handleKeyDown, true);
    window.removeEventListener("resize", keepPanelInViewport);
    window.removeEventListener("pointermove", movePanel, true);
    window.removeEventListener("pointerup", stopPanelDrag, true);
    window.removeEventListener("pointercancel", stopPanelDrag, true);
  }

  function handleKeyDown(event) {
    if ((!state.visible && !state.bankOpen) || event.key !== "Escape") return;

    if (state.bankOpen) {
      void closeImageBank();
      return;
    }

    const menu = state.root.querySelector(".csct-context-menu");
    if (!menu.hidden) {
      closeContextMenu();
      return;
    }

    if (state.debugOpen) {
      setDebugOpen(false);
      return;
    }

    if (state.gridOpen) {
      void setGridOpen(false);
      return;
    }

    state.visible = false;
    state.panel.classList.add("csct-hidden");
  }

  async function openImageBank() {
    if (!state.root) return;
    if (state.bankOpen) {
      logDebug("bank", "already-open", "Image Bank is already open");
      return;
    }
    if (state.bankOpeningPromise) return state.bankOpeningPromise;

    state.bankOpeningPromise = (async () => {
      logDebug("bank", "opening", "Image Bank requested");
      let bank = state.root.querySelector(".csct-bank-mp");
      let frame = state.root.querySelector(".csct-bank-frame");
      for (let attempt = 0; (!bank || !frame) && attempt < 4; attempt += 1) {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        bank = state.root?.querySelector(".csct-bank-mp");
        frame = state.root?.querySelector(".csct-bank-frame");
      }
      if (!bank || !frame) throw new Error("Image Bank UI is not ready yet");

      const video = getPrimaryVideo();
      state.bankVideoWasPlaying = Boolean(video && !video.paused && !video.ended);
      state.bankPausedVideo = video || null;
      state.bankPausedAt = video ? Number(video.currentTime || 0) : null;
      if (state.bankVideoWasPlaying) {
        try { video.pause(); } catch {}
        logDebug("bank", "video-paused", `Paused source at ${formatTime(state.bankPausedAt || 0)}`);
      } else {
        logDebug("bank", "video-already-paused", video ? formatTime(video.currentTime || 0) : "No video found");
      }

      resetCaptureSchedule();

      try {
        await sendRuntimeMessage({ type: "CSCT_SYNC_ALL_TO_IMAGE_BANK" });
      } catch (error) {
        console.warn("Timeline Capture could not sync existing captures into the Image Bank.", error);
      }

      if (!frame.getAttribute("src")) {
        frame.src = chrome.runtime.getURL("image-bank/index.html");
      }

      state.bankOpen = true;
      state.root.classList.add("csct-bank-open");
      bank.classList.add("csct-open");
      bank.setAttribute("aria-hidden", "false");
      closeContextMenu();
      logDebug("bank", "open", "Video and interval capture are paused while viewing the Image Bank");
      state.debugBankDisplayStatus = "REFRESH REQUESTED";
      state.debugBankExpectedFramePresent = null;
      state.debugBankExpectedFrameRendered = null;
      requestImageBankFullRefresh("bank-open");
      sendImageBankToolState();
      updateCaptureUI();
    })();

    try {
      await state.bankOpeningPromise;
    } finally {
      state.bankOpeningPromise = null;
    }
  }

  async function closeImageBank({ resumePlayback = true } = {}) {
    if (!state.root || !state.bankOpen) return;
    const bank = state.root.querySelector(".csct-bank-mp");
    const shouldResumePlayback = resumePlayback && state.bankVideoWasPlaying;
    const pausedVideo = state.bankPausedVideo;

    state.bankOpen = false;
    state.root.classList.remove("csct-bank-open");
    bank?.classList.remove("csct-open");
    bank?.setAttribute("aria-hidden", "true");
    state.captureRetryAt = 0;
    resetCaptureSchedule();

    let resumed = false;
    if (shouldResumePlayback) {
      const video = pausedVideo?.isConnected ? pausedVideo : getPrimaryVideo();
      if (video && !video.ended) {
        try {
          await video.play();
          resumed = true;
        } catch (error) {
          logDebug("bank", "resume-blocked", error?.message || "Browser blocked playback resume");
        }
      }
    }

    state.bankVideoWasPlaying = false;
    state.bankPausedVideo = null;
    state.bankPausedAt = null;
    state.captureResumeAt = Date.now() + 120;

    if (state.capturing) {
      const video = getPrimaryVideo();
      if (video) attachTrackedVideo(video);
      // Opening the Bank never stops the interval timer. Do not rebuild the
      // engine here; simply clear the pause and let the existing timer continue.
      // The watchdog restarts the timer only if it is genuinely missing.
      if (!state.timer) {
        logDebug("engine", "resume-repair", "Capture timer was missing after Bank close; restarting once");
        startCaptureLoop();
      } else {
        logDebug("engine", "resume", "Existing capture timer continued after Bank close");
      }
    }

    logDebug("bank", "closed", shouldResumePlayback
      ? resumed ? "Image Bank closed; source playback resumed" : "Image Bank closed; source remains paused"
      : "Image Bank closed; source was already paused");
    updateCaptureUI();
  }

  async function setGridOpen(open) {
    state.gridOpen = open;
    state.panel.classList.toggle("csct-grid-open", open);
    const button = state.root.querySelector(".csct-grid-button");
    button.classList.toggle("csct-active", open);
    button.setAttribute("aria-label", open ? "Close Image Bank" : "Open Image Bank");
    closeContextMenu();

    if (open) {
      await loadFrames();
      requestAnimationFrame(keepPanelInViewport);
    }
  }

  async function setCapturing(capturing) {
    state.capturing = capturing;
    logDebug("capture", capturing ? "on" : "off", capturing ? `Interval ${state.intervalSeconds}s` : "Capture disabled");
    resetCaptureSchedule();
    await saveSettings();
    updateCaptureUI();

    if (capturing) {
      const video = getPrimaryVideo();
      if (!video) {
        showToast("No playable HTML5 video found on this page.");
      } else if (video.paused) {
        showToast("Capture is on. Frames will save when the video plays.");
      } else {
        showToast(`Next capture: ${formatTime(getNextBoundary(video.currentTime))}`);
      }
      ensureCaptureLoop();
    } else {
      stopCaptureLoop();
    }
  }

  function startCaptureLoop() {
    if (state.timer) return;
    logDebug("engine", "running", "Capture timer started");
    state.timer = window.setInterval(() => {
      void captureLoopTick().catch((error) => {
        const message = error?.message || String(error);
        logDebug("error", "loop-tick-failed", message);
        console.debug("Timeline Capture loop tick recovered.", error);
      });
    }, 125);
    updateCaptureUI();
    if (Date.now() >= state.captureResumeAt) {
      void captureLoopTick().catch((error) => {
        const message = error?.message || String(error);
        logDebug("error", "initial-loop-tick-failed", message);
        console.debug("Timeline Capture initial loop tick recovered.", error);
      });
    }
  }

  function ensureCaptureLoop() {
    if (!state.capturing) return;
    if (!state.timer) startCaptureLoop();
    updateCaptureUI();
  }

  function stopCaptureLoop() {
    if (state.timer) window.clearInterval(state.timer);
    if (state.timer) logDebug("engine", "stopped", "Capture timer stopped");
    state.timer = null;
    if (state.playerUiPauseActive) {
      state.playerUiPauseActive = false;
      state.debugPlayerUiPauseExits += 1;
      state.debugPlayerUiPausedAt = null;
    }
    detachTrackedVideo();
    resetCaptureSchedule();
    updateCaptureUI();
  }

  function startCaptureWatchdog() {
    if (state.watchdogTimer) return;
    state.watchdogTimer = window.setInterval(() => {
      if (!state.capturing) return;
      ensureCaptureLoop();
      reconnectTrackedVideo();
      updateCaptureUiIdleState();
      if (document.visibilityState === "visible" && Date.now() >= state.captureResumeAt) {
        void captureLoopTick().catch(() => {});
      }
    }, 1000);
  }

  function stopCaptureWatchdog() {
    if (state.watchdogTimer) window.clearInterval(state.watchdogTimer);
    state.watchdogTimer = null;
  }

  function reconnectTrackedVideo() {
    if (!state.capturing) return;
    const video = getPrimaryVideo();
    if (video && (video !== state.trackedVideo || !state.trackedVideo?.isConnected)) {
      attachTrackedVideo(video);
      updateVideoStatus(video);
    }
  }

  function startVideoWatcher() {
    if (state.videoObserver || state.videoWatchTimer) return;
    const rootNode = document.documentElement || document;
    state.videoObserver = new MutationObserver(() => reconnectTrackedVideo());
    state.videoObserver.observe(rootNode, { childList: true, subtree: true });
    state.videoWatchTimer = window.setInterval(reconnectTrackedVideo, 750);
  }

  function stopVideoWatcher() {
    state.videoObserver?.disconnect?.();
    state.videoObserver = null;
    if (state.videoWatchTimer) window.clearInterval(state.videoWatchTimer);
    state.videoWatchTimer = null;
  }

  function handleCaptureLifecycleWake(event) {
    const now = Date.now();
    if (now - state.lastLifecycleWakeAt < 50) return;
    state.lastLifecycleWakeAt = now;
    logDebug("lifecycle", "wake", `${event?.type || "unknown"}; ${document.visibilityState}; focus=${document.hasFocus()}`);
    if (!state.capturing) return;
    state.captureResumeAt = Math.min(state.captureResumeAt, now + 120);
    reconnectTrackedVideo();
    resetCaptureSchedule();
    ensureCaptureLoop();
  }

  function attachCaptureLifecycleListeners() {
    if (state.lifecycleListenersAttached) return;
    state.lifecycleListenersAttached = true;
    document.addEventListener("visibilitychange", handleCaptureLifecycleWake, true);
    window.addEventListener("focus", handleCaptureLifecycleWake, true);
    window.addEventListener("pageshow", handleCaptureLifecycleWake, true);
  }

  function removeCaptureLifecycleListeners() {
    if (!state.lifecycleListenersAttached) return;
    state.lifecycleListenersAttached = false;
    document.removeEventListener("visibilitychange", handleCaptureLifecycleWake, true);
    window.removeEventListener("focus", handleCaptureLifecycleWake, true);
    window.removeEventListener("pageshow", handleCaptureLifecycleWake, true);
  }

  function resetCaptureSchedule() {
    state.nextCaptureTime = null;
    state.lastVideoTime = null;
  }

  function getNextBoundary(currentTime) {
    const interval = state.intervalSeconds;
    const current = Math.max(0, Number(currentTime) || 0);
    const nearBoundaryTolerance = 0.08;
    let boundary = Math.ceil((current - nearBoundaryTolerance) / interval) * interval;
    if (boundary <= 0) boundary = interval;
    if (boundary < current - nearBoundaryTolerance) boundary += interval;
    return boundary;
  }

  function getNextFutureBoundary(currentTime) {
    const interval = Math.max(1, Number(state.intervalSeconds) || 5);
    const current = Math.max(0, Number(currentTime) || 0);
    return Math.max(interval, (Math.floor((current + 0.12) / interval) + 1) * interval);
  }

  function attachTrackedVideo(video) {
    if (state.trackedVideo === video) return;
    const replaced = Boolean(state.trackedVideo);
    detachTrackedVideo();
    logDebug("video", replaced ? "replaced" : "connected", `${video.videoWidth || 0}×${video.videoHeight || 0}; readyState=${video.readyState}`);
    state.trackedVideo = video;
    state.trackedSeekingHandler = () => resetCaptureSchedule();
    state.trackedResumeHandler = () => {
      if (!state.capturing) return;
      state.captureResumeAt = Date.now() + 80;
      resetCaptureSchedule();
      ensureCaptureLoop();
    };
    video.addEventListener("seeking", state.trackedSeekingHandler, true);
    video.addEventListener("loadedmetadata", state.trackedSeekingHandler, true);
    video.addEventListener("play", state.trackedResumeHandler, true);
    video.addEventListener("playing", state.trackedResumeHandler, true);
    resetCaptureSchedule();
  }

  function detachTrackedVideo() {
    if (state.trackedVideo) logDebug("video", "disconnected", "Tracked video element detached");
    if (state.trackedVideo && state.trackedSeekingHandler) {
      state.trackedVideo.removeEventListener("seeking", state.trackedSeekingHandler, true);
      state.trackedVideo.removeEventListener("loadedmetadata", state.trackedSeekingHandler, true);
      if (state.trackedResumeHandler) {
        state.trackedVideo.removeEventListener("play", state.trackedResumeHandler, true);
        state.trackedVideo.removeEventListener("playing", state.trackedResumeHandler, true);
      }
    }
    state.trackedVideo = null;
    state.trackedSeekingHandler = null;
    state.trackedResumeHandler = null;
  }

  async function captureLoopTick() {
    if (!state.capturing) return;
    if (state.captureTickActive) {
      state.debugTickLockSkips += 1;
      return;
    }
    if (state.isCapturingFrame) return;

    state.captureTickActive = true;
    try {
      if (Date.now() < state.captureResumeAt || Date.now() < state.captureRetryAt) return;

      if (state.bankOpen) {
        updateDebugVideoState("bank open");
        updateVideoStatus(getPrimaryVideo());
        return;
      }

      await refreshPageContextIfNeeded();

      const video = getPrimaryVideo();
      if (!video) {
        updateDebugVideoState("no video");
        updateVideoStatus(null);
        return;
      }

      attachTrackedVideo(video);
      if (video.readyState < 2 || video.paused || video.ended) {
        const reason = video.readyState < 2 ? `not ready (${video.readyState})` : video.ended ? "ended" : "paused";
        updateDebugVideoState(reason);
        updateVideoStatus(video);
        return;
      }
      updateDebugVideoState("playing");
      const currentTime = Number(video.currentTime) || 0;

      // Player controls are observed for diagnostics only. Timeline Capture no
      // longer pauses or moves its schedule when the HBO/streaming UI is awake.
      const playerUiAwake = shouldUseRenderedTabCapture() && isPlayerUiLikelyAwake(video);
      updateDebugPlayerUiState(playerUiAwake);
      if (state.playerUiPauseActive) {
        state.playerUiPauseActive = false;
        state.debugPlayerUiPauseExits += 1;
        state.debugPlayerUiPausedAt = null;
      }

      if (state.lastVideoTime !== null) {
        const delta = currentTime - state.lastVideoTime;
        if (delta < -0.5 || delta > 1.5) resetCaptureSchedule();
      }
      state.lastVideoTime = currentTime;

      if (state.nextCaptureTime === null) {
        state.nextCaptureTime = getNextBoundary(currentTime);
        logDebug("schedule", "set", `Next ${formatTime(state.nextCaptureTime)} from ${formatTime(currentTime)}`);
      }

      if (currentTime + 0.12 < state.nextCaptureTime) {
        updateVideoStatus(video);
        return;
      }

      const interval = state.intervalSeconds;
      const latestDueBoundary = Math.max(interval, Math.floor((currentTime + 0.12) / interval) * interval);
      let targetTime = state.nextCaptureTime;
      if (latestDueBoundary > targetTime) {
        const skipped = Math.max(0, Math.round((latestDueBoundary - targetTime) / interval));
        if (skipped > 0) {
          state.debugSkippedBacklogFrames += skipped;
          logDebug("schedule", "backlog-skipped", `${skipped} old interval${skipped === 1 ? "" : "s"}; capturing latest due ${formatTime(latestDueBoundary)}`);
        }
        targetTime = latestDueBoundary;
      }
      state.nextCaptureTime = targetTime + interval;

      const id = makeCaptureId(state.pageKey, targetTime);
      state.debugLastCaptureAttempt = targetTime;
      logDebug("interval", "reached", `${formatTime(targetTime)} at player ${formatTime(currentTime)}`);
      if (await frameExists(id)) {
        logDebug("interval", "duplicate", `${formatTime(targetTime)} already exists in Timeline storage`);
        return;
      }
      await captureVideoFrame(video, targetTime, id);
    } finally {
      state.captureTickActive = false;
    }
  }

  function estimateDataUrlBytes(dataUrl = "") {
    const comma = String(dataUrl).indexOf(",");
    if (comma < 0) return 0;
    const payload = String(dataUrl).slice(comma + 1);
    if (!payload) return 0;
    if (!String(dataUrl).slice(0, comma).includes(";base64")) {
      try { return new TextEncoder().encode(decodeURIComponent(payload)).byteLength; } catch { return payload.length; }
    }
    const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor(payload.length * 3 / 4) - padding);
  }

  function collectPlaybackCaptureMetrics(video, playbackQuality = null) {
    const now = performance.now();
    const mediaTime = Number(video?.currentTime) || 0;
    const decodedVideoBytes = Math.max(0, Number(video?.webkitVideoDecodedByteCount) || 0);
    const previous = state.playbackByteSamples.get(video);
    let estimatedVideoBitrateBps = 0;
    let bitrateSampleSeconds = 0;

    if (decodedVideoBytes > 0 && previous && decodedVideoBytes >= previous.decodedVideoBytes) {
      const mediaDelta = Math.abs(mediaTime - previous.mediaTime);
      const wallDelta = Math.max(0, (now - previous.wallTime) / 1000);
      const seconds = mediaDelta >= .25 ? mediaDelta : wallDelta;
      const byteDelta = decodedVideoBytes - previous.decodedVideoBytes;
      if (seconds >= .25 && seconds <= 30 && byteDelta > 0) {
        estimatedVideoBitrateBps = Math.round((byteDelta * 8) / seconds);
        bitrateSampleSeconds = Number(seconds.toFixed(3));
      }
    }

    state.playbackByteSamples.set(video, { decodedVideoBytes, mediaTime, wallTime: now });
    return {
      decodedVideoBytes,
      estimatedVideoBitrateBps,
      bitrateSampleSeconds,
      bitrateSource: estimatedVideoBitrateBps > 0 ? "webkitVideoDecodedByteCount delta" : "",
      totalVideoFrames: Number(playbackQuality?.totalVideoFrames) || 0,
      droppedVideoFrames: Number(playbackQuality?.droppedVideoFrames) || 0,
      corruptedVideoFrames: Number(playbackQuality?.corruptedVideoFrames) || 0
    };
  }

  function beginCineScanTimelineBlink() {
    const targets = [...new Set([document.documentElement, document.body].filter(Boolean))];
    targets.forEach(element => element.classList.add("fso-timeline-capture-blink"));
    return () => targets.forEach(element => element.classList.remove("fso-timeline-capture-blink"));
  }

  async function captureVideoFrame(video, targetTime, id) {
    if (!Number.isFinite(targetTime) || targetTime <= 0 || !video.videoWidth || !video.videoHeight) return;

    state.isCapturingFrame = true;
    logDebug("capture", "started", `${formatTime(targetTime)}; source ${video.videoWidth}×${video.videoHeight}`);

    try {
      const preset = SIZE_PRESETS[state.captureSize] || SIZE_PRESETS.medium;
      const endBlink = beginCineScanTimelineBlink();
      let capture;
      try {
        await waitForSinglePaint();
        capture = await captureCurrentVideoImage(video, preset);
      } finally {
        endBlink();
      }
      state.debugLastMethod = capture.method || "unknown";
      logDebug("capture", "image-ready", `${capture.method}; ${capture.width}×${capture.height}; ${capture.mimeType}`);
      const playbackQuality = typeof video.getVideoPlaybackQuality === "function"
        ? video.getVideoPlaybackQuality()
        : null;
      const playbackMetrics = collectPlaybackCaptureMetrics(video, playbackQuality);
      const titleInfo = resolveCaptureTitleInfo();
      const frame = {
        id,
        pageKey: state.pageKey,
        pageUrl: location.href,
        sourceLabel: state.sourceLabel,
        title: titleInfo.displayTitle,
        showTitle: titleInfo.showTitle || "",
        episodeTitle: titleInfo.episodeTitle || "",
        seasonName: titleInfo.seasonName || "",
        episodeNumber: titleInfo.episodeNumber || "",
        seasonNumber: titleInfo.seasonNumber || "",
        time: targetTime,
        wholeSecond: Math.round(targetTime),
        timeLabel: formatTime(targetTime),
        width: capture.width,
        height: capture.height,
        sourceWidth: Number(video.videoWidth) || capture.width,
        sourceHeight: Number(video.videoHeight) || capture.height,
        totalVideoFrames: playbackMetrics.totalVideoFrames,
        droppedVideoFrames: playbackMetrics.droppedVideoFrames,
        corruptedVideoFrames: playbackMetrics.corruptedVideoFrames,
        decodedVideoBytes: playbackMetrics.decodedVideoBytes,
        estimatedVideoBitrateBps: playbackMetrics.estimatedVideoBitrateBps,
        bitrateSampleSeconds: playbackMetrics.bitrateSampleSeconds,
        bitrateSource: playbackMetrics.bitrateSource,
        captureFileBytes: estimateDataUrlBytes(capture.dataUrl),
        createdAt: Date.now(),
        mimeType: capture.mimeType,
        captureMethod: capture.method,
        dataUrl: capture.dataUrl
      };

      const saveResult = await sendRuntimeMessage({ type: "CSCT_DB_PUT_FRAME", frame });
      state.debugLastTimelineSave = saveResult?.timelineSaved ? targetTime : null;
      state.debugLastBankSave = saveResult?.bankSaved ? targetTime : null;
      if (saveResult?.bankSaved) {
        state.debugLastBankSavedFrameId = frame.id;
        state.debugBankDisplayStatus = state.bankOpen ? "WAITING FOR BANK DISPLAY" : "UNVERIFIED · BANK CLOSED";
        state.debugBankExpectedFramePresent = null;
        state.debugBankExpectedFrameRendered = null;
      }
      logDebug("storage", saveResult?.timelineSaved ? "timeline-saved" : "timeline-failed", `${formatTime(targetTime)}${saveResult?.timelineError ? ` · ${saveResult.timelineError}` : ""}`);
      logDebug("storage", saveResult?.bankSaved ? "bank-saved" : "bank-failed", `${formatTime(targetTime)}${saveResult?.bankError ? ` · ${saveResult.bankError}` : ""}`);
      if (!saveResult?.bankSaved) throw new Error(saveResult?.bankError || "Image Bank save was not confirmed");
      state.debugLastCaptureSuccess = targetTime;
      logDebug("capture", "complete", `${formatTime(targetTime)} saved through Image Bank`);
      state.consecutiveCaptureErrors = 0;
      state.captureRetryAt = 0;
      state.imageDataCache.set(frame.id, frame.dataUrl);
      if (state.libraryLoaded) {
        insertFrameInMemory(stripFrameData(frame));
        renderFrames();
      }
      notifyImageBankFrameSaved(frame.id);
      updateVideoStatus(video);
    } catch (error) {
      if (error?.code === "CSCT_BANK_OVERLAY_DEFERRED") {
        logDebug("bank", "capture-deferred", `${formatTime(targetTime)} · protected stream requires visible video`);
        state.captureRetryAt = 0;
        state.consecutiveCaptureErrors = 0;
        updateVideoStatus(video, `On · bank open · next ${formatTime(state.nextCaptureTime ?? getNextBoundary(video.currentTime || 0))}`);
        return;
      }

      console.warn("Timeline Capture frame capture failed.", error);
      state.debugLastError = error?.message || String(error);
      logDebug("error", "capture-failed", state.debugLastError);
      state.consecutiveCaptureErrors += 1;
      state.captureRetryAt = Date.now() + Math.min(2500, 500 + state.consecutiveCaptureErrors * 250);
      resetCaptureSchedule();
      const now = Date.now();
      if (now - state.lastCaptureErrorToastAt > 5000) {
        state.lastCaptureErrorToastAt = now;
        showToast(error?.message || "Capture skipped; Timeline Capture will keep trying.");
      }
      updateVideoStatus(video, "On · retrying clean capture");
      ensureCaptureLoop();
    } finally {
      state.isCapturingFrame = false;
    }
  }

  async function captureCurrentVideoImage(video, preset) {
    // Match CineScan 2.61: first try the actual decoded video frame. This path
    // contains no website controls, playhead, captions, or CineScan UI. DRM
    // streams often return black pixels, so we validate the image before using it.
    const direct = captureDirectVideoCanvasClean(video, preset);
    if (direct) {
      state.debugDirectCanvasFrames += 1;
      return direct;
    }

    // Player activity is diagnostic only. It must never block a scheduled frame.
    // The CineScan clean-tab fallback continues even when native controls are awake.
    updateDebugPlayerUiState(isPlayerUiLikelyAwake(video));

    if (state.bankOpen) {
      const error = new Error("Protected-stream capture deferred while Image Bank covers the video.");
      error.code = "CSCT_BANK_OVERLAY_DEFERRED";
      throw error;
    }

    // Protected-stream fallback: CineScan 2.61 clean capture with an experimental
    // early-restore hold. The website/UI clean state is restored shortly after
    // Chrome starts the screenshot request instead of waiting for image delivery.
    const rendered = await captureRenderedTabVideo(video, preset);
    state.debugCleanTabFrames += 1;
    return rendered;
  }

  function shouldUseRenderedTabCapture() {
    const hostname = location.hostname.toLowerCase();
    return TAB_CAPTURE_HOSTS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  }

  function encodeCanvas(canvas, preset) {
    if (state.captureFormat === "png") {
      return {
        dataUrl: canvas.toDataURL("image/png"),
        mimeType: "image/png"
      };
    }

    return {
      dataUrl: canvas.toDataURL("image/jpeg", preset.quality),
      mimeType: "image/jpeg"
    };
  }

  function canvasHasUsablePixels(canvas) {
    try {
      if (!canvas || canvas.width < 2 || canvas.height < 2) return false;
      const sample = document.createElement("canvas");
      sample.width = 120;
      sample.height = Math.max(68, Math.round(sample.width * canvas.height / canvas.width));
      const context = sample.getContext("2d", { willReadFrequently: true });
      if (!context) return false;
      context.drawImage(canvas, 0, 0, sample.width, sample.height);
      const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
      let lit = 0;
      let checked = 0;
      for (let index = 0; index < pixels.length; index += 16) {
        checked += 1;
        if (pixels[index] + pixels[index + 1] + pixels[index + 2] > 8) lit += 1;
        if (lit > 12) return true;
      }
      return lit / Math.max(1, checked) > 0.01;
    } catch {
      return false;
    }
  }

  function captureDirectVideoCanvasClean(video, preset) {
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
    try {
      const requestedMaxWidth = Number.isFinite(preset.maxWidth) ? preset.maxWidth : video.videoWidth;
      const scale = Math.min(1, requestedMaxWidth / video.videoWidth);
      const width = Math.max(2, Math.round(video.videoWidth * scale));
      const height = Math.max(2, Math.round(video.videoHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
      if (!context) return null;
      context.drawImage(video, 0, 0, width, height);
      if (!canvasHasUsablePixels(canvas)) return null;
      const encoded = encodeCanvas(canvas, preset);
      return {
        dataUrl: encoded.dataUrl,
        width,
        height,
        mimeType: encoded.mimeType,
        method: "video-canvas-clean"
      };
    } catch {
      return null;
    }
  }

  function waitForSinglePaint() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }

  function captureSiteSelectorKey() {
    const siteClass = getCaptureSiteClass();
    if (siteClass === "csct-capture-max") return "max";
    if (siteClass === "csct-capture-netflix") return "netflix";
    if (siteClass === "csct-capture-amazon") return "amazon";
    if (siteClass === "csct-capture-youtube") return "youtube";
    return "generic";
  }

  function elementDescriptor(element) {
    if (!(element instanceof Element)) return "unknown";
    const testId = element.getAttribute("data-testid");
    const className = typeof element.className === "string"
      ? element.className.trim().split(/\s+/).slice(0, 2).join(".")
      : "";
    return `${element.tagName.toLowerCase()}${testId ? `[data-testid=${testId}]` : className ? `.${className}` : ""}`.slice(0, 140);
  }

  function isVisibleOverlayCandidate(element, video, pictureRect) {
    if (!(element instanceof HTMLElement)) return false;
    if (!element.isConnected || element === video || element.contains(video) || video.contains(element)) return false;
    if (state.root?.contains(element)) return false;

    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity || 1) < 0.02) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    if (!rectanglesIntersect(rect, pictureRect)) return false;
    return true;
  }

  function collectMinimalOverlayCandidates(video, pictureRect) {
    const selectors = MINIMAL_OVERLAY_SELECTORS[captureSiteSelectorKey()] || MINIMAL_OVERLAY_SELECTORS.generic;
    const result = [];
    const seen = new Set();
    for (const selector of selectors) {
      let matches = [];
      try { matches = document.querySelectorAll(selector); } catch { continue; }
      for (const element of matches) {
        if (seen.has(element)) continue;
        seen.add(element);
        if (isVisibleOverlayCandidate(element, video, pictureRect)) result.push(element);
      }
    }
    // Hide the highest visible ancestor from a nested matching group, not every
    // child inside the same overlay. This keeps style work small and reversible.
    return result.filter((element) => !result.some((other) => other !== element && other.contains(element)));
  }

  function safeClassText(element) {
    if (!(element instanceof Element)) return "";
    if (typeof element.className === "string") return element.className.trim().replace(/\s+/g, " ").slice(0, 220);
    return "";
  }

  function rectIntersectionArea(a, b) {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.right, b.right);
    const bottom = Math.min(a.bottom, b.bottom);
    return Math.max(0, right - left) * Math.max(0, bottom - top);
  }

  function discoverOpenShadowRoots() {
    const roots = [];
    const queue = [document];
    const seen = new Set(queue);
    while (queue.length && roots.length < 80) {
      const current = queue.shift();
      let elements = [];
      try { elements = current.querySelectorAll ? current.querySelectorAll("*") : []; } catch {}
      for (const element of elements) {
        if (element.shadowRoot && !seen.has(element.shadowRoot)) {
          seen.add(element.shadowRoot);
          roots.push({ root: element.shadowRoot, host: element });
          queue.push(element.shadowRoot);
        }
      }
    }
    return roots;
  }

  function deepElementsFromPoint(x, y, shadowRoots) {
    const result = [];
    const seen = new Set();
    const add = (element, source) => {
      if (!(element instanceof Element) || seen.has(element)) return;
      seen.add(element);
      result.push({ element, source });
    };
    try { document.elementsFromPoint(x, y).forEach((element) => add(element, "document")); } catch {}
    for (const item of shadowRoots) {
      try {
        const elements = typeof item.root.elementsFromPoint === "function"
          ? item.root.elementsFromPoint(x, y)
          : [item.root.elementFromPoint?.(x, y)].filter(Boolean);
        elements.forEach((element) => add(element, `shadow:${elementDescriptor(item.host)}`));
      } catch {}
    }
    return result;
  }

  function reconElementRecord(element, video, videoRect, pointHits = 0, pointSources = []) {
    if (!(element instanceof Element) || element === video || video.contains(element) || element.contains(video) || state.root?.contains(element)) return null;
    if (!hasEffectiveVisibility(element)) return null;
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || !rectanglesIntersect(rect, videoRect)) return null;
    const style = getComputedStyle(element);
    const overlapArea = rectIntersectionArea(rect, videoRect);
    const videoArea = Math.max(1, videoRect.width * videoRect.height);
    const elementArea = Math.max(1, rect.width * rect.height);
    const role = String(element.getAttribute("role") || "");
    const aria = String(element.getAttribute("aria-label") || "");
    const testId = String(element.getAttribute("data-testid") || element.getAttribute("data-t") || "");
    const classText = safeClassText(element);
    const id = String(element.id || "");
    const text = String(element.textContent || "").trim().replace(/\s+/g, " ").slice(0, 140);
    const semantic = `${element.tagName} ${id} ${classText} ${role} ${aria} ${testId} ${text}`.toLowerCase();
    const hasControls = Boolean(element.matches("button,input,select,[role='button'],[role='slider'],[role='progressbar']") || element.querySelector("button,input[type='range'],[role='button'],[role='slider'],[role='progressbar']"));
    const hasSvg = Boolean(element.matches("svg") || element.querySelector("svg"));
    const hasUiKeyword = /(control|play|pause|seek|scrub|timeline|progress|volume|mute|caption|subtitle|fullscreen|rewind|forward|settings|episode|skip|overlay|scrim|gradient)/i.test(semantic);
    let score = pointHits * 8;
    if (hasControls) score += 8;
    if (hasUiKeyword) score += 6;
    if (aria || testId || role) score += 3;
    if (hasSvg) score += 2;
    if (style.pointerEvents !== "none") score += 2;
    if (style.position === "absolute" || style.position === "fixed") score += 2;
    if (overlapArea / videoArea > 0.12) score += 2;
    if (rect.top > videoRect.top + videoRect.height * 0.62) score += 2;
    const zValue = Number.parseInt(style.zIndex, 10);
    if (Number.isFinite(zValue) && zValue > 0) score += 1;
    return {
      score,
      descriptor: elementDescriptor(element),
      tag: element.tagName.toLowerCase(),
      id: id.slice(0, 120),
      classes: classText,
      role: role.slice(0, 100),
      ariaLabel: aria.slice(0, 180),
      testId: testId.slice(0, 160),
      text,
      rect: { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
      overlapVideoPct: Number((100 * overlapArea / videoArea).toFixed(1)),
      overlapElementPct: Number((100 * overlapArea / elementArea).toFixed(1)),
      zIndex: style.zIndex,
      position: style.position,
      opacity: style.opacity,
      visibility: style.visibility,
      display: style.display,
      pointerEvents: style.pointerEvents,
      pointHits,
      pointSources: [...new Set(pointSources)].slice(0, 8),
      hasControls,
      hasSvg,
      hasUiKeyword,
      element
    };
  }

  function removeReconHighlights() {
    document.getElementById("csct-recon-highlight-layer")?.remove();
  }

  function showReconHighlights(records, videoRect) {
    removeReconHighlights();
    const layer = document.createElement("div");
    layer.id = "csct-recon-highlight-layer";
    Object.assign(layer.style, { position: "fixed", inset: "0", pointerEvents: "none", zIndex: "2147483646" });
    records.slice(0, 10).forEach((record, index) => {
      const box = document.createElement("div");
      Object.assign(box.style, {
        position: "fixed", left: `${record.rect.left}px`, top: `${record.rect.top}px`, width: `${record.rect.width}px`, height: `${record.rect.height}px`,
        border: "2px solid white", boxSizing: "border-box", boxShadow: "0 0 0 1px black", background: "rgba(255,255,255,.03)"
      });
      const label = document.createElement("span");
      label.textContent = `${index + 1} · ${record.descriptor}`;
      Object.assign(label.style, { position: "absolute", left: "0", top: "0", maxWidth: "280px", padding: "3px 6px", background: "black", color: "white", font: "11px/1.3 system-ui", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" });
      box.appendChild(label);
      layer.appendChild(box);
    });
    const videoBox = document.createElement("div");
    Object.assign(videoBox.style, { position: "fixed", left: `${videoRect.left}px`, top: `${videoRect.top}px`, width: `${videoRect.width}px`, height: `${videoRect.height}px`, border: "1px dashed white", boxSizing: "border-box" });
    layer.appendChild(videoBox);
    document.documentElement.appendChild(layer);
    state.debugReconHighlightCount = Math.min(10, records.length);
    window.setTimeout(removeReconHighlights, 2800);
  }

  async function runOverlayReconnaissance() {
    const button = state.root?.querySelector(".csct-debug-scan");
    if (button) button.disabled = true;
    state.debugReconLastError = "";
    try {
      const video = getPrimaryVideo();
      if (!video) throw new Error("No HTML5 video was found");
      const videoRect = getVisibleVideoRect(video);
      if (!videoRect) throw new Error("The video picture is not visible");
      const shadowRoots = discoverOpenShadowRoots();
      const sampleRatios = [
        [0.06,0.08],[0.5,0.08],[0.94,0.08],
        [0.06,0.5],[0.5,0.5],[0.94,0.5],
        [0.04,0.78],[0.25,0.78],[0.5,0.78],[0.75,0.78],[0.96,0.78],
        [0.04,0.92],[0.18,0.92],[0.35,0.92],[0.5,0.92],[0.65,0.92],[0.82,0.92],[0.96,0.92]
      ];
      const hitMap = new Map();
      const pointSamples = [];
      for (const [xr, yr] of sampleRatios) {
        const x = Math.max(0, Math.min(innerWidth - 1, videoRect.left + videoRect.width * xr));
        const y = Math.max(0, Math.min(innerHeight - 1, videoRect.top + videoRect.height * yr));
        const stack = deepElementsFromPoint(x, y, shadowRoots).slice(0, 18);
        const labels = [];
        stack.forEach(({ element, source }, depth) => {
          if (element === video || video.contains(element) || element.contains(video) || state.root?.contains(element)) return;
          const item = hitMap.get(element) || { hits: 0, sources: [], bestDepth: 999 };
          item.hits += 1;
          item.sources.push(`${Math.round(x)},${Math.round(y)}:${source}`);
          item.bestDepth = Math.min(item.bestDepth, depth);
          hitMap.set(element, item);
          if (labels.length < 6) labels.push(elementDescriptor(element));
        });
        pointSamples.push({ x: Math.round(x), y: Math.round(y), stack: labels });
      }

      let scanned = 0;
      let intersecting = 0;
      const possible = new Set(hitMap.keys());
      const roots = [document, ...shadowRoots.map((item) => item.root)];
      const selector = "button,input,select,svg,[role],[aria-label],[data-testid],[data-t],[class]";
      for (const queryRoot of roots) {
        let elements = [];
        try { elements = queryRoot.querySelectorAll(selector); } catch {}
        for (const element of elements) {
          if (scanned >= 12000) break;
          scanned += 1;
          if (state.root?.contains(element) || element === video || element.contains(video) || video.contains(element)) continue;
          let rect;
          try { rect = element.getBoundingClientRect(); } catch { continue; }
          if (rect.width >= 2 && rect.height >= 2 && rectanglesIntersect(rect, videoRect)) {
            intersecting += 1;
            possible.add(element);
          }
        }
      }

      const records = [];
      for (const element of possible) {
        const hit = hitMap.get(element) || { hits: 0, sources: [] };
        const record = reconElementRecord(element, video, videoRect, hit.hits, hit.sources);
        if (record && (record.score >= 4 || hit.hits > 0)) records.push(record);
      }
      records.sort((a,b) => b.score - a.score || b.pointHits - a.pointHits || b.overlapVideoPct - a.overlapVideoPct);
      const publicRecords = records.slice(0, 40).map(({ element, ...record }) => record);
      state.debugReconRuns += 1;
      state.debugReconLastAt = Date.now();
      state.debugReconElementsScanned = scanned;
      state.debugReconIntersecting = intersecting;
      state.debugReconShadowRoots = shadowRoots.length;
      state.debugReconCandidates = publicRecords;
      state.debugReconPointSamples = pointSamples;
      state.debugReconVideoRect = { left: Math.round(videoRect.left), top: Math.round(videoRect.top), width: Math.round(videoRect.width), height: Math.round(videoRect.height) };
      showReconHighlights(records, videoRect);
      logDebug("recon", "complete", `${publicRecords.length} candidates; scanned ${scanned}; intersecting ${intersecting}; shadow roots ${shadowRoots.length}; highlighted ${Math.min(10, records.length)}`);
      publicRecords.slice(0, 12).forEach((record, index) => logDebug("recon-candidate", String(index + 1), `${record.descriptor}; score ${record.score}; hits ${record.pointHits}; rect ${record.rect.left},${record.rect.top} ${record.rect.width}×${record.rect.height}; role=${record.role || "—"}; aria=${record.ariaLabel || "—"}; testid=${record.testId || "—"}; class=${record.classes || "—"}`));
      showToast(`Player UI scan found ${publicRecords.length} candidates`);
    } catch (error) {
      state.debugReconLastError = error?.message || String(error);
      logDebug("recon", "failed", state.debugReconLastError);
      showToast(state.debugReconLastError);
    } finally {
      if (button) button.disabled = false;
      renderDebugPanel();
    }
  }

  function rememberInlineProperty(element, name) {
    return {
      value: element.style.getPropertyValue(name),
      priority: element.style.getPropertyPriority(name)
    };
  }

  function restoreInlineProperty(element, name, snapshot) {
    if (snapshot.value) element.style.setProperty(name, snapshot.value, snapshot.priority || "");
    else element.style.removeProperty(name);
  }

  function hideElementWithoutLayout(element) {
    const snapshot = {
      element,
      visibility: rememberInlineProperty(element, "visibility"),
      opacity: rememberInlineProperty(element, "opacity"),
      transition: rememberInlineProperty(element, "transition"),
      animation: rememberInlineProperty(element, "animation")
    };
    element.style.setProperty("transition", "none", "important");
    element.style.setProperty("animation", "none", "important");
    element.style.setProperty("visibility", "hidden", "important");
    element.style.setProperty("opacity", "0", "important");
    return snapshot;
  }

  function restoreHiddenElement(snapshot) {
    const { element } = snapshot;
    if (!element?.isConnected) return;
    restoreInlineProperty(element, "visibility", snapshot.visibility);
    restoreInlineProperty(element, "opacity", snapshot.opacity);
    restoreInlineProperty(element, "transition", snapshot.transition);
    restoreInlineProperty(element, "animation", snapshot.animation);
  }

  function getCineScanCaptureSiteClass() {
    const hostname = location.hostname.replace(/^www\./, "").toLowerCase();
    if (/(^|\.)youtube\.com$|(^|\.)youtube-nocookie\.com$/.test(hostname)) return "fso-site-youtube";
    if (/(^|\.)netflix\.com$/.test(hostname)) return "fso-site-netflix";
    if (/(^|\.)max\.com$|(^|\.)hbomax\.com$/.test(hostname)) return "fso-site-max";
    if (hostname.includes("amazon") || hostname.includes("primevideo")) return "fso-site-amazon";
    if (/(^|\.)hulu\.com$/.test(hostname)) return "fso-site-hulu";
    if (/(^|\.)disneyplus\.com$/.test(hostname)) return "fso-site-disney";
    if (/(^|\.)vimeo\.com$/.test(hostname)) return "fso-site-vimeo";
    if (/(^|\.)tv\.apple\.com$/.test(hostname)) return "fso-site-apple";
    return "fso-site-generic";
  }

  function createFastCaptureAckWaiter(token, timeoutMs = 120) {
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        state.fastCaptureAckWaiters.delete(token);
        reject(new Error(`Screenshot dispatch acknowledgement timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      state.fastCaptureAckWaiters.set(token, {
        resolve: (value) => {
          window.clearTimeout(timeout);
          resolve(value);
        }
      });
    });
  }

  function snapshotInlineStyleProperty(element, property) {
    return {
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property)
    };
  }

  function restoreInlineStyleProperty(element, property, snapshot) {
    if (!element?.isConnected) return;
    if (snapshot.value) element.style.setProperty(property, snapshot.value, snapshot.priority || "");
    else element.style.removeProperty(property);
  }

  function stripCineScanFalseColorFilter(value) {
    return String(value || "")
      .replace(/url\((?:"|')?#fso-direct-false-color-filter(?:"|')?\)/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function suspendCineScanDirectFalseColor(video) {
    if (!video) return null;
    const filter = snapshotInlineStyleProperty(video, "filter");
    const webkitFilter = snapshotInlineStyleProperty(video, "-webkit-filter");
    const hasFalseColor = /fso-direct-false-color-filter/i.test(`${filter.value} ${webkitFilter.value}`);
    if (!hasFalseColor) return null;

    const cleanFilter = stripCineScanFalseColorFilter(filter.value);
    const cleanWebkit = stripCineScanFalseColorFilter(webkitFilter.value);
    if (cleanFilter) video.style.setProperty("filter", cleanFilter, filter.priority || "important");
    else video.style.removeProperty("filter");
    if (cleanWebkit) video.style.setProperty("-webkit-filter", cleanWebkit, webkitFilter.priority || "important");
    else video.style.removeProperty("-webkit-filter");

    state.debugFastFalseColorSuspends += 1;
    return { video, filter, webkitFilter };
  }

  function restoreCineScanDirectFalseColor(snapshot) {
    if (!snapshot?.video) return;
    restoreInlineStyleProperty(snapshot.video, "filter", snapshot.filter);
    restoreInlineStyleProperty(snapshot.video, "-webkit-filter", snapshot.webkitFilter);
    state.debugFastFalseColorRestores += 1;
  }

  function getStableCaptureCursor() {
    try {
      const hovered = Array.from(document.querySelectorAll(":hover"));
      const target = hovered[hovered.length - 1] || document.documentElement;
      const cursor = getComputedStyle(target).cursor;
      if (!cursor || cursor === "auto" || cursor === "none") return "default";
      return cursor;
    } catch (_) {
      return "default";
    }
  }

  function enterCineScanCleanCaptureState(video) {
    const siteClass = getCineScanCaptureSiteClass();
    const classTargets = [...new Set([document.documentElement, document.body].filter(Boolean))];
    const cursorTarget = document.documentElement;
    const previousCursorValue = cursorTarget?.style.getPropertyValue("--fso-capture-cursor") || "";
    const previousCursorPriority = cursorTarget?.style.getPropertyPriority("--fso-capture-cursor") || "";
    cursorTarget?.style.setProperty("--fso-capture-cursor", getStableCaptureCursor());
    classTargets.forEach((element) => element.classList.add("fso-capture-mode", siteClass));
    video?.classList.add("fso-capture-video");
    state.debugFastUiClassEntries += 1;
    state.debugMinimalTimelineHideEntries += 1;
    return {
      classTargets,
      siteClass,
      video,
      cursorTarget,
      previousCursorValue,
      previousCursorPriority,
      falseColor: null
    };
  }

  function exitCineScanCleanCaptureState(snapshot) {
    if (!snapshot) return;
    snapshot.video?.classList.remove("fso-capture-video");
    snapshot.classTargets?.forEach((element) => element.classList.remove("fso-capture-mode", snapshot.siteClass));
    if (snapshot.cursorTarget) {
      if (snapshot.previousCursorValue) snapshot.cursorTarget.style.setProperty("--fso-capture-cursor", snapshot.previousCursorValue, snapshot.previousCursorPriority || "");
      else snapshot.cursorTarget.style.removeProperty("--fso-capture-cursor");
    }
    state.debugFastUiClassExits += 1;
    state.debugMinimalTimelineHideExits += 1;
  }

  async function captureRenderedTabVideo(video, preset) {
    removeReconHighlights();
    const rect = getVisibleVideoRect(video);
    if (!rect) throw new Error("The video must be visible in the tab to capture it.");

    const cycleStartedAt = performance.now();
    state.debugCleanModeActive = true;
    state.debugCleanModeEnteredAt = Date.now();
    state.debugCleanModeEntries += 1;

    let cleanSnapshot = null;
    let cleanRestored = false;
    let screenshotStartedAt = null;
    let screenshotEndedAt = null;
    let restoreStartedAt = null;
    let restoreEndedAt = null;
    let screenshotDataUrl = "";

    try {
      const applyStartedAt = performance.now();
      cleanSnapshot = enterCineScanCleanCaptureState(video);
      const applyEndedAt = performance.now();

      // Match the older, dependable CineScan capture path: allow two compositor
      // frames for the clean state to settle, then keep that state intact until
      // Chrome has returned the finished screenshot. No early restore race.
      const paintStartedAt = performance.now();
      await waitForSinglePaint();
      await waitForSinglePaint();
      const paintEndedAt = performance.now();

      const minVisibleTabSpacingMs = 560;
      const elapsedSinceLastRequest = performance.now() - state.lastVisibleTabRequestAt;
      if (state.lastVisibleTabRequestAt > 0 && elapsedSinceLastRequest < minVisibleTabSpacingMs) {
        const waitMs = minVisibleTabSpacingMs - elapsedSinceLastRequest;
        state.debugVisibleTabThrottleWaitMs += waitMs;
        logDebug("capture", "visible-tab-throttle", `Waiting ${waitMs.toFixed(1)}ms to keep screenshot requests serialized`);
        await delay(waitMs);
      }

      state.lastVisibleTabRequestAt = performance.now();
      state.debugVisibleTabRequests += 1;
      state.debugFastDispatches += 1;
      state.debugFastSourceFormat = "png";
      state.debugFastLastHoldMs = -1;
      state.debugFastLastAckMs = null;
      screenshotStartedAt = performance.now();

      try {
        screenshotDataUrl = await sendRuntimeMessage({ type: "CSCT_CAPTURE_VISIBLE_TAB_FRAME" });
      } catch (error) {
        if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/i.test(error?.message || "")) state.debugVisibleTabQuotaErrors += 1;
        throw error;
      }
      screenshotEndedAt = performance.now();
      if (!screenshotDataUrl) throw new Error("CineScan could not capture the visible tab.");

      restoreStartedAt = performance.now();
      exitCineScanCleanCaptureState(cleanSnapshot);
      restoreEndedAt = performance.now();
      cleanRestored = true;

      state.debugFastLastUiHiddenMs = restoreEndedAt - applyStartedAt;
      state.debugFastMaxUiHiddenMs = Math.max(state.debugFastMaxUiHiddenMs, state.debugFastLastUiHiddenMs);
      state.debugFastLastScreenshotMs = screenshotEndedAt - screenshotStartedAt;
      state.debugFastRestoredBeforeResult = false;
      state.debugMinimalLastDiscoveryMs = 0;
      state.debugMinimalLastApplyMs = applyEndedAt - applyStartedAt;
      state.debugMinimalLastPaintMs = paintEndedAt - paintStartedAt;
      state.debugMinimalLastScreenshotMs = state.debugFastLastScreenshotMs;
      state.debugMinimalLastRestoreMs = restoreEndedAt - restoreStartedAt;

      const screenshot = await loadImage(screenshotDataUrl);
      const scaleX = screenshot.naturalWidth / Math.max(1, innerWidth);
      const scaleY = screenshot.naturalHeight / Math.max(1, innerHeight);
      const sourceX = Math.max(0, Math.round(rect.left * scaleX));
      const sourceY = Math.max(0, Math.round(rect.top * scaleY));
      const sourceWidth = Math.max(2, Math.min(
        screenshot.naturalWidth - sourceX,
        Math.round(rect.width * scaleX)
      ));
      const sourceHeight = Math.max(2, Math.min(
        screenshot.naturalHeight - sourceY,
        Math.round(rect.height * scaleY)
      ));

      const decodedVideoWidth = Number(video.videoWidth) || sourceWidth;
      const requestedMaxWidth = Number.isFinite(preset.maxWidth) ? preset.maxWidth : decodedVideoWidth;
      const outputScale = Math.min(1, requestedMaxWidth / sourceWidth, decodedVideoWidth / sourceWidth);
      const width = Math.max(2, Math.round(sourceWidth * outputScale));
      const height = Math.max(2, Math.round(sourceHeight * outputScale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false, desynchronized: true });
      if (!context) throw new Error("Canvas context unavailable");

      context.drawImage(
        screenshot,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        0,
        0,
        width,
        height
      );

      const encoded = encodeCanvas(canvas, preset);
      if (!encoded.dataUrl || encoded.dataUrl.length < 150) {
        throw new Error("Stable CineScan clean-tab capture returned no image data.");
      }

      return {
        dataUrl: encoded.dataUrl,
        width,
        height,
        mimeType: encoded.mimeType,
        method: "cinescan-2.61-stable-clean-tab"
      };
    } finally {
      if (!cleanRestored && cleanSnapshot) {
        restoreStartedAt = performance.now();
        exitCineScanCleanCaptureState(cleanSnapshot);
        restoreEndedAt = performance.now();
        cleanRestored = true;
        state.debugFastLastUiHiddenMs = restoreEndedAt - cycleStartedAt;
        state.debugFastMaxUiHiddenMs = Math.max(state.debugFastMaxUiHiddenMs, state.debugFastLastUiHiddenMs);
      }

      const durationMs = Math.max(0, performance.now() - cycleStartedAt);
      state.debugCleanModeActive = false;
      state.debugCleanModeEnteredAt = null;
      state.debugCleanModeExits += 1;
      state.debugLastCleanModeDurationMs = durationMs;
      state.debugMaxCleanModeDurationMs = Math.max(state.debugMaxCleanModeDurationMs, durationMs);
      state.debugMinimalLastRestoreMs = restoreStartedAt === null || restoreEndedAt === null ? 0 : restoreEndedAt - restoreStartedAt;
      state.debugMinimalLastTotalMs = durationMs;
      state.debugMinimalMaxTotalMs = Math.max(state.debugMinimalMaxTotalMs, durationMs);
      state.debugFastLastTotalMs = durationMs;

      const screenshotLabel = screenshotStartedAt === null || screenshotEndedAt === null
        ? "not-completed"
        : `${(screenshotEndedAt - screenshotStartedAt).toFixed(1)}ms`;
      const hiddenLabel = state.debugFastLastUiHiddenMs === null ? "—" : `${state.debugFastLastUiHiddenMs.toFixed(1)}ms`;
      logDebug(
        "stable-clean",
        "cycle-complete",
        `${durationMs.toFixed(1)}ms total; UI hidden ${hiddenLabel}; full request; screenshot ${screenshotLabel}; restored-before-result no; source png`
      );
    }
  }

  function rectanglesIntersect(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function timelineUiIntersectsCaptureRect(captureRect) {
    if (!state.root || !captureRect) return false;
    const candidates = [
      state.panel,
      state.root.querySelector(".csct-bank-close"),
      state.root.querySelector(".csct-toast")
    ];
    return candidates.some((element) => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity || 1) < 0.02) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1 && rectanglesIntersect(rect, captureRect);
    });
  }

  function hasEffectiveVisibility(element) {
    let current = element;
    let opacity = 1;
    while (current instanceof Element && current !== document.documentElement) {
      const style = getComputedStyle(current);
      if (style.display === "none" || style.visibility === "hidden") return false;
      const ownOpacity = Number.parseFloat(style.opacity || "1");
      if (Number.isFinite(ownOpacity)) opacity *= ownOpacity;
      if (opacity < 0.08) return false;
      current = current.parentElement;
    }
    return true;
  }

  function isVisibleControlCandidate(element, videoRect, video) {
    if (!(element instanceof Element) || state.root?.contains(element) || element === video) return false;
    const tag = element.tagName;
    const role = String(element.getAttribute("role") || "");
    const interactive = tag === "BUTTON" || tag === "INPUT" || /button|slider|progressbar/.test(role);
    if (element.contains(video) && !interactive) return false;
    if (!hasEffectiveVisibility(element)) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 3 || rect.height < 3 || !rectanglesIntersect(rect, videoRect)) return false;
    const videoArea = Math.max(1, videoRect.width * videoRect.height);
    const area = rect.width * rect.height;
    const text = [
      element.id,
      element.className,
      role,
      element.getAttribute("aria-label"),
      element.getAttribute("data-testid"),
      element.getAttribute("data-t")
    ].filter(Boolean).join(" ").toLowerCase();
    const namedControl = /(control|controls|progress|playhead|seek|scrub|timeline|transport|play|pause|volume|caption|subtitle|fullscreen|rewind|forward|episode|settings)/i.test(text);
    const lowerStrip = rect.top > videoRect.top + videoRect.height * 0.62 && rect.width > videoRect.width * 0.12;
    const hugeContainer = area > videoArea * 0.72 && !interactive;
    if (hugeContainer) return false;
    return interactive || namedControl || lowerStrip;
  }

  function isPlayerUiVisiblyOverlayingVideo(video) {
    if (!video || !shouldUseRenderedTabCapture()) return false;
    const videoRect = getVisibleVideoRect(video);
    if (!videoRect) return true;
    if (getCaptureSiteClass() === "csct-capture-max" && isMaxPlayerUiLikelyAwake(video)) return true;

    const selectors = [
      "button", "input[type='range']", "[role='button']", "[role='slider']", "[role='progressbar']",
      "[aria-label]", "[data-testid]", "[data-t]", "[class*='control']", "[class*='progress']",
      "[class*='playhead']", "[class*='seek']", "[class*='scrub']", "[class*='caption']", "[class*='subtitle']"
    ].join(",");
    const candidates = Array.from(document.querySelectorAll(selectors));
    if (candidates.some((element) => isVisibleControlCandidate(element, videoRect, video))) return true;

    const samplePoints = [
      [0.1, 0.88], [0.3, 0.88], [0.5, 0.88], [0.7, 0.88], [0.9, 0.88],
      [0.5, 0.5], [0.92, 0.12]
    ];
    for (const [xRatio, yRatio] of samplePoints) {
      const x = Math.min(innerWidth - 1, Math.max(0, videoRect.left + videoRect.width * xRatio));
      const y = Math.min(innerHeight - 1, Math.max(0, videoRect.top + videoRect.height * yRatio));
      for (const element of document.elementsFromPoint(x, y)) {
        if (element === video || element.contains(video) || video.contains(element) || state.root?.contains(element)) continue;
        if (isVisibleControlCandidate(element, videoRect, video)) return true;
      }
    }
    return false;
  }

  function notePlayerUiActivity() {
    if (!shouldUseRenderedTabCapture()) return;
    state.lastPlayerUiActivityAt = Date.now();
    updateCaptureUiIdleState();
  }

  function updateCaptureUiIdleState() {
    if (!state.panel) return;
    const protectedCapture = shouldUseRenderedTabCapture();
    const uiAwake = Date.now() - state.lastPlayerUiActivityAt < PLAYER_UI_IDLE_DELAY_MS;
    const shouldHide = Boolean(state.capturing && protectedCapture && !state.bankOpen && !uiAwake);
    state.panel.classList.toggle("csct-capture-idle-hidden", shouldHide);
  }

  function isPlayerUiLikelyAwake(video) {
    if (!video || !shouldUseRenderedTabCapture()) return false;
    return Date.now() - state.lastPlayerUiActivityAt < PLAYER_UI_IDLE_DELAY_MS;
  }

  function updateDebugPlayerUiState(awake) {
    const next = Boolean(awake);
    state.debugPlayerUiAwake = next;
    if (state.debugLastPlayerUiAwake === next) return;
    state.debugLastPlayerUiAwake = next;
    logDebug(
      "player-ui",
      next ? "awake" : "idle",
      next ? "Recent player interaction observed; interval capture continues" : "Player interface activity is idle"
    );
  }

  function attachPlayerActivityListeners() {
    if (state.playerActivityListenerAttached) return;
    state.playerActivityListenerAttached = true;
    document.addEventListener("pointermove", notePlayerUiActivity, true);
    document.addEventListener("pointerdown", notePlayerUiActivity, true);
    document.addEventListener("wheel", notePlayerUiActivity, { capture: true, passive: true });
    document.addEventListener("keydown", notePlayerUiActivity, true);
  }

  function detachPlayerActivityListeners() {
    if (!state.playerActivityListenerAttached) return;
    state.playerActivityListenerAttached = false;
    document.removeEventListener("pointermove", notePlayerUiActivity, true);
    document.removeEventListener("pointerdown", notePlayerUiActivity, true);
    document.removeEventListener("wheel", notePlayerUiActivity, true);
    document.removeEventListener("keydown", notePlayerUiActivity, true);
  }

  function isMaxPlayerUiLikelyAwake(video) {
    if (getCaptureSiteClass() !== "csct-capture-max") return false;
    return isPlayerUiLikelyAwake(video);
  }

  function getVisibleVideoRect(video) {
    const elementRect = video.getBoundingClientRect();
    let left = elementRect.left;
    let top = elementRect.top;
    let width = elementRect.width;
    let height = elementRect.height;

    const intrinsicWidth = Number(video.videoWidth) || 0;
    const intrinsicHeight = Number(video.videoHeight) || 0;
    const style = getComputedStyle(video);
    const objectFit = style.objectFit || "contain";

    // Streaming players often make the video element fill the whole viewport
    // while the actual picture is letterboxed inside it. Crop to the displayed
    // picture, not the element box, so saved files do not include dead player area.
    if (intrinsicWidth > 0 && intrinsicHeight > 0 && objectFit !== "cover" && objectFit !== "fill") {
      const videoAspect = intrinsicWidth / intrinsicHeight;
      const elementAspect = width / Math.max(1, height);
      if (elementAspect > videoAspect) {
        const pictureWidth = height * videoAspect;
        left += (width - pictureWidth) / 2;
        width = pictureWidth;
      } else if (elementAspect < videoAspect) {
        const pictureHeight = width / videoAspect;
        top += (height - pictureHeight) / 2;
        height = pictureHeight;
      }
    }

    const clippedLeft = Math.max(0, left);
    const clippedTop = Math.max(0, top);
    const clippedRight = Math.min(innerWidth, left + width);
    const clippedBottom = Math.min(innerHeight, top + height);
    const clippedWidth = clippedRight - clippedLeft;
    const clippedHeight = clippedBottom - clippedTop;
    if (clippedWidth < 2 || clippedHeight < 2) return null;
    return { left: clippedLeft, top: clippedTop, width: clippedWidth, height: clippedHeight };
  }

  function getCaptureSiteClass() {
    const hostname = location.hostname.toLowerCase();
    if (hostname.includes("youtube.com") || hostname.includes("youtube-nocookie.com")) return "csct-capture-youtube";
    if (hostname.includes("max.com") || hostname.includes("hbomax.com")) return "csct-capture-max";
    if (hostname.includes("netflix.com")) return "csct-capture-netflix";
    if (hostname.includes("disneyplus.com")) return "csct-capture-disney";
    if (hostname.includes("hulu.com")) return "csct-capture-hulu";
    if (hostname.includes("primevideo.com") || hostname.includes("amazon.com")) return "csct-capture-amazon";
    if (hostname.includes("tv.apple.com")) return "csct-capture-apple";
    if (hostname.includes("peacocktv.com")) return "csct-capture-peacock";
    if (hostname.includes("vimeo.com")) return "csct-capture-vimeo";
    return "csct-capture-generic";
  }

  function waitForPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  function delay(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("The captured tab image could not be decoded."));
      image.src = dataUrl;
    });
  }

  function stripFrameData(frame) {
    const { dataUrl, ...metadata } = frame;
    return metadata;
  }

  function makeCaptureId(pageKey, targetTime) {
    return `${pageKey}|${Math.round(targetTime)}`;
  }

  async function frameExists(id) {
    const result = await sendRuntimeMessage({ type: "CSCT_DB_FRAME_EXISTS", id });
    return Boolean(result);
  }

  function getPrimaryVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    if (!videos.length) return null;

    let best = null;
    let bestScore = -1;

    for (const video of videos) {
      const rect = video.getBoundingClientRect();
      const style = getComputedStyle(video);
      if (style.display === "none" || style.visibility === "hidden" || rect.width < 120 || rect.height < 70) continue;

      const visibleWidth = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
      const visibleHeight = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
      const visibleArea = visibleWidth * visibleHeight;
      const playbackBoost = video.paused ? 0 : innerWidth * innerHeight;
      const readyBoost = video.readyState >= 2 ? 100000 : 0;
      const score = visibleArea + playbackBoost + readyBoost;

      if (score > bestScore) {
        best = video;
        bestScore = score;
      }
    }

    return best || videos[0];
  }

  function notifyImageBankFrameSaved(frameId) {
    if (!state.bankOpen || !state.root) return;
    try {
      const frame = state.root.querySelector(".csct-bank-frame");
      state.debugBankDisplayStatus = "WAITING FOR BANK DISPLAY";
      frame?.contentWindow?.postMessage({
        type: "TIMELINE_CAPTURE_FRAME_SAVED",
        frameId,
        requestId: `${state.debugSessionId}-frame-${++state.debugBankRefreshSequence}`
      }, "*");
    } catch (error) {
      state.debugBankDisplayStatus = "REFRESH SEND FAILED";
      state.debugBankLastError = error?.message || String(error);
      logDebug("error", "bank-ui-refresh-send-failed", state.debugBankLastError);
    }
  }

  function attachBankMessageListener() {
    if (state.bankMessageListenerAttached) return;
    state.bankMessageListenerAttached = true;
    window.addEventListener("message", handleBankWindowMessage, true);
  }

  function detachBankMessageListener() {
    if (!state.bankMessageListenerAttached) return;
    state.bankMessageListenerAttached = false;
    window.removeEventListener("message", handleBankWindowMessage, true);
  }

  function sendImageBankToolState() {
    const frame = state.root?.querySelector?.(".csct-bank-frame");
    if (!frame?.contentWindow || !state.bankOpen) return;
    try {
      frame.contentWindow.postMessage({
        type: "CINESCAN_BANK_TOOL_STATE",
        tools: state.bankStudyToolState || {}
      }, "*");
    } catch {}
  }

  function sendImageBankSettings() {
    const frame = state.root?.querySelector?.(".csct-bank-frame");
    if (!frame?.contentWindow) return;
    try {
      frame.contentWindow.postMessage({
        type: "TIMELINE_CAPTURE_BANK_SETTINGS",
        betaIntervalsEnabled: state.betaIntervalsEnabled,
        intervalSeconds: state.intervalSeconds
      }, "*");
    } catch {}
  }

  function handleBankWindowMessage(event) {
    const frame = state.root?.querySelector?.(".csct-bank-frame");
    if (!frame?.contentWindow || event.source !== frame.contentWindow) return;
    const message = event.data;
    if (!message || typeof message !== "object") return;

    if (message.type === "TIMELINE_CAPTURE_BANK_REQUEST_CLOSE") {
      void closeImageBank();
      return;
    }

    if (message.type === "TIMELINE_CAPTURE_BANK_GO_TO_SOURCE") {
      void goToBankSourceFrame(message.frame).catch((error) => {
        console.warn('[CineScan] Could not return to source video:', error);
        showToast('Could not return to video: ' + (error?.message || 'Seek failed'));
      });
      return;
    }

    if (message.type === "TIMELINE_CAPTURE_BANK_SET_BETA_INTERVALS") {
      state.betaIntervalsEnabled = Boolean(message.enabled);
      if (!state.betaIntervalsEnabled && BETA_INTERVALS.includes(state.intervalSeconds)) {
        state.intervalSeconds = 5;
        state.nextCaptureTime = null;
      }
      refreshIntervalOptions();
      void saveSettings();
      updateCaptureUI();
      sendImageBankSettings();
      logDebug("settings", "beta-intervals", state.betaIntervalsEnabled ? "enabled" : "disabled");
      return;
    }

    if (message.type === "TIMELINE_CAPTURE_BANK_READY") {
      state.debugBankFrameReady = true;
      logDebug("bank-ui", "ready", `Image Bank UI ${message.version || "unknown"} is ready`);
      sendImageBankSettings();
      sendImageBankToolState();
      if (state.bankOpen || state.debugBankRefreshQueued) requestImageBankFullRefresh("bank-ready");
      return;
    }

    if (message.type !== "TIMELINE_CAPTURE_BANK_REFRESH_RESULT") return;
    if (state.debugBankRefreshTimeout) window.clearTimeout(state.debugBankRefreshTimeout);
    state.debugBankRefreshTimeout = null;
    state.debugBankRefreshRequestId = String(message.requestId || "");
    state.debugBankDatabaseCount = Number.isFinite(Number(message.databaseImageCount)) ? Number(message.databaseImageCount) : null;
    state.debugBankLoadedCount = Number.isFinite(Number(message.loadedImageCount)) ? Number(message.loadedImageCount) : null;
    state.debugBankMovieCount = Number.isFinite(Number(message.loadedMovieCount)) ? Number(message.loadedMovieCount) : null;
    state.debugBankVisibleImageCount = Number.isFinite(Number(message.visibleImageCount)) ? Number(message.visibleImageCount) : null;
    state.debugBankExpectedFramePresent = typeof message.expectedFramePresent === "boolean" ? message.expectedFramePresent : null;
    state.debugBankExpectedFrameRendered = typeof message.expectedFrameRendered === "boolean" ? message.expectedFrameRendered : null;
    state.debugBankLastRefreshAt = Date.now();
    state.debugBankLastError = String(message.error || "");

    const countMatch = state.debugBankDatabaseCount !== null
      && state.debugBankLoadedCount !== null
      && state.debugBankDatabaseCount === state.debugBankLoadedCount;
    const expectedNeeded = Boolean(message.expectedFrameId);
    const expectedLoaded = !expectedNeeded || state.debugBankExpectedFramePresent === true;
    const synced = Boolean(message.ok && countMatch && expectedLoaded);

    if (synced) {
      const previousBankError = state.debugBankLastError;
      state.debugBankDisplayStatus = "SYNCED";
      state.debugBankLastError = "";
      if (previousBankError && state.debugLastError === previousBankError) state.debugLastError = "";
      logDebug("bank-ui", "synced", `${state.debugBankLoadedCount} frames loaded; latest stored frame ${expectedNeeded ? "confirmed" : "not required"}`);
    } else {
      state.debugBankDisplayStatus = "STALE OR UNCONFIRMED";
      const detail = message.error
        || `Database ${state.debugBankDatabaseCount ?? "?"}; UI loaded ${state.debugBankLoadedCount ?? "?"}; latest frame loaded ${state.debugBankExpectedFramePresent === null ? "unknown" : state.debugBankExpectedFramePresent ? "yes" : "no"}`;
      state.debugBankLastError = detail;
      logDebug("error", "bank-ui-stale", detail);
    }
    renderDebugPanel();
  }

  function requestImageBankFullRefresh(reason = "manual") {
    if (!state.bankOpen || !state.root) return;
    const frame = state.root.querySelector(".csct-bank-frame");
    if (!frame?.contentWindow) return;
    if (!state.debugBankFrameReady) {
      state.debugBankRefreshQueued = true;
      state.debugBankDisplayStatus = "WAITING FOR BANK UI";
      logDebug("bank-ui", "refresh-queued", `${reason}; waiting for Image Bank UI readiness`);
      return;
    }

    state.debugBankRefreshQueued = false;
    const requestId = `${state.debugSessionId}-refresh-${++state.debugBankRefreshSequence}`;
    state.debugBankRefreshRequestId = requestId;
    state.debugBankDisplayStatus = "REFRESHING";
    const expectedFrameId = state.debugLastBankSavedFrameId || "";
    logDebug("bank-ui", "refresh-requested", `${reason}; expected latest frame ${expectedFrameId || "none"}`);
    frame.contentWindow.postMessage({
      type: "TIMELINE_CAPTURE_BANK_REFRESH_ALL",
      requestId,
      expectedFrameId
    }, "*");

    if (state.debugBankRefreshTimeout) window.clearTimeout(state.debugBankRefreshTimeout);
    state.debugBankRefreshTimeout = window.setTimeout(() => {
      if (state.debugBankRefreshRequestId !== requestId) return;
      state.debugBankDisplayStatus = "NO RESPONSE";
      state.debugBankLastError = "Image Bank UI did not confirm that it reloaded and rendered the database.";
      logDebug("error", "bank-ui-no-response", state.debugBankLastError);
      renderDebugPanel();
    }, 3000);
  }

  function updateCaptureUI() {
    if (!state.panel || !state.root || !state.panel.isConnected) return;
    const engineRunning = Boolean(state.capturing && state.timer);
    state.panel.classList.toggle("csct-capturing", engineRunning);
    state.panel.classList.toggle("csct-engine-starting", Boolean(state.capturing && !state.timer));
    updateCaptureUiIdleState();
    const powerButton = state.root.querySelector(".csct-power");
    if (!powerButton) return;
    powerButton.classList.toggle("csct-active", engineRunning);
    powerButton.setAttribute("aria-label", state.capturing ? "Turn Timeline Capture off" : "Turn Timeline Capture on");
    powerButton.title = state.capturing
      ? engineRunning ? "Capture engine running" : "Capture enabled; engine restarting"
      : "Capture on or off";
    updateVideoStatus();
  }

  function updateVideoStatus(video = getPrimaryVideo(), overrideText = null) {
    if (!state.root) return;
    const text = state.root.querySelector(".csct-status-text");

    if (overrideText) {
      text.textContent = overrideText;
      return;
    }

    if (!state.capturing) {
      text.textContent = video ? `Off · ${formatTime(video.currentTime || 0)}` : "Off · no video";
      return;
    }

    if (!state.timer) {
      text.textContent = "Starting capture engine…";
      return;
    }

    if (state.bankOpen) {
      text.textContent = "On · paused while viewing Bank";
      return;
    }


    if (!video) {
      text.textContent = "On · waiting for video";
    } else if (video.paused) {
      text.textContent = `On · paused at ${formatTime(video.currentTime || 0)}`;
    } else {
      const next = state.nextCaptureTime ?? getNextBoundary(video.currentTime || 0);
      text.textContent = `On · next ${formatTime(next)}`;
    }
  }

  function updateGridSize() {
    if (!state.root) return;
    const preset = SIZE_PRESETS[state.captureSize] || SIZE_PRESETS.medium;
    state.root.querySelector(".csct-grid")?.style.setProperty("--csct-thumb-width", `${preset.gridWidth}px`);
  }

  async function loadFrames() {
    const records = await sendRuntimeMessage({ type: "CSCT_DB_GET_ALL_METADATA" });
    state.frames = Array.isArray(records) ? records.filter(Boolean) : [];
    state.frames.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    state.libraryLoaded = true;
    renderFrames();
  }

  function insertFrameInMemory(frame) {
    const existingIndex = state.frames.findIndex((item) => item.id === frame.id);
    if (existingIndex >= 0) state.frames.splice(existingIndex, 1, frame);
    else state.frames.push(frame);
    state.frames.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  function renderFrames() {
    if (!state.root) return;
    state.imageObserver?.disconnect();

    const grid = state.root.querySelector(".csct-grid");
    const count = state.root.querySelector(".csct-frame-count");
    count.textContent = state.libraryLoaded
      ? `${state.frames.length} ${state.frames.length === 1 ? "frame" : "frames"}`
      : "Loading…";
    grid.textContent = "";

    if (!state.libraryLoaded) return;

    if (!state.frames.length) {
      const empty = document.createElement("div");
      empty.className = "csct-empty";
      empty.innerHTML = `
        <strong>No captured frames yet</strong>
        <span>Turn Timeline Capture on and play a video. Captures stay in CineScan’s local extension library until you clear them, remove the extension, or clear Chrome’s extension data.</span>
      `;
      grid.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    state.frames.forEach((frame) => {
      const card = document.createElement("article");
      card.className = "csct-frame-card";
      card.dataset.frameId = frame.id;
      const sourceName = getDisplaySource(frame);
      card.innerHTML = `
        <div class="csct-frame-image">
          <img alt="Captured frame from ${escapeHtml(sourceName)} at ${escapeHtml(frame.timeLabel)}" data-frame-id="${escapeHtml(frame.id)}">
          <span class="csct-frame-time">${escapeHtml(frame.timeLabel)}</span>
        </div>
        <div class="csct-frame-meta">
          <strong title="${escapeHtml(frame.sourceLabel || frame.title || sourceName)}">${escapeHtml(sourceName)}</strong>
          <span>${frame.width}×${frame.height}</span>
        </div>
      `;

      const image = card.querySelector("img");
      card.addEventListener("click", () => selectFrame(frame.id));
      card.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        selectFrame(frame.id);
        openContextMenu(event.clientX, event.clientY, frame);
      });

      const cached = state.imageDataCache.get(frame.id);
      if (cached) image.src = cached;
      fragment.appendChild(card);
    });

    grid.appendChild(fragment);
    setUpLazyImages();
  }

  function setUpLazyImages() {
    const images = Array.from(state.root.querySelectorAll(".csct-frame-image img:not([src])"));
    if (!images.length) return;

    if (!("IntersectionObserver" in window)) {
      images.forEach((image) => void loadFrameImage(image));
      return;
    }

    state.imageObserver = new IntersectionObserver((entries, observer) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        void loadFrameImage(entry.target);
      }
    }, {
      root: state.root.querySelector(".csct-grid-scroll"),
      rootMargin: "240px"
    });

    images.forEach((image) => state.imageObserver.observe(image));
  }

  async function loadFrameImage(image) {
    const id = image.dataset.frameId;
    if (!id || image.src) return;

    try {
      let dataUrl = state.imageDataCache.get(id);
      if (!dataUrl) {
        dataUrl = await sendRuntimeMessage({ type: "CSCT_DB_GET_FRAME_DATA", id });
        if (dataUrl) rememberImageData(id, dataUrl);
      }
      if (dataUrl && image.isConnected) image.src = dataUrl;
    } catch (error) {
      console.warn("Timeline Capture could not load a thumbnail.", error);
    }
  }

  function rememberImageData(id, dataUrl) {
    state.imageDataCache.set(id, dataUrl);
    while (state.imageDataCache.size > 80) {
      const firstKey = state.imageDataCache.keys().next().value;
      state.imageDataCache.delete(firstKey);
    }
  }

  function getDisplaySource(frame) {
    const title = String(frame.title || "").trim();
    if (title) return title;
    try {
      return new URL(frame.pageUrl).hostname.replace(/^www\./, "");
    } catch {
      return frame.sourceLabel || "Captured video";
    }
  }

  function selectFrame(frameId) {
    state.activeFrame = state.frames.find((frame) => frame.id === frameId) || null;
    state.root.querySelectorAll(".csct-frame-card").forEach((card) => {
      card.classList.toggle("csct-selected", card.dataset.frameId === frameId);
    });
  }

  function openContextMenu(clientX, clientY, frame) {
    const menu = state.root.querySelector(".csct-context-menu");
    const label = menu.querySelector(".csct-go-scene span");
    label.textContent = `Open source at ${frame.timeLabel}`;
    menu.hidden = false;

    requestAnimationFrame(() => {
      const rect = menu.getBoundingClientRect();
      const left = Math.min(Math.max(8, clientX), innerWidth - rect.width - 8);
      const top = Math.min(Math.max(8, clientY), innerHeight - rect.height - 8);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    });
  }

  function closeContextMenu() {
    if (!state.root) return;
    state.root.querySelector(".csct-context-menu").hidden = true;
  }

  function isSameSourceVideo(sourceUrl) {
    try {
      const requested = new URL(sourceUrl);
      const current = new URL(location.href);
      if (requested.origin !== current.origin || requested.pathname !== current.pathname) return false;
      // URL time/share parameters do not identify a different video, but
      // YouTube's v ID does. Never seek a YouTube autoplay replacement video.
      if (requested.searchParams.has('v') || current.searchParams.has('v')) {
        return requested.searchParams.get('v') === current.searchParams.get('v');
      }
      const stripTransient = (url) => {
        const params = new URLSearchParams(url.search);
        for (const key of ['t', 'start', 'time_continue', 'feature', 'si', 'ab_channel']) params.delete(key);
        params.sort();
        return params.toString();
      };
      return stripTransient(requested) === stripTransient(current);
    } catch { return false; }
  }

  async function goToBankSourceFrame(frame) {
    if (!frame?.pageUrl || !/^https?:\/\//i.test(String(frame.pageUrl))) {
      throw new Error('This frame has no valid video link.');
    }
    const time = Number(frame.time);
    if (!Number.isFinite(time) || time < 0) throw new Error('This frame has no valid timestamp.');
    const target = { ...frame, time };
    const isCurrent = isSameSourceVideo(target.pageUrl);
    // Close Bank BEFORE seeking. Do not resume the previously playing video:
    // the destination frame should stay put until the user presses Play.
    await closeImageBank({ resumePlayback: false });
    if (isCurrent) {
      await seekCurrentPageToFrame(target);
      showToast(`Video moved to ${target.timeLabel || formatTime(time)}`);
    } else {
      showToast('Opening saved video at its timestamp…');
      await sendRuntimeMessage({ type: 'CSCT_NAVIGATE_TO_FRAME', frame: target });
    }
  }

  async function goToActiveScene() {
    if (!state.activeFrame) return;
    const frame = state.activeFrame;

    try {
      if (normalizeUrl(frame.pageUrl) === normalizeUrl(location.href)) {
        await seekCurrentPageToFrame(frame);
        showToast(`Moved source video to ${frame.timeLabel}`);
      } else {
        showToast(`Opening ${getDisplaySource(frame)} at ${frame.timeLabel}…`);
        await sendRuntimeMessage({ type: "CSCT_NAVIGATE_TO_FRAME", frame });
      }
    } catch (error) {
      console.warn("Timeline Capture could not open the source scene.", error);
      showToast("The source video could not be opened or sought.");
    } finally {
      closeContextMenu();
    }
  }

  async function seekCurrentPageToFrame(frame) {
    const video = await waitForPrimaryVideo(20000);
    if (!video) throw new Error("No HTML5 video is available to seek.");
    await seekVideo(video, frame.time);
    video.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  }

  async function resumePendingSeek() {
    let pending;
    try {
      pending = await sendRuntimeMessage({ type: "CSCT_GET_PENDING_SEEK" });
    } catch {
      return;
    }
    if (!pending?.pageUrl) return;

    let targetOrigin;
    try {
      targetOrigin = new URL(pending.pageUrl).origin;
    } catch {
      await sendRuntimeMessage({ type: "CSCT_CLEAR_PENDING_SEEK" });
      return;
    }
    if (location.origin !== targetOrigin) return;

    const reveal = createSourceRevealOverlay();
    try {
      // Tell the Image Bank that this background tab has loaded far enough to be
      // switched in. The black reveal remains above the player while it seeks.
      if (pending.launchId) {
        await sendRuntimeMessage({
          type: "CSCT_SOURCE_PAGE_READY",
          launchId: pending.launchId
        });
      }

      await waitUntilPageVisible(65000);
      const video = await waitForPrimaryVideo(60000);
      if (!video) throw new Error("The source page loaded, but no playable video appeared.");
      await seekVideo(video, pending.time);
      video.scrollIntoView({ behavior: "auto", block: "center", inline: "center" });
      await sendRuntimeMessage({ type: "CSCT_CLEAR_PENDING_SEEK" });
      await delay(120);
      await reveal.hide();
    } catch (error) {
      console.warn("Timeline Capture pending seek failed.", error);
      await sendRuntimeMessage({ type: "CSCT_CLEAR_PENDING_SEEK" }).catch(() => {});
      await reveal.hide();
    }
  }

  function createSourceRevealOverlay() {
    const existing = document.getElementById("cinescan-source-reveal-overlay");
    existing?.remove();
    const overlay = document.createElement("div");
    overlay.id = "cinescan-source-reveal-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483647",
      background: "#000",
      opacity: "1",
      pointerEvents: "none",
      transition: "opacity 720ms cubic-bezier(.2,.8,.2,1)"
    });
    document.documentElement.appendChild(overlay);
    return {
      async hide() {
        await delay(80);
        overlay.style.opacity = "0";
        await delay(760);
        overlay.remove();
      }
    };
  }

  function waitUntilPageVisible(timeoutMs = 60000) {
    if (document.visibilityState === "visible") return Promise.resolve();
    return new Promise((resolve) => {
      let timer = 0;
      const finish = () => {
        document.removeEventListener("visibilitychange", onVisibilityChange, true);
        if (timer) window.clearTimeout(timer);
        resolve();
      };
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") finish();
      };
      document.addEventListener("visibilitychange", onVisibilityChange, true);
      timer = window.setTimeout(finish, timeoutMs);
    });
  }

  async function waitForPrimaryVideo(timeoutMs) {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      const video = getPrimaryVideo();
      if (video) {
        if (video.readyState >= 1 || Number.isFinite(video.duration)) return video;
        await waitForEventOrTimeout(video, "loadedmetadata", 2500);
        if (video.readyState >= 1 || Number.isFinite(video.duration)) return video;
      }
      await delay(250);
    }
    return null;
  }

  async function seekVideo(video, targetTime) {
    const safeTime = Math.max(0, Number(targetTime) || 0);
    const duration = Number.isFinite(video.duration) ? video.duration : safeTime;
    const finalTime = Math.min(safeTime, duration || safeTime);

    if (video.readyState < 1) {
      await waitForEventOrTimeout(video, "loadedmetadata", 10000);
    }

    video.currentTime = finalTime;
    await waitForEventOrTimeout(video, "seeked", 3500);
    if (Math.abs((video.currentTime || 0) - finalTime) > 0.75) {
      video.currentTime = finalTime;
      await waitForEventOrTimeout(video, "seeked", 2500);
    }
  }

  function waitForEventOrTimeout(target, eventName, timeoutMs) {
    return new Promise((resolve) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        target.removeEventListener(eventName, finish);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      target.addEventListener(eventName, finish, { once: true });
    });
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function downloadActiveFrame() {
    if (!state.activeFrame) return;
    try {
      const dataUrl = await getFrameData(state.activeFrame.id);
      if (!dataUrl) throw new Error("Image data was unavailable.");
      downloadBlob(dataUrlToBlob(dataUrl), makeFrameFilename(state.activeFrame));
      showToast("Image downloaded to your browser’s Downloads folder.");
    } catch (error) {
      console.warn("Timeline Capture could not download this frame.", error);
      showToast("This frame could not be downloaded.");
    } finally {
      closeContextMenu();
    }
  }

  async function exportAllFrames() {
    if (!state.libraryLoaded) await loadFrames();
    if (!state.frames.length) {
      showToast("There are no captured frames to export.");
      return;
    }

    const exportButton = state.root.querySelector(".csct-export-button");
    exportButton.disabled = true;
    showToast(`Preparing ${state.frames.length} frames…`);

    try {
      const usedNames = new Map();
      const entries = [];

      for (let index = 0; index < state.frames.length; index += 1) {
        const frame = state.frames[index];
        const dataUrl = await getFrameData(frame.id);
        if (!dataUrl) continue;
        let filename = makeFrameFilename(frame);
        const priorCount = usedNames.get(filename) || 0;
        usedNames.set(filename, priorCount + 1);
        if (priorCount > 0) filename = addFilenameSuffix(filename, priorCount + 1);
        entries.push({
          name: filename,
          bytes: dataUrlToBytes(dataUrl),
          modifiedAt: frame.createdAt || Date.now()
        });
      }

      const zipBlob = createStoredZip(entries);
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(zipBlob, `CineScan Captures ${stamp}.zip`);
      showToast(`${entries.length} frames exported as a ZIP.`);
    } catch (error) {
      console.warn("Timeline Capture export failed.", error);
      showToast("The frame library was too large or could not be exported.");
    } finally {
      exportButton.disabled = false;
    }
  }

  async function getFrameData(id) {
    let dataUrl = state.imageDataCache.get(id);
    if (dataUrl) return dataUrl;
    dataUrl = await sendRuntimeMessage({ type: "CSCT_DB_GET_FRAME_DATA", id });
    if (dataUrl) rememberImageData(id, dataUrl);
    return dataUrl;
  }

  function makeFrameFilename(frame) {
    const source = sanitizeFilename(getDisplaySource(frame)).slice(0, 90) || "Captured Video";
    const time = String(frame.timeLabel || formatTime(frame.time));
    const [hours = "00", minutes = "00", seconds = "00"] = time.split(":");
    const compactTime = `${hours}h${minutes}m${seconds}s`;
    const extension = frame.mimeType === "image/png"
      ? "png"
      : frame.mimeType === "image/webp"
        ? "webp"
        : "jpg";
    return `${source} ${compactTime}.${extension}`;
  }

  function sanitizeFilename(value) {
    return String(value)
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "");
  }

  function addFilenameSuffix(filename, suffix) {
    const dot = filename.lastIndexOf(".");
    if (dot < 0) return `${filename} (${suffix})`;
    return `${filename.slice(0, dot)} (${suffix})${filename.slice(dot)}`;
  }

  function dataUrlToBlob(dataUrl) {
    const bytes = dataUrlToBytes(dataUrl);
    const mime = dataUrl.slice(5, dataUrl.indexOf(";")) || "application/octet-stream";
    return new Blob([bytes], { type: mime });
  }

  function dataUrlToBytes(dataUrl) {
    const commaIndex = dataUrl.indexOf(",");
    const base64 = dataUrl.slice(commaIndex + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.documentElement.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function createStoredZip(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.bytes;
      const crc = crc32(data);
      const { dosTime, dosDate } = toDosDateTime(entry.modifiedAt);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, dosTime, true);
      localView.setUint16(12, dosDate, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, nameBytes.length, true);
      localView.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);
      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const centralView = new DataView(centralHeader.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, dosTime, true);
      centralView.setUint16(14, dosDate, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, localOffset, true);
      centralHeader.set(nameBytes, 46);
      centralParts.push(centralHeader);

      localOffset += localHeader.length + data.length;
    }

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(4, 0, true);
    endView.setUint16(6, 0, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, localOffset, true);
    endView.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
  }

  function toDosDateTime(timestamp) {
    const date = new Date(timestamp || Date.now());
    const year = Math.max(1980, date.getFullYear());
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return { dosTime, dosDate };
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
      }
      table[index] = value >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function removeActiveFrame() {
    if (!state.activeFrame) return;
    const id = state.activeFrame.id;
    await sendRuntimeMessage({ type: "CSCT_DB_DELETE_FRAME", id });
    state.frames = state.frames.filter((frame) => frame.id !== id);
    state.imageDataCache.delete(id);
    state.activeFrame = null;
    renderFrames();
    closeContextMenu();
    showToast("Frame removed");
  }

  async function clearTimeline() {
    if (!state.libraryLoaded) await loadFrames();
    if (!state.frames.length) {
      showToast("The capture library is already empty.");
      return;
    }

    const confirmed = window.confirm("Clear every frame stored in the Timeline Capture library?");
    if (!confirmed) return;

    await sendRuntimeMessage({ type: "CSCT_DB_CLEAR_ALL" });
    state.frames = [];
    state.imageDataCache.clear();
    state.activeFrame = null;
    renderFrames();
    showToast("Capture library cleared");
  }

  async function refreshPageContextIfNeeded() {
    const nextPageKey = makePageKey();
    if (nextPageKey === state.pageKey) return;

    state.pageKey = nextPageKey;
    state.titleCacheKey = "";
    state.titleInfo = null;
    state.sourceLabel = makeSourceLabel();
    state.activeFrame = null;
    detachTrackedVideo();
    resetCaptureSchedule();
  }

  function makePageKey() {
    return `${location.origin}${location.pathname}${location.search}`;
  }

  function cleanVideoTitle(value, platform = "") {
    let title = String(value || "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) return "";
    const suffixes = platform === "youtube"
      ? [/\s*[-–—|]\s*YouTube\s*$/i]
      : [/\s*[-–—|]\s*(HBO\s*Max|Max|Netflix|Prime Video|Amazon Prime Video|Disney\+|Hulu|Apple TV\+?|Peacock)\s*$/i];
    suffixes.forEach((pattern) => { title = title.replace(pattern, "").trim(); });
    return title;
  }

  function firstMetaContent(selectors) {
    for (const selector of selectors) {
      const value = document.querySelector(selector)?.getAttribute("content")?.trim();
      if (value) return value;
    }
    return "";
  }

  function visibleTextFromSelectors(selectors) {
    for (const selector of selectors) {
      let elements = [];
      try { elements = [...document.querySelectorAll(selector)]; } catch {}
      for (const element of elements) {
        const rect = element.getBoundingClientRect();
        const text = String(element.textContent || "").replace(/\s+/g, " ").trim();
        if (rect.width > 0 && rect.height > 0 && text.length >= 2 && text.length <= 160) return text;
      }
    }
    return "";
  }

  function cleanMetadataNumber(value) {
    const match = String(value ?? "").match(/\d+/);
    if (!match) return "";
    const number = Number(match[0]);
    return Number.isFinite(number) ? String(number) : "";
  }

  function readMediaSessionTitles() {
    try {
      const metadata = navigator.mediaSession?.metadata;
      return {
        title: cleanVideoTitle(metadata?.title || ""),
        artist: cleanVideoTitle(metadata?.artist || ""),
        album: cleanVideoTitle(metadata?.album || "")
      };
    } catch {
      return { title: "", artist: "", album: "" };
    }
  }

  function normalizeSeasonName(value, showTitle = "") {
    let season = cleanVideoTitle(value);
    const show = cleanVideoTitle(showTitle);
    if (!season) return "";
    if (show) {
      const escaped = show.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      season = season
        .replace(new RegExp(`^${escaped}\\s*[,·:|\\-–—]*\\s*`, "i"), "")
        .replace(new RegExp(`\\s*[,·:|\\-–—]*\\s*${escaped}$`, "i"), "")
        .trim();
    }
    const compact = season.match(/^S\s*0*(\d+)$/i);
    if (compact) return `Season ${Number(compact[1])}`;
    return season;
  }

  function extractNumberedEpisodeInfo(...values) {
    const result = { seasonNumber: "", episodeNumber: "" };
    for (const value of values) {
      const text = String(value || "");
      if (!text) continue;
      const compact = text.match(/\bS(?:eason)?\s*0*(\d+)\s*[·:\-–— ]*E(?:pisode|p)?\s*0*(\d+)\b/i);
      if (compact) {
        result.seasonNumber ||= cleanMetadataNumber(compact[1]);
        result.episodeNumber ||= cleanMetadataNumber(compact[2]);
      }
      const season = text.match(/\bSeason\s*#?\s*0*(\d+)\b/i);
      const episode = text.match(/\b(?:Episode|Ep\.?|E)\s*#?\s*0*(\d+)\b/i);
      if (season) result.seasonNumber ||= cleanMetadataNumber(season[1]);
      if (episode) result.episodeNumber ||= cleanMetadataNumber(episode[1]);
    }
    return result;
  }

  function structuredMaxTitles() {
    const result = { showTitle: "", episodeTitle: "", seasonName: "", seasonNumber: "", episodeNumber: "" };
    const showKeys = new Set(["seriesname", "showname", "seriestitle", "parenttitle", "programtitle", "brandtitle", "franchisetitle"]);
    const episodeKeys = new Set(["episodetitle", "episodename"]);
    const seasonNameKeys = new Set(["seasonname", "seasontitle", "seasonlabel"]);
    const seasonNumberKeys = new Set(["seasonnumber", "seasonnum", "seasonno", "seasonindex"]);
    const episodeNumberKeys = new Set(["episodenumber", "episodenum", "episodeno", "episodeindex"]);
    const scripts = [...document.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__, script[type="application/json"]')];
    let visited = 0;

    const acceptSeason = (value) => {
      if (typeof value === "number") result.seasonNumber ||= cleanMetadataNumber(value);
      if (typeof value !== "string") return;
      const cleaned = cleanVideoTitle(value);
      if (!cleaned) return;
      const numbered = extractNumberedEpisodeInfo(cleaned);
      result.seasonNumber ||= numbered.seasonNumber;
      if (!/^\d+$/.test(cleaned)) result.seasonName ||= cleaned;
    };

    const acceptEpisodeNumber = (value) => {
      if (typeof value === "number" || typeof value === "string") {
        result.episodeNumber ||= cleanMetadataNumber(value);
      }
    };

    const walk = (value, depth = 0) => {
      if (!value || depth > 16 || visited > 120000) return;
      visited += 1;
      if (Array.isArray(value)) {
        value.forEach((item) => walk(item, depth + 1));
        return;
      }
      if (typeof value !== "object") return;

      const type = String(value["@type"] || value.type || value.__typename || "").toLowerCase();
      if ((type.includes("episode") || type.includes("tvepisode")) && typeof value.name === "string") {
        result.episodeTitle ||= cleanVideoTitle(value.name);
      }
      if (type.includes("season") && typeof value.name === "string") acceptSeason(value.name);
      if (value.episodeNumber != null) acceptEpisodeNumber(value.episodeNumber);
      if (value.seasonNumber != null) result.seasonNumber ||= cleanMetadataNumber(value.seasonNumber);

      const series = value.partOfSeries || value.partOfTVSeries || value.series || value.show;
      if (series && typeof series === "object" && typeof series.name === "string") {
        result.showTitle ||= cleanVideoTitle(series.name);
      } else if (typeof series === "string") {
        result.showTitle ||= cleanVideoTitle(series);
      }

      const season = value.partOfSeason || value.season;
      if (season && typeof season === "object") {
        if (typeof season.name === "string") acceptSeason(season.name);
        if (season.seasonNumber != null) result.seasonNumber ||= cleanMetadataNumber(season.seasonNumber);
      } else if (season != null) {
        acceptSeason(season);
      }

      for (const [key, item] of Object.entries(value)) {
        const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (typeof item === "string") {
          if (showKeys.has(normalized)) result.showTitle ||= cleanVideoTitle(item);
          if (episodeKeys.has(normalized)) result.episodeTitle ||= cleanVideoTitle(item);
          if (seasonNameKeys.has(normalized)) acceptSeason(item);
          if (seasonNumberKeys.has(normalized)) result.seasonNumber ||= cleanMetadataNumber(item);
          if (episodeNumberKeys.has(normalized)) result.episodeNumber ||= cleanMetadataNumber(item);
        } else if (typeof item === "number") {
          if (seasonNumberKeys.has(normalized)) result.seasonNumber ||= cleanMetadataNumber(item);
          if (episodeNumberKeys.has(normalized)) result.episodeNumber ||= cleanMetadataNumber(item);
        }
        if (item && typeof item === "object") walk(item, depth + 1);
      }
    };

    for (const script of scripts) {
      try { walk(JSON.parse(script.textContent || "null")); } catch {}
    }
    return result;
  }

  function formatCaptureDisplayTitle(info) {
    const ordered = [];
    const addUnique = (value) => {
      const cleaned = cleanVideoTitle(value);
      if (!cleaned) return;
      if (ordered.some((item) => item.toLowerCase() === cleaned.toLowerCase())) return;
      ordered.push(cleaned);
    };
    addUnique(info.showTitle);
    addUnique(info.episodeTitle);
    addUnique(info.seasonName);
    if (info.episodeNumber) ordered.push(`E${info.episodeNumber}`);
    if (info.seasonNumber) ordered.push(`S${info.seasonNumber}`);
    return ordered.join(" — ");
  }

  function resolveCaptureTitleInfo() {
    const media = readMediaSessionTitles();
    const cacheKey = `${location.href}|${document.title}|${media.title}|${media.artist}|${media.album}`;
    if (state.titleCacheKey === cacheKey && state.titleInfo) return state.titleInfo;

    const host = location.hostname.toLowerCase();
    let showTitle = "";
    let episodeTitle = "";
    let seasonName = "";
    let seasonNumber = "";
    let episodeNumber = "";
    let displayTitle = "";

    if (host.includes("youtube.com") || host.includes("youtu.be")) {
      displayTitle = cleanVideoTitle(
        firstMetaContent(['meta[name="title"]', 'meta[itemprop="name"]', 'meta[property="og:title"]'])
          || visibleTextFromSelectors(['h1.ytd-watch-metadata yt-formatted-string', '#title h1 yt-formatted-string'])
          || document.title,
        "youtube"
      );
    } else if (host.includes("max.com") || host.includes("hbomax.com")) {
      const structured = structuredMaxTitles();
      const mediaArtist = /^(max|hbo max|warner bros\.? discovery)$/i.test(media.artist) ? "" : media.artist;
      showTitle = cleanVideoTitle(
        mediaArtist
          || structured.showTitle
          || visibleTextFromSelectors([
            '[data-testid*="series-title" i]',
            '[data-testid*="show-title" i]',
            '[data-testid*="series" i]',
            '[data-testid*="show" i]',
            '[class*="seriesTitle" i]',
            '[class*="showTitle" i]',
            'a[href*="/show/"]',
            'a[href*="/series/"]'
          ])
      );
      episodeTitle = cleanVideoTitle(
        media.title
          || structured.episodeTitle
          || visibleTextFromSelectors([
            '[data-testid*="episode-title" i]',
            '[data-testid*="episode-name" i]',
            '[class*="episodeTitle" i]',
            '[class*="episode-title" i]'
          ])
          || firstMetaContent(['meta[property="og:title"]', 'meta[name="twitter:title"]'])
          || document.title
      );
      seasonName = normalizeSeasonName(
        structured.seasonName
          || visibleTextFromSelectors([
            '[data-testid*="season-title" i]',
            '[data-testid*="season-name" i]',
            '[class*="seasonTitle" i]',
            '[class*="season-name" i]'
          ])
          || (/\b(?:season|part|volume)\b/i.test(media.album) ? media.album : ""),
        showTitle
      );
      seasonNumber = structured.seasonNumber;
      episodeNumber = structured.episodeNumber;
      const numbered = extractNumberedEpisodeInfo(
        seasonName,
        media.album,
        media.title,
        structured.episodeTitle,
        visibleTextFromSelectors(['[data-testid*="episode-number" i]', '[data-testid*="season-number" i]', '[aria-label*="episode" i]', '[aria-label*="season" i]'])
      );
      seasonNumber ||= numbered.seasonNumber;
      episodeNumber ||= numbered.episodeNumber;
      displayTitle = formatCaptureDisplayTitle({ showTitle, episodeTitle, seasonName, episodeNumber, seasonNumber });
    } else {
      displayTitle = cleanVideoTitle(
        firstMetaContent(['meta[property="og:title"]', 'meta[name="twitter:title"]', 'meta[name="title"]'])
          || document.title
      );
    }

    displayTitle ||= location.hostname.replace(/^www\./, "") || "Captured video";
    state.titleCacheKey = cacheKey;
    state.titleInfo = { displayTitle, showTitle, episodeTitle, seasonName, episodeNumber, seasonNumber };
    return state.titleInfo;
  }

  function makeSourceLabel() {
    const host = location.hostname.replace(/^www\./, "");
    const title = resolveCaptureTitleInfo().displayTitle;
    return title ? `${host} · ${title}` : host;
  }

  function normalizeUrl(value) {
    try {
      const url = new URL(value, location.href);
      url.hash = "";
      return url.href;
    } catch {
      return String(value || "");
    }
  }

  function formatTime(seconds) {
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const secs = value % 60;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function showToast(message) {
    if (!state.root) return;
    const toast = state.root.querySelector(".csct-toast");
    toast.textContent = message;
    toast.classList.add("csct-show");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("csct-show"), 2600);
  }

  function refreshIntervalOptions() {
    if (!state.root) return;
    const select = state.root.querySelector(".csct-interval");
    if (!select) return;
    const intervals = state.betaIntervalsEnabled
      ? [...BETA_INTERVALS, ...STANDARD_INTERVALS]
      : STANDARD_INTERVALS;
    if (!intervals.includes(state.intervalSeconds)) state.intervalSeconds = 5;
    select.innerHTML = intervals.map((seconds) => `<option value="${seconds}">${seconds}s</option>`).join("");
    select.value = String(state.intervalSeconds);
    select.title = state.betaIntervalsEnabled
      ? "Capture interval. Beta 1–3 second intervals can make the interface blink rapidly before it sleeps."
      : "Capture interval. Enable beta 1–3 second intervals from Image Bank Settings.";
  }

  function setDebugOpen(open) {
    state.debugOpen = Boolean(open);
    if (!state.panel || !state.root) return;
    state.panel.classList.toggle("csct-debug-open", state.debugOpen);
    state.root.querySelector(".csct-debug-button")?.classList.toggle("csct-active", state.debugOpen);
    state.root.querySelector(".csct-debug-shell")?.setAttribute("aria-hidden", state.debugOpen ? "false" : "true");
    if (state.debugOpen) {
      startDebugRenderer();
      renderDebugPanel();
      requestAnimationFrame(keepPanelInViewport);
    } else {
      stopDebugRenderer();
    }
  }

  function startDebugRenderer() {
    if (state.debugRenderTimer) return;
    state.debugRenderTimer = window.setInterval(renderDebugPanel, 350);
  }

  function stopDebugRenderer() {
    if (state.debugRenderTimer) window.clearInterval(state.debugRenderTimer);
    state.debugRenderTimer = null;
  }

  function updateDebugVideoState(value) {
    if (state.debugLastVideoState === value) return;
    state.debugLastVideoState = value;
    logDebug("video-state", value === "playing" ? "ok" : "waiting", value);
  }

  function logDebug(stage, status, detail = "", extra = null) {
    const entry = {
      timestamp: Date.now(),
      sessionId: state.debugSessionId,
      version: SCRIPT_VERSION,
      stage: String(stage || "event"),
      status: String(status || "info"),
      detail: String(detail || ""),
      url: location.href,
      platform: location.hostname || "local",
      extra: extra || undefined
    };
    state.debugEntries.push(entry);
    if (state.debugEntries.length > 180) state.debugEntries.splice(0, state.debugEntries.length - 180);
    if (stage === "error" || /failed|error/.test(status)) state.debugLastError = entry.detail || entry.status;
    if (state.debugOpen) renderDebugPanel();
    try {
      void sendRuntimeMessage({ type: "CSCT_DEBUG_APPEND", entry }).catch(() => {});
    } catch {}
  }

  function formatDebugTime(value) {
    return Number.isFinite(Number(value)) ? formatTime(Number(value)) : "—";
  }

  function buildDebugSnapshot() {
    const video = getPrimaryVideo();
    const titleInfo = resolveCaptureTitleInfo();
    return {
      version: SCRIPT_VERSION,
      sessionId: state.debugSessionId,
      platform: location.hostname || "local",
      pageUrl: location.href,
      title: document.title || "",
      resolvedTitle: titleInfo.displayTitle || "",
      resolvedShowTitle: titleInfo.showTitle || "",
      resolvedEpisodeTitle: titleInfo.episodeTitle || "",
      resolvedSeasonName: titleInfo.seasonName || "",
      resolvedEpisodeNumber: titleInfo.episodeNumber || "",
      resolvedSeasonNumber: titleInfo.seasonNumber || "",
      captureButton: state.capturing ? "ON" : "OFF",
      engine: state.timer ? "RUNNING" : "STOPPED",
      video: !video ? "NOT FOUND" : `${video.isConnected ? "CONNECTED" : "DETACHED"} · ${video.paused ? "PAUSED" : "PLAYING"} · ready ${video.readyState}`,
      videoResolution: video ? `${video.videoWidth || 0}×${video.videoHeight || 0}` : "—",
      currentTime: video ? Number(video.currentTime || 0) : null,
      nextCapture: state.nextCaptureTime,
      lastAttempt: state.debugLastCaptureAttempt,
      lastCapture: state.debugLastCaptureSuccess,
      lastTimelineSave: state.debugLastTimelineSave,
      lastBankSave: state.debugLastBankSave,
      lastBankSavedFrameId: state.debugLastBankSavedFrameId,
      bankDisplayStatus: state.debugBankDisplayStatus,
      bankDatabaseCount: state.debugBankDatabaseCount,
      bankLoadedCount: state.debugBankLoadedCount,
      bankMovieCount: state.debugBankMovieCount,
      bankExpectedFramePresent: state.debugBankExpectedFramePresent,
      bankExpectedFrameRendered: state.debugBankExpectedFrameRendered,
      bankVisibleImageCount: state.debugBankVisibleImageCount,
      bankLastRefreshAt: state.debugBankLastRefreshAt,
      bankLastError: state.debugBankLastError,
      bankOpen: state.bankOpen,
      bankVideoWasPlaying: state.bankVideoWasPlaying,
      tabVisibility: document.visibilityState,
      focused: document.hasFocus(),
      lastMethod: state.debugLastMethod || "—",
      captureArchitecture: "CineScan 2.61 clean-tab · serialized · stable full-request restore",
      cleanModeActive: state.debugCleanModeActive,
      cleanModeEntries: state.debugCleanModeEntries,
      cleanModeExits: state.debugCleanModeExits,
      cleanModeBalanced: state.debugCleanModeEntries === state.debugCleanModeExits,
      cleanModeEnteredAt: state.debugCleanModeEnteredAt,
      lastCleanModeDurationMs: state.debugLastCleanModeDurationMs,
      maxCleanModeDurationMs: state.debugMaxCleanModeDurationMs,
      minimalCandidatesFound: state.debugMinimalCandidatesFound,
      minimalLastCandidateCount: state.debugMinimalLastCandidateCount,
      minimalElementsHidden: state.debugMinimalElementsHidden,
      minimalElementsRestored: state.debugMinimalElementsRestored,
      minimalFramesWithOverlays: state.debugMinimalFramesWithOverlays,
      minimalFramesWithoutOverlays: state.debugMinimalFramesWithoutOverlays,
      minimalLastElements: state.debugMinimalLastElements,
      minimalLastDiscoveryMs: state.debugMinimalLastDiscoveryMs,
      minimalLastApplyMs: state.debugMinimalLastApplyMs,
      minimalLastPaintMs: state.debugMinimalLastPaintMs,
      minimalLastScreenshotMs: state.debugMinimalLastScreenshotMs,
      minimalLastRestoreMs: state.debugMinimalLastRestoreMs,
      minimalLastTotalMs: state.debugMinimalLastTotalMs,
      minimalMaxTotalMs: state.debugMinimalMaxTotalMs,
      minimalTimelineHideEntries: state.debugMinimalTimelineHideEntries,
      minimalTimelineHideExits: state.debugMinimalTimelineHideExits,
      minimalVideoLayerChanges: state.debugMinimalVideoLayerChanges,
      minimalPlayerAncestorChanges: state.debugMinimalPlayerAncestorChanges,
      skippedBacklogFrames: state.debugSkippedBacklogFrames,
      tickLockSkips: state.debugTickLockSkips,
      captureTickActive: state.captureTickActive,
      visibleTabRequests: state.debugVisibleTabRequests,
      visibleTabThrottleWaitMs: state.debugVisibleTabThrottleWaitMs,
      visibleTabQuotaErrors: state.debugVisibleTabQuotaErrors,
      reconRuns: state.debugReconRuns,
      reconLastAt: state.debugReconLastAt,
      reconElementsScanned: state.debugReconElementsScanned,
      reconIntersecting: state.debugReconIntersecting,
      reconShadowRoots: state.debugReconShadowRoots,
      reconCandidates: state.debugReconCandidates,
      reconPointSamples: state.debugReconPointSamples,
      reconVideoRect: state.debugReconVideoRect,
      reconLastError: state.debugReconLastError,
      reconHighlightCount: state.debugReconHighlightCount,
      fastHoldMs: state.fastCaptureHoldMs,
      fastDispatches: state.debugFastDispatches,
      fastAckReceived: state.debugFastAckReceived,
      fastAckTimeouts: state.debugFastAckTimeouts,
      fastLastAckMs: state.debugFastLastAckMs,
      fastLastUiHiddenMs: state.debugFastLastUiHiddenMs,
      fastLastScreenshotMs: state.debugFastLastScreenshotMs,
      fastLastTotalMs: state.debugFastLastTotalMs,
      fastMaxUiHiddenMs: state.debugFastMaxUiHiddenMs,
      fastRestoredBeforeResult: state.debugFastRestoredBeforeResult,
      fastFalseColorSuspends: state.debugFastFalseColorSuspends,
      fastFalseColorRestores: state.debugFastFalseColorRestores,
      fastUiClassEntries: state.debugFastUiClassEntries,
      fastUiClassExits: state.debugFastUiClassExits,
      fastSourceFormat: state.debugFastSourceFormat,
      directCanvasFrames: state.debugDirectCanvasFrames,
      cleanTabFrames: state.debugCleanTabFrames,
      playerUiAwake: video ? isPlayerUiLikelyAwake(video) : false,
      playerUiPauseActive: state.playerUiPauseActive,
      playerUiPauseEntries: state.debugPlayerUiPauseEntries,
      playerUiPauseExits: state.debugPlayerUiPauseExits,
      playerUiIntervalsSkipped: state.debugPlayerUiIntervalsSkipped,
      lastError: state.debugLastError || state.debugBankLastError || "None",
      intervalSeconds: state.intervalSeconds,
      captureSize: state.captureSize,
      captureFormat: state.captureFormat,
      retryAt: state.captureRetryAt,
      resumeAt: state.captureResumeAt,
      consecutiveErrors: state.consecutiveCaptureErrors
    };
  }

  function renderDebugPanel() {
    if (!state.debugOpen || !state.root) return;
    const snapshot = buildDebugSnapshot();
    const values = {
      capture: snapshot.captureButton,
      engine: snapshot.engine,
      video: snapshot.video,
      time: formatDebugTime(snapshot.currentTime),
      next: formatDebugTime(snapshot.nextCapture),
      attempt: formatDebugTime(snapshot.lastAttempt),
      captured: formatDebugTime(snapshot.lastCapture),
      timeline: formatDebugTime(snapshot.lastTimelineSave),
      bank: formatDebugTime(snapshot.lastBankSave),
      "bank-display": snapshot.bankDisplayStatus,
      "bank-counts": snapshot.bankDatabaseCount === null && snapshot.bankLoadedCount === null
        ? "—"
        : `${snapshot.bankDatabaseCount ?? "?"} / ${snapshot.bankLoadedCount ?? "?"}`,
      "bank-latest": snapshot.bankExpectedFramePresent === null
        ? "UNVERIFIED"
        : snapshot.bankExpectedFramePresent ? "YES" : "NO",
      "bank-open": snapshot.bankOpen ? "OPEN · VIDEO + CAPTURE PAUSED" : "CLOSED",
      visibility: `${snapshot.tabVisibility}${snapshot.focused ? " · focused" : " · unfocused"}`,
      method: snapshot.lastMethod,
      architecture: snapshot.captureArchitecture,
      "clean-cycle": snapshot.cleanModeActive
        ? `ACTIVE · ${snapshot.cleanModeEntries}/${snapshot.cleanModeExits}`
        : `${snapshot.cleanModeBalanced ? "BALANCED" : "UNBALANCED"} · ${snapshot.cleanModeEntries}/${snapshot.cleanModeExits} · last ${snapshot.lastCleanModeDurationMs === null ? "—" : `${snapshot.lastCleanModeDurationMs.toFixed(1)}ms`}`,
      "overlay-candidates": `${snapshot.fastHoldMs < 0 ? "FULL REQUEST" : `${snapshot.fastHoldMs}ms setting`} · last hidden ${snapshot.fastLastUiHiddenMs === null ? "—" : `${snapshot.fastLastUiHiddenMs.toFixed(1)}ms`} · max ${snapshot.fastMaxUiHiddenMs.toFixed(1)}ms`,
      "overlay-restores": `clean class ${snapshot.fastUiClassEntries}/${snapshot.fastUiClassExits} · full-request restore`,
      "phase-timing": snapshot.fastLastTotalMs === null
        ? "—"
        : `apply ${(snapshot.minimalLastApplyMs ?? 0).toFixed(1)} · paint ${(snapshot.minimalLastPaintMs ?? 0).toFixed(1)} · ack ${snapshot.fastLastAckMs === null ? "—" : snapshot.fastLastAckMs.toFixed(1)} · shot ${snapshot.fastLastScreenshotMs === null ? "—" : snapshot.fastLastScreenshotMs.toFixed(1)} · restore ${(snapshot.minimalLastRestoreMs ?? 0).toFixed(1)} ms`,
      "layer-invariants": snapshot.fastRestoredBeforeResult === null
        ? "NOT TESTED"
        : `${snapshot.fastRestoredBeforeResult ? "UI RESTORED EARLY" : "UI HELD TO RESULT"} · ACK ${snapshot.fastAckReceived}/${snapshot.fastDispatches} · timeouts ${snapshot.fastAckTimeouts}`,
      "frame-paths": `canvas ${snapshot.directCanvasFrames} · CineScan stable clean-tab ${snapshot.cleanTabFrames} · source ${snapshot.fastSourceFormat}`,
      "player-ui": snapshot.playerUiAwake ? "AWAKE · CAPTURE CONTINUES" : "IDLE · CAPTURE READY",
      serialization: `${snapshot.captureTickActive ? "ACTIVE" : "IDLE"} · backlog skipped ${snapshot.skippedBacklogFrames} · lock skips ${snapshot.tickLockSkips} · quota errors ${snapshot.visibleTabQuotaErrors}`,
      "recon-status": snapshot.reconRuns ? `${snapshot.reconRuns} run${snapshot.reconRuns === 1 ? "" : "s"} · scanned ${snapshot.reconElementsScanned} · intersecting ${snapshot.reconIntersecting} · shadow roots ${snapshot.reconShadowRoots}` : "NOT RUN",
      "recon-candidates": snapshot.reconRuns ? `${snapshot.reconCandidates.length} ranked · highlighted ${snapshot.reconHighlightCount}` : "—"
    };
    Object.entries(values).forEach(([key, value]) => {
      const node = state.root.querySelector(`[data-debug="${key}"]`);
      if (node) node.textContent = value;
    });
    const errorBox = state.root.querySelector(".csct-debug-error");
    const errorText = state.root.querySelector(".csct-debug-error-text");
    const hasError = snapshot.lastError && snapshot.lastError !== "None";
    if (errorBox) errorBox.hidden = !hasError;
    if (errorText) errorText.textContent = snapshot.lastError;

    const log = state.root.querySelector(".csct-debug-log");
    if (!log) return;
    const recent = state.debugEntries.slice(-18).reverse();
    log.innerHTML = recent.length ? recent.map((entry) => {
      const clock = new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      return `<div class="csct-debug-event csct-debug-${escapeHtml(entry.status)}"><time>${escapeHtml(clock)}</time><strong>${escapeHtml(entry.stage)} · ${escapeHtml(entry.status)}</strong><span>${escapeHtml(entry.detail)}</span></div>`;
    }).join("") : '<div class="csct-debug-empty">No diagnostic events yet.</div>';
  }

  async function runDebugCaptureTest() {
    const button = state.root?.querySelector(".csct-debug-test");
    if (button) button.disabled = true;
    logDebug("test", "started", "Manual Video → Capture → Storage → Image Bank test");
    try {
      if (state.bankOpen) throw new Error("Close the Image Bank before running a capture test");
      const video = getPrimaryVideo();
      if (!video) throw new Error("No HTML5 video was found");
      if (video.readyState < 2) throw new Error(`Video is not ready (readyState ${video.readyState})`);
      logDebug("test", "video-found", `${video.videoWidth}×${video.videoHeight}; ${video.paused ? "paused" : "playing"}`);

      const preset = SIZE_PRESETS[state.captureSize] || SIZE_PRESETS.medium;
      const capture = await captureCurrentVideoImage(video, preset);
      logDebug("test", "capture-ready", `${capture.method}; ${capture.width}×${capture.height}`);
      const targetTime = Number(video.currentTime || 0);
      const playbackQuality = typeof video.getVideoPlaybackQuality === "function"
        ? video.getVideoPlaybackQuality()
        : null;
      const playbackMetrics = collectPlaybackCaptureMetrics(video, playbackQuality);
      const titleInfo = resolveCaptureTitleInfo();
      const id = `${state.pageKey}|debug-test|${Date.now()}`;
      const frame = {
        id,
        pageKey: state.pageKey,
        pageUrl: location.href,
        sourceLabel: state.sourceLabel,
        title: titleInfo.displayTitle,
        showTitle: titleInfo.showTitle || "",
        episodeTitle: titleInfo.episodeTitle || "",
        seasonName: titleInfo.seasonName || "",
        episodeNumber: titleInfo.episodeNumber || "",
        seasonNumber: titleInfo.seasonNumber || "",
        time: targetTime,
        wholeSecond: Math.round(targetTime),
        timeLabel: formatTime(targetTime),
        width: capture.width,
        height: capture.height,
        sourceWidth: Number(video.videoWidth) || capture.width,
        sourceHeight: Number(video.videoHeight) || capture.height,
        totalVideoFrames: playbackMetrics.totalVideoFrames,
        droppedVideoFrames: playbackMetrics.droppedVideoFrames,
        corruptedVideoFrames: playbackMetrics.corruptedVideoFrames,
        decodedVideoBytes: playbackMetrics.decodedVideoBytes,
        estimatedVideoBitrateBps: playbackMetrics.estimatedVideoBitrateBps,
        bitrateSampleSeconds: playbackMetrics.bitrateSampleSeconds,
        bitrateSource: playbackMetrics.bitrateSource,
        captureFileBytes: estimateDataUrlBytes(capture.dataUrl),
        createdAt: Date.now(),
        mimeType: capture.mimeType,
        captureMethod: capture.method,
        debugTest: true,
        dataUrl: capture.dataUrl
      };
      const saveResult = await sendRuntimeMessage({ type: "CSCT_DB_PUT_FRAME", frame });
      logDebug("test", saveResult?.timelineSaved ? "timeline-saved" : "timeline-failed", saveResult?.timelineError || frame.timeLabel);
      logDebug("test", saveResult?.bankSaved ? "bank-saved" : "bank-failed", saveResult?.bankError || frame.timeLabel);
      if (!saveResult?.timelineSaved || !saveResult?.bankSaved) throw new Error(saveResult?.bankError || saveResult?.timelineError || "The storage test was not fully confirmed");
      state.debugLastCaptureAttempt = targetTime;
      state.debugLastCaptureSuccess = targetTime;
      state.debugLastTimelineSave = targetTime;
      state.debugLastBankSave = targetTime;
      state.debugLastBankSavedFrameId = frame.id;
      state.debugBankDisplayStatus = "UNVERIFIED · OPEN BANK TO CHECK";
      state.debugBankExpectedFramePresent = null;
      state.debugBankExpectedFrameRendered = null;
      state.debugLastMethod = capture.method;
      if (state.libraryLoaded) {
        insertFrameInMemory(stripFrameData(frame));
        renderFrames();
      }
      logDebug("test", "storage-passed", `Test frame saved to Image Bank database at ${frame.timeLabel}; display not yet verified`);
      showToast("Storage passed · open Image Bank to verify display");
    } catch (error) {
      state.debugLastError = error?.message || String(error);
      logDebug("error", "test-failed", state.debugLastError);
      showToast(`Capture test failed: ${state.debugLastError}`);
    } finally {
      if (button) button.disabled = false;
      renderDebugPanel();
    }
  }

  function localDebugReportText(persistent = null) {
    const snapshot = buildDebugSnapshot();
    const lines = [
      `Timeline Capture ${SCRIPT_VERSION} Diagnostic Report`,
      `Generated: ${new Date().toISOString()}`,
      `Session: ${snapshot.sessionId}`,
      `Platform: ${snapshot.platform}`,
      `Page: ${snapshot.pageUrl}`,
      `Title: ${snapshot.title}`,
      `Resolved folder title: ${snapshot.resolvedTitle || "—"}`,
      `Resolved show / episode: ${snapshot.resolvedShowTitle || "—"} / ${snapshot.resolvedEpisodeTitle || "—"}`,
      `Resolved season / E# / S#: ${snapshot.resolvedSeasonName || "—"} / ${snapshot.resolvedEpisodeNumber || "—"} / ${snapshot.resolvedSeasonNumber || "—"}`,
      "",
      `Capture button: ${snapshot.captureButton}`,
      `Engine: ${snapshot.engine}`,
      `Video: ${snapshot.video}`,
      `Video resolution: ${snapshot.videoResolution}`,
      `Current time: ${formatDebugTime(snapshot.currentTime)}`,
      `Next capture: ${formatDebugTime(snapshot.nextCapture)}`,
      `Last attempted: ${formatDebugTime(snapshot.lastAttempt)}`,
      `Last captured: ${formatDebugTime(snapshot.lastCapture)}`,
      `Last Timeline save: ${formatDebugTime(snapshot.lastTimelineSave)}`,
      `Last Image Bank database save: ${formatDebugTime(snapshot.lastBankSave)}`,
      `Latest saved frame ID: ${snapshot.lastBankSavedFrameId || "—"}`,
      `Image Bank display: ${snapshot.bankDisplayStatus}`,
      `Image Bank database / UI loaded frames: ${snapshot.bankDatabaseCount ?? "—"} / ${snapshot.bankLoadedCount ?? "—"}`,
      `Latest saved frame loaded by Bank UI: ${snapshot.bankExpectedFramePresent === null ? "UNVERIFIED" : snapshot.bankExpectedFramePresent ? "YES" : "NO"}`,
      `Latest saved frame rendered in current Bank view: ${snapshot.bankExpectedFrameRendered === null ? "UNVERIFIED" : snapshot.bankExpectedFrameRendered ? "YES" : "NO"}`,
      `Last Bank UI refresh: ${snapshot.bankLastRefreshAt ? new Date(snapshot.bankLastRefreshAt).toISOString() : "—"}`,
      `Image Bank view: ${snapshot.bankOpen ? "OPEN · VIDEO + CAPTURE PAUSED" : "CLOSED"}`,
      `Tab: ${snapshot.tabVisibility}; focused=${snapshot.focused}`,
      `Capture method: ${snapshot.lastMethod}`,
      `Capture architecture: ${snapshot.captureArchitecture}`,
      `Persistent/hybrid player mode: NONE`,
      `CineScan clean active now: ${snapshot.cleanModeActive ? "YES" : "NO"}`,
      `CineScan clean entries / exits: ${snapshot.cleanModeEntries} / ${snapshot.cleanModeExits} · ${snapshot.cleanModeBalanced ? "BALANCED" : "UNBALANCED"}`,
      `Clean hold setting: ${snapshot.fastHoldMs < 0 ? "FULL SCREENSHOT REQUEST" : `${snapshot.fastHoldMs}ms`}`,
      `Last / maximum UI hidden time: ${snapshot.fastLastUiHiddenMs === null ? "—" : `${snapshot.fastLastUiHiddenMs.toFixed(1)}ms`} / ${snapshot.fastMaxUiHiddenMs.toFixed(1)}ms`,
      `Screenshot dispatch ACK: ${snapshot.fastAckReceived} / ${snapshot.fastDispatches}; timeouts=${snapshot.fastAckTimeouts}; last ACK=${snapshot.fastLastAckMs === null ? "—" : `${snapshot.fastLastAckMs.toFixed(1)}ms`}`,
      `Last screenshot completion / total cycle: ${snapshot.fastLastScreenshotMs === null ? "—" : `${snapshot.fastLastScreenshotMs.toFixed(1)}ms`} / ${snapshot.fastLastTotalMs === null ? "—" : `${snapshot.fastLastTotalMs.toFixed(1)}ms`}`,
      `UI restored before screenshot result: ${snapshot.fastRestoredBeforeResult === null ? "UNVERIFIED" : snapshot.fastRestoredBeforeResult ? "YES" : "NO"}`,
      `Clean class entries / exits: ${snapshot.fastUiClassEntries} / ${snapshot.fastUiClassExits}`,
      `CineScan False Color coordination: DISABLED (standalone build)`,
      `Visible-tab source format: ${snapshot.fastSourceFormat}`,
      `Last phase timing: apply=${snapshot.minimalLastApplyMs === null ? "—" : `${snapshot.minimalLastApplyMs.toFixed(1)}ms`}; paint=${snapshot.minimalLastPaintMs === null ? "—" : `${snapshot.minimalLastPaintMs.toFixed(1)}ms`}; dispatch-ack=${snapshot.fastLastAckMs === null ? "—" : `${snapshot.fastLastAckMs.toFixed(1)}ms`}; screenshot=${snapshot.fastLastScreenshotMs === null ? "—" : `${snapshot.fastLastScreenshotMs.toFixed(1)}ms`}; restore=${snapshot.minimalLastRestoreMs === null ? "—" : `${snapshot.minimalLastRestoreMs.toFixed(1)}ms`}`,
      `Direct canvas / CineScan stable clean-tab frames: ${snapshot.directCanvasFrames} / ${snapshot.cleanTabFrames}`,
      `Player UI: ${snapshot.playerUiAwake ? "AWAKE · CAPTURE CONTINUES" : "IDLE · CAPTURE READY"}`,
      `Player UI capture pause: DISABLED; observed state only; legacy pause counters ${snapshot.playerUiPauseEntries}/${snapshot.playerUiPauseExits}`,
      `Capture serialization: tick active=${snapshot.captureTickActive ? "YES" : "NO"}; old intervals skipped=${snapshot.skippedBacklogFrames}; tick lock skips=${snapshot.tickLockSkips}`,
      `Visible-tab requests / quota errors: ${snapshot.visibleTabRequests} / ${snapshot.visibleTabQuotaErrors}; throttle wait total=${snapshot.visibleTabThrottleWaitMs.toFixed(1)}ms`,
      `Reconnaissance runs: ${snapshot.reconRuns}; last=${snapshot.reconLastAt ? new Date(snapshot.reconLastAt).toISOString() : "—"}`,
      `Reconnaissance video rect: ${snapshot.reconVideoRect ? `${snapshot.reconVideoRect.left},${snapshot.reconVideoRect.top} ${snapshot.reconVideoRect.width}×${snapshot.reconVideoRect.height}` : "—"}`,
      `Reconnaissance scanned / intersecting / open shadow roots: ${snapshot.reconElementsScanned} / ${snapshot.reconIntersecting} / ${snapshot.reconShadowRoots}`,
      `Reconnaissance candidates: ${snapshot.reconCandidates.length}; highlighted=${snapshot.reconHighlightCount}; error=${snapshot.reconLastError || "None"}`,
      "",
      "Ranked player UI candidates:",
      ...snapshot.reconCandidates.slice(0, 40).map((record, index) => `${index + 1}. ${record.descriptor} | score=${record.score} hits=${record.pointHits} | rect=${record.rect.left},${record.rect.top} ${record.rect.width}×${record.rect.height} | overlapVideo=${record.overlapVideoPct}% | z=${record.zIndex} position=${record.position} opacity=${record.opacity} visibility=${record.visibility} pointer=${record.pointerEvents} | role=${record.role || "—"} aria=${record.ariaLabel || "—"} testid=${record.testId || "—"} | id=${record.id || "—"} | classes=${record.classes || "—"} | text=${record.text || "—"}`),
      "",
      "Topmost element stacks at sample points:",
      ...snapshot.reconPointSamples.map((sample) => `${sample.x},${sample.y}: ${sample.stack.length ? sample.stack.join(" > ") : "none"}`),
      `Interval: ${snapshot.intervalSeconds}s`,
      `Size: ${snapshot.captureSize}`,
      `Format: ${snapshot.captureFormat}`,
      `Consecutive errors: ${snapshot.consecutiveErrors}`,
      `Latest error: ${snapshot.lastError}`,
      "",
      "Recent events:"
    ];
    const entries = persistent?.entries?.length ? persistent.entries : state.debugEntries;
    entries.slice(-220).forEach((entry) => {
      lines.push(`${new Date(entry.timestamp).toISOString()} | ${entry.stage} | ${entry.status} | ${entry.detail || ""}`);
    });
    if (persistent?.counts) {
      lines.push("", `Timeline database frames: ${persistent.counts.timelineFrames}`, `Image Bank frames: ${persistent.counts.bankFrames}`, `Image Bank folders: ${persistent.counts.bankMovies}`);
    }
    return lines.join("\n");
  }

  async function getFullDebugReport() {
    let persistent = null;
    try { persistent = await sendRuntimeMessage({ type: "CSCT_DEBUG_GET_DATA" }); } catch {}
    return localDebugReportText(persistent);
  }

  async function copyDebugReport() {
    const text = await getFullDebugReport();
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {}
    if (!copied) {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.documentElement.appendChild(textarea);
      textarea.select();
      try { copied = document.execCommand("copy"); } catch {}
      textarea.remove();
    }
    showToast(copied ? "Debug report copied" : "Copy failed · use Download Log");
  }

  async function downloadDebugReport() {
    const text = await getFullDebugReport();
    try {
      await sendRuntimeMessage({ type: "CSCT_DEBUG_DOWNLOAD", text });
      showToast("Debug log downloaded");
    } catch (error) {
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `Timeline Capture Debug ${new Date().toISOString().replace(/[:.]/g, "-")}.txt`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast("Debug log downloaded");
    }
  }

  async function clearDebugLog() {
    state.debugEntries = [];
    state.debugLastError = "";
    state.debugReconCandidates = [];
    state.debugReconPointSamples = [];
    state.debugReconRuns = 0;
    state.debugReconLastAt = null;
    state.debugReconLastError = "";
    state.debugFastDispatches = 0;
    state.debugFastAckReceived = 0;
    state.debugFastAckTimeouts = 0;
    state.debugFastLastAckMs = null;
    state.debugFastLastUiHiddenMs = null;
    state.debugFastLastScreenshotMs = null;
    state.debugFastLastTotalMs = null;
    state.debugFastMaxUiHiddenMs = 0;
    state.debugFastRestoredBeforeResult = null;
    state.debugFastFalseColorSuspends = 0;
    state.debugFastFalseColorRestores = 0;
    state.debugFastUiClassEntries = 0;
    state.debugFastUiClassExits = 0;
    removeReconHighlights();
    try { await sendRuntimeMessage({ type: "CSCT_DEBUG_CLEAR" }); } catch {}
    logDebug("debug", "cleared", "Diagnostic history cleared");
    renderDebugPanel();
  }

  async function loadSettings() {
    try {
      const result = await chrome.storage.local.get(SETTINGS_KEY);
      const settings = result[SETTINGS_KEY] || {};
      state.capturing = Boolean(settings.enabled);
      state.betaIntervalsEnabled = Boolean(settings.betaIntervalsEnabled);
      state.intervalSeconds = ALLOWED_INTERVALS.includes(Number(settings.intervalSeconds))
        ? Number(settings.intervalSeconds)
        : 5;
      if (!state.betaIntervalsEnabled && BETA_INTERVALS.includes(state.intervalSeconds)) state.intervalSeconds = 5;
      state.captureSize = SIZE_PRESETS[settings.captureSize] ? settings.captureSize : "medium";
      const formatMigration = settings.formatDefaultVersion === "2.69";
      state.captureFormat = formatMigration
        ? (settings.captureFormat === "jpeg" ? "jpeg" : "png")
        : "png";
      state.formatDefaultVersion = "2.69";
      // 0.74 keeps the stable full-request restore. Always keep the clean
      // state active until Chrome has returned the completed screenshot.
      state.fastCaptureHoldMs = -1;
      state.panelPosition = settings.panelPosition || null;
    } catch (error) {
      console.warn("Timeline Capture could not load settings.", error);
    }
  }

  async function saveSettings() {
    try {
      await chrome.storage.local.set({
        [SETTINGS_KEY]: {
          enabled: state.capturing,
          intervalSeconds: state.intervalSeconds,
          betaIntervalsEnabled: state.betaIntervalsEnabled,
          captureSize: state.captureSize,
          captureFormat: state.captureFormat,
          formatDefaultVersion: state.formatDefaultVersion || "2.69",
          fastCaptureHoldMs: state.fastCaptureHoldMs,
          panelPosition: state.panelPosition
        }
      });
    } catch (error) {
      console.warn("Timeline Capture could not save settings.", error);
    }
  }

  async function sendRuntimeMessage(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || "The extension background service did not respond.");
    return response.result;
  }

  function startPanelDrag(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const rect = state.panel.getBoundingClientRect();
    state.drag = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top
    };

    state.panel.classList.add("csct-dragging");
    state.panel.style.transform = "none";
    state.panel.style.left = `${rect.left}px`;
    state.panel.style.top = `${rect.top}px`;

    window.addEventListener("pointermove", movePanel, true);
    window.addEventListener("pointerup", stopPanelDrag, true);
    window.addEventListener("pointercancel", stopPanelDrag, true);
  }

  function movePanel(event) {
    if (!state.drag) return;
    event.preventDefault();

    const rect = state.panel.getBoundingClientRect();
    const left = Math.min(Math.max(8, event.clientX - state.drag.offsetX), innerWidth - rect.width - 8);
    const top = Math.min(Math.max(8, event.clientY - state.drag.offsetY), innerHeight - Math.min(rect.height, innerHeight - 16) - 8);
    state.panel.style.left = `${left}px`;
    state.panel.style.top = `${top}px`;
  }

  function stopPanelDrag() {
    if (!state.drag) return;
    state.drag = null;
    state.panel.classList.remove("csct-dragging");
    window.removeEventListener("pointermove", movePanel, true);
    window.removeEventListener("pointerup", stopPanelDrag, true);
    window.removeEventListener("pointercancel", stopPanelDrag, true);

    const rect = state.panel.getBoundingClientRect();
    state.panelPosition = {
      left: Math.round(rect.left),
      top: Math.round(rect.top)
    };
    void saveSettings();
  }

  function applySavedPosition() {
    if (!state.panelPosition || !state.panel) return;
    state.panel.style.transform = "none";
    state.panel.style.left = `${Math.max(8, state.panelPosition.left)}px`;
    state.panel.style.top = `${Math.max(8, state.panelPosition.top)}px`;
    requestAnimationFrame(keepPanelInViewport);
  }

  function keepPanelInViewport() {
    if (!state.panel || !state.visible) return;
    const rect = state.panel.getBoundingClientRect();
    let left = rect.left;
    let top = rect.top;

    if (rect.right > innerWidth - 8) left = Math.max(8, innerWidth - rect.width - 8);
    if (rect.left < 8) left = 8;
    if (rect.bottom > innerHeight - 8) top = Math.max(8, innerHeight - rect.height - 8);
    if (rect.top < 8) top = 8;

    if (left !== rect.left || top !== rect.top) {
      state.panel.style.transform = "none";
      state.panel.style.left = `${left}px`;
      state.panel.style.top = `${top}px`;
      state.panelPosition = { left: Math.round(left), top: Math.round(top) };
      void saveSettings();
    }
  }
})();
