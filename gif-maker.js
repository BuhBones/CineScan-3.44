(() => {
  if (window.__gifMakerPlaygroundLoaded) return;
  window.__gifMakerPlaygroundLoaded = true;

  const VERSION = '0.28';
  const state = {
    video: null,
    duration: 0,
    inPoint: 0,
    outPoint: 0,
    playhead: 0,
    playingPreview: false,
    raf: 0,
    dragMode: null,
    thumbs: [],
    thumbToken: 0,
    restoreTime: null,
    restorePaused: true,
    busy: false,
    collapsed: false,
    lastPreviewAt: 0,
    viewStart: 0,
    viewEnd: 0,
    sourceFps: 24,
    fpsSampleToken: 0,
    rangeDrag: null,
    thumbRebuildTimer: 0,
    captureQueue: Promise.resolve(),
    lastTabCaptureAt: 0,
    renderedPreviewBusy: false,
    lastRenderedPreviewAt: 0,
    autoTargetLastSeen: 0,
    lastNaturalThumbAt: 0,
    previewMode: 'auto',
    previewFrameCache: null,
    previewDrawCount: 0,
    previewCaptureCount: 0,
    previewCaptureErrorCount: 0,
    lastPreviewMethod: 'video',
    lastPreviewMs: 0,
    lastPreviewError: '',
    previewCaptureScheduled: false,
    timelineSamples: [],
    timelineCaptureBusy: false,
    lastTimelineCaptureAt: 0,
    timelineCaptureCount: 0,
    sourceFollowLastTime: null,
    lastTimelineRetimestampAt: 0,
    autoPreviewResolved: 'video',
    previewPlayGuardUntil: 0,
    active: true,
    previewCaptureGeneration: 0,
    trimPreviewTimer: 0,
    thumbnailTimelineEnabled: localStorage.getItem('fso-gif-thumbnail-timeline') === '1',
    cancelRequested: false,
    dimensionVideo: null,
    dimensionListener: null
  };

  const embedHost = document.getElementById('fso-gif-maker-host');
  const embedded = Boolean(embedHost);
  // A page can keep stale DOM after reloading an unpacked extension. Always
  // mount exactly one GIF Maker into the current CineScan host.
  document.querySelectorAll('#gmp-root').forEach(node => node.remove());
  const root = document.createElement('div');
  root.id = 'gmp-root';
  if (embedded) root.classList.add('gmp-embedded');
  root.classList.toggle('gmp-thumbnails-enabled', state.thumbnailTimelineEnabled);
  root.innerHTML = `
    <div id="gmp-panel">
      <div id="gmp-head">
        <div class="gmp-logo">GIF</div>
        <div class="gmp-title-wrap">
          <div class="gmp-title">GIF Maker <span class="gmp-version">${VERSION}</span></div>
          <div class="gmp-subtitle">Trim, scrub, preview, and export a high-quality GIF.</div>
        </div>
        <div class="gmp-head-actions">
          <button id="gmp-collapse" class="gmp-icon-btn" title="Collapse">⌄</button>
          <button id="gmp-close" class="gmp-icon-btn" title="Hide">×</button>
        </div>
      </div>
      <div id="gmp-body">
        <div class="gmp-target-row">
          <span id="gmp-target-dot" class="gmp-target-dot"></span>
          <div class="gmp-target-text">
            <div id="gmp-target-name" class="gmp-target-name">No video selected</div>
            <div id="gmp-target-meta" class="gmp-target-meta">Waiting for an HTML5 video on this page</div>
          </div>
          <div class="gmp-target-actions">
            <button id="gmp-retarget" class="gmp-small-btn">Use current video</button>
          </div>
        </div>

        <div id="gmp-status" aria-live="polite"></div>
        <div id="gmp-preview-warning" class="gmp-preview-warning" hidden>Preview only — player UI may appear in the preview and timeline. Final GIF export uses a clean capture.</div>
        <div id="gmp-quickgif-note" class="gmp-quickgif-note"><strong>Quick GIF <kbd id="gmp-quickgif-hotkey">—</kbd></strong><span>Captures the next <b id="gmp-quickgif-seconds">3</b> sec from the playhead. The video pauses while CineScan captures and builds the GIF.</span></div>
        <div class="gmp-section-label">Preview (source)</div>
        <div class="gmp-preview">
          <canvas id="gmp-preview-canvas"></canvas>
          <div id="gmp-empty" class="gmp-empty">Open a page with an HTML5 video, then choose “Use current video”.</div>
          <div class="gmp-preview-overlay">
            <span id="gmp-preview-time" class="gmp-time-chip">00:00.00 / 00:00.00</span>
            <span id="gmp-live-badge" class="gmp-badge">PREVIEW</span>
          </div>
        </div>

        <div id="gmp-timeline-card" class="gmp-timeline-card">
          <div class="gmp-trim-head">
            <div class="gmp-trim-center">
              <span id="gmp-play-label">00:00.00</span>
              <strong id="gmp-length">GIF 0.00 sec</strong>
            </div>
          </div>
          <div id="gmp-trimbar">
            <div id="gmp-track"></div>
            <div id="gmp-range-fill"></div>
            <div id="gmp-scale-ruler" aria-hidden="true"></div>
            <div id="gmp-in" class="gmp-handle" title="In point"></div>
            <div id="gmp-out" class="gmp-handle" title="Out point"></div>
            <div id="gmp-playhead" title="Playhead"></div>
          </div>
          <div id="gmp-mini-overview" class="gmp-mini-overview" title="Timeline overview — click to recenter">
            <canvas id="gmp-mini-overview-canvas" aria-hidden="true"></canvas>
            <span id="gmp-mini-overview-view" aria-hidden="true"></span>
            <span id="gmp-mini-overview-selection" aria-hidden="true"></span>
            <span id="gmp-mini-overview-playhead" aria-hidden="true"></span>
          </div>

          <div class="gmp-play-group gmp-play-group-inline" aria-label="GIF playback controls">
            <button id="gmp-to-in" class="gmp-transport-btn" title="Go to in point">|◀</button>
            <button id="gmp-play" class="gmp-transport-btn primary" title="Play or pause">▶</button>
            <button id="gmp-to-out" class="gmp-transport-btn" title="Go to out point">▶|</button>
          </div>
          <div id="gmp-thumb-row" class="gmp-thumb-row"></div>
          <div class="gmp-transport">
            <label class="gmp-loop"><input id="gmp-loop" type="checkbox" checked> Loop</label>
            <div class="gmp-range-hint">Drag selection · A/D = 1 frame · Shift+A/D = <span id="gmp-frame-jump-hint">5</span> frames</div>
          </div>
        </div>

        <div class="gmp-settings-card" aria-label="GIF export settings">
          <div class="gmp-settings-title">GIF SETTINGS</div>
          <div class="gmp-settings-list">
            <div class="gmp-setting-row">
              <div class="gmp-setting-copy">
                <span class="gmp-setting-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4.5 16.5a8.5 8.5 0 1 1 15 0"/><path d="M12 12l4-3"/><path d="M5.5 16.5h13"/></svg></span>
                <span><strong>FPS</strong></span>
              </div>
              <div class="gmp-setting-options gmp-switch" data-setting-options="fps" role="radiogroup" aria-label="GIF FPS">
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="fps" data-value="12">12 FPS</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="fps" data-value="15">15 FPS</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="fps" data-value="24">24 FPS</button>
              </div>
            </div>

            <div class="gmp-setting-row">
              <div class="gmp-setting-copy">
                <span class="gmp-setting-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3.5" y="4" width="17" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="M5 18l5-5 3 3 2-2 4 4"/></svg></span>
                <span><strong>IMAGE SIZE</strong></span>
              </div>
              <div class="gmp-setting-options gmp-switch" data-setting-options="size" role="radiogroup" aria-label="GIF image size">
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="size" data-value="720">720p</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="size" data-value="1080">1080p</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="size" data-value="source">Source</button>
              </div>
            </div>

            <div class="gmp-setting-row">
              <div class="gmp-setting-copy">
                <span class="gmp-setting-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3.5L20.5 12 12 20.5 3.5 12 12 3.5Z"/><path d="M8 12h8"/></svg></span>
                <span><strong>QUALITY</strong></span>
              </div>
              <div class="gmp-setting-options gmp-switch" data-setting-options="quality" role="radiogroup" aria-label="GIF quality">
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="quality" data-value="low" title="Lower data rate · up to 96 colors/frame · fastest export">Low</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="quality" data-value="medium" title="Balanced data rate · up to 192 colors/frame · balanced export">Medium</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="quality" data-value="high" title="Highest data rate · up to 256 colors/frame · best color detail">High</button>
              </div>
            </div>

            <div class="gmp-setting-row">
              <div class="gmp-setting-copy">
                <span class="gmp-setting-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3.5 8.5h6l2-2h9a1.5 1.5 0 0 1 1.5 1.5v10a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2v-8a1.5 1.5 0 0 1 1-1.5Z"/><path d="M3.5 9.5h17"/></svg></span>
                <span><strong>SAVE TO</strong></span>
              </div>
              <div class="gmp-setting-options gmp-switch" data-setting-options="destination" role="radiogroup" aria-label="GIF save destination">
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="destination" data-value="files">Files</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="destination" data-value="bank">Image Bank</button>
                <button type="button" class="gmp-switch-control" role="radio" aria-checked="false" data-setting="destination" data-value="both">Bank + Files</button>
              </div>
            </div>
          </div>

          <div class="gmp-hidden-selects" aria-hidden="true">
            <select id="gmp-fps" aria-label="GIF frames per second">
              <option value="8">8 FPS</option><option value="10">10 FPS</option><option value="12">12 FPS</option><option value="15" selected>15 FPS</option><option value="20">20 FPS</option><option value="24">24 FPS</option>
            </select>
            <select id="gmp-size" aria-label="GIF size">
              <option value="720">720p</option><option value="1080">1080p</option><option value="source" selected>Source</option><option value="540">540p</option>
            </select>
            <select id="gmp-quality" aria-label="GIF quality">
              <option value="low">Low</option><option value="medium">Medium</option><option value="high" selected>High</option>
            </select>
            <select id="gmp-destination" aria-label="GIF save destination">
              <option value="files">Files</option><option value="bank">Bank</option><option value="both">Both</option>
            </select>
          </div>
        </div>

        <div class="gmp-save-location-title">SAVE LOCATION</div>
        <div class="gmp-save-location" aria-label="GIF save location">
          <button id="gmp-save-location" class="gmp-save-location-main" type="button" title="Show save folder">
            <span class="gmp-save-location-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8.5h6l2-2h8.5a1.5 1.5 0 0 1 1.5 1.5v10a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2v-8a1.5 1.5 0 0 1 1-1.5Z" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 9.5h17" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg></span>
            <span class="gmp-save-location-copy"><strong id="gmp-save-path">Downloads/CineScan</strong></span>
          </button>
          <button id="gmp-save-change" class="gmp-save-location-change" type="button" title="Choose a different folder inside Downloads">Change</button>
        </div>

        <div class="gmp-summary-strip" aria-label="Current GIF settings">
          <div class="gmp-summary-line">
            <strong id="gmp-summary-fps">15 FPS</strong>
            <span id="gmp-summary-size">Source</span>
            <span id="gmp-summary-quality">High</span>
            <span id="gmp-summary-destination">Files</span>
            <span id="gmp-summary-loop">Loop</span>
            <span id="gmp-summary-duration">0.00s</span>
            <strong id="gmp-estimate" class="gmp-estimate">—</strong>
            <span id="gmp-export-time">— export</span>
          </div>
        </div>

        <button id="gmp-export">Export GIF</button>
      </div>
    </div>
  `;
  (embedHost || document.documentElement).appendChild(root);
  if (embedded) {
    const section = root.closest('.fso-gif-section');
    state.active = !section?.classList.contains('fso-section-collapsed');
  }

  // CineScan 2.98 integration bridge. The playground remains standalone, but when
  // mounted beside/inside CineScan it consumes the same semantic theme tokens and
  // can reuse CineScan target/capture services instead of duplicating them.
  const CS_THEME_VARS = [
    "--cs-theme-background", "--cs-theme-panel", "--cs-theme-control",
    "--cs-theme-control-hover", "--cs-theme-text-strong", "--cs-theme-text",
    "--cs-theme-text-muted", "--cs-theme-icons", "--cs-theme-icon-tile",
    "--cs-theme-accent", "--cs-theme-hyper-accent", "--cs-theme-status-live",
    "--cs-theme-sp-border", "--cs-theme-border",
    "--cs-theme-glass-cast", "--cs-theme-shadow"
  ];
  const CS_THEME_STORAGE_KEY = "cinescan-theme-v1";
  const CS_THEME_ID_TO_VAR = {
    background:"--cs-theme-background", panel:"--cs-theme-panel", control:"--cs-theme-control",
    "control-hover":"--cs-theme-control-hover", "text-strong":"--cs-theme-text-strong",
    text:"--cs-theme-text", "text-muted":"--cs-theme-text-muted", icons:"--cs-theme-icons",
    "icon-tile":"--cs-theme-icon-tile", accent:"--cs-theme-accent",
    "hyper-accent":"--cs-theme-hyper-accent", "status-live":"--cs-theme-status-live",
    "sp-border":"--cs-theme-sp-border", border:"--cs-theme-border",
    "glass-cast":"--cs-theme-glass-cast", shadow:"--cs-theme-shadow"
  };

  function integrationBridge() {
    return window.__cinescanGifMakerBridge && typeof window.__cinescanGifMakerBridge === "object"
      ? window.__cinescanGifMakerBridge : null;
  }

  const OUTPUT_DESTINATION_KEY = 'cinescan-output-destination';

  function currentQuickGifSettings() {
    let hotkey = 'Not set';
    let seconds = Math.max(.5, Math.min(30, Number(localStorage.getItem('fso-quick-gif-seconds') || 3) || 3));
    try {
      const saved = JSON.parse(localStorage.getItem('fso-custom-hotkeys-v1') || '{}');
      if (saved?.['quick-gif']) hotkey = saved['quick-gif'];
    } catch (_) {}
    return { hotkey, seconds };
  }

  function syncQuickGifNote(detail = null) {
    const current = currentQuickGifSettings();
    const hotkey = detail?.quickGif || current.hotkey;
    const seconds = Number(detail?.quickGifSeconds ?? detail?.value ?? current.seconds);
    const keyEl = $('#gmp-quickgif-hotkey'); if (keyEl) keyEl.textContent = hotkey || 'Not set';
    const secEl = $('#gmp-quickgif-seconds'); if (secEl) secEl.textContent = String(Number(Math.max(.5, Math.min(30, seconds || 3)).toFixed(1)));
  }

  function emitCaptureProgress(detail = {}) {
    window.dispatchEvent(new CustomEvent('CINESCAN_GIF_CAPTURE_PROGRESS', { detail }));
  }
  function outputDestination() {
    const value = localStorage.getItem(OUTPUT_DESTINATION_KEY);
    return ['files','bank','both'].includes(value) ? value : 'both';
  }
  function setOutputDestination(value, announce = true) {
    const next = ['files','bank','both'].includes(value) ? value : 'both';
    localStorage.setItem(OUTPUT_DESTINATION_KEY, next);
    const select = $('#gmp-destination');
    if (select && select.value !== next) select.value = next;
    if (announce) window.dispatchEvent(new CustomEvent('CINESCAN_OUTPUT_DESTINATION_CHANGED', { detail:{ value:next } }));
    return next;
  }

  function gifSaveLocationLabel(detail = null) {
    const display = String(detail?.displayPath || '').trim();
    if (display) return display;
    const resolved = String(detail?.path || localStorage.getItem('fso-save-selected-path') || '').trim();
    if (resolved) return resolved;
    const folder = String(localStorage.getItem('fso-screenshot-folder') || 'CineScan').replace(/^\/+|\/+$/g,'').trim() || 'CineScan';
    return `Downloads/${folder}`;
  }
  function syncGifSaveLocation(detail = null) {
    const el = $('#gmp-save-path');
    if (!el) return;
    const label = gifSaveLocationLabel(detail);
    el.textContent = label;
    el.title = label;
  }

  function themeArrayToCss(value) {
    if (!Array.isArray(value) || value.length < 3) return "";
    const r=Math.max(0,Math.min(255,Number(value[0])||0));
    const g=Math.max(0,Math.min(255,Number(value[1])||0));
    const b=Math.max(0,Math.min(255,Number(value[2])||0));
    const a=Math.max(0,Math.min(100,value.length>3?Number(value[3]):100));
    return a >= 100 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${(a/100).toFixed(2)})`;
  }

  function applyStoredCineScanTheme(theme) {
    if (!theme || typeof theme !== "object") return false;
    let changed=false;
    for (const [id, cssVar] of Object.entries(CS_THEME_ID_TO_VAR)) {
      const css=themeArrayToCss(theme[id]);
      if (!css) continue;
      root.style.setProperty(cssVar, css);
      changed=true;
    }
    return changed;
  }

  let observedCineScanThemeRoot = null;
  let cineScanThemeObserver = null;
  function syncThemeFromCineScanHost() {
    const host = integrationBridge()?.getThemeRoot?.() || document.getElementById("fso-root");
    if (!host) return false;
    const style=getComputedStyle(host);
    let changed=false;
    for (const cssVar of CS_THEME_VARS) {
      const value=style.getPropertyValue(cssVar).trim();
      if (!value) continue;
      root.style.setProperty(cssVar,value);
      changed=true;
    }
    if (host !== observedCineScanThemeRoot) {
      cineScanThemeObserver?.disconnect?.();
      observedCineScanThemeRoot=host;
      cineScanThemeObserver=new MutationObserver(() => syncThemeFromCineScanHost());
      cineScanThemeObserver.observe(host,{attributes:true,attributeFilter:["style","class"]});
    }
    return changed;
  }

  try {
    chrome.storage?.local?.get?.(CS_THEME_STORAGE_KEY, result => {
      applyStoredCineScanTheme(result?.[CS_THEME_STORAGE_KEY]);
      syncThemeFromCineScanHost();
    });
    chrome.storage?.onChanged?.addListener?.((changes, area) => {
      if (area !== "local" || !changes?.[CS_THEME_STORAGE_KEY]) return;
      applyStoredCineScanTheme(changes[CS_THEME_STORAGE_KEY].newValue);
      syncThemeFromCineScanHost();
    });
  } catch (_) {}
  const cineScanThemeFoundAtStart = syncThemeFromCineScanHost();
  const cineScanHostWatcher = new MutationObserver(() => {
    if (syncThemeFromCineScanHost()) cineScanHostWatcher.disconnect();
  });
  if (!cineScanThemeFoundAtStart) cineScanHostWatcher.observe(document.documentElement,{childList:true,subtree:true});

  const $ = (sel) => root.querySelector(sel);
  const panel = $('#gmp-panel');
  const previewCanvas = $('#gmp-preview-canvas');
  const previewCtx = previewCanvas.getContext('2d', { willReadFrequently: true });

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
  function fmtTime(s = 0) {
    s = Math.max(0, Number(s) || 0);
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const cs = Math.floor((s - Math.floor(s)) * 100);
    return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}.${String(cs).padStart(2,'0')}`;
  }
  function setStatus(msg = '', cls = '') {
    const el = $('#gmp-status');
    el.textContent = msg;
    el.className = cls;
  }
  function videoLabel(v) {
    if (!v) return 'No video selected';
    const title = document.title?.trim() || 'Current page video';
    return title.length > 62 ? title.slice(0, 59) + '…' : title;
  }
  function videoMeta(v) {
    if (!v) return 'Waiting for an HTML5 video on this page';
    const w = v.videoWidth || Math.round(v.getBoundingClientRect().width) || 0;
    const h = v.videoHeight || Math.round(v.getBoundingClientRect().height) || 0;
    return `video · ${w || '?'} × ${h || '?'} · ${Number(state.sourceFps || 24).toFixed(Number(state.sourceFps)%1 ? 2 : 0)} fps · ${fmtTime(v.duration || 0)}`;
  }

  function previewModeLabel(mode = state.previewMode) {
    if (mode === 'auto') return 'Auto';
    return mode === 'rawtab' ? 'Raw Tab' : mode === 'cleantab' ? 'Clean Tab' : 'Video';
  }

  function autoPreviewMode() {
    const h = location.hostname.toLowerCase();
    // Max/HBO Max behaves best with the rendered-tab path. YouTube and normal
    // HTML5 video sites stay on the direct video path.
    if (h === 'max.com' || h.endsWith('.max.com') || h === 'hbomax.com' || h.endsWith('.hbomax.com')) return 'rawtab';
    return 'video';
  }

  function effectivePreviewMode() {
    const resolved = state.previewMode === 'auto' ? autoPreviewMode() : state.previewMode;
    state.autoPreviewResolved = resolved;
    return resolved;
  }

  function setPreviewMode(mode) {
    if (!['auto','video','rawtab','cleantab'].includes(mode)) mode = 'auto';
    state.previewMode = mode;
    state.previewFrameCache = null;
    state.previewCaptureGeneration += 1;
    state.timelineSamples = [];
    repaintMiniOverview();
    updatePreviewModeButtons();
    updateDebugPanel();
    drawPreview();
    buildThumbs();
    const resolved = effectivePreviewMode();
    setStatus(mode === 'auto' ? `Preview Auto · ${previewModeLabel(resolved)}` : `Preview mode: ${previewModeLabel(mode)}`, 'good');
  }

  function updatePreviewModeButtons() {
    const resolved = effectivePreviewMode();
    const badge = $('#gmp-live-badge');
    if (badge) badge.textContent = 'PREVIEW';
    const warning = $('#gmp-preview-warning');
    if (warning) warning.hidden = resolved !== 'rawtab';
  }

  function updateDebugPanel() {
    // Preview method selection is automatic in the production-facing playground UI.
  }

  function visibleVideoCandidates() {
    return [...document.querySelectorAll('video')]
      .filter(v => {
        const r = v.getBoundingClientRect();
        const cs = getComputedStyle(v);
        return r.width > 120 && r.height > 70 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity || 1) > 0;
      })
      .sort((a,b) => {
        const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
        return (br.width * br.height) - (ar.width * ar.height);
      });
  }

  function selectionSeconds() {
    return Math.max(0, state.outPoint - state.inPoint);
  }

  function setTimelineView(center, span) {
    const duration = Math.max(0.001, state.duration || 0.001);
    // Timeline zoom is independent from the selected GIF duration.
    const minSpan = Math.min(duration, 0.20);
    span = clamp(Number(span) || 6, minSpan, duration);
    center = clamp(Number(center) || 0, 0, duration);
    let start = center - span / 2;
    let end = center + span / 2;
    if (start < 0) { end -= start; start = 0; }
    if (end > duration) { start -= (end - duration); end = duration; }
    start = Math.max(0, start);
    state.viewStart = start;
    state.viewEnd = Math.max(start + Math.min(minSpan, duration), end);
  }

  function fitTimelineToSelection(tight = false) {
    const span = Math.max(0.05, selectionSeconds());
    const padding = tight ? 1.14 : 2.4;
    const desired = Math.max(tight ? 0.5 : 5, span * padding);
    setTimelineView((state.inPoint + state.outPoint) / 2, desired);
  }

  function recenterTimelineOnSelection() {
    if (!state.video || !state.duration) return;
    const selectionSpan = Math.max(frameDuration(), selectionSeconds());
    const currentSpan = Math.max(0.08, state.viewEnd - state.viewStart);
    // Preserve the user's current zoom when possible, but never let the entire
    // GIF selection fall outside the visible timeline.
    const span = Math.min(state.duration, Math.max(currentSpan, selectionSpan * 1.14));
    setTimelineView((state.inPoint + state.outPoint) / 2, span);
    updateUI();
  }

  function setRangeAroundTime(center, rebuild = true) {
    if (!state.video) return;
    const duration = Math.max(0, state.duration || state.video.duration || 0);
    center = clamp(Number(center) || 0, 0, duration || 0);
    state.inPoint = Math.max(0, center - 0.5);
    state.outPoint = duration ? Math.min(duration, center + 2.0) : center + 2.0;
    if (state.outPoint <= state.inPoint) state.outPoint = Math.min(duration || state.inPoint + 0.05, state.inPoint + 0.05);
    state.playhead = clamp(center, state.inPoint, state.outPoint);
    fitTimelineToSelection(false);
    updateUI();
    drawPreview();
    if (rebuild) buildThumbs();
  }

  function setRangeFromCurrentVideo() {
    const v = state.video;
    if (!v) return chooseCurrentVideo();
    stopPreviewPlayback();
    const t = clamp(Number(v.currentTime) || 0, 0, state.duration || 0);
    state.sourceFollowLastTime = t;
    setRangeAroundTime(t, true);
    setStatus(`Range set around current video playhead · ${fmtTime(t)}`, 'good');
  }

  function zoomTimelineAt(clientX, multiplier) {
    if (!state.video || !state.duration) return;
    const bar = $('#gmp-trimbar');
    const r = bar.getBoundingClientRect();
    const ratio = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    const oldSpan = Math.max(0.05, state.viewEnd - state.viewStart);
    const minSpan = Math.min(state.duration, Math.max(0.08, frameDuration() * 4));
    const newSpan = clamp(oldSpan * multiplier, minSpan, state.duration);
    const anchorTime = state.viewStart + ratio * oldSpan;
    let start = anchorTime - ratio * newSpan;
    let end = start + newSpan;
    if (start < 0) { end -= start; start = 0; }
    if (end > state.duration) { start -= (end - state.duration); end = state.duration; }
    state.viewStart = Math.max(0, start);
    state.viewEnd = Math.min(state.duration, Math.max(state.viewStart + minSpan, end));
    keepSelectionVisible();
    updateUI();
    scheduleThumbBuild(90);
  }

  function scheduleThumbBuild(delay = 100) {
    clearTimeout(state.thumbRebuildTimer);
    state.thumbRebuildTimer = setTimeout(() => buildThumbs(), delay);
  }

  function frameDuration() {
    return 1 / Math.max(1, Number(state.sourceFps) || 24);
  }

  function snapTimeToFrame(t) {
    const fd = frameDuration();
    return clamp(Math.round((Number(t) || 0) / fd) * fd, 0, state.duration || 0);
  }

  function stepSourceFrames(frames) {
    if (!state.video) return;
    setPlayhead(snapTimeToFrame(state.playhead + Number(frames || 0) * frameDuration()), true, true);
  }

  function integratedTargetVideo() {
    try {
      const v = integrationBridge()?.getTargetVideo?.();
      return v instanceof HTMLVideoElement ? v : null;
    } catch (_) { return null; }
  }

  function playingVideoCandidate() {
    const integrated = integratedTargetVideo();
    if (integrated && !integrated.paused && !integrated.ended && Number(integrated.readyState || 0) >= 2) return integrated;
    return visibleVideoCandidates().find(v => !v.paused && !v.ended && Number(v.readyState || 0) >= 2) || null;
  }

  async function targetVideo(v, { resetRange = true } = {}) {
    if (!v) return;
    if (state.video === v && !resetRange) return;
    stopPreviewPlayback();
    if (state.dimensionVideo && state.dimensionListener) {
      try { state.dimensionVideo.removeEventListener('resize', state.dimensionListener); } catch (_) {}
      try { state.dimensionVideo.removeEventListener('loadedmetadata', state.dimensionListener); } catch (_) {}
    }
    state.video = v;
    state.dimensionVideo = v;
    state.dimensionListener = () => { if (state.video === v) { updateEstimate(); updateTargetUI(); } };
    try { v.addEventListener('resize', state.dimensionListener, { passive:true }); } catch (_) {}
    try { v.addEventListener('loadedmetadata', state.dimensionListener, { passive:true }); } catch (_) {}
    state.timelineSamples = [];
    repaintMiniOverview();
    state.previewFrameCache = null;
    state.previewCaptureGeneration += 1;
    if (!Number.isFinite(v.duration) || v.duration <= 0) {
      try { await waitForEvent(v, 'loadedmetadata', 2200); } catch (_) {}
    }
    state.duration = Number.isFinite(v.duration) ? v.duration : 0;
    const current = clamp(Number(v.currentTime) || 0, 0, state.duration || 0);
    state.sourceFollowLastTime = current;
    if (resetRange) setRangeAroundTime(current, false);
    else state.playhead = current;
    estimateSourceFps(v);
    updateTargetUI();
    updateUI();
    drawPreview();
    buildThumbs();
    setStatus('');
  }

  async function chooseCurrentVideo() {
    const v = integratedTargetVideo() || playingVideoCandidate() || visibleVideoCandidates()[0] || document.querySelector('video');
    if (!v) {
      state.video = null;
      updateTargetUI();
      setStatus('No HTML5 video found on this page.', 'error');
      return;
    }
    await targetVideo(v, { resetRange: true });
  }

  function estimateSourceFps(v) {
    const token = ++state.fpsSampleToken;
    if (!v?.requestVideoFrameCallback) { state.sourceFps = state.sourceFps || 24; return; }
    let last = null;
    const diffs = [];
    const snapKnown = fps => {
      const known = [23.976,24,25,29.97,30,48,50,59.94,60];
      let best = fps, d = Infinity;
      for (const k of known) { const nd = Math.abs(k-fps); if (nd < d) { d=nd; best=k; } }
      return d < 1.2 ? best : Math.round(fps);
    };
    const sample = (_now, meta) => {
      if (token !== state.fpsSampleToken || state.video !== v) return;
      const mt = Number(meta?.mediaTime);
      if (Number.isFinite(mt) && last != null) {
        const d = mt-last;
        if (d > .005 && d < .2) diffs.push(d);
      }
      last = mt;
      if (diffs.length >= 7) {
        const sorted = diffs.slice().sort((a,b)=>a-b);
        const med = sorted[Math.floor(sorted.length/2)];
        if (med > 0) state.sourceFps = snapKnown(1/med);
        updateTargetUI(); updateUI();
        return;
      }
      try { v.requestVideoFrameCallback(sample); } catch (_) {}
    };
    try { v.requestVideoFrameCallback(sample); } catch (_) {}
  }
  function updateTargetUI() {
    const v = state.video;
    $('#gmp-target-name').textContent = v ? `Target · ${videoLabel(v)}` : 'No video selected';
    $('#gmp-target-meta').textContent = videoMeta(v);
    $('#gmp-target-dot').classList.toggle('live', !!v);
    $('#gmp-empty').style.display = v ? 'none' : 'grid';
    $('#gmp-export').disabled = !v || state.busy;
  }

  function niceScaleStep(rawSeconds) {
    const steps=[1/120,1/60,1/30,.05,.1,.2,.25,.5,1,2,5,10,15,30,60,120,300];
    return steps.find(step => step >= rawSeconds) || steps[steps.length-1];
  }

  function formatScaleElapsed(seconds) {
    if (seconds < 1) return `${Math.round(seconds*1000)}ms`;
    if (seconds < 10) return `${Number(seconds.toFixed(seconds < 2 ? 2 : 1))}s`;
    return `${Math.round(seconds)}s`;
  }

  function renderScaleMarkers(viewStart, viewEnd) {
    const ruler=$('#gmp-scale-ruler');
    const bar=$('#gmp-trimbar');
    if (!ruler || !bar) return;
    ruler.innerHTML='';
    const viewSpan=Math.max(.001,viewEnd-viewStart);
    const selection=Math.max(.001,state.outPoint-state.inPoint);
    const barWidth=Math.max(1,bar.getBoundingClientRect().width || 680);
    const selectedPx=Math.max(1,barWidth*(selection/viewSpan));
    const targetLabels=Math.max(2,Math.floor(selectedPx/62));
    const step=niceScaleStep(selection/targetLabels);
    const minorStep=step/2;
    const maxMarks=Math.min(120,Math.ceil(selection/minorStep)+1);

    for (let i=0, emitted=0; emitted<maxMarks; i++,emitted++) {
      const elapsed=i*minorStep;
      if (elapsed > selection + 1e-6) break;
      const absolute=state.inPoint+elapsed;
      const pct=100*(absolute-viewStart)/viewSpan;
      if (pct < -.5 || pct > 100.5) continue;
      const major=Math.abs((elapsed/step)-Math.round(elapsed/step)) < 1e-5;
      const tick=document.createElement('span');
      tick.className=`gmp-scale-tick${major?' major':''}`;
      tick.style.left=`${pct}%`;
      // Endpoint numbers are rendered separately so they sit directly under
      // the IN/OUT needles instead of being hidden by the handles.
      if (major && elapsed > 1e-6 && elapsed < selection - 1e-6) {
        const label=document.createElement('em');
        label.textContent=formatScaleElapsed(elapsed);
        tick.appendChild(label);
      }
      ruler.appendChild(tick);
    }

    const endpoint = (absolute, text, side) => {
      const pct=100*(absolute-viewStart)/viewSpan;
      if (pct < 0 || pct > 100) return;
      const tick=document.createElement('span');
      tick.className=`gmp-scale-tick major endpoint endpoint-${side}`;
      tick.style.left=`${pct}%`;
      const label=document.createElement('em');
      label.textContent=text;
      tick.appendChild(label);
      ruler.appendChild(tick);
    };
    endpoint(state.inPoint, '0s', 'start');
    endpoint(state.outPoint, formatScaleElapsed(selection), 'end');
  }

  function settingSelect(setting) {
    return setting === 'fps' ? $('#gmp-fps')
      : setting === 'size' ? $('#gmp-size')
      : setting === 'quality' ? $('#gmp-quality')
      : setting === 'destination' ? $('#gmp-destination')
      : null;
  }

  function settingLabel(setting, value) {
    if (setting === 'fps') return `${value} FPS`;
    if (setting === 'size') return value === 'source' ? 'Source' : `${value}p`;
    if (setting === 'quality') return value === 'low' ? 'Low' : value === 'medium' ? 'Medium' : 'High';
    if (setting === 'destination') return value === 'bank' ? 'Image Bank' : value === 'both' ? 'Bank + Files' : 'Files';
    return String(value ?? '');
  }

  function detectedSourceDimensions(v = state.video) {
    const w = Math.max(1, Math.round(Number(v?.videoWidth) || Number(v?.getBoundingClientRect?.().width) || 1280));
    const h = Math.max(1, Math.round(Number(v?.videoHeight) || Number(v?.getBoundingClientRect?.().height) || 720));
    return { w, h };
  }

  function summarySizeLabel(sizeMode) {
    const src = detectedSourceDimensions();
    const selected = sizeMode === 'source' ? 'Source' : `${sizeMode}p`;
    return `${selected} · src ${src.w}×${src.h}`;
  }

  function exportRateKey(quality) {
    return `${isRenderedCaptureSite() ? 'rendered' : 'direct'}-${quality || 'high'}`;
  }

  function learnedExportRate(quality) {
    const key = exportRateKey(quality);
    try {
      const rates = JSON.parse(localStorage.getItem('fso-gif-export-rates-v2') || '{}');
      const stored = rates?.[key];
      const value = Number(typeof stored === 'object' ? stored.rate : stored);
      // JS palette quantization is intentionally CPU-heavy. Never use an
      // implausibly optimistic learned value; doing so was why 1–2 sec GIFs
      // could claim a few seconds when they actually took ~45 sec.
      if (Number.isFinite(value) && value > 30000 && value < 2000000) return value;
    } catch (_) {}
    if (isRenderedCaptureSite()) return quality === 'low' ? 225000 : quality === 'medium' ? 155000 : 95000;
    return quality === 'low' ? 250000 : quality === 'medium' ? 175000 : 115000;
  }

  function rememberExportRate(quality, totalPixels, elapsedSeconds) {
    if (!(totalPixels > 0) || !(elapsedSeconds > .05)) return;
    const measured = totalPixels / elapsedSeconds;
    const key = exportRateKey(quality);
    try {
      const rates = JSON.parse(localStorage.getItem('fso-gif-export-rates-v2') || '{}');
      const stored = rates?.[key];
      const previous = Number(typeof stored === 'object' ? stored.rate : stored);
      const samples = Math.max(0, Number(typeof stored === 'object' ? stored.samples : 0) || 0);
      const blended = Number.isFinite(previous) && previous > 0
        ? previous * .35 + measured * .65
        : measured;
      rates[key] = { rate: Math.max(30000, Math.min(2000000, blended)), samples: samples + 1 };
      localStorage.setItem('fso-gif-export-rates-v2', JSON.stringify(rates));
    } catch (_) {}
  }

  function formatExportTime(seconds, suffix = true) {
    seconds = Math.max(1, Math.round(Number(seconds) || 1));
    let text;
    if (seconds < 60) text = `~${seconds}s`;
    else {
      const m = Math.floor(seconds / 60), s = seconds % 60;
      text = `~${m}m${s ? ` ${s}s` : ''}`;
    }
    return suffix ? `${text} export` : text;
  }

  function currentGifExportPlan() {
    const fps = Number($('#gmp-fps')?.value || 15);
    const seconds = selectionSeconds();
    const frames = Math.max(1, Math.floor(seconds * fps) + 1);
    const quality = $('#gmp-quality')?.value || 'high';
    const sizeMode = $('#gmp-size')?.value || 'source';
    const { w, h } = outputDimensions(state.video, sizeMode);
    const totalPixels = frames * w * h;
    const qualityFactor = quality === 'high' ? 1.16 : quality === 'low' ? 0.52 : 0.82;
    const estimatedBytes = totalPixels * qualityFactor + frames * 900 + 128;
    const estimatedMB = estimatedBytes / 1024 / 1024;
    const estimateText = estimatedMB >= 1024
      ? `~${(estimatedMB / 1024).toFixed(2)} GB`
      : `~${estimatedMB.toFixed(estimatedMB < 10 ? 1 : 0)} MB`;
    const rate = learnedExportRate(quality);
    // A small per-frame tax covers seeking/capture; pixel throughput models the
    // adaptive palette + dithering work that dominates real GIF render time.
    const exportSeconds = 5 + totalPixels / Math.max(30000, rate) + frames * (isRenderedCaptureSite() ? .18 : .12);
    return { fps, seconds, frames, quality, sizeMode, w, h, totalPixels, estimatedBytes, estimatedMB, estimateText, exportSeconds };
  }


  function syncSettingControls() {
    root.querySelectorAll('[data-setting-options]').forEach(group => {
      const controls = [...group.querySelectorAll('[data-setting][data-value]')];
      const select = controls.length ? settingSelect(controls[0].dataset.setting) : null;
      let activeIndex = Math.max(0, controls.findIndex(button => !!select && select.value === button.dataset.value));
      group.style.setProperty('--gmp-switch-count', String(Math.max(1, controls.length)));
      group.style.setProperty('--gmp-switch-index', String(activeIndex));
      group.dataset.activeIndex = String(activeIndex);
      controls.forEach((button, index) => {
        const selected = index === activeIndex;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-checked', selected ? 'true' : 'false');
        button.tabIndex = selected ? 0 : -1;
      });
    });
    const fps = $('#gmp-fps')?.value || '15';
    const size = $('#gmp-size')?.value || 'source';
    const quality = $('#gmp-quality')?.value || 'high';
    const destination = outputDestination();
    const loop = $('#gmp-loop')?.checked !== false;
    const sf = $('#gmp-summary-fps'); if (sf) sf.textContent = settingLabel('fps', fps);
    const ss = $('#gmp-summary-size'); if (ss) ss.textContent = summarySizeLabel(size);
    const sq = $('#gmp-summary-quality'); if (sq) sq.textContent = settingLabel('quality', quality);
    const sd = $('#gmp-summary-destination'); if (sd) sd.textContent = settingLabel('destination', destination);
    const sl = $('#gmp-summary-loop'); if (sl) sl.textContent = loop ? 'Loop' : 'Once';
    const sdur = $('#gmp-summary-duration'); if (sdur) sdur.textContent = `${selectionSeconds().toFixed(2)}s`;
  }

  function applySettingChoice(setting, value) {
    const select = settingSelect(setting);
    if (!select) return;
    if (setting === 'destination') {
      setOutputDestination(value);
    } else {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    syncSettingControls();
    updateEstimate();
  }

  function updateUI() {
    const viewStart = Number.isFinite(state.viewStart) ? state.viewStart : 0;
    const viewEnd = Number.isFinite(state.viewEnd) && state.viewEnd > viewStart ? state.viewEnd : Math.max(viewStart + 0.001, state.duration || 0.001);
    const viewSpan = Math.max(0.001, viewEnd - viewStart);
    const pct = (t) => clamp(100 * (t - viewStart) / viewSpan, 0, 100);
    const inPct = pct(state.inPoint);
    const outPct = pct(state.outPoint);
    const pPct = pct(state.playhead);
    $('#gmp-in').style.left = `${inPct}%`;
    $('#gmp-out').style.left = `${outPct}%`;
    $('#gmp-playhead').style.left = `${pPct}%`;
    $('#gmp-range-fill').style.left = `${inPct}%`;
    $('#gmp-range-fill').style.width = `${Math.max(0, outPct - inPct)}%`;
    renderScaleMarkers(viewStart, viewEnd);
    updateMiniOverviewGeometry();
    $('#gmp-play-label').textContent = fmtTime(state.playhead);
    $('#gmp-length').textContent = `GIF ${selectionSeconds().toFixed(2)} sec`;
    $('#gmp-preview-time').textContent = `${fmtTime(state.playhead)} / ${fmtTime(state.duration)}`;
    $('#gmp-play').textContent = state.playingPreview ? '❚❚' : '▶';
    updateEstimate();
    highlightThumb();
    updatePreviewModeButtons();
    updateDebugPanel();
    syncSettingControls();
  }

  function resizePreviewCanvas() {
    const r = previewCanvas.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(2, Math.round(r.width * dpr));
    const h = Math.max(2, Math.round(r.height * dpr));
    if (previewCanvas.width !== w || previewCanvas.height !== h) {
      previewCanvas.width = w;
      previewCanvas.height = h;
    }
  }

  function drawContain(ctx, source, x, y, w, h) {
    const sw = source.videoWidth || source.naturalWidth || source.width || w;
    const sh = source.videoHeight || source.naturalHeight || source.height || h;
    if (!sw || !sh) return;
    const a = sw / sh;
    let dw = w, dh = h;
    if (dw/dh > a) dw = dh * a; else dh = dw / a;
    const dx = x + (w - dw)/2, dy = y + (h - dh)/2;
    ctx.drawImage(source, dx, dy, dw, dh);
  }

  function drawCover(ctx, source, x, y, w, h) {
    const sw = source.videoWidth || source.naturalWidth || source.width || w;
    const sh = source.videoHeight || source.naturalHeight || source.height || h;
    if (!sw || !sh) return;
    const sourceAspect = sw / sh;
    const targetAspect = w / Math.max(1, h);
    let sx = 0, sy = 0, cropW = sw, cropH = sh;
    if (sourceAspect > targetAspect) {
      cropW = sh * targetAspect;
      sx = (sw - cropW) / 2;
    } else if (sourceAspect < targetAspect) {
      cropH = sw / targetAspect;
      sy = (sh - cropH) / 2;
    }
    ctx.drawImage(source, sx, sy, cropW, cropH, x, y, w, h);
  }

  function isRenderedCaptureSite() {
    const h = location.hostname.toLowerCase();
    return h === 'max.com' || h.endsWith('.max.com') || h === 'hbomax.com' || h.endsWith('.hbomax.com');
  }

  function drawPreview() {
    resizePreviewCanvas();
    previewCtx.fillStyle = '#000';
    previewCtx.fillRect(0,0,previewCanvas.width,previewCanvas.height);
    if (!state.active) return;
    const v = state.video;
    if (!v) return;
    state.previewDrawCount++;

    const previewMode = effectivePreviewMode();
    if (previewMode === 'video') {
      try {
        drawContain(previewCtx, v, 0,0,previewCanvas.width,previewCanvas.height);
        state.lastPreviewMethod = 'video';
      } catch (err) {
        state.lastPreviewError = err?.message || String(err);
      }
      updateDebugPanel();
      return;
    }

    if (state.previewFrameCache) {
      try { drawContain(previewCtx, state.previewFrameCache, 0,0,previewCanvas.width,previewCanvas.height); } catch (_) {}
    } else {
      try { drawContain(previewCtx, v, 0,0,previewCanvas.width,previewCanvas.height); } catch (_) {}
    }

    schedulePreviewCapture(false);
    updateDebugPanel();
  }

  function schedulePreviewCapture(force = false) {
    const previewMode = effectivePreviewMode();
    if (!state.active || !state.video || previewMode === 'video' || state.busy || state.renderedPreviewBusy) return;
    const now = performance.now();
    if (!force && now - state.lastRenderedPreviewAt < 650) return;
    state.lastRenderedPreviewAt = now;
    state.renderedPreviewBusy = true;
    const mode = previewMode;
    const generation = state.previewCaptureGeneration;
    const t0 = performance.now();
    capturePreviewFrame(mode, Math.max(320, previewCanvas.width), Math.max(180, previewCanvas.height))
      .then(canvas => {
        if (!canvas || !state.active || generation !== state.previewCaptureGeneration) return;
        state.previewFrameCache = canvas;
        state.previewCaptureCount++;
        state.lastPreviewMethod = mode;
        state.lastPreviewMs = performance.now() - t0;
        state.lastPreviewError = '';
        const sampleTime = Number(state.video?.currentTime);
        if (Number.isFinite(sampleTime) && sampleTime >= state.inPoint - .001 && sampleTime <= state.outPoint + .001) {
          addTimelineSample(sampleTime, canvas);
          state.timelineCaptureCount++;
          repaintTimelineFromSamples();
        }
        resizePreviewCanvas();
        previewCtx.fillStyle = '#000';
        previewCtx.fillRect(0,0,previewCanvas.width,previewCanvas.height);
        try { drawContain(previewCtx, canvas, 0,0,previewCanvas.width,previewCanvas.height); } catch (_) {}
      })
      .catch(err => {
        state.previewCaptureErrorCount++;
        state.lastPreviewError = err?.message || String(err);
      })
      .finally(() => {
        state.renderedPreviewBusy = false;
        updateDebugPanel();
      });
  }

  async function capturePreviewFrame(mode, w, h) {
    const v = state.video;
    if (!v) return null;
    try {
      const external = integrationBridge()?.capturePreviewFrame;
      if (typeof external === 'function') {
        const supplied = await external({ mode, video:v, width:w, height:h });
        const normalized = await normalizeBridgeFrame(supplied,w,h);
        if (normalized) return normalized;
      }
    } catch (_) {}
    if (mode === 'video') {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently:true }); ctx.fillStyle='#000'; ctx.fillRect(0,0,w,h);
      drawContain(ctx, v, 0,0,w,h);
      return c;
    }
    return captureRenderedCrop(v, w, h, { hideUi: mode === 'cleantab' });
  }

  function waitPaint() { return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); }

  function decodeImage(src) {
    return new Promise((resolve,reject)=>{
      const img=new Image(); img.onload=()=>resolve(img); img.onerror=reject; img.src=src;
    });
  }

  async function captureVisibleTabSerialized() {
    state.captureQueue = state.captureQueue.catch(()=>{}).then(async () => {
      const wait = Math.max(0, 560 - (performance.now() - state.lastTabCaptureAt));
      if (wait) await new Promise(r=>setTimeout(r,wait));
      state.lastTabCaptureAt = performance.now();
      const response = await chrome.runtime.sendMessage({ type:'FSO_CAPTURE_VISIBLE_TAB' });
      if (!response?.dataUrl) throw new Error(response?.error || 'Visible tab capture failed');
      return response.dataUrl;
    });
    return state.captureQueue;
  }

  async function captureRenderedCrop(v, targetW=200, targetH=112, { hideUi = false } = {}) {
    if (!v) return null;
    const rect=v.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) throw new Error('Target video is not visible');
    const previousVisibility=root.style.visibility;
    if (hideUi) {
      document.body.classList.add('gmp-capture-mode','gmp-site-max');
      root.style.visibility='hidden';
      await waitPaint();
    }
    try {
      const dataUrl=await captureVisibleTabSerialized();
      const img=await decodeImage(dataUrl);
      const scaleX=img.naturalWidth/Math.max(1,innerWidth);
      const scaleY=img.naturalHeight/Math.max(1,innerHeight);
      const sx=clamp(Math.round(rect.left*scaleX),0,Math.max(0,img.naturalWidth-1));
      const sy=clamp(Math.round(rect.top*scaleY),0,Math.max(0,img.naturalHeight-1));
      const sw=Math.max(2,Math.min(img.naturalWidth-sx,Math.round(rect.width*scaleX)));
      const sh=Math.max(2,Math.min(img.naturalHeight-sy,Math.round(rect.height*scaleY)));
      const crop=document.createElement('canvas'); crop.width=sw; crop.height=sh;
      crop.getContext('2d').drawImage(img,sx,sy,sw,sh,0,0,sw,sh);
      const out=document.createElement('canvas'); out.width=targetW; out.height=targetH;
      const ctx=out.getContext('2d',{willReadFrequently:true}); ctx.fillStyle='#000'; ctx.fillRect(0,0,targetW,targetH);
      drawContain(ctx,crop,0,0,targetW,targetH);
      return out;
    } finally {
      if (hideUi) {
        root.style.visibility=previousVisibility;
        document.body.classList.remove('gmp-capture-mode','gmp-site-max');
      }
    }
  }

  async function captureVideoFrameCanvas(v, targetW=200, targetH=112, preferRendered=false) {
    if (!v) return null;
    if (!preferRendered && !isRenderedCaptureSite()) {
      const c=document.createElement('canvas'); c.width=targetW; c.height=targetH;
      const ctx=c.getContext('2d',{willReadFrequently:true}); ctx.fillStyle='#000'; ctx.fillRect(0,0,targetW,targetH);
      drawContain(ctx,v,0,0,targetW,targetH);
      return c;
    }
    return captureRenderedCrop(v, targetW, targetH, { hideUi: true });
  }
  function setPlayhead(t, seek = true, redraw = true) {
    if (!state.video) return;
    // The playhead is independent from the GIF selection.
    state.playhead = clamp(t, 0, state.duration || 0);
    if (seek) {
      state.video.pause();
      try { state.video.currentTime = state.playhead; } catch (_) {}
      state.sourceFollowLastTime = state.playhead;
    }
    updateUI();
    if (redraw) setTimeout(drawPreview, 0);
  }

  function previewTrimPoint(t) {
    const v = state.video;
    if (!v) return;
    state.playhead = clamp(t, 0, state.duration || 0);
    state.previewFrameCache = null;
    state.previewCaptureGeneration += 1;
    state.sourceFollowLastTime = state.playhead;
    try {
      v.pause();
      v.currentTime = state.playhead;
    } catch (_) {}
    updateUI();

    // Direct video can repaint immediately; rendered-tab preview gets a short
    // seek settle so the frame shown follows the moving IN/OUT handle.
    const generation = state.previewCaptureGeneration;
    const repaintAtSeekedFrame = () => {
      if (!state.active || generation !== state.previewCaptureGeneration) return;
      drawPreview();
      if (effectivePreviewMode() !== 'video') schedulePreviewCapture(true);
    };
    try { v.addEventListener('seeked', repaintAtSeekedFrame, { once:true }); } catch (_) {}

    if (effectivePreviewMode() === 'video') {
      requestAnimationFrame(repaintAtSeekedFrame);
      clearTimeout(state.trimPreviewTimer);
      state.trimPreviewTimer = window.setTimeout(repaintAtSeekedFrame, 45);
      return;
    }
    clearTimeout(state.trimPreviewTimer);
    state.trimPreviewTimer = window.setTimeout(repaintAtSeekedFrame, 55);
  }

  function requestPreviewVideoPlay(v) {
    if (!v) return;
    state.previewPlayGuardUntil = performance.now() + 350;
    v.play().catch(() => {});
  }

  function releasePreviewPlaybackToSource() {
    if (!state.playingPreview) return;
    state.playingPreview = false;
    cancelAnimationFrame(state.raf);
    state.raf = 0;
    state.sourceFollowLastTime = Number(state.video?.currentTime);
    updateUI();
    drawPreview();
  }

  function startPreviewPlayback() {
    const v = state.video;
    if (!v || state.playingPreview) return;
    recenterTimelineOnSelection();
    state.playingPreview = true;
    state.sourceFollowLastTime = Number(v.currentTime) || state.playhead;
    state.restoreTime ??= v.currentTime;
    state.restorePaused = v.paused;
    // GIF Maker play always starts at IN so the selected loop begins immediately.
    state.playhead = state.inPoint;
    try { v.currentTime = state.inPoint; } catch (_) {}
    requestPreviewVideoPlay(v);
    const loop = () => {
      if (!state.playingPreview) return;
      const now = Number.isFinite(v.currentTime) ? v.currentTime : state.playhead;
      state.playhead = clamp(now, state.inPoint, state.outPoint);
      if (now >= state.outPoint - .02) {
        if ($('#gmp-loop').checked) {
          try { v.currentTime = state.inPoint; } catch (_) {}
          requestPreviewVideoPlay(v);
          state.playhead = state.inPoint;
        } else {
          stopPreviewPlayback();
          state.playhead = state.outPoint;
          try { v.currentTime = state.outPoint; } catch (_) {}
        }
      }
      updateUI();
      drawPreview();
      state.raf = requestAnimationFrame(loop);
    };
    updateUI();
    state.raf = requestAnimationFrame(loop);
  }

  function stopPreviewPlayback() {
    if (!state.playingPreview) return;
    state.playingPreview = false;
    cancelAnimationFrame(state.raf);
    state.raf = 0;
    state.video?.pause();
    state.sourceFollowLastTime = Number(state.video?.currentTime);
    updateUI();
  }

  function togglePreviewPlayback() {
    state.playingPreview ? stopPreviewPlayback() : startPreviewPlayback();
  }

  function trimbarTime(clientX, allowOutside = false) {
    const r = $('#gmp-trimbar').getBoundingClientRect();
    const rawPct = (clientX - r.left) / Math.max(1, r.width);
    const pct = allowOutside ? rawPct : clamp(rawPct, 0, 1);
    const start = Number.isFinite(state.viewStart) ? state.viewStart : 0;
    const end = Number.isFinite(state.viewEnd) && state.viewEnd > start ? state.viewEnd : state.duration;
    return clamp(start + pct * Math.max(0.001, end - start), 0, state.duration || 0);
  }

  function keepDraggedPointVisible(t) {
    const span = Math.max(0.20, state.viewEnd - state.viewStart);
    const margin = span * 0.055;
    let start = state.viewStart;
    let end = state.viewEnd;
    if (t < start + margin) {
      const shift = t - (start + margin);
      start += shift; end += shift;
    } else if (t > end - margin) {
      const shift = t - (end - margin);
      start += shift; end += shift;
    }
    if (start < 0) { end -= start; start = 0; }
    if (end > state.duration) { start -= (end - state.duration); end = state.duration; }
    state.viewStart = Math.max(0, start);
    state.viewEnd = Math.min(state.duration, end);
  }

  function keepSelectionVisible() {
    const selectedSpan = Math.max(frameDuration(), selectionSeconds());
    const viewSpan = Math.max(.08, state.viewEnd-state.viewStart);
    // If the GIF becomes wider than the visible timeline, expand the timeline so
    // IN and OUT remain visible. Do not automatically zoom tighter when it shrinks.
    if (selectedSpan > viewSpan * .88) {
      setTimelineView((state.inPoint + state.outPoint) / 2, Math.min(state.duration, selectedSpan * 1.14));
      return;
    }
    let shift=0;
    const margin=viewSpan*.06;
    if (state.inPoint < state.viewStart+margin) shift=state.inPoint-(state.viewStart+margin);
    else if (state.outPoint > state.viewEnd-margin) shift=state.outPoint-(state.viewEnd-margin);
    if (!shift) return;
    let start=state.viewStart+shift, end=state.viewEnd+shift;
    if (start<0){end-=start;start=0;}
    if (end>state.duration){start-=end-state.duration;end=state.duration;}
    state.viewStart=Math.max(0,start); state.viewEnd=Math.min(state.duration,end);
  }

  function startRangeDrag(e) {
    if (!state.video) return false;
    e.preventDefault(); e.stopPropagation();
    state.dragMode='range';
    state.rangeDrag={
      pointerTime: trimbarTime(e.clientX, true),
      in0: state.inPoint, out0: state.outPoint,
      play0: state.playhead
    };
    $('#gmp-range-fill').classList.add('dragging');
    return true;
  }

  function onDragMove(e) {
    if (!state.dragMode || !state.video || !state.duration) return;
    if (state.dragMode === 'range') {
      const d=state.rangeDrag; if (!d) return;
      const rawDelta=trimbarTime(e.clientX,true)-d.pointerTime;
      const fd=frameDuration();
      let delta=Math.round(rawDelta/fd)*fd;
      delta=clamp(delta,-d.in0,state.duration-d.out0);
      state.inPoint=snapTimeToFrame(d.in0+delta);
      state.outPoint=snapTimeToFrame(d.out0+delta);
      state.playhead=clamp(snapTimeToFrame(d.play0+delta), state.inPoint, state.outPoint);
      const originalLen=d.out0-d.in0;
      if (Math.abs((state.outPoint-state.inPoint)-originalLen) > fd*.51) state.outPoint=clamp(state.inPoint+originalLen,state.inPoint+fd,state.duration);
      keepSelectionVisible();
      updateUI();
      return;
    }
    const isTrimHandle = state.dragMode === 'in' || state.dragMode === 'out';
    const t = trimbarTime(e.clientX, isTrimHandle);
    if (state.dragMode === 'in') {
      state.inPoint = clamp(t, 0, state.outPoint - .01);
      keepDraggedPointVisible(state.inPoint);
      keepSelectionVisible();
      previewTrimPoint(state.inPoint);
      return;
    } else if (state.dragMode === 'out') {
      state.outPoint = clamp(t, state.inPoint + .01, state.duration);
      keepDraggedPointVisible(state.outPoint);
      keepSelectionVisible();
      previewTrimPoint(state.outPoint);
      return;
    } else if (state.dragMode === 'play') {
      state.playhead = clamp(t, 0, state.duration);
    }
    try {
      state.video.pause();
      if (state.dragMode === 'play') state.video.currentTime = state.playhead;
    } catch (_) {}
    updateUI();
    if (state.dragMode === 'play') setTimeout(drawPreview, 0);
  }
  function waitForEvent(target, event, timeout = 3000) {
    return new Promise((resolve, reject) => {
      let timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, timeout);
      const done = () => { cleanup(); resolve(); };
      const cleanup = () => { clearTimeout(timer); target.removeEventListener(event, done); };
      target.addEventListener(event, done, { once: true });
    });
  }

  async function seekTo(v, t) {
    t = clamp(t, 0, Number.isFinite(v.duration) ? v.duration : t);
    if (Math.abs((v.currentTime || 0) - t) < .003) return;
    return new Promise((resolve) => {
      let settled = false;
      const done = () => { if (settled) return; settled = true; clearTimeout(timer); v.removeEventListener('seeked', done); resolve(); };
      const timer = setTimeout(done, 1200);
      v.addEventListener('seeked', done, { once: true });
      try { v.currentTime = t; } catch (_) { done(); }
    });
  }

  function timelineAspect() {
    const v = state.video;
    const w = v?.videoWidth || Math.round(v?.getBoundingClientRect?.().width || 16) || 16;
    const h = v?.videoHeight || Math.round(v?.getBoundingClientRect?.().height || 9) || 9;
    return Math.max(.25, Math.min(4, w / Math.max(1, h)));
  }

  function cloneCanvas(source, w = 240, h = 135) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.fillStyle='#000'; ctx.fillRect(0,0,w,h);
    try { drawContain(ctx, source, 0,0,w,h); } catch (_) {}
    return c;
  }

  function addTimelineSample(time, source) {
    if (!Number.isFinite(time) || !source) return;
    const aspect = timelineAspect();
    const w = 240, h = Math.max(60, Math.round(w / aspect));
    const canvas = cloneCanvas(source, w, h);
    // Replace a nearby sample instead of letting a long playback create a huge
    // cache. The compact overview only needs broad visual landmarks.
    const near = state.timelineSamples.findIndex(sample => Math.abs(sample.time - time) < 0.35);
    if (near >= 0) state.timelineSamples[near] = { time, canvas };
    else state.timelineSamples.push({ time, canvas });
    state.timelineSamples.sort((a,b) => a.time - b.time);
    if (state.timelineSamples.length > 80) state.timelineSamples.splice(0, state.timelineSamples.length - 80);
    repaintMiniOverview();
  }

  function repaintMiniOverview() {
    const wrap = $('#gmp-mini-overview');
    const canvas = $('#gmp-mini-overview-canvas');
    if (!wrap || !canvas) return;
    const rect = wrap.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(2, Math.round(rect.width * dpr));
    const h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle = '#05070b'; ctx.fillRect(0,0,w,h);
    if (!state.duration || !state.timelineSamples.length) return;
    const samples = state.timelineSamples.slice().sort((a,b)=>a.time-b.time);
    const minCell = Math.max(4*dpr, Math.round(w/48));
    for (let i=0;i<samples.length;i++) {
      const sample = samples[i];
      const center = clamp(sample.time / state.duration, 0, 1) * w;
      const prevT = i ? samples[i-1].time : sample.time;
      const nextT = i < samples.length-1 ? samples[i+1].time : sample.time;
      const leftMid = i ? ((prevT + sample.time) * .5 / state.duration) * w : center - minCell*.5;
      const rightMid = i < samples.length-1 ? ((sample.time + nextT) * .5 / state.duration) * w : center + minCell*.5;
      const x = Math.max(0, Math.min(center-minCell*.5, leftMid));
      const right = Math.min(w, Math.max(center+minCell*.5, rightMid));
      const dw = Math.max(minCell, right-x);
      try { drawCover(ctx, sample.canvas, x, 0, Math.min(dw, w-x), h); } catch (_) {}
    }
  }

  function updateMiniOverviewGeometry() {
    const duration = Math.max(.001, state.duration || .001);
    const pct = t => clamp(100 * (Number(t)||0) / duration, 0, 100);
    const view = $('#gmp-mini-overview-view');
    const selection = $('#gmp-mini-overview-selection');
    const playhead = $('#gmp-mini-overview-playhead');
    if (view) {
      const left = pct(state.viewStart), right = pct(state.viewEnd);
      view.style.left = `${left}%`; view.style.width = `${Math.max(.35,right-left)}%`;
    }
    if (selection) {
      const left = pct(state.inPoint), right = pct(state.outPoint);
      selection.style.left = `${left}%`; selection.style.width = `${Math.max(.35,right-left)}%`;
    }
    if (playhead) playhead.style.left = `${pct(state.playhead)}%`;
  }

  function nearestTimelineSample(time) {
    let best = null, d = Infinity;
    for (const sample of state.timelineSamples) {
      if (sample.time < state.inPoint - .001 || sample.time > state.outPoint + .001) continue;
      const nd = Math.abs(sample.time - time);
      if (nd < d) { d = nd; best = sample; }
    }
    return best;
  }

  function repaintTimelineFromSamples() {
    const mode = effectivePreviewMode();
    for (const item of state.thumbs) {
      const ctx = item.canvas?.getContext('2d');
      if (!ctx) continue;
      let source = nearestTimelineSample(item.t)?.canvas || null;
      if (!source && mode === 'video') source = state.video;
      if (!source && state.previewFrameCache) source = state.previewFrameCache;
      if (!source) continue;
      ctx.fillStyle='#000'; ctx.fillRect(0,0,item.canvas.width,item.canvas.height);
      try { drawCover(ctx, source, 0,0,item.canvas.width,item.canvas.height); } catch (_) {}
    }
  }

  async function buildThumbs() {
    if (!state.thumbnailTimelineEnabled) {
      state.thumbToken += 1;
      state.thumbs = [];
      const hiddenRow = $('#gmp-thumb-row');
      if (hiddenRow) hiddenRow.innerHTML = '';
      return;
    }
    if (!state.active) return;
    const v = state.video;
    if (!v || !state.duration) return;
    const token = ++state.thumbToken;
    const row = $('#gmp-thumb-row');
    row.innerHTML = '';

    // The filmstrip represents ONLY IN → OUT. As the GIF gets longer, add
    // more fixed-size thumbnails instead of stretching the same few cells.
    const aspect = timelineAspect();
    const start = clamp(state.inPoint, 0, state.duration);
    const end = clamp(state.outPoint, start, state.duration);
    const span = Math.max(.001, end - start);
    const thumbInterval = .5; // roughly one visual sample every half second
    const count = clamp(Math.ceil(span / thumbInterval) + 1, 5, 60);
    row.style.display = 'flex';
    row.style.gridTemplateColumns = '';
    row.style.setProperty('--gmp-thumb-aspect', String(aspect));
    row.style.setProperty('--gmp-thumb-count', String(count));
    const thumbs = [];

    for (let i = 0; i < count; i++) {
      if (token !== state.thumbToken) return;
      const t = start + span * (i / Math.max(1, count - 1));
      const btn = document.createElement('button');
      btn.className = 'gmp-thumb';
      btn.dataset.time = String(t);
      btn.style.flex = `0 0 ${Math.max(92, Math.min(132, Math.round(82 * aspect)))}px`;
      const c = document.createElement('canvas');
      c.width = 240; c.height = Math.max(60, Math.round(240 / aspect));
      c.className = 'gmp-thumb-canvas';
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0,0,c.width,c.height);
      const time = document.createElement('span');
      time.className = 'gmp-thumb-time';
      time.textContent = fmtTime(t);
      btn.append(c,time);
      btn.addEventListener('click', () => setPlayhead(t,true,true));
      row.appendChild(btn);
      thumbs.push({ t, canvas:c });
    }
    state.thumbs = thumbs;
    repaintTimelineFromSamples();
    highlightThumb();

    const mode = effectivePreviewMode();
    if (mode === 'video') {
      if (!state.timelineSamples.length) addTimelineSample(v.currentTime || state.playhead, v);
      repaintTimelineFromSamples();
    } else if (!state.timelineSamples.length) {
      // Seed the entire strip with one current raw/clean preview so it never opens
      // as a row of black cells. It refines as actual samples arrive.
      captureTimelineSample(true);
    }
  }

  function retimeTimelineThumbsToSelection() {
    if (!state.thumbs.length) return;
    const start = clamp(state.inPoint, 0, state.duration);
    const end = clamp(state.outPoint, start, state.duration);
    const span = Math.max(.001, end - start);
    const count = state.thumbs.length;
    state.thumbs.forEach((item, i) => {
      const t = start + span * (i / Math.max(1, count - 1));
      item.t = t;
      const btn = item.canvas?.closest?.('.gmp-thumb');
      if (btn) {
        btn.dataset.time = String(t);
        const label = btn.querySelector('.gmp-thumb-time');
        if (label) label.textContent = fmtTime(t);
      }
    });
    repaintTimelineFromSamples();
    highlightThumb();
  }

  function moveGifWindowWithSource(currentTime) {
    if (!state.video || state.playingPreview || state.video.paused || state.busy || state.dragMode) {
      state.sourceFollowLastTime = Number.isFinite(currentTime) ? currentTime : state.sourceFollowLastTime;
      return;
    }
    if (!Number.isFinite(currentTime)) return;
    if (!Number.isFinite(state.sourceFollowLastTime)) {
      state.sourceFollowLastTime = currentTime;
      return;
    }
    let delta = currentTime - state.sourceFollowLastTime;
    state.sourceFollowLastTime = currentTime;
    if (Math.abs(delta) < .0001) return;

    const len = selectionSeconds();
    let nextIn = state.inPoint + delta;
    let nextOut = state.outPoint + delta;
    if (nextIn < 0) { nextOut -= nextIn; nextIn = 0; }
    if (nextOut > state.duration) { const over = nextOut - state.duration; nextIn -= over; nextOut = state.duration; }
    nextIn = Math.max(0, nextIn);
    nextOut = Math.min(state.duration, Math.max(nextIn + Math.min(frameDuration(), len), nextOut));
    state.inPoint = nextIn;
    state.outPoint = nextOut;
    state.playhead = clamp(currentTime, 0, state.duration);

    const viewSpan = Math.max(.08, state.viewEnd - state.viewStart);
    setTimelineView((state.inPoint + state.outPoint) / 2, Math.max(viewSpan, selectionSeconds() * 1.14));

    const now = performance.now();
    if (now - state.lastTimelineRetimestampAt > 120) {
      state.lastTimelineRetimestampAt = now;
      retimeTimelineThumbsToSelection();
    }
  }

  async function captureTimelineSample(force = false) {
    const v = state.video;
    if (!state.active || !v || state.busy || state.timelineCaptureBusy) return;
    const t = Number(v.currentTime);
    if (!Number.isFinite(t)) return;
    const mode = effectivePreviewMode();
    const now = performance.now();
    const minGap = state.thumbnailTimelineEnabled ? (mode === 'video' ? 180 : 620) : 650;
    if (!force && now - state.lastTimelineCaptureAt < minGap) return;
    state.lastTimelineCaptureAt = now;
    state.timelineCaptureBusy = true;
    try {
      let frame = null;
      // The tiny overview should be almost free: reuse what CineScan is already
      // drawing whenever possible. Only the optional full thumbnail timeline may
      // request an extra rendered capture.
      if (previewCanvas.width > 2 && previewCanvas.height > 2) frame = previewCanvas;
      if (!frame && mode === 'video') frame = v;
      if (!frame && state.previewFrameCache && performance.now() - state.lastRenderedPreviewAt < 1100) frame = state.previewFrameCache;
      if (!frame && state.thumbnailTimelineEnabled) {
        frame = await capturePreviewFrame(mode, 240, Math.max(60, Math.round(240 / timelineAspect())));
      }
      if (!frame) return;
      addTimelineSample(t, frame);
      state.timelineCaptureCount++;
      if (state.thumbnailTimelineEnabled) repaintTimelineFromSamples();
    } catch (err) {
      state.lastPreviewError = err?.message || String(err);
    } finally {
      state.timelineCaptureBusy = false;
      updateDebugPanel();
    }
  }

  function paintNaturalTimelineFrame() {
    const v = state.video;
    if (!v || !state.thumbs.length || state.busy || state.dragMode) return;
    const t = Number(v.currentTime);
    if (!Number.isFinite(t) || t < state.inPoint || t > state.outPoint) return;
    captureTimelineSample(false);
  }

  function highlightThumb() {
    const buttons = [...root.querySelectorAll('.gmp-thumb')];
    let best = null, bestD = Infinity;
    buttons.forEach(b => {
      b.classList.remove('active');
      const t = Number(b.dataset.time);
      if (!Number.isFinite(t)) return;
      const d = Math.abs(t - state.playhead);
      if (d < bestD) { bestD = d; best = b; }
    });
    best?.classList.add('active');
  }

  function updateEstimate() {
    const plan = currentGifExportPlan();
    const { fps, seconds, w, h, estimateText, exportSeconds } = plan;
    const pixelRate = w * h * fps;
    const highDataRate = pixelRate >= 12000000;
    const warning = seconds > 5 && highDataRate;

    $('#gmp-estimate').textContent = estimateText;
    const timeEl = $('#gmp-export-time'); if (timeEl) timeEl.textContent = formatExportTime(exportSeconds);
    $('#gmp-estimate').classList.toggle('warning', warning);
    $('#gmp-estimate').parentElement?.classList.toggle('warning', warning);
    $('#gmp-length').classList.toggle('warning', warning);
    syncSettingControls();
  }


  function outputDimensions(v, sizeMode) {
    const { w: srcW, h: srcH } = detectedSourceDimensions(v);
    const aspect = srcW / Math.max(1, srcH);
    if (sizeMode === 'source') return { w: srcW, h: srcH };
    const target = Math.max(1, Number(sizeMode) || 720);
    // 720p / 1080p are explicit output modes. They are allowed to scale up or
    // down so the selector always changes the encoded dimensions and estimate.
    const scale = aspect >= 1 ? target / srcH : target / srcW;
    return { w: Math.max(2, Math.round(srcW * scale)), h: Math.max(2, Math.round(srcH * scale)) };
  }


  async function normalizeBridgeFrame(value,w,h) {
    if (!value) return null;
    if (value instanceof HTMLCanvasElement) return value;
    const isBitmap = typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap;
    if (value instanceof HTMLImageElement || isBitmap) {
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const ctx=c.getContext('2d',{willReadFrequently:true}); ctx.fillStyle='#000'; ctx.fillRect(0,0,w,h);
      drawContain(ctx,value,0,0,w,h);
      return c;
    }
    const dataUrl = typeof value === 'string' ? value : value?.dataUrl;
    if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
      const img=await decodeImage(dataUrl);
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      const ctx=c.getContext('2d',{willReadFrequently:true}); ctx.fillStyle='#000'; ctx.fillRect(0,0,w,h);
      drawContain(ctx,img,0,0,w,h);
      return c;
    }
    return null;
  }

  async function captureCleanExportFrame(v, w, h) {
    // During a GIF batch on protected/rendered players, CineScan has already
    // removed its MP/chrome once. Reuse that clean state rather than hiding UI
    // and repainting the page for every frame.
    try {
      const fast = integrationBridge()?.captureGifFrameFast;
      if (typeof fast === 'function' && isRenderedCaptureSite()) {
        const supplied = await fast({ video:v, time:v?.currentTime || state.playhead, width:w, height:h });
        const normalized = await normalizeBridgeFrame(supplied,w,h);
        if (normalized) return normalized;
      }
    } catch (_) {}

    // Fast path: normal readable HTML5 video. Validate one pixel so a tainted
    // cross-origin canvas falls through instead of failing later during encode.
    if (!isRenderedCaptureSite()) {
      const c = document.createElement('canvas'); c.width=w; c.height=h;
      const ctx = c.getContext('2d',{willReadFrequently:true});
      ctx.fillStyle='#000'; ctx.fillRect(0,0,w,h);
      try {
        drawContain(ctx,v,0,0,w,h);
        ctx.getImageData(0,0,1,1);
        return c;
      } catch (_) {}
    }

    // Protected/rendered players reuse CineScan's clean visible-tab capture.
    try {
      const external = integrationBridge()?.captureCleanFrame;
      if (typeof external === 'function') {
        const supplied = await external({ video:v, time:v?.currentTime || state.playhead, width:w, height:h });
        const normalized = await normalizeBridgeFrame(supplied,w,h);
        if (normalized) return normalized;
      }
    } catch (_) {}

    return captureRenderedCrop(v, w, h, { hideUi: true });
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read GIF data'));
      reader.readAsDataURL(blob);
    });
  }

  function gifBankTimeLabel(seconds) {
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const secs = value % 60;
    return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
  }

  async function saveGifToImageBank(blob, width, height) {
    if (!(blob instanceof Blob) || !blob.size) return false;
    try {
      const v = state.video;
      const dataUrl = await blobToDataUrl(blob);
      const pageKey = `${location.origin}${location.pathname}${location.search}`;
      const createdAt = Date.now();
      const title = (document.title || 'CineScan GIF').replace(/^\(\d+\)\s*/, '').trim() || 'CineScan GIF';
      const frame = {
        id: `${pageKey}|gif|${Math.round(state.inPoint * 1000)}-${Math.round(state.outPoint * 1000)}|${createdAt}`,
        pageKey,
        pageUrl: location.href,
        sourceLabel: `${location.hostname.replace(/^www\./, '')} · ${title}`,
        title,
        showTitle: '', episodeTitle: '', seasonName: '', episodeNumber: '', seasonNumber: '',
        time: state.inPoint,
        wholeSecond: Math.round(state.inPoint),
        timeLabel: gifBankTimeLabel(state.inPoint),
        width, height,
        sourceWidth: Number(v?.videoWidth) || width,
        sourceHeight: Number(v?.videoHeight) || height,
        captureFileBytes: blob.size,
        createdAt,
        mimeType: 'image/gif',
        captureMethod: 'gif-maker',
        manualScreenshot: true,
        generatedGif: true,
        timelineCapture: false,
        gifInPoint: state.inPoint,
        gifOutPoint: state.outPoint,
        dataUrl
      };
      const response = await chrome.runtime.sendMessage({ type:'CSCT_IMAGE_BANK_PUT_FRAME', frame });
      if (response?.ok === false) throw new Error(response.error || 'Image Bank save failed');
      return true;
    } catch (error) {
      console.warn('[CineScan] GIF Image Bank save failed:', error?.message || error);
      return false;
    }
  }

  function canDirectReadVideo(v) {
    if (!v || isRenderedCaptureSite()) return false;
    try {
      const probe = document.createElement('canvas');
      probe.width = 2; probe.height = 2;
      const pctx = probe.getContext('2d', { willReadFrequently:true });
      pctx.drawImage(v, 0, 0, 2, 2);
      pctx.getImageData(0, 0, 1, 1);
      return true;
    } catch (_) {
      return false;
    }
  }

  function makeGifSourceChangedError(message = 'The source video changed during GIF capture.') {
    const error = new Error(message);
    error.code = 'CINESCAN_GIF_SOURCE_CHANGED';
    return error;
  }

  function createGifCaptureMediaLock(v, initialTime = 0) {
    const sourceAtStart = String(v?.currentSrc || v?.src || '');
    const durationAtStart = Number(v?.duration);
    const widthAtStart = Number(v?.videoWidth || 0);
    const heightAtStart = Number(v?.videoHeight || 0);
    const hrefAtStart = location.href;
    const originalAutoplay = Boolean(v?.autoplay);
    const originalLoop = Boolean(v?.loop);
    let expectedTime = Number(initialTime) || 0;
    let active = true;
    let changed = false;

    const sourceChanged = () => {
      if (!v || !v.isConnected) return true;
      const srcNow = String(v.currentSrc || v.src || '');
      if (sourceAtStart && srcNow && srcNow !== sourceAtStart) return true;
      const durationNow = Number(v.duration);
      if (Number.isFinite(durationAtStart) && Number.isFinite(durationNow) && Math.abs(durationNow - durationAtStart) > 0.35) return true;
      // YouTube and similar SPA players can swap the underlying media while
      // reusing the same <video>. A route change during capture is therefore
      // treated as a source change instead of silently recording the next item.
      if (/youtube\.com|youtu\.be/i.test(location.hostname) && location.href !== hrefAtStart) return true;
      return false;
    };

    const hold = () => {
      if (!active || !v) return;
      if (sourceChanged()) { changed = true; return; }
      try { if (!v.paused) v.pause(); } catch (_) {}
      try {
        const now = Number(v.currentTime);
        if (Number.isFinite(expectedTime) && Number.isFinite(now) && Math.abs(now - expectedTime) > 0.18) v.currentTime = expectedTime;
      } catch (_) {}
    };

    const observeSource = () => {
      if (!active) return;
      if (sourceChanged()) changed = true;
      hold();
    };

    const events = ['play','playing','ended','loadstart','emptied','loadedmetadata','durationchange'];
    events.forEach(name => { try { v.addEventListener(name, observeSource, true); } catch (_) {} });
    try { v.autoplay = false; } catch (_) {}
    // Native looping is a second guard against a site's autoplay/next-video
    // behavior if it tries to restart playback during a long protected capture.
    try { v.loop = true; } catch (_) {}
    hold();

    return {
      setExpectedTime(t) { expectedTime = Number(t) || 0; hold(); },
      hold,
      assertStable() {
        if (changed || sourceChanged()) {
          changed = true;
          throw makeGifSourceChangedError();
        }
      },
      isStable() { return !(changed || sourceChanged()); },
      release() {
        active = false;
        events.forEach(name => { try { v.removeEventListener(name, observeSource, true); } catch (_) {} });
        try { v.autoplay = originalAutoplay; } catch (_) {}
        try { v.loop = originalLoop; } catch (_) {}
      },
      sourceAtStart,
      durationAtStart,
      widthAtStart,
      heightAtStart
    };
  }

  const GIF_PREFLIGHT_DISMISS_KEY = 'fso-gif-preflight-dismissed-v1';

  async function gifPreflightDismissed() {
    try {
      const result = await chrome.storage?.local?.get?.(GIF_PREFLIGHT_DISMISS_KEY);
      if (result?.[GIF_PREFLIGHT_DISMISS_KEY] === true || result?.[GIF_PREFLIGHT_DISMISS_KEY] === '1') return true;
    } catch (_) {}
    try { return localStorage.getItem(GIF_PREFLIGHT_DISMISS_KEY) === '1'; } catch (_) { return false; }
  }

  async function showGifCapturePreflight({ mode = 'regular', plan } = {}) {
    if (await gifPreflightDismissed()) return true;
    return new Promise(resolve => {
      document.querySelectorAll('.gmp-capture-preflight').forEach(node => node.remove());
      const overlay = document.createElement('div');
      overlay.className = 'gmp-capture-preflight';
      const quick = mode === 'quick';
      overlay.innerHTML = `
        <div class="gmp-capture-preflight-dialog" role="alertdialog" aria-modal="true" aria-labelledby="gmp-preflight-title">
          <div class="gmp-capture-preflight-kicker">${quick ? 'QUICK GIF' : 'GIF EXPORT'}</div>
          <div id="gmp-preflight-title" class="gmp-capture-preflight-title">Ready to capture?</div>
          <div class="gmp-capture-preflight-stats">
            <div><span>GIF length</span><strong>${plan.seconds.toFixed(plan.seconds < 10 ? 2 : 1)}s</strong></div>
            <div><span>Output</span><strong>${plan.w}×${plan.h}</strong></div>
            <div><span>Estimated size</span><strong>${plan.estimateText}</strong></div>
            <div><span>Estimated render</span><strong>${formatExportTime(plan.exportSeconds, false)}</strong></div>
          </div>
          <div class="gmp-capture-preflight-note"><strong>CineScan will temporarily disappear.</strong><span>The source video pauses while frames are captured and the UI returns when the GIF is finished or cancelled.</span></div>
          <label class="gmp-capture-preflight-dismiss"><input type="checkbox"><span>Don’t show this message again</span></label>
          <div class="gmp-capture-preflight-actions"><button type="button" class="gmp-preflight-cancel">Cancel</button><button type="button" class="gmp-preflight-confirm">Capture GIF</button></div>
          <div class="gmp-capture-preflight-foot">Render time learns from completed exports on this device and becomes more accurate over time.</div>
        </div>`;
      document.documentElement.appendChild(overlay);
      try {
        const computed = getComputedStyle(root);
        ['--gmp-bg','--gmp-panel','--gmp-control-hover','--gmp-border','--gmp-sp-border','--gmp-text','--gmp-text-strong','--gmp-muted','--gmp-accent','--gmp-hyper-accent'].forEach(name => {
          const value = computed.getPropertyValue(name);
          if (value) overlay.style.setProperty(name, value.trim());
        });
        overlay.style.setProperty('--gmp-control', computed.getPropertyValue('--gmp-panel-2').trim() || '#1b1e27');
      } catch (_) {}
      const cancel = overlay.querySelector('.gmp-preflight-cancel');
      const confirm = overlay.querySelector('.gmp-preflight-confirm');
      const checkbox = overlay.querySelector('input[type="checkbox"]');
      let done = false;
      const finish = value => {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        if (value && checkbox?.checked) {
          try { localStorage.setItem(GIF_PREFLIGHT_DISMISS_KEY, '1'); } catch (_) {}
          try { chrome.storage?.local?.set?.({ [GIF_PREFLIGHT_DISMISS_KEY]: true }); } catch (_) {}
        }
        overlay.remove();
        resolve(value);
      };
      const onKey = event => { if (event.key === 'Escape') { event.preventDefault(); finish(false); } };
      document.addEventListener('keydown', onKey, true);
      overlay.addEventListener('click', event => { if (event.target === overlay) finish(false); });
      cancel.addEventListener('click', () => finish(false));
      confirm.addEventListener('click', () => finish(true));
      requestAnimationFrame(() => confirm.focus());
    });
  }

  function requestCancelCapture() {
    if (!state.busy) return false;
    state.cancelRequested = true;
    setStatus('Cancelling GIF…');
    return true;
  }

  function throwIfCaptureCancelled() {
    if (!state.cancelRequested) return;
    const error = new Error('CINESCAN_GIF_CANCELLED');
    error.cinescanCancelled = true;
    throw error;
  }

  async function exportGif({ mode = 'regular' } = {}) {
    const v = state.video;
    if (!v || state.busy) return;

    // Freeze the exact source and playhead BEFORE the confirmation dialog opens.
    // This is especially important on YouTube, where the hidden player can keep
    // running under CineScan's dialog and even advance to the next video.
    const wasPaused = v.paused;
    const restoreTime = Number(v.currentTime) || 0;
    const captureIn = Number(state.inPoint) || 0;
    const captureOut = Number(state.outPoint) || captureIn;
    try { v.pause(); } catch (_) {}
    state.sourceFollowLastTime = Number(v.currentTime) || restoreTime;

    const plan = currentGifExportPlan();
    const { fps, seconds, frames: frameCount, quality, sizeMode, w, h, totalPixels: workPixels } = plan;
    if (seconds <= .03) {
      if (!wasPaused) v.play().catch(() => {});
      return setStatus('Select a longer range first.', 'error');
    }

    const proceed = await showGifCapturePreflight({ mode, plan });
    if (!proceed) {
      try { await seekTo(v, restoreTime); } catch (_) {}
      if (!wasPaused) v.play().catch(() => {});
      return;
    }

    // Do not allow a delayed site play/autoplay event to move the range between
    // confirmation and the first frame.
    try { v.pause(); } catch (_) {}
    state.inPoint = captureIn;
    state.outPoint = captureOut;
    state.playhead = captureIn;

    state.busy = true;
    state.cancelRequested = false;
    emitCaptureProgress({ active:true, mode, stage:'capture' });
    setStatus('Preparing GIF…');
    updateTargetUI();
    $('#gmp-export').disabled = true;
    $('#gmp-export').textContent = 'Preparing…';
    stopPreviewPlayback();

    const mediaLock = createGifCaptureMediaLock(v, captureIn);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const delay = Math.max(1, Math.round(100 / fps));
    const chunks = [createGifHeader(w, h)];
    const captureStartedAt = performance.now();
    // Probe once. If the video is canvas-readable, capture directly into the
    // reusable encoder canvas instead of allocating/copying another canvas for
    // every frame. Protected/rendered players continue through the clean-capture path.
    const directVideoCapture = canDirectReadVideo(v);
    const bridge = integrationBridge();
    let batchCaptureStarted = false;
    let sourceStayedStable = true;

    try {
      mediaLock.assertStable();
      if (typeof bridge?.beginGifCaptureSession === 'function') {
        await bridge.beginGifCaptureSession(v);
        batchCaptureStarted = true;
      }
      for (let i = 0; i < frameCount; i++) {
        throwIfCaptureCancelled();
        const t = Math.min(captureOut, captureIn + i / fps);
        mediaLock.setExpectedTime(t);
        mediaLock.assertStable();
        try { v.pause(); } catch (_) {}
        await seekTo(v, t);
        try { v.pause(); } catch (_) {}
        mediaLock.setExpectedTime(t);
        mediaLock.assertStable();
        throwIfCaptureCancelled();
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);
        if (directVideoCapture) {
          drawContain(ctx, v, 0, 0, w, h);
        } else {
          // The batch bridge keeps the page in clean-capture mode for the whole
          // export. Only the legacy fallback needs an extra paint after seeking.
          if (typeof bridge?.captureGifFrameFast !== 'function') await new Promise(r => requestAnimationFrame(r));
          throwIfCaptureCancelled();
          const cleanFrame = await captureCleanExportFrame(v, w, h);
          mediaLock.assertStable();
          throwIfCaptureCancelled();
          if (!cleanFrame) throw new Error('Clean frame capture failed');
          ctx.drawImage(cleanFrame,0,0,w,h);
        }
        const rgba = ctx.getImageData(0, 0, w, h).data;
        chunks.push(encodeAdaptiveGifFrame(rgba, w, h, delay, quality));
        throwIfCaptureCancelled();
      }
      throwIfCaptureCancelled();
      mediaLock.assertStable();
      rememberExportRate(quality, workPixels, Math.max(.05, (performance.now() - captureStartedAt) / 1000));
      chunks.push(new Uint8Array([0x3B]));
      const blob = new Blob(chunks, { type: 'image/gif' });
      const destination = outputDestination();
      const saveFiles = destination === 'files' || destination === 'both';
      const saveBank = destination === 'bank' || destination === 'both';
      let downloaded = !saveFiles;
      let bankSaved = !saveBank;
      let url = null;

      if (saveFiles) {
        url = URL.createObjectURL(blob);
        const title = (document.title || 'CineScan GIF').replace(/[\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'CineScan GIF';
        const rawFolder = String(localStorage.getItem('fso-screenshot-folder') || 'CineScan')
          .replace(/[\:*?"<>|]+/g, '-')
          .replace(/^\/+|\/+$/g, '')
          .replace(/\.{2,}/g, '.')
          .trim() || 'CineScan';
        const baseFilename = `${title} ${fmtTime(captureIn).replace(':','-')} to ${fmtTime(captureOut).replace(':','-')}.gif`;
        const filename = rawFolder ? `${rawFolder}/${baseFilename}` : baseFilename;
        const saveAs = localStorage.getItem('fso-screenshot-ask') !== '0';
        try {
          const response = await chrome.runtime.sendMessage({ type:'FSO_DOWNLOAD_FILE', url, filename, saveAs });
          downloaded = Boolean(response?.ok);
          if (downloaded && response?.downloadId) localStorage.setItem('fso-last-download-id', String(response.downloadId));
          if (downloaded && response?.filename) {
            const full = String(response.filename || '').trim();
            const slash = Math.max(full.lastIndexOf('/'), full.lastIndexOf('\\'));
            const directory = slash >= 0 ? full.slice(0, slash) : '';
            if (directory) {
              try { localStorage.setItem('fso-save-selected-path', directory); localStorage.setItem('fso-screenshot-selected-path', directory); } catch (_) {}
              window.dispatchEvent(new CustomEvent('CINESCAN_FILE_DIRECTORY_CHANGED', { detail:{ kind:'save', path:directory } }));
            }
          }
        } catch (_) {}
        if (!downloaded) {
          const a = document.createElement('a');
          a.href = url;
          a.download = filename.split('/').pop();
          document.documentElement.appendChild(a);
          a.click();
          a.remove();
          downloaded = true;
        }
      }

      if (saveBank) bankSaved = await saveGifToImageBank(blob, w, h);
      if (url) setTimeout(() => URL.revokeObjectURL(url), 5000);

      const mb = blob.size / 1024 / 1024;
      const details = `${w}×${h} · ${frameCount} frames · ${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
      if (downloaded && bankSaved) setStatus(`GIF saved${destination === 'both' ? ' to Files + Image Bank' : destination === 'bank' ? ' to Image Bank' : ' to Files'} · ${details}`, 'good');
      else if (!downloaded && !bankSaved) setStatus('GIF encoded, but it could not be saved to Files or the Image Bank.', 'error');
      else if (!downloaded) setStatus(`GIF added to Image Bank, but the file download failed · ${details}`, 'error');
      else setStatus(`GIF downloaded, but its Image Bank copy could not be saved · ${details}`, 'error');
    } catch (err) {
      sourceStayedStable = mediaLock.isStable();
      if (err?.cinescanCancelled || err?.message === 'CINESCAN_GIF_CANCELLED') setStatus('GIF capture cancelled.');
      else if (err?.code === 'CINESCAN_GIF_SOURCE_CHANGED') {
        setStatus('GIF stopped because the streaming player changed videos. Return to the frame you want and try again.', 'error');
      } else { console.error('[GIF Maker Playground]', err); setStatus('Export failed.', 'error'); }
    } finally {
      sourceStayedStable = sourceStayedStable && mediaLock.isStable();
      mediaLock.release();
      if (batchCaptureStarted && typeof bridge?.endGifCaptureSession === 'function') {
        try { await bridge.endGifCaptureSession(v); } catch (_) {}
      }
      // Never seek or resume a video if the site swapped the media underneath us;
      // doing so is how a failed capture could accidentally launch the next video.
      if (sourceStayedStable && v.isConnected) {
        try { await seekTo(v, restoreTime); } catch (_) {}
        if (!wasPaused) v.play().catch(() => {});
      } else {
        try { v.pause(); } catch (_) {}
      }
      state.busy = false;
      state.cancelRequested = false;
      emitCaptureProgress({ active:false, mode, stage:'done' });
      $('#gmp-export').disabled = false;
      $('#gmp-export').textContent = 'Export GIF';
      updateTargetUI();
      updateEstimate();
      drawPreview();
    }
  }

  function createGifHeader(width, height) {
    const bytes = [];
    const w8 = v => bytes.push(v & 255);
    const w16 = v => { w8(v); w8(v >> 8); };
    const ws = str => { for (let i = 0; i < str.length; i++) w8(str.charCodeAt(i)); };
    ws('GIF89a');
    w16(width); w16(height);
    // No global color table. Each frame gets its own adaptive 256-color table.
    w8(0x70); w8(0); w8(0);
    ws('!\xFF\x0BNETSCAPE2.0\x03\x01');
    w16(0); w8(0);
    return new Uint8Array(bytes);
  }

  function encodeAdaptiveGifFrame(rgba, width, height, delay, quality = 'high') {
    const { palette, colorCount } = buildAdaptivePalette(rgba, quality);
    const indexed = indexFrameToPalette(rgba, width, height, palette, colorCount, quality === 'high');
    const compressed = gifLzwEncode(indexed, 8);
    const bytes = [];
    const w8 = v => bytes.push(v & 255);
    const w16 = v => { w8(v); w8(v >> 8); };
    const ws = str => { for (let i = 0; i < str.length; i++) w8(str.charCodeAt(i)); };

    // Graphic Control Extension: keep previous frame, no transparency.
    ws('!\xF9\x04'); w8(0x04); w16(delay); w8(0); w8(0);
    // Image Descriptor with a local 256-color table.
    w8(0x2C); w16(0); w16(0); w16(width); w16(height); w8(0x87);
    for (let i = 0; i < 256; i++) {
      const c = palette[i] || palette[colorCount - 1] || [0, 0, 0];
      w8(c[0]); w8(c[1]); w8(c[2]);
    }
    w8(8);
    for (let off = 0; off < compressed.length; off += 255) {
      const n = Math.min(255, compressed.length - off);
      w8(n);
      for (let k = 0; k < n; k++) w8(compressed[off + k]);
    }
    w8(0);
    return new Uint8Array(bytes);
  }

  function buildAdaptivePalette(rgba, quality = 'high') {
    const counts = new Uint32Array(32768);
    const pixelCount = rgba.length >> 2;
    const targetSamples = quality === 'high' ? 260000 : quality === 'low' ? 50000 : 130000;
    const maxColors = quality === 'high' ? 256 : quality === 'low' ? 96 : 192;
    let stride = Math.max(1, Math.floor(pixelCount / targetSamples));
    if (stride > 1 && stride % 2 === 0) stride += 1;

    for (let p = 0; p < pixelCount; p += stride) {
      const j = p << 2;
      const key = ((rgba[j] >> 3) << 10) | ((rgba[j + 1] >> 3) << 5) | (rgba[j + 2] >> 3);
      counts[key]++;
    }

    const colors = [];
    for (let key = 0; key < counts.length; key++) {
      const count = counts[key];
      if (!count) continue;
      colors.push({
        r: (((key >> 10) & 31) << 3) + 4,
        g: (((key >> 5) & 31) << 3) + 4,
        b: ((key & 31) << 3) + 4,
        count
      });
    }
    if (!colors.length) colors.push({ r: 0, g: 0, b: 0, count: 1 });

    function boxOf(items) {
      let r0 = 255, g0 = 255, b0 = 255, r1 = 0, g1 = 0, b1 = 0, total = 0;
      for (const c of items) {
        if (c.r < r0) r0 = c.r; if (c.r > r1) r1 = c.r;
        if (c.g < g0) g0 = c.g; if (c.g > g1) g1 = c.g;
        if (c.b < b0) b0 = c.b; if (c.b > b1) b1 = c.b;
        total += c.count;
      }
      const rr = r1 - r0, gr = g1 - g0, br = b1 - b0;
      return { items, total, r0, r1, g0, g1, b0, b1, range: Math.max(rr, gr, br), score: Math.max(1, total) * (Math.max(rr, gr, br) + 1) };
    }

    const boxes = [boxOf(colors)];
    while (boxes.length < maxColors) {
      let bestIndex = -1, bestScore = -1;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.items.length < 2 || b.range <= 0) continue;
        if (b.score > bestScore) { bestScore = b.score; bestIndex = i; }
      }
      if (bestIndex < 0) break;
      const box = boxes.splice(bestIndex, 1)[0];
      const rr = box.r1 - box.r0, gr = box.g1 - box.g0, br = box.b1 - box.b0;
      const channel = gr >= rr && gr >= br ? 'g' : (rr >= br ? 'r' : 'b');
      const sorted = box.items.slice().sort((a, b) => a[channel] - b[channel]);
      const half = box.total / 2;
      let acc = 0, split = 1;
      for (let i = 0; i < sorted.length - 1; i++) {
        acc += sorted[i].count;
        if (acc >= half) { split = i + 1; break; }
      }
      boxes.push(boxOf(sorted.slice(0, split)), boxOf(sorted.slice(split)));
    }

    const palette = boxes.map(box => {
      let sr = 0, sg = 0, sb = 0, total = 0;
      for (const c of box.items) {
        sr += c.r * c.count; sg += c.g * c.count; sb += c.b * c.count; total += c.count;
      }
      total = Math.max(1, total);
      return [Math.round(sr / total), Math.round(sg / total), Math.round(sb / total)];
    });
    const colorCount = Math.max(1, palette.length);
    while (palette.length < 256) palette.push(palette[palette.length - 1].slice());
    return { palette, colorCount };
  }

  function createPaletteResolver(palette, colorCount) {
    const cache = new Uint16Array(32768);
    cache.fill(65535);
    return (r, g, b) => {
      r = clamp(Math.round(r), 0, 255);
      g = clamp(Math.round(g), 0, 255);
      b = clamp(Math.round(b), 0, 255);
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const cached = cache[key];
      if (cached !== 65535) return cached;
      let best = 0, bestD = Infinity;
      for (let i = 0; i < colorCount; i++) {
        const c = palette[i];
        const dr = r - c[0], dg = g - c[1], db = b - c[2];
        const d = 2 * dr * dr + 3 * dg * dg + db * db;
        if (d < bestD) { bestD = d; best = i; if (d === 0) break; }
      }
      cache[key] = best;
      return best;
    };
  }

  function indexFrameToPalette(rgba, width, height, palette, colorCount, dither) {
    const out = new Uint8Array(width * height);
    const nearest = createPaletteResolver(palette, colorCount);
    if (!dither) {
      for (let p = 0, j = 0; p < out.length; p++, j += 4) out[p] = nearest(rgba[j], rgba[j + 1], rgba[j + 2]);
      return out;
    }

    let curR = new Float32Array(width + 2), curG = new Float32Array(width + 2), curB = new Float32Array(width + 2);
    let nextR = new Float32Array(width + 2), nextG = new Float32Array(width + 2), nextB = new Float32Array(width + 2);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const p = row + x, j = p << 2, ex = x + 1;
        const r = clamp(rgba[j] + curR[ex], 0, 255);
        const g = clamp(rgba[j + 1] + curG[ex], 0, 255);
        const b = clamp(rgba[j + 2] + curB[ex], 0, 255);
        const idx = nearest(r, g, b);
        out[p] = idx;
        const c = palette[idx];
        const er = r - c[0], eg = g - c[1], eb = b - c[2];
        curR[ex + 1] += er * 0.4375; curG[ex + 1] += eg * 0.4375; curB[ex + 1] += eb * 0.4375;
        nextR[ex - 1] += er * 0.1875; nextG[ex - 1] += eg * 0.1875; nextB[ex - 1] += eb * 0.1875;
        nextR[ex] += er * 0.3125; nextG[ex] += eg * 0.3125; nextB[ex] += eb * 0.3125;
        nextR[ex + 1] += er * 0.0625; nextG[ex + 1] += eg * 0.0625; nextB[ex + 1] += eb * 0.0625;
      }
      [curR, nextR] = [nextR, curR]; [curG, nextG] = [nextG, curG]; [curB, nextB] = [nextB, curB];
      nextR.fill(0); nextG.fill(0); nextB.fill(0);
    }
    return out;
  }

  function gifLzwEncode(indices, minCodeSize) {
    // Safe literal-code GIF LZW path. It is larger than a fully optimized
    // dictionary encoder, but stays highly compatible with GIF readers.
    const clear = 1 << minCodeSize;
    const end = clear + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = end + 1;
    let bitBuf = 0, bitCount = 0;
    const out = [];
    const put = code => {
      bitBuf |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        out.push(bitBuf & 255);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    };
    put(clear);
    let prev = false;
    for (let i = 0; i < indices.length; i++) {
      put(indices[i]);
      if (prev) {
        nextCode++;
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
        if (nextCode >= 4094) {
          put(clear);
          codeSize = minCodeSize + 1;
          nextCode = end + 1;
          prev = false;
          continue;
        }
      }
      prev = true;
    }
    put(end);
    if (bitCount > 0) out.push(bitBuf & 255);
    return new Uint8Array(out);
  }

  function frameJumpModifier() {
    const bridgeValue = Number(integrationBridge()?.getFrameJumpModifier?.());
    const storedValue = Number(localStorage.getItem('fso-frame-jump-modifier') || 5);
    const value = Number.isFinite(bridgeValue) ? bridgeValue : storedValue;
    return Math.max(2, Math.min(60, Math.round(value || 5)));
  }

  function updateFrameJumpHint() {
    const hint = $('#gmp-frame-jump-hint');
    if (hint) hint.textContent = String(frameJumpModifier());
  }

  function stepBy(dir) { stepSourceFrames(dir); }

  // controls
  $('#gmp-retarget').addEventListener('click', chooseCurrentVideo);
  $('#gmp-play').addEventListener('click', togglePreviewPlayback);
  $('#gmp-to-in').addEventListener('click', () => setPlayhead(state.inPoint,true,true));
  $('#gmp-to-out').addEventListener('click', () => setPlayhead(state.outPoint,true,true));
  $('#gmp-export').addEventListener('click', exportGif);
  $('#gmp-fps').addEventListener('change', updateEstimate);
  $('#gmp-size').addEventListener('change', updateEstimate);
  $('#gmp-quality').addEventListener('change', updateEstimate);
  $('#gmp-destination').value = outputDestination();
  $('#gmp-destination').addEventListener('change', e => { setOutputDestination(e.target.value); syncSettingControls(); });
  $('#gmp-save-location')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('CINESCAN_REVEAL_SAVE_FOLDER_REQUEST')));
  $('#gmp-save-change')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('CINESCAN_CHANGE_SAVE_FOLDER_REQUEST')));
  syncGifSaveLocation();
  root.querySelectorAll('[data-setting][data-value]').forEach(button => {
    button.addEventListener('click', () => applySettingChoice(button.dataset.setting, button.dataset.value));
  });
  root.querySelectorAll('[data-setting-options]').forEach(group => {
    group.addEventListener('keydown', (event) => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
      const controls = [...group.querySelectorAll('[data-setting][data-value]')];
      if (!controls.length) return;
      const activeIndex = Math.max(0, controls.findIndex(control => control.getAttribute('aria-checked') === 'true'));
      let nextIndex = activeIndex;
      if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = controls.length - 1;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (activeIndex - 1 + controls.length) % controls.length;
      else nextIndex = (activeIndex + 1) % controls.length;
      event.preventDefault();
      const next = controls[nextIndex];
      applySettingChoice(next.dataset.setting, next.dataset.value);
      next.focus();
    });
  });
  window.addEventListener('CINESCAN_OUTPUT_DESTINATION_CHANGED', e => {
    const value=e?.detail?.value;
    if (['files','bank','both'].includes(value)) { setOutputDestination(value, false); syncSettingControls(); }
  });
  window.addEventListener('CINESCAN_FILE_DIRECTORY_CHANGED', event => syncGifSaveLocation(event?.detail));
  window.addEventListener('CINESCAN_FRAME_JUMP_CHANGED', updateFrameJumpHint);
  window.addEventListener('CINESCAN_GIF_THUMBNAILS_CHANGED', event => setThumbnailTimelineEnabled(Boolean(event?.detail?.enabled), false));
  window.addEventListener('CINESCAN_HOTKEYS_CHANGED', event => syncQuickGifNote(event?.detail));
  window.addEventListener('CINESCAN_QUICK_GIF_SECONDS_CHANGED', event => syncQuickGifNote(event?.detail));
  $('#gmp-loop').addEventListener('change', updateUI);
  syncSettingControls();
  updateFrameJumpHint();
  syncQuickGifNote();
  if (!embedded) $('#gmp-collapse').addEventListener('click', () => {
    state.collapsed=!state.collapsed; panel.classList.toggle('gmp-collapsed',state.collapsed); $('#gmp-collapse').textContent=state.collapsed?'⌃':'⌄';
  });
  if (!embedded) $('#gmp-close').addEventListener('click', () => { root.style.display='none'; stopPreviewPlayback(); });

  $('#gmp-in').addEventListener('pointerdown', e => { e.stopPropagation(); state.dragMode='in'; e.target.setPointerCapture?.(e.pointerId); });
  $('#gmp-out').addEventListener('pointerdown', e => { e.stopPropagation(); state.dragMode='out'; e.target.setPointerCapture?.(e.pointerId); });
  $('#gmp-playhead').addEventListener('pointerdown', e => { e.stopPropagation(); state.dragMode='play'; e.target.setPointerCapture?.(e.pointerId); });
  $('#gmp-range-fill').addEventListener('pointerdown', e => {
    // Keep the needle hit target precise so the selection does not feel oversized.
    const bar = $('#gmp-trimbar').getBoundingClientRect();
    const span = Math.max(.001, state.viewEnd - state.viewStart);
    const xForTime = t => bar.left + ((t - state.viewStart) / span) * bar.width;
    const di = Math.abs(e.clientX - xForTime(state.inPoint));
    const dout = Math.abs(e.clientX - xForTime(state.outPoint));
    if (Math.min(di,dout) <= 6) {
      e.preventDefault(); e.stopPropagation();
      state.dragMode = di <= dout ? 'in' : 'out';
      e.target.setPointerCapture?.(e.pointerId);
      return;
    }
    if (startRangeDrag(e)) e.target.setPointerCapture?.(e.pointerId);
  });
  $('#gmp-trimbar').addEventListener('pointerdown', e => {
    if (e.target === $('#gmp-playhead') || e.target === $('#gmp-in') || e.target === $('#gmp-out') || e.target === $('#gmp-range-fill')) return;
    if (e.target !== $('#gmp-trimbar') && e.target !== $('#gmp-track')) return;
    const bar = $('#gmp-trimbar').getBoundingClientRect();
    const t = trimbarTime(e.clientX);
    const trackY = bar.top + 16;
    // Clicking the visible selection band itself drags the whole IN→OUT window.
    // Keep the vertical hit target compact so it does not return to the old huge area.
    if (t >= state.inPoint && t <= state.outPoint && Math.abs(e.clientY - trackY) <= 7) {
      if (startRangeDrag(e)) $('#gmp-trimbar').setPointerCapture?.(e.pointerId);
      return;
    }
    state.dragMode='play'; setPlayhead(t,true,true);
  });

  $('#gmp-mini-overview')?.addEventListener('pointerdown', e => {
    if (!state.video || !state.duration) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const ratio = clamp((e.clientX-r.left)/Math.max(1,r.width),0,1);
    const center = ratio * state.duration;
    const span = Math.max(selectionSeconds()*1.14, state.viewEnd-state.viewStart);
    setTimelineView(center, span);
    keepSelectionVisible();
    updateUI();
  });
  window.addEventListener('pointermove', onDragMove, true);
  window.addEventListener('pointerup', () => {
    if (!state.dragMode) return;
    const endedMode = state.dragMode;
    const changed = endedMode === 'in' || endedMode === 'out' || endedMode === 'range';
    $('#gmp-range-fill')?.classList.remove('dragging');
    state.dragMode=null; state.rangeDrag=null;
    if (endedMode === 'range' && state.video) {
      try { state.video.pause(); state.video.currentTime = state.playhead; } catch (_) {}
      setTimeout(drawPreview, 0);
    }
    if (changed) {
      state.sourceFollowLastTime = Number(state.video?.currentTime);
      buildThumbs();
      setTimeout(() => captureTimelineSample(true), 40);
    }
  }, true);

  $('#gmp-trimbar')?.addEventListener('wheel', e => {
    if (!state.video) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.16 : 0.86;
    zoomTimelineAt(e.clientX, factor);
  }, { passive: false });

  $('#gmp-trimbar').addEventListener('pointermove', e => {
    if (state.dragMode) {
      $('#gmp-trimbar').style.cursor = state.dragMode === 'range' ? 'grabbing' : state.dragMode === 'play' ? 'default' : 'ew-resize';
      return;
    }
    const bar = $('#gmp-trimbar').getBoundingClientRect();
    const span = Math.max(.001, state.viewEnd - state.viewStart);
    const xForTime = t => bar.left + ((t - state.viewStart) / span) * bar.width;
    const px = e.clientX;
    if (Math.abs(px - xForTime(state.playhead)) <= 8) $('#gmp-trimbar').style.cursor = 'default';
    else if (Math.min(Math.abs(px - xForTime(state.inPoint)), Math.abs(px - xForTime(state.outPoint))) <= 7) $('#gmp-trimbar').style.cursor = 'ew-resize';
    else {
      $('#gmp-trimbar').style.cursor = e.target === $('#gmp-range-fill') ? 'grab' : 'pointer';
    }
  });
  $('#gmp-trimbar').addEventListener('pointerleave', () => { if (!state.dragMode) $('#gmp-trimbar').style.cursor = 'pointer'; });

  if (!embedded) window.addEventListener('keydown', e => {
    if (root.style.display === 'none') return;
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyA' || e.code === 'KeyD')) {
      e.preventDefault();
      e.stopPropagation();
      const direction = e.code === 'KeyA' ? -1 : 1;
      stepSourceFrames(direction * (e.shiftKey ? frameJumpModifier() : 1));
      return;
    }
    if (e.code === 'Space' && e.altKey) { e.preventDefault(); togglePreviewPlayback(); }
    if (e.key === '[' && e.altKey) { e.preventDefault(); state.inPoint=state.playhead; updateUI(); buildThumbs(); }
    if (e.key === ']' && e.altKey) { e.preventDefault(); state.outPoint=state.playhead; updateUI(); buildThumbs(); }
  }, true);

  // draggable panel
  let drag = null;
  if (!embedded) $('#gmp-head').addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r=root.getBoundingClientRect(); drag={dx:e.clientX-r.left,dy:e.clientY-r.top}; $('#gmp-head').setPointerCapture?.(e.pointerId);
  });
  if (!embedded) $('#gmp-head').addEventListener('pointermove', e => {
    if (!drag) return;
    const left=clamp(e.clientX-drag.dx,8,innerWidth-root.offsetWidth-8);
    const top=clamp(e.clientY-drag.dy,8,innerHeight-54);
    root.style.left=`${left}px`; root.style.top=`${top}px`; root.style.right='auto';
  });
  if (!embedded) $('#gmp-head').addEventListener('pointerup', () => drag=null);
  if (!embedded) $('#gmp-head').addEventListener('pointercancel', () => drag=null);

  // Re-open / refresh from the browser action without requiring a page refresh.
  window.addEventListener('GMP_ACTION_OPEN', () => {
    root.style.display = '';
    setTimeout(() => chooseCurrentVideo(), 0);
  });

  // Whichever visible video is actually playing becomes the Target automatically.
  document.addEventListener('play', e => {
    if (!state.active) return;
    const v=e.target;
    if (!(v instanceof HTMLVideoElement)) return;
    // During GIF capture, no site-owned video is allowed to start or retarget
    // CineScan. This prevents YouTube autoplay/next-video behavior from moving
    // the hidden source while a long capture is in progress.
    if (state.busy) { try { v.pause(); } catch (_) {} return; }
    if (state.video === v) {
      if (state.playingPreview && performance.now() > state.previewPlayGuardUntil) releasePreviewPlaybackToSource();
      recenterTimelineOnSelection();
      return;
    }
    const r=v.getBoundingClientRect();
    if (r.width < 120 || r.height < 70) return;
    targetVideo(v,{resetRange:true});
  }, true);

  // Native player interaction wins over CineScan's GIF loop. Clicking the source
  // player releases the IN/OUT loop without pausing the video, so the site's own
  // Play/Pause controls immediately take over.
  document.addEventListener('pointerdown', e => {
    if (!state.playingPreview || !state.video || root.contains(e.target)) return;
    const r=state.video.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    releasePreviewPlaybackToSource();
  }, true);

  setInterval(() => {
    if (!state.active || state.busy || state.playingPreview) return;
    const v=playingVideoCandidate();
    if (v && v !== state.video) targetVideo(v,{resetRange:true});
  }, 700);

  // When the streaming-service player itself is playing, the selected GIF
  // window rides with the source playhead. SP playback remains constrained to IN/OUT.
  const sync = () => {
    if (state.active && state.video && !state.playingPreview && !state.busy && !state.dragMode) {
      const t=Number(state.video.currentTime);
      if (Number.isFinite(t)) {
        moveGifWindowWithSource(t);
        if (state.video.paused) state.playhead = clamp(t, 0, state.duration || 0);
      }
      updateUI(); drawPreview(); paintNaturalTimelineFrame();
    }
    requestAnimationFrame(sync);
  };
  requestAnimationFrame(sync);

  updatePreviewModeButtons();
  updateDebugPanel();

  function setThumbnailTimelineEnabled(enabled, persist = true) {
    const next = Boolean(enabled);
    state.thumbnailTimelineEnabled = next;
    root.classList.toggle('gmp-thumbnails-enabled', next);
    if (persist) {
      try { localStorage.setItem('fso-gif-thumbnail-timeline', next ? '1' : '0'); } catch (_) {}
    }
    if (!next) {
      state.thumbToken += 1;
      state.thumbs = [];
      const row = $('#gmp-thumb-row');
      if (row) row.innerHTML = '';
      repaintMiniOverview();
    } else if (state.active) {
      buildThumbs();
      setTimeout(() => captureTimelineSample(true), 30);
    }
  }

  function setPreviewActive(active) {
    const next = Boolean(active);
    if (state.active === next) return;
    state.active = next;
    state.previewCaptureGeneration += 1;
    clearTimeout(state.trimPreviewTimer);
    if (!next) {
      stopPreviewPlayback();
      state.previewFrameCache = null;
      state.timelineSamples = [];
      resizePreviewCanvas();
      previewCtx.fillStyle = '#000';
      previewCtx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
      return;
    }
    root.style.display = '';
    chooseCurrentVideo();
    requestAnimationFrame(() => { drawPreview(); buildThumbs(); });
  }

  window.__gifMakerPlaygroundController = {
    version: VERSION,
    open() { root.style.display=''; setPreviewActive(true); chooseCurrentVideo(); },
    close() { setPreviewActive(false); if (!embedded) root.style.display='none'; },
    setActive(active) { setPreviewActive(active); },
    setThumbnailTimelineEnabled(enabled) { setThumbnailTimelineEnabled(enabled); },
    setTargetVideo(video) { if (video instanceof HTMLVideoElement) return targetVideo(video,{resetRange:true}); },
    async quickCapture(seconds = 3, video = null) {
      if (state.busy) { requestCancelCapture(); return false; }
      const v = video instanceof HTMLVideoElement ? video : (integratedTargetVideo() || playingVideoCandidate() || visibleVideoCandidates()[0] || document.querySelector('video'));
      if (!v) throw new Error('No video target found');
      await targetVideo(v, { resetRange:false });
      const length = Math.max(.25, Math.min(30, Number(seconds) || 3));
      const start = clamp(Number(v.currentTime) || 0, 0, state.duration || 0);
      const maxEnd = state.duration || (start + length);
      const end = Math.min(maxEnd, start + length);
      if (end - start <= .03) throw new Error('Not enough video remains for Quick GIF');
      state.inPoint = start;
      state.outPoint = end;
      state.playhead = start;
      setTimelineView((start + end) / 2, Math.max(.25, Math.min(state.duration || length, (end - start) * 1.18)));
      updateUI();
      syncSettingControls();
      await exportGif({ mode:'quick' });
      return true;
    },
    cancelCapture() { return requestCancelCapture(); },
    isBusy() { return Boolean(state.busy); },
    syncTheme: syncThemeFromCineScanHost,
    getState() { return { inPoint:state.inPoint,outPoint:state.outPoint,playhead:state.playhead,previewMode:effectivePreviewMode(),sourceFps:state.sourceFps,active:state.active,busy:state.busy }; }
  };

  if (embedded) {
    const section = root.closest('.fso-gif-section');
    if (section) {
      const syncEmbeddedActivity = () => setPreviewActive(section.classList.contains('fso-section-expanded'));
      const sectionObserver = new MutationObserver(syncEmbeddedActivity);
      sectionObserver.observe(section, { attributes:true, attributeFilter:['class'] });
      syncEmbeddedActivity();
    }
  }

  // Auto-target the playing video (or best visible fallback) shortly after injection.
  setTimeout(chooseCurrentVideo, 350);
})();
