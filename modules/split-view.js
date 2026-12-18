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
