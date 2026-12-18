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
