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
      :host([data-cinescan-embedded="true"]) .scale-wrap {
        width: 118px !important;
      }
      :host([data-cinescan-embedded="true"]) .scale-bar {
        width: 46px !important;
      }
      :host([data-cinescan-embedded="true"]) .color-point {
        left: 78px !important;
        width: 40px !important;
      }
      :host([data-cinescan-embedded="true"]) .color-point::before {
        left: -44px !important;
        width: 46px !important;
      }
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
