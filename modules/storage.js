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
