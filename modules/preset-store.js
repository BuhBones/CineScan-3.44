(() => {
  'use strict';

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
