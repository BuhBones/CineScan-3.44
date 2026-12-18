(() => {
  'use strict';

  // CineScan 3.07: prevent duplicate app mounts when an unpacked extension is
  // reloaded while the video page stays open. A fresh extension context can
  // safely replace stale DOM from the previous build.
  if (globalThis.__cinescanContentScriptLoaded) return;
  globalThis.__cinescanContentScriptLoaded = true;

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};

  const BUILT_IN_PRESETS = [
    {
      id: 'spectrum',
      name: 'Spectrum',
      mode: 'smooth',
      locked: true,
      points: [
        { id: 's0', value: 0, color: '#07000f' },
        { id: 's1', value: 5, color: '#26006e' },
        { id: 's2', value: 12, color: '#0058ff' },
        { id: 's3', value: 22, color: '#00c7ff' },
        { id: 's4', value: 34, color: '#00e5a0' },
        { id: 's5', value: 46, color: '#35dc42' },
        { id: 's6', value: 58, color: '#d4e700' },
        { id: 's7', value: 70, color: '#ffad00' },
        { id: 's8', value: 83, color: '#ff3b00' },
        { id: 's9', value: 94, color: '#ff2b8a' },
        { id: 's10', value: 100, color: '#ffffff' }
      ]
    },
    {
      id: 'flanders',
      name: 'Flanders',
      mode: 'smooth',
      locked: true,
      points: [
        { id: 'fx0', value: 0, color: '#000102' },
        { id: 'fx1', value: 5, color: '#000001' },
        { id: 'fx2', value: 10, color: '#0055c0' },
        { id: 'fx3', value: 15, color: '#0085e1' },
        { id: 'fx4', value: 20, color: '#00c5ff' },
        { id: 'fx5', value: 25, color: '#00d3f4' },
        { id: 'fx6', value: 30, color: '#00cac0' },
        { id: 'fx7', value: 35, color: '#00b58c' },
        { id: 'fx8', value: 40, color: '#00a560' },
        { id: 'fx9', value: 45, color: '#009c40' },
        { id: 'fx10', value: 50, color: '#11a527' },
        { id: 'fx11', value: 55, color: '#3bb416' },
        { id: 'fx12', value: 60, color: '#76cd08' },
        { id: 'fx13', value: 65, color: '#b1e300' },
        { id: 'fx14', value: 70, color: '#e6eb00' },
        { id: 'fx15', value: 75, color: '#ffea00' },
        { id: 'fx16', value: 80, color: '#ffca00' },
        { id: 'fx17', value: 85, color: '#ff9a00' },
        { id: 'fx18', value: 90, color: '#ff6600' },
        { id: 'fx19', value: 95, color: '#ffffff' },
        { id: 'fx20', value: 100, color: '#fef6d9' }
      ]
    },
    {
      id: 'black-white',
      name: 'Black & White',
      mode: 'smooth',
      locked: true,
      points: [
        { id: 'bw0', value: 0, color: '#000000' },
        { id: 'bw100', value: 100, color: '#ffffff' }
      ]
    }
  ];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || 0));
  }

  function roundIre(value, step = 0.1) {
    const rounded = Math.round(Number(value) / step) * step;
    return Number(rounded.toFixed(step < 1 ? 1 : 0));
  }

  function formatIre(value) {
    return Number.isInteger(value) ? String(value) : Number(value).toFixed(1);
  }

  function hexToRgb(hex) {
    const normalized = String(hex || '#ffffff').replace('#', '');
    return {
      r: parseInt(normalized.slice(0, 2), 16) / 255,
      g: parseInt(normalized.slice(2, 4), 16) / 255,
      b: parseInt(normalized.slice(4, 6), 16) / 255
    };
  }

  function rgbToHex({ r, g, b }) {
    const encode = value => clamp(Math.round(value * 255), 0, 255)
      .toString(16)
      .padStart(2, '0');
    return `#${encode(r)}${encode(g)}${encode(b)}`;
  }

  function normalizePoints(rawPoints, presetId) {
    const points = Array.isArray(rawPoints) ? rawPoints : [];
    const sanitized = points
      .map((point, index) => ({
        id: typeof point?.id === 'string' ? point.id : `${presetId}-point-${index}`,
        value: roundIre(clamp(point?.value, 0, 100), 0.1),
        color: /^#[0-9a-f]{6}$/i.test(point?.color || '') ? point.color : '#ffffff'
      }))
      .sort((a, b) => a.value - b.value);

    if (sanitized.length < 2) {
      return [
        { id: `${presetId}-point-0`, value: 0, color: '#000000' },
        { id: `${presetId}-point-1`, value: 100, color: '#ffffff' }
      ];
    }

    sanitized[0].value = 0;
    sanitized[sanitized.length - 1].value = 100;
    return sanitized;
  }

  function sanitizeCustomPreset(raw, index = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : `custom-${Date.now()}-${index}`;
    return {
      id,
      name: String(raw.name || 'Custom Scale').slice(0, 32),
      mode: raw.mode === 'hard' ? 'hard' : 'smooth',
      locked: false,
      points: normalizePoints(raw.points || raw.stops, id)
    };
  }


  function colorAt(value, preset) {
    const points = preset.points;
    const ire = clamp(value, 0, 100);
    if (ire <= points[0].value) return hexToRgb(points[0].color);
    if (ire >= points[points.length - 1].value) return hexToRgb(points[points.length - 1].color);

    let upperIndex = points.findIndex(point => point.value >= ire);
    if (upperIndex < 1) upperIndex = 1;
    const lower = points[upperIndex - 1];
    const upper = points[upperIndex];

    if (preset.mode === 'hard') return hexToRgb(lower.color);

    const distance = Math.max(0.001, upper.value - lower.value);
    const mix = (ire - lower.value) / distance;
    const a = hexToRgb(lower.color);
    const b = hexToRgb(upper.color);
    return {
      r: a.r + ((b.r - a.r) * mix),
      g: a.g + ((b.g - a.g) * mix),
      b: a.b + ((b.b - a.b) * mix)
    };
  }

  function gradientCss(preset) {
    if (preset.mode === 'smooth') {
      return `linear-gradient(to top, ${preset.points.map(point => `${point.color} ${point.value}%`).join(', ')})`;
    }

    const parts = [];
    for (let index = 0; index < preset.points.length; index += 1) {
      const point = preset.points[index];
      const next = preset.points[index + 1];
      parts.push(`${point.color} ${point.value}%`);
      if (next) parts.push(`${point.color} ${next.value}%`);
    }
    return `linear-gradient(to top, ${parts.join(', ')})`;
  }

  class PresetStore {
    constructor(customPresets = [], selectedId = 'spectrum') {
      selectedId = selectedId === 'flanders-x-reference' ? 'flanders' : selectedId;
      this.customPresets = customPresets
        .map(sanitizeCustomPreset)
        .filter(Boolean);
      this.selectedId = this.all().some(preset => preset.id === selectedId)
        ? selectedId
        : 'spectrum';
    }

    all() {
      return [...BUILT_IN_PRESETS, ...this.customPresets];
    }

    current() {
      return this.all().find(preset => preset.id === this.selectedId) || BUILT_IN_PRESETS[0];
    }

    select(id) {
      if (!this.all().some(preset => preset.id === id)) return false;
      this.selectedId = id;
      return true;
    }

    createCustomFromCurrent() {
      const source = clone(this.current());
      const id = `custom-${Date.now()}`;
      source.id = id;
      source.name = `Custom ${this.customPresets.length + 1}`;
      source.locked = false;
      source.points = source.points.map((point, index) => ({
        ...point,
        id: `${id}-point-${index}`
      }));
      this.customPresets.push(source);
      this.selectedId = id;
      return source;
    }

    deleteCurrent() {
      const preset = this.current();
      if (preset.locked) return false;
      this.customPresets = this.customPresets.filter(item => item.id !== preset.id);
      this.selectedId = 'spectrum';
      return true;
    }

    renameCurrent(name) {
      const preset = this.current();
      if (preset.locked) return false;
      preset.name = String(name || 'Custom Scale').trimStart().slice(0, 32) || 'Custom Scale';
      return true;
    }

    setMode(mode) {
      const preset = this.current();
      if (preset.locked) return false;
      preset.mode = mode === 'hard' ? 'hard' : 'smooth';
      return true;
    }

    getPoint(pointId) {
      return this.current().points.find(point => point.id === pointId) || null;
    }

    getDefaultPointId() {
      const points = this.current().points;
      return points[Math.floor(points.length / 2)]?.id || points[0]?.id || null;
    }

    setPointColor(pointId, color) {
      const preset = this.current();
      if (preset.locked || !/^#[0-9a-f]{6}$/i.test(color || '')) return false;
      const point = preset.points.find(item => item.id === pointId);
      if (!point) return false;
      point.color = color;
      return true;
    }

    findAvailableValue(rawValue, ignoredPointId = null) {
      const preset = this.current();
      const occupied = preset.points
        .filter(point => point.id !== ignoredPointId)
        .map(point => roundIre(point.value, 0.1));
      const requested = roundIre(clamp(rawValue, 0.1, 99.9), 0.1);

      if (!occupied.some(value => Math.abs(value - requested) < 0.05)) return requested;

      for (let offset = 0.1; offset <= 99.8; offset += 0.1) {
        for (const candidate of [requested + offset, requested - offset]) {
          const value = roundIre(candidate, 0.1);
          if (value <= 0 || value >= 100) continue;
          if (!occupied.some(existing => Math.abs(existing - value) < 0.05)) return value;
        }
      }
      return null;
    }

    movePoint(pointId, rawValue) {
      const preset = this.current();
      if (preset.locked) return false;
      const point = preset.points.find(item => item.id === pointId);
      const index = preset.points.indexOf(point);
      if (!point || index <= 0 || index >= preset.points.length - 1) return false;
      const value = this.findAvailableValue(rawValue, pointId);
      if (value === null) return false;
      point.value = value;
      preset.points.sort((a, b) => a.value - b.value);
      return true;
    }

    addPoint(rawValue) {
      const preset = this.current();
      if (preset.locked) return null;
      const value = this.findAvailableValue(rawValue);
      if (value === null) return null;
      const point = {
        id: `${preset.id}-point-${Date.now()}`,
        value,
        color: rgbToHex(colorAt(value, preset))
      };
      preset.points.push(point);
      preset.points.sort((a, b) => a.value - b.value);
      return point;
    }

    deletePoint(pointId) {
      const preset = this.current();
      if (preset.locked || preset.points.length <= 2) return false;
      const index = preset.points.findIndex(point => point.id === pointId);
      if (index <= 0 || index >= preset.points.length - 1) return false;
      preset.points.splice(index, 1);
      return true;
    }

    serializeCustom() {
      return clone(this.customPresets);
    }
  }

  NS.BUILT_IN_PRESETS = BUILT_IN_PRESETS;
  NS.PresetStore = PresetStore;
  NS.colorAt = colorAt;
  NS.gradientCss = gradientCss;
  NS.roundIre = roundIre;
  NS.formatIre = formatIre;
})();

(() => {
  'use strict';

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};

  class StorageAdapter {
    constructor(prefix = 'falseColorTest') {
      this.keys = {
        presets: `${prefix}CustomPresets`,
        selected: `${prefix}SelectedPreset`,
        splitPosition: `${prefix}SplitPosition`,
        falseSide: `${prefix}FalseSide`
      };
    }

    get(keys) {
      return new Promise(resolve => {
        if (globalThis.chrome?.storage?.local) {
          chrome.storage.local.get(keys, result => resolve(result || {}));
          return;
        }

        const result = {};
        for (const key of keys) {
          try {
            result[key] = JSON.parse(localStorage.getItem(key));
          } catch (_) {
            result[key] = undefined;
          }
        }
        resolve(result);
      });
    }

    set(data) {
      return new Promise(resolve => {
        if (globalThis.chrome?.storage?.local) {
          chrome.storage.local.set(data, resolve);
          return;
        }

        for (const [key, value] of Object.entries(data)) {
          localStorage.setItem(key, JSON.stringify(value));
        }
        resolve();
      });
    }

    async load() {
      const saved = await this.get(Object.values(this.keys));
      return {
        customPresets: Array.isArray(saved[this.keys.presets]) ? saved[this.keys.presets] : [],
        selectedPresetId: typeof saved[this.keys.selected] === 'string'
          ? saved[this.keys.selected]
          : 'spectrum',
        splitPosition: Number.isFinite(Number(saved[this.keys.splitPosition]))
          ? Math.max(0, Math.min(100, Number(saved[this.keys.splitPosition])))
          : 50,
        falseSide: saved[this.keys.falseSide] === 'right' ? 'right' : 'left'
      };
    }

    savePresets(store) {
      return this.set({
        [this.keys.presets]: store.serializeCustom(),
        [this.keys.selected]: store.selectedId
      });
    }

    saveSelection(store) {
      return this.set({ [this.keys.selected]: store.selectedId });
    }

    saveSplit(position, falseSide) {
      return this.set({
        [this.keys.splitPosition]: Number(position.toFixed(2)),
        [this.keys.falseSide]: falseSide === 'right' ? 'right' : 'left'
      });
    }
  }

  NS.StorageAdapter = StorageAdapter;
})();

(() => {
  'use strict';

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};
  const SVG_NS = 'http://www.w3.org/2000/svg';

  class FalseColorEngine {
    constructor({ svgId, filterId, splitMaskId }) {
      this.svgId = svgId;
      this.filterId = filterId;
      this.splitMaskId = splitMaskId;
      this.preset = null;
      this.splitEnabled = false;
      this.splitPosition = 50;
      this.falseSide = 'left';
    }

    mount() {
      const svg = document.getElementById(this.svgId);
      if (!svg) return;
      const fullscreen = document.fullscreenElement;
      const directVideoFullscreen = Boolean(fullscreen && fullscreen.tagName === 'VIDEO');
      const target = fullscreen && !directVideoFullscreen
        ? fullscreen
        : (directVideoFullscreen ? (document.getElementById('fso-root') || document.documentElement) : (document.body || document.documentElement));
      if (svg.parentNode !== target) {
        try { target.appendChild(svg); } catch (_) {}
      }
    }

    ensure() {
      if (document.getElementById(this.svgId)) {
        this.mount();
        return;
      }

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.id = this.svgId;
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;';

      const defs = document.createElementNS(SVG_NS, 'defs');
      const filter = document.createElementNS(SVG_NS, 'filter');
      filter.id = this.filterId;
      filter.setAttribute('x', '0');
      filter.setAttribute('y', '0');
      filter.setAttribute('width', '100%');
      filter.setAttribute('height', '100%');
      filter.setAttribute('color-interpolation-filters', 'sRGB');

      const luminance = document.createElementNS(SVG_NS, 'feColorMatrix');
      luminance.setAttribute('type', 'matrix');
      luminance.setAttribute('result', 'false-color-luminance');
      luminance.setAttribute('values', [
        '0.2126 0.7152 0.0722 0 0',
        '0.2126 0.7152 0.0722 0 0',
        '0.2126 0.7152 0.0722 0 0',
        '0 0 0 1 0'
      ].join(' '));

      const transfer = document.createElementNS(SVG_NS, 'feComponentTransfer');
      transfer.setAttribute('in', 'false-color-luminance');
      transfer.setAttribute('result', 'false-color-image');
      for (const channel of ['R', 'G', 'B']) {
        const fn = document.createElementNS(SVG_NS, `feFunc${channel}`);
        fn.id = `${this.filterId}-func-${channel.toLowerCase()}`;
        fn.setAttribute('type', 'table');
        transfer.appendChild(fn);
      }

      const alpha = document.createElementNS(SVG_NS, 'feFuncA');
      alpha.setAttribute('type', 'identity');
      transfer.appendChild(alpha);

      const splitMask = document.createElementNS(SVG_NS, 'feFlood');
      splitMask.id = this.splitMaskId;
      splitMask.setAttribute('x', '0%');
      splitMask.setAttribute('y', '0%');
      splitMask.setAttribute('width', '100%');
      splitMask.setAttribute('height', '100%');
      splitMask.setAttribute('flood-color', '#ffffff');
      splitMask.setAttribute('flood-opacity', '1');
      splitMask.setAttribute('result', 'false-color-split-mask');

      const falseSide = document.createElementNS(SVG_NS, 'feComposite');
      falseSide.setAttribute('in', 'false-color-image');
      falseSide.setAttribute('in2', 'false-color-split-mask');
      falseSide.setAttribute('operator', 'in');
      falseSide.setAttribute('result', 'false-color-side');

      const originalSide = document.createElementNS(SVG_NS, 'feComposite');
      originalSide.setAttribute('in', 'SourceGraphic');
      originalSide.setAttribute('in2', 'false-color-split-mask');
      originalSide.setAttribute('operator', 'out');
      originalSide.setAttribute('result', 'original-color-side');

      const merge = document.createElementNS(SVG_NS, 'feMerge');
      const originalNode = document.createElementNS(SVG_NS, 'feMergeNode');
      originalNode.setAttribute('in', 'original-color-side');
      const falseNode = document.createElementNS(SVG_NS, 'feMergeNode');
      falseNode.setAttribute('in', 'false-color-side');
      merge.append(originalNode, falseNode);

      filter.append(luminance, transfer, splitMask, falseSide, originalSide, merge);
      defs.appendChild(filter);
      svg.appendChild(defs);
      (document.body || document.documentElement).appendChild(svg);
      this.mount();

      this.updatePreset();
      this.updateSplitMask();
    }

    setPreset(preset) {
      this.preset = preset;
      this.ensure();
      this.updatePreset();
    }

    updatePreset() {
      if (!this.preset) return;
      const sampleCount = 257;
      const channels = { r: [], g: [], b: [] };

      for (let index = 0; index < sampleCount; index += 1) {
        const value = (index / (sampleCount - 1)) * 100;
        const color = NS.colorAt(value, this.preset);
        channels.r.push(color.r.toFixed(4));
        channels.g.push(color.g.toFixed(4));
        channels.b.push(color.b.toFixed(4));
      }

      for (const channel of ['r', 'g', 'b']) {
        document.getElementById(`${this.filterId}-func-${channel}`)
          ?.setAttribute('tableValues', channels[channel].join(' '));
      }
    }

    setSplit({ enabled, position, falseSide }) {
      this.splitEnabled = Boolean(enabled);
      this.splitPosition = Math.max(0, Math.min(100, Number(position) || 0));
      this.falseSide = falseSide === 'right' ? 'right' : 'left';
      this.ensure();
      this.updateSplitMask();
    }

    updateSplitMask() {
      const mask = document.getElementById(this.splitMaskId);
      if (!mask) return;

      if (!this.splitEnabled) {
        mask.setAttribute('x', '0%');
        mask.setAttribute('width', '100%');
        return;
      }

      const position = Number(this.splitPosition.toFixed(3));
      if (this.falseSide === 'right') {
        mask.setAttribute('x', `${position}%`);
        mask.setAttribute('width', `${Number((100 - position).toFixed(3))}%`);
      } else {
        mask.setAttribute('x', '0%');
        mask.setAttribute('width', `${position}%`);
      }
    }
  }

  NS.FalseColorEngine = FalseColorEngine;
})();

(() => {
  'use strict';

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};

  function isVisibleVideo(video, fullscreenElement = document.fullscreenElement) {
    if (!(video instanceof HTMLVideoElement)) return false;
    const rect = video.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 68) return false;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return false;

    const style = getComputedStyle(video);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    if (fullscreenElement && fullscreenElement !== video && !fullscreenElement.contains(video)) return false;
    return true;
  }

  function scoreVideo(video) {
    const rect = video.getBoundingClientRect();
    let score = rect.width * rect.height;
    if (!video.paused && !video.ended) score *= 1.25;
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) score *= 1.1;
    if (video.muted === false && video.volume > 0) score *= 1.03;
    return score;
  }

  class VideoTarget {
    constructor(activeClass) {
      this.activeClass = activeClass;
      this.current = null;
    }

    candidates() {
      return [...document.querySelectorAll('video')]
        .filter(video => isVisibleVideo(video))
        .sort((a, b) => scoreVideo(b) - scoreVideo(a));
    }

    find() {
      return this.candidates()[0] || null;
    }

    refresh(enabled) {
      const next = this.find();
      for (const video of document.querySelectorAll('video')) {
        video.classList.toggle(this.activeClass, Boolean(enabled && video === next));
      }
      this.current = next;
      return next;
    }

    clear() {
      for (const video of document.querySelectorAll('video')) {
        video.classList.remove(this.activeClass);
      }
      this.current = null;
    }
  }

  NS.VideoTarget = VideoTarget;
  NS.isVisibleVideo = isVisibleVideo;
})();

(() => {
  'use strict';

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};

  function createElement(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function styles() {
    return `
      :host {
        all: initial;
        position: fixed;
        z-index: 2147483646;
        display: block;
        pointer-events: none;
        font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      * { box-sizing: border-box; }
      .surface {
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        user-select: none;
      }
      .hit-area {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 44px;
        transform: translateX(var(--edge-shift, -50%));
        pointer-events: auto;
        cursor: ew-resize;
        touch-action: none;
      }
      .handle {
        appearance: none;
        position: absolute;
        left: 50%;
        top: 50%;
        width: 20px;
        height: 28px;
        transform: translate(var(--edge-shift, -50%), -50%) scale(.94);
        padding: 0;
        border: 0;
        background: transparent;
        color: rgba(255,255,255,.9);
        opacity: 0;
        cursor: ew-resize;
        transition: opacity 180ms ease, transform 140ms ease, color 140ms ease;
      }
      .handle::before,
      .handle::after {
        content: '';
        position: absolute;
        top: 6px;
        bottom: 6px;
        width: 5px;
        border-top: 1px solid currentColor;
        border-bottom: 1px solid currentColor;
        filter: drop-shadow(0 1px 2px rgba(0,0,0,.9));
      }
      .handle::before {
        left: 1px;
        border-left: 1px solid currentColor;
      }
      .handle::after {
        right: 1px;
        border-right: 1px solid currentColor;
      }
      .surface.visible .handle,
      .surface.hovering .handle { opacity: .78; }
      .surface.dragging .handle {
        opacity: 1;
        color: #fff;
        transform: translate(var(--edge-shift, -50%), -50%) scale(1.04);
      }
      .surface.snapped .handle { color: #fff; }
      .handle:focus-visible {
        opacity: 1;
        outline: 2px solid rgba(255,255,255,.9);
        outline-offset: 3px;
      }
    `;
  }

  class SplitView {
    constructor({ hostId, getVideo, onPosition, onSwap, onCommit }) {
      this.hostId = hostId;
      this.getVideo = getVideo;
      this.onPosition = onPosition;
      this.onSwap = onSwap;
      this.onCommit = onCommit;
      this.host = null;
      this.shadow = null;
      this.enabled = false;
      this.targetPosition = 50;
      this.displayedPosition = 50;
      this.drag = null;
      this.hovering = false;
      this.timer = 0;
      this.animationFrame = 0;
      this.boundMove = event => this.onPointerMove(event);
      this.boundEnd = event => this.endDrag(event);
    }

    ensure() {
      if (this.host?.isConnected && this.shadow) return;
      this.host = document.getElementById(this.hostId) || document.createElement('div');
      this.host.id = this.hostId;

      if (!this.host.shadowRoot) {
        this.shadow = this.host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = styles();
        this.shadow.append(style);

        const surface = createElement('div', 'surface');
        const hitArea = createElement('div', 'hit-area');
        const handle = createElement('button', 'handle');
        handle.type = 'button';
        handle.setAttribute('aria-label', 'Split View handle');
        handle.title = 'Drag to compare. Right-click to swap. Double-click to center.';
        hitArea.append(handle);
        surface.append(hitArea);
        this.shadow.append(surface);

        hitArea.addEventListener('pointerenter', () => {
          this.hovering = true;
          surface.classList.add('hovering');
          this.show(true);
        });
        hitArea.addEventListener('pointerleave', () => {
          this.hovering = false;
          if (!this.drag) surface.classList.remove('hovering');
          this.show(false);
        });
        hitArea.addEventListener('pointerdown', event => this.beginDrag(event));
        hitArea.addEventListener('contextmenu', event => {
          event.preventDefault();
          event.stopPropagation();
          this.onSwap?.();
          this.show(false);
        });
        hitArea.addEventListener('dblclick', event => {
          event.preventDefault();
          event.stopPropagation();
          this.setPosition(50, { immediate: false, snap: false });
          this.show(false);
          this.onCommit?.();
        });
        handle.addEventListener('keydown', event => this.onKeyDown(event));

        for (const type of ['click', 'mousedown', 'mouseup', 'contextmenu']) {
          this.host.addEventListener(type, event => event.stopPropagation());
        }
      } else {
        this.shadow = this.host.shadowRoot;
      }

      this.mount();
    }

    mount() {
      if (!this.host) return;
      const fullscreen = document.fullscreenElement;
      const directVideoFullscreen = Boolean(fullscreen && fullscreen.tagName === 'VIDEO');

      // A normal fullscreen player container can own the split handle directly.
      // When the VIDEO itself is the fullscreen element it cannot contain HTML,
      // so move the handle into Chromium's top layer as a manual popover.
      if (fullscreen && !directVideoFullscreen) {
        try { if (this.host.matches(':popover-open')) this.host.hidePopover(); } catch (_) {}
        this.host.removeAttribute('popover');
        if (this.host.parentNode !== fullscreen) fullscreen.appendChild(this.host);
        return;
      }

      if (directVideoFullscreen) {
        const target = document.documentElement;
        if (this.host.parentNode !== target) target.appendChild(this.host);
        if (typeof this.host.showPopover === 'function') {
          try {
            if (!this.host.hasAttribute('popover')) this.host.setAttribute('popover', 'manual');
            if (!this.host.matches(':popover-open')) this.host.showPopover();
          } catch (_) {}
        }
        return;
      }

      try { if (this.host.matches(':popover-open')) this.host.hidePopover(); } catch (_) {}
      this.host.removeAttribute('popover');
      const target = document.body || document.documentElement;
      if (this.host.parentNode !== target) target.appendChild(this.host);
    }

    setEnabled(enabled) {
      this.enabled = Boolean(enabled);
      if (this.enabled) {
        this.ensure();
        this.startAnimation();
        requestAnimationFrame(() => this.show(false));
      } else {
        this.stopAnimation();
      }
      this.update();
    }

    setPosition(value, { immediate = false, snap = true } = {}) {
      const clamped = Math.max(0, Math.min(100, Number(value) || 0));
      this.targetPosition = snap ? this.snap(clamped) : clamped;
      if (immediate) this.displayedPosition = this.targetPosition;
      const isSnapped = [25, 50, 75].some(point => Math.abs(this.targetPosition - point) < 0.001);
      this.shadow?.querySelector('.surface')?.classList.toggle('snapped', isSnapped);
      this.startAnimation();
    }

    snap(value) {
      const point = [25, 50, 75].find(target => Math.abs(value - target) <= 2.2);
      return point ?? value;
    }

    show(persist = false) {
      clearTimeout(this.timer);
      const surface = this.shadow?.querySelector('.surface');
      surface?.classList.add('visible');
      if (persist) return;
      this.timer = window.setTimeout(() => {
        if (!this.drag && !this.hovering) surface?.classList.remove('visible', 'snapped');
      }, 2000);
    }

    beginDrag(event) {
      if (!this.enabled || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      this.drag = { pointerId: event.pointerId };
      this.shadow?.querySelector('.surface')?.classList.add('dragging', 'visible');
      this.updateFromPointer(event.clientX);
      document.addEventListener('pointermove', this.boundMove, true);
      document.addEventListener('pointerup', this.boundEnd, true);
      document.addEventListener('pointercancel', this.boundEnd, true);
    }

    onPointerMove(event) {
      if (!this.drag || event.pointerId !== this.drag.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      this.updateFromPointer(event.clientX);
    }

    endDrag(event) {
      if (!this.drag || (event?.pointerId !== undefined && event.pointerId !== this.drag.pointerId)) return;
      this.drag = null;
      const surface = this.shadow?.querySelector('.surface');
      surface?.classList.remove('dragging');
      if (!this.hovering) surface?.classList.remove('hovering');
      document.removeEventListener('pointermove', this.boundMove, true);
      document.removeEventListener('pointerup', this.boundEnd, true);
      document.removeEventListener('pointercancel', this.boundEnd, true);
      this.show(false);
      this.onCommit?.();
    }

    updateFromPointer(clientX) {
      const video = this.getVideo?.();
      if (!video) return;
      const rect = video.getBoundingClientRect();
      if (!rect.width) return;
      this.setPosition(((clientX - rect.left) / rect.width) * 100);
    }

    onKeyDown(event) {
      let next = this.targetPosition;
      const step = event.shiftKey ? 5 : 1;
      if (event.key === 'ArrowLeft') next -= step;
      else if (event.key === 'ArrowRight') next += step;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = 100;
      else return;
      event.preventDefault();
      event.stopPropagation();
      this.setPosition(next);
      this.show(false);
      this.onCommit?.();
    }

    update() {
      if (!this.host) return;
      if (!this.enabled) {
        this.host.style.display = 'none';
        return;
      }

      this.mount();
      const video = this.getVideo?.();
      if (!video) {
        this.host.style.display = 'none';
        return;
      }

      const rect = video.getBoundingClientRect();
      this.host.style.display = 'block';
      this.host.style.left = `${rect.left}px`;
      this.host.style.top = `${rect.top}px`;
      this.host.style.width = `${rect.width}px`;
      this.host.style.height = `${rect.height}px`;

      const position = Math.max(0, Math.min(100, this.displayedPosition));
      const edgeShift = position <= 0.5 ? '0%' : position >= 99.5 ? '-100%' : '-50%';
      const hit = this.shadow?.querySelector('.hit-area');
      const handle = this.shadow?.querySelector('.handle');
      if (hit) {
        hit.style.left = `${position}%`;
        hit.style.setProperty('--edge-shift', edgeShift);
      }
      if (handle) {
        handle.style.setProperty('--edge-shift', edgeShift);
        handle.setAttribute('aria-label', `Split View at ${Math.round(position)} percent`);
      }
    }

    animate() {
      this.animationFrame = 0;
      if (!this.enabled) return;
      const difference = this.targetPosition - this.displayedPosition;
      if (Math.abs(difference) > 0.015) {
        this.displayedPosition += difference * 0.34;
        if (Math.abs(this.targetPosition - this.displayedPosition) < 0.015) {
          this.displayedPosition = this.targetPosition;
        }
        this.onPosition?.(this.displayedPosition);
      }
      this.update();
      this.animationFrame = requestAnimationFrame(() => this.animate());
    }

    startAnimation() {
      if (!this.enabled || this.animationFrame) return;
      this.animationFrame = requestAnimationFrame(() => this.animate());
    }

    stopAnimation() {
      if (this.animationFrame) cancelAnimationFrame(this.animationFrame);
      this.animationFrame = 0;
      clearTimeout(this.timer);
      this.timer = 0;
      this.drag = null;
      this.hovering = false;
      this.shadow?.querySelector('.surface')?.classList.remove('visible', 'hovering', 'dragging', 'snapped');
      if (this.host) {
        try { if (this.host.matches(':popover-open')) this.host.hidePopover(); } catch (_) {}
        this.host.removeAttribute('popover');
        this.host.style.display = 'none';
      }
    }
  }

  NS.SplitView = SplitView;
})();

(() => {
  'use strict';

  const NS = globalThis.CineScanFalseColor = globalThis.CineScanFalseColor || {};
  const APP_VERSION = '0.7';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function stopPropagation(node) {
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) {
      node.addEventListener(type, event => event.stopPropagation());
    }
  }


  function selectOptionForCurrentPreset(shadow, presetId) {
    if (!shadow) return null;
    return [...shadow.querySelectorAll('select option')].find(option => option.value === presetId) || null;
  }

  function panelStyles() {
    return `
      :host {
        all: initial;
        position: fixed;
        right: 22px;
        bottom: 82px;
        z-index: 2147483647;
        display: block;
        pointer-events: auto;
        color: #f4f4f5;
        font-family: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      * { box-sizing: border-box; }
      button, input, select { font: inherit; }
      button { -webkit-tap-highlight-color: transparent; }
      .panel {
        --scale-height: 300px;
        width: 362px;
        background: rgba(12, 12, 13, 0.95);
        border: 1px solid rgba(255,255,255,0.12);
        border-radius: 7px;
        box-shadow: 0 20px 60px rgba(0,0,0,0.48), inset 0 1px rgba(255,255,255,0.04);
        overflow: hidden;
        backdrop-filter: blur(18px) saturate(1.15);
        -webkit-backdrop-filter: blur(18px) saturate(1.15);
      }
      .panel.precision {
        --scale-height: 590px;
        width: 470px;
      }
      .header {
        height: 42px;
        padding: 0 8px 0 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 1px solid rgba(255,255,255,0.08);
      }
      .header-actions { display: flex; align-items: center; gap: 4px; }
      .title-group { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
      .title {
        font-size: 10px;
        line-height: 1;
        font-weight: 760;
        letter-spacing: .16em;
        color: rgba(255,255,255,.74);
      }
      .version {
        font-size: 8px;
        line-height: 1;
        font-weight: 650;
        letter-spacing: .08em;
        color: rgba(255,255,255,.28);
      }
      .header-button {
        appearance: none;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: rgba(255,255,255,.48);
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
      }
      .header-button:hover:not(:disabled) { background: rgba(255,255,255,.08); color: #fff; }
      .header-button:disabled { opacity: .38; cursor: default; }
      .launcher {
        appearance: none;
        width: 42px;
        height: 34px;
        border: 1px solid rgba(255,255,255,.18);
        border-radius: 5px;
        background: rgba(12,12,13,.94);
        box-shadow: 0 12px 34px rgba(0,0,0,.4);
        color: #fff;
        cursor: pointer;
        font: 760 10px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        letter-spacing: .12em;
        backdrop-filter: blur(14px);
      }
      .launcher:hover { background: rgba(30,30,32,.96); }
      .toolbar {
        display: grid;
        grid-template-columns: 1.1fr .7fr 1fr;
        gap: 4px;
        padding: 7px;
        background: rgba(255,255,255,.035);
      }
      .tool-button, .small-button, .mode-button, .icon-button {
        appearance: none;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: rgba(255,255,255,.62);
        cursor: pointer;
        transition: background 110ms ease, color 110ms ease, transform 110ms ease, opacity 110ms ease;
      }
      .tool-button {
        appearance: none;
        height: 32px;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: rgba(255,255,255,.5);
        cursor: pointer;
        font-size: 9px;
        font-weight: 740;
        letter-spacing: .06em;
        transition: background 110ms ease, color 110ms ease, transform 110ms ease;
      }
      .tool-button:hover, .small-button:hover, .mode-button:hover, .icon-button:hover {
        background: rgba(255,255,255,.08);
        color: #fff;
      }
      .tool-button:active, .small-button:active, .mode-button:active, .icon-button:active { transform: scale(.98); }
      .tool-button.active { background: rgba(255,255,255,.15); color: #fff; }

      .body {
        display: grid;
        grid-template-columns: 104px 1fr;
        gap: 14px;
        padding: 14px;
      }
      .panel.precision .body { grid-template-columns: 118px 1fr; gap: 18px; }
      .scale-column { min-width: 0; }
      .scale-title {
        margin: 0 0 8px 34px;
        font: 650 9px/1 Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: .12em;
        color: rgba(255,255,255,.4);
      }
      .scale-wrap { position: relative; width: 104px; height: var(--scale-height); user-select: none; }
      .panel.precision .scale-wrap { width: 118px; }
      .scale-bar {
        position: absolute;
        left: 34px;
        top: 0;
        width: 38px;
        height: var(--scale-height);
        border-radius: 1px;
        border: 1px solid rgba(255,255,255,.32);
        box-shadow: inset 0 0 0 1px rgba(0,0,0,.2);
        overflow: hidden;
        cursor: crosshair;
      }
      .panel.precision .scale-bar { width: 46px; }
      .scale-grid {
        position: absolute;
        inset: 0;
        pointer-events: none;
        background: repeating-linear-gradient(to top, transparent 0, transparent calc(10% - 1px), rgba(255,255,255,.22) calc(10% - 1px), rgba(255,255,255,.22) 10%);
        mix-blend-mode: overlay;
      }
      .axis-label {
        position: absolute;
        left: 0;
        width: 28px;
        transform: translateY(-50%);
        text-align: right;
        font: 520 9px/1 Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums;
        color: rgba(255,255,255,.42);
      }
      .axis-label.top { transform: translateY(0); }
      .axis-label.bottom { transform: translateY(-100%); }
      .color-point {
        position: absolute;
        left: 68px;
        width: 36px;
        height: 18px;
        margin-top: -9px;
        padding: 0;
        border: 0;
        background: transparent;
        color: rgba(255,255,255,.68);
        cursor: ns-resize;
        z-index: 3;
      }
      .panel.precision .color-point { left: 78px; width: 40px; }
      .color-point::before {
        content: '';
        position: absolute;
        left: -34px;
        top: 8px;
        width: 36px;
        height: 1px;
        background: rgba(255,255,255,.58);
      }
      .panel.precision .color-point::before { left: -44px; width: 46px; }
      .color-point::after {
        content: '';
        position: absolute;
        left: -2px;
        top: 5px;
        width: 7px;
        height: 7px;
        border: 1px solid rgba(255,255,255,.9);
        background: #111;
      }
      .color-point span {
        position: absolute;
        left: 10px;
        top: 3px;
        opacity: 0;
        font: 620 9px/1 Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums;
      }
      .color-point.selected span { opacity: 1; }
      .color-point.selected::after { background: #fff; box-shadow: 0 0 0 2px rgba(0,0,0,.65); }
      .color-point.endpoint { cursor: pointer; }
      .controls { min-width: 0; }
      .control-label {
        display: block;
        margin-bottom: 6px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: .11em;
        text-transform: uppercase;
        color: rgba(255,255,255,.4);
      }
      .preset-row { display: grid; grid-template-columns: 1fr 34px; gap: 5px; }
      select, .text-input, .number-input {
        width: 100%;
        height: 34px;
        border: 1px solid rgba(255,255,255,.12);
        border-radius: 4px;
        outline: none;
        background: rgba(255,255,255,.055);
        color: #f6f6f6;
      }
      select { padding: 0 9px; font-size: 11px; }
      select option { color: #111; background: #fff; }
      .text-input { padding: 0 9px; font-size: 11px; }
      .number-input { padding: 0 7px; font: 620 11px/1 Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
      select:focus, .text-input:focus, .number-input:focus { border-color: rgba(255,255,255,.42); }
      .small-button, .icon-button {
        height: 34px;
        border: 1px solid rgba(255,255,255,.1);
        background: rgba(255,255,255,.045);
        font-size: 10px;
        font-weight: 720;
      }
      .icon-button { width: 34px; font-size: 17px; line-height: 1; }
      .edit-button { width: 100%; margin-top: 7px; }
      .editor { margin-top: 13px; padding-top: 13px; border-top: 1px solid rgba(255,255,255,.09); }
      .editor.hidden { display: none; }
      .field { margin-top: 10px; }
      .save-wrap { margin-top: 8px; }
      .save-button {
        width: 100%;
        height: 36px;
        border: 0;
        border-radius: 4px;
        background: #f3f3f3;
        color: #111214;
        cursor: pointer;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: .06em;
        text-transform: uppercase;
      }
      .save-button:disabled { background: rgba(255,255,255,.09); color: rgba(255,255,255,.42); cursor: default; }
      .save-status { margin-top: 5px; text-align: center; font-size: 8px; color: rgba(255,255,255,.32); }
      .mode-row { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
      .mode-button {
        height: 30px;
        border: 1px solid rgba(255,255,255,.1);
        font-size: 9px;
        font-weight: 730;
        letter-spacing: .08em;
        text-transform: uppercase;
      }
      .mode-button.active { background: rgba(255,255,255,.16); color: #fff; }
      .point-editor { display: grid; grid-template-columns: 40px 1fr; gap: 7px; }
      .color-input {
        appearance: none;
        width: 40px;
        height: 34px;
        padding: 0;
        border: 1px solid rgba(255,255,255,.16);
        border-radius: 3px;
        background: none;
        overflow: hidden;
        cursor: pointer;
      }
      .color-input::-webkit-color-swatch-wrapper { padding: 0; }
      .color-input::-webkit-color-swatch { border: 0; }
      .point-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-top: 7px; }
      .danger { color: rgba(255,160,160,.9); }
      .small-button:disabled { opacity: .3; cursor: default; }
      .hint { margin: 9px 0 0; font-size: 9px; line-height: 1.45; color: rgba(255,255,255,.35); }
      .panel.adding-point .scale-bar { cursor: copy; box-shadow: inset 0 0 0 1px rgba(255,255,255,.55); }
      .small-button.active { background: rgba(255,255,255,.16); color: #fff; }
      .footer {
        min-height: 28px;
        padding: 7px 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-top: 1px solid rgba(255,255,255,.07);
        text-align: center;
        font: 560 8px/1.35 Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        letter-spacing: .08em;
        color: rgba(255,255,255,.24);
      }
      .locked-note {
        margin-top: 10px;
        padding: 8px;
        border: 1px solid rgba(255,255,255,.08);
        border-radius: 4px;
        background: rgba(255,255,255,.035);
        font-size: 9px;
        line-height: 1.45;
        color: rgba(255,255,255,.38);
      }
      .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }

      :host([data-cinescan-embedded="true"]) {
        position: static !important;
        inset: auto !important;
        width: 100% !important;
        z-index: auto !important;
        display: block !important;
        color: #f4f4f5;
      }
      :host([data-cinescan-embedded="true"]) .panel {
        width: 100% !important;
        max-width: none !important;
        border: 0 !important;
        border-radius: 0 !important;
        background: #111218 !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      :host([data-cinescan-embedded="true"]) .body,
      :host([data-cinescan-embedded="true"]) .controls,
      :host([data-cinescan-embedded="true"]) .scale-column {
        background: #111218 !important;
      }
      :host([data-cinescan-embedded="true"]) select,
      :host([data-cinescan-embedded="true"]) .text-input,
      :host([data-cinescan-embedded="true"]) .number-input,
      :host([data-cinescan-embedded="true"]) .small-button,
      :host([data-cinescan-embedded="true"]) .mode-button,
      :host([data-cinescan-embedded="true"]) .icon-button {
        background: #1a1b22 !important;
        border-color: rgba(255,255,255,.14) !important;
      }
      :host([data-cinescan-embedded="true"]) .header,
      :host([data-cinescan-embedded="true"]) .toolbar,
      :host([data-cinescan-embedded="true"]) .footer {
        display: none !important;
      }
      :host([data-cinescan-embedded="true"]) .body {
        grid-template-columns: 118px minmax(0, 1fr) !important;
        gap: 18px !important;
        padding: 12px 10px 14px !important;
      }
      :host([data-cinescan-embedded="true"]) .scale-wrap { width: 118px !important; }
      :host([data-cinescan-embedded="true"]) .scale-bar { width: 46px !important; }
      :host([data-cinescan-embedded="true"]) .color-point { left: 78px !important; width: 40px !important; }
      :host([data-cinescan-embedded="true"]) .color-point::before { left: -44px !important; width: 46px !important; }
`;
  }

  class FalseColorPanel {
    constructor({ hostId, app }) {
      this.hostId = hostId;
      this.app = app;
      this.host = null;
      this.shadow = null;
      this.dragState = null;
      this.boundDrag = event => this.onPointDrag(event);
      this.boundEnd = () => this.endPointDrag();
    }

    ensure() {
      this.host = document.getElementById(this.hostId) || document.createElement('div');
      this.host.id = this.hostId;

      if (!this.host.shadowRoot) {
        this.shadow = this.host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = panelStyles();
        this.shadow.append(style);
      } else {
        this.shadow = this.host.shadowRoot;
      }

      this.render();
      this.mount();
    }

    mount() {
      if (!this.host) return;
      const fullscreen = document.fullscreenElement;
      const target = fullscreen && fullscreen.tagName !== 'VIDEO'
        ? fullscreen
        : (document.body || document.documentElement);
      if (this.host.parentNode !== target) target.appendChild(this.host);
    }

    validateSelectedPoint() {
      const preset = this.app.store.current();
      if (!preset.points.some(point => point.id === this.app.selectedPointId)) {
        this.app.selectedPointId = this.app.store.getDefaultPointId();
      }
    }

    render() {
      if (!this.shadow) return;
      this.shadow.querySelector('.panel')?.remove();
      this.shadow.querySelector('.launcher')?.remove();

      if (this.app.panelClosed) {
        const launcher = element('button', 'launcher', 'FC');
        launcher.type = 'button';
        launcher.title = 'Open False Color controls';
        launcher.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          this.app.panelClosed = false;
          this.render();
        });
        stopPropagation(launcher);
        this.shadow.append(launcher);
        return;
      }

      this.validateSelectedPoint();
      const preset = this.app.store.current();
      const selectedPoint = this.app.store.getPoint(this.app.selectedPointId) || preset.points[0];
      const selectedIndex = preset.points.findIndex(point => point.id === selectedPoint.id);
      const isEndpoint = selectedIndex === 0 || selectedIndex === preset.points.length - 1;
      const precision = this.app.editorOpen || this.app.precisionView;

      const panel = element('section', `panel${precision ? ' precision' : ''}${this.app.addingPointMode ? ' adding-point' : ''}`);
      panel.setAttribute('aria-label', 'False Color controls');
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick']) {
        panel.addEventListener(type, event => event.stopPropagation());
      }

      panel.append(this.renderHeader(precision));
      panel.append(this.renderToolbar());

      const body = element('div', 'body');
      body.append(this.renderScale(preset, selectedPoint));
      body.append(this.renderControls(preset, selectedPoint, isEndpoint));
      panel.append(body);
      panel.append(element(
        'div',
        'footer',
        `FALSE COLOR TEST ${APP_VERSION} · ${preset.mode === 'hard' ? 'HARD COLOR ZONES' : 'SMOOTH COLOR MAP'} · ${precision ? 'PRECISION 0.1 IRE' : 'COMPACT PREVIEW'}`
      ));

      this.shadow.append(panel);
      this.updateSaveState();
    }

    renderHeader(precision) {
      const header = element('div', 'header');
      const titleGroup = element('div', 'title-group');
      titleGroup.append(element('div', 'title', 'FALSE COLOR'));
      titleGroup.append(element('div', 'version', `V${APP_VERSION}`));
      header.append(titleGroup);

      const actions = element('div', 'header-actions');
      const status = element('div', 'title', this.app.enabled ? (this.app.compareMode ? 'SPLIT VIEW' : 'ACTIVE') : 'OFF');
      status.style.color = this.app.enabled ? '#ffffff' : 'rgba(255,255,255,.28)';
      actions.append(status);

      const expand = element('button', 'header-button', precision ? '↙' : '↗');
      expand.type = 'button';
      expand.disabled = this.app.editorOpen;
      expand.title = this.app.editorOpen
        ? 'Precision View is automatic while editing'
        : (precision ? 'Compact View' : 'Precision View');
      expand.setAttribute('aria-label', expand.title);
      expand.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (this.app.editorOpen) return;
        this.app.precisionView = !this.app.precisionView;
        this.render();
      });
      actions.append(expand);

      const close = element('button', 'header-button', '×');
      close.type = 'button';
      close.title = 'Close panel';
      close.setAttribute('aria-label', 'Close False Color panel');
      close.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        this.app.panelClosed = true;
        this.render();
      });
      actions.append(close);
      header.append(actions);
      return header;
    }

    renderToolbar() {
      const toolbar = element('div', 'toolbar');

      const toggle = element('button', `tool-button${this.app.enabled ? ' active' : ''}`, this.app.enabled ? 'False Color On' : 'False Color');
      toggle.type = 'button';
      toggle.addEventListener('click', () => this.app.setEnabled(!this.app.enabled));
      toolbar.append(toggle);

      const full = element('button', `tool-button${this.app.enabled && !this.app.compareMode ? ' active' : ''}`, 'Full');
      full.type = 'button';
      full.addEventListener('click', () => {
        if (!this.app.enabled) this.app.setEnabled(true, { render: false });
        this.app.setCompareMode(false);
      });
      toolbar.append(full);

      const split = element('button', `tool-button${this.app.compareMode ? ' active' : ''}`, 'Split View');
      split.type = 'button';
      split.title = 'Drag the bracket; right-click it to swap sides.';
      split.addEventListener('click', () => this.app.setCompareMode(true));
      toolbar.append(split);
      return toolbar;
    }

    renderScale(preset, selectedPoint) {
      const column = element('div', 'scale-column');
      column.append(element('div', 'scale-title', 'IRE'));
      const wrap = element('div', 'scale-wrap');

      for (let value = 100; value >= 0; value -= 10) {
        const label = element('div', `axis-label${value === 100 ? ' top' : value === 0 ? ' bottom' : ''}`, String(value));
        label.style.top = `${100 - value}%`;
        wrap.append(label);
      }

      const bar = element('div', 'scale-bar');
      bar.style.background = NS.gradientCss(preset);
      bar.append(element('div', 'scale-grid'));
      bar.title = preset.locked
        ? 'Create or edit a custom scale to add Color Points'
        : (this.app.addingPointMode ? 'Click anywhere to place the new Color Point' : 'Double-click to add a Color Point');
      bar.addEventListener('click', event => {
        if (preset.locked || !this.app.addingPointMode || event.detail > 1) return;
        this.placePointFromEvent(event, bar);
      });
      bar.addEventListener('dblclick', event => {
        if (preset.locked) return;
        event.preventDefault();
        this.placePointFromEvent(event, bar);
      });
      wrap.append(bar);

      for (let index = 0; index < preset.points.length; index += 1) {
        const point = preset.points[index];
        const endpoint = index === 0 || index === preset.points.length - 1;
        const handle = element('button', `color-point${point.id === selectedPoint.id ? ' selected' : ''}${endpoint ? ' endpoint' : ''}`);
        handle.type = 'button';
        handle.dataset.pointId = point.id;
        handle.style.top = `${100 - point.value}%`;
        handle.title = endpoint
          ? `${NS.formatIre(point.value)} IRE endpoint`
          : `Drag Color Point at ${NS.formatIre(point.value)} IRE`;
        handle.append(element('span', '', NS.formatIre(point.value)));
        handle.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          this.app.selectedPointId = point.id;
          this.render();
        });
        handle.addEventListener('pointerdown', event => this.beginPointDrag(event, point.id));
        wrap.append(handle);
      }

      column.append(wrap);
      return column;
    }

    placePointFromEvent(event, bar) {
      const rect = bar.getBoundingClientRect();
      const value = NS.roundIre(100 - (((event.clientY - rect.top) / rect.height) * 100), 0.1);
      const point = this.app.store.addPoint(value);
      if (!point) return;
      this.app.selectedPointId = point.id;
      this.app.addingPointMode = false;
      this.app.presetChanged({ render: true });
    }

    renderControls(preset, selectedPoint, isEndpoint) {
      const controls = element('div', 'controls');
      controls.append(element('label', 'control-label', 'Scale'));

      const presetRow = element('div', 'preset-row');
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'False Color scale');
      for (const optionPreset of this.app.store.all()) {
        const option = document.createElement('option');
        option.value = optionPreset.id;
        option.textContent = optionPreset.name;
        option.selected = optionPreset.id === this.app.store.selectedId;
        select.append(option);
      }
      select.addEventListener('change', () => this.app.selectPreset(select.value));
      select.addEventListener('contextmenu', event => this.app.openPresetContextMenu?.(event));
      presetRow.append(select);

      const addScale = element('button', 'icon-button', '+');
      addScale.type = 'button';
      addScale.title = 'Create custom scale from the selected scale';
      addScale.addEventListener('click', () => this.app.createCustomScale());
      presetRow.append(addScale);
      controls.append(presetRow);

      const edit = element('button', 'small-button edit-button', this.app.editorOpen ? 'Done Editing' : 'Edit Scale');
      edit.type = 'button';
      edit.addEventListener('click', () => this.app.toggleEditor());
      controls.append(edit);

      if (this.app.editorOpen) controls.append(this.renderEditor(preset, selectedPoint, isEndpoint));
      return controls;
    }

    renderEditor(preset, selectedPoint, isEndpoint) {
      const editor = element('div', 'editor');

      if (preset.locked) {
        editor.append(element('div', 'locked-note', 'Built-in scales are protected. Press + or Edit Scale to duplicate the selected scale as an editable custom scale.'));
        return editor;
      }

      const nameField = element('div', 'field');
      nameField.append(element('label', 'control-label', 'Custom name'));
      const nameInput = document.createElement('input');
      nameInput.className = 'text-input';
      nameInput.type = 'text';
      nameInput.maxLength = 32;
      nameInput.value = preset.name;
      nameInput.addEventListener('input', () => {
        this.app.store.renameCurrent(nameInput.value);
        const option = selectOptionForCurrentPreset(this.shadow, this.app.store.selectedId);
        if (option) option.textContent = this.app.store.current().name;
        this.app.markDirty();
      });
      nameField.append(nameInput);
      editor.append(nameField);

      const saveWrap = element('div', 'save-wrap');
      const save = element('button', 'save-button', this.app.dirty ? 'Save Scale' : 'Saved');
      save.type = 'button';
      save.dataset.action = 'save-scale';
      save.disabled = !this.app.dirty;
      save.addEventListener('click', () => this.app.savePresets());
      saveWrap.append(save);
      const status = element('div', 'save-status', this.app.dirty ? 'Unsaved changes' : 'All changes saved');
      status.dataset.role = 'save-status';
      saveWrap.append(status);
      editor.append(saveWrap);

      const transition = element('div', 'field');
      transition.append(element('label', 'control-label', 'Transition'));
      const modeRow = element('div', 'mode-row');
      for (const mode of ['smooth', 'hard']) {
        const modeButton = element('button', `mode-button${preset.mode === mode ? ' active' : ''}`, mode === 'smooth' ? 'Smooth' : 'Bands');
        modeButton.type = 'button';
        modeButton.addEventListener('click', () => {
          this.app.store.setMode(mode);
          this.app.presetChanged({ render: true });
        });
        modeRow.append(modeButton);
      }
      transition.append(modeRow);
      editor.append(transition);

      const pointField = element('div', 'field');
      pointField.append(element('label', 'control-label', 'Selected Color Point'));
      const pointEditor = element('div', 'point-editor');
      const color = document.createElement('input');
      color.type = 'color';
      color.className = 'color-input';
      color.value = selectedPoint.color;
      color.setAttribute('aria-label', 'Selected Color Point color');
      color.addEventListener('input', () => {
        this.app.store.setPointColor(selectedPoint.id, color.value);
        this.app.presetChanged({ render: false });
      });
      pointEditor.append(color);

      const number = document.createElement('input');
      number.className = 'number-input';
      number.type = 'number';
      number.min = isEndpoint ? selectedPoint.value : 0.1;
      number.max = isEndpoint ? selectedPoint.value : 99.9;
      number.step = '0.1';
      number.value = NS.formatIre(selectedPoint.value);
      number.disabled = isEndpoint;
      number.setAttribute('aria-label', 'Selected Color Point IRE value');
      number.addEventListener('change', () => {
        this.app.store.movePoint(selectedPoint.id, Number(number.value));
        this.app.presetChanged({ render: true });
      });
      number.addEventListener('wheel', event => {
        if (isEndpoint) return;
        event.preventDefault();
        const amount = event.shiftKey ? 5 : 0.1;
        const next = selectedPoint.value + (event.deltaY < 0 ? amount : -amount);
        this.app.store.movePoint(selectedPoint.id, next);
        this.app.presetChanged({ render: true });
      }, { passive: false });
      pointEditor.append(number);
      pointField.append(pointEditor);

      const actions = element('div', 'point-actions');
      const addPoint = element('button', `small-button${this.app.addingPointMode ? ' active' : ''}`, this.app.addingPointMode ? 'Click Scale…' : 'Add Color Point');
      addPoint.type = 'button';
      addPoint.addEventListener('click', () => {
        this.app.addingPointMode = !this.app.addingPointMode;
        this.render();
      });
      actions.append(addPoint);

      const deletePoint = element('button', 'small-button danger', 'Delete Point');
      deletePoint.type = 'button';
      deletePoint.disabled = isEndpoint || preset.points.length <= 2;
      deletePoint.addEventListener('click', () => {
        const index = preset.points.findIndex(point => point.id === selectedPoint.id);
        if (!this.app.store.deletePoint(selectedPoint.id)) return;
        this.app.selectedPointId = preset.points[Math.max(0, index - 1)]?.id || this.app.store.getDefaultPointId();
        this.app.presetChanged({ render: true });
      });
      actions.append(deletePoint);
      pointField.append(actions);
      pointField.append(element('p', 'hint', 'Drag a marker or type an exact IRE value. Add Color Point lets you click anywhere on the scale. Double-clicking the scale also adds one.'));
      editor.append(pointField);

      const deleteScale = element('button', 'small-button edit-button danger', 'Delete Custom Scale');
      deleteScale.type = 'button';
      deleteScale.addEventListener('click', () => this.app.deleteCustomScale());
      editor.append(deleteScale);
      return editor;
    }

    updateSaveState() {
      if (!this.shadow) return;
      const save = this.shadow.querySelector('[data-action="save-scale"]');
      const status = this.shadow.querySelector('[data-role="save-status"]');
      if (save) {
        save.disabled = !this.app.dirty;
        save.textContent = this.app.dirty ? 'Save Scale' : 'Saved';
      }
      if (status) status.textContent = this.app.dirty ? 'Unsaved changes' : 'All changes saved';
    }

    beginPointDrag(event, pointId) {
      event.preventDefault();
      event.stopPropagation();
      const preset = this.app.store.current();
      const point = preset.points.find(item => item.id === pointId);
      const index = preset.points.indexOf(point);
      this.app.selectedPointId = pointId;
      if (preset.locked || index <= 0 || index >= preset.points.length - 1) {
        this.render();
        return;
      }

      const bar = this.shadow.querySelector('.scale-bar');
      if (!bar) return;
      this.dragState = { pointId, bar };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      document.addEventListener('pointermove', this.boundDrag, true);
      document.addEventListener('pointerup', this.boundEnd, true);
      document.addEventListener('pointercancel', this.boundEnd, true);
    }

    onPointDrag(event) {
      if (!this.dragState) return;
      event.preventDefault();
      const rect = this.dragState.bar.getBoundingClientRect();
      const raw = 100 - (((event.clientY - rect.top) / rect.height) * 100);
      if (!this.app.store.movePoint(this.dragState.pointId, raw)) return;
      this.app.refreshFilter();
      this.app.markDirty();
      this.updateLiveScale();
    }

    endPointDrag() {
      if (!this.dragState) return;
      this.dragState = null;
      document.removeEventListener('pointermove', this.boundDrag, true);
      document.removeEventListener('pointerup', this.boundEnd, true);
      document.removeEventListener('pointercancel', this.boundEnd, true);
      this.render();
    }

    updateLiveScale() {
      const preset = this.app.store.current();
      const bar = this.shadow?.querySelector('.scale-bar');
      if (bar) bar.style.background = NS.gradientCss(preset);

      for (const handle of this.shadow?.querySelectorAll('.color-point[data-point-id]') || []) {
        const point = preset.points.find(item => item.id === handle.dataset.pointId);
        if (!point) continue;
        handle.style.top = `${100 - point.value}%`;
        const label = handle.querySelector('span');
        if (label) label.textContent = NS.formatIre(point.value);
        handle.classList.toggle('selected', point.id === this.app.selectedPointId);
      }

      const input = this.shadow?.querySelector('.number-input');
      const selected = this.app.store.getPoint(this.app.selectedPointId);
      if (input && selected && document.activeElement !== input) input.value = NS.formatIre(selected.value);
    }
  }

  NS.FalseColorPanel = FalseColorPanel;
})();

(() => {
  if (window.__FSO_LOADED__) return;
  window.__FSO_LOADED__ = true;

  // Keep per-video frame timing in the same scope as GIF/hotkey/video controls.
  // It must be initialized before any startup path can call ensureVideoFrameTiming().
  const videoFrameTiming = new WeakMap();

  const state = {
    appEnabled: false,
    toolbarOpen: false,
    overlayOn: false,
    falseColorOn: false,
    selectedMedia: null,
    overlay: "thirds",
    matte: "none",
    dimOutside: true,
    matteDim: 48,
    matteEdges: false,
    // Overlay opacity is independent of the False Color and Matte controls.
    lineOpacity: (() => {
      const saved = Number(localStorage.getItem("fso-overlay-opacity"));
      return localStorage.getItem("fso-overlay-opacity") === null || !Number.isFinite(saved)
        ? 0.95 : Math.max(0, Math.min(1, saved));
    })(),
    lineWidth: 1.5,
    falseColorDataUrl: null,
    falseColorMode: "spectrum",
    ireScaleOn: false,
    ireScalePreferred: localStorage.getItem("fso-ire-scale-preferred") !== "0",
    falseColorOpacity: 0.92,
    falseColorLastKey: "",
    falseColorRefreshTimer: null,
    videoFitMode: "picture",
    ignoreBlackBarsBeta: false,
    activeVideoCropCache: new WeakMap(),
    falseColorVideoLoopStop: null,
    pickMode: false,
    drawBoxMode: false,
    manualRect: null,
    drawingRect: null,
    colorWeightOn: false,
    colorWeightLastKey: "",
    colorWeightLoopStop: null,
    colorWeightMaxSegments: 8,
    colorClippingOn: false,
    toolbarCollapsed: false,
    pillIdleTimer: null,
    favoriteDockIdleTimer: null,
    favoriteDockItems: [],
    chainImages: [],
    chainOpen: false,
    chainPreviewStop: null,
    colorWeightBetaEnabled: localStorage.getItem("fso-color-weight-beta") === "1",
    maxFalseTimer: null,
    maxColorTimer: null,
    colorWeightCaptureBusy: false,
    colorWeightManual: false,
    falseColorCaptureBusy: false,
    directFalseColorTarget: null,
    directFalseColorTargets: new Set(),
    directFalseColorOriginalStyles: new WeakMap(),
    multiSelectedMedia: new Set(),
    multiTargetRings: new Map(),
    targetSelectionCleared: false,
    directFalseColorSvg: null,
    directFalseColorFilter: null,
    directFalseColorSuspended: false,
    directFalseColorModeKey: "",
    drawPending: false,
    observerDebounceTimer: null,
    lastDockActivityAt: 0,
    customOverlayImage: null,
    customOverlayUrl: "",
    customOverlayName: "",
    screenshotFolder: localStorage.getItem("fso-screenshot-folder") || "CineScan",
    // New installs ask where to save; existing users keep their preference.
    screenshotAskEachTime: localStorage.getItem("fso-screenshot-ask") !== "0",
    screenshotSelectedPath: localStorage.getItem("fso-save-selected-path") || localStorage.getItem("fso-screenshot-selected-path") || localStorage.getItem("fso-gif-selected-path") || localStorage.getItem("fso-chain-selected-path") || "",
    screenshotCaptureType: ["clean", "overlay", "both"].includes(localStorage.getItem("fso-screenshot-capture-type")) ? localStorage.getItem("fso-screenshot-capture-type") : "clean",
    gifThumbnailTimelineEnabled: localStorage.getItem("fso-gif-thumbnail-timeline") === "1",
    frameJumpModifier: Math.max(2, Math.min(60, Math.round(Number(localStorage.getItem("fso-frame-jump-modifier") || 5) || 5))),
    quickGifSeconds: Math.max(0.5, Math.min(30, Number(localStorage.getItem("fso-quick-gif-seconds") || 3) || 3)),
    outputDestination: ["files", "bank", "both"].includes(localStorage.getItem("cinescan-output-destination")) ? localStorage.getItem("cinescan-output-destination") : "both",
    timelineFastIntervalsEnabled: localStorage.getItem("fso-timeline-fast-intervals") === "1",
    timelineCaptureWasActive: false
  };

  let sectionQuickToggleDefinitions = [];

  const CINESCAN_THEME_STORAGE_KEY = "cinescan-theme-v1";
  const CINESCAN_THEME_LAYOUT_STORAGE_KEY = "cinescan-theme-layout-v1";
  const CINESCAN_THEME_TOKENS = Object.freeze([
    { id: "background", label: "Background", css: "--cs-theme-background", value: [10, 12, 17, 100] },
    { id: "panel", label: "Main Panel", css: "--cs-theme-panel", value: [18, 21, 29, 100] },
    { id: "control", label: "Subpanels", css: "--cs-theme-control", value: [27, 30, 39, 100] },
    { id: "control-hover", label: "Hover Surface", css: "--cs-theme-control-hover", value: [36, 40, 52, 100] },
    { id: "text-strong", label: "General Text", css: "--cs-theme-text-strong", value: [250, 251, 255, 96] },
    { id: "text", label: "Info Text", css: "--cs-theme-text", value: [232, 235, 244, 80] },
    { id: "text-muted", label: "Muted Text", css: "--cs-theme-text-muted", value: [208, 213, 226, 50] },
    { id: "icons", label: "Icons", css: "--cs-theme-icons", value: [155, 108, 255, 100] },
    { id: "icon-tile", label: "Icon Tile", css: "--cs-theme-icon-tile", value: [155, 108, 255, 12] },
    { id: "accent", label: "Accent", css: "--cs-theme-accent", value: [155, 108, 255, 100] },
    { id: "hyper-accent", label: "Hyper Accent", css: "--cs-theme-hyper-accent", value: [185, 149, 255, 100] },
    { id: "status-live", label: "Live / Status", css: "--cs-theme-status-live", value: [103, 226, 123, 100] },
    { id: "sp-border", label: "SP Border", css: "--cs-theme-sp-border", value: [187, 199, 224, 14] },
    { id: "border", label: "Border", css: "--cs-theme-border", value: [187, 199, 224, 14] },
    { id: "glass-cast", label: "Glass Cast", css: "--cs-theme-glass-cast", value: [112, 82, 180, 100] },
    { id: "shadow", label: "Shadow", css: "--cs-theme-shadow", value: [0, 0, 0, 48] }
  ]);
  const CINESCAN_THEME_CATEGORIES = Object.freeze([
    { id: "panels", label: "Panels", tokens: ["background", "panel", "control", "control-hover"] },
    { id: "text", label: "Text", tokens: ["text-strong", "text", "text-muted"] },
    { id: "icons", label: "Icons", tokens: ["icons", "icon-tile"] },
    { id: "accents", label: "Accents", tokens: ["accent", "hyper-accent", "status-live"] },
    { id: "borders", label: "Borders", tokens: ["sp-border", "border"] },
    { id: "effects", label: "Effects", tokens: ["glass-cast", "shadow"] }
  ]);
  const CINESCAN_THEME_DEFAULT_CATEGORY_ORDER = CINESCAN_THEME_CATEGORIES.map(category => category.id);
  const CINESCAN_THEME_DEFAULT_CATEGORY_TOKENS = Object.freeze(Object.fromEntries(
    CINESCAN_THEME_CATEGORIES.map(category => [category.id, [...category.tokens]])
  ));

  const cloneDefaultTheme = () => Object.fromEntries(CINESCAN_THEME_TOKENS.map(item => [item.id, [...item.value]]));
  const cloneDefaultThemeCategoryTokens = () => Object.fromEntries(
    Object.entries(CINESCAN_THEME_DEFAULT_CATEGORY_TOKENS).map(([id, tokens]) => [id, [...tokens]])
  );
  let cinescanTheme = cloneDefaultTheme();
  let cinescanThemeCategoryOrder = [...CINESCAN_THEME_DEFAULT_CATEGORY_ORDER];
  let cinescanThemeCategoryTokens = cloneDefaultThemeCategoryTokens();

  function clampThemeChannel(value, min = 0, max = 255) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return min;
    return Math.min(max, Math.max(min, Math.round(numeric)));
  }

  function normalizeThemeValue(value, fallback) {
    if (!Array.isArray(value) || value.length < 3) return [...fallback];
    return [
      clampThemeChannel(value[0]),
      clampThemeChannel(value[1]),
      clampThemeChannel(value[2]),
      clampThemeChannel(value.length > 3 ? value[3] : 100, 0, 100)
    ];
  }

  function themeRgbToHex(value) {
    return `#${value.slice(0, 3).map(channel => clampThemeChannel(channel).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  }

  function themeHexToRgb(hex, alpha = 100) {
    const cleaned = String(hex || "").trim().replace(/^#/, "");
    if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
      clampThemeChannel(alpha, 0, 100)
    ];
  }

  function themeCssValue(value) {
    const [r, g, b, alpha] = normalizeThemeValue(value, [0, 0, 0, 100]);
    if (alpha >= 100) return `rgb(${r} ${g} ${b})`;
    return `rgb(${r} ${g} ${b} / ${(alpha / 100).toFixed(2)})`;
  }

  function applyCinescanTheme(theme = cinescanTheme) {
    const targets = [root, document.getElementById("cinescan-capture-timeline-root")].filter(Boolean);
    targets.forEach(target => {
      CINESCAN_THEME_TOKENS.forEach(definition => {
        target.style.setProperty(definition.css, themeCssValue(theme[definition.id] || definition.value));
      });
      if (target.id === "cinescan-capture-timeline-root") target.dataset.cinescanThemeReady = "1";
    });
  }

  function saveCinescanTheme() {
    try { localStorage.setItem(CINESCAN_THEME_STORAGE_KEY, JSON.stringify(cinescanTheme)); } catch (_) {}
    try { chrome.storage?.local?.set?.({ [CINESCAN_THEME_STORAGE_KEY]: cinescanTheme }); } catch (_) {}
  }

  function loadCinescanTheme() {
    const defaults = cloneDefaultTheme();
    try {
      const parsed = JSON.parse(localStorage.getItem(CINESCAN_THEME_STORAGE_KEY) || "null");
      if (parsed && typeof parsed === "object") {
        for (const definition of CINESCAN_THEME_TOKENS) {
          defaults[definition.id] = normalizeThemeValue(parsed[definition.id], definition.value);
        }
      }
    } catch (_) {}
    cinescanTheme = defaults;
    applyCinescanTheme();
    try {
      chrome.storage?.local?.get?.(CINESCAN_THEME_STORAGE_KEY, result => {
        const stored = result?.[CINESCAN_THEME_STORAGE_KEY];
        if (!stored || typeof stored !== "object") return;
        for (const definition of CINESCAN_THEME_TOKENS) {
          cinescanTheme[definition.id] = normalizeThemeValue(stored[definition.id], definition.value);
        }
        try { localStorage.setItem(CINESCAN_THEME_STORAGE_KEY, JSON.stringify(cinescanTheme)); } catch (_) {}
        applyCinescanTheme();
        renderThemeColorSettings();
      });
    } catch (_) {}
  }

  function normalizeThemeCategoryOrder(order) {
    const valid = new Set(CINESCAN_THEME_DEFAULT_CATEGORY_ORDER);
    const incoming = Array.isArray(order) ? order.filter(id => valid.has(id)) : [];
    return [...new Set([...incoming, ...CINESCAN_THEME_DEFAULT_CATEGORY_ORDER])];
  }

  function normalizeThemeCategoryTokens(layout) {
    const validTokens = new Set(CINESCAN_THEME_TOKENS.map(item => item.id));
    const result = Object.fromEntries(CINESCAN_THEME_DEFAULT_CATEGORY_ORDER.map(id => [id, []]));
    const assigned = new Set();
    for (const categoryId of CINESCAN_THEME_DEFAULT_CATEGORY_ORDER) {
      const incoming = Array.isArray(layout?.[categoryId]) ? layout[categoryId] : [];
      for (const tokenId of incoming) {
        if (!validTokens.has(tokenId) || assigned.has(tokenId)) continue;
        result[categoryId].push(tokenId);
        assigned.add(tokenId);
      }
    }
    for (const token of CINESCAN_THEME_TOKENS) {
      if (assigned.has(token.id)) continue;
      const defaultCategory = CINESCAN_THEME_CATEGORIES.find(category => category.tokens.includes(token.id))?.id || "panels";
      result[defaultCategory].push(token.id);
      assigned.add(token.id);
    }
    return result;
  }

  function loadThemeCategoryOrder() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CINESCAN_THEME_LAYOUT_STORAGE_KEY) || "null");
      cinescanThemeCategoryOrder = normalizeThemeCategoryOrder(parsed?.categoryOrder);
      cinescanThemeCategoryTokens = normalizeThemeCategoryTokens(parsed?.categoryTokens);
    } catch (_) {
      cinescanThemeCategoryOrder = [...CINESCAN_THEME_DEFAULT_CATEGORY_ORDER];
      cinescanThemeCategoryTokens = cloneDefaultThemeCategoryTokens();
    }
    try {
      chrome.storage?.local?.get?.(CINESCAN_THEME_LAYOUT_STORAGE_KEY, result => {
        const stored = result?.[CINESCAN_THEME_LAYOUT_STORAGE_KEY];
        if (!stored || typeof stored !== "object") return;
        cinescanThemeCategoryOrder = normalizeThemeCategoryOrder(stored.categoryOrder);
        cinescanThemeCategoryTokens = normalizeThemeCategoryTokens(stored.categoryTokens);
        const payload = { categoryOrder: cinescanThemeCategoryOrder, categoryTokens: cinescanThemeCategoryTokens };
        try { localStorage.setItem(CINESCAN_THEME_LAYOUT_STORAGE_KEY, JSON.stringify(payload)); } catch (_) {}
        renderThemeColorSettings();
      });
    } catch (_) {}
  }

  function saveThemeCategoryOrder() {
    const payload = {
      categoryOrder: normalizeThemeCategoryOrder(cinescanThemeCategoryOrder),
      categoryTokens: normalizeThemeCategoryTokens(cinescanThemeCategoryTokens)
    };
    cinescanThemeCategoryOrder = payload.categoryOrder;
    cinescanThemeCategoryTokens = payload.categoryTokens;
    try { localStorage.setItem(CINESCAN_THEME_LAYOUT_STORAGE_KEY, JSON.stringify(payload)); } catch (_) {}
    try { chrome.storage?.local?.set?.({ [CINESCAN_THEME_LAYOUT_STORAGE_KEY]: payload }); } catch (_) {}
  }

  function getThemeCategory(categoryId) {
    const category = CINESCAN_THEME_CATEGORIES.find(item => item.id === categoryId);
    if (!category) return null;
    return { ...category, tokens: [...(cinescanThemeCategoryTokens[categoryId] || [])] };
  }

  function moveThemeToken(tokenId, targetCategoryId, targetIndex = null) {
    if (!CINESCAN_THEME_TOKENS.some(item => item.id === tokenId)) return;
    if (!CINESCAN_THEME_DEFAULT_CATEGORY_ORDER.includes(targetCategoryId)) return;
    const next = normalizeThemeCategoryTokens(cinescanThemeCategoryTokens);
    for (const categoryId of CINESCAN_THEME_DEFAULT_CATEGORY_ORDER) {
      next[categoryId] = next[categoryId].filter(id => id !== tokenId);
    }
    const target = next[targetCategoryId];
    const index = Number.isFinite(targetIndex) ? Math.max(0, Math.min(target.length, targetIndex)) : target.length;
    target.splice(index, 0, tokenId);
    cinescanThemeCategoryTokens = next;
    saveThemeCategoryOrder();
    closeThemeLivePicker();
    renderThemeColorSettings();
  }

  function updateThemeLayoutSummary() {
    const summary = root.querySelector("#fso-theme-layout-summary");
    if (!summary) return;
    summary.textContent = cinescanThemeCategoryOrder
      .map(id => getThemeCategory(id)?.label)
      .filter(Boolean)
      .join("  →  ");
  }

  function themeArrangementReport() {
    const lines = ["CineScan Theme Arrangement"];
    cinescanThemeCategoryOrder.forEach((categoryId, index) => {
      const category = getThemeCategory(categoryId);
      if (!category) return;
      lines.push(`${index + 1}. ${category.label}`);
      category.tokens.forEach(tokenId => {
        const definition = CINESCAN_THEME_TOKENS.find(item => item.id === tokenId);
        if (!definition) return;
        const value = normalizeThemeValue(cinescanTheme[tokenId], definition.value);
        lines.push(`   - ${definition.label}: ${value[0]}, ${value[1]}, ${value[2]}${value[3] < 100 ? ` @ ${value[3]}%` : ""}`);
      });
    });
    return lines.join("\n");
  }

  function moveThemeCategory(categoryId, delta) {
    const order = [...cinescanThemeCategoryOrder];
    const index = order.indexOf(categoryId);
    if (index < 0) return;
    const nextIndex = Math.max(0, Math.min(order.length - 1, index + delta));
    if (nextIndex === index) return;
    order.splice(index, 1);
    order.splice(nextIndex, 0, categoryId);
    cinescanThemeCategoryOrder = order;
    saveThemeCategoryOrder();
    closeThemeLivePicker();
    renderThemeColorSettings();
  }

  function matchThemeCategory(categoryId) {
    const category = getThemeCategory(categoryId);
    if (!category?.tokens?.length) return;
    const sourceId = category.tokens[0];
    const sourceDefinition = CINESCAN_THEME_TOKENS.find(item => item.id === sourceId);
    if (!sourceDefinition) return;
    const sourceValue = normalizeThemeValue(cinescanTheme[sourceId], sourceDefinition.value);
    category.tokens.forEach(tokenId => {
      const definition = CINESCAN_THEME_TOKENS.find(item => item.id === tokenId);
      if (!definition) return;
      cinescanTheme[tokenId] = normalizeThemeValue(sourceValue, definition.value);
    });
    applyCinescanTheme();
    saveCinescanTheme();
    closeThemeLivePicker();
    renderThemeColorSettings();
    showAppNotice(`${category.label} colors matched`);
  }

  const CINESCAN_THEME_COLLAPSED_STORAGE_KEY = "fso-theme-collapsed-categories";
  let cinescanThemeCollapsedCategories = (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(CINESCAN_THEME_COLLAPSED_STORAGE_KEY) || "[]");
      return new Set(Array.isArray(parsed) ? parsed.filter(id => CINESCAN_THEME_DEFAULT_CATEGORY_ORDER.includes(id)) : []);
    } catch (_) { return new Set(); }
  })();

  function saveThemeCollapsedCategories() {
    try { localStorage.setItem(CINESCAN_THEME_COLLAPSED_STORAGE_KEY, JSON.stringify(Array.from(cinescanThemeCollapsedCategories))); } catch (_) {}
  }

  function setThemeCategoryCollapsed(categoryId, collapsed) {
    if (!CINESCAN_THEME_DEFAULT_CATEGORY_ORDER.includes(categoryId)) return;
    if (collapsed) cinescanThemeCollapsedCategories.add(categoryId);
    else cinescanThemeCollapsedCategories.delete(categoryId);
    saveThemeCollapsedCategories();
    const group = root.querySelector(`.fso-theme-category[data-theme-category-id="${categoryId}"]`);
    if (group) {
      group.classList.toggle("fso-theme-category-collapsed", collapsed);
      group.querySelector(".fso-theme-category-head")?.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }
    if (collapsed && activeThemeLivePicker?.closest(`.fso-theme-category[data-theme-category-id="${categoryId}"]`)) closeThemeLivePicker();
    requestAnimationFrame(updateSettingsScrollDebug);
  }

  function renderThemeColorSettings() {
    const list = root.querySelector("#fso-theme-color-list");
    if (!list) return;
    list.innerHTML = "";
    const categoryOrder = normalizeThemeCategoryOrder(cinescanThemeCategoryOrder);
    cinescanThemeCategoryOrder = categoryOrder;
    categoryOrder.forEach((categoryId, categoryIndex) => {
      const category = getThemeCategory(categoryId);
      if (!category) return;
      const group = document.createElement("section");
      const categoryCollapsed = cinescanThemeCollapsedCategories.has(category.id);
      group.className = `fso-theme-category${categoryCollapsed ? " fso-theme-category-collapsed" : ""}`;
      group.dataset.themeCategoryId = category.id;
      group.innerHTML = `
        <div class="fso-theme-category-head" role="button" tabindex="0" aria-expanded="${categoryCollapsed ? "false" : "true"}" data-theme-category-toggle="${category.id}">
          <div class="fso-theme-category-title-wrap">
            <span class="fso-theme-category-chevron" aria-hidden="true">›</span>
            <strong class="fso-theme-category-title">${category.label}</strong>
            <span class="fso-theme-category-count">${category.tokens.length}</span>
          </div>
          <div class="fso-theme-category-actions">
            <button type="button" class="fso-theme-category-match" data-theme-category-match="${category.id}" title="Make every ${category.label.toLowerCase()} color match the first color in this group">Match all</button>
            <button type="button" class="fso-theme-category-move" data-theme-category-move="-1" data-theme-category-id="${category.id}" aria-label="Move ${category.label} up" title="Move category up" ${categoryIndex === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="fso-theme-category-move" data-theme-category-move="1" data-theme-category-id="${category.id}" aria-label="Move ${category.label} down" title="Move category down" ${categoryIndex === categoryOrder.length - 1 ? "disabled" : ""}>↓</button>
          </div>
        </div>
        <div class="fso-theme-category-body"></div>`;
      const body = group.querySelector(".fso-theme-category-body");
      category.tokens.forEach(tokenId => {
        const definition = CINESCAN_THEME_TOKENS.find(item => item.id === tokenId);
        if (!definition) return;
        const value = normalizeThemeValue(cinescanTheme[definition.id], definition.value);
        cinescanTheme[definition.id] = value;
        const row = document.createElement("div");
        row.className = "fso-theme-color-row";
        row.dataset.themeId = definition.id;
        row.innerHTML = `
          <div class="fso-theme-color-head" draggable="true" data-theme-drag-id="${definition.id}" title="Drag from open space to rearrange ${definition.label}">
            <span class="fso-theme-color-label">${definition.label}</span>
            <button type="button" class="fso-theme-reset-one" title="Reset ${definition.label}" aria-label="Reset ${definition.label}">Reset</button>
          </div>
          <div class="fso-theme-color-controls">
            <button type="button" class="fso-theme-color-picker" aria-label="Open live ${definition.label} color picker" title="Drag to preview ${definition.label} live"><span class="fso-theme-color-swatch" style="background:${themeCssValue(value)}"></span></button>
            <input class="fso-theme-rgb" type="text" value="${value[0]}, ${value[1]}, ${value[2]}" spellcheck="false" aria-label="${definition.label} RGB color" title="RGB">
          </div>`;
        body.appendChild(row);
      });
      list.appendChild(group);
    });
    updateThemeLayoutSummary();
  }

  function syncThemeRow(row) {
    const id = row?.dataset.themeId;
    const definition = CINESCAN_THEME_TOKENS.find(item => item.id === id);
    if (!definition) return;
    const value = normalizeThemeValue(cinescanTheme[id], definition.value);
    const picker = row.querySelector(".fso-theme-color-picker");
    const swatch = row.querySelector(".fso-theme-color-swatch");
    const rgb = row.querySelector(".fso-theme-rgb");
    if (picker) picker.setAttribute("aria-label", `Open live ${definition.label} color picker`);
    if (swatch) swatch.style.background = themeCssValue(value);
    if (rgb) rgb.value = `${value[0]}, ${value[1]}, ${value[2]}`;
  }

  function commitThemeValue(id, value, { persist = true } = {}) {
    const definition = CINESCAN_THEME_TOKENS.find(item => item.id === id);
    if (!definition) return;
    cinescanTheme[id] = normalizeThemeValue(value, definition.value);
    applyCinescanTheme();
    if (persist) saveCinescanTheme();
  }

  function themeRgbToHsv(value) {
    const [r8, g8, b8] = normalizeThemeValue(value, [0,0,0,100]);
    const r = r8 / 255, g = g8 / 255, b = b8 / 255;
    const max = Math.max(r,g,b), min = Math.min(r,g,b), delta = max - min;
    let h = 0;
    if (delta) {
      if (max === r) h = 60 * (((g - b) / delta) % 6);
      else if (max === g) h = 60 * (((b - r) / delta) + 2);
      else h = 60 * (((r - g) / delta) + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : delta / max;
    return [h, s, max];
  }

  function themeHsvToRgb(h, s, v, alpha = 100) {
    h = ((Number(h) % 360) + 360) % 360;
    s = Math.max(0, Math.min(1, Number(s) || 0));
    v = Math.max(0, Math.min(1, Number(v) || 0));
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let rp=0,gp=0,bp=0;
    if (h < 60) [rp,gp,bp] = [c,x,0];
    else if (h < 120) [rp,gp,bp] = [x,c,0];
    else if (h < 180) [rp,gp,bp] = [0,c,x];
    else if (h < 240) [rp,gp,bp] = [0,x,c];
    else if (h < 300) [rp,gp,bp] = [x,0,c];
    else [rp,gp,bp] = [c,0,x];
    return [Math.round((rp+m)*255), Math.round((gp+m)*255), Math.round((bp+m)*255), clampThemeChannel(alpha,0,100)];
  }

  let activeThemeLivePicker = null;

  function closeThemeLivePicker() {
    activeThemeLivePicker?.remove();
    activeThemeLivePicker = null;
    root.querySelectorAll(".fso-theme-color-row.fso-theme-picker-open").forEach(row => row.classList.remove("fso-theme-picker-open"));
  }

  function openThemeLivePicker(row) {
    if (!row) return;
    const id = row.dataset.themeId;
    const definition = CINESCAN_THEME_TOKENS.find(item => item.id === id);
    if (!definition) return;
    if (activeThemeLivePicker?.dataset.themeId === id) {
      closeThemeLivePicker();
      return;
    }
    closeThemeLivePicker();
    row.classList.add("fso-theme-picker-open");
    const value = normalizeThemeValue(cinescanTheme[id], definition.value);
    let [h, s, v] = themeRgbToHsv(value);
    const picker = document.createElement("div");
    picker.className = "fso-theme-live-picker";
    picker.dataset.themeId = id;
    picker.innerHTML = `
      <div class="fso-theme-live-picker-title"><span>${definition.label}</span><span>drag to preview</span></div>
      <div class="fso-theme-sv" role="slider" aria-label="${definition.label} saturation and brightness"><span class="fso-theme-sv-marker"></span></div>
      <div class="fso-theme-hue-row"><span>Hue</span><input class="fso-theme-hue" type="range" min="0" max="360" step="1" value="${Math.round(h)}"></div>`;
    row.appendChild(picker);
    activeThemeLivePicker = picker;
    const sv = picker.querySelector(".fso-theme-sv");
    const marker = picker.querySelector(".fso-theme-sv-marker");
    const hue = picker.querySelector(".fso-theme-hue");
    const updateVisuals = () => {
      sv.style.setProperty("--fso-live-hue", String(h));
      marker.style.left = `${s * 100}%`;
      marker.style.top = `${(1 - v) * 100}%`;
    };
    const applyLive = (persist = false) => {
      const alpha = normalizeThemeValue(cinescanTheme[id], definition.value)[3];
      commitThemeValue(id, themeHsvToRgb(h, s, v, alpha), { persist });
      syncThemeRow(row);
      updateVisuals();
    };
    updateVisuals();

    let draggingSv = false;
    const setSvFromEvent = event => {
      const rect = sv.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      s = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      v = 1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
      applyLive(false);
    };
    sv.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      draggingSv = true;
      sv.setPointerCapture?.(event.pointerId);
      setSvFromEvent(event);
      event.preventDefault();
    });
    sv.addEventListener("pointermove", event => {
      if (!draggingSv) return;
      setSvFromEvent(event);
      event.preventDefault();
    });
    const endSv = event => {
      if (!draggingSv) return;
      draggingSv = false;
      sv.releasePointerCapture?.(event.pointerId);
      applyLive(true);
    };
    sv.addEventListener("pointerup", endSv);
    sv.addEventListener("pointercancel", endSv);
    sv.addEventListener("click", event => {
      // A normal click should pick the exact color under the pointer too.
      if (draggingSv) return;
      setSvFromEvent(event);
      applyLive(true);
      event.stopPropagation();
    });

    ["pointerdown", "pointermove", "pointerup", "click"].forEach(type => hue.addEventListener(type, event => event.stopPropagation()));
    hue.addEventListener("input", event => {
      h = Number(event.target.value) || 0;
      applyLive(false);
    });
    hue.addEventListener("change", event => {
      event.stopPropagation();
      applyLive(true);
    });
  }

  function setupThemeColorSettings() {
    loadThemeCategoryOrder();
    renderThemeColorSettings();
    const list = root.querySelector("#fso-theme-color-list");
    if (!list || list.dataset.bound === "1") return;
    list.dataset.bound = "1";
    list.addEventListener("change", event => {
      const row = event.target.closest(".fso-theme-color-row");
      if (!row || !event.target.matches(".fso-theme-rgb")) return;
      const id = row.dataset.themeId;
      const current = normalizeThemeValue(cinescanTheme[id], [0, 0, 0, 100]);
      const parts = String(event.target.value || "").trim().split(/[\s,]+/).filter(Boolean);
      if (parts.length >= 3) {
        const next = [
          clampThemeChannel(parts[0], 0, 255),
          clampThemeChannel(parts[1], 0, 255),
          clampThemeChannel(parts[2], 0, 255),
          current[3]
        ];
        commitThemeValue(id, next);
      }
      syncThemeRow(row);
      if (activeThemeLivePicker?.dataset.themeId === id) {
        closeThemeLivePicker();
        openThemeLivePicker(row);
      }
    });
    list.addEventListener("keydown", event => {
      if (!event.target.matches(".fso-theme-rgb") || event.key !== "Enter") return;
      event.preventDefault();
      event.target.blur();
    });
    let draggedThemeTokenId = "";
    list.addEventListener("dragstart", event => {
      const head = event.target.closest(".fso-theme-color-head");
      if (!head || event.target.closest("button, input, select, textarea, a")) { event.preventDefault(); return; }
      draggedThemeTokenId = head.dataset.themeDragId || head.closest(".fso-theme-color-row")?.dataset.themeId || "";
      if (!draggedThemeTokenId) { event.preventDefault(); return; }
      const row = head.closest(".fso-theme-color-row");
      row?.classList.add("fso-theme-dragging-row");
      try { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", draggedThemeTokenId); } catch (_) {}
      closeThemeLivePicker();
    });
    list.addEventListener("dragend", () => {
      draggedThemeTokenId = "";
      list.querySelectorAll(".fso-theme-dragging-row, .fso-theme-drop-target").forEach(el => el.classList.remove("fso-theme-dragging-row", "fso-theme-drop-target"));
    });
    let themeDragHoverTimer = 0;
    list.addEventListener("dragover", event => {
      if (!draggedThemeTokenId) return;
      const group = event.target.closest(".fso-theme-category");
      const body = event.target.closest(".fso-theme-category-body");
      if (group?.classList.contains("fso-theme-category-collapsed")) {
        event.preventDefault();
        clearTimeout(themeDragHoverTimer);
        themeDragHoverTimer = setTimeout(() => setThemeCategoryCollapsed(group.dataset.themeCategoryId, false), 280);
      }
      if (settingsBody) {
        const rect = settingsBody.getBoundingClientRect();
        const edge = 64;
        if (event.clientY < rect.top + edge) settingsBody.scrollTop -= 24;
        else if (event.clientY > rect.bottom - edge) settingsBody.scrollTop += 24;
        updateSettingsScrollDebug();
      }
      if (!body) return;
      event.preventDefault();
      try { event.dataTransfer.dropEffect = "move"; } catch (_) {}
      list.querySelectorAll(".fso-theme-drop-target").forEach(el => { if (el !== body) el.classList.remove("fso-theme-drop-target"); });
      body.classList.add("fso-theme-drop-target");
    });
    list.addEventListener("drop", event => {
      const body = event.target.closest(".fso-theme-category-body");
      if (!body) return;
      event.preventDefault();
      const categoryId = body.closest(".fso-theme-category")?.dataset.themeCategoryId;
      const tokenId = draggedThemeTokenId || (() => { try { return event.dataTransfer.getData("text/plain"); } catch (_) { return ""; } })();
      if (!categoryId || !tokenId) return;
      const rows = Array.from(body.querySelectorAll(".fso-theme-color-row")).filter(row => row.dataset.themeId !== tokenId);
      let targetIndex = rows.length;
      for (let index = 0; index < rows.length; index += 1) {
        const rect = rows[index].getBoundingClientRect();
        if (event.clientY < rect.top + rect.height / 2) { targetIndex = index; break; }
      }
      moveThemeToken(tokenId, categoryId, targetIndex);
      draggedThemeTokenId = "";
    });

    list.addEventListener("click", event => {
      const categoryHead = event.target.closest(".fso-theme-category-head");
      if (categoryHead && !event.target.closest("button, input, select, textarea, a")) {
        const categoryId = categoryHead.dataset.themeCategoryToggle;
        setThemeCategoryCollapsed(categoryId, !cinescanThemeCollapsedCategories.has(categoryId));
        return;
      }
      const moveButton = event.target.closest(".fso-theme-category-move");
      if (moveButton) {
        moveThemeCategory(moveButton.dataset.themeCategoryId, Number(moveButton.dataset.themeCategoryMove) || 0);
        return;
      }
      const matchButton = event.target.closest(".fso-theme-category-match");
      if (matchButton) {
        matchThemeCategory(matchButton.dataset.themeCategoryMatch);
        return;
      }
      const swatchButton = event.target.closest(".fso-theme-color-picker");
      if (swatchButton) {
        openThemeLivePicker(swatchButton.closest(".fso-theme-color-row"));
        return;
      }
      const reset = event.target.closest(".fso-theme-reset-one");
      if (!reset) return;
      const row = reset.closest(".fso-theme-color-row");
      const definition = CINESCAN_THEME_TOKENS.find(item => item.id === row?.dataset.themeId);
      if (!definition) return;
      commitThemeValue(definition.id, definition.value);
      syncThemeRow(row);
      if (activeThemeLivePicker?.dataset.themeId === definition.id) {
        closeThemeLivePicker();
        openThemeLivePicker(row);
      }
    });

    list.addEventListener("keydown", event => {
      const categoryHead = event.target.closest(".fso-theme-category-head");
      if (!categoryHead || event.target.closest("button, input, select, textarea, a")) return;
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      const categoryId = categoryHead.dataset.themeCategoryToggle;
      setThemeCategoryCollapsed(categoryId, !cinescanThemeCollapsedCategories.has(categoryId));
    });

    const copyArrangement = root.querySelector("#fso-theme-copy-layout");
    if (copyArrangement) copyArrangement.onclick = async () => {
      const report = themeArrangementReport();
      try { await navigator.clipboard.writeText(report); showAppNotice("Theme arrangement copied"); }
      catch (_) { showAppNotice("Could not copy theme arrangement"); }
    };
    const resetArrangement = root.querySelector("#fso-theme-reset-layout");
    if (resetArrangement) resetArrangement.onclick = () => {
      cinescanThemeCategoryOrder = [...CINESCAN_THEME_DEFAULT_CATEGORY_ORDER];
      cinescanThemeCategoryTokens = cloneDefaultThemeCategoryTokens();
      saveThemeCategoryOrder();
      closeThemeLivePicker();
      renderThemeColorSettings();
      showAppNotice("Theme arrangement reset");
    };
    const resetAllColors = root.querySelector("#fso-theme-reset-all");
    if (resetAllColors) resetAllColors.onclick = async () => {
      const confirmed = await showCinescanConfirm({
        title: "Reset all theme colors?",
        message: "Every CineScan theme color will return to its default value. Your category layout will stay the same.",
        confirmLabel: "Reset colors",
        danger: true
      });
      if (!confirmed) return;
      closeThemeLivePicker();
      cinescanTheme = cloneDefaultTheme();
      saveCinescanTheme();
      applyCinescanTheme();
      renderThemeColorSettings();
      showAppNotice("Theme colors reset to default");
    };
  }


  function showCinescanConfirm({ title = "Are you sure?", message = "", confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false } = {}) {
    return new Promise(resolve => {
      root.querySelector("#fso-confirm-overlay")?.remove();
      const overlay = document.createElement("div");
      overlay.id = "fso-confirm-overlay";
      overlay.className = "fso-confirm-overlay";
      overlay.innerHTML = `
        <div class="fso-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="fso-confirm-title" aria-describedby="fso-confirm-message">
          <div id="fso-confirm-title" class="fso-confirm-title"></div>
          <div id="fso-confirm-message" class="fso-confirm-message"></div>
          <div class="fso-confirm-actions">
            <button type="button" class="fso-confirm-cancel"></button>
            <button type="button" class="fso-confirm-ok${danger ? " fso-confirm-danger" : ""}"></button>
          </div>
        </div>`;
      root.appendChild(overlay);
      overlay.querySelector("#fso-confirm-title").textContent = title;
      overlay.querySelector("#fso-confirm-message").textContent = message;
      const cancel = overlay.querySelector(".fso-confirm-cancel");
      const ok = overlay.querySelector(".fso-confirm-ok");
      cancel.textContent = cancelLabel;
      ok.textContent = confirmLabel;
      let done = false;
      const finish = value => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        overlay.remove();
        resolve(value);
      };
      const onKey = event => {
        if (event.key === "Escape") { event.preventDefault(); finish(false); }
      };
      document.addEventListener("keydown", onKey, true);
      overlay.addEventListener("click", event => { if (event.target === overlay) finish(false); });
      cancel.addEventListener("click", () => finish(false));
      ok.addEventListener("click", () => finish(true));
      requestAnimationFrame(() => ok.focus());
    });
  }

  const overlayOptions = [
    ["thirds", "Rule of thirds"],
    ["center", "Center cross"],
    ["diagonals", "Diagonals"],
    ["safe", "Safe frame"],
    ["grid", "Grid 4x4"],
    ["all", "All study lines"]
  ];

  const matteOptions = [
    ["none", "No matte"],
    ["2.39", "2.39:1 scope"],
    ["1.85", "1.85:1"],
    ["1.78", "16:9"],
    ["1.66", "1.66:1"],
    ["1.33", "4:3"],
    ["1.00", "1:1"],
    ["custom", "Custom ratio"]
  ];

  // Remove any stale UI left behind by a previous unpacked-extension reload.
  document.querySelectorAll("#fso-root, #gmp-root").forEach(node => node.remove());

  const root = document.createElement("div");
  root.id = "fso-root";
  root.innerHTML = `
    <div id="fso-toolbar" class="fso-hidden">
      <div class="fso-header" id="fso-toolbar-header">
        <div>
          <div class="fso-title">CineScan</div>
          <div class="fso-version">Version 3.44</div>
          <div class="fso-small" id="fso-status">Looking for media…</div>
        </div>
        <div class="fso-header-actions"><button id="fso-tips" class="fso-tips-button" title="What’s new & tips" aria-label="What’s new and tips"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M8.3 14.6A7 7 0 1 1 15.7 14.6c-.8.65-1.2 1.35-1.35 2.4h-4.7c-.15-1.05-.55-1.75-1.35-2.4Z" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg><span id="fso-tips-status" class="fso-tips-status" aria-hidden="true"></span></button><button id="fso-header-bank" class="fso-header-bank-button" title="Open Image Bank" aria-label="Open Image Bank">Open Image Bank</button><button id="fso-settings" title="Settings" aria-label="Settings"><svg class="fso-settings-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.09a2 2 0 0 1 1 1.74v.5a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.45"/></svg></button><button id="fso-redock" title="Redock all panels" aria-label="Redock all panels"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8h8.5a3.5 3.5 0 0 1 0 7H9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="m10 12-3 3 3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button id="fso-close" title="Minimize to dock" aria-label="Minimize to dock"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 12h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><button id="fso-app-close" title="Close CineScan" aria-label="Close CineScan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 8 8 8M16 8l-8 8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button></div>
      </div>
      <div id="fso-tips-menu" class="fso-tips-menu fso-hidden" role="dialog" aria-label="What’s new and CineScan tips">
        <div class="fso-tips-menu-head"><strong>What’s New</strong><span>3.42</span></div>
        <div class="fso-tips-update fso-tips-update-simple"><b><span class="fso-whats-new-badge">NEW FEATURE</span> GIF Capture</b></div>
        <div class="fso-tips-update fso-tips-update-simple"><b>Customize look and theme <span class="fso-whats-new-beta">BETA</span></b></div>
        <div class="fso-tips-update fso-tips-update-simple"><b>Split View</b></div>
        <div class="fso-tips-update fso-tips-update-simple"><b>Screenshots and images save to your Image Bank</b></div>
        <div class="fso-tips-update fso-tips-update-simple"><b>Bug fixes</b></div>
        <div class="fso-tips-update fso-tips-update-simple"><b>QOL improvements</b></div>
        <div class="fso-tips-divider"></div>
        <div class="fso-tips-menu-head"><strong>Important Hotkeys</strong></div>
        <div class="fso-tip-row"><kbd>A</kbd><kbd>D</kbd><span>Move frame by frame.</span></div>
        <div class="fso-tip-row"><kbd>Shift</kbd><span>Hold with A/D to jump <b id="fso-tip-frame-jump">5</b> frames.</span></div>
        <div class="fso-tip-row"><kbd>Shift</kbd><kbd>Click</kbd><span>Select multiple images anywhere CineScan can target images.</span></div>
        <div class="fso-tip-row"><kbd id="fso-tip-screenshot-hotkey">—</kbd><span>Capture using your current Screenshot settings.</span></div>
        <div class="fso-tip-row"><kbd id="fso-tip-quick-gif-hotkey">—</kbd><span>Quick GIF · capture the next <b id="fso-tip-quick-gif-seconds">3</b> sec from the playhead.</span></div>
      </div>

      <div class="fso-section fso-target-section">
        <div class="fso-label">Target <span class="fso-section-summary" id="fso-target-summary">No target</span></div>
        <canvas id="fso-target-preview" width="240" height="94" aria-label="Selected target preview"></canvas>
        <div class="fso-row">
          <button id="fso-pick">Hover-pick media</button>
          <button id="fso-draw-box">Draw box</button>
        </div>
        <div class="fso-row">
          <button id="fso-clear-box">Clear targets</button>
        </div>
      </div>

      <div class="fso-section fso-timeline-section">
        <div class="fso-label">Timeline Capture <span class="fso-section-summary" id="fso-timeline-summary">Off · 5s</span></div>
        <div class="fso-timeline-description fso-section-description">Captures frames as the film plays. <span class="fso-timeline-capture-warning">CineScan briefly hides and locks its controls during each capture.</span> <span class="fso-timeline-playback-tip">Press Space to pause or resume playback.</span></div>
        <button id="fso-timeline-toggle" class="fso-timeline-capture-button" data-fav-id="timeline-capture" data-fav-label="Timeline Capture" data-fav-icon="◷">
          <span class="fso-timeline-switch" aria-hidden="true"><span></span></span>
          <span class="fso-timeline-toggle-copy"><strong id="fso-timeline-toggle-title">Capture Off</strong><small id="fso-timeline-toggle-detail">Ready to capture frames</small></span>
          <span class="fso-timeline-live-state" id="fso-timeline-live-state"><i></i><span>Ready</span></span>
        </button>
        <div class="fso-timeline-settings-card">
          <div class="fso-timeline-settings-heading">Capture Settings</div>
          <label class="fso-timeline-control-row">
            <span class="fso-timeline-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
            <span class="fso-timeline-row-copy"><strong>Interval</strong><small>How often to capture a frame</small></span>
            <select id="fso-timeline-interval" aria-label="Timeline capture interval"><option value="5">5 seconds</option><option value="10">10 seconds</option><option value="30">30 seconds</option></select>
          </label>
          <label class="fso-timeline-control-row">
            <span class="fso-timeline-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></span>
            <span class="fso-timeline-row-copy"><strong>Size</strong><small>Resolution of captured frames</small></span>
            <select id="fso-timeline-size" aria-label="Timeline capture size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option><option value="original">Original</option></select>
          </label>
        </div>
        <button id="fso-timeline-bank" class="fso-timeline-bank-button"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="9" cy="9" r="1.5" fill="currentColor"/><path d="m6.5 17 4.2-4.2 2.8 2.8 1.8-1.8 2.2 3.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span id="fso-timeline-bank-label">Open Image Bank</span></button>
      </div>

      <div class="fso-section fso-screenshot-section">
        <div class="fso-label">Screenshot <span class="fso-section-summary fso-screenshot-hotkey">HOTKEY <kbd id="fso-screenshot-hotkey">—</kbd></span></div>
        <div class="fso-screenshot-controls">
          <div class="fso-screenshot-control-group">
            <div class="fso-screenshot-control-label">Capture Type</div>
            <div class="fso-screenshot-segment fso-screenshot-capture-switch" data-active-index="0" role="radiogroup" aria-label="Screenshot capture type">
              <button type="button" role="radio" aria-checked="true" data-screenshot-capture-type="clean">Clean</button>
              <button type="button" role="radio" aria-checked="false" data-screenshot-capture-type="overlay">Overlay</button>
              <button type="button" role="radio" aria-checked="false" data-screenshot-capture-type="both">Both</button>
            </div>
          </div>
          <div class="fso-screenshot-control-group">
            <div class="fso-screenshot-control-label">Save To</div>
            <div class="fso-screenshot-segment fso-screenshot-destination-switch" data-active-index="2" role="radiogroup" aria-label="Screenshot save destination">
              <button type="button" role="radio" aria-checked="false" data-screenshot-destination="files">Files</button>
              <button type="button" role="radio" aria-checked="false" data-screenshot-destination="bank">Image Bank</button>
              <button type="button" role="radio" aria-checked="true" data-screenshot-destination="both">Bank + Files</button>
            </div>
          </div>
          <div class="fso-sp-save-location-title">SAVE LOCATION</div>
          <div class="fso-sp-save-location" aria-label="Screenshot save location">
            <button id="fso-shot-save-location" class="fso-sp-save-location-main" type="button" title="Show save folder">
              <span class="fso-sp-save-location-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8.5h6l2-2h8.5a1.5 1.5 0 0 1 1.5 1.5v10a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2v-8a1.5 1.5 0 0 1 1-1.5Z" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 9.5h17" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg></span>
              <span class="fso-sp-save-location-copy"><strong id="fso-shot-save-path">Downloads/CineScan</strong></span>
            </button>
            <button id="fso-shot-save-change" class="fso-sp-save-location-change" type="button" title="Choose a different folder inside Downloads">Change</button>
          </div>
          <button id="fso-shot-capture-selected" class="fso-screenshot-capture-button" type="button">Capture Screenshot</button>
        </div>
        <select id="fso-screenshot-destination" class="fso-hidden-native-select" aria-label="Screenshot save destination">
          <option value="files">Files</option>
          <option value="bank">Image Bank</option>
          <option value="both">Both</option>
        </select>
        <div class="fso-screenshot-favorite-proxies" aria-hidden="true">
          <button id="fso-shot-clean" tabindex="-1" data-fav-id="shot-clean" data-fav-label="Clean Screenshot" data-fav-icon="📷">Clean</button>
          <button id="fso-shot-overlay" tabindex="-1" data-fav-id="shot-overlay" data-fav-label="Overlay Screenshot" data-fav-icon="▧">Overlay</button>
          <button id="fso-shot-both" tabindex="-1" data-fav-id="shot-both" data-fav-label="Both Screenshots" data-fav-icon="2x">Both</button>
        </div>
      </div>

      <div class="fso-section fso-false-section">
        <div class="fso-label">False Color</div>
        <select id="fso-false-color-mode" class="fso-accent-select">
          <option value="spectrum">Spectrum exposure</option>
          <option value="flanders">Flanders</option>
        </select>
        <div class="fso-row">
          <button id="fso-false-color" class="fso-accent-action" data-fav-id="false-color" data-fav-label="False Color" data-fav-icon="🌈">False color off</button>
          <button id="fso-ire-scale" class="fso-special-accent-action" data-fav-id="ire-scale" data-fav-label="IRE Scale" data-fav-icon="IRE" disabled>IRE scale off</button>
        </div>
      </div>

      <div class="fso-section fso-overlay-section">
        <div class="fso-label">Overlay <span class="fso-section-summary" id="fso-overlay-summary">Off</span></div>
        <div class="fso-section-description">Add guides and apply them over your scene.</div>
        <select id="fso-overlay-select"></select>
        <div class="fso-row fso-overlay-action-grid">
          <button id="fso-toggle-overlay" class="fso-overlay-card-button" data-fav-id="overlay" data-fav-label="Overlay" data-fav-icon="⊞">Overlay off</button>
        </div>
        <button id="fso-overlay-rename" title="Rename uploaded overlay" class="fso-hidden fso-overlay-rename-button">Rename</button>
        <div id="fso-overlay-dropzone" class="fso-overlay-dropzone" tabindex="0">
          <div class="fso-overlay-drop-graphic" aria-hidden="true">⇪</div>
          <div class="fso-overlay-drop-copy"><strong>Drag and drop files here</strong><span>or click to browse</span><small>Supports PNG, JPG, JPEG, WEBP, SVG</small></div>
        </div>
        <label class="fso-overlay-opacity-row" for="fso-overlay-opacity">
          <span class="fso-overlay-opacity-label">Opacity</span>
          <input id="fso-overlay-opacity" type="range" min="0" max="100" step="1" value="95" aria-label="Overlay opacity" />
          <output id="fso-overlay-opacity-value" for="fso-overlay-opacity">95%</output>
        </label>
        <div class="fso-overlay-note">Guides will be applied to your scene.</div>
        <input id="fso-overlay-file" type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" style="display:none" />
      </div>

      <div class="fso-section fso-matte-section">
        <div class="fso-label">Matte <span class="fso-section-summary" id="fso-matte-summary">None</span></div>
        <div class="fso-section-description">Preview framing and aspect-ratio mattes.</div>
        <div class="fso-matte-combo">
          <span class="fso-matte-field-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 8V5h3M16 5h3v3M19 16v3h-3M8 19H5v-3" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/><rect x="7.5" y="8.5" width="9" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.25"/></svg></span>
          <input id="fso-matte-select" value="" placeholder="2.39:1" autocomplete="off" spellcheck="false" />
          <span class="fso-matte-combo-helper">Presets</span>
          <button id="fso-matte-menu-button" class="fso-matte-menu-button" data-fav-id="matte" data-fav-label="Matte" data-fav-icon="▭" aria-label="Open matte presets" title="Matte presets" aria-expanded="false">⌄</button>
        </div>
        <div class="fso-matte-dim-row">
          <span class="fso-matte-row-label">Dim</span>
          <input id="fso-matte-dim" type="range" min="0" max="100" step="1" value="48" aria-label="Matte dimming" />
          <span id="fso-matte-dim-value">48%</span>
        </div>
        <div class="fso-matte-divider"></div>
        <div class="fso-matte-edges-row">
          <span class="fso-matte-row-label">Edges</span>
          <button id="fso-matte-edges">Off</button>
        </div>
      </div>

      <div class="fso-section fso-chain-section">
        <div class="fso-label">Image Chaining</div>
        <div id="fso-chain-panel" class="fso-chain-integrated" aria-label="Image Chain">
          <div class="fso-chain-block-label">Preview</div>
          <div class="fso-chain-preview-wrap">
            <canvas id="fso-chain-preview"></canvas>
          </div>

          <div class="fso-chain-strip-head">
            <span class="fso-chain-block-label">Chain</span>
            <span class="fso-chain-strip-actions">
              <span id="fso-chain-count" class="fso-chain-count">0 frames</span>
              <button id="fso-chain-clear" class="fso-chain-clear" type="button" hidden>Clear Timeline</button>
            </span>
          </div>
          <div id="fso-chain-timeline" aria-label="Image Chain frames"></div>
          <button id="fso-chain-upload" class="fso-chain-dropzone" type="button">
            <span class="fso-chain-file-icon" aria-hidden="true">↥</span>
            <span>Add files</span>
            <small>Secondary · drop image files here</small>
          </button>

          <div class="fso-chain-bottom-row">
            <label class="fso-chain-time-control">
              <span class="fso-chain-control-label">Hold</span>
              <input id="fso-chain-hold" type="number" min="0.2" max="5" step="0.1" value="1.0" aria-label="Hold duration">
            </label>
            <label class="fso-chain-time-control">
              <span class="fso-chain-control-label">Fade</span>
              <input id="fso-chain-fade" type="number" min="0.1" max="5" step="0.1" value="0.5" aria-label="Fade duration">
            </label>
          </div>

          <div class="fso-sp-save-location-title fso-chain-save-location-title">SAVE LOCATION</div>
          <div class="fso-sp-save-location fso-chain-save-location" aria-label="Image Chain save location">
            <button id="fso-chain-save-location" class="fso-sp-save-location-main" type="button" title="Show save folder">
              <span class="fso-sp-save-location-icon" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8.5h6l2-2h8.5a1.5 1.5 0 0 1 1.5 1.5v10a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2v-8a1.5 1.5 0 0 1 1-1.5Z" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 9.5h17" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg></span>
              <span class="fso-sp-save-location-copy"><strong id="fso-chain-save-path">Downloads/CineScan</strong></span>
            </button>
            <button id="fso-chain-save-change" class="fso-sp-save-location-change" type="button" title="Choose a different folder inside Downloads">Change</button>
          </div>

          <div class="fso-chain-export-row">
            <select id="fso-chain-size" aria-label="Export quality">
              <option value="source">Source</option>
              <option value="720">720p</option>
              <option value="1080" selected>1080p</option>
              <option value="1440">1440p</option>
              <option value="2160">2160p</option>
            </select>
            <button id="fso-chain-dock-export-gif" type="button">GIF</button>
            <button id="fso-chain-dock-export-webm" type="button">WebM</button>
            <div id="fso-chain-export-status" class="fso-chain-export-status" aria-live="polite"></div>
          </div>
        </div>
        <input id="fso-chain-file" type="file" accept="image/*" multiple style="display:none" />
      </div>

      <div class="fso-section fso-gif-section">
        <div class="fso-label">GIF Maker <span class="fso-section-summary fso-gif-quick-hotkey">QUICK GIF <kbd id="fso-gif-quick-hotkey">—</kbd></span></div>
        <div id="fso-gif-capture-overlay" class="fso-gif-capture-overlay" aria-live="polite" aria-hidden="true">
          <div class="fso-gif-capture-overlay-copy">
            <strong id="fso-gif-capture-title">Capturing GIF</strong>
            <span id="fso-gif-capture-time">Preparing…</span>
          </div>
          <div class="fso-gif-capture-progress" aria-hidden="true"><span id="fso-gif-capture-progress-fill"></span></div>
        </div>
        <div id="fso-gif-maker-host" class="fso-gif-maker-host"></div>
      </div>

      <div class="fso-section fso-color-section">
        <div class="fso-label">Color <span class="fso-beta-badge">BETA</span><span class="fso-section-summary" id="fso-color-summary">Off</span></div>
        <div class="fso-row">
          <button id="fso-color-weight" data-fav-id="color-weight" data-fav-label="Color Weight" data-fav-icon="⚖">Color Weight off</button>
          <button id="fso-color-clipping" data-fav-id="clip-bw" data-fav-label="Clip B/W" data-fav-icon="B/W" data-tooltip="Indicates the amount of clipped black and white imagery">Clip B/W off</button>
        </div>
      </div>

      <div id="fso-fc-editor-view" class="fso-fc-editor-view fso-hidden" aria-label="False Color scale editor">
        <div id="fso-fc-editor-nav" class="fso-fc-editor-nav">
          <button id="fso-fc-editor-back" type="button" aria-label="Back to CineScan">←</button>
          <div>
            <div class="fso-title">False Color Scale</div>
            <div class="fso-small">Edit and save a custom scale</div>
          </div>
        </div>
        <div id="fso-fc-editor-mount" class="fso-fc-editor-mount"></div>
      </div>

    </div>
    <div id="fso-pill" class="fso-hidden" title="Open Frame Study Overlay">
      <span class="fso-pill-menu" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>Frame Study</span>
    </div>
    <div id="fso-fav-dock" class="fso-hidden fso-dock-idle" title="Favorite tools">
      <div id="fso-fav-grip" class="fso-fav-grip fso-six-dot-grip" title="Drag dock" aria-label="Drag dock"></div>
      <button id="fso-fav-open" class="fso-fav-btn fso-fav-logo" title="Open CineScan" aria-label="Open CineScan menu"><span class="fso-dock-menu-icon" aria-hidden="true"><i></i><i></i><i></i></span></button>
      <div id="fso-fav-items"></div>
    </div>
    <div id="fso-delayed-tooltip" class="fso-delayed-tooltip fso-hidden" role="tooltip"></div>
    <div id="fso-app-notice" class="fso-app-notice fso-hidden" role="status" aria-live="polite"></div>
    <div id="fso-settings-panel" class="fso-hidden">
      <div class="fso-header" id="fso-settings-header">
        <div>
          <div class="fso-title">Settings</div>
          <div class="fso-small">Tools, shortcuts, and beta features</div>
        </div>
        <button id="fso-settings-close" class="fso-window-close" title="Close settings" aria-label="Close settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 8 8 8M16 8l-8 8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button>
      </div>
      <div class="fso-settings-body">
        <details class="fso-settings-category fso-settings-category-disclosure" data-settings-category="capture" open>
          <summary class="fso-settings-category-title">
            <span>Capture</span>
            <span class="fso-settings-category-chevron" aria-hidden="true">›</span>
          </summary>
          <div class="fso-settings-category-items">
            <section class="fso-settings-card fso-settings-item fso-save-location-settings">
              <div class="fso-settings-card-title">Save Location</div>
              <label class="fso-settings-field-row" for="fso-screenshot-folder">
                <span>Save folder</span>
                <input id="fso-screenshot-folder" type="text" value="CineScan" placeholder="CineScan" autocomplete="off" spellcheck="false" aria-label="Save folder inside Downloads">
              </label>
              <label class="fso-switch-row" for="fso-screenshot-ask">
                <span>Ask where to save</span>
                <input id="fso-screenshot-ask" type="checkbox" role="switch" aria-label="Ask where to save captures and exports">
                <span class="fso-switch" aria-hidden="true"><span></span></span>
              </label>
              <div id="fso-screenshot-selected-path" class="fso-settings-selected-path fso-hidden" aria-live="polite">
                <span>Current file path</span>
                <strong></strong>
              </div>
              <div class="fso-settings-card-note">Used by Screenshots, GIF Maker, and Image Chain. Enter a folder inside Downloads, or enable Ask where to save to choose a location when exporting.</div>
            </section>

            <section class="fso-settings-card fso-settings-item fso-screenshot-diagnostics">
              <div class="fso-settings-card-title">Screenshot Diagnostics</div>
              <div class="fso-settings-card-note">Find out why Clean or Overlay screenshots fail. No images, video URLs, titles, or file paths are added to reports.</div>
              <label class="fso-switch-row" for="fso-shot-debug-record">
                <span>Record Both captures</span>
                <input id="fso-shot-debug-record" type="checkbox" role="switch" aria-label="Record screenshot capture diagnostics">
                <span class="fso-switch" aria-hidden="true"><span></span></span>
              </label>
              <div id="fso-shot-debug-status" class="fso-shot-debug-status" role="status" aria-live="polite">No captures tested yet.</div>
              <div class="fso-shot-debug-actions">
                <button id="fso-shot-debug-test" type="button" class="fso-settings-action">Test Overlay</button>
                <button id="fso-shot-debug-export" type="button" class="fso-settings-action">Export Report</button>
                <button id="fso-shot-debug-clear" type="button" class="fso-settings-action">Clear</button>
              </div>
              <div class="fso-settings-card-note">With your study tools enabled, click Test Overlay. Then export the report to share the capture stages and any errors. Regular screenshot captures are logged too.</div>
            </section>

            <section class="fso-settings-card fso-settings-item">
              <div class="fso-settings-card-title">GIF Maker</div>
              <label class="fso-switch-row" for="fso-gif-thumbnail-timeline">
                <span>Show thumbnail timeline</span>
                <input id="fso-gif-thumbnail-timeline" type="checkbox" role="switch" aria-label="Show GIF Maker thumbnail timeline">
                <span class="fso-switch" aria-hidden="true"><span></span></span>
              </label>
              <div class="fso-settings-card-note">Off by default. Turn it on when you want a visual frame strip under the GIF timeline.</div>
            </section>

            <section class="fso-settings-card fso-settings-item">
              <div class="fso-settings-card-title">Timeline Capture</div>
              <label class="fso-settings-field-row" for="fso-timeline-format">
                <span>Image format</span>
                <select id="fso-timeline-format" aria-label="Timeline capture image format">
                  <option value="png">PNG</option>
                  <option value="jpeg">JPEG</option>
                </select>
              </label>
              <label class="fso-switch-row" for="fso-timeline-fast-intervals">
                <span>Show 1–3 second intervals <span class="fso-beta-badge">BETA</span></span>
                <input id="fso-timeline-fast-intervals" type="checkbox" role="switch" aria-label="Show fast Timeline Capture intervals">
                <span class="fso-switch" aria-hidden="true"><span></span></span>
              </label>
              <div class="fso-settings-card-note">PNG is the default. Fast intervals are hidden unless you enable the Beta option.</div>
            </section>
          </div>
        </details>

        <details class="fso-settings-category fso-settings-category-disclosure" data-settings-category="controls">
          <summary class="fso-settings-category-title">
            <span>Controls</span>
            <span class="fso-settings-category-chevron" aria-hidden="true">›</span>
          </summary>
          <div class="fso-settings-category-items">
            <details class="fso-settings-card fso-settings-disclosure fso-settings-item">
              <summary class="fso-settings-disclosure-summary">
                <span>Hotkeys</span>
                <span class="fso-settings-disclosure-chevron" aria-hidden="true">›</span>
              </summary>
              <div class="fso-settings-disclosure-body">
                <div class="fso-settings-card-note">Click a shortcut, then press the keys you want. Shortcuts work while the webpage is focused.</div>
                <label class="fso-settings-field-row" for="fso-frame-jump-modifier">
                  <span>Shift frame jump</span>
                  <input id="fso-frame-jump-modifier" type="number" min="2" max="60" step="1" inputmode="numeric" aria-label="Frames jumped when Shift modifies frame stepping">
                </label>
                <label class="fso-settings-field-row" for="fso-quick-gif-seconds">
                  <span>Quick GIF length</span>
                  <div class="fso-number-with-unit"><input id="fso-quick-gif-seconds" type="number" min="0.5" max="30" step="0.5" inputmode="decimal" aria-label="Quick capture GIF duration"><span>sec</span></div>
                </label>
                <div id="fso-hotkey-list" class="fso-hotkey-list"></div>
              </div>
            </details>

            <details class="fso-settings-card fso-settings-disclosure fso-scroll-debug-settings fso-settings-item">
              <summary class="fso-settings-disclosure-summary">
                <span>Scroll Speed</span>
                <span class="fso-settings-disclosure-chevron" aria-hidden="true">›</span>
              </summary>
              <div class="fso-settings-disclosure-body">
                <label class="fso-scroll-speed-row" for="fso-scroll-speed">
                  <span>Settings scroll speed</span>
                  <input id="fso-scroll-speed" type="range" min="1" max="40" step="1" value="8" aria-label="Settings scroll speed multiplier">
                  <strong id="fso-scroll-speed-value">8×</strong>
                </label>
              </div>
            </details>
          </div>
        </details>

        <details class="fso-settings-category fso-settings-category-disclosure" data-settings-category="appearance">
          <summary class="fso-settings-category-title">
            <span>Appearance</span>
            <span class="fso-settings-category-chevron" aria-hidden="true">›</span>
          </summary>
          <div class="fso-settings-category-items">
            <details class="fso-settings-card fso-settings-disclosure fso-theme-settings fso-settings-item">
              <summary class="fso-settings-disclosure-summary">
                <span>Theme Colors</span>
                <span class="fso-settings-disclosure-chevron" aria-hidden="true">›</span>
              </summary>
              <div class="fso-settings-disclosure-body">
                <div class="fso-settings-card-note">Drag color roles between groups to organize them. Match all unifies a group, and Copy layout for GPT records your exact arrangement.</div>
                <div class="fso-theme-layout-tools">
                  <div id="fso-theme-layout-summary" class="fso-theme-layout-summary"></div>
                  <div class="fso-theme-layout-actions">
                    <button id="fso-theme-copy-layout" type="button" class="fso-settings-action">Copy layout for GPT</button>
                    <button id="fso-theme-reset-layout" type="button" class="fso-settings-action">Reset order</button>
                    <button id="fso-theme-reset-all" type="button" class="fso-settings-action fso-settings-danger">Reset all colors</button>
                  </div>
                </div>
                <div id="fso-theme-color-list" class="fso-theme-color-list"></div>
              </div>
            </details>
          </div>
        </details>

        <details class="fso-settings-category fso-settings-category-disclosure" data-settings-category="beta">
          <summary class="fso-settings-category-title">
            <span>Beta Features</span>
            <span class="fso-settings-category-chevron" aria-hidden="true">›</span>
          </summary>
          <div class="fso-settings-category-items">
            <section class="fso-settings-card fso-settings-item">
              <div class="fso-settings-card-title">Color Weight</div>
              <label class="fso-switch-row" for="fso-color-weight-beta">
                <span>Enable Color Weight <span class="fso-beta-badge">BETA</span></span>
                <input id="fso-color-weight-beta" type="checkbox" role="switch" aria-label="Enable Color Weight beta">
                <span class="fso-switch" aria-hidden="true"><span></span></span>
              </label>
              <div class="fso-settings-card-note">Adds Color Weight and Clip B/W to the Main Panel. Right-click either tool to add it to the dock.</div>
            </section>

            <section class="fso-settings-card fso-settings-item">
              <div class="fso-settings-card-title">Video Target</div>
              <button id="fso-beta-black-bars" class="fso-settings-action">Ignore baked black bars: off BETA</button>
              <div class="fso-settings-card-note">Experimental. Leave this off unless black bars are baked into the video itself.</div>
            </section>
          </div>
        </details>
      </div>
      <div id="fso-settings-scroll-track" class="fso-settings-scroll-track" aria-hidden="true"><div id="fso-settings-scroll-thumb" class="fso-settings-scroll-thumb"></div></div>
    </div>
    <div id="fso-matte-layer"></div>
    <canvas id="fso-false-color-canvas"></canvas>
    <canvas id="fso-overlay-canvas"></canvas>
    <div id="fso-color-weight-bar"></div>
    <div id="fso-ire-legend"></div>
    <div class="fso-target-ring" id="fso-target-ring"></div>
  `;
  if (typeof root.showPopover === "function") root.setAttribute("popover", "manual");
  document.documentElement.appendChild(root);

  function bringRootToTopLayer() {
    if (typeof root.showPopover !== "function") return false;
    try {
      if (!root.hasAttribute("popover")) root.setAttribute("popover", "manual");
      if (root.matches(":popover-open")) root.hidePopover();
      root.showPopover();
      return true;
    } catch (_) {
      return false;
    }
  }
  bringRootToTopLayer();

  const contextMenu = document.createElement("div");
  contextMenu.id = "fso-context-menu";
  contextMenu.className = "fso-context-menu fso-hidden";
  contextMenu.setAttribute("role", "menu");
  root.appendChild(contextMenu);

  const $ = (id) => root.querySelector(id);
  const toolbar = $("#fso-toolbar");
  const settingsPanel = $("#fso-settings-panel");
  const chainPanel = $("#fso-chain-panel");
  const pill = $("#fso-pill");
  const favDock = $("#fso-fav-dock");
  const favItems = $("#fso-fav-items");
  const favOpen = $("#fso-fav-open");
  const overlayCanvas = $("#fso-overlay-canvas");
  const falseCanvas = $("#fso-false-color-canvas");
  const matteLayer = $("#fso-matte-layer");
  const targetRing = $("#fso-target-ring");
  const ireLegend = $("#fso-ire-legend");
  const colorWeightBar = $("#fso-color-weight-bar");
  const chainPreview = $("#fso-chain-preview");
  const chainTimeline = $("#fso-chain-timeline");
  const toolbarHeader = $("#fso-toolbar-header");
  const settingsHeader = $("#fso-settings-header");
  const settingsBody = root.querySelector("#fso-settings-panel .fso-settings-body");
  const settingsScrollTrack = $("#fso-settings-scroll-track");
  const settingsScrollThumb = $("#fso-settings-scroll-thumb");
  const overlayCtx = overlayCanvas.getContext("2d");
  const falseCtx = falseCanvas.getContext("2d", { willReadFrequently: true });

  // Screenshot-only diagnostic ring buffer. Intentionally stores *metadata*, never pixels,
  // video URL, image bank contents, selected filenames, or user's save-directory path.
  const screenshotDebug = { events: [], attempts: 0, busy: false, traceDepth: 0,
    recording: localStorage.getItem("fso-shot-debug-record") === "1", lastMessage: "No captures tested yet." };
  const screenshotDebugSafeError = error => String(error?.message || error || "unknown")
    .replace(/https?:\/\/[^\s]+/gi, "[URL redacted]")
    .replace(/\b[A-Z]:\\[^\s]+/gi, "[path redacted]")
    .replace(/\/(?:Users|home|mnt)\/[^\s]+/gi, "[path redacted]")
    .slice(0, 200);
  function screenshotDebugLog(step, details = {}) {
    // GIF and Image Chain capture must never incur screenshot-debug overhead.
    if (!screenshotDebug.traceDepth && step !== "status") return;
    // Callers only pass bounded, preselected diagnostic fields; no arbitrary objects.
    screenshotDebug.events.push({ at: new Date().toISOString(), step, ...details });
    if (screenshotDebug.events.length > 140) screenshotDebug.events.splice(0, screenshotDebug.events.length - 140);
    const status = $("#fso-shot-debug-status");
    if (status) {
      const errors = screenshotDebug.events.filter(event => event.step.endsWith("failed") || event.step === "overlay-identical-warning").length;
      status.textContent = `${screenshotDebug.lastMessage} • ${screenshotDebug.events.length} events${errors ? ` • ${errors} warning(s)` : ""}`;
      status.classList.toggle("fso-shot-debug-has-error", errors > 0);
    }
  }
  function screenshotDebugMessage(text) {
    screenshotDebug.lastMessage = String(text || "");
    screenshotDebugLog("status");
  }
  function screenshotDebugElement(el) {
    if (!el) return { exists: false };
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    let ancestor = el.parentElement;
    let hiddenByAncestor = false;
    while (ancestor && ancestor !== document.documentElement) {
      const s = getComputedStyle(ancestor);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) {
        hiddenByAncestor = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    return { exists: true, display: style.display, visibility: style.visibility,
      opacity: Number(style.opacity), zIndex: style.zIndex, width: Math.round(rect.width),
      height: Math.round(rect.height), hiddenByAncestor };
  }
  function screenshotDebugSnapshot() {
    const video = getPrimaryVideo();
    const rect = getTargetRect();
    return {
      site: location.hostname,
      screenshotType: state.screenshotCaptureType,
      destination: state.outputDestination,
      enabled: { falseColor: Boolean(state.falseColorOn), overlays: Boolean(state.overlayOn),
        matte: String(state.matte || "none") !== "none", directFalseColorSuspended: Boolean(state.directFalseColorSuspended) },
      video: video ? { exists:true, readyState: video.readyState, width: video.videoWidth,
        height: video.videoHeight, paused: video.paused, timeSec: Math.round(video.currentTime * 1000)/1000,
        directFalseColorFilter: (video.style.filter || "").includes("fso-direct-false-color-filter") } : { exists: false },
      target: rect ? { width: Math.round(rect.w), height: Math.round(rect.h) } : null,
      studyLayers: { falseColor: screenshotDebugElement(falseCanvas), overlay: screenshotDebugElement(overlayCanvas), matte: screenshotDebugElement(matteLayer) },
      root: screenshotDebugElement(root)
    };
  }
  async function screenshotDebugCompare(cleanDataUrl, overlayDataUrl) {
    // Tiny downscaled samples only; do not retain or export either frame's pixels.
    const [clean, overlay] = await Promise.all([loadImage(cleanDataUrl), loadImage(overlayDataUrl)]);
    const sample = (image) => {
      const canvas = document.createElement("canvas"); canvas.width = 36; canvas.height = 20;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, 36, 20);
      return ctx.getImageData(0, 0, 36, 20).data;
    };
    const a = sample(clean), b = sample(overlay);
    let changed = 0, sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      const diff = Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]);
      if (diff >= 18) changed++;
      sum += diff / 3;
    }
    return { cleanSize: `${clean.width}x${clean.height}`, overlaySize: `${overlay.width}x${overlay.height}`,
      changedPixelsPct: Number((100 * changed / 720).toFixed(1)), meanRgbDifference: Number((sum / 720).toFixed(1)) };
  }
  function screenshotDebugFindings() {
    const events = screenshotDebug.events;
    const findings = [];
    const latestPrep = [...events].reverse().find(item => item.step === "capture-setup")?.requestedLayers;
    if (!events.some(item => item.step === "both-comparison" || item.step === "test-comparison"))
      findings.push("No completed Clean/Overlay comparison yet. Turn on a study tool and choose Test Overlay.");
    if (latestPrep && !latestPrep.falseColor && !latestPrep.overlays && !latestPrep.matte)
      findings.push("No False Color, composition overlay, or matte was enabled at the last capture. Matching Clean and Overlay output would be expected.");
    if (events.some(item => item.step === "overlay-identical-warning"))
      findings.push("Clean and Overlay appear nearly identical while study tools were enabled. Check capture-before-tab-snapshot for layer visibility and the video filter state. Moving video frames can affect comparison.");
    if (events.some(item => item.step === "tab-capture-failed"))
      findings.push("The tab-capture API returned an error. See the tab-capture-failed entry for Chrome's reason.");
    if (events.some(item => item.step === "direct-video-unavailable"))
      findings.push("Direct video capture was unavailable (possibly DRM/security/black pixels); CineScan fell back to the visible tab.");
    if (events.some(item => item.step === "bank-save-failed"))
      findings.push("Image Bank rejected a save; see bank-save-failed.");
    if (events.some(item => item.step === "file-save-failed"))
      findings.push("Chrome's file-download action failed and an anchor-download fallback was attempted.");
    return findings.length ? findings : ["No clear failure in the recorded stages. Check overlay visibility and captured-frame comparison values."];
  }
  function screenshotDebugExport() {
    const report = {
      type: "CineScan Screenshot Capture Diagnostics", version: "3.44", format: 1,
      createdAt: new Date().toISOString(), site: location.hostname,
      currentState: screenshotDebugSnapshot(), captureAttempts: screenshotDebug.attempts,
      findings: screenshotDebugFindings(),
      events: screenshotDebug.events,
      privacy: "No screenshots, pixels, video titles, full URLs, or file paths stored in this report.",
      guidance: "Differences between Clean and Overlay images can come from video motion as well as study overlays. Check capture-stage timings and layer visibility."
    };
    const name = `CineScan Screenshot Diagnostics ${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    const url = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(report, null, 2))}`;
    downloadFile(url, name);
    screenshotDebugMessage("Report exported");
  }

  // Preview lifecycle state is declared before toolbar section setup runs.
  let targetPreviewCaptureBusy = false;
  let targetPreviewLastCaptureAt = 0;
  let targetPreviewGeneration = 0;

  loadCinescanTheme();
  try {
    chrome.storage?.onChanged?.addListener?.((changes, area) => {
      if (area !== "local" || !changes[CINESCAN_THEME_STORAGE_KEY]?.newValue) return;
      const incoming = changes[CINESCAN_THEME_STORAGE_KEY].newValue;
      for (const definition of CINESCAN_THEME_TOKENS) {
        cinescanTheme[definition.id] = normalizeThemeValue(incoming[definition.id], definition.value);
      }
      try { localStorage.setItem(CINESCAN_THEME_STORAGE_KEY, JSON.stringify(cinescanTheme)); } catch (_) {}
      applyCinescanTheme();
      const themeRows = root.querySelectorAll("#fso-theme-color-list .fso-theme-color-row");
      if (themeRows.length === CINESCAN_THEME_TOKENS.length) themeRows.forEach(syncThemeRow);
      else renderThemeColorSettings();
    });
  } catch (_) {}
  const cinescanThemeRootObserver = new MutationObserver(() => {
    const timelineThemeRoot = document.getElementById("cinescan-capture-timeline-root");
    if (timelineThemeRoot && timelineThemeRoot.dataset.cinescanThemeReady !== "1") applyCinescanTheme();
  });
  cinescanThemeRootObserver.observe(document.documentElement, { childList: true, subtree: true });

  function getUiWindow() {
    return window;
  }

  function getUiViewport() {
    const uiWindow = getUiWindow();
    return {
      width: Math.max(1, Number(uiWindow.innerWidth) || innerWidth),
      height: Math.max(1, Number(uiWindow.innerHeight) || innerHeight)
    };
  }


  function scheduleDraw() {
    if (state.drawPending) return;
    state.drawPending = true;
    requestAnimationFrame(() => {
      state.drawPending = false;
      draw();
    });
  }

  function isVideoSelected() {
    return state.selectedMedia && state.selectedMedia.tagName === "VIDEO";
  }


  let appNoticeTimer = 0;
  function showAppNotice(message, duration = 2600) {
    const notice = $("#fso-app-notice");
    if (!notice) return;
    notice.textContent = message;
    notice.classList.remove("fso-hidden");
    requestAnimationFrame(() => notice.classList.add("fso-visible"));
    clearTimeout(appNoticeTimer);
    appNoticeTimer = window.setTimeout(() => {
      notice.classList.remove("fso-visible");
      window.setTimeout(() => notice.classList.add("fso-hidden"), 180);
    }, duration);
  }

  function moveTimelineSectionToBottom() {
    const timelineSection = toolbar?.querySelector(":scope > .fso-timeline-section");
    const editorView = toolbar?.querySelector(":scope > #fso-fc-editor-view");
    if (!timelineSection) return;
    if (editorView) toolbar.insertBefore(timelineSection, editorView);
    else toolbar.appendChild(timelineSection);
  }

  function getTimelineCaptureController() {
    return window.__cinescanTimelineCaptureController || null;
  }

  async function waitForTimelineCaptureController(timeoutMs = 3500) {
    const started = performance.now();
    let controller = getTimelineCaptureController();
    while (!controller && performance.now() - started < timeoutMs) {
      await new Promise(resolve => setTimeout(resolve, 60));
      controller = getTimelineCaptureController();
    }
    return controller;
  }

  function isImageBankOpen() {
    return Boolean(getTimelineCaptureController()?.getState?.().bankOpen);
  }

  let lastImageBankToolSyncKey = "";
  let lastImageBankOpenState = false;
  let restoreToolbarAfterImageBank = false;
  function imageBankFalseColorTable() {
    const channels = { R: [], G: [], B: [] };
    for (let ire = 0; ire <= 100; ire += 1) {
      const [r, g, b] = falseColorForMode(ire);
      channels.R.push((r / 255).toFixed(5));
      channels.G.push((g / 255).toFixed(5));
      channels.B.push((b / 255).toFixed(5));
    }
    return channels;
  }

  function syncImageBankStudyTools(force = false) {
    const controller = getTimelineCaptureController();
    if (!controller?.updateImageBankTools || !isImageBankOpen()) {
      lastImageBankToolSyncKey = "";
      return;
    }
    const key = [
      state.falseColorOn, state.falseColorMode, state.falseColorOpacity,
      state.overlayOn, state.overlay, state.lineOpacity, state.lineWidth,
      state.matte, state.matteDim, state.matteEdges
    ].join("|");
    if (!force && key === lastImageBankToolSyncKey) return;
    lastImageBankToolSyncKey = key;
    controller.updateImageBankTools({
      falseColorOn: Boolean(state.falseColorOn),
      falseColorOpacity: Number(state.falseColorOpacity || 0.92),
      falseColorTable: state.falseColorOn ? imageBankFalseColorTable() : null,
      overlayOn: Boolean(state.overlayOn),
      overlay: state.overlay || "thirds",
      lineOpacity: Number(state.lineOpacity || 0.95),
      lineWidth: Number(state.lineWidth || 1.5),
      matte: state.matte || "none",
      matteDim: Number(state.matteDim || 0),
      matteEdges: Boolean(state.matteEdges)
    });
  }

  async function openImageBankReliable() {
    const controller = await waitForTimelineCaptureController();
    if (!controller?.openImageBank) {
      showAppNotice("Image Bank is still loading. Try again in a moment.");
      return null;
    }
    // Remember whether the MP was genuinely open before entering the Image Bank.
    // The Bank temporarily owns the study surface; closing it should restore that MP state.
    restoreToolbarAfterImageBank = Boolean(state.toolbarOpen);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await controller.ensureUi?.();
        await controller.openImageBank();
        const snapshot = controller.getState?.();
        if (snapshot?.bankOpen) {
          syncTimelineCaptureUi(snapshot);
          // Image Bank becomes the primary study surface. Keep the MP out of the way.
          if (state.toolbarOpen) setToolbar(false);
          return snapshot;
        }
      } catch (error) {
        console.warn("[CineScan] Image Bank open attempt failed", error);
      }
      await new Promise(resolve => setTimeout(resolve, 90 + attempt * 70));
    }
    showAppNotice("Image Bank could not open. Try once more.");
    return null;
  }

  async function toggleImageBankReliable() {
    const controller = await waitForTimelineCaptureController();
    if (!controller) {
      showAppNotice("Image Bank is still loading. Try again in a moment.");
      return null;
    }
    const current = controller.getState?.();
    if (current?.bankOpen) {
      try {
        const snapshot = await controller.closeImageBank?.();
        lastImageBankToolSyncKey = "";
        syncTimelineCaptureUi(snapshot || controller.getState?.());
        scheduleDraw();
        return snapshot;
      } catch (error) {
        console.warn("[CineScan] Image Bank close attempt failed", error);
        showAppNotice("Image Bank could not close. Try once more.");
        return null;
      }
    }
    const snapshot = await openImageBankReliable();
    if (snapshot?.bankOpen) {
      syncImageBankStudyTools(true);
      scheduleDraw();
    }
    return snapshot;
  }

  function isTimelineCaptureActive() {
    return Boolean(getTimelineCaptureController()?.getState?.().capturing);
  }

  function applyTimelineFastIntervalOptions({ persist = false, syncController = false } = {}) {
    const select = $("#fso-timeline-interval");
    const enabled = Boolean(state.timelineFastIntervalsEnabled);
    const toggle = $("#fso-timeline-fast-intervals");
    if (toggle) toggle.checked = enabled;
    if (!select) return;

    const fastValues = ["1", "2", "3"];
    for (const value of fastValues) {
      const existing = Array.from(select.options).find(option => option.value === value);
      if (enabled && !existing) {
        const option = new Option(`${value} second${value === "1" ? "" : "s"} · BETA`, value);
        const five = Array.from(select.options).find(item => item.value === "5");
        select.insertBefore(option, five || select.firstChild);
      } else if (!enabled && existing) {
        existing.remove();
      }
    }

    const current = getTimelineCaptureController()?.getState?.();
    const currentInterval = Number(current?.intervalSeconds || select.value || 5);
    if (!enabled && currentInterval < 5) {
      select.value = "5";
      if (syncController) void runTimelineCaptureAction("setInterval", 5);
    }
    if (persist) localStorage.setItem("fso-timeline-fast-intervals", enabled ? "1" : "0");
  }

  async function runTimelineCaptureAction(method, ...args) {
    if (method === "openImageBank") return openImageBankReliable();
    if (method === "toggleImageBank") return toggleImageBankReliable();
    const controller = getTimelineCaptureController();
    if (!controller || typeof controller[method] !== "function") {
      const output = $("#fso-timeline-debug-output");
      if (output) output.textContent = "Timeline Capture is not ready. Refresh the page after reloading CineScan.";
      return null;
    }
    try {
      const result = await controller[method](...args);
      const stateSnapshot = result && typeof result.capturing === "boolean" ? result : controller.getState?.();
      syncTimelineCaptureUi(stateSnapshot);
      return result;
    } catch (error) {
      console.warn("[CineScan] Timeline Capture action failed:", error);
      const output = $("#fso-timeline-debug-output");
      if (output) output.textContent = error?.message || String(error);
      return null;
    }
  }

  function syncTimelineCaptureUi(snapshot = null) {
    const controller = getTimelineCaptureController();
    const current = snapshot || controller?.getState?.();
    const toggle = $("#fso-timeline-toggle");
    const summary = $("#fso-timeline-summary");
    const interval = $("#fso-timeline-interval");
    const size = $("#fso-timeline-size");
    const format = $("#fso-timeline-format");
    const bank = $("#fso-timeline-bank");
    if (!current) {
      if (summary) summary.textContent = "Loading…";
      return;
    }
    if (toggle) {
      const capturingNow = Boolean(current.capturing);
      const toggleTitle = $("#fso-timeline-toggle-title");
      const toggleDetail = $("#fso-timeline-toggle-detail");
      const liveState = $("#fso-timeline-live-state");
      if (toggleTitle) toggleTitle.textContent = capturingNow ? "Capture On" : "Capture Off";
      if (toggleDetail) toggleDetail.textContent = capturingNow ? "Capturing frames in the background" : "Ready to capture frames";
      if (liveState) {
        liveState.classList.toggle("fso-live", capturingNow);
        const liveText = liveState.querySelector("span");
        if (liveText) liveText.textContent = capturingNow ? "Live" : "Ready";
      }
      toggle.classList.toggle("fso-active", capturingNow);
    }
    if (summary) summary.textContent = `${current.capturing ? "On" : "Off"} · ${current.intervalSeconds || 5}s${current.frameCount ? ` · ${current.frameCount}` : ""}`;
    if (interval && document.activeElement !== interval) {
      const intervalValue = String(current.intervalSeconds || 5);
      if (Number(intervalValue) < 5 && !state.timelineFastIntervalsEnabled) {
        interval.value = "5";
      } else {
        interval.value = intervalValue;
      }
    }
    const capturing = Boolean(current.capturing);
    state.timelineCaptureWasActive = capturing;
    const bankOpenNow = Boolean(current.bankOpen);
    root.classList.toggle("fso-image-bank-open", bankOpenNow);
    if (bankOpenNow !== lastImageBankOpenState) {
      const wasBankOpen = lastImageBankOpenState;
      lastImageBankOpenState = bankOpenNow;
      lastImageBankToolSyncKey = "";
      scheduleDraw();
      if (bankOpenNow) {
        window.setTimeout(() => syncImageBankStudyTools(true), 0);
      } else if (wasBankOpen && restoreToolbarAfterImageBank) {
        restoreToolbarAfterImageBank = false;
        window.setTimeout(() => setToolbar(true), 0);
      } else if (!bankOpenNow) {
        restoreToolbarAfterImageBank = false;
      }
    }
    if (size && document.activeElement !== size) size.value = current.captureSize || "medium";
    if (format && document.activeElement !== format) format.value = current.captureFormat || "png";
    if (bank) { const bankLabel = $("#fso-timeline-bank-label"); if (bankLabel) bankLabel.textContent = current.bankOpen ? "Close Image Bank" : "Open Image Bank"; else bank.textContent = current.bankOpen ? "Close Image Bank" : "Open Image Bank"; }
    const headerBank = $("#fso-header-bank");
    if (headerBank) {
      headerBank.textContent = current.bankOpen ? "Close Image Bank" : "Open Image Bank";
      headerBank.setAttribute("aria-label", current.bankOpen ? "Close Image Bank" : "Open Image Bank");
      headerBank.setAttribute("title", current.bankOpen ? "Close Image Bank" : "Open Image Bank");
    }
    if (typeof syncSectionQuickToggles === "function") syncSectionQuickToggles();
  }

  function setupTimelineCaptureIntegration() {
    const toggle = $("#fso-timeline-toggle");
    const bank = $("#fso-timeline-bank");
    const interval = $("#fso-timeline-interval");
    const size = $("#fso-timeline-size");
    const format = $("#fso-timeline-format");
    const fastIntervals = $("#fso-timeline-fast-intervals");
    applyTimelineFastIntervalOptions();
    fastIntervals?.addEventListener("change", event => {
      state.timelineFastIntervalsEnabled = Boolean(event.target.checked);
      applyTimelineFastIntervalOptions({ persist: true, syncController: true });
      syncTimelineCaptureUi();
    });
    toggle?.addEventListener("click", async event => {
      event.preventDefault(); event.stopPropagation();
      await runTimelineCaptureAction("toggleCapture");
    });
    bank?.addEventListener("click", async event => {
      event.preventDefault(); event.stopPropagation();
      await runTimelineCaptureAction("toggleImageBank");
    });
    interval?.addEventListener("change", () => runTimelineCaptureAction("setInterval", Number(interval.value)));
    size?.addEventListener("change", () => runTimelineCaptureAction("setSize", size.value));
    format?.addEventListener("change", () => runTimelineCaptureAction("setFormat", format.value));

    const debugOutput = $("#fso-timeline-debug-output");
    const renderDebug = async () => {
      const snapshot = await runTimelineCaptureAction("getDebugSnapshot");
      if (debugOutput && snapshot) debugOutput.textContent = JSON.stringify(snapshot, null, 2);
    };
    $("#fso-timeline-debug-refresh")?.addEventListener("click", renderDebug);
    $("#fso-timeline-debug-scan")?.addEventListener("click", async () => { await runTimelineCaptureAction("scanPlayerUi"); await renderDebug(); });
    $("#fso-timeline-debug-test")?.addEventListener("click", async () => { await runTimelineCaptureAction("runCaptureTest"); await renderDebug(); });
    $("#fso-timeline-debug-copy")?.addEventListener("click", () => runTimelineCaptureAction("copyDebugReport"));
    $("#fso-timeline-debug-download")?.addEventListener("click", () => runTimelineCaptureAction("downloadDebugReport"));
    $("#fso-timeline-debug-clear")?.addEventListener("click", async () => { await runTimelineCaptureAction("clearDebugLog"); await renderDebug(); });

    const waitForTimeline = async () => {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const controller = getTimelineCaptureController();
        if (controller) {
          await controller.ensureUi?.();
          applyTimelineFastIntervalOptions({ syncController: true });
          syncTimelineCaptureUi(controller.getState?.());
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      syncTimelineCaptureUi(null);
    };
    void waitForTimeline();
    window.setInterval(() => {
      if (state.appEnabled) syncTimelineCaptureUi();
    }, 750);
  }

  function ensureRootHost() {
    const fs = document.fullscreenElement;
    const fullscreenActive = Boolean(fs);
    root.classList.toggle("fso-fullscreen-active", fullscreenActive);

    // When the player fullscreen element can contain HTML (YouTube and most
    // streaming players), mount CineScan inside it. This keeps the MP genuinely
    // interactive instead of relying on a full-viewport popover hit-test layer.
    if (fs && fs.tagName !== "VIDEO") {
      try { if (root.matches(":popover-open")) root.hidePopover(); } catch (_) {}
      root.removeAttribute("popover");
      if (root.parentElement !== fs) {
        try { fs.appendChild(root); } catch (_) {}
      }
      return;
    }

    // Windowed mode — and the rare case where the VIDEO element itself is the
    // fullscreen element — uses the Chromium top layer. The root has a zero-size
    // hit box; only CineScan's actual controls accept pointer events.
    if (root.parentElement !== document.documentElement) {
      try { document.documentElement.appendChild(root); } catch (_) {}
    }
    if (bringRootToTopLayer()) return;
  }

  const overlaySelect = $("#fso-overlay-select");
  // Live overlay-opacity updates are deliberately scoped to the overlay canvas.
  // No change to matte dimming or False Color opacity.
  const overlayOpacityInput = $("#fso-overlay-opacity");
  const overlayOpacityValue = $("#fso-overlay-opacity-value");
  if (overlayOpacityInput && overlayOpacityValue) {
    const syncOverlayOpacity = (value, persist = false) => {
      const pct = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
      state.lineOpacity = pct / 100;
      overlayOpacityInput.value = String(pct);
      overlayOpacityValue.textContent = `${pct}%`;
      if (persist) localStorage.setItem("fso-overlay-opacity", String(state.lineOpacity));
      draw();
    };
    overlayOpacityInput.value = String(Math.round(state.lineOpacity * 100));
    overlayOpacityValue.textContent = `${Math.round(state.lineOpacity * 100)}%`;
    overlayOpacityInput.addEventListener("input", event => syncOverlayOpacity(event.target.value, true));
    overlayOpacityInput.addEventListener("change", event => syncOverlayOpacity(event.target.value, true));
  }
  const matteSelect = $("#fso-matte-select");
  overlayOptions.forEach(([v, t]) => overlaySelect.add(new Option(t, v)));

  function setCustomOverlayOption(name) {
    let option = Array.from(overlaySelect.options).find(item => item.value === "custom");
    if (!option) {
      option = new Option(name || "Uploaded overlay", "custom");
      overlaySelect.add(option);
    }
    option.textContent = name || "Uploaded overlay";
    state.customOverlayName = option.textContent;
    const renameButton = $("#fso-overlay-rename");
    if (renameButton) renameButton.classList.toggle("fso-hidden", !state.customOverlayImage);
  }

  $("#fso-close").onclick = () => setToolbar(false);
  if ($("#fso-app-close")) $("#fso-app-close").onclick = () => setApp(false);
  if ($("#fso-redock")) $("#fso-redock").onclick = () => window.dispatchEvent(new CustomEvent("fso-redock-all"));
  pill.onclick = () => setToolbar(true);
  if (favOpen) favOpen.onclick = () => setToolbar(true);
  applyColorWeightBetaAvailability();
  setupTimelineCaptureIntegration();
  moveTimelineSectionToBottom();
  loadFavoriteDock();
  setupFavoriteDockPinning();
  setupDelayedTooltips();
  setupFavoriteDockDragging();
  renderChainTimeline();
  setupToolbarSectionReordering();
  setupMainPanelInteractionRecovery();
  setupToolbarSectionCollapsing();
  queueMicrotask(() => {
    setupSectionQuickToggles();
    applyUniversalPanelLook();
    setupCustomHotkeys();
    setupTipsMenu();
    setupThemeColorSettings();
  });
  document.addEventListener("mousemove", handlePillMouseActivity, { passive: true });
  $("#fso-pick").onclick = () => togglePickMode();
  $("#fso-draw-box").onclick = () => toggleDrawBoxMode();
  $("#fso-clear-box").onclick = () => clearTargets();
  $("#fso-settings").onclick = () => setSettings(true);
  $("#fso-settings-close").onclick = () => setSettings(false);
  $("#fso-header-bank")?.addEventListener("click", async event => {
    event.preventDefault();
    event.stopPropagation();
    // The Image Bank can contain Timeline captures, manual screenshots, and GIFs.
    // Wait through content-script injection races instead of silently dropping the click.
    await toggleImageBankReliable();
  });
  if (root.querySelector(".fso-screenshot-capture-switch")) {
    const group = root.querySelector(".fso-screenshot-capture-switch");
    const controls = [...group.querySelectorAll("[data-screenshot-capture-type]")];
    const syncScreenshotCaptureType = value => {
      const next = ["clean", "overlay", "both"].includes(value) ? value : "clean";
      state.screenshotCaptureType = next;
      const index = Math.max(0, controls.findIndex(button => button.dataset.screenshotCaptureType === next));
      group.dataset.activeIndex = String(index);
      controls.forEach((button, i) => {
        const active = i === index;
        button.classList.toggle("fso-active", active);
        button.setAttribute("aria-checked", active ? "true" : "false");
        button.tabIndex = active ? 0 : -1;
      });
    };
    const choose = value => {
      syncScreenshotCaptureType(value);
      localStorage.setItem("fso-screenshot-capture-type", state.screenshotCaptureType);
    };
    controls.forEach(button => button.addEventListener("click", () => choose(button.dataset.screenshotCaptureType)));
    group.addEventListener("keydown", event => {
      if (!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
      event.preventDefault();
      let index = Math.max(0, controls.findIndex(button => button.getAttribute("aria-checked") === "true"));
      if (event.key === "Home") index = 0;
      else if (event.key === "End") index = controls.length - 1;
      else index = (index + (event.key === "ArrowLeft" ? -1 : 1) + controls.length) % controls.length;
      const next = controls[index]; choose(next.dataset.screenshotCaptureType); next.focus();
    });
    syncScreenshotCaptureType(state.screenshotCaptureType);
  }

  if ($("#fso-screenshot-destination")) {
    const destination = $("#fso-screenshot-destination");
    const group = root.querySelector(".fso-screenshot-destination-switch");
    const controls = [...(group?.querySelectorAll("[data-screenshot-destination]") || [])];
    const syncScreenshotDestination = value => {
      const next = ["files", "bank", "both"].includes(value) ? value : "both";
      destination.value = next;
      const index = Math.max(0, controls.findIndex(button => button.dataset.screenshotDestination === next));
      if (group) group.dataset.activeIndex = String(index);
      controls.forEach((button, i) => {
        const active = i === index;
        button.classList.toggle("fso-active", active);
        button.setAttribute("aria-checked", active ? "true" : "false");
        button.tabIndex = active ? 0 : -1;
      });
    };
    const choose = value => {
      const next = ["files", "bank", "both"].includes(value) ? value : "both";
      state.outputDestination = next;
      localStorage.setItem("cinescan-output-destination", next);
      syncScreenshotDestination(next);
      window.dispatchEvent(new CustomEvent("CINESCAN_OUTPUT_DESTINATION_CHANGED", { detail:{ value:next } }));
    };
    controls.forEach(button => button.addEventListener("click", () => choose(button.dataset.screenshotDestination)));
    group?.addEventListener("keydown", event => {
      if (!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
      event.preventDefault();
      let index = Math.max(0, controls.findIndex(button => button.getAttribute("aria-checked") === "true"));
      if (event.key === "Home") index = 0;
      else if (event.key === "End") index = controls.length - 1;
      else index = (index + (event.key === "ArrowLeft" ? -1 : 1) + controls.length) % controls.length;
      const next = controls[index]; choose(next.dataset.screenshotDestination); next.focus();
    });
    syncScreenshotDestination(state.outputDestination);
    destination.addEventListener("change", event => choose(event.target.value));
    window.addEventListener("CINESCAN_OUTPUT_DESTINATION_CHANGED", event => {
      const value = event?.detail?.value;
      if (!["files", "bank", "both"].includes(value)) return;
      state.outputDestination = value; syncScreenshotDestination(value);
    });
  }

  if ($("#fso-frame-jump-modifier")) {
    const input = $("#fso-frame-jump-modifier");
    input.value = String(state.frameJumpModifier);
    input.addEventListener("change", () => {
      state.frameJumpModifier = Math.max(2, Math.min(60, Math.round(Number(input.value) || 5)));
      input.value = String(state.frameJumpModifier);
      localStorage.setItem("fso-frame-jump-modifier", String(state.frameJumpModifier));
      renderCustomHotkeys();
      const tip = $("#fso-tip-frame-jump"); if (tip) tip.textContent = String(state.frameJumpModifier);
      window.dispatchEvent(new CustomEvent("CINESCAN_FRAME_JUMP_CHANGED", { detail:{ value:state.frameJumpModifier } }));
    });
  }
  if ($("#fso-quick-gif-seconds")) {
    const input = $("#fso-quick-gif-seconds");
    input.value = String(Number(state.quickGifSeconds.toFixed(1)));
    input.addEventListener("change", () => {
      state.quickGifSeconds = Math.max(.5, Math.min(30, Math.round((Number(input.value) || 3) * 2) / 2));
      input.value = String(Number(state.quickGifSeconds.toFixed(1)));
      localStorage.setItem("fso-quick-gif-seconds", String(state.quickGifSeconds));
      updateGifQuickHotkeyBadge();
      window.dispatchEvent(new CustomEvent("CINESCAN_QUICK_GIF_SECONDS_CHANGED", { detail:{ value:state.quickGifSeconds } }));
    });
  }

  if ($("#fso-gif-thumbnail-timeline")) {
    const input = $("#fso-gif-thumbnail-timeline");
    input.checked = state.gifThumbnailTimelineEnabled;
    input.addEventListener("change", () => {
      state.gifThumbnailTimelineEnabled = Boolean(input.checked);
      localStorage.setItem("fso-gif-thumbnail-timeline", state.gifThumbnailTimelineEnabled ? "1" : "0");
      window.__gifMakerPlaygroundController?.setThumbnailTimelineEnabled?.(state.gifThumbnailTimelineEnabled);
      window.dispatchEvent(new CustomEvent("CINESCAN_GIF_THUMBNAILS_CHANGED", { detail:{ enabled:state.gifThumbnailTimelineEnabled } }));
    });
  }

  function syncScreenshotSelectedPathUi() {
    const pathEl = $("#fso-screenshot-selected-path");
    if (!pathEl) return;
    const value = String(state.screenshotSelectedPath || "").trim();
    pathEl.classList.toggle("fso-hidden", !value);
    const strong = pathEl.querySelector("strong");
    if (strong) strong.textContent = value;
    pathEl.title = value;
  }

  function rememberSharedSaveDirectory(value) {
    const clean = String(value || "").trim();
    if (!clean) return;
    state.screenshotSelectedPath = clean;
    try {
      localStorage.setItem("fso-save-selected-path", clean);
      localStorage.setItem("fso-screenshot-selected-path", clean);
    } catch (_) {}
    syncScreenshotSelectedPathUi();
  }

  function sharedSaveLocationLabel() {
    const resolved = String(state.screenshotSelectedPath || localStorage.getItem("fso-save-selected-path") || "").trim();
    if (resolved) return resolved;
    const folder = sanitizeScreenshotFolder(state.screenshotFolder || localStorage.getItem("fso-screenshot-folder") || "CineScan");
    return folder ? `Downloads/${folder}` : "Downloads";
  }

  function syncSpSaveLocationUi() {
    const label = sharedSaveLocationLabel();
    ["#fso-shot-save-path", "#fso-chain-save-path"].forEach(selector => {
      const el = $(selector);
      if (!el) return;
      el.textContent = label;
      el.title = label;
    });
    window.dispatchEvent(new CustomEvent("CINESCAN_FILE_DIRECTORY_CHANGED", { detail:{ kind:"save", path: state.screenshotSelectedPath || "", displayPath:label } }));
  }

  async function revealSharedSaveDirectory() {
    const downloadId = Number(localStorage.getItem("fso-last-download-id") || 0);
    try {
      const response = await chrome.runtime.sendMessage({ type:"FSO_SHOW_SAVE_DIRECTORY", downloadId });
      if (!response?.ok) throw new Error(response?.error || "Could not open save folder");
    } catch (error) {
      showAppNotice("Could not open the save folder", 2200);
    }
  }

  function chooseSharedSaveFolder() {
    const current = sanitizeScreenshotFolder(state.screenshotFolder || "CineScan");
    const next = prompt("Save folder inside Downloads", current);
    if (next == null) return;
    const clean = sanitizeScreenshotFolder(next);
    state.screenshotFolder = clean;
    state.screenshotSelectedPath = "";
    localStorage.setItem("fso-screenshot-folder", clean);
    localStorage.removeItem("fso-save-selected-path");
    localStorage.removeItem("fso-screenshot-selected-path");
    const settingsInput = $("#fso-screenshot-folder");
    if (settingsInput) settingsInput.value = clean;
    syncScreenshotSelectedPathUi();
    syncSpSaveLocationUi();
    showAppNotice(`Save folder: Downloads/${clean}`, 2200);
  }

  function setupSettingsCategoryAccordion() {
    const categories = Array.from(root.querySelectorAll("#fso-settings-panel details.fso-settings-category-disclosure"));
    if (!categories.length) return;
    let saved = "";
    try { saved = localStorage.getItem("fso-settings-open-category") || ""; } catch (_) {}
    const initial = categories.find(item => item.dataset.settingsCategory === saved) || categories[0];
    categories.forEach(item => { item.open = item === initial; });
    categories.forEach(item => item.addEventListener("toggle", () => {
      if (!item.open) return;
      categories.forEach(other => { if (other !== item) other.open = false; });
      try { localStorage.setItem("fso-settings-open-category", item.dataset.settingsCategory || ""); } catch (_) {}
      requestAnimationFrame(updateSettingsScrollDebug);
    }));
  }

  if ($("#fso-screenshot-folder")) {
    $("#fso-screenshot-folder").value = state.screenshotFolder;
    $("#fso-screenshot-folder").addEventListener("change", event => {
      state.screenshotFolder = sanitizeScreenshotFolder(event.target.value);
      event.target.value = state.screenshotFolder;
      localStorage.setItem("fso-screenshot-folder", state.screenshotFolder);
      // The resolved OS path belongs to the previous folder until the next successful save.
      state.screenshotSelectedPath = "";
      localStorage.removeItem("fso-save-selected-path");
      localStorage.removeItem("fso-screenshot-selected-path");
      syncScreenshotSelectedPathUi();
      syncSpSaveLocationUi();
    });
  }
  if ($("#fso-screenshot-ask")) {
    $("#fso-screenshot-ask").checked = state.screenshotAskEachTime;
    $("#fso-screenshot-ask").addEventListener("change", event => {
      state.screenshotAskEachTime = Boolean(event.target.checked);
      localStorage.setItem("fso-screenshot-ask", state.screenshotAskEachTime ? "1" : "0");
      syncScreenshotSelectedPathUi();
    });
    syncScreenshotSelectedPathUi();
  }
  // Diagnostics are opt-in to keep non-screenshot tools free of tracing overhead.
  const debugRecordInput = $("#fso-shot-debug-record");
  if (debugRecordInput) {
    debugRecordInput.checked = screenshotDebug.recording;
    debugRecordInput.addEventListener("change", () => {
      screenshotDebug.recording = Boolean(debugRecordInput.checked);
      localStorage.setItem("fso-shot-debug-record", screenshotDebug.recording ? "1" : "0");
      screenshotDebugMessage(screenshotDebug.recording ? "Recording screenshot captures" : "Recording off; use Test Overlay");
    });
  }
  $("#fso-shot-debug-export")?.addEventListener("click", screenshotDebugExport);
  $("#fso-shot-debug-clear")?.addEventListener("click", () => {
    screenshotDebug.events = [];
    screenshotDebug.attempts = 0;
    screenshotDebugMessage("Diagnostic history cleared");
  });
  $("#fso-shot-debug-test")?.addEventListener("click", async () => {
    if (screenshotDebug.busy) return;
    screenshotDebug.busy = true;
    screenshotDebug.traceDepth += 1;
    const button = $("#fso-shot-debug-test");
    if (button) { button.disabled = true; button.textContent = "Testing…"; }
    screenshotDebug.attempts += 1;
    screenshotDebugLog("test-start", { capture: "clean+overlay", state: screenshotDebugSnapshot() });
    try {
      const clean = await captureFrameDataUrl("clean");
      if (!clean) throw new Error("Clean frame unavailable");
      const overlay = await captureFrameDataUrl("overlay");
      if (!overlay) throw new Error("Overlay frame unavailable");
      const comparison = await screenshotDebugCompare(clean, overlay);
      screenshotDebugLog("test-comparison", comparison);
      const enabled = Boolean(state.falseColorOn || state.overlayOn || state.matte !== "none");
      if (enabled && comparison.changedPixelsPct < 0.5) {
        screenshotDebugLog("overlay-identical-warning", { reason: "Enabled effects but Clean and Overlay samples are nearly identical; check layer visibility and source motion." });
        screenshotDebugMessage("Warning: overlay looks identical to clean");
      } else screenshotDebugMessage(`Test complete: ${comparison.changedPixelsPct}% pixels differ`);
    } catch (error) {
      screenshotDebugLog("test-failed", { reason: screenshotDebugSafeError(error) });
      screenshotDebugMessage("Test failed — export report");
    } finally {
      screenshotDebug.traceDepth = Math.max(0, screenshotDebug.traceDepth - 1);
      screenshotDebug.busy = false;
      if (button) { button.disabled = false; button.textContent = "Test Overlay"; }
    }
  });
  setupSettingsCategoryAccordion();
  window.addEventListener("CINESCAN_FILE_DIRECTORY_CHANGED", event => {
    rememberSharedSaveDirectory(event?.detail?.path || "");
  });
  ["#fso-shot-save-location", "#fso-chain-save-location"].forEach(selector => {
    $(selector)?.addEventListener("click", revealSharedSaveDirectory);
  });
  ["#fso-shot-save-change", "#fso-chain-save-change"].forEach(selector => {
    $(selector)?.addEventListener("click", chooseSharedSaveFolder);
  });
  window.addEventListener("CINESCAN_REVEAL_SAVE_FOLDER_REQUEST", revealSharedSaveDirectory);
  window.addEventListener("CINESCAN_CHANGE_SAVE_FOLDER_REQUEST", chooseSharedSaveFolder);
  syncSpSaveLocationUi();
  if ($("#fso-color-weight-beta")) {
    $("#fso-color-weight-beta").checked = state.colorWeightBetaEnabled;
    $("#fso-color-weight-beta").onchange = (e) => {
      state.colorWeightBetaEnabled = !!e.target.checked;
      applyColorWeightBetaAvailability({ persist: true });
      if (state.colorWeightBetaEnabled) {
        const section = root.querySelector(".fso-color-section");
        section?.classList.add("fso-beta-just-enabled");
        setTimeout(() => section?.classList.remove("fso-beta-just-enabled"), 420);
      }
    };
  }
  $("#fso-toggle-overlay").onclick = () => toggleOverlay();
  if ($("#fso-overlay-upload")) $("#fso-overlay-upload").onclick = () => $("#fso-overlay-file")?.click();
  const overlayDropzone = $("#fso-overlay-dropzone");
  overlayDropzone?.addEventListener("click", () => $("#fso-overlay-file")?.click());
  overlayDropzone?.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("#fso-overlay-file")?.click();
    }
  });
  ["dragenter", "dragover"].forEach(type => overlayDropzone?.addEventListener(type, event => {
    event.preventDefault();
    overlayDropzone.classList.add("fso-dragover");
  }));
  ["dragleave", "drop"].forEach(type => overlayDropzone?.addEventListener(type, event => {
    event.preventDefault();
    overlayDropzone.classList.remove("fso-dragover");
  }));
  overlayDropzone?.addEventListener("drop", event => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    const input = $("#fso-overlay-file");
    if (!input) return;
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (_) {}
  });
  if ($("#fso-overlay-file")) $("#fso-overlay-file").onchange = event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (state.customOverlayUrl) URL.revokeObjectURL(state.customOverlayUrl);
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      state.customOverlayImage = image;
      state.customOverlayUrl = url;
      setCustomOverlayOption(file.name.replace(/\.[^.]+$/, "") || file.name);
      state.overlay = "custom";
      $("#fso-overlay-select").value = "custom";
      if (!state.overlayOn) toggleOverlay(); else scheduleDraw();
      updateSectionSummaries();
    };
    image.onerror = () => URL.revokeObjectURL(url);
    image.src = url;
    event.target.value = "";
  };
  if ($("#fso-overlay-rename")) $("#fso-overlay-rename").onclick = () => {
    if (!state.customOverlayImage) return;
    const current = state.customOverlayName || "Uploaded overlay";
    const next = window.prompt("Rename overlay", current);
    if (next == null) return;
    const clean = next.trim();
    if (!clean) return;
    setCustomOverlayOption(clean);
    overlaySelect.value = "custom";
    updateSectionSummaries();
  };
  $("#fso-false-color").onclick = () => toggleFalseColor();
  $("#fso-ire-scale").onclick = () => toggleIreScale();
  $("#fso-color-weight").onclick = () => toggleColorWeight();
  $("#fso-color-clipping").onclick = () => toggleColorClipping();
  $("#fso-false-color-mode").onchange = (e) => { state.falseColorMode = e.target.value; state.falseColorLastKey = ""; state.directFalseColorModeKey = ""; updateSpectrumPreview(); draw(); };
  $("#fso-shot-clean").onclick = () => saveScreenshot("clean");
  $("#fso-shot-overlay").onclick = () => saveScreenshot("overlay");
  $("#fso-shot-both").onclick = () => saveBoth();
  if ($("#fso-shot-capture-selected")) $("#fso-shot-capture-selected").onclick = () => captureSelectedScreenshot();
  const openChainImagePicker = (e) => {
    e?.preventDefault();
    e?.stopPropagation();
    const input = $("#fso-chain-file");
    if (!input) return;
    input.value = "";
    input.click();
  };
  const chainClearTimeline = $("#fso-chain-clear");
  if (chainClearTimeline) chainClearTimeline.onclick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!state.chainImages.length) return;
    const count = state.chainImages.length;
    const confirmed = await showCinescanConfirm({
      title: "Clear Image Chain?",
      message: `Remove all ${count} frame${count === 1 ? "" : "s"} from this timeline?`,
      confirmLabel: "Clear Timeline",
      danger: true
    });
    if (!confirmed) return;
    state.chainImages.splice(0, state.chainImages.length);
    stopChainPreview();
    renderChainTimeline();
    startChainPreview();
  };
  if ($("#fso-chain-upload")) {
    const dropzone = $("#fso-chain-upload");
    dropzone.onclick = openChainImagePicker;
    ["dragenter", "dragover"].forEach(type => dropzone.addEventListener(type, e => { e.preventDefault(); e.stopPropagation(); dropzone.classList.add("fso-drop-active"); }));
    ["dragleave", "drop"].forEach(type => dropzone.addEventListener(type, e => { e.preventDefault(); e.stopPropagation(); dropzone.classList.remove("fso-drop-active"); }));
    dropzone.addEventListener("drop", async e => {
      const files = Array.from(e.dataTransfer?.files || []).filter(file => file.type.startsWith("image/"));
      if (files.length) await addUploadedChainImages(files);
    });
  }
  if ($("#fso-chain-dock-add")) $("#fso-chain-dock-add").onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    await captureToChain();
  };
  if ($("#fso-chain-file")) $("#fso-chain-file").onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length) await addUploadedChainImages(files);
    e.target.value = "";
  };
  if ($("#fso-chain-dock-export")) $("#fso-chain-dock-export").onclick = (e) => {
    e.stopPropagation();
    $("#fso-chain-dock-export-menu")?.classList.toggle("fso-hidden");
  };
  const runChainExport = async (format) => {
    const status = $("#fso-chain-export-status");
    const exportButton = $("#fso-chain-dock-export");
    const buttons = [
      exportButton,
      $("#fso-chain-dock-export-gif"),
      $("#fso-chain-dock-export-webm"),
      $("#fso-chain-export-gif"),
      $("#fso-chain-export-webm")
    ].filter(Boolean);
    const label = format.toUpperCase();
    if (status) { status.textContent = `Exporting ${label}…`; status.classList.remove("fso-error"); }
    showAppNotice(`Exporting Image Chain ${label}…`, 1800);
    buttons.forEach(button => { button.disabled = true; });
    if (exportButton) exportButton.textContent = "Working…";
    try {
      if (format === "gif") await exportChainGif();
      else await exportChainWebm();
      if (status) status.textContent = "Export sent to Downloads";
      showAppNotice(`Image Chain ${label} sent to Downloads`, 2200);
      setTimeout(() => {
        $("#fso-chain-dock-export-menu")?.classList.add("fso-hidden");
        $("#fso-chain-export-menu")?.classList.add("fso-hidden");
      }, 500);
    } catch (error) {
      console.error("CineScan chain export failed", error);
      const message = error?.message || "Export failed";
      if (status) { status.textContent = message; status.classList.add("fso-error"); }
      showAppNotice(message, 4200);
    } finally {
      buttons.forEach(button => { button.disabled = false; });
      if (exportButton) exportButton.textContent = "Export";
    }
  };
  if ($("#fso-chain-dock-export-gif")) $("#fso-chain-dock-export-gif").onclick = () => runChainExport("gif");
  if ($("#fso-chain-dock-export-webm")) $("#fso-chain-dock-export-webm").onclick = () => runChainExport("webm");
  const parseMatteInput = (raw) => {
    const text = String(raw || "").trim().toLowerCase();
    if (!text || text === "none" || text === "no matte" || text === "off") return "none";
    const cleaned = text.replace(/\s+/g, "").replace(/:1$/, "");
    if (cleaned === "16:9") return String(16 / 9);
    if (cleaned === "4:3") return String(4 / 3);
    if (cleaned === "1:1") return "1";
    const ratioParts = cleaned.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (ratioParts) {
      const a = Number(ratioParts[1]);
      const b = Number(ratioParts[2]);
      if (a > 0 && b > 0) return String(a / b);
    }
    const numeric = Number.parseFloat(cleaned);
    return Number.isFinite(numeric) && numeric > 0 ? String(numeric) : null;
  };
  const applyMatteInput = () => {
    const parsed = parseMatteInput(matteSelect.value);
    if (parsed === null) return;
    const wasOff = state.matte === "none";
    state.matte = parsed;
    if (wasOff && parsed !== "none") {
      state.matteEdges = false;
      const edgesButton = $("#fso-matte-edges");
      if (edgesButton) {
        edgesButton.textContent = "Off";
        edgesButton.classList.remove("fso-active");
      }
    }
    updateSectionSummaries();
    draw();
  };
  // CineScan 2.28 — Matte editable combobox.
  // Opening with the arrow always restores the complete preset list.
  // The popup uses event delegation so options remain clickable even after rerenders.
  const matteMenuButton = $("#fso-matte-menu-button");
  const matteCombo = matteSelect?.closest(".fso-matte-combo");
  const mattePresets = ["No matte", "2.39:1", "2.00:1", "1.85:1", "16:9", "1.66:1", "4:3", "1:1"];
  const matteMenu = document.createElement("div");
  matteMenu.id = "fso-matte-popover";
  matteMenu.className = "fso-matte-popover fso-hidden";
  matteMenu.setAttribute("role", "listbox");
  matteMenu.setAttribute("aria-label", "Matte presets");
  root.appendChild(matteMenu);

  let matteMenuOpen = false;
  let matteActiveIndex = -1;
  let matteFiltered = [...mattePresets];

  const renderMatteMenu = () => {
    const current = matteSelect.value.trim() || "No matte";
    matteMenu.innerHTML = matteFiltered.map((value, index) => `
      <button class="fso-matte-option${index === matteActiveIndex ? " fso-active-option" : ""}"
        type="button" role="option" aria-selected="${current === value}"
        data-matte-index="${index}" data-matte-value="${value}">
        <span>${value}</span>${current === value ? '<span class="fso-matte-check">✓</span>' : ''}
      </button>`).join("");
  };

  const showAllMatteOptions = () => {
    matteFiltered = [...mattePresets];
    matteActiveIndex = -1;
    renderMatteMenu();
  };

  const filterMatteOptions = () => {
    const query = matteSelect.value.trim().toLowerCase();
    matteFiltered = query
      ? mattePresets.filter(value => value.toLowerCase().includes(query))
      : [...mattePresets];
    if (!matteFiltered.length && matteSelect.value.trim()) matteFiltered = [matteSelect.value.trim()];
    matteActiveIndex = Math.min(matteActiveIndex, matteFiltered.length - 1);
    renderMatteMenu();
  };

  const positionMatteMenu = () => {
    if (!matteMenuOpen || !matteCombo) return;
    const rect = matteCombo.getBoundingClientRect();
    const margin = 8;
    const width = Math.max(156, rect.width);
    const uiViewport = getUiViewport();
    matteMenu.style.width = `${width}px`;
    matteMenu.style.left = `${Math.max(margin, Math.min(rect.left, uiViewport.width - width - margin))}px`;
    matteMenu.style.top = `${rect.bottom + 6}px`;
    matteMenu.style.bottom = "auto";
    requestAnimationFrame(() => {
      if (!matteMenuOpen) return;
      const menuRect = matteMenu.getBoundingClientRect();
      if (menuRect.bottom > uiViewport.height - margin) {
        matteMenu.style.top = "auto";
        matteMenu.style.bottom = `${Math.max(margin, uiViewport.height - rect.top + 6)}px`;
      }
    });
  };

  const setMatteMenuOpen = (next, { showAll = false } = {}) => {
    matteMenuOpen = Boolean(next);
    matteMenu.classList.toggle("fso-hidden", !matteMenuOpen);
    matteCombo?.classList.toggle("fso-open", matteMenuOpen);
    matteSelect?.setAttribute("aria-expanded", String(matteMenuOpen));
    matteMenuButton?.setAttribute("aria-expanded", String(matteMenuOpen));
    if (matteMenuButton) matteMenuButton.textContent = matteMenuOpen ? "▴" : "▾";
    if (matteMenuOpen) {
      if (showAll) showAllMatteOptions();
      else filterMatteOptions();
      positionMatteMenu();
    } else {
      matteActiveIndex = -1;
    }
  };

  const chooseMatte = value => {
    matteSelect.value = value === "No matte" ? "" : value;
    applyMatteInput();
    setMatteMenuOpen(false);
    matteSelect.focus({ preventScroll: true });
  };

  matteSelect?.setAttribute("role", "combobox");
  matteSelect?.setAttribute("aria-autocomplete", "list");
  matteSelect?.setAttribute("aria-controls", "fso-matte-popover");
  matteSelect?.setAttribute("aria-expanded", "false");
  matteMenuButton?.setAttribute("type", "button");
  matteMenuButton?.setAttribute("aria-controls", "fso-matte-popover");

  matteMenuButton?.addEventListener("pointerdown", event => {
    event.preventDefault();
    event.stopPropagation();
  });
  matteMenuButton?.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    setMatteMenuOpen(!matteMenuOpen, { showAll: true });
  });

  // The ratio text remains editable. Every other part of the preset field opens the full menu.
  matteCombo?.addEventListener("pointerdown", event => {
    if (event.target.closest("#fso-matte-select")) return;
    event.preventDefault();
    event.stopPropagation();
  });
  matteCombo?.addEventListener("click", event => {
    if (event.target.closest("#fso-matte-select")) return;
    event.preventDefault();
    event.stopPropagation();
    setMatteMenuOpen(!matteMenuOpen, { showAll: true });
  });

  // Make the entire preset side of the field a reliable menu trigger.
  const mattePresetTriggers = [
    matteCombo?.querySelector(".fso-matte-field-icon"),
    matteCombo?.querySelector(".fso-matte-combo-helper")
  ].filter(Boolean);
  mattePresetTriggers.forEach(trigger => {
    trigger.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    trigger.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      setMatteMenuOpen(!matteMenuOpen, { showAll: true });
    });
  });

  // Event delegation keeps options functional after every menu rerender.
  matteMenu.addEventListener("pointerdown", event => {
    const option = event.target.closest(".fso-matte-option");
    if (!option) return;
    event.preventDefault();
    event.stopPropagation();
    chooseMatte(option.dataset.matteValue || "No matte");
  });
  matteMenu.addEventListener("pointermove", event => {
    const option = event.target.closest(".fso-matte-option");
    if (!option) return;
    const nextIndex = Number(option.dataset.matteIndex);
    if (nextIndex !== matteActiveIndex) {
      matteActiveIndex = nextIndex;
      renderMatteMenu();
    }
  });

  matteSelect?.addEventListener("pointerdown", event => event.stopPropagation());
  matteSelect?.addEventListener("click", event => event.stopPropagation());
  matteSelect?.addEventListener("input", () => {
    if (!matteMenuOpen) setMatteMenuOpen(true);
    else { filterMatteOptions(); positionMatteMenu(); }
    const value = matteSelect.value.trim();
    if (/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(value)) applyMatteInput();
  });
  matteSelect?.addEventListener("change", applyMatteInput);
  matteSelect?.addEventListener("blur", () => {
    setTimeout(() => {
      applyMatteInput();
      if (!matteMenu.matches(":hover")) setMatteMenuOpen(false);
    }, 120);
  });
  matteSelect?.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!matteMenuOpen) setMatteMenuOpen(true, { showAll: true });
      matteActiveIndex = Math.min(matteActiveIndex + 1, matteFiltered.length - 1);
      renderMatteMenu();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!matteMenuOpen) setMatteMenuOpen(true, { showAll: true });
      matteActiveIndex = Math.max(matteActiveIndex - 1, 0);
      renderMatteMenu();
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (matteMenuOpen && matteActiveIndex >= 0 && matteFiltered[matteActiveIndex]) chooseMatte(matteFiltered[matteActiveIndex]);
      else { applyMatteInput(); setMatteMenuOpen(false); matteSelect.blur(); }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setMatteMenuOpen(false);
      matteSelect.blur();
    }
  });

  document.addEventListener("pointerdown", event => {
    if (!matteMenuOpen) return;
    if (!matteCombo.contains(event.target) && !matteMenu.contains(event.target)) setMatteMenuOpen(false);
  }, true);
  window.addEventListener("resize", positionMatteMenu, { passive: true });
  window.addEventListener("scroll", positionMatteMenu, { passive: true, capture: true });
  const matteDim = $("#fso-matte-dim");
  const matteDimValue = $("#fso-matte-dim-value");
  const syncMatteDimControl = () => {
    if (!matteDim) return;
    matteDim.style.setProperty("--fso-matte-dim-fill", `${Math.max(0, Math.min(100, Number(matteDim.value) || 0))}%`);
  };
  syncMatteDimControl();
  const applyMatteDimValue = value => {
    if (!matteDim) return;
    const next = Math.max(0, Math.min(100, Number(value) || 0));
    matteDim.value = String(Math.round(next));
    state.matteDim = next;
    state.dimOutside = state.matteDim > 0;
    if (matteDimValue) matteDimValue.textContent = `${Math.round(state.matteDim)}%`;
    syncMatteDimControl();
    updateSectionSummaries();
    draw();
  };
  if (matteDim) {
    matteDim.oninput = () => applyMatteDimValue(matteDim.value);
    let matteDimDrag = null;
    const updateMatteDimFromPointer = event => {
      if (!matteDimDrag || event.pointerId !== matteDimDrag.pointerId) return;
      const rect = matteDim.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      applyMatteDimValue(ratio * 100);
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    matteDim.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      matteDimDrag = { pointerId: event.pointerId };
      matteDim.classList.add("fso-dim-dragging");
      try { matteDim.setPointerCapture?.(event.pointerId); } catch (_) {}
      updateMatteDimFromPointer(event);
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    }, true);
    window.addEventListener("pointermove", updateMatteDimFromPointer, true);
    const finishMatteDimDrag = event => {
      if (!matteDimDrag || event.pointerId !== matteDimDrag.pointerId) return;
      updateMatteDimFromPointer(event);
      try { matteDim.releasePointerCapture?.(event.pointerId); } catch (_) {}
      matteDim.classList.remove("fso-dim-dragging");
      matteDimDrag = null;
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("pointerup", finishMatteDimDrag, true);
    window.addEventListener("pointercancel", event => {
      if (!matteDimDrag || event.pointerId !== matteDimDrag.pointerId) return;
      matteDim.classList.remove("fso-dim-dragging");
      matteDimDrag = null;
    }, true);
  }
  const matteEdgesButton = $("#fso-matte-edges");
  if (matteEdgesButton) matteEdgesButton.onclick = () => {
    state.matteEdges = !state.matteEdges;
    matteEdgesButton.textContent = state.matteEdges ? "On" : "Off";
    matteEdgesButton.classList.toggle("fso-active", state.matteEdges);
    updateSectionSummaries();
    draw();
  };
  $("#fso-beta-black-bars").onclick = () => {
    state.ignoreBlackBarsBeta = !state.ignoreBlackBarsBeta;
    $("#fso-beta-black-bars").textContent = state.ignoreBlackBarsBeta ? "Ignore baked black bars: on BETA" : "Ignore baked black bars: off BETA";
    $("#fso-beta-black-bars").classList.toggle("fso-active", state.ignoreBlackBarsBeta);
    state.activeVideoCropCache = new WeakMap();
    state.falseColorLastKey = "";
    draw();
  };
  overlaySelect.onchange = () => { state.overlay = overlaySelect.value; updateSectionSummaries(); draw(); };
  if ($("#fso-chain-size")) $("#fso-chain-size").onchange = () => {};
  [$("#fso-chain-hold"), $("#fso-chain-fade")].forEach(input => {
    if (!input) return;
    const refresh = () => {
      sanitizeChainTimingInput(input);
      if (state.chainOpen) startChainPreview();
    };
    input.addEventListener("input", refresh);
    input.addEventListener("change", refresh);
    input.addEventListener("wheel", (e) => {
      e.preventDefault();
      const direction = e.deltaY < 0 ? 1 : -1;
      nudgeChainTimingInput(input, direction);
    }, { passive: false });
    setupChainTimingScrub(input);
  });
  document.addEventListener("pointerdown", (e) => {
    const menu = $("#fso-chain-dock-export-menu");
    const wrap = e.target?.closest?.(".fso-chain-export-wrap");
    if (menu && !wrap) menu.classList.add("fso-hidden");
  }, true);

  const clampSettingsScrollMultiplier = value => Math.max(1, Math.min(40, Math.round(Number(value) || 8)));
  let settingsScrollMultiplier = clampSettingsScrollMultiplier(localStorage.getItem("fso-settings-scroll-multiplier") || 8);
  let settingsLastWheel = { raw: 0, effective: 0, mode: 0 };

  function getSettingsScrollMetrics() {
    if (!settingsBody) return { top: 0, max: 0, client: 0, height: 0, ratio: 1 };
    const client = Math.max(0, settingsBody.clientHeight || 0);
    const height = Math.max(client, settingsBody.scrollHeight || 0);
    const max = Math.max(0, height - client);
    return { top: Math.max(0, settingsBody.scrollTop || 0), max, client, height, ratio: height ? client / height : 1 };
  }

  function updateSettingsScrollDebug() {
    const metrics = getSettingsScrollMetrics();
    if (settingsScrollTrack && settingsScrollThumb) {
      const trackHeight = Math.max(1, settingsScrollTrack.clientHeight || 1);
      const thumbHeight = Math.min(trackHeight, Math.max(46, trackHeight * metrics.ratio));
      const travel = Math.max(0, trackHeight - thumbHeight);
      const thumbTop = metrics.max > 0 ? travel * (metrics.top / metrics.max) : 0;
      settingsScrollThumb.style.height = `${thumbHeight}px`;
      settingsScrollThumb.style.transform = `translateY(${thumbTop}px)`;
      settingsScrollTrack.classList.toggle("fso-scroll-disabled", metrics.max <= 0);
    }
    const output = $("#fso-scroll-debug-output");
    if (output) {
      output.textContent = [
        `scrollTop: ${Math.round(metrics.top)} px`,
        `maxScroll: ${Math.round(metrics.max)} px`,
        `clientHeight: ${Math.round(metrics.client)} px`,
        `scrollHeight: ${Math.round(metrics.height)} px`,
        `wheel boost: ${settingsScrollMultiplier}x`,
        `last wheel: ${Math.round(settingsLastWheel.raw)} → ${Math.round(settingsLastWheel.effective)} px`,
        `deltaMode: ${settingsLastWheel.mode}`
      ].join("\n");
    }
  }

  function setupSettingsScrolling() {
    if (!settingsBody || settingsBody.dataset.fsoScrollReady === "1") return;
    settingsBody.dataset.fsoScrollReady = "1";

    let settingsScrollTarget = settingsBody.scrollTop || 0;
    let settingsScrollAnimation = 0;
    let settingsScrollAnimating = false;
    const stopSettingsScrollAnimation = () => {
      if (settingsScrollAnimation) cancelAnimationFrame(settingsScrollAnimation);
      settingsScrollAnimation = 0;
      settingsScrollAnimating = false;
      settingsScrollTarget = settingsBody.scrollTop || 0;
    };
    const animateSettingsScroll = () => {
      const metrics = getSettingsScrollMetrics();
      settingsScrollTarget = Math.max(0, Math.min(metrics.max, settingsScrollTarget));
      const current = settingsBody.scrollTop || 0;
      const delta = settingsScrollTarget - current;
      if (Math.abs(delta) < 0.65) {
        settingsScrollAnimating = true;
        settingsBody.scrollTop = settingsScrollTarget;
        settingsScrollAnimating = false;
        settingsScrollAnimation = 0;
        updateSettingsScrollDebug();
        return;
      }
      settingsScrollAnimating = true;
      settingsBody.scrollTop = current + delta * 0.24;
      settingsScrollAnimating = false;
      updateSettingsScrollDebug();
      settingsScrollAnimation = requestAnimationFrame(animateSettingsScroll);
    };
    const queueSettingsScroll = delta => {
      const metrics = getSettingsScrollMetrics();
      settingsScrollTarget = Math.max(0, Math.min(metrics.max, (settingsScrollAnimation ? settingsScrollTarget : settingsBody.scrollTop) + delta));
      if (!settingsScrollAnimation) settingsScrollAnimation = requestAnimationFrame(animateSettingsScroll);
    };

    settingsBody.addEventListener("wheel", event => {
      if (!settingsPanel?.classList.contains("fso-settings-open")) return;
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? Math.max(1, settingsBody.clientHeight) : 1;
      const rawPx = event.deltaY * unit;
      const boosted = rawPx * settingsScrollMultiplier;
      settingsLastWheel = { raw: rawPx, effective: boosted, mode: event.deltaMode };
      if (Math.abs(boosted) < 0.01) return;
      event.preventDefault();
      queueSettingsScroll(boosted);
    }, { passive: false, capture: true });

    settingsBody.addEventListener("scroll", () => {
      if (!settingsScrollAnimating && !settingsScrollAnimation) settingsScrollTarget = settingsBody.scrollTop || 0;
      updateSettingsScrollDebug();
    }, { passive: true });

    let thumbDrag = null;
    settingsScrollThumb?.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      const metrics = getSettingsScrollMetrics();
      if (metrics.max <= 0) return;
      const trackHeight = Math.max(1, settingsScrollTrack?.clientHeight || 1);
      const thumbHeight = Math.max(1, settingsScrollThumb.getBoundingClientRect().height || 1);
      thumbDrag = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startTop: metrics.top,
        travel: Math.max(1, trackHeight - thumbHeight),
        max: metrics.max
      };
      stopSettingsScrollAnimation();
      settingsScrollThumb.setPointerCapture?.(event.pointerId);
      settingsScrollThumb.classList.add("fso-dragging");
      event.preventDefault();
      event.stopPropagation();
    });
    settingsScrollThumb?.addEventListener("pointermove", event => {
      if (!thumbDrag || event.pointerId !== thumbDrag.pointerId) return;
      const dy = event.clientY - thumbDrag.startY;
      settingsBody.scrollTop = thumbDrag.startTop + (dy / thumbDrag.travel) * thumbDrag.max;
      updateSettingsScrollDebug();
      event.preventDefault();
      event.stopPropagation();
    });
    const stopThumbDrag = event => {
      if (!thumbDrag || event.pointerId !== thumbDrag.pointerId) return;
      settingsScrollThumb?.classList.remove("fso-dragging");
      thumbDrag = null;
      event.preventDefault();
      event.stopPropagation();
    };
    settingsScrollThumb?.addEventListener("pointerup", stopThumbDrag);
    settingsScrollThumb?.addEventListener("pointercancel", stopThumbDrag);

    settingsScrollTrack?.addEventListener("pointerdown", event => {
      if (event.target === settingsScrollThumb || event.button !== 0) return;
      stopSettingsScrollAnimation();
      const metrics = getSettingsScrollMetrics();
      if (metrics.max <= 0) return;
      const rect = settingsScrollTrack.getBoundingClientRect();
      const thumbHeight = Math.max(1, settingsScrollThumb?.getBoundingClientRect().height || 1);
      const travel = Math.max(1, rect.height - thumbHeight);
      const centerY = Math.max(0, Math.min(travel, event.clientY - rect.top - thumbHeight / 2));
      settingsBody.scrollTop = (centerY / travel) * metrics.max;
      updateSettingsScrollDebug();
      event.preventDefault();
      event.stopPropagation();
    });

    const scrollSpeed = $("#fso-scroll-speed");
    const scrollSpeedValue = $("#fso-scroll-speed-value");
    const syncScrollSpeedUi = () => {
      if (scrollSpeed) scrollSpeed.value = String(settingsScrollMultiplier);
      if (scrollSpeedValue) scrollSpeedValue.textContent = `${settingsScrollMultiplier}×`;
      updateSettingsScrollDebug();
    };
    if (scrollSpeed) {
      scrollSpeed.value = String(settingsScrollMultiplier);
      scrollSpeed.addEventListener("input", event => {
        settingsScrollMultiplier = clampSettingsScrollMultiplier(event.target.value);
        try { localStorage.setItem("fso-settings-scroll-multiplier", String(settingsScrollMultiplier)); } catch (_) {}
        syncScrollSpeedUi();
      });
    }
    syncScrollSpeedUi();

    const debugTop = $("#fso-scroll-debug-top");
    const debugDown = $("#fso-scroll-debug-down");
    const debugBottom = $("#fso-scroll-debug-bottom");
    const debugCopy = $("#fso-scroll-debug-copy");
    if (debugTop) debugTop.onclick = () => { stopSettingsScrollAnimation(); settingsBody.scrollTop = 0; settingsScrollTarget = 0; updateSettingsScrollDebug(); };
    if (debugDown) debugDown.onclick = () => { stopSettingsScrollAnimation(); settingsBody.scrollTop += 1000; settingsScrollTarget = settingsBody.scrollTop; updateSettingsScrollDebug(); };
    if (debugBottom) debugBottom.onclick = () => { stopSettingsScrollAnimation(); settingsBody.scrollTop = settingsBody.scrollHeight; settingsScrollTarget = settingsBody.scrollTop; updateSettingsScrollDebug(); };
    if (debugCopy) debugCopy.onclick = async () => {
      updateSettingsScrollDebug();
      const report = $("#fso-scroll-debug-output")?.textContent || "Scroll debug unavailable";
      try { await navigator.clipboard.writeText(report); showAppNotice("Scroll debug copied"); }
      catch (_) { showAppNotice("Could not copy scroll debug"); }
    };

    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => requestAnimationFrame(updateSettingsScrollDebug));
      observer.observe(settingsBody);
      const themeList = $("#fso-theme-color-list");
      if (themeList) observer.observe(themeList);
    }
    root.querySelectorAll("#fso-settings-panel details").forEach(details => {
      details.addEventListener("toggle", () => requestAnimationFrame(updateSettingsScrollDebug));
    });
    requestAnimationFrame(updateSettingsScrollDebug);
  }

  setupSettingsScrolling();

  makePanelDraggable(toolbar, toolbarHeader, "fso-toolbar-pos");
  makePanelDraggable(settingsPanel, settingsHeader, "fso-settings-pos");
  makePanelDraggable(toolbar, $("#fso-fc-editor-nav"), "fso-toolbar-pos");
  setupColorWeightPanel();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "FSO_PING") { sendResponse({ ok: true }); return; }
    if (message?.type === "FSO_SHOW_TOOLBAR") setApp(true);
    if (message?.type === "FSO_TOGGLE_APP") setApp(!state.appEnabled);
    if (message?.type === "FSO_TOGGLE_TOOLBAR") { if (!state.appEnabled) setApp(true); else setToolbar(!state.toolbarOpen); }
    if (message?.type === "FSO_TOGGLE_OVERLAY") toggleOverlay();
    if (message?.type === "FSO_SCREENSHOT_BOTH") captureSelectedScreenshot();
  });

  function setApp(open) {
    ensureRootHost();
    state.appEnabled = open;
    if (!open) {
      state.toolbarOpen = false;
      state.pickMode = false;
      state.drawBoxMode = false;
      document.body.style.cursor = "";
      toolbar.classList.add("fso-hidden");
      pill.classList.add("fso-hidden");
      pill.classList.remove("fso-idle", "fso-pill-arrive");
      if (favDock) favDock.classList.add("fso-hidden", "fso-dock-idle");
      clearTimeout(state.pillIdleTimer);
      clearTimeout(state.favoriteDockIdleTimer);
      state.toolbarCollapsed = false;
      setSettings(false);
      setChainOpen(false);
      targetPreviewGeneration += 1;
      clearTargetPreview();
      window.__gifMakerPlaygroundController?.setActive?.(false);
      [overlayCanvas, falseCanvas, matteLayer, targetRing, ireLegend, colorWeightBar].forEach(el => el.style.display = "none");
      hideMultiTargetRings();
      return;
    }
    setToolbar(true);
  }

  function keepToolbarInViewport() {
    if (!toolbar || toolbar.classList.contains("fso-hidden")) return;
    const rect = toolbar.getBoundingClientRect();
    placePanel(toolbar, rect.left, rect.top);
  }

  function moveDockToToolbarPosition(toolbarRect) {
    if (!favDock || !toolbarRect) return;
    requestAnimationFrame(() => {
      const dockRect = favDock.getBoundingClientRect();
      const viewport = getUiViewport();
      const left = Math.min(Math.max(8, toolbarRect.left + (toolbarRect.width - dockRect.width) / 2), Math.max(8, viewport.width - dockRect.width - 8));
      const top = Math.min(Math.max(8, toolbarRect.top), Math.max(8, viewport.height - dockRect.height - 8));
      favDock.style.left = `${Math.round(left)}px`;
      favDock.style.top = `${Math.round(top)}px`;
      favDock.style.transform = "none";
      try { localStorage.setItem("fso-favorite-dock-position", JSON.stringify({ left: Math.round(left), top: Math.round(top) })); } catch (_) {}
    });
  }

  function setToolbar(open) {
    ensureRootHost();
    const previousToolbarRect = !open && toolbar && !toolbar.classList.contains("fso-hidden") ? toolbar.getBoundingClientRect() : null;
    state.toolbarOpen = open;
    state.toolbarCollapsed = !open && state.appEnabled;
    toolbar.classList.toggle("fso-hidden", !open);
    pill.classList.add("fso-hidden");
    if (favDock) favDock.classList.toggle("fso-hidden", !state.toolbarCollapsed);
    if (state.toolbarCollapsed) {
      showPillWithActivity(true);
      renderFavoriteDock();
      moveDockToToolbarPosition(previousToolbarRect);
    }
    if (!open) setSettings(false);
    if (open) {
      state.appEnabled = true;
      state.toolbarCollapsed = false;
      pill.classList.add("fso-hidden");
      pill.classList.remove("fso-idle", "fso-pill-arrive");
      if (favDock) favDock.classList.add("fso-hidden", "fso-dock-idle");
      clearTimeout(state.pillIdleTimer);
      clearTimeout(state.favoriteDockIdleTimer);
      if (!state.selectedMedia && !state.targetSelectionCleared) selectBestMedia();
      requestAnimationFrame(keepToolbarInViewport);
    }
    const gifSection = root.querySelector(".fso-gif-section");
    const chainSection = root.querySelector(".fso-chain-section");
    if (!open) {
      targetPreviewGeneration += 1;
      clearTargetPreview();
      stopChainPreview();
      window.__gifMakerPlaygroundController?.setActive?.(false);
    } else {
      if (chainSection?.classList.contains("fso-section-expanded") && state.chainImages.length) startChainPreview();
      window.__gifMakerPlaygroundController?.setActive?.(Boolean(gifSection?.classList.contains("fso-section-expanded")));
    }
    draw();
  }


  function handlePillMouseActivity() {
    if (!state.appEnabled || !state.toolbarCollapsed) return;
    const now = performance.now();
    if (now - state.lastDockActivityAt < 140) return;
    state.lastDockActivityAt = now;
    showPillWithActivity(false);
  }

  function scheduleFavoriteDockFade() {
    if (!favDock) return;
    clearTimeout(state.favoriteDockIdleTimer);
    state.favoriteDockIdleTimer = setTimeout(() => {
      const protectedFromFade = favDock.matches(":hover") || favDock.classList.contains("fso-dock-dragging");
      if (protectedFromFade) { scheduleFavoriteDockFade(); return; }
      if (state.appEnabled && state.toolbarCollapsed) favDock.classList.add("fso-dock-idle");
    }, 650);
  }

  function showPillWithActivity(_withArrival) {
    // Favorite Tool Dock replaces the old pill: invisible while idle, one row on mouse activity.
    if (!favDock) return;
    renderFavoriteDock();
    favDock.classList.remove("fso-hidden", "fso-dock-idle");
    scheduleFavoriteDockFade();
  }

  function setupDelayedTooltips() {
    const tooltip = $("#fso-delayed-tooltip");
    if (!tooltip) return;
    let timer = null;
    let activeTarget = null;

    const hide = () => {
      clearTimeout(timer);
      timer = null;
      activeTarget = null;
      tooltip.classList.add("fso-hidden");
    };

    const getLabel = (el) => {
      return el.dataset.tooltip || el.getAttribute("aria-label") || el.getAttribute("title") || el.dataset.favLabel || el.textContent.trim();
    };

    const show = (el) => {
      const label = getLabel(el);
      if (!label) return;
      const rect = el.getBoundingClientRect();
      tooltip.textContent = label;
      tooltip.classList.remove("fso-hidden");
      const tipRect = tooltip.getBoundingClientRect();
      let left = rect.left + rect.width / 2 - tipRect.width / 2;
      const uiViewport = getUiViewport();
      left = Math.max(8, Math.min(left, uiViewport.width - tipRect.width - 8));
      let top = rect.top - tipRect.height - 9;
      if (top < 8) top = rect.bottom + 9;
      tooltip.style.left = `${Math.round(left)}px`;
      tooltip.style.top = `${Math.round(top)}px`;
    };

    root.addEventListener("pointerover", (event) => {
      const el = event.target.closest("button, [data-tooltip], .fso-section-grip");
      if (!el || !root.contains(el)) return;
      if (activeTarget === el) return;
      hide();
      activeTarget = el;
      if (el.hasAttribute("title")) {
        el.dataset.tooltip = el.getAttribute("title");
        el.removeAttribute("title");
      }
      timer = setTimeout(() => {
        if (activeTarget === el) show(el);
      }, 500);
    });

    root.addEventListener("pointerout", (event) => {
      const el = event.target.closest("button, [data-tooltip], .fso-section-grip");
      if (!el) return;
      if (event.relatedTarget && el.contains(event.relatedTarget)) return;
      hide();
    });
    root.addEventListener("pointerdown", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
  }

  function applyColorWeightBetaAvailability({ persist = false } = {}) {
    const colorSection = root.querySelector(".fso-color-section");
    const enabled = !!state.colorWeightBetaEnabled;
    if (colorSection) {
      colorSection.classList.toggle("fso-beta-disabled", !enabled);
      colorSection.style.display = enabled ? "" : "none";
    }
    const betaToggle = $("#fso-color-weight-beta");
    if (betaToggle) betaToggle.checked = enabled;
    if (!enabled) {
      state.colorWeightOn = false;
      state.colorClippingOn = false;
      state.colorWeightManual = false;
      stopColorWeightLoop?.();
      if (colorWeightBar) {
        colorWeightBar.style.display = "none";
        colorWeightBar.classList.add("fso-hidden");
      }
      state.favoriteDockItems = state.favoriteDockItems.filter(item => item.id !== "color-weight" && item.id !== "clip-bw");
      saveFavoriteDock();
      renderFavoriteDock();
    }
    if (persist) localStorage.setItem("fso-color-weight-beta", enabled ? "1" : "0");
    updateSectionSummaries();
  }

  function loadFavoriteDock() {
    try {
      const saved = JSON.parse(localStorage.getItem("fso-favorite-dock") || "[]");
      const allowed = new Set(["timeline-capture", "color-weight", "clip-bw", "false-color", "ire-scale", "overlay", "shot-clean", "shot-overlay", "shot-both", "matte"]);
      state.favoriteDockItems = Array.isArray(saved) ? saved.filter(item => item && allowed.has(item.id)) : [];
      state.favoriteDockItems = state.favoriteDockItems.filter(item => item.id !== "chain-toggle");
      if (!state.colorWeightBetaEnabled) {
        state.favoriteDockItems = state.favoriteDockItems.filter(item => item.id !== "color-weight" && item.id !== "clip-bw");
      }
      // 3.25 dock visual refresh: preserve custom docks, but normalize the
      // long-standing four-tool default to the new reference order.
      try {
        if (localStorage.getItem("fso-dock-layout-325") !== "1") {
          const ids = state.favoriteDockItems.map(item => item.id);
          const standard = ["false-color", "overlay", "matte", "shot-clean"];
          if (ids.length === standard.length && standard.every(id => ids.includes(id))) {
            const byId = new Map(state.favoriteDockItems.map(item => [item.id, item]));
            state.favoriteDockItems = standard.map(id => byId.get(id)).filter(Boolean);
          }
          localStorage.setItem("fso-dock-layout-325", "1");
        }
      } catch (_) {}
      // New unpacked builds use a fresh extension storage area. Restore a useful default dock
      // instead of showing an empty dock with no tool icons.
      if (!state.favoriteDockItems.length) {
        state.favoriteDockItems = [
          { id: "false-color", label: "False Color", icon: "FC" },
          { id: "overlay", label: "Overlay", icon: "⊞" },
          { id: "matte", label: "Matte", icon: "▭" },
          { id: "shot-clean", label: "Screenshot", icon: "◫" }
        ];
      }
      try { localStorage.setItem("fso-favorite-dock", JSON.stringify(state.favoriteDockItems)); } catch (_) {}
    } catch (_) {
      state.favoriteDockItems = [
        { id: "false-color", label: "False Color", icon: "FC" },
        { id: "overlay", label: "Overlay", icon: "⊞" },
        { id: "matte", label: "Matte", icon: "▭" },
        { id: "shot-clean", label: "Screenshot", icon: "◫" }
      ];
    }
    renderFavoriteDock();
  }

  function saveFavoriteDock() {
    try { localStorage.setItem("fso-favorite-dock", JSON.stringify(state.favoriteDockItems)); } catch (_) {}
  }

  function hideContextMenu() {
    const menu = $("#fso-context-menu");
    if (menu) menu.classList.add("fso-hidden");
  }

  function showContextMenu(x, y, items) {
    const menu = $("#fso-context-menu");
    if (!menu) return;
    menu.innerHTML = "";
    items.forEach(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = item.label;
      button.onclick = event => { event.stopPropagation(); hideContextMenu(); item.action?.(); };
      menu.appendChild(button);
    });
    menu.classList.remove("fso-hidden");
    const rect = menu.getBoundingClientRect();
    const uiViewport = getUiViewport();
    menu.style.left = `${Math.max(6, Math.min(x, uiViewport.width - rect.width - 6))}px`;
    menu.style.top = `${Math.max(6, Math.min(y, uiViewport.height - rect.height - 6))}px`;
  }

  document.addEventListener("pointerdown", event => {
    if (!event.target.closest?.("#fso-context-menu")) hideContextMenu();
  }, true);
  window.addEventListener("blur", hideContextMenu);

  function setupFavoriteDockPinning() {
    root.querySelectorAll("[data-fav-id]").forEach(el => {
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const item = {
          id: el.getAttribute("data-fav-id"),
          label: el.getAttribute("data-fav-label") || el.textContent.trim() || "Tool",
          icon: el.getAttribute("data-fav-icon") || "•"
        };
        const exists = state.favoriteDockItems.some(saved => saved.id === item.id);
        showContextMenu(e.clientX, e.clientY, [{
          label: exists ? "Remove from dock" : "Add to dock",
          action: () => toggleFavoriteDockItem(item)
        }]);
      });
    });
  }


  function setupFavoriteDockDragging() {
    if (!favDock) return;
    try {
      if (localStorage.getItem("fso-layout-reset-version") !== "2.40") {
        localStorage.removeItem("fso-favorite-dock-position");
        localStorage.removeItem("fso-chain-dock-pos");
        localStorage.setItem("fso-layout-reset-version", "2.40");
      }
    } catch (_) {}
    const grip = $("#fso-fav-grip");

    favDock.addEventListener("pointerenter", () => {
      clearTimeout(state.favoriteDockIdleTimer);
      favDock.classList.remove("fso-dock-idle");
    });
    favDock.addEventListener("pointerleave", () => {
      if (!favDock.classList.contains("fso-dock-dragging")) scheduleFavoriteDockFade();
    });

    const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
    const dockStorageKey = () => "fso-favorite-dock-position";
    const applyDefaultPosition = () => {
      const rect = favDock.getBoundingClientRect();
      const uiViewport = getUiViewport();
      const left = Math.round((uiViewport.width - rect.width) / 2);
      const top = 12;
      favDock.style.left = `${left}px`;
      favDock.style.top = `${top}px`;
      favDock.style.transform = "none";
    };
    const restorePosition = () => {
      try {
        const saved = JSON.parse(localStorage.getItem(dockStorageKey()) || "null");
        if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
          const rect = favDock.getBoundingClientRect();
          const uiViewport = getUiViewport();
          favDock.style.left = `${clamp(saved.left, 8, Math.max(8, uiViewport.width - rect.width - 8))}px`;
          favDock.style.top = `${clamp(saved.top, 8, Math.max(8, uiViewport.height - rect.height - 8))}px`;
          favDock.style.transform = "none";
          return;
        }
      } catch (_) {}
      applyDefaultPosition();
    };

    requestAnimationFrame(restorePosition);

    let dragging = false;
    let pendingHold = null;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;
    let suppressDockClickUntil = 0;
    const HOLD_TO_DRAG_MS = 180;

    const clearPendingHold = () => {
      if (!pendingHold) return;
      clearTimeout(pendingHold.timer);
      pendingHold = null;
    };

    const beginDockDrag = () => {
      if (!pendingHold || dragging) return;
      const rect = favDock.getBoundingClientRect();
      startX = pendingHold.startX;
      startY = pendingHold.startY;
      originLeft = rect.left;
      originTop = rect.top;
      favDock.style.left = `${Math.round(rect.left)}px`;
      favDock.style.top = `${Math.round(rect.top)}px`;
      favDock.style.transform = "none";
      dragging = true;
      pendingHold.activated = true;
      favDock.classList.remove("fso-dock-idle");
      favDock.classList.add("fso-dock-dragging");
    };

    const move = (e) => {
      if (pendingHold && e.pointerId === pendingHold.pointerId) {
        pendingHold.lastX = e.clientX;
        pendingHold.lastY = e.clientY;
      }
      if (!dragging || !pendingHold || e.pointerId !== pendingHold.pointerId) return;
      e.preventDefault();
      const rect = favDock.getBoundingClientRect();
      const uiViewport = getUiViewport();
      const left = clamp(originLeft + e.clientX - startX, 8, Math.max(8, uiViewport.width - rect.width - 8));
      const top = clamp(originTop + e.clientY - startY, 8, Math.max(8, uiViewport.height - rect.height - 8));
      favDock.style.left = `${Math.round(left)}px`;
      favDock.style.top = `${Math.round(top)}px`;
    };

    const finishDockPointer = (e, cancelled = false) => {
      if (!pendingHold || (e?.pointerId !== undefined && e.pointerId !== pendingHold.pointerId)) return;
      const wasDragging = dragging;
      clearTimeout(pendingHold.timer);
      pendingHold = null;
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      if (!wasDragging) return;
      dragging = false;
      suppressDockClickUntil = performance.now() + 400;
      favDock.classList.remove("fso-dock-dragging", "fso-dock-idle");
      scheduleFavoriteDockFade();
      const rect = favDock.getBoundingClientRect();
      if (!cancelled) {
        try {
          localStorage.setItem(dockStorageKey(), JSON.stringify({
            left: Math.round(rect.left),
            top: Math.round(rect.top)
          }));
        } catch (_) {}
      }
      try { e?.preventDefault?.(); } catch (_) {}
      try { e?.stopPropagation?.(); } catch (_) {}
    };

    const up = e => finishDockPointer(e, false);
    const cancel = e => finishDockPointer(e, true);

    // Click-and-hold anywhere on the dock to grab it. A normal quick click still
    // reaches the underlying button; only a completed hold-drag suppresses click.
    favDock.addEventListener("pointerdown", e => {
      if (e.button !== 0 || dragging) return;
      clearPendingHold();
      pendingHold = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        activated: false,
        timer: 0
      };
      pendingHold.timer = window.setTimeout(() => {
        if (!pendingHold || pendingHold.pointerId !== e.pointerId) return;
        beginDockDrag();
      }, HOLD_TO_DRAG_MS);
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", cancel, true);
    }, true);

    favDock.addEventListener("click", e => {
      if (performance.now() >= suppressDockClickUntil) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);

    // Keep the old invisible edge grip compatible, but it now uses the same
    // click-and-hold dock interaction rather than owning a separate drag system.
    if (grip) grip.style.pointerEvents = "none";

    window.addEventListener("resize", () => {
      if (dragging) return;
      const rect = favDock.getBoundingClientRect();
      const uiViewport = getUiViewport();
      favDock.style.left = `${clamp(rect.left, 8, Math.max(8, uiViewport.width - rect.width - 8))}px`;
      favDock.style.top = `${clamp(rect.top, 8, Math.max(8, uiViewport.height - rect.height - 8))}px`;
    });
  }


  function setupMainPanelInteractionRecovery() {
    if (!toolbar || toolbar.dataset.fsoInteractionRecovery === "1") return;
    toolbar.dataset.fsoInteractionRecovery = "1";

    // Restore a natural, useful wheel speed in the MP without touching sliders or form controls.
    toolbar.addEventListener("wheel", event => {
      if (event.defaultPrevented) return;
      if (event.target.closest("input, select, textarea, [role='slider']")) return;
      const chainTimeline = event.target.closest("#fso-chain-timeline");
      const gifThumbTimeline = event.target.closest("#gmp-thumb-row");
      const chainSection = event.target.closest(".fso-chain-section.fso-section-expanded");
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(320, toolbar.clientHeight) : 1;
      if (gifThumbTimeline) {
        const dominant = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!dominant) return;
        gifThumbTimeline.scrollLeft += dominant * unit;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (chainTimeline) {
        const dominant = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!dominant) return;
        chainTimeline.scrollLeft += dominant * unit * 2.75;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (chainSection && chainSection.scrollHeight > chainSection.clientHeight + 1 && Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
        const before = chainSection.scrollTop;
        chainSection.scrollTop += event.deltaY * unit;
        if (Math.abs(chainSection.scrollTop - before) > 0.5) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
      if (toolbar.scrollHeight <= toolbar.clientHeight + 1) return;
      const delta = event.deltaY * unit;
      if (!delta) return;
      toolbar.scrollTop += delta * 2.5;
      event.preventDefault();
    }, { passive: false });
  }

  function setupToolbarSectionReordering() {
    if (!toolbar || toolbar.dataset.fsoSectionSetup === "1") return;
    try {
      if (localStorage.getItem("fso-toolbar-layout-version") !== "2.67") {
        localStorage.removeItem("fso-toolbar-section-order");
        localStorage.setItem("fso-toolbar-layout-version", "2.67");
      }
    } catch (_) {}
    toolbar.dataset.fsoSectionSetup = "1";
    const initialSections = Array.from(toolbar.querySelectorAll(":scope > .fso-section"));
    if (!initialSections.length) return;

    const sectionKey = (section, index = 0) => {
      const label = section.querySelector(".fso-label")?.textContent?.trim();
      if (label) return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      return `section-${index}`;
    };

    initialSections.forEach((section, index) => {
      section.dataset.fsoSectionKey = sectionKey(section, index);
      section.classList.add("fso-movable-section");
      section.querySelectorAll(".fso-section-grip").forEach(grip => grip.remove());
    });

    initialSections.forEach(section => {
      section.addEventListener("contextmenu", event => {
        if (event.target.closest("button, input, select, textarea, a, [contenteditable='true']")) return;
        const source = section.querySelector("[data-fav-id]");
        if (!source) return;
        event.preventDefault();
        event.stopPropagation();
        const item = { id:source.dataset.favId, label:source.dataset.favLabel || "Tool", icon:source.dataset.favIcon || "•" };
        const exists = state.favoriteDockItems.some(saved => saved.id === item.id);
        showContextMenu(event.clientX, event.clientY, [{
          label: exists ? "Remove from dock" : "Add to dock",
          action: () => toggleFavoriteDockItem(item)
        }]);
      });
    });

    try {
      const order = JSON.parse(localStorage.getItem("fso-toolbar-section-order") || "[]");
      if (Array.isArray(order) && order.length) {
        const byKey = new Map(initialSections.map(section => [section.dataset.fsoSectionKey, section]));
        order.forEach(key => { const section = byKey.get(key); if (section) toolbar.appendChild(section); });
        initialSections.forEach(section => { if (!order.includes(section.dataset.fsoSectionKey)) toolbar.appendChild(section); });
      }
    } catch (_) {}

    const saveOrder = () => {
      try {
        const order = Array.from(toolbar.querySelectorAll(":scope > .fso-section"))
          .map(section => section.dataset.fsoSectionKey).filter(Boolean);
        localStorage.setItem("fso-toolbar-section-order", JSON.stringify(order));
      } catch (_) {}
    };
    const saveDetached = section => {
      const key = section.dataset.fsoSectionKey;
      if (!key) return;
      const r = section.getBoundingClientRect();
      try { localStorage.setItem(`fso-detached-${key}`, JSON.stringify({ x:r.left, y:r.top, w:r.width })); } catch (_) {}
    };
    const detachedPanelWidth = rect => Math.max(240, Math.min(Math.max(240, window.innerWidth - 24), Math.min(410, rect.width)));
    const detachSection = (section, x, y) => {
      if (!section) return;
      const r = section.getBoundingClientRect();
      const width = detachedPanelWidth(r);
      section.classList.remove("fso-section-drag-source");
      section.classList.add("fso-detached-section", "fso-panel-snap-in");
      root.appendChild(section);
      section.style.width = `${width}px`;
      placePanel(section, x - width / 2, y - 24);
      requestAnimationFrame(() => section.classList.remove("fso-panel-snap-in"));
      saveDetached(section);
    };
    const attachSection = (section, beforeNode = null) => {
      const key = section.dataset.fsoSectionKey;
      section.classList.remove("fso-detached-section", "fso-section-dragging", "fso-panel-snap-in");
      section.style.left = section.style.top = section.style.right = section.style.width = section.style.height = "";
      section.classList.add("fso-panel-snap-in");
      toolbar.insertBefore(section, beforeNode);
      requestAnimationFrame(() => {
        section.classList.remove("fso-panel-snap-in");
      });
      if (key) localStorage.removeItem(`fso-detached-${key}`);
      saveOrder();
    };

    let drag = null;
    const copyComputedTreeStyles = (source, clone) => {
      const skipped = new Set([
        "position", "left", "top", "right", "bottom", "z-index",
        "transform", "translate", "scale", "rotate", "opacity",
        "pointer-events", "animation", "animation-name", "transition",
        "width", "height", "min-width", "max-width", "min-height", "max-height"
      ]);
      const apply = (from, to) => {
        const computed = (from.ownerDocument?.defaultView || window).getComputedStyle(from);
        for (const property of computed) {
          if (skipped.has(property)) continue;
          try { to.style.setProperty(property, computed.getPropertyValue(property), computed.getPropertyPriority(property)); } catch (_) {}
        }
        const fromChildren = Array.from(from.children);
        const toChildren = Array.from(to.children);
        for (let i = 0; i < Math.min(fromChildren.length, toChildren.length); i++) apply(fromChildren[i], toChildren[i]);
      };
      apply(source, clone);
    };
    const makeGhost = section => {
      const r = section.getBoundingClientRect();
      const width = detachedPanelWidth(r);
      const ghost = section.cloneNode(true);
      ghost.classList.add("fso-section-drag-ghost", "fso-section-drag-preview", "fso-detached-section");
      ghost.style.position = "fixed";
      ghost.style.width = `${width}px`;
      ghost.style.height = `${r.height}px`;
      ghost.style.minWidth = `${width}px`;
      ghost.style.maxWidth = `${width}px`;
      ghost.style.minHeight = `${r.height}px`;
      ghost.style.maxHeight = `${r.height}px`;
      ghost.style.opacity = "1";
      ghost.style.transform = "none";
      ghost.style.pointerEvents = "none";
      ghost.style.zIndex = "2147483647";
      root.appendChild(ghost);
      return ghost;
    };
    const makePlaceholder = section => {
      const r = section.getBoundingClientRect();
      const p = document.createElement("div");
      p.className = "fso-section-placeholder";
      p.style.height = `${Math.max(36, r.height)}px`;
      section.parentNode.insertBefore(p, section.nextSibling);
      return p;
    };
    const positionGhost = (ghost, x, y, dx, dy) => {
      ghost.style.left = `${x-dx}px`;
      ghost.style.top = `${y-dy}px`;
    };
    const findInsertBefore = (y, exclude) => {
      const candidates = Array.from(toolbar.querySelectorAll(":scope > .fso-section")).filter(s => s !== exclude && !s.classList.contains("fso-section-drag-source"));
      for (const candidate of candidates) {
        const r = candidate.getBoundingClientRect();
        if (y < r.top + r.height / 2) return candidate;
      }
      return null;
    };

    const isPanelInteractionTarget = target => Boolean(target?.closest?.([
      "button", "input", "select", "textarea", "a", "[contenteditable='true']", "[role='slider']",
      ".fso-chain-panel", ".fso-chain-timeline", ".fso-chain-thumb", ".fso-chain-dropzone",
      ".fso-matte-dim-row", ".fso-matte-combo", ".fso-overlay-dropzone",
      "#fso-gif-maker-host",
      ".fso-theme-live-picker", ".fso-theme-color-controls", ".fso-settings-scroll-track"
    ].join(", ")));

    let pendingDocked = null;
    toolbar.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      if (isPanelInteractionTarget(event.target)) return;
      const section = event.target.closest(".fso-section");
      if (!section || section.parentElement !== toolbar || section.classList.contains("fso-detached-section")) return;
      const r = section.getBoundingClientRect();
      pendingDocked = { section, id:event.pointerId, startX:event.clientX, startY:event.clientY, dx:event.clientX-r.left, dy:event.clientY-r.top, startedAt:performance.now() };
      section.setPointerCapture?.(event.pointerId);
      event.preventDefault(); event.stopPropagation();
    }, true);

    window.addEventListener("pointermove", event => {
      if (pendingDocked && event.pointerId === pendingDocked.id && !drag) {
        if (Math.hypot(event.clientX-pendingDocked.startX, event.clientY-pendingDocked.startY) >= 5) {
          const {section, dx, dy} = pendingDocked;
          const ghost = makeGhost(section);
          const placeholder = makePlaceholder(section);
          section.classList.add("fso-section-drag-source");
          drag = { section, ghost, placeholder, id:event.pointerId, dx, dy, outside:false };
          pendingDocked = null;
        }
      }
      if (!drag || event.pointerId !== drag.id) return;
      positionGhost(drag.ghost, event.clientX, event.clientY, drag.dx, drag.dy);
      const tr = toolbar.getBoundingClientRect();
      drag.outside = event.clientX < tr.left - 24 || event.clientX > tr.right + 24 || event.clientY < tr.top - 24 || event.clientY > tr.bottom + 24;
      drag.ghost.classList.toggle("fso-section-tear-preview", drag.outside);
      toolbar.classList.toggle("fso-panel-snap-target", !drag.outside);
      if (!drag.outside) {
        const before = findInsertBefore(event.clientY, drag.section);
        toolbar.insertBefore(drag.placeholder, before);
      }
      event.preventDefault();
    }, true);

    const finishDockedDrag = event => {
      if (pendingDocked && event.pointerId === pendingDocked.id) {
        const section = pendingDocked.section;
        pendingDocked = null;
        section.querySelector(".fso-label")?.click();
        return;
      }
      if (!drag || event.pointerId !== drag.id) return;
      const {section, ghost, placeholder, outside} = drag;
      toolbar.classList.remove("fso-panel-snap-target");
      ghost.remove();
      section.classList.remove("fso-section-drag-source");
      if (outside) {
        placeholder.remove();
        detachSection(section, event.clientX, event.clientY);
      } else {
        toolbar.insertBefore(section, placeholder);
        placeholder.remove();
        section.classList.add("fso-panel-snap-in");
        requestAnimationFrame(() => section.classList.remove("fso-panel-snap-in"));
        saveOrder();
      }
      drag = null;
    };
    window.addEventListener("pointerup", finishDockedDrag, true);
    window.addEventListener("pointercancel", finishDockedDrag, true);

    let detachedDrag = null;
    let pendingDetached = null;
    root.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      if (isPanelInteractionTarget(event.target)) return;
      const section = event.target.closest(".fso-detached-section");
      if (!section) return;
      const r = section.getBoundingClientRect();
      pendingDetached = { section, id:event.pointerId, startX:event.clientX, startY:event.clientY, dx:event.clientX-r.left, dy:event.clientY-r.top, startedAt:performance.now() };
      section.setPointerCapture?.(event.pointerId);
      event.preventDefault(); event.stopPropagation();
    }, true);
    root.addEventListener("pointermove", event => {
      if (pendingDetached && event.pointerId === pendingDetached.id && !detachedDrag) {
        if (Math.hypot(event.clientX-pendingDetached.startX, event.clientY-pendingDetached.startY) >= 5) {
          detachedDrag = {...pendingDetached, snap:false, placeholder:null};
          pendingDetached = null;
          detachedDrag.section.classList.add("fso-section-dragging");
        }
      }
      if (!detachedDrag || event.pointerId !== detachedDrag.id) return;
      const tr = toolbar.getBoundingClientRect();
      detachedDrag.snap = event.clientX >= tr.left-28 && event.clientX <= tr.right+28 && event.clientY >= tr.top-28 && event.clientY <= tr.bottom+28;
      toolbar.classList.toggle("fso-panel-snap-target", detachedDrag.snap);
      detachedDrag.section.classList.toggle("fso-section-snap-preview", detachedDrag.snap);
      placePanel(detachedDrag.section, event.clientX-detachedDrag.dx, event.clientY-detachedDrag.dy);
      if (detachedDrag.snap) {
        if (!detachedDrag.placeholder) {
          detachedDrag.placeholder = document.createElement("div");
          detachedDrag.placeholder.className = "fso-section-placeholder fso-detached-return-placeholder";
          detachedDrag.placeholder.style.height = `${Math.max(34, Math.min(92, detachedDrag.section.getBoundingClientRect().height))}px`;
        }
        const before = findInsertBefore(event.clientY, null);
        toolbar.insertBefore(detachedDrag.placeholder, before);
      } else if (detachedDrag.placeholder) {
        detachedDrag.placeholder.remove();
        detachedDrag.placeholder = null;
      }
      event.preventDefault();
    }, true);
    const stopDetached = event => {
      if (pendingDetached && event.pointerId === pendingDetached.id) {
        const section = pendingDetached.section;
        pendingDetached = null;
        section.querySelector(".fso-label")?.click();
        return;
      }
      if (!detachedDrag || event.pointerId !== detachedDrag.id) return;
      const {section, snap, placeholder} = detachedDrag;
      toolbar.classList.remove("fso-panel-snap-target");
      section.classList.remove("fso-section-dragging", "fso-section-snap-preview");
      if (snap) {
        const before = placeholder?.nextSibling || null;
        placeholder?.remove();
        attachSection(section, before);
      } else {
        placeholder?.remove();
        saveDetached(section);
      }
      detachedDrag = null;
    };
    root.addEventListener("pointerup", stopDetached, true);
    root.addEventListener("pointercancel", stopDetached, true);
    root.addEventListener("dblclick", event => {
      if (event.target.closest("button, input, select, textarea, a, [contenteditable='true'], #fso-gif-maker-host")) return;
      const section = event.target.closest(".fso-detached-section");
      if (!section) return;
      attachSection(section, null);
    }, true);

    window.addEventListener("fso-redock-all", () => {
      Array.from(root.querySelectorAll(".fso-detached-section")).forEach(section => attachSection(section, null));
      if (chainPanel) { localStorage.removeItem("fso-chain-dock-pos"); positionChainPanel(getTargetRect()); }
      if (colorWeightBar) { localStorage.removeItem("fso-color-weight-pos"); state.colorWeightManual = false; placeDefaultFloatingPanels(); }
    });

    initialSections.forEach(section => {
      const key = section.dataset.fsoSectionKey;
      if (!key) return;
      try {
        const saved = JSON.parse(localStorage.getItem(`fso-detached-${key}`) || "null");
        if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return;
        detachSection(section, saved.x + (saved.w || 220)/2, saved.y + 24);
        section.style.left = `${saved.x}px`;
        section.style.top = `${saved.y}px`;
        if (Number.isFinite(saved.w)) section.style.width = `${saved.w}px`;
      } catch (_) {}
    });
  }

  function toggleFavoriteDockItem(item) {
    const idx = state.favoriteDockItems.findIndex(x => x.id === item.id);
    if (idx >= 0) state.favoriteDockItems.splice(idx, 1);
    else state.favoriteDockItems.push(item);
    saveFavoriteDock();
    renderFavoriteDock();
    showPillWithActivity(false);
  }

  function renderFavoriteDock() {
    if (!favItems) return;
    favItems.innerHTML = "";
    const dockItems = [...state.favoriteDockItems];
    if (isTimelineCaptureActive() && !dockItems.some(item => item.id === "timeline-capture")) {
      dockItems.unshift({ id: "timeline-capture", label: "Timeline Capture", icon: "◷" });
    }
    for (const item of dockItems) {
      const btn = document.createElement("button");
      btn.className = "fso-fav-btn";
      btn.type = "button";
      const permanentDockIcons = {
        "timeline-capture": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.55" stroke-dasharray="4 2.5"/><path d="m10 8 6 4-6 4Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/></svg>',
        "false-color": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="M12 4a8 8 0 0 1 6.9 4M18.9 8A8 8 0 0 1 19 16M19 16a8 8 0 0 1-7 4M12 20a8 8 0 0 1-6.9-4M5.1 16A8 8 0 0 1 5 8M5 8a8 8 0 0 1 7-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        "color-weight": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="M12 4v8l6.9 4M12 12l-6.9 4" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        "chain-toggle": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="6" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.45"/><rect x="12.5" y="10" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="m9.5 15 5-6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>',
        "shot-clean": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/><circle cx="12" cy="12" r="2.4" fill="none" stroke="currentColor" stroke-width="1.55"/></svg>',
        "shot-overlay": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/><path d="M8.5 8.5h7v7h-7z" fill="none" stroke="currentColor" stroke-width="1.25"/></svg>',
        "overlay": '<svg class="fso-fav-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".9"/></svg>',
        "matte": '<svg class="fso-fav-icon fso-dock-matte-c" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.25" y="5.25" width="17.5" height="13.5" rx=".6" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="M8 6v12M16 6v12" fill="none" stroke="var(--cs-theme-accent)" stroke-width="1.15" stroke-linecap="round" stroke-dasharray="1.5 2.2"/><rect x="7.2" y="7.8" width="9.6" height="8.4" rx=".45" fill="none" stroke="var(--cs-theme-accent)" stroke-width="1.45"/></svg>'
      };
      const iconMarkup = permanentDockIcons[item.id];
      if (iconMarkup) {
        btn.insertAdjacentHTML("beforeend", iconMarkup);
      } else {
        btn.textContent = item.icon || "•";
      }
      btn.title = item.label || "Favorite tool";
      const activeStates = {
        "color-weight": state.colorWeightOn,
        "clip-bw": state.colorClippingOn,
        "timeline-capture": Boolean(getTimelineCaptureController()?.getState?.().capturing),
        "false-color": state.falseColorOn,
        "ire-scale": state.falseColorOn && state.ireScaleOn,
        "overlay": state.overlayOn,
        "chain-toggle": state.chainOpen,
        "matte": state.matte !== "none"
      };
      btn.classList.toggle("fso-active", !!activeStates[item.id]);
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        runFavoriteDockAction(item.id);
      });
      btn.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        showContextMenu(e.clientX, e.clientY, [{ label: "Remove from dock", action: () => toggleFavoriteDockItem(item) }]);
      });
      favItems.appendChild(btn);
    }
  }

  sectionQuickToggleDefinitions = [
    { selector: ".fso-timeline-section", id: "timeline-capture", label: "Toggle Timeline Capture", active: () => Boolean(getTimelineCaptureController()?.getState?.().capturing), run: () => runTimelineCaptureAction("toggleCapture") },
    { selector: ".fso-false-section", id: "false-color", label: "Toggle False Color", active: () => state.falseColorOn, run: () => toggleFalseColor() },
    { selector: ".fso-matte-section", id: "matte", label: "Toggle Matte", active: () => state.matte !== "none", run: () => toggleMatteQuick() },
    { selector: ".fso-color-section", id: "color-weight", label: "Toggle Color Weight", active: () => state.colorWeightOn, run: () => toggleColorWeight() },
    { selector: ".fso-chain-section", id: "image-chain", label: "Toggle Image Chain", active: () => state.chainOpen, run: () => setChainOpen(!state.chainOpen) },
    { selector: ".fso-screenshot-section", id: "screenshot", label: "Take clean screenshot", action: true, active: () => false, run: () => saveScreenshot("clean") },
    { selector: "#fso-toolbar > .fso-section:not(.fso-target-section):has(#fso-toggle-overlay)", id: "overlay", label: "Toggle Overlay", active: () => state.overlayOn, run: () => toggleOverlay() }
  ];

  function setupSectionQuickToggles() {
    for (const definition of sectionQuickToggleDefinitions) {
      const section = root.querySelector(definition.selector);
      const label = section?.querySelector(".fso-label");
      if (!section || !label || label.querySelector(`[data-fso-quick-toggle="${definition.id}"]`)) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = definition.action ? "fso-section-quick-action" : "fso-section-quick-toggle";
      button.dataset.fsoQuickToggle = definition.id;
      if (definition.action) button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>';
      button.setAttribute("aria-label", definition.label);
      button.title = definition.label;
      button.addEventListener("pointerdown", event => event.stopPropagation());
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        definition.run();
        syncSectionQuickToggles();
      });
      label.insertBefore(button, label.firstChild);
    }
    syncSectionQuickToggles();
  }

  function syncSectionQuickToggles() {
    for (const definition of sectionQuickToggleDefinitions) {
      const section = root.querySelector(definition.selector);
      const button = section?.querySelector(`[data-fso-quick-toggle="${definition.id}"]`);
      if (!button) continue;
      if (definition.action) {
        button.classList.remove("fso-active");
        button.removeAttribute("aria-pressed");
        button.title = definition.label;
        continue;
      }
      const active = Boolean(definition.active());
      button.classList.toggle("fso-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
      button.title = `${active ? "Turn off" : "Turn on"} ${definition.label.replace(/^Toggle /, "")}`;
    }
  }

  function ensureVideoFrameTiming(video) {
    if (!(video instanceof HTMLVideoElement) || typeof video.requestVideoFrameCallback !== "function") return;
    let info = videoFrameTiming.get(video);
    if (!info) {
      info = { monitoring: false, lastMediaTime: null, frameDuration: null };
      videoFrameTiming.set(video, info);
    }
    if (info.monitoring) return;
    info.monitoring = true;
    const tick = (_now, metadata) => {
      if (!document.contains(video)) {
        info.monitoring = false;
        return;
      }
      const mediaTime = Number(metadata?.mediaTime);
      if (Number.isFinite(mediaTime)) {
        if (Number.isFinite(info.lastMediaTime)) {
          const delta = Math.abs(mediaTime - info.lastMediaTime);
          if (delta >= 1 / 240 && delta <= 1 / 10) {
            info.frameDuration = Number.isFinite(info.frameDuration)
              ? (info.frameDuration * 0.72) + (delta * 0.28)
              : delta;
          }
        }
        info.lastMediaTime = mediaTime;
      }
      try { video.requestVideoFrameCallback(tick); }
      catch (_) { info.monitoring = false; }
    };
    try { video.requestVideoFrameCallback(tick); }
    catch (_) { info.monitoring = false; }
  }

  function getVideoFrameDuration(video) {
    ensureVideoFrameTiming(video);
    const measured = videoFrameTiming.get(video)?.frameDuration;
    if (Number.isFinite(measured) && measured >= 1 / 240 && measured <= 1 / 10) return measured;
    // Browsers do not expose source FPS directly. 30 fps is only the startup
    // fallback; requestVideoFrameCallback quickly learns the actual cadence
    // after the source has presented frames (24/25/30/60 etc.).
    return 1 / 30;
  }

  function stepTargetFrames(direction, count = 1) {
    const selectedVideo = state.selectedMedia?.tagName === "VIDEO" && document.contains(state.selectedMedia)
      ? state.selectedMedia
      : getPrimaryVideo();
    if (!selectedVideo) {
      showAppNotice("No video target found.");
      return;
    }
    ensureVideoFrameTiming(selectedVideo);
    if (!selectedVideo.paused) selectedVideo.pause();
    const duration = getVideoFrameDuration(selectedVideo);
    const steps = Math.max(1, Math.round(Number(count) || 1));
    const current = Number(selectedVideo.currentTime) || 0;
    const maxTime = Number.isFinite(selectedVideo.duration) ? Math.max(0, selectedVideo.duration - 0.001) : Infinity;
    const next = Math.max(0, Math.min(maxTime, current + (direction < 0 ? -1 : 1) * duration * steps));
    try { selectedVideo.currentTime = next; }
    catch (_) { showAppNotice("This player did not allow frame stepping."); }
  }

  function toggleTargetPlayback() {
    const selectedVideo = state.selectedMedia?.tagName === "VIDEO" && document.contains(state.selectedMedia)
      ? state.selectedMedia
      : getPrimaryVideo();
    if (!selectedVideo) {
      showAppNotice("No video target found.");
      return;
    }
    ensureVideoFrameTiming(selectedVideo);
    if (selectedVideo.paused || selectedVideo.ended) {
      const playResult = selectedVideo.play();
      if (playResult?.catch) playResult.catch(() => showAppNotice("Playback could not be started."));
    } else {
      selectedVideo.pause();
    }
  }

  async function quickCaptureGif() {
    const controller = window.__gifMakerPlaygroundController;
    if (!controller?.quickCapture) { showAppNotice("GIF Maker is still loading. Try again in a moment."); return; }
    if (controller.isBusy?.() || controller.getState?.()?.busy) {
      controller.cancelCapture?.();
      showAppNotice("GIF capture cancelled");
      return;
    }
    const video = state.selectedMedia?.tagName === "VIDEO" && document.contains(state.selectedMedia) ? state.selectedMedia : getPrimaryVideo();
    if (!video) { showAppNotice("No video target found."); return; }
    const seconds = Math.max(.5, Math.min(30, Number(state.quickGifSeconds) || 3));
    showAppNotice(`Quick GIF · next ${Number(seconds.toFixed(1))} sec · press the hotkey again to cancel`);
    try { await controller.quickCapture(seconds, video); }
    catch (error) { console.warn("[CineScan] Quick GIF failed", error); showAppNotice("Quick GIF could not be captured."); }
  }

  const customHotkeyDefinitions = [
    { id: "play-pause", label: "Play / Pause", run: () => toggleTargetPlayback() },
    { id: "frame-back", label: "Previous Frame", frameStep: true, run: (event) => stepTargetFrames(-1, event?.shiftKey ? state.frameJumpModifier : 1) },
    { id: "frame-forward", label: "Next Frame", frameStep: true, run: (event) => stepTargetFrames(1, event?.shiftKey ? state.frameJumpModifier : 1) },
    { id: "shot-clean", label: "Screenshot Clean", run: () => saveScreenshot("clean") },
    { id: "shot-overlay", label: "Screenshot Overlay", run: () => saveScreenshot("overlay") },
    { id: "quick-gif", label: "Quick Capture GIF", run: () => quickCaptureGif() },
    { id: "timeline-capture", label: "Timeline Capture", run: () => runTimelineCaptureAction("toggleCapture") },
    { id: "false-color", label: "False Color", run: () => toggleFalseColor() },
    { id: "ire-scale", label: "IRE Scale", run: () => {
      if (!state.falseColorOn) {
        state.ireScalePreferred = true;
        try { localStorage.setItem("fso-ire-scale-preferred", "1"); } catch (_) {}
        toggleFalseColor();
      } else toggleIreScale();
    } },
    { id: "overlay", label: "Overlay", run: () => toggleOverlay() },
    { id: "matte", label: "Matte", run: () => toggleMatteQuick() },
    { id: "color-weight", label: "Color Weight", beta: true, run: () => {
      if (!state.colorWeightBetaEnabled) {
        setSettings(true);
        root.querySelector("#fso-color-weight-beta")?.focus();
        return;
      }
      toggleColorWeight();
    } },
    { id: "image-chain", label: "Image Chain", run: () => setChainOpen(!state.chainOpen) }
  ];
  let customHotkeys = {};
  let recordingHotkeyId = null;

  function loadCustomHotkeys() {
    try {
      const saved = JSON.parse(localStorage.getItem("fso-custom-hotkeys-v1") || "{}");
      customHotkeys = saved && typeof saved === "object" ? saved : {};
      if (localStorage.getItem("fso-custom-hotkeys-defaults-v2") !== "1") {
        if (!Object.values(customHotkeys).includes("Space")) customHotkeys["play-pause"] = "Space";
        localStorage.setItem("fso-custom-hotkeys-defaults-v2", "1");
      }
      if (localStorage.getItem("fso-custom-hotkeys-defaults-v3") !== "1") {
        const used = new Set(Object.values(customHotkeys));
        if (!used.has("A")) { customHotkeys["frame-back"] = "A"; used.add("A"); }
        if (!used.has("D")) { customHotkeys["frame-forward"] = "D"; used.add("D"); }
        localStorage.setItem("fso-custom-hotkeys-defaults-v3", "1");
      }
      localStorage.setItem("fso-custom-hotkeys-v1", JSON.stringify(customHotkeys));
    } catch (_) {
      customHotkeys = { "play-pause": "Space", "frame-back": "A", "frame-forward": "D" };
    }
  }

  function saveCustomHotkeys() {
    try { localStorage.setItem("fso-custom-hotkeys-v1", JSON.stringify(customHotkeys)); } catch (_) {}
  }

  // Respect keyboard ownership: focused buttons/controls handle Space on their
  // own (often on keyup). Toggling playback here too makes it instantly undo itself.
  const HOTKEY_INTERACTIVE_SELECTOR =
    "input, textarea, select, button, a[href], summary, video[controls], " +
    "[contenteditable]:not([contenteditable='false']), " +
    "[role='button'], [role='switch'], [role='checkbox'], [role='slider'], [role='textbox'], [role='option']";

  function isInteractiveHotkeyEvent(event) {
    const path = typeof event.composedPath === "function"
      ? event.composedPath() : [event.target];
    return path.some(node => {
      try { return Boolean(node?.closest?.(HOTKEY_INTERACTIVE_SELECTOR)); }
      catch (_) { return false; }
    });
  }

  // The streaming player's native Space shortcut must be the *only* playback
  // controller on those sites. Previously CineScan toggled the video on keydown
  // and the site toggled it again (sometimes on keyup), leaving it unchanged.
  // Other custom combinations still use CineScan's playback handler.
  const NATIVE_SPACE_PLAYER_HOSTS = [
    "youtube.com", "youtu.be", "youtube-nocookie.com", "vimeo.com",
    "netflix.com", "hulu.com", "max.com", "hbomax.com", "primevideo.com",
    "amazon.com", "disneyplus.com", "peacocktv.com", "paramountplus.com",
    "tubi.tv", "crunchyroll.com"
  ];

  function playerOwnsSpaceShortcut(definition, combo) {
    if (definition?.id !== "play-pause" || combo !== "Space") return false;
    const hostname = String(location.hostname || "").toLowerCase();
    if (!NATIVE_SPACE_PLAYER_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`))) return false;
    // Don't swallow CineScan's shortcut on non-video pages of those domains.
    return Boolean(document.querySelector("video"));
  }

  function hotkeyKeyName(event) {
    const key = event.key;
    if (["Control", "Shift", "Alt", "Meta"].includes(key)) return "";
    const names = {
      " ": "Space", Escape: "Esc", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→"
    };
    if (names[key]) return names[key];
    if (key.length === 1) return key.toUpperCase();
    return key.replace(/^Key/, "").replace(/^Digit/, "");
  }

  function hotkeyFromEvent(event, { ignoreShift = false } = {}) {
    const key = hotkeyKeyName(event);
    if (!key) return "";
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey && !ignoreShift) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(key);
    return parts.join("+");
  }

  async function updateScreenshotHotkeyBadge() {
    const badge = $("#fso-screenshot-hotkey");
    if (!badge) return;
    try {
      const response = await chrome.runtime.sendMessage({ type:"FSO_GET_COMMAND_SHORTCUTS" });
      const command = response?.commands?.find?.(item => item.name === "screenshot-both");
      if (command?.shortcut) {
        badge.textContent = command.shortcut;
        badge.title = "Current screenshot shortcut";
        const tipBadge = $("#fso-tip-screenshot-hotkey");
        if (tipBadge) tipBadge.textContent = command.shortcut;
        return;
      }
    } catch (_) {}
    const custom = customHotkeys["shot-clean"];
    badge.textContent = custom || "Not set";
    badge.title = custom ? "Current custom screenshot shortcut" : "No screenshot shortcut set";
    const tipBadge = $("#fso-tip-screenshot-hotkey");
    if (tipBadge) tipBadge.textContent = badge.textContent;
  }

  function updateGifQuickHotkeyBadge() {
    const value = customHotkeys["quick-gif"] || "Not set";
    const badge = $("#fso-gif-quick-hotkey");
    if (badge) { badge.textContent = value; badge.title = value === "Not set" ? "Set Quick Capture GIF in Settings → Hotkeys" : "Quick Capture GIF hotkey"; }
    const tip = $("#fso-tip-quick-gif-hotkey");
    if (tip) tip.textContent = value;
    const playTip = $("#fso-tip-play-hotkey");
    if (playTip) playTip.textContent = customHotkeys["play-pause"] || "Space";
    const secTip = $("#fso-tip-quick-gif-seconds");
    if (secTip) secTip.textContent = String(Number(state.quickGifSeconds.toFixed(1)));
    window.dispatchEvent(new CustomEvent("CINESCAN_HOTKEYS_CHANGED", { detail:{ quickGif:value, playPause:customHotkeys["play-pause"] || "Space", quickGifSeconds:state.quickGifSeconds } }));
  }

  function renderCustomHotkeys() {
    const list = $("#fso-hotkey-list");
    if (!list) return;
    list.innerHTML = "";
    for (const definition of customHotkeyDefinitions) {
      const row = document.createElement("div");
      row.className = "fso-hotkey-row";
      row.dataset.hotkeyId = definition.id;
      const label = document.createElement("div");
      label.className = "fso-hotkey-label";
      const visibleLabel = definition.frameStep ? `${definition.label} · Shift ×${state.frameJumpModifier}` : definition.label;
      label.innerHTML = `<span>${visibleLabel}</span>${definition.beta ? '<span class="fso-beta-badge">BETA</span>' : ''}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "fso-hotkey-capture";
      button.dataset.hotkeyCapture = definition.id;
      const value = customHotkeys[definition.id] || "";
      button.textContent = recordingHotkeyId === definition.id ? "Press keys…" : (value || "Set shortcut");
      button.classList.toggle("fso-recording", recordingHotkeyId === definition.id);
      button.title = value ? "Click to change. Press Delete while recording to clear." : "Set shortcut";
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        recordingHotkeyId = definition.id;
        renderCustomHotkeys();
        requestAnimationFrame(() => $("#fso-hotkey-list")?.querySelector(`[data-hotkey-capture="${definition.id}"]`)?.focus());
      });
      row.append(label, button);
      list.appendChild(row);
    }
    void updateScreenshotHotkeyBadge();
    updateGifQuickHotkeyBadge();
  }

  function setupTipsMenu() {
    const button = $("#fso-tips");
    const menu = $("#fso-tips-menu");
    const light = $("#fso-tips-status");
    if (!button || !menu) return;
    const seenKey = "fso-tips-seen-312";
    const syncLight = () => light?.classList.toggle("fso-live", localStorage.getItem(seenKey) !== "1");
    const syncModifierTip = () => { const el = $("#fso-tip-frame-jump"); if (el) el.textContent = String(state.frameJumpModifier); };
    syncLight(); syncModifierTip();
    button.addEventListener("click", event => {
      event.preventDefault(); event.stopPropagation();
      const opening = menu.classList.contains("fso-hidden");
      menu.classList.toggle("fso-hidden", !opening);
      button.classList.toggle("fso-active", opening);
      if (opening) { localStorage.setItem(seenKey, "1"); syncLight(); syncModifierTip(); }
    });
    document.addEventListener("pointerdown", event => {
      if (menu.classList.contains("fso-hidden") || menu.contains(event.target) || button.contains(event.target)) return;
      menu.classList.add("fso-hidden"); button.classList.remove("fso-active");
    }, true);
  }

  function setupGifCaptureProgressOverlay() {
    const section = root.querySelector(".fso-gif-section");
    if (!section || section.dataset.captureProgressSetup === "1") return;
    section.dataset.captureProgressSetup = "1";
    window.addEventListener("CINESCAN_GIF_CAPTURE_PROGRESS", event => {
      // The GIF batch-capture session physically removes the MP once at start
      // and restores it once at finish. Do not toggle capture UI every frame.
      section.dataset.gifCaptureActive = event?.detail?.active ? "1" : "0";
    });
  }

  function ensureAppForHotkeyWithoutOpeningMp() {
    // Tool hotkeys should act on the image/video, not change the user's UI layout.
    // If CineScan was fully inactive, wake the render/tool layer silently and keep
    // the Main Panel closed. The compact dock remains the only visible launcher.
    ensureRootHost();
    if (state.appEnabled) return;
    state.appEnabled = true;
    state.toolbarOpen = false;
    state.toolbarCollapsed = true;
    toolbar?.classList.add("fso-hidden");
    pill?.classList.add("fso-hidden");
    pill?.classList.remove("fso-idle", "fso-pill-arrive");
    setSettings(false);
    if (favDock) {
      favDock.classList.remove("fso-hidden");
      renderFavoriteDock();
      showPillWithActivity(false);
    }
    scheduleDraw();
  }

  function setupCustomHotkeys() {
    loadCustomHotkeys();
    renderCustomHotkeys();
    document.addEventListener("keydown", event => {
      if (recordingHotkeyId) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.key === "Escape") {
          recordingHotkeyId = null;
          renderCustomHotkeys();
          return;
        }
        if (event.key === "Backspace" || event.key === "Delete") {
          delete customHotkeys[recordingHotkeyId];
          recordingHotkeyId = null;
          saveCustomHotkeys();
          renderCustomHotkeys();
          return;
        }
        const recordingDefinition = customHotkeyDefinitions.find(item => item.id === recordingHotkeyId);
        const combo = hotkeyFromEvent(event, { ignoreShift: Boolean(recordingDefinition?.frameStep) });
        if (!combo) return;
        for (const [id, existing] of Object.entries(customHotkeys)) {
          if (existing === combo && id !== recordingHotkeyId) delete customHotkeys[id];
        }
        customHotkeys[recordingHotkeyId] = combo;
        recordingHotkeyId = null;
        saveCustomHotkeys();
        renderCustomHotkeys();
        return;
      }

      if (event.repeat || isInteractiveHotkeyEvent(event)) return;
      const combo = hotkeyFromEvent(event);
      const comboWithoutShift = hotkeyFromEvent(event, { ignoreShift: true });
      if (!combo) return;
      const definition = customHotkeyDefinitions.find(item => {
        const configured = customHotkeys[item.id];
        return configured && configured === (item.frameStep ? comboWithoutShift : combo);
      });
      if (!definition) return;
      // Let YouTube/Prime/other native players own unmodified Space. Do not
      // preventDefault or swallow the event: the page should get one key press.
      if (playerOwnsSpaceShortcut(definition, combo)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      ensureAppForHotkeyWithoutOpeningMp();
      definition.run(event);
      syncSectionQuickToggles();
    }, true);
  }

  function runFavoriteDockAction(id) {
    if (!state.appEnabled) setApp(true);
    const actions = {
      "timeline-capture": () => runTimelineCaptureAction("toggleCapture"),
      "color-weight": () => toggleColorWeight(),
      "clip-bw": () => toggleColorClipping(),
      "false-color": () => toggleFalseColor(),
      "ire-scale": () => toggleIreScale(),
      "overlay": () => toggleOverlay(),
      "shot-clean": () => saveScreenshot("clean"),
      "shot-overlay": () => saveScreenshot("overlay"),
      "shot-both": () => saveBoth(),
      "chain-capture": () => captureToChain(),
      "chain-toggle": () => setChainOpen(!state.chainOpen),
      "matte": () => toggleMatteQuick()
    };
    actions[id]?.();
    setTimeout(renderFavoriteDock, 0);
    showPillWithActivity(false);
  }

  function syncSettingsPanelViewport() {
    if (!settingsPanel) return;
    const viewport = getUiViewport();
    // Keep Settings at a predictable full-panel height. The panel itself is clamped
    // into the viewport, while only the body scrolls. This avoids a tiny scroll range
    // when the panel has been dragged or Theme Colors is expanded.
    const available = Math.max(260, viewport.height - 16);
    const desired = Math.min(760, available);
    settingsPanel.style.setProperty("--fso-settings-max-height", `${desired}px`);
    settingsPanel.style.setProperty("--fso-settings-height", `${desired}px`);
  }

  function positionSettingsOverToolbar() {
    if (!toolbar || !settingsPanel) return;
    const viewport = getUiViewport();
    const width = Math.min(410, Math.max(300, viewport.width - 16));
    settingsPanel.style.width = `${width}px`;
    settingsPanel.style.right = "auto";
    try {
      const saved = JSON.parse(localStorage.getItem("fso-settings-pos") || "null");
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        placePanel(settingsPanel, saved.x, saved.y);
        syncSettingsPanelViewport();
        return;
      }
    } catch (_) {}
    const rect = toolbar.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, viewport.width - width - 8));
    const top = Math.max(8, Math.min(rect.top, viewport.height - 80));
    settingsPanel.style.left = `${left}px`;
    settingsPanel.style.top = `${top}px`;
    syncSettingsPanelViewport();
  }

  function setSettings(open) {
    const shouldOpen = Boolean(open && state.appEnabled);
    if (shouldOpen) {
      positionSettingsOverToolbar();
      settingsPanel.classList.remove("fso-hidden");
      requestAnimationFrame(() => {
        settingsPanel.classList.add("fso-settings-open");
        syncSettingsPanelViewport();
        const rect = settingsPanel.getBoundingClientRect();
        placePanel(settingsPanel, rect.left, rect.top);
        requestAnimationFrame(updateSettingsScrollDebug);
      });
      toolbar.classList.add("fso-settings-covered");
    } else {
      settingsPanel.classList.remove("fso-settings-open");
      settingsPanel.classList.add("fso-hidden");
      toolbar.classList.remove("fso-settings-covered");
    }
  }

  window.addEventListener("resize", () => {
    if (settingsPanel?.classList.contains("fso-settings-open")) {
      const rect = settingsPanel.getBoundingClientRect();
      placePanel(settingsPanel, rect.left, rect.top);
      syncSettingsPanelViewport();
    }
  }, { passive: true });


  const universalPanelDefinitions = [
    { selector: ".fso-target-section", key: "target", description: "Choose the video or image CineScan analyzes.", icon: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.55"/><path d="M8 21h8M12 18v3M9 11h6M12 8v6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>' },
    { selector: ".fso-timeline-section", key: "timeline", description: "Automatically capture frames as the film plays.", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.55" stroke-dasharray="4 2.5"/><path d="m10 8 6 4-6 4Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/></svg>' },
    { selector: ".fso-screenshot-section", key: "screenshot", description: "Save clean frames or capture CineScan overlays.", icon: '<svg viewBox="0 0 24 24"><path d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/><circle cx="12" cy="12" r="2.4" fill="none" stroke="currentColor" stroke-width="1.55"/></svg>' },
    { selector: ".fso-false-section", key: "false-color", description: "Analyze exposure with a customizable IRE scale.", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="M12 4a8 8 0 0 1 6.9 4M18.9 8A8 8 0 0 1 19 16M19 16a8 8 0 0 1-7 4M12 20a8 8 0 0 1-6.9-4M5.1 16A8 8 0 0 1 5 8M5 8a8 8 0 0 1 7-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' },
    { selector: ".fso-section:has(#fso-toggle-overlay)", key: "overlay", description: "Place composition guides over the selected media.", icon: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".9"/></svg>' },
    { selector: ".fso-matte-section", key: "matte", description: "Preview framing and aspect-ratio mattes.", icon: '<svg viewBox="0 0 24 24"><path d="M5 8V5h3M16 5h3v3M19 16v3h-3M8 19H5v-3" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/><rect x="7.5" y="8.5" width="9" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.25"/></svg>' },
    { selector: ".fso-chain-section", key: "chain", description: "Build, preview, and export connected frame sequences.", icon: '<svg viewBox="0 0 24 24"><rect x="3.5" y="6" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.45"/><rect x="12.5" y="10" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="m9.5 15 5-6" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>' },
    { selector: ".fso-gif-section", key: "gif", description: "Trim the current video and export a high-quality GIF.", icon: '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 10h2.2M8 14h2.2M14 9.5v5M17 9.5h-3v2.2h2.4" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>' },
    { selector: ".fso-color-section", key: "color", description: "Measure color distribution and clipped values.", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.45"/><path d="M12 4v8l6.9 4M12 12l-6.9 4" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>' }
  ];

  function applyUniversalPanelLook() {
    for (const definition of universalPanelDefinitions) {
      const section = root.querySelector(definition.selector);
      const label = section?.querySelector(":scope > .fso-label");
      if (!section || !label) continue;
      section.dataset.fsoPanelKind = definition.key;

      if (!label.querySelector(":scope > .fso-section-title-wrap")) {
        const titleNodes = Array.from(label.childNodes).filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const title = titleNodes.map(node => node.textContent.trim()).join(" ") || definition.key;
        titleNodes.forEach(node => node.remove());

        const titleWrap = document.createElement("span");
        titleWrap.className = "fso-section-title-wrap";
        titleWrap.innerHTML = `<span class="fso-section-icon" aria-hidden="true">${definition.icon}</span><span class="fso-section-title-text"></span>`;
        titleWrap.querySelector(".fso-section-title-text").textContent = title;
        const insertionAnchor = label.querySelector(":scope > .fso-beta-badge, :scope > .fso-section-summary");
        if (insertionAnchor) label.insertBefore(titleWrap, insertionAnchor);
        else label.appendChild(titleWrap);
      }

      const existingDescription = section.querySelector(":scope > .fso-section-description, :scope > .fso-timeline-description");
      if (existingDescription) existingDescription.classList.add("fso-section-description");
      else if (definition.description) {
        const description = document.createElement("div");
        description.className = "fso-section-description";
        description.textContent = definition.description;
        label.insertAdjacentElement("afterend", description);
      }
    }
  }

  function setupToolbarSectionCollapsing() {
    if (!toolbar) return;
    const sections = Array.from(toolbar.querySelectorAll(":scope > .fso-section"));
    if (!sections.length) return;

    const keyFor = (section, index) => section.dataset.fsoSectionKey ||
      section.querySelector(".fso-label")?.textContent?.trim() || `section-${index}`;

    const updateActiveMarker = (section) => {
      let hasActive;
      if (section.classList.contains("fso-false-section")) hasActive = Boolean(state.falseColorOn);
      else if (section.classList.contains("fso-matte-section")) hasActive = state.matte !== "none";
      else hasActive = !!section.querySelector("button.fso-active");
      if (section.classList.contains("fso-has-active") !== hasActive) section.classList.toggle("fso-has-active", hasActive);
    };

    const syncSectionPreviewActivity = () => {
      const targetSection = root.querySelector(".fso-target-section");
      const chainSection = root.querySelector(".fso-chain-section");
      const gifSection = root.querySelector(".fso-gif-section");
      const targetOpen = !!targetSection?.classList.contains("fso-section-expanded");
      const chainOpen = !!chainSection?.classList.contains("fso-section-expanded");
      const gifOpen = !!gifSection?.classList.contains("fso-section-expanded");

      if (!targetOpen) {
        targetPreviewGeneration += 1;
        clearTargetPreview();
      } else {
        updateTargetPreview(getTargetRect(), { force: true });
      }

      if (!chainOpen) stopChainPreview();
      else if (state.chainImages.length && state.appEnabled) startChainPreview();

      window.__gifMakerPlaygroundController?.setActive?.(gifOpen && state.appEnabled);
    };

    const setExpanded = (sectionToOpen, save = true) => {
      sections.forEach(section => {
        const expanded = section === sectionToOpen;
        section.classList.toggle("fso-section-collapsed", !expanded);
        section.classList.toggle("fso-section-expanded", expanded);
        section.querySelector(".fso-label")?.setAttribute("aria-expanded", expanded ? "true" : "false");
        updateActiveMarker(section);
      });
      syncSectionPreviewActivity();
      if (save && sectionToOpen) {
        try { localStorage.setItem("fso-toolbar-expanded-section", keyFor(sectionToOpen, sections.indexOf(sectionToOpen))); } catch (_) {}
      }
    };

    let savedKey = "";
    try { savedKey = localStorage.getItem("fso-toolbar-expanded-section") || ""; } catch (_) {}
    const initial = sections.find((section, index) => keyFor(section, index) === savedKey) ||
      sections.find(section => section.classList.contains("fso-false-section")) || sections[0];

    sections.forEach((section, index) => {
      const label = section.querySelector(".fso-label");
      if (!label) return;
      label.classList.add("fso-section-toggle");
      label.setAttribute("role", "button");
      label.setAttribute("tabindex", "0");
      const toggle = () => {
        const isExpanded = section.classList.contains("fso-section-expanded");
        if (isExpanded) {
          section.classList.add("fso-section-collapsed");
          section.classList.remove("fso-section-expanded");
          label.setAttribute("aria-expanded", "false");
          syncSectionPreviewActivity();
          try { localStorage.setItem("fso-toolbar-expanded-section", ""); } catch (_) {}
        } else {
          setExpanded(section, true);
        }
      };
      label.addEventListener("click", event => {
        if (event.target.closest("button, input, select, textarea, a, [contenteditable='true']")) return;
        toggle();
      });
      label.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggle();
      });
      updateActiveMarker(section);
    });

    setExpanded(initial, false);

    const observer = new MutationObserver(records => {
      const changed = new Set();
      records.forEach(record => {
        if (!(record.target instanceof HTMLButtonElement)) return;
        const section = record.target.closest?.(".fso-section");
        if (section) changed.add(section);
      });
      changed.forEach(updateActiveMarker);
    });
    observer.observe(toolbar, { subtree: true, attributes: true, attributeFilter: ["class"] });

    window.setInterval(() => {
      if (!targetPreviewSectionIsActive()) return;
      updateTargetPreview(getTargetRect());
    }, 360);
  }

  function setupColorWeightPanel() {
    if (!colorWeightBar || colorWeightBar.dataset.fsoPanelReady === "1") return;
    colorWeightBar.dataset.fsoPanelReady = "1";
    try {
      if (localStorage.getItem("fso-color-weight-layout-version") !== "2.23") {
        localStorage.removeItem("fso-color-weight-panel");
        localStorage.removeItem("fso-color-weight-pos");
        localStorage.setItem("fso-color-weight-layout-version", "2.23");
        state.colorWeightManual = false;
      }
    } catch (_) {}
    try {
      const saved = JSON.parse(localStorage.getItem("fso-color-weight-panel") || "null");
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        state.colorWeightManual = true;
        colorWeightBar.style.left = `${saved.x}px`;
        colorWeightBar.style.top = `${saved.y}px`;
        if (Number.isFinite(saved.w)) colorWeightBar.style.width = `${saved.w}px`;
        if (Number.isFinite(saved.h)) colorWeightBar.style.height = `${saved.h}px`;
      }
    } catch (_) {}
    const save = () => {
      if (!state.colorWeightManual) return;
      const r = colorWeightBar.getBoundingClientRect();
      localStorage.setItem("fso-color-weight-panel", JSON.stringify({x:r.left,y:r.top,w:r.width,h:r.height}));
    };
    let drag = null;
    colorWeightBar.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      const r = colorWeightBar.getBoundingClientRect();
      // Leave the lower-right corner to the browser's native resize handle.
      if (event.clientX > r.right - 22 && event.clientY > r.bottom - 22) return;
      state.colorWeightManual = true;
      drag = { id:event.pointerId, dx:event.clientX-r.left, dy:event.clientY-r.top };
      colorWeightBar.setPointerCapture?.(event.pointerId);
      colorWeightBar.classList.add("fso-dragging");
      event.preventDefault(); event.stopPropagation();
    }, true);
    colorWeightBar.addEventListener("pointermove", event => {
      if (!drag || event.pointerId !== drag.id) return;
      placePanel(colorWeightBar, event.clientX-drag.dx, event.clientY-drag.dy);
      event.preventDefault();
    }, true);
    const stop = event => {
      if (!drag || event.pointerId !== drag.id) return;
      drag = null; colorWeightBar.classList.remove("fso-dragging"); save();
    };
    colorWeightBar.addEventListener("pointerup", stop, true);
    colorWeightBar.addEventListener("pointercancel", stop, true);
    if (window.ResizeObserver) {
      let ready = false; setTimeout(() => { ready = true; }, 700);
      new ResizeObserver(() => { if (ready) save(); }).observe(colorWeightBar);
    }
    colorWeightBar.addEventListener("dblclick", () => {
      state.colorWeightManual = false;
      localStorage.removeItem("fso-color-weight-panel");
      colorWeightBar.style.width = colorWeightBar.style.height = "";
      state.colorWeightLastKey = "";
      scheduleDraw(true);
    });
  }

  function makePanelDraggable(panel, handle, storageKey) {
    if (!panel || !handle || handle.dataset.fsoDraggableReady === "1") return;
    handle.dataset.fsoDraggableReady = "1";
    const activeStorageKey = () => storageKey;
    try {
      const saved = JSON.parse(localStorage.getItem(activeStorageKey()) || "null");
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) placePanel(panel, saved.x, saved.y);
    } catch (_) {}

    let start = null;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("button, select, input")) return;
      const r = panel.getBoundingClientRect();
      start = { pointerId: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
      handle.setPointerCapture?.(e.pointerId);
      panel.classList.add("fso-dragging");
      e.preventDefault();
    });

    handle.addEventListener("pointermove", (e) => {
      if (!start || e.pointerId !== start.pointerId) return;
      placePanel(panel, e.clientX - start.dx, e.clientY - start.dy);
      if (panel === settingsPanel) syncSettingsPanelViewport();
      e.preventDefault();
    });

    const stop = (e) => {
      if (!start || e.pointerId !== start.pointerId) return;
      const r = panel.getBoundingClientRect();
      localStorage.setItem(activeStorageKey(), JSON.stringify({ x: r.left, y: r.top }));
      panel.classList.remove("fso-dragging");
      if (panel === settingsPanel) syncSettingsPanelViewport();
      start = null;
    };
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  function placePanel(panel, x, y) {
    const margin = 8;
    const r = panel.getBoundingClientRect();
    const uiViewport = getUiViewport();
    const maxX = Math.max(margin, uiViewport.width - r.width - margin);
    const maxY = Math.max(margin, uiViewport.height - Math.min(r.height, uiViewport.height - margin * 2) - margin);
    const nx = Math.min(Math.max(margin, x), maxX);
    const ny = Math.min(Math.max(margin, y), maxY);
    panel.style.left = `${nx}px`;
    panel.style.top = `${ny}px`;
    panel.style.right = "auto";
  }

  function getMediaCandidates() {
    const viewport = { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const raw = new Set();

    // Site/player-first selectors. The selected element may still be the video,
    // but its target rectangle is resolved through the player-shell logic below.
    const mediaSelectors = [
      "video", "img", "picture img", "canvas", "#movie_player video",
      ".html5-video-player video", ".vp-video video", ".player video",
      ".video-js video", ".jwplayer video", "[data-testid*='video'] video"
    ];
    for (const selector of mediaSelectors) {
      try {
        const matches = document.querySelectorAll(selector);
        for (let i = 0; i < matches.length && i < 600; i++) raw.add(matches[i]);
      } catch (_) {}
    }

    const primary = [...raw]
      .map(el => buildCandidate(el, viewport, false))
      .filter(Boolean);

    // Only use background images when no real media candidates exist nearby.
    // This is important because many sites have huge background/container divs.
    const bgCandidates = [];
    if (primary.length < 3) {
      try {
        const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT);
        let el; let checked = 0;
        while ((el = walker.nextNode()) && checked < 1200) {
          checked++;
          if (root.contains(el)) continue;
          const cs = getComputedStyle(el);
          const bg = cs.backgroundImage;
          if (!bg || bg === "none" || !bg.includes("url(")) continue;
          const c = buildCandidate(el, viewport, true);
          if (c) bgCandidates.push(c);
        }
      } catch (_) {}
    }

    return [...primary, ...bgCandidates]
      .sort((a, b) => b.score - a.score);
  }

  function buildCandidate(el, viewport, isBackground) {
    if (!el || root.contains(el)) return null;
    const rawRect = el.getBoundingClientRect();
    if (!rawRect || rawRect.width < 40 || rawRect.height < 40) return null;
    if (rawRect.bottom <= 0 || rawRect.right <= 0 || rawRect.top >= innerHeight || rawRect.left >= innerWidth) return null;

    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity || "1") < 0.05) return null;

    const tag = el.tagName.toLowerCase();
    const target = getTargetRectForElement(el, isBackground);
    const visibleMediaRect = target ? intersectRect(target.rect, viewport) : null;
    if (!visibleMediaRect || visibleMediaRect.w < 80 || visibleMediaRect.h < 60) return null;

    const area = visibleMediaRect.w * visibleMediaRect.h;
    const viewportArea = innerWidth * innerHeight;
    const centerX = visibleMediaRect.x + visibleMediaRect.w / 2;
    const centerY = visibleMediaRect.y + visibleMediaRect.h / 2;
    const dx = Math.abs(centerX - innerWidth / 2) / Math.max(1, innerWidth / 2);
    const dy = Math.abs(centerY - innerHeight / 2) / Math.max(1, innerHeight / 2);
    const centered = 1 - Math.min(1, (dx + dy) / 2);

    let score = area;
    if (tag === "video") score *= 14;
    if (tag === "img") score *= 6;
    if (tag === "canvas") score *= 2.5;
    if (isBackground) score *= 0.45;
    if (document.fullscreenElement && (el === document.fullscreenElement || document.fullscreenElement.contains(el))) score *= 30;
    if (tag === "video" && !el.paused) score *= 3;
    if (tag === "img" && (el.naturalWidth < 300 || el.naturalHeight < 180)) score *= 0.25;
    if (area > viewportArea * 0.92 && tag !== "video") score *= 0.15;
    score *= 0.65 + centered * 0.7;

    return { el, rect: visibleMediaRect, score, tag, isBackground, source: target.source };
  }

  function rectFromDom(r) {
    return { x: r.left, y: r.top, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }

  function intersectRect(a, b) {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    if (x2 <= x1 || y2 <= y1) return null;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  function getTargetRectForElement(el, isBackground = false) {
    if (!el) return null;
    const tag = el.tagName?.toLowerCase?.() || "";
    const raw = el.getBoundingClientRect();

    if (tag === "video" && !isBackground) {
      const player = getBestPlayerShell(el);
      const basisRect = player?.rect || raw;
      const baseRect = rectFromDom(basisRect);
      if (state.videoFitMode !== "picture") return { rect: baseRect, source: player?.source || "player" };

      // First remove normal CSS/player letterboxing by fitting the encoded video aspect inside the player.
      let fitted = fitAspectInsideRect(baseRect, getMediaAspect(el));

      // Then try to detect baked-in black bars inside the video frame, common on YouTube uploads.
      // If sampling is blocked by the site, it safely falls back to the aspect-fit rectangle.
      if (state.ignoreBlackBarsBeta) fitted = cropRectByDetectedActivePicture(el, fitted) || fitted;
      return { rect: fitted, source: state.ignoreBlackBarsBeta ? "picture / black bars ignored" : "picture" };
    }

    const fitted = getRenderedMediaRect(el, raw, isBackground);
    return { rect: fitted, source: isBackground ? "background" : tag };
  }

  function getMediaAspect(video) {
    const vw = video.videoWidth || 0;
    const vh = video.videoHeight || 0;
    if (vw > 0 && vh > 0) return vw / vh;
    const r = video.getBoundingClientRect();
    return r.width && r.height ? r.width / r.height : 16 / 9;
  }

  function fitAspectInsideRect(rect, aspect) {
    if (!aspect || aspect <= 0) return rect;
    let w = rect.w;
    let h = rect.h;
    if (w / h > aspect) w = h * aspect;
    else h = w / aspect;
    return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
  }

  function cropRectByDetectedActivePicture(video, displayRect) {
    if (!video || !video.videoWidth || !video.videoHeight || video.readyState < 2) return null;

    const now = performance.now();
    const cached = state.activeVideoCropCache.get(video);
    if (cached && now - cached.t < 180 && cached.srcW === video.videoWidth && cached.srcH === video.videoHeight) {
      return applyCropToDisplayRect(displayRect, cached.crop);
    }

    try {
      const sampleW = 160;
      const sampleH = Math.max(90, Math.round(sampleW / (video.videoWidth / video.videoHeight)));
      const c = document.createElement("canvas");
      c.width = sampleW;
      c.height = sampleH;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, sampleW, sampleH);
      const data = ctx.getImageData(0, 0, sampleW, sampleH).data;

      const threshold = 18;
      const minCoverage = 0.035;
      let top = 0, bottom = sampleH - 1, left = 0, right = sampleW - 1;

      const rowLit = (y) => {
        let lit = 0;
        for (let x = 0; x < sampleW; x++) {
          const i = (y * sampleW + x) * 4;
          const lum = 0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2];
          if (lum > threshold) lit++;
        }
        return lit / sampleW;
      };
      const colLit = (x) => {
        let lit = 0;
        for (let y = 0; y < sampleH; y++) {
          const i = (y * sampleW + x) * 4;
          const lum = 0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2];
          if (lum > threshold) lit++;
        }
        return lit / sampleH;
      };

      while (top < sampleH - 1 && rowLit(top) < minCoverage) top++;
      while (bottom > top && rowLit(bottom) < minCoverage) bottom--;
      while (left < sampleW - 1 && colLit(left) < minCoverage) left++;
      while (right > left && colLit(right) < minCoverage) right--;

      // Ignore tiny trims/noise. Only crop if at least a few percent is removed.
      const crop = {
        left: left / sampleW,
        top: top / sampleH,
        right: (sampleW - 1 - right) / sampleW,
        bottom: (sampleH - 1 - bottom) / sampleH
      };
      const removed = crop.left + crop.right + crop.top + crop.bottom;
      const valid = removed > 0.035 && crop.left < 0.35 && crop.right < 0.35 && crop.top < 0.35 && crop.bottom < 0.35;
      const finalCrop = valid ? crop : { left: 0, top: 0, right: 0, bottom: 0 };
      state.activeVideoCropCache.set(video, { t: now, srcW: video.videoWidth, srcH: video.videoHeight, crop: finalCrop });
      return valid ? applyCropToDisplayRect(displayRect, finalCrop) : null;
    } catch (_err) {
      return null;
    }
  }

  function applyCropToDisplayRect(rect, crop) {
    if (!crop) return null;
    const x = rect.x + rect.w * crop.left;
    const y = rect.y + rect.h * crop.top;
    const w = rect.w * (1 - crop.left - crop.right);
    const h = rect.h * (1 - crop.top - crop.bottom);
    if (w < 20 || h < 20) return null;
    return { x, y, w, h };
  }


  function getBestPlayerShell(video) {
    const videoRect = video.getBoundingClientRect();
    const fs = document.fullscreenElement;
    if (fs && (fs === video || fs.contains(video))) {
      const rect = fs.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return { rect, source: "fullscreen player" };
    }

    const shells = [];
    let node = video;
    for (let depth = 0; node && depth < 9; depth++, node = node.parentElement) {
      const rect = node.getBoundingClientRect?.();
      if (!rect || rect.width < videoRect.width * 0.75 || rect.height < videoRect.height * 0.75) continue;
      if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth) continue;
      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden") continue;

      const idClass = `${node.id || ""} ${node.className || ""}`.toLowerCase();
      const looksLikePlayer = /player|video|watch|html5|movie|jwplayer|vjs|plyr|netflix|nf-player|shaka|dash|hls|media/.test(idClass);
      const area = rect.width * rect.height;
      const vArea = Math.max(1, videoRect.width * videoRect.height);
      const ratio = area / vArea;
      if (ratio > 10 && node !== fs) continue; // almost certainly page shell

      let score = 1000 / (depth + 1);
      if (looksLikePlayer) score += 1500;
      if (ratio >= 0.85 && ratio <= 2.2) score += 1000;
      if (rect.width > innerWidth * 0.85 || rect.height > innerHeight * 0.75) score += 400;
      shells.push({ node, rect, score, source: looksLikePlayer ? "player" : "video" });
    }

    shells.sort((a, b) => b.score - a.score);
    return shells[0] || { rect: videoRect, source: "video" };
  }

  function getRenderedMediaRect(el, domRect = el.getBoundingClientRect(), isBackground = false) {
    const base = rectFromDom(domRect);
    const tag = el.tagName.toLowerCase();

    // For native video/image, calculate the actual displayed picture area when the
    // element is letterboxed/pillarboxed by object-fit: contain.
    let mediaW = 0;
    let mediaH = 0;
    if (tag === "video") { mediaW = el.videoWidth || 0; mediaH = el.videoHeight || 0; }
    if (tag === "img") { mediaW = el.naturalWidth || 0; mediaH = el.naturalHeight || 0; }

    if (!isBackground && mediaW > 0 && mediaH > 0) {
      const cs = getComputedStyle(el);
      const fitMode = cs.objectFit || "contain";
      const elementAspect = base.w / base.h;
      const mediaAspect = mediaW / mediaH;

      // Most video players use contain. Images on gallery sites often use cover/fill;
      // in those cases the visible element box is the correct study frame.
      if (fitMode === "contain" || tag === "video") {
        let w = base.w;
        let h = base.h;
        if (elementAspect > mediaAspect) w = h * mediaAspect;
        else h = w / mediaAspect;
        return {
          x: base.x + (base.w - w) / 2,
          y: base.y + (base.h - h) / 2,
          w,
          h
        };
      }
    }

    return base;
  }

  function getCandidateFromPoint(x, y) {
    const stack = document.elementsFromPoint(x, y).filter(el => !root.contains(el));
    for (const el of stack) {
      if (el.tagName === "VIDEO") return el;
      const vids = [...(el.querySelectorAll?.("video") || [])];
      const visibleVid = vids.find(v => {
        const r = getTargetRectForElement(v)?.rect;
        return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
      });
      if (visibleVid) return visibleVid;
      if (["IMG", "CANVAS"].includes(el.tagName)) return el;
      const found = el.querySelector?.("img, canvas");
      if (found) return found;
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg !== "none" && bg.includes("url(")) return el;
    }
    return null;
  }

  function getConnectedMultiTargets() {
    const targets = [];
    for (const el of Array.from(state.multiSelectedMedia)) {
      if (!el || !document.contains(el) || el.tagName !== "IMG") {
        state.multiSelectedMedia.delete(el);
        continue;
      }
      targets.push(el);
    }
    return targets;
  }

  function hideMultiTargetRings() {
    for (const ring of state.multiTargetRings.values()) ring.style.display = "none";
  }

  function removeMultiTargetRing(el) {
    const ring = state.multiTargetRings.get(el);
    if (ring) ring.remove();
    state.multiTargetRings.delete(el);
  }

  function clearMultiTargetRings() {
    for (const ring of state.multiTargetRings.values()) ring.remove();
    state.multiTargetRings.clear();
  }

  function syncMultiTargetRings() {
    const active = new Set(getConnectedMultiTargets());
    for (const [el, ring] of Array.from(state.multiTargetRings.entries())) {
      if (!active.has(el)) {
        ring.remove();
        state.multiTargetRings.delete(el);
      }
    }
    if (!state.appEnabled || !active.size) {
      hideMultiTargetRings();
      return;
    }
    for (const el of active) {
      let ring = state.multiTargetRings.get(el);
      if (!ring) {
        ring = document.createElement("div");
        ring.className = "fso-target-ring fso-multi-target-ring";
        ring.setAttribute("aria-hidden", "true");
        root.appendChild(ring);
        state.multiTargetRings.set(el, ring);
      }
      const target = getTargetRectForElement(el, false);
      const clipped = target ? intersectRect(target.rect, { x: 0, y: 0, w: innerWidth, h: innerHeight }) : null;
      if (!clipped || clipped.w < 8 || clipped.h < 8) {
        ring.style.display = "none";
        continue;
      }
      ring.style.display = "block";
      fit(ring, clipped);
    }
  }

  function setMultiSelectedImage(el, toggle = true) {
    if (!el || el.tagName !== "IMG" || !document.contains(el)) return false;
    state.targetSelectionCleared = false;
    if (toggle && state.multiSelectedMedia.has(el)) {
      state.multiSelectedMedia.delete(el);
      removeMultiTargetRing(el);
      restoreDirectFalseColorFrom(el);
      const remaining = getConnectedMultiTargets();
      if (state.selectedMedia === el) state.selectedMedia = remaining.at(-1) || null;
      if (!remaining.length) state.targetSelectionCleared = true;
    } else {
      state.multiSelectedMedia.add(el);
      state.selectedMedia = el;
    }
    state.manualRect = null;
    state.drawingRect = null;
    if (state.falseColorOn) applyDirectFalseColor();
    updateStatus();
    scheduleDraw();
    return true;
  }

  function clearTargets() {
    state.manualRect = null;
    state.drawingRect = null;
    state.selectedMedia = null;
    state.targetSelectionCleared = true;
    state.falseColorLastKey = "";
    state.multiSelectedMedia.clear();
    clearMultiTargetRings();
    restoreDirectFalseColor();
    falseCanvas.style.display = "none";
    targetRing.style.display = "none";
    $("#fso-clear-box").classList.remove("fso-active");
    updateStatus();
    scheduleDraw();
  }

  function setSelectedMedia(el, noDraw = false) {
    if (state.selectedMedia === el) {
      if (!noDraw) scheduleDraw();
      return;
    }
    state.selectedMedia = el || null;
    if (el) state.targetSelectionCleared = false;
    if (el?.tagName === "VIDEO") ensureVideoFrameTiming(el);
    if (state.falseColorOn) applyDirectFalseColor();
    updateStatus();
    if (!noDraw) scheduleDraw();
  }

  function selectBestMedia(noDraw = false) {
    const candidates = getMediaCandidates();
    state.targetSelectionCleared = false;
    setSelectedMedia(candidates[0]?.el || null, noDraw);
  }


  function getTargetRect() {
    if (state.manualRect) return { ...state.manualRect, source: "manual box", raw: null, manual: true };
    if ((!state.selectedMedia || !document.contains(state.selectedMedia)) && !state.targetSelectionCleared) selectBestMedia(true);
    if (!state.selectedMedia) {
      const remaining = getConnectedMultiTargets();
      if (remaining.length) state.selectedMedia = remaining.at(-1);
    }
    if (!state.selectedMedia) return null;
    const isBg = !["VIDEO", "IMG", "CANVAS"].includes(state.selectedMedia.tagName);
    const target = getTargetRectForElement(state.selectedMedia, isBg);
    if (!target) return null;
    const clipped = intersectRect(target.rect, { x: 0, y: 0, w: innerWidth, h: innerHeight });
    if (!clipped || clipped.w < 10 || clipped.h < 10) return null;
    return { ...clipped, source: target.source, raw: state.selectedMedia.getBoundingClientRect() };
  }

  function targetPreviewSectionIsActive() {
    const section = root.querySelector(".fso-target-section");
    if (!section || section.classList.contains("fso-section-collapsed")) return false;
    if (!state.appEnabled || toolbar?.classList.contains("fso-hidden")) return false;
    const style = getComputedStyle(section);
    return style.display !== "none" && style.visibility !== "hidden" && Number.parseFloat(style.opacity || "1") > 0.02;
  }

  function paintPreviewContain(canvas, source) {
    if (!canvas || !source) return false;
    const ctx = canvas.getContext("2d");
    const sw = source.videoWidth || source.naturalWidth || source.width || 0;
    const sh = source.videoHeight || source.naturalHeight || source.height || 0;
    if (!sw || !sh) return false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#080a0f";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / sw, canvas.height / sh);
    const dw = sw * scale, dh = sh * scale;
    ctx.drawImage(source, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    return true;
  }

  function clearTargetPreview() {
    const canvas = $("#fso-target-preview");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function resolvedCineScanPreviewMode(media = state.selectedMedia, requested = "auto") {
    if (requested && requested !== "auto") return requested;
    if (media instanceof HTMLVideoElement && isMaxSite()) return "rawtab";
    return "video";
  }

  async function captureCineScanPreviewFrame({ mode = "auto", media = state.selectedMedia, width = 240, height = 135 } = {}) {
    if (!media || !["VIDEO", "IMG", "CANVAS"].includes(media.tagName)) return null;
    const resolved = resolvedCineScanPreviewMode(media, mode);
    const out = document.createElement("canvas");
    out.width = Math.max(2, Math.round(width));
    out.height = Math.max(2, Math.round(height));

    // Direct video/image/canvas is the preferred preview path on normal sites.
    if (resolved === "video" || !(media instanceof HTMLVideoElement)) {
      try {
        if (paintPreviewContain(out, media)) return out;
      } catch (_) {}
    }

    // Clean-tab remains available to GIF Maker when explicitly requested.
    if (resolved === "cleantab") {
      try {
        const dataUrl = await captureFrameDataUrl("clean");
        if (!dataUrl) return null;
        const img = await loadImage(dataUrl);
        paintPreviewContain(out, img);
        return out;
      } catch (_) { return null; }
    }

    // Rendered-tab preview: same path used by GIF Maker on Max/HBO Max.
    try {
      const rect = media.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return null;
      const res = await captureVisible();
      if (!res?.ok || !res.dataUrl) return null;
      const img = await loadImage(res.dataUrl);
      const scaleX = img.naturalWidth / Math.max(1, innerWidth);
      const scaleY = img.naturalHeight / Math.max(1, innerHeight);
      const sx = Math.max(0, Math.min(img.naturalWidth - 1, Math.round(rect.left * scaleX)));
      const sy = Math.max(0, Math.min(img.naturalHeight - 1, Math.round(rect.top * scaleY)));
      const sw = Math.max(2, Math.min(img.naturalWidth - sx, Math.round(rect.width * scaleX)));
      const sh = Math.max(2, Math.min(img.naturalHeight - sy, Math.round(rect.height * scaleY)));
      const crop = document.createElement("canvas");
      crop.width = sw;
      crop.height = sh;
      crop.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      paintPreviewContain(out, crop);
      return out;
    } catch (_) {
      return null;
    }
  }

  function updateTargetPreview(r, { force = false } = {}) {
    const canvas = $("#fso-target-preview");
    if (!canvas) return;
    if (!targetPreviewSectionIsActive()) {
      targetPreviewGeneration += 1;
      clearTargetPreview();
      return;
    }
    const el = state.selectedMedia;
    if (!r || !el || !["VIDEO", "IMG", "CANVAS"].includes(el.tagName)) {
      clearTargetPreview();
      return;
    }

    const mode = resolvedCineScanPreviewMode(el, "auto");
    if (mode === "video") {
      try { paintPreviewContain(canvas, el); } catch (_) { clearTargetPreview(); }
      return;
    }

    const now = performance.now();
    if (targetPreviewCaptureBusy || (!force && now - targetPreviewLastCaptureAt < 620)) return;
    targetPreviewLastCaptureAt = now;
    targetPreviewCaptureBusy = true;
    const generation = targetPreviewGeneration;
    captureCineScanPreviewFrame({ mode, media: el, width: canvas.width, height: canvas.height })
      .then(frame => {
        if (!frame || generation !== targetPreviewGeneration || !targetPreviewSectionIsActive()) return;
        paintPreviewContain(canvas, frame);
      })
      .finally(() => { targetPreviewCaptureBusy = false; });
  }

  function optionText(select) {
    return select?.selectedOptions?.[0]?.textContent?.trim() || "";
  }

  function syncPrimaryStatusMarkers() {
    root.querySelector(".fso-false-section")?.classList.toggle("fso-has-active", Boolean(state.falseColorOn));
    root.querySelector(".fso-matte-section")?.classList.toggle("fso-has-active", state.matte !== "none");
    syncSectionQuickToggles();
  }

  function updateSectionSummaries() {
    const overlaySummary = $("#fso-overlay-summary");
    if (overlaySummary) overlaySummary.textContent = `${optionText(overlaySelect)} · ${state.overlayOn ? "On" : "Off"}`;
    const matteSummary = $("#fso-matte-summary");
    if (matteSummary) {
      if (state.matte === "none") matteSummary.textContent = "None";
      else {
        const ratio = Number.parseFloat(state.matte);
        const ratioText = Number.isFinite(ratio) ? `${ratio.toFixed(2).replace(/\.00$/, "")}:1` : "Custom";
        const details = [];
        if (state.matteDim > 0) details.push(`${Math.round(state.matteDim)}% dim`);
        if (!state.matteEdges) details.push("no edges");
        matteSummary.textContent = `${ratioText}${details.length ? ` · ${details.join(" · ")}` : ""}`;
      }
    }
    const colorSummary = $("#fso-color-summary");
    if (colorSummary) {
      const parts = [];
      if (state.colorWeightOn) parts.push("Weighted");
      if (state.colorClippingOn) parts.push("Clipping on");
      colorSummary.textContent = parts.length ? parts.join(" · ") : "Off";
    }
    syncSectionQuickToggles();
  }

  function updateStatus() {
    const status = $("#fso-status");
    const targetSummary = $("#fso-target-summary");
    const r = getTargetRect();
    if (!r) {
      status.textContent = "No media selected";
      if (targetSummary) targetSummary.textContent = "No target";
      updateTargetPreview(null);
      updateSectionSummaries();
      return;
    }
    const multiCount = getConnectedMultiTargets().length;
    const tag = r.manual ? "manual" : (state.selectedMedia?.tagName?.toLowerCase?.() || String(r.source || "media"));
    const rw = Number(r.w);
    const rh = Number(r.h);
    const hasSize = Number.isFinite(rw) && Number.isFinite(rh) && rw > 0 && rh > 0;
    if (multiCount > 1) {
      status.textContent = `${multiCount} image targets • False Color applies to all`;
      if (targetSummary) targetSummary.textContent = `${multiCount} targets`;
    } else if (hasSize) {
      status.textContent = `${tag} / ${r.source || "media"} • ${Math.round(rw)}×${Math.round(rh)} • ${(rw / rh).toFixed(2)}:1`;
      if (targetSummary) targetSummary.textContent = `${tag} · ${Math.round(rw)}×${Math.round(rh)}`;
    } else {
      status.textContent = `${tag} / ${r.source || "media"}`;
      if (targetSummary) targetSummary.textContent = tag;
    }
    updateTargetPreview(r);
    updateSectionSummaries();
  }

  function fit(el, r) {
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  }

  function resizeCanvas(canvas, r) {
    const dpr = devicePixelRatio || 1;
    fit(canvas, r);
    canvas.width = Math.round(r.w * dpr);
    canvas.height = Math.round(r.h * dpr);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function canUseDirectFalseColor() {
    if (!state.falseColorOn || state.directFalseColorSuspended || state.manualRect) return false;
    return getDirectFalseColorTargets().length > 0;
  }

  function ensureDirectFalseColorSvg() {
    if (state.directFalseColorSvg?.isConnected && state.directFalseColorFilter) return;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.id = "fso-direct-false-color-svg";
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;left:-9999px;top:-9999px;";

    const defs = document.createElementNS(svgNS, "defs");
    const filter = document.createElementNS(svgNS, "filter");
    filter.id = "fso-direct-false-color-filter";
    filter.setAttribute("x", "0");
    filter.setAttribute("y", "0");
    filter.setAttribute("width", "100%");
    filter.setAttribute("height", "100%");
    filter.setAttribute("color-interpolation-filters", "sRGB");

    const luma = document.createElementNS(svgNS, "feColorMatrix");
    luma.setAttribute("in", "SourceGraphic");
    luma.setAttribute("type", "matrix");
    luma.setAttribute("values", [
      "0.2126 0.7152 0.0722 0 0",
      "0.2126 0.7152 0.0722 0 0",
      "0.2126 0.7152 0.0722 0 0",
      "0 0 0 1 0"
    ].join(" "));
    luma.setAttribute("result", "fsoLuma");

    const transfer = document.createElementNS(svgNS, "feComponentTransfer");
    transfer.setAttribute("in", "fsoLuma");
    transfer.setAttribute("result", "fsoMapped");
    ["R", "G", "B"].forEach(channel => {
      const fn = document.createElementNS(svgNS, `feFunc${channel}`);
      fn.setAttribute("type", "table");
      fn.dataset.fsoChannel = channel;
      transfer.appendChild(fn);
    });
    const alpha = document.createElementNS(svgNS, "feFuncA");
    alpha.setAttribute("type", "identity");
    transfer.appendChild(alpha);

    const mix = document.createElementNS(svgNS, "feComposite");
    mix.setAttribute("in", "fsoMapped");
    mix.setAttribute("in2", "SourceGraphic");
    mix.setAttribute("operator", "arithmetic");
    mix.setAttribute("k1", "0");
    mix.setAttribute("k2", String(state.falseColorOpacity));
    mix.setAttribute("k3", String(1 - state.falseColorOpacity));
    mix.setAttribute("k4", "0");

    filter.append(luma, transfer, mix);
    defs.appendChild(filter);
    svg.appendChild(defs);
    root.appendChild(svg);
    state.directFalseColorSvg = svg;
    state.directFalseColorFilter = filter;
    state.directFalseColorModeKey = "";
  }

  function updateDirectFalseColorDefinition(force = false) {
    ensureDirectFalseColorSvg();
    const modeKey = `${state.falseColorMode}:${state.falseColorOpacity}`;
    if (!force && state.directFalseColorModeKey === modeKey) return;

    const channels = { R: [], G: [], B: [] };
    // 101 samples preserve the current 0–100 IRE mapping while the SVG filter
    // interpolates smoothly between them in the browser compositor.
    for (let ire = 0; ire <= 100; ire++) {
      const [r, g, b] = falseColorForMode(ire);
      channels.R.push((r / 255).toFixed(5));
      channels.G.push((g / 255).toFixed(5));
      channels.B.push((b / 255).toFixed(5));
    }
    state.directFalseColorFilter.querySelectorAll("[data-fso-channel]").forEach(fn => {
      fn.setAttribute("tableValues", channels[fn.dataset.fsoChannel].join(" "));
    });
    const mix = state.directFalseColorFilter.querySelector("feComposite");
    if (mix) {
      mix.setAttribute("k2", String(state.falseColorOpacity));
      mix.setAttribute("k3", String(1 - state.falseColorOpacity));
    }
    state.directFalseColorModeKey = modeKey;
  }

  function rememberDirectFalseColorStyle(el) {
    if (!el || state.directFalseColorOriginalStyles.has(el)) return;
    const computedFilter = getComputedStyle(el).filter;
    state.directFalseColorOriginalStyles.set(el, {
      filter: el.style.getPropertyValue("filter"),
      filterPriority: el.style.getPropertyPriority("filter"),
      webkitFilter: el.style.getPropertyValue("-webkit-filter"),
      webkitFilterPriority: el.style.getPropertyPriority("-webkit-filter"),
      computedFilter: computedFilter && computedFilter !== "none" ? computedFilter : ""
    });
  }

  function restoreDirectFalseColorFrom(el) {
    if (!el) return;
    const original = state.directFalseColorOriginalStyles.get(el);
    if (original) {
      if (original.filter) el.style.setProperty("filter", original.filter, original.filterPriority || "");
      else el.style.removeProperty("filter");
      if (original.webkitFilter) el.style.setProperty("-webkit-filter", original.webkitFilter, original.webkitFilterPriority || "");
      else el.style.removeProperty("-webkit-filter");
      state.directFalseColorOriginalStyles.delete(el);
    }
    state.directFalseColorTargets.delete(el);
    if (state.directFalseColorTarget === el) state.directFalseColorTarget = null;
  }

  function restoreDirectFalseColor() {
    for (const el of Array.from(state.directFalseColorTargets)) restoreDirectFalseColorFrom(el);
    restoreDirectFalseColorFrom(state.directFalseColorTarget);
    state.directFalseColorTargets.clear();
    state.directFalseColorTarget = null;
  }

  function getDirectFalseColorTargets() {
    const multi = getConnectedMultiTargets();
    if (multi.length) return multi;
    const el = state.selectedMedia;
    if (el && document.contains(el) && (el.tagName === "VIDEO" || el.tagName === "IMG")) return [el];
    return [];
  }

  function applyDirectFalseColor() {
    if (!state.falseColorOn || state.directFalseColorSuspended || state.manualRect) {
      restoreDirectFalseColor();
      return false;
    }
    const targets = getDirectFalseColorTargets();
    if (!targets.length) {
      restoreDirectFalseColor();
      return false;
    }

    const desired = new Set(targets);
    for (const old of Array.from(state.directFalseColorTargets)) {
      if (!desired.has(old)) restoreDirectFalseColorFrom(old);
    }
    updateDirectFalseColorDefinition();
    const directUrl = 'url("#fso-direct-false-color-filter")';
    for (const el of targets) {
      rememberDirectFalseColorStyle(el);
      const original = state.directFalseColorOriginalStyles.get(el);
      const base = original?.filter || original?.computedFilter || "";
      const value = base && !base.includes("fso-direct-false-color-filter") ? `${base} ${directUrl}` : directUrl;
      el.style.setProperty("filter", value, "important");
      el.style.setProperty("-webkit-filter", value, "important");
      state.directFalseColorTargets.add(el);
    }
    state.directFalseColorTarget = targets[0] || null;
    falseCanvas.style.display = "none";
    return true;
  }

  async function withDirectFalseColorSuspended(fn) {
    const wasSuspended = state.directFalseColorSuspended;
    state.directFalseColorSuspended = true;
    restoreDirectFalseColor();
    try {
      await nextFrame();
      return await fn();
    } finally {
      state.directFalseColorSuspended = wasSuspended;
      if (!wasSuspended && state.falseColorOn) {
        applyDirectFalseColor();
        scheduleDraw();
      }
    }
  }

  function draw() {
    ensureRootHost();
    if (!state.appEnabled) {
      restoreDirectFalseColor();
      [overlayCanvas, falseCanvas, matteLayer, targetRing, ireLegend, colorWeightBar].forEach(el => el.style.display = "none");
      hideMultiTargetRings();
      return;
    }
    if (isImageBankOpen()) {
      // The Bank becomes the active study surface. Never leave the streaming
      // target outline or study effects visible behind it.
      restoreDirectFalseColor();
      [overlayCanvas, falseCanvas, matteLayer, targetRing, ireLegend, colorWeightBar].forEach(el => el.style.display = "none");
      hideMultiTargetRings();
      syncImageBankStudyTools();
      return;
    }
    const r = getTargetRect();
    updateStatus();
    if (!r) {
      if (state.falseColorOn && getConnectedMultiTargets().length) applyDirectFalseColor();
      else restoreDirectFalseColor();
      [overlayCanvas, falseCanvas, matteLayer, targetRing, ireLegend, colorWeightBar].forEach(el => el.style.display = "none");
      syncMultiTargetRings();
      return;
    }

    [overlayCanvas, matteLayer].forEach(el => el.style.display = "block");
    const hasMultiTargets = getConnectedMultiTargets().length > 0;
    const fullscreenActive = Boolean(document.fullscreenElement);
    targetRing.style.display = (hasMultiTargets || fullscreenActive) ? "none" : "block";
    if (!hasMultiTargets && !fullscreenActive) fit(targetRing, r);
    syncMultiTargetRings();
    drawMatte(r);
    drawOverlay(r);
    if (state.falseColorOn) {
      const directApplied = applyDirectFalseColor();
      if (!directApplied) {
        // Manual boxes, canvas targets, and background images keep the older
        // single-layer fallback. Normal videos and images use the compositor filter.
        drawFalseColorPersistent(r, isVideoSelected());
      }
      drawIreLegend(r);
    } else {
      restoreDirectFalseColor();
      falseCanvas.style.display = "none";
      ireLegend.style.display = "none";
    }
    if (state.colorWeightOn) {
      if (!isVideoSelected()) drawColorWeightBar(r);
      else colorWeightBar.style.display = colorWeightBar.style.display || "flex";
    } else colorWeightBar.style.display = "none";
    if (state.chainOpen) positionChainPanel(r);
  }

  function drawOverlay(r) {
    const ctx = resizeCanvas(overlayCanvas, r);
    ctx.clearRect(0, 0, r.w, r.h);
    if (!state.overlayOn) return;
    ctx.globalAlpha = state.lineOpacity;
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = state.lineWidth;
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 2;

    const drawMap = {
      thirds: () => drawThirds(ctx, r.w, r.h),
      center: () => drawCenter(ctx, r.w, r.h),
      diagonals: () => drawDiagonals(ctx, r.w, r.h),
      custom: () => drawCustomOverlay(ctx, r.w, r.h),
      safe: () => drawSafe(ctx, r.w, r.h),
      grid: () => drawGrid(ctx, r.w, r.h, 4, 4),
      all: () => { drawThirds(ctx, r.w, r.h); drawCenter(ctx, r.w, r.h); drawDiagonals(ctx, r.w, r.h); drawSafe(ctx, r.w, r.h); }
    };
    drawMap[state.overlay]?.();
  }

  function line(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function rect(ctx, x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.stroke(); }
  function drawThirds(ctx, w, h) { line(ctx, w/3, 0, w/3, h); line(ctx, 2*w/3, 0, 2*w/3, h); line(ctx, 0, h/3, w, h/3); line(ctx, 0, 2*h/3, w, 2*h/3); }
  function drawCenter(ctx, w, h) { line(ctx, w/2, 0, w/2, h); line(ctx, 0, h/2, w, h/2); }
  function drawDiagonals(ctx, w, h) { line(ctx, 0, 0, w, h); line(ctx, w, 0, 0, h); }
  function drawGolden(ctx, w, h) { const a = 0.382; line(ctx, w*a, 0, w*a, h); line(ctx, w*(1-a), 0, w*(1-a), h); line(ctx, 0, h*a, w, h*a); line(ctx, 0, h*(1-a), w, h*(1-a)); }
  function drawSafe(ctx, w, h) { rect(ctx, w*0.05, h*0.05, w*0.90, h*0.90); rect(ctx, w*0.10, h*0.10, w*0.80, h*0.80); }
  function drawGrid(ctx, w, h, cols, rows) { for (let i=1;i<cols;i++) line(ctx, w*i/cols, 0, w*i/cols, h); for (let i=1;i<rows;i++) line(ctx, 0, h*i/rows, w, h*i/rows); }
  function drawSpiral(ctx, w, h) {
    // Logarithmic golden spiral: radius grows by φ every quarter turn.
    const phi = (1 + Math.sqrt(5)) / 2;
    const cx = w * 0.382;
    const cy = h * 0.618;
    const maxR = Math.hypot(Math.max(cx, w-cx), Math.max(cy, h-cy)) * 0.96;
    const startTheta = -8.5 * Math.PI;
    ctx.beginPath();
    for (let i = 0; i <= 520; i++) {
      const theta = startTheta * (1 - i / 520);
      const radius = maxR * Math.pow(phi, (2 * theta) / Math.PI);
      const x = cx + Math.cos(theta) * radius;
      const y = cy + Math.sin(theta) * radius;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function drawCustomOverlay(ctx, w, h) {
    const image = state.customOverlayImage;
    if (!image?.naturalWidth || !image?.naturalHeight) return;
    const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const dw = image.naturalWidth * scale;
    const dh = image.naturalHeight * scale;
    ctx.save();
    ctx.globalAlpha = state.lineOpacity;
    ctx.shadowBlur = 0;
    ctx.drawImage(image, (w-dw)/2, (h-dh)/2, dw, dh);
    ctx.restore();
  }

  function drawMatte(r) {
    matteLayer.innerHTML = "";
    matteLayer.style.display = "block";
    matteLayer.style.left = "0";
    matteLayer.style.top = "0";
    matteLayer.style.width = `${innerWidth}px`;
    matteLayer.style.height = `${innerHeight}px`;
    if (state.matte === "none") return;

    const aspect = parseFloat(state.matte);
    if (!aspect || aspect <= 0) return;

    let matteW = r.w;
    let matteH = r.w / aspect;
    if (matteH > r.h) { matteH = r.h; matteW = r.h * aspect; }
    const mx = r.x + (r.w - matteW) / 2;
    const my = r.y + (r.h - matteH) / 2;

    const shadeAlpha = Math.max(0, Math.min(1, state.matteDim / 100));
    const shade = `rgba(0,0,0,${shadeAlpha})`;
    const pieces = [
      [r.x, r.y, r.w, my - r.y],
      [r.x, my + matteH, r.w, r.y + r.h - (my + matteH)],
      [r.x, my, mx - r.x, matteH],
      [mx + matteW, my, r.x + r.w - (mx + matteW), matteH]
    ];
    pieces.forEach(([x,y,w,h]) => {
      if (w <= 0 || h <= 0) return;
      const d = document.createElement("div");
      d.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${shade};border:0;`;
      matteLayer.appendChild(d);
    });

    if (state.matteEdges) {
      const frame = document.createElement("div");
      frame.style.cssText = `position:fixed;left:${mx}px;top:${my}px;width:${matteW}px;height:${matteH}px;border:1.5px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.55);`;
      matteLayer.appendChild(frame);
    }
  }

  async function captureVisible() {
    return await chrome.runtime.sendMessage({ type: "FSO_CAPTURE_VISIBLE_TAB" });
  }

  function getPrimaryVideo() {
    if (state.selectedMedia?.tagName === "VIDEO" && document.contains(state.selectedMedia)) return state.selectedMedia;
    const videos = [...document.querySelectorAll("video")].filter(v => {
      const r = v.getBoundingClientRect();
      return v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0 && r.width > 40 && r.height > 40;
    });
    videos.sort((a, b) => {
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return (br.width * br.height) - (ar.width * ar.height);
    });
    return videos[0] || null;
  }

  function canvasHasUsablePixels(canvas) {
    try {
      if (!canvas || canvas.width < 2 || canvas.height < 2) return false;
      const sample = document.createElement("canvas");
      sample.width = 120;
      sample.height = Math.max(68, Math.round(sample.width * canvas.height / canvas.width));
      const ctx = sample.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
      const data = ctx.getImageData(0, 0, sample.width, sample.height).data;
      let lit = 0;
      let checked = 0;
      for (let i = 0; i < data.length; i += 16) {
        checked++;
        if (data[i] + data[i + 1] + data[i + 2] > 8) lit++;
        if (lit > 12) return true;
      }
      return lit / Math.max(1, checked) > 0.01;
    } catch (_err) {
      return false;
    }
  }

  async function captureDirectVideoCanvasClean() {
    if (state.manualRect) return null;
    const video = getPrimaryVideo();
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvasHasUsablePixels(canvas) ? canvas : null;
    } catch (_err) {
      return null;
    }
  }

  function getCaptureSiteClass() {
    const h = location.hostname.replace(/^www\./, "").toLowerCase();
    if (/(^|\.)youtube\.com$|(^|\.)youtube-nocookie\.com$/.test(h)) return "fso-site-youtube";
    if (/(^|\.)netflix\.com$/.test(h)) return "fso-site-netflix";
    if (/(^|\.)max\.com$|(^|\.)hbomax\.com$/.test(h)) return "fso-site-max";
    if (h.includes("amazon") || h.includes("primevideo")) return "fso-site-amazon";
    if (/(^|\.)hulu\.com$/.test(h)) return "fso-site-hulu";
    if (/(^|\.)disneyplus\.com$/.test(h)) return "fso-site-disney";
    if (/(^|\.)vimeo\.com$/.test(h)) return "fso-site-vimeo";
    if (/(^|\.)tv\.apple\.com$/.test(h)) return "fso-site-apple";
    return "fso-site-generic";
  }

  async function withNativePlayerCleanMode(fn) {
    const video = getPrimaryVideo();
    const siteClass = getCaptureSiteClass();
    const body = document.body || document.documentElement;
    const added = ["fso-capture-mode", siteClass];
    try {
      added.forEach(c => body.classList.add(c));
      if (video) video.classList.add("fso-capture-video");
      await nextFrame();
      await nextFrame();
      return await fn();
    } finally {
      if (video) video.classList.remove("fso-capture-video");
      added.forEach(c => body.classList.remove(c));
    }
  }

  function snapshotDisplays(elements) {
    const map = new Map();
    elements.forEach(el => { if (el) map.set(el, el.style.display); });
    return map;
  }

  function restoreDisplays(map) {
    map.forEach((display, el) => { if (el) el.style.display = display; });
  }

  async function captureVisibleClean(mode = "clean") {
    // Single-frame capture manager. This keeps screenshots and Image Chaining from
    // accidentally capturing CineScan UI/dock/analysis chrome.
    // mode "overlay" keeps composition/false-color/matte layers, but still hides UI controls.
    const showStudyOverlay = mode === "overlay";
    const captureEls = [
      toolbar, settingsPanel, chainPanel, favDock, pill, targetRing, ireLegend, colorWeightBar,
      overlayCanvas, falseCanvas, matteLayer
    ];
    const prev = snapshotDisplays(captureEls);

    // Always hide UI chrome and transient analysis panels.
    [toolbar, settingsPanel, chainPanel, favDock, pill, targetRing, ireLegend, colorWeightBar].forEach(el => { if (el) el.style.display = "none"; });

    // Only include the visual study overlay when the user explicitly asked for overlay capture.
    if (showStudyOverlay) {
      if (overlayCanvas) overlayCanvas.style.display = state.overlayOn ? "block" : "none";
      if (matteLayer) matteLayer.style.display = state.matte !== "none" ? "block" : "none";
      if (falseCanvas) falseCanvas.style.display = state.falseColorOn ? "block" : "none";
    } else {
      [overlayCanvas, falseCanvas, matteLayer].forEach(el => { if (el) el.style.display = "none"; });
    }

    if (screenshotDebug.traceDepth) screenshotDebugLog("capture-setup", { mode, requestedLayers: {
      falseColor: Boolean(state.falseColorOn), overlays: Boolean(state.overlayOn),
      matte: String(state.matte || "none") !== "none"
    }, state: screenshotDebugSnapshot() });
    const performCapture = async () => await withNativePlayerCleanMode(async () => {
      await nextFrame();
      await nextFrame();
      if (screenshotDebug.traceDepth) screenshotDebugLog("capture-before-tab-snapshot", { mode, state: screenshotDebugSnapshot() });
      const response = await captureVisible();
      if (screenshotDebug.traceDepth) screenshotDebugLog(response?.ok ? "tab-capture-complete" : "tab-capture-failed", {
        mode, ok: Boolean(response?.ok), error: response?.ok ? undefined : screenshotDebugSafeError(response?.error),
        bytes: response?.dataUrl ? estimateDataUrlBytes(response.dataUrl) : 0
      });
      return response;
    });

    try {
      // Direct false color lives on the media element rather than falseCanvas.
      // Remove it only for a clean capture; processed captures keep it visible.
      return showStudyOverlay ? await performCapture() : await withDirectFalseColorSuspended(performCapture);
    } finally {
      restoreDisplays(prev);
      scheduleDraw();
    }
  }

  function isMaxSite() {
    return /(^|\.)max\.com$|(^|\.)hbomax\.com$/.test(location.hostname.replace(/^www\./, ""));
  }

  async function drawFalseColorPersistent(r, force = false) {
    const key = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)},${state.videoFitMode},${state.ignoreBlackBarsBeta},${state.falseColorMode},${r.manual ? "manual" : "auto"}`;
    falseCanvas.style.display = "block";

    // Do not constantly re-capture on every layout draw. That was causing visible flicker.
    // We redraw only when the target changes, when forced, or on the controlled video refresh timer.
    if (!force && state.falseColorLastKey === key && falseCanvas.width > 1 && falseCanvas.height > 1) {
      fit(falseCanvas, r);
      return;
    }
    state.falseColorLastKey = key;

    const directOk = drawFalseColorDirect(r);
    if (directOk) return;
    if (state.falseColorCaptureBusy) return;
    state.falseColorCaptureBusy = true;
    try { await drawFalseColorFromCaptureOnce(r); }
    finally { state.falseColorCaptureBusy = false; }
  }

  function drawFalseColorDirect(r) {
    const el = state.selectedMedia;
    if (!el || !["VIDEO", "IMG", "CANVAS"].includes(el.tagName)) return false;
    try {
      fit(falseCanvas, r);
      falseCanvas.width = Math.max(1, Math.round(r.w));
      falseCanvas.height = Math.max(1, Math.round(r.h));
      const ctx = falseCanvas.getContext("2d", { willReadFrequently: true });
      ctx.clearRect(0, 0, falseCanvas.width, falseCanvas.height);

      const crop = getSourceCropForTarget(el, r);
      if (!crop) return false;
      ctx.drawImage(el, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, falseCanvas.width, falseCanvas.height);
      applyFalseColorToCanvas(ctx, falseCanvas.width, falseCanvas.height);
      return true;
    } catch (_err) {
      return false;
    }
  }

  function getSourceCropForTarget(el, r) {
    const tag = el.tagName;
    if (tag === "VIDEO") {
      const vw = el.videoWidth || 0, vh = el.videoHeight || 0;
      if (!vw || !vh) return null;
      const target = getTargetRectForElement(el, false)?.rect;
      if (!target) return { sx: 0, sy: 0, sw: vw, sh: vh };
      const ix1 = Math.max(r.x, target.x);
      const iy1 = Math.max(r.y, target.y);
      const ix2 = Math.min(r.x + r.w, target.x + target.w);
      const iy2 = Math.min(r.y + r.h, target.y + target.h);
      if (ix2 <= ix1 || iy2 <= iy1) return null;
      return {
        sx: ((ix1 - target.x) / target.w) * vw,
        sy: ((iy1 - target.y) / target.h) * vh,
        sw: ((ix2 - ix1) / target.w) * vw,
        sh: ((iy2 - iy1) / target.h) * vh
      };
    }
    if (tag === "IMG") {
      const nw = el.naturalWidth || el.width || 0, nh = el.naturalHeight || el.height || 0;
      if (!nw || !nh) return null;
      const target = getTargetRectForElement(el, false)?.rect || rectFromDom(el.getBoundingClientRect());
      const ix1 = Math.max(r.x, target.x);
      const iy1 = Math.max(r.y, target.y);
      const ix2 = Math.min(r.x + r.w, target.x + target.w);
      const iy2 = Math.min(r.y + r.h, target.y + target.h);
      if (ix2 <= ix1 || iy2 <= iy1) return null;
      return {
        sx: ((ix1 - target.x) / target.w) * nw,
        sy: ((iy1 - target.y) / target.h) * nh,
        sw: ((ix2 - ix1) / target.w) * nw,
        sh: ((iy2 - iy1) / target.h) * nh
      };
    }
    return { sx: 0, sy: 0, sw: el.width, sh: el.height };
  }

  async function drawFalseColorFromCaptureOnce(r) {
    // Fallback for sites that block direct canvas sampling. Capture once and keep the layer on.
    const res = await captureVisible();
    falseCanvas.style.display = "block";
    if (!res?.ok) return;
    const img = await loadImage(res.dataUrl);
    fit(falseCanvas, r);
    falseCanvas.width = Math.max(1, Math.round(r.w));
    falseCanvas.height = Math.max(1, Math.round(r.h));
    const ctx = falseCanvas.getContext("2d", { willReadFrequently: true });
    const scaleX = img.width / innerWidth;
    const scaleY = img.height / innerHeight;
    ctx.clearRect(0, 0, falseCanvas.width, falseCanvas.height);
    ctx.drawImage(img, r.x * scaleX, r.y * scaleY, r.w * scaleX, r.h * scaleY, 0, 0, falseCanvas.width, falseCanvas.height);
    applyFalseColorToCanvas(ctx, falseCanvas.width, falseCanvas.height);
  }

  function applyFalseColorToCanvas(ctx, w, h) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    let sum = 0;
    let maxLum = 0;
    const pixels = Math.max(1, d.length / 4);
    for (let i = 0; i < d.length; i += 4) {
      const lum255 = (0.2126 * d[i] + 0.7152 * d[i+1] + 0.0722 * d[i+2]);
      sum += lum255;
      if (lum255 > maxLum) maxLum = lum255;
      const lum = lum255 / 255;
      const ire = Math.max(0, Math.min(100, lum * 100));
      const c = falseColorForMode(ire);
      d[i] = c[0]; d[i+1] = c[1]; d[i+2] = c[2]; d[i+3] = Math.round(255 * state.falseColorOpacity);
    }
    ctx.putImageData(imageData, 0, 0);
    return { avg: sum / pixels, max: maxLum };
  }

  const spectrumStops = [
    [0, 110, 0, 150],
    [7, 55, 0, 190],
    [15, 0, 0, 220],
    [25, 0, 125, 255],
    [35, 0, 220, 255],
    [45, 0, 210, 70],
    [55, 130, 220, 70],
    [65, 245, 225, 0],
    [75, 255, 165, 0],
    [85, 255, 75, 0],
    [95, 255, 0, 0],
    [100, 255, 255, 255]
  ];

  const flandersStops = [
    // Flanders-style display-referred false color profile.
    // Built as a practical FSI-inspired map: underexposure in purple/blue,
    // shadows in cyan/green, mid/skin around green/gray/pink, highlights yellow/red, clipping white.
    [0, 45, 0, 80],
    [5, 75, 0, 140],
    [10, 0, 0, 180],
    [20, 0, 80, 255],
    [30, 0, 190, 255],
    [40, 0, 210, 90],
    [50, 120, 120, 120],
    [55, 0, 210, 90],
    [60, 170, 170, 170],
    [65, 255, 150, 185],
    [70, 245, 210, 0],
    [80, 255, 135, 0],
    [90, 255, 0, 0],
    [100, 255, 255, 255]
  ];

  function falseColorSpectrum(ire) {
    // Smooth full-spectrum display-referred IRE map.
    ire = Math.max(0, Math.min(100, ire));
    for (let i = 0; i < spectrumStops.length - 1; i++) {
      const a = spectrumStops[i];
      const b = spectrumStops[i + 1];
      if (ire >= a[0] && ire <= b[0]) {
        const t = (ire - a[0]) / Math.max(1e-6, b[0] - a[0]);
        return [
          Math.round(a[1] + (b[1] - a[1]) * t),
          Math.round(a[2] + (b[2] - a[2]) * t),
          Math.round(a[3] + (b[3] - a[3]) * t)
        ];
      }
    }
    const last = spectrumStops[spectrumStops.length - 1];
    return [last[1], last[2], last[3]];
  }

  function falseColorFromStops(ire, stops) {
    ire = Math.max(0, Math.min(100, ire));
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (ire >= a[0] && ire <= b[0]) {
        const t = (ire - a[0]) / Math.max(1e-6, b[0] - a[0]);
        return [
          Math.round(a[1] + (b[1] - a[1]) * t),
          Math.round(a[2] + (b[2] - a[2]) * t),
          Math.round(a[3] + (b[3] - a[3]) * t)
        ];
      }
    }
    const last = stops[stops.length - 1];
    return [last[1], last[2], last[3]];
  }

  function falseColorFlanders(ire) {
    return falseColorFromStops(ire, flandersStops);
  }

  const flandersXReferenceStops = [
    // Flanders X Reference built from the supplied vertical IRE scale image.
    // 0 IRE starts near black, climbs through blue/cyan/green/yellow/orange, then white at highlight clip.
    [0, 0, 1, 2],
    [5, 0, 0, 1],
    [10, 0, 85, 192],
    [15, 0, 133, 225],
    [20, 0, 197, 255],
    [25, 0, 211, 244],
    [30, 0, 202, 192],
    [35, 0, 181, 140],
    [40, 0, 165, 96],
    [45, 0, 156, 64],
    [50, 17, 165, 39],
    [55, 59, 180, 22],
    [60, 118, 205, 8],
    [65, 177, 227, 0],
    [70, 230, 235, 0],
    [75, 255, 234, 0],
    [80, 255, 202, 0],
    [85, 255, 154, 0],
    [90, 255, 102, 0],
    [95, 255, 255, 255],
    [100, 254, 246, 217]
  ];

  function falseColorFlandersXReference(ire) {
    return falseColorFromStops(ire, flandersXReferenceStops);
  }

  function falseColorForMode(ire) {
    if (state.falseColorMode === "flanders") return falseColorFlandersXReference(ire);
    if (state.falseColorMode === "flanders-x-reference") return falseColorFlandersXReference(ire);
    return falseColorSpectrum(ire);
  }

  function activeFalseColorStops() {
    if (state.falseColorMode === "flanders") return flandersXReferenceStops;
    if (state.falseColorMode === "flanders-x-reference") return flandersXReferenceStops;
    return spectrumStops;
  }

  function spectrumGradientCss() {
    const stops = activeFalseColorStops();
    return `linear-gradient(to top, ${stops.map(s => `rgb(${s[1]},${s[2]},${s[3]}) ${s[0]}%`).join(', ')})`;
  }

  function drawIreLegend(r) {
    if (!state.falseColorOn || !state.ireScaleOn) {
      ireLegend.style.display = "none";
      return;
    }
    const marks = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0];
    ireLegend.innerHTML = `
      <div class="fso-ire-title">IRE</div>
      <div class="fso-ire-gradient" style="background:${spectrumGradientCss()}"></div>
      <div class="fso-ire-marks">${marks.map(v => `<b style="top:${100-v}%">${v}</b>`).join("")}</div>
    `;
    ireLegend.style.display = "block";
    const rightX = r.x + r.w + 8;
    const leftX = r.x - 70;
    ireLegend.style.left = `${rightX + 62 < innerWidth ? rightX : Math.max(8, leftX)}px`;
    ireLegend.style.top = `${Math.max(8, r.y)}px`;
  }

  function updateSpectrumPreview() {
    const preview = $("#fso-spectrum-preview");
    if (preview) preview.style.background = spectrumGradientCss().replace("to top", "to right");
  }


  function toggleColorWeight() {
    state.colorWeightOn = !state.colorWeightOn;
    state.colorWeightLastKey = "";
    $("#fso-color-weight").textContent = state.colorWeightOn ? "Color Weight on" : "Color Weight off";
    $("#fso-color-weight").classList.toggle("fso-active", state.colorWeightOn);
    updateSectionSummaries();
    stopColorWeightLoop();
    if (state.colorWeightOn) {
      startColorWeightLoop();
      requestAnimationFrame(() => animatePanelConnection(toolbar?.querySelector(".fso-color-section"), colorWeightBar));
    }
    draw();
  }

  function toggleColorClipping() {
    state.colorClippingOn = !state.colorClippingOn;
    state.colorWeightLastKey = "";
    const btn = $("#fso-color-clipping");
    if (btn) {
      btn.textContent = state.colorClippingOn ? "Clip B/W on" : "Clip B/W off";
      btn.classList.toggle("fso-active", state.colorClippingOn);
    }
    updateSectionSummaries();
    draw();
  }

  function startColorWeightLoop() {
    stopColorWeightLoop();
    let stopped = false;
    let last = 0;
    state.colorWeightLoopStop = () => { stopped = true; if (state.maxColorTimer) clearInterval(state.maxColorTimer); state.maxColorTimer = null; };

    // HBO/Max visible-tab sampling path. Slow and separate to prevent jitter.
    if (isMaxSite()) {
      state.maxColorTimer = setInterval(() => {
        if (stopped || !state.colorWeightOn) return;
        const r = getTargetRect();
        if (r) drawColorWeightBarFromCaptureOnce(r);
      }, 1200);
      const r = getTargetRect();
      if (r) drawColorWeightBarFromCaptureOnce(r);
      return;
    }

    const tick = (now = performance.now()) => {
      if (stopped || !state.colorWeightOn) return;
      const r = getTargetRect();
      if (r && now - last > 180) {
        last = now;
        drawColorWeightBar(r, true);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function stopColorWeightLoop() {
    if (state.colorWeightLoopStop) state.colorWeightLoopStop();
    state.colorWeightLoopStop = null;
    if (state.maxColorTimer) clearInterval(state.maxColorTimer);
    state.maxColorTimer = null;
  }

  async function drawColorWeightBarFromCaptureOnce(r) {
    if (state.colorWeightCaptureBusy) return;
    state.colorWeightCaptureBusy = true;
    try {
      const barH = Math.min(42, Math.max(24, Math.round(r.h * 0.05)));
      colorWeightBar.style.display = "flex";
      if (!state.colorWeightManual) {
        colorWeightBar.style.left = "8px";
        const uiViewport = getUiViewport();
        colorWeightBar.style.top = `${Math.max(8, uiViewport.height - barH - 8)}px`;
        colorWeightBar.style.width = `${Math.max(180, uiViewport.width - 16)}px`;
        colorWeightBar.style.height = `${barH}px`;
        requestAnimationFrame(() => { placeDefaultFloatingPanels(); });
      }

      const res = await captureVisible();
      if (!res?.ok) { colorWeightBar.innerHTML = `<div style="width:100%;height:100%;background:rgba(0,0,0,.55)"></div>`; return; }
      const img = await loadImage(res.dataUrl);
      const sampleW = 180;
      const sampleH = Math.max(40, Math.round(sampleW * r.h / Math.max(1, r.w)));
      const sample = document.createElement("canvas");
      sample.width = sampleW;
      sample.height = sampleH;
      const ctx = sample.getContext("2d", { willReadFrequently: true });
      const scaleX = img.width / innerWidth;
      const scaleY = img.height / innerHeight;
      ctx.drawImage(img, r.x * scaleX, r.y * scaleY, r.w * scaleX, r.h * scaleY, 0, 0, sampleW, sampleH);
      const rawData = ctx.getImageData(0, 0, sampleW, sampleH).data;
      const data = trimBlackFrameEdges(rawData, sampleW, sampleH);
      const weights = quantizeColorWeights(data);
      weights.clip = detectClipPixels(data);
      if (weights && weights.length) renderColorWeightBlocks(weights);
      else colorWeightBar.innerHTML = `<div style="width:100%;height:100%;background:rgba(0,0,0,.55)"></div>`;
    } catch (_) {
      colorWeightBar.innerHTML = `<div style="width:100%;height:100%;background:rgba(0,0,0,.55)"></div>`;
    } finally {
      state.colorWeightCaptureBusy = false;
    }
  }

  function drawColorWeightBar(r, force = false) {
    const key = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)},${r.manual ? "manual" : "auto"},${state.selectedMedia?.tagName || "none"},${state.colorClippingOn ? "clip" : "noclip"}`;
    const barH = Math.min(42, Math.max(24, Math.round(r.h * 0.05)));
    colorWeightBar.style.display = "flex";
    if (!state.colorWeightManual) {
      colorWeightBar.style.left = "8px";
      const uiViewport = getUiViewport();
      colorWeightBar.style.top = `${Math.max(8, uiViewport.height - barH - 8)}px`;
      colorWeightBar.style.width = `${Math.max(180, uiViewport.width - 16)}px`;
      colorWeightBar.style.height = `${barH}px`;
      requestAnimationFrame(() => { placeDefaultFloatingPanels(); });
    }
    if (!force && state.colorWeightLastKey === key && colorWeightBar.childElementCount) return;
    state.colorWeightLastKey = key;

    const weights = getColorWeights(r);
    if (!weights || !weights.length) {
      colorWeightBar.innerHTML = `<div style="width:100%;height:100%;background:rgba(0,0,0,.55)"></div>`;
      return;
    }
    renderColorWeightBlocks(weights);
  }

  function renderColorWeightBlocks(weights) {
    colorWeightBar.innerHTML = "";
    const clip = weights.clip || { blackPct: 0, whitePct: 0 };
    const showBlack = state.colorClippingOn && clip.blackPct > 0.001;
    const showWhite = state.colorClippingOn && clip.whitePct > 0.001;

    const make = (cssText) => {
      const d = document.createElement("div");
      d.style.cssText = cssText;
      return d;
    };

    if (showBlack) {
      const markerW = Math.min(12, Math.max(4, clip.blackPct * 100));
      colorWeightBar.appendChild(make(`height:100%;flex:0 0 ${markerW}%;background:#000;`));
      colorWeightBar.appendChild(make('height:100%;flex:0 0 2px;background:#fff;'));
    }

    const palette = make('height:100%;flex:1 1 auto;display:flex;min-width:0;');
    weights.forEach(w => {
      palette.appendChild(make(`height:100%;width:${Math.max(0.75, w.pct * 100)}%;background:${w.color};flex:0 0 auto;`));
    });
    colorWeightBar.appendChild(palette);

    if (showWhite) {
      const markerW = Math.min(12, Math.max(4, clip.whitePct * 100));
      colorWeightBar.appendChild(make('height:100%;flex:0 0 2px;background:#000;'));
      colorWeightBar.appendChild(make(`height:100%;flex:0 0 ${markerW}%;background:#fff;`));
    }
  }

  function trimBlackFrameEdges(data, width, height) {
    // Remove only contiguous, nearly uniform black borders touching an edge.
    const maxTrimX = Math.floor(width * 0.16), maxTrimY = Math.floor(height * 0.16);
    const isBlack = (x, y) => {
      const i = (y * width + x) * 4;
      return data[i+3] > 20 && data[i] <= 10 && data[i+1] <= 10 && data[i+2] <= 10;
    };
    const rowBlack = y => { let b=0,n=0; for(let x=0;x<width;x+=2){n++; if(isBlack(x,y)) b++;} return n && b/n >= .94; };
    const colBlack = x => { let b=0,n=0; for(let y=0;y<height;y+=2){n++; if(isBlack(x,y)) b++;} return n && b/n >= .94; };
    let top=0,bottom=height-1,left=0,right=width-1;
    while(top<maxTrimY && rowBlack(top)) top++;
    while(height-1-bottom<maxTrimY && bottom>top && rowBlack(bottom)) bottom--;
    while(left<maxTrimX && colBlack(left)) left++;
    while(width-1-right<maxTrimX && right>left && colBlack(right)) right--;
    if(top===0 && bottom===height-1 && left===0 && right===width-1) return data;
    const out=new Uint8ClampedArray((right-left+1)*(bottom-top+1)*4); let p=0;
    for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++) { const i=(y*width+x)*4; out[p++]=data[i]; out[p++]=data[i+1]; out[p++]=data[i+2]; out[p++]=data[i+3]; }
    return out;
  }

  function detectClipPixels(data) {
    let total = 0, black = 0, white = 0;
    const step = 4 * 3;
    for (let i = 0; i < data.length; i += step) {
      const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
      if (a < 20) continue;
      total++;
      if (r <= 12 && g <= 12 && b <= 12) black++;
      if (r >= 243 && g >= 243 && b >= 243) white++;
    }
    return {
      blackPct: total ? black / total : 0,
      whitePct: total ? white / total : 0
    };
  }

  function getColorWeights(r) {
    const sample = document.createElement("canvas");
    const sampleW = 180;
    const sampleH = Math.max(40, Math.round(sampleW * r.h / Math.max(1, r.w)));
    sample.width = sampleW;
    sample.height = sampleH;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    try {
      const el = state.selectedMedia;
      const crop = el && ["VIDEO", "IMG", "CANVAS"].includes(el.tagName) ? getSourceCropForTarget(el, r) : null;
      if (el && crop) ctx.drawImage(el, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, sampleW, sampleH);
      else return getColorWeightsFromCapture(r, sample, ctx, sampleW, sampleH);
      const raw = ctx.getImageData(0, 0, sampleW, sampleH).data;
      const img = trimBlackFrameEdges(raw, sampleW, sampleH);
      const weights = quantizeColorWeights(img);
      weights.clip = detectClipPixels(img);
      return weights;
    } catch (_err) {
      return null;
    }
  }

  function getColorWeightsFromCapture(_r, _sample, _ctx, _w, _h) {
    // Keep this synchronous for stability; capture fallback can be added later if needed.
    // For now this feature targets direct images/videos/canvas where pixel reads are allowed.
    return null;
  }

  function quantizeColorWeights(data) {
    // Palette extraction: reduce colors, average each bucket, then keep the 8 most present colors.
    // This creates clean production-palette blocks instead of a single frame average.
    const buckets = new Map();
    const step = 4 * 3; // sample every third pixel for speed

    for (let i = 0; i < data.length; i += step) {
      const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
      if (a < 20) continue;

      // Skip near-transparent and keep very dark colors; those matter for cinematography palettes.
      const qr = Math.round(r / 24) * 24;
      const qg = Math.round(g / 24) * 24;
      const qb = Math.round(b / 24) * 24;
      const key = `${qr},${qg},${qb}`;
      const bucket = buckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      bucket.count++;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      buckets.set(key, bucket);
    }

    const raw = [...buckets.values()]
      .filter(b => b.count > 2)
      .map(b => ({
        count: b.count,
        r: Math.round(b.r / b.count),
        g: Math.round(b.g / b.count),
        b: Math.round(b.b / b.count)
      }))
      .sort((a, b) => b.count - a.count);

    if (!raw.length) return [];

    // Pick 8 distinct colors, avoiding near-duplicates while preserving real frame weight.
    const picked = [];
    const minDistStart = 34;
    for (let pass = 0; pass < 3 && picked.length < state.colorWeightMaxSegments; pass++) {
      const minDist = minDistStart - pass * 12;
      for (const c of raw) {
        if (picked.length >= state.colorWeightMaxSegments) break;
        if (picked.some(p => colorDistance(p, c) < minDist)) continue;
        picked.push({ ...c });
      }
    }

    const totalPicked = picked.reduce((sum, c) => sum + c.count, 0) || 1;

    // Sort dark-to-light so the strip reads like a clean palette, similar to reference swatches.
    return picked
      .map(c => {
        const [h, s, v] = rgbToHsv(c.r, c.g, c.b);
        const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
        return {
          color: `rgb(${c.r},${c.g},${c.b})`,
          pct: c.count / totalPicked,
          hue: h, sat: s, val: v, lum
        };
      })
      .sort((a, b) => (a.lum - b.lum) || (a.hue - b.hue));
  }

  function colorDistance(a, b) {
    const dr = a.r - b.r;
    const dg = a.g - b.g;
    const db = a.b - b.b;
    return Math.sqrt(dr*dr + dg*dg + db*db);
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return [h, s, max];
  }

  function hsvToRgbCss(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = v - c;
    let r=0,g=0,b=0;
    if (h < 60) [r,g,b] = [c,x,0];
    else if (h < 120) [r,g,b] = [x,c,0];
    else if (h < 180) [r,g,b] = [0,c,x];
    else if (h < 240) [r,g,b] = [0,x,c];
    else if (h < 300) [r,g,b] = [x,0,c];
    else [r,g,b] = [c,0,x];
    return `rgb(${Math.round((r+m)*255)},${Math.round((g+m)*255)},${Math.round((b+m)*255)})`;
  }




  function toggleMatteQuick() {
    if (state.matte === "none") {
      state.matte = String(4 / 3);
      state.matteEdges = false;
      if (matteSelect) matteSelect.value = "4:3";
      const edgesButton = $("#fso-matte-edges");
      if (edgesButton) {
        edgesButton.textContent = "Off";
        edgesButton.classList.remove("fso-active");
      }
    } else {
      state.matte = "none";
      if (matteSelect) matteSelect.value = "";
    }
    updateSectionSummaries();
    draw();
  }

  async function analyzeCurrentFrame() {
    const r = getTargetRect();
    if (!r) return;
    if (state.falseColorOn && !applyDirectFalseColor()) await drawFalseColorPersistent(r, true);
    if (state.colorWeightOn) {
      if (isMaxSite()) await drawColorWeightBarFromCaptureOnce(r);
      else drawColorWeightBar(r, true);
    }
  }

  function syncIreScaleUi() {
    const button = $("#fso-ire-scale");
    if (!button) return;
    const visibleOn = Boolean(state.falseColorOn && state.ireScaleOn);
    button.textContent = visibleOn ? "IRE scale on" : "IRE scale off";
    button.classList.toggle("fso-active", visibleOn);
    button.disabled = !state.falseColorOn;
    button.setAttribute("aria-disabled", state.falseColorOn ? "false" : "true");
    syncPrimaryStatusMarkers();
  }

  function setFalseColorIreState(enabled) {
    state.ireScaleOn = enabled ? Boolean(state.ireScalePreferred) : false;
    syncIreScaleUi();
  }

  async function toggleFalseColor() {
    state.falseColorOn = !state.falseColorOn;
    setFalseColorIreState(state.falseColorOn);
    state.falseColorLastKey = "";
    $("#fso-false-color").textContent = state.falseColorOn ? "False color on" : "False color off";
    $("#fso-false-color").classList.toggle("fso-active", state.falseColorOn);
    stopFalseColorVideoLoop();

    if (state.falseColorOn) {
      // The new engine applies an SVG luminance LUT directly to the current media.
      // It updates paused and playing video immediately without a per-frame JS loop.
      const r = getTargetRect();
      if (!applyDirectFalseColor() && r) {
        await drawFalseColorPersistent(r, true);
        startFalseColorVideoLoop();
      }
    } else {
      restoreDirectFalseColor();
      falseCanvas.style.display = "none";
    }
    draw();
  }

  function startFalseColorVideoLoop() {
    stopFalseColorVideoLoop();
    // The loop is now fallback-only. Direct VIDEO/IMG targets stay entirely in
    // the browser compositor, matching the successful False Color Test 0.2 path.
    if (canUseDirectFalseColor()) {
      applyDirectFalseColor();
      return;
    }

    let stopped = false;
    state.falseColorVideoLoopStop = () => { stopped = true; if (state.maxFalseTimer) clearInterval(state.maxFalseTimer); state.maxFalseTimer = null; };
    const tick = () => {
      if (stopped || !state.falseColorOn) return;
      const r = getTargetRect();
      if (r) drawFalseColorPersistent(r, state.selectedMedia?.tagName === "VIDEO");
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function stopFalseColorVideoLoop() {
    if (state.falseColorVideoLoopStop) state.falseColorVideoLoopStop();
    state.falseColorVideoLoopStop = null;
    if (state.falseColorRefreshTimer) clearInterval(state.falseColorRefreshTimer);
    state.falseColorRefreshTimer = null;
    if (state.maxFalseTimer) clearInterval(state.maxFalseTimer);
    state.maxFalseTimer = null;
  }

  function toggleIreScale() {
    if (!state.falseColorOn) return;
    state.ireScaleOn = !state.ireScaleOn;
    state.ireScalePreferred = state.ireScaleOn;
    try { localStorage.setItem("fso-ire-scale-preferred", state.ireScalePreferred ? "1" : "0"); } catch (_) {}
    syncIreScaleUi();
    draw();
  }

  function toggleOverlay() {
    state.overlayOn = !state.overlayOn;
    const overlayButton = $("#fso-toggle-overlay");
    const nextLabel = state.overlayOn ? "Overlay on" : "Overlay off";
    const strong = overlayButton?.querySelector("strong");
    if (strong) strong.textContent = nextLabel;
    else if (overlayButton) overlayButton.textContent = nextLabel;
    overlayButton?.classList.toggle("fso-active", state.overlayOn);
    updateSectionSummaries();
    draw();
  }

  // "Both" saves the untouched frame AND an image with the tools that are
  // currently enabled (False Color, guides, matte, etc). Never force a particular
  // effect on: the Overlay output must match the current viewing configuration.
  async function saveBoth() {
    const traceThisCapture = screenshotDebug.recording;
    if (traceThisCapture) screenshotDebug.traceDepth += 1;
    if (traceThisCapture) screenshotDebug.attempts += 1;
    const start = performance.now();
    if (traceThisCapture) screenshotDebugLog("both-start", { state: screenshotDebugSnapshot() });
    try {
      const video = getPrimaryVideo();
      const captureContext = {
        pageUrl: location.href,
        seconds: video && Number.isFinite(video.currentTime) ? video.currentTime : 0,
        metadata: collectExportMetadata()
      };
      // Finish both captures before Save As: dialog interactions could alter playback.
      const cleanDataUrl = await captureFrameDataUrl("clean");
      if (!cleanDataUrl) {
        screenshotDebugLog("both-failed", { reason: "Could not capture clean frame" });
        showAppNotice("Could not capture clean screenshot.");
        return;
      }
      const overlayDataUrl = await captureFrameDataUrl("overlay");
      if (!overlayDataUrl) {
        screenshotDebugLog("both-failed", { reason: "Could not capture Overlay frame. Nothing saved." });
        showAppNotice("Could not capture overlay screenshot. No files were saved.");
        return;
      }
      try {
        if (traceThisCapture) {
        const comparison = await screenshotDebugCompare(cleanDataUrl, overlayDataUrl);
        screenshotDebugLog("both-comparison", comparison);
        const effects = state.falseColorOn || state.overlayOn || state.matte !== "none";
        const endTime = getPrimaryVideo()?.currentTime;
        if (effects && comparison.changedPixelsPct < 0.5) {
          screenshotDebugLog("overlay-identical-warning", { reason: "Study tools enabled, but output images are nearly identical", videoTimeDriftMs: Number.isFinite(endTime) ? Math.round((endTime - captureContext.seconds)*1000) : null });
        }
        }
      } catch (error) { screenshotDebugLog("comparison-failed", { reason: screenshotDebugSafeError(error) }); }
      const cleanName = buildSmartCaptureName("clean", "png");
      const overlayName = buildSmartCaptureName("overlay", "png");
      await saveScreenshot("clean", { dataUrl: cleanDataUrl, captureContext, filename: cleanName });
      await saveScreenshot("overlay", { dataUrl: overlayDataUrl, captureContext, filename: overlayName });
      screenshotDebugLog("both-complete", { elapsedMs: Math.round(performance.now() - start) });
      if (traceThisCapture) screenshotDebugMessage("Last Both capture completed — export report to inspect");
    } catch (error) {
      screenshotDebugLog("both-failed", { reason: screenshotDebugSafeError(error) });
      if (traceThisCapture) screenshotDebugMessage("Screenshot failed — export report");
      showAppNotice("Screenshot failed — open Settings → Screenshot Diagnostics");
    } finally {
      if (traceThisCapture) screenshotDebug.traceDepth = Math.max(0, screenshotDebug.traceDepth - 1);
    }
  }
  async function captureSelectedScreenshot() {
    if (state.screenshotCaptureType === "both") return saveBoth();
    return saveScreenshot(state.screenshotCaptureType === "overlay" ? "overlay" : "clean");
  }

  async function captureFrameDataUrl(mode = "clean") {
    const start = performance.now();
    const r = getTargetRect();
    screenshotDebugLog("frame-request", { mode, target: r ? { width:Math.round(r.w), height:Math.round(r.h) } : null });
    if (!r) {
      screenshotDebugLog("frame-failed", { mode, reason: "No selected video target" });
      return null;
    }

    // Preferred path: read the actual video frame. This gives a clean frame with no
    // CineScan UI, no playback controls, no play/pause icon, and no page dimming.
    // If DRM/browser security returns black pixels, fall back to tab capture.
    if (mode === "clean") {
      const direct = await captureDirectVideoCanvasClean();
      if (direct) {
        const url = direct.toDataURL("image/png");
        if (screenshotDebug.traceDepth) screenshotDebugLog("frame-complete", { mode, method:"direct-video", width:direct.width, height:direct.height,
          elapsedMs:Math.round(performance.now()-start), bytes:estimateDataUrlBytes(url) });
        return url;
      }
      screenshotDebugLog("direct-video-unavailable", { reason:"Protected, tainted, black, or unavailable video surface; using tab capture." });
    }

    const res = await captureVisibleClean(mode === "overlay" ? "overlay" : "clean");
    if (!res?.ok || !res.dataUrl) {
      screenshotDebugLog("frame-failed", { mode, reason:screenshotDebugSafeError(res?.error || "Tab capture gave no data") });
      return null;
    }

    const img = await loadImage(res.dataUrl);
    const out = document.createElement("canvas");
    const sx = img.width / innerWidth;
    const sy = img.height / innerHeight;
    out.width = Math.round(r.w * sx);
    out.height = Math.round(r.h * sy);
    const ctx = out.getContext("2d");
    ctx.drawImage(img, r.x * sx, r.y * sy, r.w * sx, r.h * sy, 0, 0, out.width, out.height);
    const url = out.toDataURL("image/png");
    if (screenshotDebug.traceDepth) screenshotDebugLog("frame-complete", { mode, method:"tab-capture-crop", width:out.width, height:out.height,
      elapsedMs:Math.round(performance.now()-start), bytes:estimateDataUrlBytes(url) });
    return url;
  }

  function sanitizeScreenshotFolder(value) {
    const clean = String(value || "")
      .replace(/[\\:*?"<>|]+/g, "-")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\.{2,}/g, ".")
      .trim();
    return clean || "CineScan";
  }

  function directoryFromDownloadFilename(value) {
    const full = String(value || "").trim();
    if (!full) return "";
    const slash = Math.max(full.lastIndexOf("/"), full.lastIndexOf("\\"));
    return slash >= 0 ? full.slice(0, slash) : "";
  }

  async function downloadScreenshotFile(url, filename) {
    const folder = sanitizeScreenshotFolder(state.screenshotFolder);
    const relativeName = folder ? `${folder}/${filename}` : filename;
    try {
      const response = await chrome.runtime.sendMessage({
        type: "FSO_DOWNLOAD_FILE",
        url,
        filename: relativeName,
        saveAs: Boolean(state.screenshotAskEachTime)
      });
      if (!response?.ok) throw new Error(response?.error || "Download failed");
      screenshotDebugLog("file-save-dispatched", { ok:true, saveAs: Boolean(state.screenshotAskEachTime), hasDownloadId:Boolean(response?.downloadId) });
      if (response?.downloadId) localStorage.setItem("fso-last-download-id", String(response.downloadId));
      if (response?.filename) {
        const selectedPath = directoryFromDownloadFilename(response.filename);
        if (selectedPath) {
          rememberSharedSaveDirectory(selectedPath);
        }
      }
      return response;
    } catch (error) {
      screenshotDebugLog("file-save-failed", { reason:screenshotDebugSafeError(error), fallback:"browser anchor download" });
      downloadFile(url, filename);
      return null;
    }
  }

  function formatImageBankTime(seconds) {
    const value = Math.max(0, Math.round(Number(seconds) || 0));
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const secs = value % 60;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function estimateDataUrlBytes(dataUrl) {
    const payload = String(dataUrl || "").split(",")[1] || "";
    return Math.max(0, Math.floor(payload.length * 3 / 4));
  }

  async function saveScreenshotToImageBank(dataUrl, mode, captureContext = null) {
    try {
      const video = getPrimaryVideo();
      const seconds = Number.isFinite(captureContext?.seconds)
        ? captureContext.seconds
        : video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const meta = collectExportMetadata();
      let width = Number(video?.videoWidth) || 0;
      let height = Number(video?.videoHeight) || 0;
      try {
        const image = await loadImage(dataUrl);
        width = image.naturalWidth || image.width || width;
        height = image.naturalHeight || image.height || height;
      } catch (_) {}
      const pageUrl = captureContext?.pageUrl || location.href;
      const pageKey = new URL(pageUrl).origin + new URL(pageUrl).pathname + new URL(pageUrl).search;
      const createdAt = Date.now();
      const frame = {
        // Keep both variants distinct even when their bank writes share a millisecond.
        id: `${pageKey}|screenshot|${mode}|${Math.round(seconds * 1000)}|${createdAt}`,
        pageKey,
        pageUrl,
        sourceLabel: `${location.hostname.replace(/^www\./, "")} · ${meta.title || "Captured video"}`,
        title: meta.title || meta.source || "Captured video",
        showTitle: "",
        episodeTitle: "",
        seasonName: "",
        episodeNumber: "",
        seasonNumber: "",
        time: seconds,
        wholeSecond: Math.round(seconds),
        timeLabel: formatImageBankTime(seconds),
        width,
        height,
        sourceWidth: Number(video?.videoWidth) || width,
        sourceHeight: Number(video?.videoHeight) || height,
        captureFileBytes: estimateDataUrlBytes(dataUrl),
        createdAt,
        mimeType: "image/png",
        captureMethod: mode === "overlay" ? "manual-screenshot-overlay" : "manual-screenshot-clean",
        manualScreenshot: true,
        timelineCapture: false,
        dataUrl
      };
      const response = await chrome.runtime.sendMessage({ type: "CSCT_IMAGE_BANK_PUT_FRAME", frame });
      if (response?.ok === false) throw new Error(response.error || "Image Bank save failed");
      screenshotDebugLog("bank-save-complete", { mode, ok:true });
      return true;
    } catch (error) {
      screenshotDebugLog("bank-save-failed", { mode, reason:screenshotDebugSafeError(error) });
      console.warn("[CineScan] Screenshot Image Bank save failed:", error?.message || error);
      return false;
    }
  }

  async function saveScreenshot(mode, pairedCapture = null) {
    // A paired screenshot supplies its already captured pixels, timestamp and
    // filename. Single-shot modes continue to capture normally.
    const captureVideo = getPrimaryVideo();
    const captureContext = pairedCapture?.captureContext || {
      pageUrl: location.href,
      seconds: captureVideo && Number.isFinite(captureVideo.currentTime) ? captureVideo.currentTime : 0
    };
    const url = pairedCapture?.dataUrl || await captureFrameDataUrl(mode === "overlay" ? "overlay" : "clean");
    if (!url) return alert("Screenshot failed: could not capture this frame.");
    const filename = pairedCapture?.filename || buildSmartCaptureName(mode, "png");
    const destination = ["files", "bank", "both"].includes(localStorage.getItem("cinescan-output-destination"))
      ? localStorage.getItem("cinescan-output-destination")
      : state.outputDestination || "both";
    state.outputDestination = destination;

    const saveFiles = destination === "files" || destination === "both";
    const saveBank = destination === "bank" || destination === "both";
    if (screenshotDebug.traceDepth) screenshotDebugLog("save-start", { mode, destination, bytes: estimateDataUrlBytes(url) });
    const [downloadResult, bankSaved] = await Promise.all([
      saveFiles ? downloadScreenshotFile(url, filename).then(() => true).catch(() => false) : Promise.resolve(true),
      saveBank ? saveScreenshotToImageBank(url, mode, captureContext) : Promise.resolve(true)
    ]);

    if (saveFiles && !downloadResult && saveBank && !bankSaved) showAppNotice("Screenshot captured, but it could not be saved to Files or the Image Bank.");
    else if (saveFiles && !downloadResult) showAppNotice(saveBank ? "Screenshot saved to the Image Bank, but the file download failed." : "Screenshot captured, but the file download failed.");
    else if (saveBank && !bankSaved) showAppNotice(saveFiles ? "Screenshot downloaded, but its Image Bank copy could not be saved." : "Screenshot captured, but its Image Bank copy could not be saved.");
    else if (destination === "bank") showAppNotice("Screenshot added to Image Bank");
    else if (destination === "both") showAppNotice("Screenshot saved to Files + Image Bank");
    screenshotDebugLog(downloadResult && bankSaved ? "save-complete" : "save-failed", { mode, destination, fileOk:downloadResult, bankOk:bankSaved });
  }



  async function captureMediaDataUrl(mode = "clean") {
    return await captureFrameDataUrl(mode === "overlay" ? "overlay" : "clean");
  }

  // CineScan 3.20: GIF batch capture removes the MP and capture chrome once,
  // then reuses the clean state for every frame. This avoids layout/repaint work
  // on every protected-player screenshot while preserving the same clean frame path.
  let gifBatchCaptureSession = null;
  let gifBatchLastTabCaptureAt = 0;

  async function beginGifBatchCapture(videoOverride = null) {
    if (gifBatchCaptureSession) return true;
    // Lock the batch session to the exact <video> selected by GIF Maker. Do not
    // ask the page for "the current video" again during capture: YouTube and
    // similar SPA players can switch that answer as autoplay advances.
    const video = videoOverride instanceof HTMLVideoElement && videoOverride.isConnected
      ? videoOverride
      : getPrimaryVideo();
    const body = document.body || document.documentElement;
    const siteClass = getCaptureSiteClass();
    const marker = document.createComment("CineScan GIF capture MP placeholder");
    const toolbarParent = toolbar?.parentNode || null;
    const captureEls = [settingsPanel, chainPanel, favDock, pill, targetRing, ireLegend, colorWeightBar, overlayCanvas, falseCanvas, matteLayer];
    const previousDisplays = snapshotDisplays(captureEls);
    const wasDirectFalseColorSuspended = state.directFalseColorSuspended;

    state.directFalseColorSuspended = true;
    restoreDirectFalseColor();
    if (toolbarParent && toolbar) {
      toolbarParent.insertBefore(marker, toolbar);
      toolbar.remove();
    }
    captureEls.forEach(el => { if (el) el.style.display = "none"; });
    body.classList.add("fso-capture-mode", siteClass);
    if (video) video.classList.add("fso-capture-video");
    gifBatchCaptureSession = { video, body, siteClass, marker, toolbarParent, previousDisplays, wasDirectFalseColorSuspended };
    await nextFrame();
    return true;
  }

  async function captureGifBatchFrame({ video = null, width = 640, height = 360 } = {}) {
    if (!gifBatchCaptureSession) await beginGifBatchCapture(video);
    const lockedVideo = gifBatchCaptureSession?.video;
    let r = null;
    if (lockedVideo && lockedVideo.isConnected) {
      const target = getTargetRectForElement(lockedVideo, false);
      if (target?.rect) {
        const clipped = intersectRect(target.rect, { x:0, y:0, w:innerWidth, h:innerHeight });
        if (clipped && clipped.w >= 10 && clipped.h >= 10) r = { ...clipped, source:target.source };
      }
    }
    if (!r) r = getTargetRect();
    if (!r) return null;
    // captureVisibleTab is capped by Chromium; stay just under the supported 2 fps
    // ceiling rather than hitting rate-limit failures and retrying.
    const wait = Math.max(0, 505 - (performance.now() - gifBatchLastTabCaptureAt));
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    gifBatchLastTabCaptureAt = performance.now();
    const res = await captureVisible();
    if (!res?.ok || !res.dataUrl) return null;
    const img = await loadImage(res.dataUrl);
    const scaleX = img.width / Math.max(1, innerWidth);
    const scaleY = img.height / Math.max(1, innerHeight);
    const sx = Math.max(0, Math.round(r.x * scaleX));
    const sy = Math.max(0, Math.round(r.y * scaleY));
    const sw = Math.max(2, Math.min(img.width - sx, Math.round(r.w * scaleX)));
    const sh = Math.max(2, Math.min(img.height - sy, Math.round(r.h * scaleY)));
    const out = document.createElement("canvas");
    out.width = Math.max(2, Math.round(width));
    out.height = Math.max(2, Math.round(height));
    const ctx = out.getContext("2d", { willReadFrequently:true });
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, out.width, out.height);
    const srcAspect = sw / Math.max(1, sh);
    const dstAspect = out.width / Math.max(1, out.height);
    let dw = out.width, dh = out.height, dx = 0, dy = 0;
    if (dstAspect > srcAspect) { dw = Math.round(out.height * srcAspect); dx = Math.round((out.width - dw) / 2); }
    else { dh = Math.round(out.width / srcAspect); dy = Math.round((out.height - dh) / 2); }
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    return out;
  }

  async function endGifBatchCapture() {
    const session = gifBatchCaptureSession;
    if (!session) return;
    gifBatchCaptureSession = null;
    const { video, body, siteClass, marker, toolbarParent, previousDisplays, wasDirectFalseColorSuspended } = session;
    try {
      if (video) video.classList.remove("fso-capture-video");
      body.classList.remove("fso-capture-mode", siteClass);
      restoreDisplays(previousDisplays);
      if (toolbarParent && toolbar && !toolbar.isConnected) {
        if (marker?.parentNode === toolbarParent) toolbarParent.insertBefore(toolbar, marker);
        else toolbarParent.appendChild(toolbar);
      }
      marker?.remove();
    } finally {
      state.directFalseColorSuspended = wasDirectFalseColorSuspended;
      if (!wasDirectFalseColorSuspended && state.falseColorOn) applyDirectFalseColor();
      scheduleDraw();
    }
  }

  // GIF Maker reuses CineScan Target, theme, and clean-capture services.
  window.__cinescanGifMakerBridge = {
    getThemeRoot: () => root,
    getTargetVideo: () => getPrimaryVideo(),
    getFrameJumpModifier: () => state.frameJumpModifier,
    capturePreviewFrame: async ({ mode = "auto", video = getPrimaryVideo(), width = 640, height = 360 } = {}) =>
      await captureCineScanPreviewFrame({ mode, media: video, width, height }),
    beginGifCaptureSession: async (video = null) => await beginGifBatchCapture(video),
    captureGifFrameFast: async ({ video = null, width = 640, height = 360 } = {}) => await captureGifBatchFrame({ video, width, height }),
    endGifCaptureSession: async () => await endGifBatchCapture(),
    captureCleanFrame: async () => await captureFrameDataUrl("clean")
  };


  async function captureToChain() {
    const dataUrl = await captureMediaDataUrl("clean");
    if (!dataUrl) return alert("Could not capture this frame.");
    await addChainImage(dataUrl, collectExportMetadata());
    setChainOpen(true);
  }

  function sanitizeChainTimingInput(input) {
    const min = Number(input.min || 0);
    const max = Number(input.max || 999);
    const fallback = input.id === "fso-chain-hold" ? 1 : 0.5;
    const value = clampNum(parseFloat(input.value), min, max, fallback);
    input.value = value.toFixed(2);
  }

  function nudgeChainTimingInput(input, direction, multiplier = 1) {
    const min = Number(input.min || 0);
    const max = Number(input.max || 999);
    const step = Number(input.step || 0.1);
    const current = clampNum(parseFloat(input.value), min, max, input.id === "fso-chain-hold" ? 1 : 0.5);
    const next = Math.min(max, Math.max(min, current + direction * step * multiplier));
    input.value = next.toFixed(2);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function setupChainTimingScrub(input) {
    let active = false;
    let startX = 0;
    let startValue = 0;
    input.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      active = true;
      startX = e.clientX;
      startValue = parseFloat(input.value) || 0;
      input.setPointerCapture?.(e.pointerId);
      input.classList.add("fso-scrubbing");
      e.preventDefault();
    });
    input.addEventListener("pointermove", (e) => {
      if (!active) return;
      const min = Number(input.min || 0);
      const max = Number(input.max || 999);
      const step = Number(input.step || 0.1);
      const steps = Math.round((e.clientX - startX) / 8);
      const next = Math.min(max, Math.max(min, startValue + steps * step));
      input.value = next.toFixed(2);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const stop = (e) => {
      if (!active) return;
      active = false;
      input.releasePointerCapture?.(e.pointerId);
      input.classList.remove("fso-scrubbing");
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    input.addEventListener("pointerup", stop);
    input.addEventListener("pointercancel", stop);
  }

  async function addChainImage(src, metadata = null) {
    try {
      const img = await loadImage(src);
      const normalized = normalizeChainImage(img, 8192);
      state.chainImages.push({
        id: `chain-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        src: normalized.src,
        width: normalized.width,
        height: normalized.height,
        aspect: normalized.width / Math.max(1, normalized.height),
        metadata: metadata || collectExportMetadata()
      });
      renderChainTimeline();
      if (!state.chainOpen) setChainOpen(true);
      else startChainPreview();
    } catch (_) {
      alert("Could not add that image to the chain.");
    }
  }

  function normalizeChainImage(img, maxDim = 1440) {
    const aspect = img.naturalWidth ? img.naturalWidth / img.naturalHeight : img.width / img.height;
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { src: canvas.toDataURL("image/png"), width: w, height: h, aspect };
  }

  function setChainOpen(open) {
    state.chainOpen = Boolean(open);
    chainPanel?.classList.toggle("fso-chain-enabled", state.chainOpen);
    stopChainPreview();
    renderChainTimeline();
    if (state.chainOpen && state.appEnabled) startChainPreview();
    syncSectionQuickToggles();
  }

  function panelRectSafe(panel) {
    if (!panel) return null;
    const r = panel.getBoundingClientRect();
    return { left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:r.width, height:r.height };
  }

  function animatePanelConnection(source, target) {
    if (!source || !target || !root) return;
    const now = performance.now();
    const last = Number(target.dataset.fsoLocateAt || 0);
    if (now - last < 700) return;
    target.dataset.fsoLocateAt = String(now);
    const a = source.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const dx = Math.max(-54, Math.min(54, (a.left + a.width/2) - (b.left + b.width/2)));
    const dy = Math.max(-54, Math.min(54, (a.top + a.height/2) - (b.top + b.height/2)));
    target.animate([
      { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.96)` },
      { opacity: 1, transform: "translate(0, 0) scale(1)" }
    ], { duration: 320, easing: "cubic-bezier(.2,.9,.25,1)", fill: "both" });
  }

  function placeDefaultFloatingPanels() {
    const gap = 10;
    const uiViewport = getUiViewport();
    const colorVisible = colorWeightBar && colorWeightBar.style.display !== "none";
    const colorH = colorVisible ? Math.max(24, colorWeightBar.getBoundingClientRect().height || 32) : 0;
    if (colorVisible && !state.colorWeightManual) {
      colorWeightBar.style.left = "8px";
      colorWeightBar.style.top = `${Math.max(8, uiViewport.height - colorH - 8)}px`;
      colorWeightBar.style.width = `${Math.max(180, uiViewport.width - 16)}px`;
    }
  }

  function positionChainPanel() {
    // Image Chain now lives inside its SP; there is no separate floating dock to position.
  }

  window.addEventListener("resize", () => {
    if (!state.colorWeightManual) placeDefaultFloatingPanels();
  });

  function renderChainTimeline() {
    const chainCount = $("#fso-chain-count");
    const chainClear = $("#fso-chain-clear");
    if (chainCount) chainCount.textContent = `${state.chainImages.length} frame${state.chainImages.length === 1 ? "" : "s"}`;
    if (chainClear) chainClear.hidden = state.chainImages.length === 0;
    chainPanel?.classList.toggle("fso-chain-empty", state.chainImages.length === 0);
    chainTimeline.innerHTML = "";
    chainTimeline.classList.toggle("fso-chain-empty", state.chainImages.length === 0);

    // The + is always the first item at the far left. Empty-state guidance sits
    // immediately to its right and disappears as soon as the first frame exists.
    const addGroup = document.createElement("div");
    addGroup.className = "fso-chain-timeline-add-group";
    const add = document.createElement("button");
    add.type = "button";
    add.className = "fso-chain-timeline-add";
    add.setAttribute("aria-label", "Add current frame to Image Chain");
    add.title = "Add current frame";
    add.textContent = "+";
    add.addEventListener("click", async event => {
      event.preventDefault();
      event.stopPropagation();
      add.disabled = true;
      try { await captureToChain(); } finally { add.disabled = false; }
    });
    addGroup.appendChild(add);
    if (state.chainImages.length === 0) {
      const addHint = document.createElement("span");
      addHint.className = "fso-chain-timeline-add-hint";
      addHint.textContent = "Click the plus to add a frame";
      addGroup.appendChild(addHint);
    }
    chainTimeline.appendChild(addGroup);

    state.chainImages.forEach((item, index) => {
      const cell = document.createElement("div");
      cell.className = "fso-chain-thumb";
      cell.draggable = true;
      cell.dataset.index = String(index);
      cell.innerHTML = `<img src="${item.src}" /><span class="fso-chain-frame-number">${String(index + 1).padStart(2, "0")}</span><button title="Remove">×</button>`;
      cell.querySelector("button").onclick = (e) => {
        e.stopPropagation();
        state.chainImages.splice(index, 1);
        renderChainTimeline();
        startChainPreview();
      };
      cell.addEventListener("dragstart", e => e.dataTransfer.setData("text/plain", String(index)));
      cell.addEventListener("dragover", e => e.preventDefault());
      cell.addEventListener("drop", e => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData("text/plain"));
        const to = index;
        if (!Number.isFinite(from) || from === to) return;
        const [moved] = state.chainImages.splice(from, 1);
        state.chainImages.splice(to, 0, moved);
        renderChainTimeline();
        startChainPreview();
      });
      chainTimeline.appendChild(cell);
    });
  }

  function addUploadedChainImages(files) {
    [...files].filter(f => f.type.startsWith("image/")).forEach(file => {
      const reader = new FileReader();
      reader.onload = () => addChainImage(reader.result, {
        title: cleanExportTitle(file.name.replace(/\.[^.]+$/, "")) || "Uploaded Image",
        source: "Uploaded Image",
        url: "",
        timestamp: "",
        capturedAt: new Date().toISOString()
      });
      reader.readAsDataURL(file);
    });
    $("#fso-chain-file").value = "";
  }

  chainPanel.addEventListener("dragover", e => { e.preventDefault(); chainPanel.classList.add("fso-chain-drop"); });
  chainPanel.addEventListener("dragleave", () => chainPanel.classList.remove("fso-chain-drop"));
  chainPanel.addEventListener("drop", e => {
    e.preventDefault();
    chainPanel.classList.remove("fso-chain-drop");
    if (e.dataTransfer?.files?.length) addUploadedChainImages(e.dataTransfer.files);
  });

  function startChainPreview() {
    stopChainPreview();
    let stopped = false;
    state.chainPreviewStop = () => { stopped = true; };
    const ctx = chainPreview.getContext("2d");
    const run = async () => {
      const imgs = (await Promise.all(state.chainImages.slice(0, 36).map(i => loadImage(i.src).catch(() => null)))).filter(Boolean);
      resizeChainPreview();
      if (!imgs.length) {
        ctx.clearRect(0, 0, chainPreview.width, chainPreview.height);
        return;
      }
      const start = performance.now();
      const drawLoop = () => {
        if (stopped || !state.chainOpen) return;
        const n = imgs.length;
        const holdMs = clampNum(parseFloat($("#fso-chain-hold")?.value || "1"), 0.2, 5, 1) * 1000;
        const fadeMs = clampNum(parseFloat($("#fso-chain-fade")?.value || "0.5"), 0.1, 5, 0.5) * 1000;
        const segmentMs = holdMs + fadeMs;
        const elapsed = performance.now() - start;
        const pos = n === 1 ? 0 : (elapsed / segmentMs) % n;
        const i = Math.floor(pos);
        const withinSegment = elapsed % segmentMs;
        const fadeProgress = withinSegment <= holdMs ? 0 : Math.min(1, (withinSegment - holdMs) / fadeMs);
        const a = imgs[i];
        const b = imgs[(i + 1) % n] || a;
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, chainPreview.width, chainPreview.height);
        drawImageContain(ctx, a, 0, 0, chainPreview.width, chainPreview.height, 1);
        if (n > 1 && fadeProgress > 0) drawImageContain(ctx, b, 0, 0, chainPreview.width, chainPreview.height, smoothstep(fadeProgress));
        requestAnimationFrame(drawLoop);
      };
      drawLoop();
    };
    run();
  }

  function stopChainPreview() {
    if (state.chainPreviewStop) state.chainPreviewStop();
    state.chainPreviewStop = null;
  }

  function resizeChainPreview() {
    const wrap = chainPanel?.querySelector(".fso-chain-preview-wrap");
    const maxW = Math.max(120, Math.round(wrap?.clientWidth || 320));
    const maxH = Math.max(80, Math.round(wrap?.clientHeight || maxW * 0.5625));
    chainPreview.width = maxW;
    chainPreview.height = maxH;
    chainPreview.style.width = "100%";
    chainPreview.style.height = "100%";
  }

  function drawImageContain(ctx, img, x, y, w, h, alpha = 1) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const a = iw / Math.max(1, ih);
    let dw = w, dh = h;
    if (dw / dh > a) dw = dh * a; else dh = dw / a;
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  function smoothstep(t) { return t * t * (3 - 2 * t); }

  function getChainExportDimensions(imgs, format) {
    const sizeMode = $("#fso-chain-size")?.value || "1080";
    const first = imgs[0];
    const iw = first.naturalWidth || first.width;
    const ih = first.naturalHeight || first.height;
    const firstAspect = iw / Math.max(1, ih);
    const sourceMax = Math.max(iw, ih);
    let requested = sizeMode === "source" ? sourceMax : parseInt(sizeMode, 10);
    if (!Number.isFinite(requested) || requested <= 0) requested = 1080;

    const limit = format === "gif" ? 1080 : 2160;
    const maxDim = Math.max(240, Math.min(requested, limit));
    if (requested > limit) {
      showAppNotice(`${format.toUpperCase()} export capped at ${limit}p for reliability`, 3000);
    }
    const w = firstAspect >= 1 ? maxDim : Math.max(1, Math.round(maxDim * firstAspect));
    const h = firstAspect >= 1 ? Math.max(1, Math.round(maxDim / firstAspect)) : maxDim;
    return { w, h };
  }

  async function downloadChainExport(blob, filename) {
    if (!(blob instanceof Blob) || !blob.size) throw new Error("Export produced an empty file");
    const url = URL.createObjectURL(blob);
    try {
      const folder = sanitizeScreenshotFolder(state.screenshotFolder);
      const relativeName = folder ? `${folder}/${filename}` : filename;
      const response = await chrome.runtime.sendMessage({
        type: "FSO_DOWNLOAD_FILE",
        url,
        filename: relativeName,
        saveAs: Boolean(state.screenshotAskEachTime)
      });
      if (!response?.ok) throw new Error(response?.error || "Download failed");
      screenshotDebugLog("file-save-dispatched", { ok:true, saveAs: Boolean(state.screenshotAskEachTime), hasDownloadId:Boolean(response?.downloadId) });
      if (response?.downloadId) localStorage.setItem("fso-last-download-id", String(response.downloadId));
      if (response?.filename) {
        const selectedPath = directoryFromDownloadFilename(response.filename);
        if (selectedPath) {
          rememberSharedSaveDirectory(selectedPath);
          window.dispatchEvent(new CustomEvent("CINESCAN_FILE_DIRECTORY_CHANGED", { detail:{ kind:"save", path:selectedPath } }));
        }
      }
    } catch (error) {
      // Keep the old page-download path as a fallback, but surface the original
      // error if the fallback itself cannot be triggered.
      try {
        downloadFile(url, filename);
      } catch (_) {
        throw error;
      }
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }

  async function exportChainGif() {
    if (state.chainImages.length < 2) throw new Error("Add at least 2 images to export a GIF");
    const imgs = (await Promise.all(state.chainImages.map(i => loadImage(i.src).catch(() => null)))).filter(Boolean);
    if (imgs.length < 2) throw new Error("Could not load enough Image Chain frames");

    const holdSeconds = clampNum(parseFloat($("#fso-chain-hold")?.value || "1"), 0.2, 5, 1);
    const fadeSeconds = clampNum(parseFloat($("#fso-chain-fade")?.value || "0.5"), 0.1, 5, 0.5);
    const fps = 12;
    const { w, h } = getChainExportDimensions(imgs, "gif");
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("GIF export could not create a canvas");

    const status = $("#fso-chain-export-status");
    if (status) status.textContent = "Building HQ GIF palette…";
    const palette = await buildAdaptiveGifPalette(imgs, w, h);
    const encoder = createGifAdaptiveEncoder(w, h, fps, palette);
    const hold = Math.max(1, Math.round(holdSeconds * fps));
    const fade = Math.max(2, Math.round(fadeSeconds * fps));

    for (let i = 0; i < imgs.length; i++) {
      const a = imgs[i];
      for (let k = 0; k < hold; k++) {
        encoder.addFrame(renderFadeFrame(ctx, canvas, a, a, 0));
        if ((k & 3) === 3) await nextFrame();
      }
      if (i < imgs.length - 1) {
        const b = imgs[i + 1];
        for (let k = 1; k <= fade; k++) {
          encoder.addFrame(renderFadeFrame(ctx, canvas, a, b, smoothstep(k / fade)));
          if ((k & 3) === 3) await nextFrame();
        }
      }
      await nextFrame();
    }
    const blob = encoder.finish();
    await downloadChainExport(blob, buildSmartExportName("gif"));
  }

  async function exportChainWebm() {
    if (state.chainImages.length < 2) throw new Error("Add at least 2 images to export a WebM");
    const imgs = (await Promise.all(state.chainImages.map(i => loadImage(i.src).catch(() => null)))).filter(Boolean);
    if (imgs.length < 2) throw new Error("Could not load enough Image Chain frames");
    if (typeof MediaRecorder === "undefined") throw new Error("WebM export is not supported by this browser");

    const holdSeconds = clampNum(parseFloat($("#fso-chain-hold")?.value || "1"), 0.2, 5, 1);
    const fadeSeconds = clampNum(parseFloat($("#fso-chain-fade")?.value || "0.5"), 0.1, 5, 0.5);
    const fps = 30;
    const { w, h } = getChainExportDimensions(imgs, "webm");

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx || typeof canvas.captureStream !== "function") throw new Error("WebM export could not create a video stream");
    const stream = canvas.captureStream(fps);
    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9") ? "video/webm;codecs=vp9" : "video/webm";
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
    } catch (_) {
      recorder = new MediaRecorder(stream);
    }
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = event => reject(event.error || new Error("WebM recorder failed"));
    });
    recorder.start(1000);

    const holdFrames = Math.max(1, Math.round(holdSeconds * fps));
    const fadeFrames = Math.max(2, Math.round(fadeSeconds * fps));
    const frameDelay = 1000 / fps;

    for (let i = 0; i < imgs.length; i++) {
      const a = imgs[i];
      for (let k = 0; k < holdFrames; k++) {
        renderFadeFrame(ctx, canvas, a, a, 0);
        await sleep(frameDelay);
      }
      if (i < imgs.length - 1) {
        const b = imgs[i + 1];
        for (let k = 1; k <= fadeFrames; k++) {
          renderFadeFrame(ctx, canvas, a, b, smoothstep(k / fadeFrames));
          await sleep(frameDelay);
        }
      }
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach(track => track.stop());
    const blob = new Blob(chunks, { type: "video/webm" });
    await downloadChainExport(blob, buildSmartExportName("webm"));
  }

  function collectExportMetadata() {
    const host = location.hostname.replace(/^www\./, "");
    const source = detectExportSource(host);
    const title = cleanExportTitle(detectExportTitle(source));
    const media = state.selectedMedia instanceof HTMLVideoElement ? state.selectedMedia : document.querySelector("video");
    const seconds = media && Number.isFinite(media.currentTime) && media.currentTime > 0 ? media.currentTime : null;
    return {
      title: title || source || "Frame Study",
      source: source || "Website",
      url: location.href,
      timestamp: seconds == null ? "" : formatExportTimestamp(seconds),
      capturedAt: new Date().toISOString()
    };
  }

  function detectExportSource(host) {
    if (/youtube\.com|youtu\.be/.test(host)) return "YouTube";
    if (/vimeo\.com/.test(host)) return "Vimeo";
    if (/netflix\.com/.test(host)) return "Netflix";
    if (/max\.com|hbomax\.com/.test(host)) return "Max";
    if (/disneyplus\.com/.test(host)) return "Disney Plus";
    if (/shotdeck\.com/.test(host)) return "ShotDeck";
    if (/flim\.ai|film\.ai/.test(host)) return "Film.ai";
    if (/google\./.test(host) && /images|isch/.test(location.href)) return "Google Images";
    return host ? host.split(".")[0] : "Website";
  }

  function detectExportTitle(source) {
    // Site-specific first, then generic metadata. Keep this read-only and light.
    const host = location.hostname.replace(/^www\./, "");
    if (/youtube\.com|youtu\.be/.test(host)) {
      const ytTitle = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title, #title h1')?.textContent;
      if (ytTitle && ytTitle.trim()) return ytTitle.trim();
    }
    if (/vimeo\.com/.test(host)) {
      const vimeoTitle = document.querySelector('[data-testid="video-title"], h1')?.textContent;
      if (vimeoTitle && vimeoTitle.trim()) return vimeoTitle.trim();
    }
    if (/max\.com|hbomax\.com/.test(host)) {
      const maxTitle = detectMaxTitle();
      if (maxTitle) return maxTitle;
    }
    const meta = document.querySelector('meta[property="og:title"], meta[name="twitter:title"], meta[name="title"]');
    const h1 = document.querySelector("h1");
    return meta?.content || h1?.innerText || document.title || source || "Frame Study";
  }

  function detectMaxTitle() {
    const clean = (v) => cleanExportTitle(v).replace(/\b(Max|HBO Max)\b$/i, "").trim();
    const pageTitle = clean(document.title || "");
    const metaTitle = clean(document.querySelector('meta[property="og:title"], meta[name="twitter:title"], meta[name="title"]')?.content || "");
    const candidates = [];
    document.querySelectorAll('h1,h2,[data-testid*="title" i],[aria-label]').forEach(el => {
      const txt = clean(el.getAttribute("aria-label") || el.textContent || "");
      if (txt && txt.length > 1 && txt.length < 120) candidates.push(txt);
    });

    // Max often exposes either the episode title or the series title, but not always both.
    // Prefer a sensible combination when two distinct short titles are visible.
    const unique = [];
    [metaTitle, pageTitle, ...candidates].forEach(t => {
      if (!t) return;
      if (/^(play|pause|resume|episodes|details|more|back|close)$/i.test(t)) return;
      if (!unique.some(u => u.toLowerCase() === t.toLowerCase())) unique.push(t);
    });

    if (unique.length >= 2) {
      const a = unique[0], b = unique.find(t => !a.toLowerCase().includes(t.toLowerCase()) && !t.toLowerCase().includes(a.toLowerCase()));
      if (b) return `${a} - ${b}`;
    }
    return unique[0] || "Max";
  }

  function cleanExportTitle(title) {
    return String(title || "")
      .replace(/\s*[-|–—]\s*(YouTube|Vimeo|Netflix|ShotDeck|Film\.ai|Google Images|Frame Study Overlay)\s*$/i, "")
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatExportTimestamp(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? `${h}h${String(m).padStart(2,"0")}m${String(s).padStart(2,"0")}s` : `${m}m${String(s).padStart(2,"0")}s`;
  }

  function buildSmartExportName(ext) {
    const meta = state.chainImages.find(item => item.metadata && item.metadata.title)?.metadata || collectExportMetadata();
    const title = meta.title || meta.source || "Frame Study";
    const time = meta.timestamp ? ` - ${meta.timestamp}` : "";
    const base = sanitizeExportFilename(`${title}${time}`) || `Frame Study ${Date.now()}`;
    return `${base}.${ext}`;
  }

  function buildSmartCaptureName(mode, ext) {
    const meta = collectExportMetadata();
    const title = meta.title || meta.source || "Frame Study";
    const time = meta.timestamp ? ` - ${meta.timestamp}` : "";
    // Compact tags describe only the tools visible on this capture.
    // Multiple effects: " - FC-MT-OV"; a plain overlay gets " - OV".
    const activeTags = mode === "overlay" ? [
      state.falseColorOn ? "FC" : null,
      state.matte !== "none" ? "MT" : null,
      state.overlayOn ? "OV" : null
    ].filter(Boolean) : [];
    const suffix = mode === "overlay" ? ` - ${activeTags.join("-") || "OV"}` : "";
    const base = sanitizeExportFilename(`${title}${time}${suffix}`) || `Frame Study ${Date.now()}`;
    return `${base}.${ext}`;
  }

  function sanitizeExportFilename(name) {
    return String(name || "")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, " ")
      .replace(/\.+$/g, "")
      .trim()
      .slice(0, 120);
  }

  function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }


  function clampNum(n, min, max, fallback) {
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function renderFadeFrame(ctx, canvas, a, b, t) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawImageContain(ctx, a, 0, 0, canvas.width, canvas.height, 1);
    if (t > 0) drawImageContain(ctx, b, 0, 0, canvas.width, canvas.height, t);
    return new Uint8ClampedArray(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  }

  function asciiBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 255;
    return out;
  }

  function u16le(value) {
    return Uint8Array.of(value & 255, (value >> 8) & 255);
  }

  function gifSubBlocks(data) {
    const blocks = Math.ceil(data.length / 255);
    const out = new Uint8Array(data.length + blocks + 1);
    let src = 0, dst = 0;
    while (src < data.length) {
      const len = Math.min(255, data.length - src);
      out[dst++] = len;
      out.set(data.subarray(src, src + len), dst);
      src += len;
      dst += len;
    }
    out[dst] = 0;
    return out;
  }

  async function buildAdaptiveGifPalette(imgs, exportWidth, exportHeight) {
    // Build one global 256-color palette from the actual chain imagery. This keeps
    // GIF playback memory-safe while providing much better color fidelity than
    // the old fixed RGB332 palette.
    const bins = new Uint32Array(32768);
    const sumsR = new Uint32Array(32768);
    const sumsG = new Uint32Array(32768);
    const sumsB = new Uint32Array(32768);
    const sampleCanvas = document.createElement("canvas");
    const longest = Math.max(exportWidth, exportHeight);
    const sampleMax = Math.min(240, Math.max(96, Math.round(longest / 6)));
    const aspect = exportWidth / Math.max(1, exportHeight);
    sampleCanvas.width = aspect >= 1 ? sampleMax : Math.max(1, Math.round(sampleMax * aspect));
    sampleCanvas.height = aspect >= 1 ? Math.max(1, Math.round(sampleMax / aspect)) : sampleMax;
    const sctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (!sctx) throw new Error("GIF export could not build a color palette");

    const sampleImages = imgs.length > 24
      ? Array.from({ length: 24 }, (_, i) => imgs[Math.round(i * (imgs.length - 1) / 23)])
      : imgs;

    for (let imageIndex = 0; imageIndex < sampleImages.length; imageIndex++) {
      const img = sampleImages[imageIndex];
      sctx.fillStyle = "black";
      sctx.fillRect(0, 0, sampleCanvas.width, sampleCanvas.height);
      drawImageContain(sctx, img, 0, 0, sampleCanvas.width, sampleCanvas.height, 1);
      const data = sctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
      // Sampling every second pixel keeps palette creation quick even for long chains.
      for (let i = 0; i < data.length; i += 8) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        bins[key]++;
        sumsR[key] += r;
        sumsG[key] += g;
        sumsB[key] += b;
      }
      if ((imageIndex & 3) === 3) await nextFrame();
    }

    const candidates = [];
    for (let key = 0; key < bins.length; key++) {
      const count = bins[key];
      if (!count) continue;
      candidates.push({
        key,
        count,
        r: Math.round(sumsR[key] / count),
        g: Math.round(sumsG[key] / count),
        b: Math.round(sumsB[key] / count)
      });
    }
    candidates.sort((a, b) => b.count - a.count);

    // Start with the most common colors, then greedily add colors that are both
    // common and far from colors already selected. This preserves dominant tones
    // while maintaining useful range for gradients and saturated accents.
    const chosen = [];
    if (candidates.length) chosen.push(candidates[0]);
    const pool = candidates.slice(1, Math.min(candidates.length, 4096));
    while (chosen.length < 256 && pool.length) {
      let bestIndex = 0;
      let bestScore = -1;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        let nearest = Infinity;
        for (let j = 0; j < chosen.length; j++) {
          const p = chosen[j];
          const dr = c.r - p.r, dg = c.g - p.g, db = c.b - p.b;
          const d = 2 * dr * dr + 4 * dg * dg + db * db;
          if (d < nearest) nearest = d;
        }
        const score = Math.sqrt(nearest) * Math.log2(c.count + 2);
        if (score > bestScore) { bestScore = score; bestIndex = i; }
      }
      chosen.push(pool.splice(bestIndex, 1)[0]);
      if ((chosen.length & 31) === 0) await nextFrame();
    }

    // Always reserve black and white if they are not represented closely enough.
    const ensureColor = (r, g, b) => {
      let nearest = Infinity;
      for (const p of chosen) {
        const dr = r - p.r, dg = g - p.g, db = b - p.b;
        nearest = Math.min(nearest, dr * dr + dg * dg + db * db);
      }
      if (nearest > 900 && chosen.length) chosen[chosen.length - 1] = { r, g, b, count: 1 };
      else if (!chosen.length) chosen.push({ r, g, b, count: 1 });
    };
    ensureColor(0, 0, 0);
    ensureColor(255, 255, 255);

    while (chosen.length < 256) chosen.push(chosen[chosen.length - 1] || { r: 0, g: 0, b: 0 });
    return chosen.slice(0, 256).map(c => [c.r, c.g, c.b]);
  }

  function createGifAdaptiveEncoder(width, height, fps = 10, paletteColors = []) {
    const parts = [];
    parts.push(asciiBytes("GIF89a"), u16le(width), u16le(height), Uint8Array.of(0xF7, 0, 0));
    const palette = new Uint8Array(256 * 3);
    for (let i = 0; i < 256; i++) {
      const color = paletteColors[i] || paletteColors[paletteColors.length - 1] || [0, 0, 0];
      palette[i * 3] = color[0] | 0;
      palette[i * 3 + 1] = color[1] | 0;
      palette[i * 3 + 2] = color[2] | 0;
    }
    parts.push(palette);
    parts.push(Uint8Array.from([0x21,0xFF,0x0B, ...asciiBytes("NETSCAPE2.0"), 0x03,0x01,0x00,0x00,0x00]));
    const delay = Math.max(2, Math.round(100 / fps));
    const colorLut = buildGifPaletteLookup(paletteColors);

    return {
      addFrame(rgba) {
        const indexed = rgbaToAdaptivePalette(rgba, colorLut);
        const compressed = gifLzwEncode(indexed, 8);
        parts.push(
          Uint8Array.of(0x21,0xF9,0x04,0x00, delay & 255, (delay >> 8) & 255, 0x00,0x00),
          Uint8Array.of(0x2C,0,0,0,0, width & 255, (width >> 8) & 255, height & 255, (height >> 8) & 255, 0x00),
          Uint8Array.of(8),
          gifSubBlocks(compressed)
        );
      },
      finish() {
        parts.push(Uint8Array.of(0x3B));
        return new Blob(parts, { type: "image/gif" });
      }
    };
  }

  function buildGifPaletteLookup(paletteColors) {
    const colors = paletteColors.length ? paletteColors : [[0, 0, 0]];
    const lut = new Uint8Array(32768);
    for (let key = 0; key < 32768; key++) {
      const r = ((key >> 10) & 31) * 255 / 31;
      const g = ((key >> 5) & 31) * 255 / 31;
      const b = (key & 31) * 255 / 31;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < colors.length; i++) {
        const c = colors[i];
        const dr = r - c[0], dg = g - c[1], db = b - c[2];
        const dist = 2 * dr * dr + 4 * dg * dg + db * db;
        if (dist < bestDist) { bestDist = dist; best = i; }
      }
      lut[key] = best;
    }
    return lut;
  }

  function rgbaToAdaptivePalette(data, lut) {
    const out = new Uint8Array(data.length / 4);
    // Small ordered dither reduces obvious banding while keeping the encoder fast.
    const bayer = [-4, 0, -3, 1, 2, -2, 3, -1, -3, 1, -4, 0, 3, -1, 2, -2];
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      const d = bayer[j & 15] * 2;
      const r = Math.max(0, Math.min(255, data[i] + d));
      const g = Math.max(0, Math.min(255, data[i + 1] + d));
      const b = Math.max(0, Math.min(255, data[i + 2] + d));
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      out[j] = lut[key];
    }
    return out;
  }

  function gifLzwEncode(indices, minCodeSize) {
    // Literal-code GIF LZW with frequent CLEAR codes, emitted into a typed
    // buffer so high-resolution exports do not create enormous JS arrays.
    const clear = 1 << minCodeSize;
    const end = clear + 1;
    const codeSize = minCodeSize + 1;
    const extraClears = indices.length ? Math.floor((indices.length - 1) / 240) : 0;
    const codeCount = indices.length + extraClears + 2;
    const out = new Uint8Array(Math.ceil(codeCount * codeSize / 8) + 2);
    let outPos = 0;
    let cur = 0;
    let bits = 0;

    const writeCode = (code) => {
      cur |= (code & ((1 << codeSize) - 1)) << bits;
      bits += codeSize;
      while (bits >= 8) {
        out[outPos++] = cur & 255;
        cur >>= 8;
        bits -= 8;
      }
    };

    writeCode(clear);
    let sinceClear = 0;
    for (let i = 0; i < indices.length; i++) {
      if (sinceClear >= 240) {
        writeCode(clear);
        sinceClear = 0;
      }
      writeCode(indices[i]);
      sinceClear++;
    }
    writeCode(end);
    if (bits > 0) out[outPos++] = cur & 255;
    return out.subarray(0, outPos);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function downloadFile(url, filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function nextFrame() { return new Promise(requestAnimationFrame); }


  function toggleDrawBoxMode() {
    state.drawBoxMode = !state.drawBoxMode;
    state.pickMode = false;
    $("#fso-pick").classList.remove("fso-active");
    $("#fso-pick").textContent = "Hover-pick media";
    $("#fso-draw-box").classList.toggle("fso-active", state.drawBoxMode);
    $("#fso-draw-box").textContent = state.drawBoxMode ? "Drag area…" : "Draw box";
    document.body.style.cursor = state.drawBoxMode ? "crosshair" : "";
  }

  function clearManualBox() { clearTargets(); }

  function normalizeRect(a, b) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x);
    const h = Math.abs(a.y - b.y);
    return { x, y, w, h };
  }

  let dragStart = null;
  document.addEventListener("pointerdown", (e) => {
    if (!state.drawBoxMode) return;
    if (root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    dragStart = { x: e.clientX, y: e.clientY };
    state.drawingRect = { x: e.clientX, y: e.clientY, w: 1, h: 1 };
    state.manualRect = state.drawingRect;
    draw();
  }, true);

  document.addEventListener("pointermove", (e) => {
    if (!state.drawBoxMode || !dragStart) return;
    e.preventDefault();
    e.stopPropagation();
    const r = normalizeRect(dragStart, { x: e.clientX, y: e.clientY });
    state.drawingRect = r;
    state.manualRect = r;
    state.falseColorLastKey = "";
    draw();
  }, true);

  document.addEventListener("pointerup", (e) => {
    if (!state.drawBoxMode || !dragStart) return;
    e.preventDefault();
    e.stopPropagation();
    const r = normalizeRect(dragStart, { x: e.clientX, y: e.clientY });
    if (r.w > 20 && r.h > 20) {
      state.manualRect = r;
      $("#fso-clear-box").classList.add("fso-active");
    } else {
      state.manualRect = null;
    }
    dragStart = null;
    toggleDrawBoxMode();
    state.falseColorLastKey = "";
    draw();
  }, true);

  function togglePickMode() {
    state.pickMode = !state.pickMode;
    state.drawBoxMode = false;
    $("#fso-draw-box").classList.remove("fso-active");
    $("#fso-draw-box").textContent = "Draw box";
    $("#fso-pick").classList.toggle("fso-active", state.pickMode);
    $("#fso-pick").textContent = state.pickMode ? "Click media…" : "Hover-pick media";
    document.body.style.cursor = state.pickMode ? "crosshair" : "";
  }

  document.addEventListener("mousemove", (e) => {
    if (!state.pickMode) return;
    const el = getCandidateFromPoint(e.clientX, e.clientY);
    if (!el) return;
    setSelectedMedia(el, true);
    draw();
  }, true);

  document.addEventListener("click", (e) => {
    if (!state.appEnabled || root.contains(e.target)) return;
    const multiModifier = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!multiModifier && !state.pickMode) return;
    const el = getCandidateFromPoint(e.clientX, e.clientY);
    if (multiModifier && el?.tagName === "IMG") {
      e.preventDefault();
      e.stopPropagation();
      setMultiSelectedImage(el, true);
      return;
    }
    if (!state.pickMode) return;
    e.preventDefault();
    e.stopPropagation();
    state.multiSelectedMedia.clear();
    clearMultiTargetRings();
    if (el) setSelectedMedia(el, true);
    togglePickMode();
    draw();
  }, true);

  function watchVideoChanges() {
    document.querySelectorAll("video").forEach(v => {
      if (v.__FSO_WATCHED__) return;
      v.__FSO_WATCHED__ = true;
      ["loadedmetadata", "play", "pause", "resize", "loadeddata"].forEach(type => {
        v.addEventListener(type, () => {
          if (!state.selectedMedia || state.selectedMedia === v) setSelectedMedia(v);
        }, { passive: true });
      });
    });
  }

  const mo = new MutationObserver(() => {
    clearTimeout(state.observerDebounceTimer);
    state.observerDebounceTimer = setTimeout(() => {
      watchVideoChanges();
      if ((!state.selectedMedia || !document.contains(state.selectedMedia)) && !state.targetSelectionCleared && !getConnectedMultiTargets().length) selectBestMedia();
    }, 250);
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  watchVideoChanges();


  window.addEventListener("resize", () => { scheduleDraw(); requestAnimationFrame(keepToolbarInViewport); }, { passive: true });
  window.addEventListener("scroll", scheduleDraw, { passive: true, capture: true });
  document.addEventListener("fullscreenchange", () => {
    ensureRootHost();
    setTimeout(() => {
      ensureRootHost();
      const fsVideo = document.fullscreenElement?.querySelector?.("video") || (document.fullscreenElement?.tagName === "VIDEO" ? document.fullscreenElement : null);
      if (fsVideo) setSelectedMedia(fsVideo, true);
      draw();
      if (state.chainOpen) positionChainPanel(getTargetRect());
    }, 80);
  });
  setInterval(() => {
    // Idle optimization: static composition overlays do not need a heartbeat.
    // Active analysis tools have their own loops; this only keeps panels aligned.
    const needsDraw = state.appEnabled && (state.chainOpen || state.matte !== "none");
    if (needsDraw) scheduleDraw();
  }, 1500);

  window.addEventListener("pagehide", restoreDirectFalseColor, { capture: true });
  window.addEventListener("beforeunload", restoreDirectFalseColor, { capture: true });


  let fcPg = null;
  function initFalseColorPgIntegration() {
    const NS = globalThis.CineScanFalseColor;
    if (!NS?.PresetStore || !NS?.StorageAdapter || !NS?.FalseColorEngine || !NS?.FalseColorPanel || !NS?.SplitView) return;

    const legacyFalseColorForMode = falseColorForMode;
    const legacyActiveFalseColorStops = activeFalseColorStops;
    const legacyUpdateDirectFalseColorDefinition = updateDirectFalseColorDefinition;
    const legacySetSelectedMedia = setSelectedMedia;
    const legacyDraw = draw;

    const section = root.querySelector('.fso-false-section');
    const modeSelect = $('#fso-false-color-mode');
    const editorView = $('#fso-fc-editor-view');
    const editorMount = $('#fso-fc-editor-mount');

    function clampFalseColorEditorToViewport() {
      if (!toolbar?.classList.contains('fso-fc-editor-mode')) return;
      const margin = 8;
      const rect = toolbar.getBoundingClientRect();
      const viewport = getUiViewport();
      const x = Math.min(Math.max(margin, rect.left), Math.max(margin, viewport.width - rect.width - margin));
      const y = Math.min(Math.max(margin, rect.top), Math.max(margin, viewport.height - rect.height - margin));
      placePanel(toolbar, x, y);
    }

    if (window.ResizeObserver && toolbar && toolbar.dataset.fsoFcEditorResizeWatch !== '1') {
      toolbar.dataset.fsoFcEditorResizeWatch = '1';
      new ResizeObserver(() => clampFalseColorEditorToViewport()).observe(toolbar);
    }

    function enterFalseColorEditor({ create = false } = {}) {
      if (!fcPg || !editorView || !editorMount) return;
      if (create) fcPg.createCustomScale();
      else if (!fcPg.editorOpen) fcPg.toggleEditor();
      toolbar.classList.add('fso-fc-editor-mode');
      editorView.classList.remove('fso-hidden');
      fcPg.panelClosed = false;
      fcPg.editorOpen = true;
      fcPg.precisionView = true;
      fcPg.panel?.host?.setAttribute('data-cinescan-embedded', 'true');
      fcPg.panel?.render();
      fcPg.panel?.mount();
      requestAnimationFrame(() => {
        editorView.classList.add('fso-fc-editor-visible');
        requestAnimationFrame(clampFalseColorEditorToViewport);
      });
      setTimeout(clampFalseColorEditorToViewport, 260);
      syncPgButtons();
    }

    function exitFalseColorEditor() {
      if (!editorView) return;
      editorView.classList.remove('fso-fc-editor-visible');
      toolbar.classList.remove('fso-fc-editor-mode');
      fcPg.editorOpen = false;
      fcPg.precisionView = false;
      fcPg.addingPointMode = false;
      fcPg.panel?.render();
      fcPg.panel?.mount();
      setTimeout(() => editorView.classList.add('fso-hidden'), 190);
      syncPgButtons();
    }
    if (section && modeSelect && !$('#fso-fcpg-editor-toggle')) {
      const scaleWrap = document.createElement('div');
      scaleWrap.className = 'fso-fcpg-scale-wrap';
      modeSelect.parentNode.insertBefore(scaleWrap, modeSelect);
      scaleWrap.appendChild(modeSelect);

      const extraRow = document.createElement('div');
      extraRow.className = 'fso-fcpg-extra-row';
      extraRow.innerHTML = '<button id="fso-fcpg-editor-toggle" class="fso-accent-action fso-accent-action-always" type="button">Open editor</button><button id="fso-fcpg-split-toggle" class="fso-accent-action" type="button">Split view off</button>';
      scaleWrap.insertAdjacentElement('afterend', extraRow);
    }

    const storage = new NS.StorageAdapter('cineScanFalseColorPg');
    storage.load().then(saved => {
      fcPg = {
        storage,
        store: new NS.PresetStore(saved.customPresets, saved.selectedPresetId),
        engine: new NS.FalseColorEngine({
          svgId: 'fso-direct-false-color-svg',
          filterId: 'fso-direct-false-color-filter',
          splitMaskId: 'fso-direct-false-color-split-mask'
        }),
        enabled: state.falseColorOn,
        compareMode: false,
        editorOpen: false,
        precisionView: false,
        panelClosed: false,
        addingPointMode: false,
        selectedPointId: null,
        dirty: false,
        splitPosition: 50,
        falseSide: saved.falseSide,
        refreshQueued: false,
        panel: null,
        splitView: null,
        setEnabled(next, { render = true } = {}) {
          this.enabled = Boolean(next);
          state.falseColorOn = this.enabled;
          setFalseColorIreState(this.enabled);
          if (!this.enabled) this.compareMode = false;
          const btn = $('#fso-false-color');
          if (btn) {
            btn.textContent = this.enabled ? 'False color on' : 'False color off';
            btn.classList.toggle('fso-active', this.enabled);
          }
          this.refreshFilter();
          this.splitView?.setEnabled(this.enabled && this.compareMode);
          if (render) this.panel?.render();
          const splitBtn = $('#fso-fcpg-split-toggle');
          if (splitBtn) {
            splitBtn.textContent = this.compareMode ? 'Split view on' : 'Split view off';
            splitBtn.classList.toggle('fso-active', this.compareMode);
          }
        },
        setCompareMode(next) {
          this.compareMode = Boolean(next);
          this.splitPosition = 50;
          this.splitView?.setPosition(50, { immediate: true, snap: false });
          this.engine.setSplit({ enabled: this.enabled && this.compareMode, position: 50, falseSide: this.falseSide });
          this.storage.saveSplit(50, this.falseSide);
          if (this.compareMode) this.setEnabled(true, { render: false });
          this.refreshFilter();
          this.splitView?.setPosition(50, { immediate: true, snap: false });
          this.splitView?.setEnabled(this.enabled && this.compareMode);
          this.panel?.render();
          const splitBtn = $('#fso-fcpg-split-toggle');
          if (splitBtn) {
            splitBtn.textContent = this.compareMode ? 'Split view on' : 'Split view off';
            splitBtn.classList.toggle('fso-active', this.compareMode);
          }
        },
        selectPreset(id) {
          if (!this.store.select(id)) return;
          state.falseColorMode = id;
         
          this.selectedPointId = this.store.getDefaultPointId();
          this.addingPointMode = false;
          if (this.store.current().locked && this.editorOpen) {
            this.editorOpen = false;
            this.precisionView = false;
          }
          this.storage.saveSelection(this.store);
          populateFalseColorPresetOptions();
          this.refreshFilter();
          this.panel?.render();
        },
        createCustomScale() {
          const preset = this.store.createCustomFromCurrent();
          state.falseColorMode = preset.id;
          this.selectedPointId = this.store.getDefaultPointId();
          this.editorOpen = true;
          this.precisionView = true;
          this.addingPointMode = false;
          this.markDirty();
          populateFalseColorPresetOptions();
          this.refreshFilter();
          this.panel?.render();
          return preset;
        },
        toggleEditor() {
          if (toolbar.classList.contains('fso-fc-editor-mode') && this.editorOpen) {
            exitFalseColorEditor();
            return;
          }
          if (!this.editorOpen && this.store.current().locked) {
            this.createCustomScale();
            return;
          }
          this.editorOpen = !this.editorOpen;
          this.precisionView = this.editorOpen;
          this.addingPointMode = false;
          this.panel?.render();
          syncPgButtons();
        },
        openPresetContextMenu(event) {
          const preset = this.store.current();
          if (!preset || preset.locked) return;
          event.preventDefault();
          event.stopPropagation();
          showContextMenu(event.clientX, event.clientY, [{
            label: `Delete “${preset.name}”`,
            action: () => this.deleteCustomScale()
          }]);
        },
        deleteCustomScale() {
          if (!this.store.deleteCurrent()) return;
          this.selectedPointId = this.store.getDefaultPointId();
          this.editorOpen = false;
          this.precisionView = false;
          this.addingPointMode = false;
          this.dirty = false;
          state.falseColorMode = this.store.selectedId;
          this.refreshFilter();
          this.storage.savePresets(this.store);
          populateFalseColorPresetOptions();
          this.panel?.render();
          exitFalseColorEditor();
          syncPgButtons();
        },
        markDirty() {
          this.dirty = true;
          this.panel?.updateSaveState();
        },
        presetChanged({ render = true } = {}) {
          this.markDirty();
          this.refreshFilter();
          populateFalseColorPresetOptions();
          if (render) this.panel?.render();
          else this.panel?.updateLiveScale();
        },
        async savePresets() {
          await this.storage.savePresets(this.store);
          this.dirty = false;
          this.panel?.updateSaveState();
          populateFalseColorPresetOptions();
        },
        refreshFilter() {
          updateSpectrumPreview();
          updateDirectFalseColorDefinition(true);
          if (state.falseColorOn) applyDirectFalseColor();
          else restoreDirectFalseColor();
          if (this.splitView) {
            this.splitView.setPosition(this.splitPosition, { immediate: true, snap: false });
            this.splitView.setEnabled(this.enabled && this.compareMode);
            this.splitView.update();
          }
          scheduleDraw();
          syncPgButtons();
        },
        refreshMedia() {
          this.engine.ensure();
          this.panel?.mount();
          this.splitView?.mount();
          this.splitView?.update();
        },
        scheduleRefresh() {
          if (this.refreshQueued) return;
          this.refreshQueued = true;
          requestAnimationFrame(() => {
            this.refreshQueued = false;
            this.refreshMedia();
          });
        }
      };

      fcPg.selectedPointId = fcPg.store.getDefaultPointId();
      state.falseColorMode = fcPg.store.selectedId;
     
      fcPg.engine.setPreset(fcPg.store.current());
      fcPg.engine.setSplit({ enabled: false, position: fcPg.splitPosition, falseSide: fcPg.falseSide });
      fcPg.splitView = new NS.SplitView({
        hostId: 'fso-fcpg-split-host',
        getVideo: () => {
          const direct = getDirectFalseColorTargets().find(el => el instanceof HTMLVideoElement);
          if (direct) return direct;
          return state.selectedMedia instanceof HTMLVideoElement ? state.selectedMedia : document.querySelector('video');
        },
        onPosition: position => {
          fcPg.engine.setSplit({ enabled: fcPg.compareMode, position, falseSide: fcPg.falseSide });
        },
        onSwap: () => {
          fcPg.falseSide = fcPg.falseSide === 'left' ? 'right' : 'left';
          fcPg.engine.setSplit({ enabled: fcPg.compareMode, position: fcPg.splitView.displayedPosition, falseSide: fcPg.falseSide });
          fcPg.storage.saveSplit(fcPg.splitView.targetPosition, fcPg.falseSide);
        },
        onCommit: () => {
          fcPg.splitPosition = fcPg.splitView.targetPosition;
          fcPg.storage.saveSplit(fcPg.splitPosition, fcPg.falseSide);
        }
      });
      fcPg.splitView.setPosition(50, { immediate: true, snap: false });
      fcPg.panel = new NS.FalseColorPanel({ hostId: 'fso-fcpg-panel-host', app: fcPg });
      fcPg.panel.mount = function() {
        if (!this.host) return;
        if (toolbar.classList.contains('fso-fc-editor-mode') && editorMount) {
          this.host.style.display = 'block';
          this.host.setAttribute('data-cinescan-embedded', 'true');
          if (this.host.parentNode !== editorMount) editorMount.appendChild(this.host);
        } else {
          this.host.style.display = 'none';
          this.host.removeAttribute('data-cinescan-embedded');
          if (this.host.parentNode !== root) root.appendChild(this.host);
        }
      };
      fcPg.panel.ensure();
      fcPg.refreshMedia();

      populateFalseColorPresetOptions();
      syncPgButtons();
      modeSelect.onchange = (e) => fcPg.selectPreset(e.target.value);
      modeSelect.title = 'Choose a scale. Right-click a custom preset to delete it.';
      modeSelect.addEventListener('contextmenu', event => fcPg.openPresetContextMenu(event));
      const editorBtn = $('#fso-fcpg-editor-toggle');
      if (editorBtn) editorBtn.onclick = () => enterFalseColorEditor({ create: false });
      const backBtn = $('#fso-fc-editor-back');
      if (backBtn) backBtn.onclick = () => exitFalseColorEditor();
      const splitBtn = $('#fso-fcpg-split-toggle');
      if (splitBtn) splitBtn.onclick = () => fcPg.setCompareMode(!fcPg.compareMode);

      const originalFalseClick = $('#fso-false-color').onclick;
      $('#fso-false-color').onclick = () => {
        if (fcPg) fcPg.setEnabled(!state.falseColorOn);
        else originalFalseClick?.();
      };
      updateSpectrumPreview();
      scheduleDraw();
    });

    function populateFalseColorPresetOptions() {
      if (!fcPg || !modeSelect) return;
      const current = fcPg.store.selectedId;
      modeSelect.innerHTML = '';
      fcPg.store.all().forEach(preset => {
        const option = document.createElement('option');
        option.value = preset.id;
        option.textContent = preset.name;
        modeSelect.appendChild(option);
      });
      modeSelect.value = current;
    }

    function syncPgButtons() {
      if (!fcPg) return;
      const editorBtn = $('#fso-fcpg-editor-toggle');
      if (editorBtn) {
        editorBtn.textContent = fcPg.editorOpen ? 'Close editor' : 'Open editor';
        editorBtn.classList.toggle('fso-active', fcPg.editorOpen);
      }
      const splitBtn = $('#fso-fcpg-split-toggle');
      if (splitBtn) {
        splitBtn.textContent = fcPg.compareMode ? 'Split view on' : 'Split view off';
        splitBtn.classList.toggle('fso-active', fcPg.compareMode);
      }
    }

    falseColorForMode = function(ire) {
      if (fcPg?.store) {
        const color = NS.colorAt(ire, fcPg.store.current());
        return [Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255)];
      }
      return legacyFalseColorForMode(ire);
    };

    activeFalseColorStops = function() {
      if (fcPg?.store) {
        return fcPg.store.current().points.map(point => {
          const hex = (point.color || '#ffffff').replace('#', '');
          return [
            Number(point.value),
            parseInt(hex.slice(0,2), 16),
            parseInt(hex.slice(2,4), 16),
            parseInt(hex.slice(4,6), 16)
          ];
        });
      }
      return legacyActiveFalseColorStops();
    };

    updateDirectFalseColorDefinition = function(force = false) {
      if (!fcPg?.engine || !fcPg?.store) return legacyUpdateDirectFalseColorDefinition(force);
      fcPg.engine.ensure();
      fcPg.engine.setPreset(fcPg.store.current());
      const position = fcPg.compareMode && fcPg.splitView ? fcPg.splitView.displayedPosition : fcPg.splitPosition;
      fcPg.engine.setSplit({ enabled: state.falseColorOn && fcPg.compareMode, position, falseSide: fcPg.falseSide });
      state.directFalseColorSvg = document.getElementById('fso-direct-false-color-svg');
      state.directFalseColorFilter = document.getElementById('fso-direct-false-color-filter');
      state.directFalseColorModeKey = `${fcPg.store.selectedId}:${state.falseColorOpacity}:${fcPg.compareMode}:${position}:${fcPg.falseSide}`;
    };

    setSelectedMedia = function(el, fromUser = false) {
      const result = legacySetSelectedMedia(el, fromUser);
      fcPg?.scheduleRefresh();
      return result;
    };

    draw = function() {
      const result = legacyDraw();
      fcPg?.splitView?.update();
      return result;
    };

    window.addEventListener('resize', () => { fcPg?.splitView?.update(); clampFalseColorEditorToViewport(); }, { passive: true });
    window.addEventListener('scroll', () => fcPg?.splitView?.update(), { passive: true, capture: true });
    document.addEventListener('fullscreenchange', () => requestAnimationFrame(() => { fcPg?.engine?.ensure(); fcPg?.splitView?.mount(); fcPg?.scheduleRefresh(); if (state.falseColorOn) applyDirectFalseColor(); }), true);
  }

  initFalseColorPgIntegration();

  syncIreScaleUi();
  updateSpectrumPreview();
  selectBestMedia();
  draw();
})();
