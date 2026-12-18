const CINESCAN_THEME_STORAGE_KEY = 'cinescan-theme-v1';
const CINESCAN_THEME_TOKEN_MAP = Object.freeze({
  background: '--cs-theme-background',
  panel: '--cs-theme-panel',
  'glass-cast': '--cs-theme-glass-cast',
  control: '--cs-theme-control',
  'control-hover': '--cs-theme-control-hover',
  icons: '--cs-theme-icons',
  'icon-tile': '--cs-theme-icon-tile',
  'sp-border': '--cs-theme-sp-border',
  'border-soft': '--cs-theme-border-soft',
  border: '--cs-theme-border',
  'border-strong': '--cs-theme-border-strong',
  text: '--cs-theme-text',
  'text-strong': '--cs-theme-text-strong',
  'text-muted': '--cs-theme-text-muted',
  accent: '--cs-theme-accent',
  'hyper-accent': '--cs-theme-hyper-accent',
  'status-live': '--cs-theme-status-live',
  shadow: '--cs-theme-shadow'
});
function cinescanThemeCssValue(value) {
  if (!Array.isArray(value) || value.length < 3) return '';
  const r = Math.max(0, Math.min(255, Number(value[0]) || 0));
  const g = Math.max(0, Math.min(255, Number(value[1]) || 0));
  const b = Math.max(0, Math.min(255, Number(value[2]) || 0));
  const a = Math.max(0, Math.min(100, value.length > 3 ? Number(value[3]) : 100));
  return a >= 100 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${(a / 100).toFixed(2)})`;
}
function applyStoredCinescanTheme(theme) {
  if (!theme || typeof theme !== 'object') return;
  for (const [id, cssName] of Object.entries(CINESCAN_THEME_TOKEN_MAP)) {
    const cssValue = cinescanThemeCssValue(theme[id]);
    if (cssValue) document.body.style.setProperty(cssName, cssValue);
  }
}
try {
  chrome.storage?.local?.get?.(CINESCAN_THEME_STORAGE_KEY, result => applyStoredCinescanTheme(result?.[CINESCAN_THEME_STORAGE_KEY]));
  chrome.storage?.onChanged?.addListener?.((changes, area) => {
    if (area === 'local' && changes[CINESCAN_THEME_STORAGE_KEY]?.newValue) applyStoredCinescanTheme(changes[CINESCAN_THEME_STORAGE_KEY].newValue);
  });
} catch (_) {}

const IMAGE_BANK_APP_VERSION = '0.86.0';
const COLOR_ANALYSIS_VERSION = 3;
const DEFAULT_SCROLL_DENSITY = 50;
const COLOR_CLUSTER_COUNT = 5;
const LEGACY_COLOR_TEST_MOVIE_ID = 'cinescan-hue-spectrum-test-300-v1';
const LEGACY_PRESET_COLLECTION_IDS = new Set(['c1', 'c2']);
const LEGACY_PRESET_COLLECTION_NAMES = new Set(['Window Light', 'Color Transitions']);

const movies = [];
const images = [];
let collections = [];

const tagOrders = {};

function safeStorageGet(key, fallback = null) {
  try {
    const value = window.localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch (error) {
    return fallback;
  }
}

function safeStorageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (error) {
    // The interface still works when browser storage is temporarily unavailable.
  }
}

function storedNumber(key, fallback) {
  const raw = safeStorageGet(key, null);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const customTags = new Set();

function loadStoredCustomTags() {
  try {
    const parsed = JSON.parse(safeStorageGet('imageBank.customTags', '[]'));
    if (Array.isArray(parsed)) parsed.map((tag) => String(tag || '').trim()).filter(Boolean).forEach((tag) => customTags.add(tag));
  } catch (error) {
    // An empty custom tag list is a safe fallback.
  }
}

function persistCustomTags() {
  safeStorageSet('imageBank.customTags', JSON.stringify([...customTags].sort((a, b) => a.localeCompare(b))));
}

function allTagNames() {
  const names = new Set(customTags);
  images.forEach((image) => (Array.isArray(image.tags) ? image.tags : []).forEach((tag) => {
    const cleaned = String(tag || '').trim();
    if (cleaned) names.add(cleaned);
  }));
  return [...names].sort((a, b) => a.localeCompare(b));
}

function tagColor(tag) {
  const value = String(tag || 'Tag');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue} 48% 61%)`;
}

loadStoredCustomTags();

function loadStoredCollections() {
  try {
    const parsed = JSON.parse(safeStorageGet('imageBank.collections', 'null'));
    if (!Array.isArray(parsed)) return;
    collections = parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.name === 'string')
      .filter((item) => !LEGACY_PRESET_COLLECTION_IDS.has(item.id) && !LEGACY_PRESET_COLLECTION_NAMES.has(item.name))
      .map((item) => ({ id: item.id, name: item.name, imageIds: Array.isArray(item.imageIds) ? item.imageIds : [] }));
    persistCollections();
  } catch (error) {
    // Keep the packaged defaults if saved collection data is unavailable.
  }
}

function persistCollections() {
  safeStorageSet('imageBank.collections', JSON.stringify(collections));
}

loadStoredCollections();

const MOVIE_MIN_VISIBLE_TARGET = 50;
const MOVIE_MAX_VISIBLE_TARGET = 4;
const STORED_IMAGE_ZOOM = storedNumber('imageBank.zoom', 410);
const STORED_MOVIE_ZOOM = storedNumber('imageBank.movieZoom', 0);
let movieZoomInitialized = STORED_MOVIE_ZOOM > 0;
const previousZoom = { value: storedNumber('imageBank.previousZoom', 410) };
const inputProfile = {
  platform: String(navigator.userAgentData?.platform || navigator.platform || ''),
  probableTrackpadUntil: 0
};
const IS_MAC_PLATFORM = /mac/i.test(inputProfile.platform);
const ZOOM_PROFILE_DEFINITIONS = Object.freeze({
  mac: { label: 'Mac trackpad', defaultSpeed: 1500 },
  mouse: { label: 'Mouse / wheel', defaultSpeed: 150 },
  custom: { label: 'Custom', defaultSpeed: IS_MAC_PLATFORM ? 1500 : 150 }
});
const DEFAULT_ZOOM_PROFILE = IS_MAC_PLATFORM ? 'mac' : 'mouse';
const zoomProfile = {
  id: Object.hasOwn(ZOOM_PROFILE_DEFINITIONS, safeStorageGet('imageBank.zoomProfile', DEFAULT_ZOOM_PROFILE))
    ? safeStorageGet('imageBank.zoomProfile', DEFAULT_ZOOM_PROFILE)
    : DEFAULT_ZOOM_PROFILE
};
function zoomProfileStorageKey(profileId = zoomProfile.id) {
  return `imageBank.zoomProfile.${profileId}.speed`;
}
function zoomProfileDefaultSpeed(profileId = zoomProfile.id) {
  return ZOOM_PROFILE_DEFINITIONS[profileId]?.defaultSpeed || ZOOM_PROFILE_DEFINITIONS.custom.defaultSpeed;
}
if (IS_MAC_PLATFORM) {
  const macSpeedKey = zoomProfileStorageKey('mac');
  const storedMacSpeed = Number(safeStorageGet(macSpeedKey, ''));
  if (!Number.isFinite(storedMacSpeed) || storedMacSpeed === 220) safeStorageSet(macSpeedKey, '1500');
  const storedLegacySpeed = Number(safeStorageGet('imageBank.zoomSpeed', ''));
  if (storedLegacySpeed === 220) safeStorageSet('imageBank.zoomSpeed', '1500');
}
const legacyZoomSpeed = storedNumber('imageBank.zoomSpeed', Number.NaN);
const DEFAULT_ZOOM_SPEED = zoomProfileDefaultSpeed(DEFAULT_ZOOM_PROFILE);
const zoomSpeed = {
  value: Math.max(60, Math.min(2000, storedNumber(
    zoomProfileStorageKey(zoomProfile.id),
    Number.isFinite(legacyZoomSpeed) ? legacyZoomSpeed : zoomProfileDefaultSpeed(zoomProfile.id)
  )))
};

const movieTitleDisplay = {
  showBeforeHover: safeStorageGet('imageBank.showMovieTitlesBeforeHover', 'false') === 'true'
};

const BANK_TOOLTIP_LIMIT = 30;
const BANK_TOOLTIPS = Object.freeze([
  'Double-click an image in Infinite View for the smooth centered zoom transition.',
  'Hold Space while dragging to pan the image wall without changing your selection.',
  'Use Ctrl/Cmd + scroll to zoom toward the pointer.',
  'Press Escape to move back one level. Escape on the Main Folder Grid exits the Image Bank.',
  'Right-click an image for metadata, download, tags, collections, crop, and delete controls.',
  'Right-click a Tag or Collection in the menu to delete it.',
  'Shift-click selects a range. Ctrl/Cmd-click adds or removes individual images.',
  'Press F to favorite the currently selected image.',
  'Use the arrow keys to move between images while viewing one fullscreen.',
  'Hue Spectrum analyzes the complete applicable library before applying its final color flow.',
  'Infinite View keeps cinematic pan, throw, zoom, and double-click behavior.',
  'Scroll View keeps every matching image in one continuous vertical grid.'
]);
const tooltipSettings = {
  enabled: safeStorageGet('imageBank.tooltipsEnabled', 'true') !== 'false'
};
const betaIntervalSettings = {
  enabled: false
};
let bankTipTimer = 0;
let lastBankTipRequestId = '';
let lastBankTipOpeningAt = 0;

const DEFAULT_DOUBLE_CLICK_TUNING = Object.freeze({
  moveDuration: 800,
  zoomDuration: 1710,
  zoomLead: 390
});

const doubleClickTuning = {
  moveDuration: storedNumber('imageBank.doubleClickMoveDuration', DEFAULT_DOUBLE_CLICK_TUNING.moveDuration),
  zoomDuration: storedNumber('imageBank.doubleClickZoomDuration', DEFAULT_DOUBLE_CLICK_TUNING.zoomDuration),
  zoomLead: storedNumber('imageBank.doubleClickZoomLead', DEFAULT_DOUBLE_CLICK_TUNING.zoomLead)
};

function clampDoubleClickTuning() {
  doubleClickTuning.moveDuration = Math.max(240, Math.min(1800, Math.round(doubleClickTuning.moveDuration / 10) * 10));
  doubleClickTuning.zoomDuration = Math.max(240, Math.min(2200, Math.round(doubleClickTuning.zoomDuration / 10) * 10));
  doubleClickTuning.zoomLead = Math.max(0, Math.min(400, Math.round(doubleClickTuning.zoomLead / 10) * 10));
}

clampDoubleClickTuning();

const DEFAULT_THROW_TUNING = Object.freeze({
  strength: 35,
  response: 40,
  glide: 143
});

const throwTuning = {
  strength: storedNumber('imageBank.throwStrength', DEFAULT_THROW_TUNING.strength),
  response: storedNumber('imageBank.throwResponse', DEFAULT_THROW_TUNING.response),
  glide: storedNumber('imageBank.throwGlide', DEFAULT_THROW_TUNING.glide)
};

const DEFAULT_EDGE_TUNING = Object.freeze({
  range: 32,
  resistance: 18,
  softness: 72
});

const edgeTuning = {
  range: storedNumber('imageBank.edgeRange', DEFAULT_EDGE_TUNING.range),
  resistance: storedNumber('imageBank.edgeResistance', DEFAULT_EDGE_TUNING.resistance),
  softness: storedNumber('imageBank.edgeSoftness', DEFAULT_EDGE_TUNING.softness)
};

function clampThrowTuning() {
  throwTuning.strength = Math.max(0, Math.min(300, Math.round(throwTuning.strength)));
  throwTuning.response = Math.max(0, Math.min(220, Math.round(throwTuning.response)));
  throwTuning.glide = Math.max(20, Math.min(220, Math.round(throwTuning.glide)));
}

function throwPresetText() {
  return `Image Bank throw preset — S${throwTuning.strength} R${throwTuning.response} G${throwTuning.glide}`;
}

function clampEdgeTuning() {
  edgeTuning.range = Math.max(0, Math.min(240, Math.round(edgeTuning.range)));
  edgeTuning.resistance = Math.max(0, Math.min(100, Math.round(edgeTuning.resistance)));
  edgeTuning.softness = Math.max(0, Math.min(100, Math.round(edgeTuning.softness)));
}

function edgePresetText() {
  return `Image Bank edge preset — D${edgeTuning.range} R${edgeTuning.resistance} S${edgeTuning.softness}`;
}

function doubleClickPresetText() {
  return `Image Bank double-click preset — M${doubleClickTuning.moveDuration} Z${doubleClickTuning.zoomDuration} L${doubleClickTuning.zoomLead}`;
}

clampThrowTuning();
clampEdgeTuning();

const CONTROL_PRESETS_STORAGE_KEY = 'imageBank.controlPresets';
let controlPresets = [];
const storedActiveControlPreset = safeStorageGet('imageBank.activeControlPreset', null);
let activeControlPresetId = storedActiveControlPreset === null
  ? (DEFAULT_ZOOM_PROFILE === 'mac' ? 'builtin-trackpad' : 'builtin-mouse')
  : storedActiveControlPreset;
if (activeControlPresetId === 'builtin-default') activeControlPresetId = DEFAULT_ZOOM_PROFILE === 'mac' ? 'builtin-trackpad' : 'builtin-mouse';

function loadControlPresets() {
  try {
    const parsed = JSON.parse(safeStorageGet(CONTROL_PRESETS_STORAGE_KEY, '[]'));
    if (!Array.isArray(parsed)) return;
    controlPresets = parsed
      .filter((preset) => preset && typeof preset.id === 'string' && typeof preset.name === 'string' && preset.settings)
      .map((preset) => ({ id: preset.id, name: preset.name, settings: preset.settings }));
  } catch (error) {
    controlPresets = [];
  }
}

function persistControlPresets() {
  safeStorageSet(CONTROL_PRESETS_STORAGE_KEY, JSON.stringify(controlPresets));
  safeStorageSet('imageBank.activeControlPreset', activeControlPresetId || '');
}

function currentControlSettings() {
  return {
    zoomProfile: zoomProfile.id,
    zoomSpeed: zoomSpeed.value,
    doubleClick: { ...doubleClickTuning },
    throw: { ...throwTuning },
    edge: { ...edgeTuning }
  };
}

function builtinControlSettings(profileId) {
  const normalizedProfile = profileId === 'mac' ? 'mac' : 'mouse';
  return {
    zoomProfile: normalizedProfile,
    zoomSpeed: zoomProfileDefaultSpeed(normalizedProfile),
    doubleClick: { ...DEFAULT_DOUBLE_CLICK_TUNING },
    throw: { ...DEFAULT_THROW_TUNING },
    edge: { ...DEFAULT_EDGE_TUNING }
  };
}

function controlPresetOptions() {
  return [
    ['', 'Custom current'],
    ['builtin-trackpad', 'Trackpad'],
    ['builtin-mouse', 'Mouse'],
    ...controlPresets.map((preset) => [preset.id, preset.name])
  ];
}

function applyControlPresetById(id) {
  if (!id) {
    activeControlPresetId = '';
    persistControlPresets();
    renderDrawer();
    return;
  }
  if (id === 'builtin-trackpad') {
    applyControlSettings(builtinControlSettings('mac'), id);
    toast('Trackpad controls applied');
    return;
  }
  if (id === 'builtin-mouse') {
    applyControlSettings(builtinControlSettings('mouse'), id);
    toast('Mouse controls applied');
    return;
  }
  const preset = controlPresets.find((item) => item.id === id);
  if (preset) {
    applyControlSettings(preset.settings, preset.id);
    toast(`Control preset applied: ${preset.name}`);
  }
}

function persistCurrentControlSettings() {
  safeStorageSet('imageBank.zoomProfile', zoomProfile.id);
  safeStorageSet(zoomProfileStorageKey(zoomProfile.id), String(zoomSpeed.value));
  safeStorageSet('imageBank.zoomSpeed', String(zoomSpeed.value));
  safeStorageSet('imageBank.doubleClickMoveDuration', String(doubleClickTuning.moveDuration));
  safeStorageSet('imageBank.doubleClickZoomDuration', String(doubleClickTuning.zoomDuration));
  safeStorageSet('imageBank.doubleClickZoomLead', String(doubleClickTuning.zoomLead));
  safeStorageSet('imageBank.throwStrength', String(throwTuning.strength));
  safeStorageSet('imageBank.throwResponse', String(throwTuning.response));
  safeStorageSet('imageBank.throwGlide', String(throwTuning.glide));
  safeStorageSet('imageBank.edgeRange', String(edgeTuning.range));
  safeStorageSet('imageBank.edgeResistance', String(edgeTuning.resistance));
  safeStorageSet('imageBank.edgeSoftness', String(edgeTuning.softness));
}

function markControlsAsCurrent() {
  activeControlPresetId = '';
  safeStorageSet('imageBank.activeControlPreset', '');
}

function applyControlSettings(settings, presetId = '') {
  const requestedProfile = String(settings?.zoomProfile || DEFAULT_ZOOM_PROFILE);
  zoomProfile.id = Object.hasOwn(ZOOM_PROFILE_DEFINITIONS, requestedProfile) ? requestedProfile : DEFAULT_ZOOM_PROFILE;
  zoomSpeed.value = Math.max(60, Math.min(2000, Number(settings?.zoomSpeed) || zoomProfileDefaultSpeed(zoomProfile.id)));

  doubleClickTuning.moveDuration = Number(settings?.doubleClick?.moveDuration) || DEFAULT_DOUBLE_CLICK_TUNING.moveDuration;
  doubleClickTuning.zoomDuration = Number(settings?.doubleClick?.zoomDuration) || DEFAULT_DOUBLE_CLICK_TUNING.zoomDuration;
  doubleClickTuning.zoomLead = Number(settings?.doubleClick?.zoomLead) || DEFAULT_DOUBLE_CLICK_TUNING.zoomLead;
  clampDoubleClickTuning();

  throwTuning.strength = Number(settings?.throw?.strength ?? DEFAULT_THROW_TUNING.strength);
  throwTuning.response = Number(settings?.throw?.response ?? DEFAULT_THROW_TUNING.response);
  throwTuning.glide = Number(settings?.throw?.glide ?? DEFAULT_THROW_TUNING.glide);
  clampThrowTuning();

  edgeTuning.range = Number(settings?.edge?.range ?? DEFAULT_EDGE_TUNING.range);
  edgeTuning.resistance = Number(settings?.edge?.resistance ?? DEFAULT_EDGE_TUNING.resistance);
  edgeTuning.softness = Number(settings?.edge?.softness ?? DEFAULT_EDGE_TUNING.softness);
  clampEdgeTuning();

  activeControlPresetId = presetId;
  persistCurrentControlSettings();
  persistControlPresets();
  renderDrawer();
}

function renderControlPresetOptions() {
  const options = controlPresetOptions();
  const markup = options.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('');
  els.controlPresetSelect.innerHTML = markup;
  els.mainControlPresetSelect.innerHTML = markup;
  const allowed = new Set(options.map(([value]) => value));
  if (!allowed.has(activeControlPresetId)) activeControlPresetId = '';
  els.controlPresetSelect.value = activeControlPresetId;
  els.mainControlPresetSelect.value = activeControlPresetId;
  const activeCustom = controlPresets.find((preset) => preset.id === activeControlPresetId);
  els.deleteControlPresetBtn.disabled = !activeCustom;
  const builtInLabel = activeControlPresetId === 'builtin-trackpad'
    ? 'Trackpad'
    : activeControlPresetId === 'builtin-mouse'
      ? 'Mouse'
      : '';
  els.controlsSummary.textContent = activeCustom?.name || builtInLabel || 'Custom current';
}

function saveCurrentControlPreset() {
  const suggested = controlPresets.find((preset) => preset.id === activeControlPresetId)?.name || '';
  const name = window.prompt('Name this control preset', suggested)?.trim();
  if (!name) return;
  const existing = controlPresets.find((preset) => preset.name.toLowerCase() === name.toLowerCase());
  const id = existing?.id || `control-preset-${Date.now()}`;
  const record = { id, name, settings: currentControlSettings() };
  if (existing) Object.assign(existing, record);
  else controlPresets.push(record);
  activeControlPresetId = id;
  persistControlPresets();
  renderDrawer();
  toast(`Saved control preset: ${name}`);
}

function deleteCurrentControlPreset() {
  const preset = controlPresets.find((item) => item.id === activeControlPresetId);
  if (!preset) return;
  if (!window.confirm(`Delete control preset “${preset.name}”?`)) return;
  controlPresets = controlPresets.filter((item) => item.id !== preset.id);
  activeControlPresetId = '';
  persistControlPresets();
  renderDrawer();
  toast('Control preset deleted');
}

function setZoomProfile(profileId) {
  const next = Object.hasOwn(ZOOM_PROFILE_DEFINITIONS, profileId) ? profileId : DEFAULT_ZOOM_PROFILE;
  zoomProfile.id = next;
  zoomSpeed.value = Math.max(60, Math.min(2000, storedNumber(zoomProfileStorageKey(next), zoomProfileDefaultSpeed(next))));
  markControlsAsCurrent();
  persistCurrentControlSettings();
  renderDrawer();
}

loadControlPresets();

let cineScanStudyTools = {
  falseColorOn: false,
  falseColorOpacity: .92,
  falseColorTable: null,
  overlayOn: false,
  overlay: 'thirds',
  lineOpacity: .95,
  lineWidth: 1.5,
  matte: 'none',
  matteDim: 0,
  matteEdges: false
};

const state = {
  route: 'movies',
  currentMovie: null,
  currentTag: null,
  currentCollection: null,
  selected: new Set(),
  sort: 'capture',
  search: '',
  targetColor: '#c67f55',
  activeTags: new Set(),
  undo: [],
  zoom: STORED_MOVIE_ZOOM > 0 ? STORED_MOVIE_ZOOM : 620,
  movieZoom: STORED_MOVIE_ZOOM,
  imageZoom: STORED_IMAGE_ZOOM,
  cursorX: 80,
  cursorY: 80,
  menuOpen: false,
  menuSection: 'tags',
  menuMode: 'images',
  contextMovie: null,
  contextTag: null,
  contextCollection: null,
  lastFocusedId: null,
  viewMode: ['scroll', 'paged'].includes(safeStorageGet('imageBank.viewMode', 'infinite')) ? 'scroll' : 'infinite',
  scrollDensity: Math.max(4, Math.min(200, storedNumber('imageBank.scrollDensity', storedNumber('imageBank.pageSize', DEFAULT_SCROLL_DENSITY))))
};

function isMainFolderView() {
  return state.route === 'movies' && (state.sort === 'capture' || state.sort === 'source');
}

function isMainSortImageView() {
  return state.route === 'movies' && state.sort !== 'capture' && state.sort !== 'source';
}

function usesImageCanvas() {
  return !isMainFolderView();
}

function isScrollView() {
  return usesImageCanvas() && state.viewMode === 'scroll';
}

function imageAverageColor(image) {
  const value = image?.clusterColor || image?.dominant || image?.averageColor;
  return Array.isArray(value) && value.length >= 3 ? value : [128, 128, 128];
}

const SORT_OPTION_DEFINITIONS = Object.freeze([
  ['capture', 'Capture order'],
  ['dominant', 'Color match'],
  ['spectrum', 'Hue spectrum · smooth flow'],
  ['date', 'Date capture started'],
  ['source', 'Name'],
  ['favorites', 'Favorites first']
]);
let colorAnalysisPromise = null;
const colorAnalysisPendingIds = new Set();

function sortOptionsForCurrentRoute() {
  const options = [...SORT_OPTION_DEFINITIONS];
  if (state.route === 'tag' || state.route === 'collection') options.push(['custom', 'Custom order']);
  return options;
}

function syncSortOptions() {
  const options = sortOptionsForCurrentRoute();
  const allowed = new Set(options.map(([value]) => value));
  if (!allowed.has(state.sort)) state.sort = 'capture';
  const markup = options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  if (els.sortSelect.innerHTML !== markup) els.sortSelect.innerHTML = markup;
  els.sortSelect.value = state.sort;
}

function buildMovieCaptureTimestampMap() {
  const map = new Map();
  movies.forEach((movie) => {
    const parsed = Date.parse(String(movie?.started || ''));
    map.set(movie.id, Number.isFinite(parsed) ? parsed : 0);
  });
  images.forEach((image) => {
    const value = Number(image.createdAt) || 0;
    if (value <= 0 || !image.movieId) return;
    const current = map.get(image.movieId) || 0;
    if (!current || value < current) map.set(image.movieId, value);
  });
  return map;
}

function colorSortActive() {
  return state.sort === 'dominant' || state.sort === 'spectrum';
}

function imageNeedsColorAnalysis(image) {
  return Boolean(image?.blob) && (image.colorAnalysisVersion !== COLOR_ANALYSIS_VERSION || !Array.isArray(image.clusterColor)) && !colorAnalysisPendingIds.has(image.id);
}

function imageHasCurrentColorAnalysis(image) {
  return image?.colorAnalysisVersion === COLOR_ANALYSIS_VERSION && Array.isArray(image.clusterColor);
}

function colorSortIsPreparing() {
  if (!colorSortActive()) return false;
  const targets = colorAnalysisTargetsForCurrentRoute();
  return Boolean(colorAnalysisPromise) || targets.some((image) => !imageHasCurrentColorAnalysis(image));
}

function resolvedImageSort() {
  return colorSortIsPreparing() ? 'capture' : state.sort;
}

function colorAnalysisTargetsForCurrentRoute() {
  if (state.route === 'movies') {
    const query = state.search.trim().toLowerCase();
    const visibleMovieIds = new Set(movies
      .filter((movie) => {
        const searchable = [movie.title, movie.showTitle, movie.episodeTitle, movie.seasonName, movie.episodeNumber, movie.seasonNumber, movie.source]
          .filter(Boolean).join(' ').toLowerCase();
        return !query || searchable.includes(query);
      })
      .map((movie) => movie.id));
    return images.filter((image) => visibleMovieIds.has(image.movieId));
  }

  let list = [...images];
  if (state.route === 'movie' && state.currentMovie) list = list.filter((image) => image.movieId === state.currentMovie);
  if (state.route === 'favorites') list = list.filter((image) => image.favorite);
  if (state.route === 'tag' && state.currentTag) list = list.filter((image) => image.tags.includes(state.currentTag));
  if (state.route === 'collection' && state.currentCollection) {
    const collection = collections.find((item) => item.id === state.currentCollection);
    list = (collection?.imageIds || []).map(imageById).filter(Boolean);
  }
  if (state.activeTags.size) list = list.filter((image) => [...state.activeTags].every((tag) => image.tags.includes(tag)));
  const query = state.search.trim().toLowerCase();
  if (query) {
    list = list.filter((image) => {
      const movie = movieById(image.movieId);
      const searchable = [movie?.title, movie?.showTitle, movie?.episodeTitle, movie?.source, ...(image.tags || [])]
        .filter(Boolean).join(' ').toLowerCase();
      return searchable.includes(query);
    });
  }
  return list;
}

async function ensureColorSortData() {
  if (!colorSortActive()) return;
  if (colorAnalysisPromise) return colorAnalysisPromise;
  const targets = colorAnalysisTargetsForCurrentRoute().filter(imageNeedsColorAnalysis);
  if (!targets.length) return;

  targets.forEach((image) => colorAnalysisPendingIds.add(image.id));
  colorAnalysisPromise = (async () => {
    renderDrawer();
    toast(`Analyzing color for ${targets.length} image${targets.length === 1 ? '' : 's'}…`);
    const batchSize = 4;
    for (let start = 0; start < targets.length; start += batchSize) {
      const batch = targets.slice(start, start + batchSize);
      await Promise.all(batch.map(async (image) => {
        try {
          const sampled = await clusterColorFromFile(image.blob);
          image.averageColor = sampled.averageColor;
          image.clusterColor = sampled.clusterColor;
          image.colorPalette = sampled.colorPalette;
          image.dominant = sampled.clusterColor; // compatibility with older builds
          image.dominantAnalyzed = true;
          image.colorAnalysisVersion = COLOR_ANALYSIS_VERSION;
          await persistImage(image);
        } finally {
          colorAnalysisPendingIds.delete(image.id);
        }
      }));
      await new Promise((resolve) => {
        if ('requestIdleCallback' in window) window.requestIdleCallback(resolve, { timeout: 70 });
        else window.setTimeout(resolve, 8);
      });
    }
    toast('Color sorting is ready');
  })().finally(() => {
    colorAnalysisPromise = null;
    targets.forEach((image) => colorAnalysisPendingIds.delete(image.id));
    if (colorSortActive()) {
      render();
      queueMicrotask(() => void ensureColorSortData());
    }
  });
  return colorAnalysisPromise;
}

const els = Object.fromEntries([...document.querySelectorAll('[id]')].map((element) => [element.id, element]));
let database = null;
let uiTimer = null;
let spacePanHeld = false;
const cropEditorState = {
  movieId: null,
  imageId: null,
  draft: { x: 0, y: 0, width: 1, height: 1 },
  drag: null
};

const zoomMotion = {
  frame: 0,
  targetLog: Math.log(state.zoom),
  velocity: 0,
  anchor: null,
  lastTime: 0,
  fullscreenLock: false,
  fullscreenLockUntil: 0,
  fullscreenDetentSatisfied: false,
  pendingLog: 0,
  pendingX: null,
  pendingY: null,
  releaseTimer: 0,
  focus: null,
  focusTimer: 0,
  inputActiveUntil: 0,
  panBlend: 0,
  quickSnap: false,
  wasFullscreen: false,
  flashTimer: 0,
  navFrame: 0,
  navResolve: null,
  direct: null,
  direction: 0
};

const panMotion = {
  candidate: false,
  active: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  lastTime: 0,
  velocityX: 0,
  velocityY: 0,
  samples: [],
  inertiaFrame: 0,
  suppressClickUntil: 0,
  zoomWasActive: false
};

const wheelPanMotion = {
  frame: 0,
  targetX: 0,
  targetY: 0,
  velocityX: 0,
  velocityY: 0,
  lastTime: 0,
  positionX: 0,
  positionY: 0
};

function hslToRgb(h, s, l) {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
}

function colorDistance(a, b) {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

function colorSpectrumMetrics(rgb = [0, 0, 0]) {
  const red = (Number(rgb[0]) || 0) / 255;
  const green = (Number(rgb[1]) || 0) / 255;
  const blue = (Number(rgb[2]) || 0) / 255;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  let hue = 0;
  if (delta > 0) {
    if (maximum === red) hue = 60 * (((green - blue) / delta) % 6);
    else if (maximum === green) hue = 60 * (((blue - red) / delta) + 2);
    else hue = 60 * (((red - green) / delta) + 4);
  }
  if (hue < 0) hue += 360;
  const saturation = maximum === 0 ? 0 : delta / maximum;
  const luminance = (maximum + minimum) / 2;
  return { hue, saturation, luminance };
}

function srgbChannelToLinear(value) {
  const channel = Math.max(0, Math.min(1, Number(value) || 0));
  return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(value) {
  const channel = Math.max(0, Math.min(1, Number(value) || 0));
  return channel <= .0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - .055;
}

function rgbToOklab(rgb = [0, 0, 0]) {
  const red = srgbChannelToLinear((Number(rgb[0]) || 0) / 255);
  const green = srgbChannelToLinear((Number(rgb[1]) || 0) / 255);
  const blue = srgbChannelToLinear((Number(rgb[2]) || 0) / 255);

  const l = .4122214708 * red + .5363325363 * green + .0514459929 * blue;
  const m = .2119034982 * red + .6806995451 * green + .1073969566 * blue;
  const s = .0883024619 * red + .2817188376 * green + .6299787005 * blue;
  const lRoot = Math.cbrt(l);
  const mRoot = Math.cbrt(m);
  const sRoot = Math.cbrt(s);

  return {
    L: .2104542553 * lRoot + .793617785 * mRoot - .0040720468 * sRoot,
    a: 1.9779984951 * lRoot - 2.428592205 * mRoot + .4505937099 * sRoot,
    b: .0259040371 * lRoot + .7827717662 * mRoot - .808675766 * sRoot
  };
}

function rgbToOklch(rgb = [0, 0, 0]) {
  const lab = rgbToOklab(rgb);
  const C = Math.hypot(lab.a, lab.b);
  let h = Math.atan2(lab.b, lab.a) * 180 / Math.PI;
  if (h < 0) h += 360;
  return { ...lab, C, h };
}

function oklchToRgb(L, C, h) {
  const radians = Number(h) * Math.PI / 180;
  const a = Number(C) * Math.cos(radians);
  const b = Number(C) * Math.sin(radians);
  const lRoot = Number(L) + .3963377774 * a + .2158037573 * b;
  const mRoot = Number(L) - .1055613458 * a - .0638541728 * b;
  const sRoot = Number(L) - .0894841775 * a - 1.291485548 * b;
  const l = lRoot ** 3;
  const m = mRoot ** 3;
  const s = sRoot ** 3;
  const red = 4.0767416621 * l - 3.3077115913 * m + .2309699292 * s;
  const green = -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s;
  const blue = -.0041960863 * l - .7034186147 * m + 1.707614701 * s;
  return [red, green, blue].map((channel) => Math.round(linearChannelToSrgb(channel) * 255));
}

function oklabDistance(a, b) {
  return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
}

function perceptualHueFlow(list) {
  const decorated = list.map((image, originalIndex) => ({
    image,
    originalIndex,
    color: rgbToOklch(imageAverageColor(image))
  }));
  const chromatic = decorated.filter((entry) => entry.color.C >= .025);
  const neutral = decorated.filter((entry) => entry.color.C < .025)
    .sort((a, b) => a.color.L - b.color.L || a.originalIndex - b.originalIndex);

  // Walk the OKLCH hue/lightness plane in a serpentine path. Each hue band
  // progresses smoothly through perceived lightness, then the next band runs
  // in the opposite direction so adjacent bands meet at a similar brightness.
  // This removes the old dark / light / dark jumps while preserving a clear
  // red → yellow → green → blue → violet spectrum.
  const HUE_BAND_DEGREES = 8;
  const bands = new Map();
  chromatic.forEach((entry) => {
    const band = Math.floor(entry.color.h / HUE_BAND_DEGREES);
    if (!bands.has(band)) bands.set(band, []);
    bands.get(band).push(entry);
  });

  const ordered = [];
  [...bands.keys()].sort((a, b) => a - b).forEach((band, bandIndex) => {
    const entries = bands.get(band);
    entries.sort((a, b) => {
      const flowA = a.color.L + a.color.C * .28;
      const flowB = b.color.L + b.color.C * .28;
      return flowA - flowB || a.color.h - b.color.h || a.originalIndex - b.originalIndex;
    });
    if (bandIndex % 2 === 1) entries.reverse();

    // A tiny local pass chooses the closer of the next few colors without
    // allowing the sequence to escape the active hue band.
    if (ordered.length && entries.length > 1) {
      const previous = ordered.at(-1).color;
      let closestIndex = 0;
      let closestDistance = Infinity;
      entries.slice(0, Math.min(8, entries.length)).forEach((entry, index) => {
        const distance = oklabDistance(previous, entry.color);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestIndex = index;
        }
      });
      if (closestIndex > 0) entries.unshift(entries.splice(closestIndex, 1)[0]);
    }
    ordered.push(...entries);
  });

  return [...ordered, ...neutral].map((entry) => entry.image);
}

function compareHueSpectrum(aRgb, bRgb) {
  const a = rgbToOklch(aRgb);
  const b = rgbToOklch(bRgb);
  const aNeutral = a.C < .025;
  const bNeutral = b.C < .025;
  if (aNeutral !== bNeutral) return aNeutral ? 1 : -1;
  if (aNeutral && bNeutral) return a.L - b.L;
  return a.h - b.h || a.L - b.L || a.C - b.C;
}

function movieById(id) {
  return movies.find((movie) => movie.id === id);
}

function imageById(id) {
  return images.find((image) => image.id === id);
}


function normalizeCrop(value) {
  const source = value && typeof value === 'object' ? value : {};
  const minimum = .01;
  let x = Math.max(0, Math.min(.96, Number(source.x) || 0));
  let y = Math.max(0, Math.min(.96, Number(source.y) || 0));
  let width = Math.max(minimum, Math.min(1 - x, Number(source.width) || 1));
  let height = Math.max(minimum, Math.min(1 - y, Number(source.height) || 1));
  if (x + width > 1) width = 1 - x;
  if (y + height > 1) height = 1 - y;
  return { x, y, width, height };
}

function movieCrop(movieId) {
  return normalizeCrop(movieById(movieId)?.crop);
}

function cropIsFull(value) {
  const crop = normalizeCrop(value);
  return crop.x < .0005 && crop.y < .0005 && crop.width > .999 && crop.height > .999;
}

function croppedImageAspect(image) {
  const sourceAspect = (Number(image?.width) || 16) / Math.max(1, Number(image?.height) || 10);
  const crop = movieCrop(image?.movieId);
  return sourceAspect * crop.width / crop.height;
}

function ensureImageSrc(image) {
  if (!image) return '';
  if (!image.src && image.blob) image.src = URL.createObjectURL(image.blob);
  return image.src || '';
}

function cropMediaMarkup(image, alt = 'Captured frame', loading = 'lazy', fit = 'crop') {
  if (!image) return '<div class="image-media"></div>';
  const crop = movieCrop(image.movieId);
  if (fit === 'cover') {
    const centerX = Math.max(0, Math.min(100, (crop.x + crop.width / 2) * 100));
    const centerY = Math.max(0, Math.min(100, (crop.y + crop.height / 2) * 100));
    return `<div class="image-media image-media-cover">
      <img src="${ensureImageSrc(image)}" alt="${escapeHtml(alt)}" loading="${loading}" decoding="async" style="object-position:${centerX}% ${centerY}%" />
    </div>`;
  }
  const widthPercent = 100 / crop.width;
  const heightPercent = 100 / crop.height;
  const leftPercent = -(crop.x / crop.width) * 100;
  const topPercent = -(crop.y / crop.height) * 100;
  return `<div class="image-media">
    <img src="${ensureImageSrc(image)}" alt="${escapeHtml(alt)}" loading="${loading}" decoding="async" style="width:${widthPercent}%;height:${heightPercent}%;left:${leftPercent}%;top:${topPercent}%" />
  </div>`;
}

function cloneCrop(value) {
  const crop = normalizeCrop(value);
  return { x: crop.x, y: crop.y, width: crop.width, height: crop.height };
}

function metadataResolution(image) {
  const sourceWidth = Number(image?.sourceWidth) || Number(image?.width) || 0;
  const sourceHeight = Number(image?.sourceHeight) || Number(image?.height) || 0;
  return sourceWidth && sourceHeight ? `${sourceWidth} × ${sourceHeight}` : 'Unknown';
}

function savedResolution(image) {
  const width = Number(image?.width) || 0;
  const height = Number(image?.height) || 0;
  return width && height ? `${width} × ${height}` : 'Unknown';
}

function resolutionRelationshipNote(image) {
  const sourceWidth = Number(image?.sourceWidth) || 0;
  const sourceHeight = Number(image?.sourceHeight) || 0;
  const savedWidth = Number(image?.width) || 0;
  const savedHeight = Number(image?.height) || 0;
  if (!sourceWidth || !sourceHeight || !savedWidth || !savedHeight) return '';
  const sourcePixels = sourceWidth * sourceHeight;
  const savedPixels = savedWidth * savedHeight;
  if (savedPixels > sourcePixels * 1.08) {
    return 'Retina-scaled screen capture. The larger file does not contain more video detail.';
  }
  return '';
}


function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[character]);
}

function formatDate(date) {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatBytes(bytes = 0) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

function formatBitrate(bitsPerSecond = 0) {
  const value = Number(bitsPerSecond) || 0;
  if (value <= 0) return 'Unavailable';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 1 : 2)} Mbps`;
  if (value >= 1_000) return `${Math.round(value / 1_000)} Kbps`;
  return `${Math.round(value)} bps`;
}

function playbackQualityLabel(image) {
  const total = Number(image?.totalVideoFrames) || 0;
  const dropped = Number(image?.droppedVideoFrames) || 0;
  if (!total && !dropped) return 'Unavailable';
  const percentage = total > 0 ? (dropped / total) * 100 : 0;
  return `${dropped.toLocaleString()} dropped · ${percentage.toFixed(percentage >= 1 ? 1 : 2)}%`;
}

function captureFileSize(image) {
  return Number(image?.captureFileBytes) || Number(image?.blob?.size) || 0;
}

function wakeUi() {
  document.body.classList.add('ui-awake');
  clearTimeout(uiTimer);
  if (!document.body.classList.contains('drawer-open') && !document.body.classList.contains('settings-open') && !document.body.classList.contains('menu-open')) {
    uiTimer = setTimeout(() => document.body.classList.remove('ui-awake'), 1400);
  }
}

function toast(message) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  els.toastStack.appendChild(node);
  setTimeout(() => node.remove(), 1800);
}

function dismissBankTip() {
  if (bankTipTimer) window.clearTimeout(bankTipTimer);
  bankTipTimer = 0;
  els.bankTip?.classList.remove('show');
  window.setTimeout(() => {
    if (els.bankTip && !els.bankTip.classList.contains('show')) els.bankTip.hidden = true;
  }, 260);
}

function showBankOpeningTip(openNumber) {
  if (!tooltipSettings.enabled || openNumber < 1 || openNumber > BANK_TOOLTIP_LIMIT || !els.bankTip || !els.bankTipText) return;
  const tip = BANK_TOOLTIPS[(openNumber - 1) % BANK_TOOLTIPS.length];
  els.bankTipText.textContent = `Tip ${openNumber}/${BANK_TOOLTIP_LIMIT} · ${tip}`;
  els.bankTip.hidden = false;
  requestAnimationFrame(() => els.bankTip.classList.add('show'));
  if (bankTipTimer) window.clearTimeout(bankTipTimer);
  bankTipTimer = window.setTimeout(dismissBankTip, 7600);
}

function noteBankOpenedForTooltips(requestId = '') {
  const id = String(requestId || '');
  if (id && id === lastBankTipRequestId) return;
  const now = Date.now();
  if (now - lastBankTipOpeningAt < 900) return;
  lastBankTipRequestId = id;
  lastBankTipOpeningAt = now;
  const current = Math.max(0, Math.floor(storedNumber('imageBank.bankOpenCount', 0)));
  const next = current + 1;
  safeStorageSet('imageBank.bankOpenCount', String(next));
  showBankOpeningTip(next);
}

function pushUndo(label, undoFunction) {
  state.undo.push({ label, undoFunction });
  els.undoBtn.disabled = false;
}

function undo() {
  const item = state.undo.pop();
  if (!item) return;
  item.undoFunction();
  els.undoBtn.disabled = state.undo.length === 0;
  toast(`Undid ${item.label}`);
  render();
}

function movieDisplayTitle(movie) {
  return movie?.showTitle || movie?.title || 'Movie Capture';
}

function movieDisplayDetails(movie, includeSource = true) {
  const details = [];
  const addUnique = (value) => {
    const cleaned = String(value || '').trim();
    if (!cleaned) return;
    if (details.some((item) => item.toLowerCase() === cleaned.toLowerCase())) return;
    if (cleaned.toLowerCase() === movieDisplayTitle(movie).toLowerCase()) return;
    details.push(cleaned);
  };
  addUnique(movie?.episodeTitle);
  addUnique(movie?.seasonName);
  const episodeNumber = String(movie?.episodeNumber || '').replace(/\D/g, '');
  const seasonNumber = String(movie?.seasonNumber || '').replace(/\D/g, '');
  if (episodeNumber) details.push(`E${episodeNumber}`);
  if (seasonNumber) details.push(`S${seasonNumber}`);
  if (includeSource) addUnique(movie?.source);
  return details.join(' · ');
}

function movieFullDisplayTitle(movie) {
  const primary = movieDisplayTitle(movie);
  const details = movieDisplayDetails(movie, false);
  return details ? `${primary} — ${details.replace(/ · /g, ' — ')}` : primary;
}

function routeName() {
  if (colorSortIsPreparing()) {
    const remaining = colorAnalysisTargetsForCurrentRoute().filter((image) => !imageHasCurrentColorAnalysis(image)).length;
    return `Analyzing color · ${remaining.toLocaleString()} remaining`;
  }
  if (isMainSortImageView()) return `${els?.sortSelect?.selectedOptions?.[0]?.textContent || 'Sorted Images'} · All Folders · ${images.length}`;
  if (state.route === 'movies') return 'Movie Captures';
  if (state.route === 'all') return `All Images · ${images.length}`;
  if (state.route === 'favorites') return `Favorites · ${images.filter((image) => image.favorite).length}`;
  if (state.route === 'movie') {
    const movie = movieById(state.currentMovie);
    return movie ? `${movieFullDisplayTitle(movie)} · original capture order` : 'Movie';
  }
  if (state.route === 'tag') return `Tag · ${state.currentTag}`;
  if (state.route === 'collection') {
    const collection = collections.find((item) => item.id === state.currentCollection);
    return collection ? collection.name : 'Collection';
  }
  return 'Image Bank';
}

function buildMovieImagesMap() {
  const map = new Map();
  images.forEach((image) => {
    if (!image?.movieId) return;
    if (!map.has(image.movieId)) map.set(image.movieId, []);
    map.get(image.movieId).push(image);
  });
  return map;
}

function analyzedMovieImages(movieId, imageMap) {
  return (imageMap.get(movieId) || []).filter((image) => image.colorAnalysisVersion === COLOR_ANALYSIS_VERSION && Array.isArray(image.clusterColor));
}

function movieClosestColorImage(movieId, imageMap, target) {
  const list = analyzedMovieImages(movieId, imageMap);
  if (!list.length) return null;
  return list.reduce((best, image) => !best || colorDistance(imageAverageColor(image), target) < colorDistance(imageAverageColor(best), target) ? image : best, null);
}

function movieSpectrumSummary(movieId, imageMap) {
  const list = analyzedMovieImages(movieId, imageMap);
  if (!list.length) return { neutral: true, hue: 0, saturation: 0, luminance: 0, image: null };
  let x = 0;
  let y = 0;
  let saturationTotal = 0;
  let luminanceTotal = 0;
  let saturatedCount = 0;
  list.forEach((image) => {
    const metrics = colorSpectrumMetrics(imageAverageColor(image));
    luminanceTotal += metrics.luminance;
    if (metrics.saturation < .08) return;
    const weight = Math.max(.05, metrics.saturation);
    const radians = metrics.hue * Math.PI / 180;
    x += Math.cos(radians) * weight;
    y += Math.sin(radians) * weight;
    saturationTotal += metrics.saturation;
    saturatedCount += 1;
  });
  if (!saturatedCount) {
    const luminance = luminanceTotal / list.length;
    const image = [...list].sort((a, b) => colorSpectrumMetrics(imageAverageColor(a)).luminance - colorSpectrumMetrics(imageAverageColor(b)).luminance)[Math.floor((list.length - 1) / 2)] || list[0];
    return { neutral: true, hue: 0, saturation: 0, luminance, image };
  }
  let hue = Math.atan2(y, x) * 180 / Math.PI;
  if (hue < 0) hue += 360;
  const saturation = saturationTotal / saturatedCount;
  const luminance = luminanceTotal / list.length;
  const circularDistance = (value) => {
    const metrics = colorSpectrumMetrics(imageAverageColor(value));
    const difference = Math.abs(metrics.hue - hue);
    return Math.min(difference, 360 - difference) + Math.abs(metrics.saturation - saturation) * 30;
  };
  const image = list.reduce((best, item) => !best || circularDistance(item) < circularDistance(best) ? item : best, null);
  return { neutral: false, hue, saturation, luminance, image };
}

function compareMovieSpectrum(a, b) {
  if (a.neutral !== b.neutral) return a.neutral ? 1 : -1;
  if (a.neutral && b.neutral) return a.luminance - b.luminance;
  return a.hue - b.hue || b.saturation - a.saturation || a.luminance - b.luminance;
}

function movieRepresentativeImage(movie, imageMap, target) {
  const folderImages = imageMap.get(movie.id) || [];
  if (state.sort === 'dominant') return movieClosestColorImage(movie.id, imageMap, target) || imageById(movie.cover) || folderImages[0];
  if (state.sort === 'spectrum') return movieSpectrumSummary(movie.id, imageMap).image || imageById(movie.cover) || folderImages[0];
  if (state.sort === 'favorites') return folderImages.find((image) => image.favorite) || imageById(movie.cover) || folderImages[0];
  return imageById(movie.cover) || folderImages[0];
}

function getVisibleMovies() {
  const query = state.search.trim().toLowerCase();
  const target = hexToRgb(state.targetColor);
  let list = movies.filter((movie) => {
    const searchable = [movie.title, movie.showTitle, movie.episodeTitle, movie.seasonName, movie.episodeNumber, movie.seasonNumber, movie.source]
      .filter(Boolean).join(' ').toLowerCase();
    const matchesSearch = !query || searchable.includes(query);
    return matchesSearch;
  });

  const captureTimes = buildMovieCaptureTimestampMap();
  const imageMap = buildMovieImagesMap();
  if (state.sort === 'capture') list.sort((a, b) => (captureTimes.get(b.id) || 0) - (captureTimes.get(a.id) || 0) || movieDisplayTitle(a).localeCompare(movieDisplayTitle(b)));
  if (state.sort === 'date') list.sort((a, b) => (Date.parse(b.started || '') || 0) - (Date.parse(a.started || '') || 0) || movieDisplayTitle(a).localeCompare(movieDisplayTitle(b)));
  if (state.sort === 'source') list.sort((a, b) => movieDisplayTitle(a).localeCompare(movieDisplayTitle(b), undefined, { sensitivity: 'base', numeric: true }));
  if (state.sort === 'favorites') list.sort((a, b) => {
    const favoriteCountA = (imageMap.get(a.id) || []).filter((image) => image.favorite).length + Number(Boolean(a.favorite));
    const favoriteCountB = (imageMap.get(b.id) || []).filter((image) => image.favorite).length + Number(Boolean(b.favorite));
    return favoriteCountB - favoriteCountA || (captureTimes.get(b.id) || 0) - (captureTimes.get(a.id) || 0);
  });
  if (state.sort === 'dominant') {
    list.sort((a, b) => {
      const matchA = movieClosestColorImage(a.id, imageMap, target);
      const matchB = movieClosestColorImage(b.id, imageMap, target);
      const scoreA = matchA ? colorDistance(imageAverageColor(matchA), target) : Number.POSITIVE_INFINITY;
      const scoreB = matchB ? colorDistance(imageAverageColor(matchB), target) : Number.POSITIVE_INFINITY;
      return scoreA - scoreB || movieDisplayTitle(a).localeCompare(movieDisplayTitle(b));
    });
  }
  if (state.sort === 'spectrum') {
    const summaries = new Map(list.map((movie) => [movie.id, movieSpectrumSummary(movie.id, imageMap)]));
    list.sort((a, b) => compareMovieSpectrum(summaries.get(a.id), summaries.get(b.id)) || movieDisplayTitle(a).localeCompare(movieDisplayTitle(b)));
  }
  return list;
}

function getVisibleImages() {
  let list = [...images];
  if (state.route === 'movie' && state.currentMovie) list = list.filter((image) => image.movieId === state.currentMovie);
  if (state.route === 'favorites') list = list.filter((image) => image.favorite);
  if (state.route === 'tag' && state.currentTag) list = list.filter((image) => image.tags.includes(state.currentTag));
  if (state.route === 'collection' && state.currentCollection) {
    const collection = collections.find((item) => item.id === state.currentCollection);
    list = (collection?.imageIds || []).map(imageById).filter(Boolean);
  }

  if (state.activeTags.size) {
    list = list.filter((image) => [...state.activeTags].every((tag) => image.tags.includes(tag)));
  }

  const query = state.search.trim().toLowerCase();
  if (query) {
    list = list.filter((image) => {
      const movie = movieById(image.movieId);
      const searchable = [movie?.title, movie?.showTitle, movie?.episodeTitle, movie?.seasonName, movie?.source, image.title, ...(image.tags || [])]
        .filter(Boolean).join(' ').toLowerCase();
      return searchable.includes(query);
    });
  }

  const target = hexToRgb(state.targetColor);
  const sortMode = resolvedImageSort();

  if (sortMode === 'dominant') list.sort((a, b) => colorDistance(imageAverageColor(a), target) - colorDistance(imageAverageColor(b), target));
  if (sortMode === 'spectrum') list = perceptualHueFlow(list);
  const captureTimes = buildMovieCaptureTimestampMap();
  if (sortMode === 'date') list.sort((a, b) => (captureTimes.get(b.movieId) || 0) - (captureTimes.get(a.movieId) || 0) || a.order - b.order);
  if (sortMode === 'source') list.sort((a, b) => movieDisplayTitle(movieById(a.movieId)).localeCompare(movieDisplayTitle(movieById(b.movieId)), undefined, { sensitivity: 'base', numeric: true }) || a.order - b.order);
  if (sortMode === 'favorites') list.sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || a.order - b.order);
  if (sortMode === 'capture' && state.route !== 'collection' && state.route !== 'tag') {
    if (state.route === 'movie') list.sort((a, b) => a.order - b.order);
    else list.sort((a, b) => (captureTimes.get(b.movieId) || 0) - (captureTimes.get(a.movieId) || 0) || a.order - b.order);
  }
  if (state.sort === 'custom' && state.route === 'tag' && state.currentTag) {
    const order = tagOrders[state.currentTag] || [];
    const map = new Map(order.map((id, index) => [id, index]));
    list.sort((a, b) => (map.get(a.id) ?? 999999) - (map.get(b.id) ?? 999999));
  }
  return list;
}

const CARD_ASPECT_RATIO = 16 / 10;
const MOVIE_CARD_ASPECT_RATIO = 16 / 9;
const FULLSCREEN_SNAP_RATIO = .90;
const FULLSCREEN_TOUCH_TOLERANCE = 4;

function cardFromReference(reference = null) {
  if (reference instanceof Element) return reference;
  if (typeof reference === 'string' && reference) return els.content?.querySelector(reference) || null;
  const selector = fullscreenFocusSelector();
  return selector ? els.content?.querySelector(selector) || null : null;
}

function imageAspectForCard(card) {
  if (!card) return CARD_ASPECT_RATIO;
  let image = null;

  if (card.dataset.image) {
    image = imageById(card.dataset.image);
  } else if (card.dataset.movie) {
    const movie = movieById(card.dataset.movie);
    image = imageById(movie?.cover) || images.find((item) => item.movieId === movie?.id);
  }

  if (image) return croppedImageAspect(image);
  const img = card.querySelector('img');
  const ratio = img?.naturalWidth && img?.naturalHeight ? img.naturalWidth / img.naturalHeight : CARD_ASPECT_RATIO;
  return Number.isFinite(ratio) && ratio > .05 ? ratio : CARD_ASPECT_RATIO;
}

function fullscreenZoomForCard(card) {
  const viewport = els.content?.getBoundingClientRect?.();
  const width = Math.max(1, viewport?.width || window.innerWidth);
  const height = Math.max(1, viewport?.height || window.innerHeight);
  const imageAspect = imageAspectForCard(card);

  // Grid cards stay 16:10, but contained images may be any aspect ratio. These
  // factors describe the actual visible image size produced by object-fit:contain
  // for every one pixel of tile width.
  const visibleWidthPerTile = imageAspect >= CARD_ASPECT_RATIO ? 1 : imageAspect / CARD_ASPECT_RATIO;
  const visibleHeightPerTile = imageAspect >= CARD_ASPECT_RATIO ? 1 / imageAspect : 1 / CARD_ASPECT_RATIO;

  // "Fullscreen" means the entire image is visible and one opposing pair of
  // image edges touches the viewport. This is MIN, not MAX: a cinema frame fits
  // the screen rather than overflowing and being mistaken for fullscreen.
  return Math.max(44, Math.min(width / visibleWidthPerTile, height / visibleHeightPerTile));
}

function fullscreenZoom(reference = null) {
  return fullscreenZoomForCard(cardFromReference(reference));
}

function minimumCoverZoom() {
  const grid = els.content?.querySelector('.library-grid');
  if (!grid || !grid.children.length) return 44;

  const viewport = els.content.getBoundingClientRect();
  const style = getComputedStyle(grid);
  const itemCount = grid.children.length;
  const columns = Math.max(1, Number.parseInt(style.getPropertyValue('--grid-cols'), 10) || gridColumnCount(itemCount));
  const rows = Math.max(1, Math.ceil(itemCount / columns));
  const gap = Math.max(0, Number.parseFloat(style.columnGap || style.gap) || 0);
  const widthNeeded = (Math.max(1, viewport.width) - gap * Math.max(0, columns - 1)) / columns;
  const heightNeeded = ((Math.max(1, viewport.height) - gap * Math.max(0, rows - 1)) * CARD_ASPECT_RATIO) / rows;

  // The farthest zoom-out point always leaves enough image wall to cover the
  // complete screen. This prevents the padded centering gutters from appearing
  // as black bars and makes the library's outer shape match the viewport.
  return Math.max(44, Math.ceil(widthNeeded + .75), Math.ceil(heightNeeded + .75));
}

function smallFolderItemCount() {
  if (state.route !== 'movie' || !state.currentMovie) return 0;
  return images.filter((image) => image.movieId === state.currentMovie).length;
}

function smallFolderOverviewZoom(itemCount = smallFolderItemCount()) {
  const count = Math.max(0, Number(itemCount) || 0);
  if (count < 1 || count > 2 || state.route !== 'movie' || !state.currentMovie) return null;

  const viewport = els.content?.getBoundingClientRect?.();
  const width = Math.max(1, viewport?.width || window.innerWidth);
  const height = Math.max(1, viewport?.height || window.innerHeight);
  const gap = Math.max(12, Math.min(28, width * .012));
  const columns = count === 2 ? 2 : 1;
  const folderImages = images.filter((image) => image.movieId === state.currentMovie).slice(0, count);
  const smallestAspect = Math.max(.25, Math.min(...folderImages.map((image) => croppedImageAspect(image)), CARD_ASPECT_RATIO));

  // Small folders should open as an overview, not at the old cover-the-screen
  // minimum. Leave deliberate breathing room around the complete set so the
  // user immediately understands everything that is inside the folder. The
  // height constraint uses the tallest image, so portrait captures fit too.
  const availableWidth = width * .82;
  const availableHeight = height * .70;
  const widthFit = (availableWidth - gap * Math.max(0, columns - 1)) / columns;
  const heightFit = availableHeight * smallestAspect;
  return Math.max(140, Math.floor(Math.min(widthFit, heightFit)));
}

function movieTileForVisibleTarget(targetCount) {
  const viewport = els.content?.getBoundingClientRect?.();
  const width = Math.max(1, viewport?.width || window.innerWidth);
  const height = Math.max(1, viewport?.height || window.innerHeight);
  const gap = 2;
  const viewportToCardRatio = (width / height) / MOVIE_CARD_ASPECT_RATIO;
  const columns = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, targetCount) * viewportToCardRatio)));
  const rows = Math.max(1, Math.ceil(Math.max(1, targetCount) / columns));
  const widthFit = (width - gap * Math.max(0, columns - 1)) / columns;
  const heightFit = ((height - gap * Math.max(0, rows - 1)) * MOVIE_CARD_ASPECT_RATIO) / rows;
  return Math.max(44, Math.min(widthFit, heightFit));
}

function movieMenuZoomBounds() {
  const min = movieTileForVisibleTarget(MOVIE_MIN_VISIBLE_TARGET);
  const max = movieTileForVisibleTarget(MOVIE_MAX_VISIBLE_TARGET);
  return {
    min: Math.round(Math.min(min, max)),
    fullscreen: Math.round(Math.max(min, max)),
    max: Math.round(Math.max(min, max))
  };
}

function zoomBounds(reference = null) {
  if (isMainFolderView()) return movieMenuZoomBounds();
  const fullscreen = fullscreenZoom(reference);
  const overview = smallFolderOverviewZoom();
  const minimum = overview || minimumCoverZoom();
  return {
    min: Math.min(fullscreen, minimum),
    fullscreen,
    max: Math.max(2200, Math.round(fullscreen * 3.2))
  };
}

function clampZoom(value, reference = null) {
  const bounds = zoomBounds(reference);
  return Math.max(bounds.min, Math.min(bounds.max, Number(value) || bounds.min));
}

function currentZoomTarget() {
  return Math.exp(zoomMotion.targetLog);
}

function gridColumnCount(itemCount) {
  if (itemCount <= 1) return 1;
  if (state.route === 'movie' && itemCount === 2) return 2;
  if (isMainFolderView()) {
    const viewport = els.content?.getBoundingClientRect?.();
    const width = Math.max(1, viewport?.width || window.innerWidth);
    const gap = 2;
    const tile = Math.max(1, Number(state.zoom) || movieMenuZoomBounds().min);
    const columns = Math.max(1, Math.floor((width + gap) / (tile + gap)));
    return Math.max(1, Math.min(itemCount, columns));
  }
  const viewportRatio = Math.max(.65, window.innerWidth / Math.max(1, window.innerHeight));
  const ideal = Math.sqrt(itemCount * viewportRatio / CARD_ASPECT_RATIO);
  return Math.max(1, Math.min(itemCount, Math.round(ideal)));
}

function updateGridColumns() {
  const grid = els.content.querySelector('.library-grid');
  if (!grid) return;
  grid.style.setProperty('--grid-cols', String(gridColumnCount(grid.children.length)));
  if (isScrollView()) grid.style.setProperty('--scroll-cols', String(scrollColumnCount(state.scrollDensity)));
}

function isNearFullscreenZoom(value = state.zoom, reference = null) {
  const fullscreen = fullscreenZoom(reference);
  // Once the image has reached the full-frame fit, keyboard navigation and the
  // double-click return gesture remain available during close inspection.
  return value >= fullscreen * .988;
}

function isFullscreenViewForCard(card) {
  if (!card) return false;
  const zoomValue = Math.max(state.zoom, currentZoomTarget());
  return els.content.classList.contains('fullscreen-stage') || isNearFullscreenZoom(zoomValue, card);
}

function clearDoubleClickTransitionVisuals() {
  els.content.classList.remove('double-click-animating');
  els.content.querySelectorAll('.double-click-target').forEach((item) => item.classList.remove('double-click-target'));
}

function cancelCardTransition(result = false) {
  if (zoomMotion.navFrame) cancelAnimationFrame(zoomMotion.navFrame);
  zoomMotion.navFrame = 0;
  clearDoubleClickTransitionVisuals();
  const resolve = zoomMotion.navResolve;
  zoomMotion.navResolve = null;
  if (resolve) resolve(result);
}

function cinematicEase(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function scrollPositionToCenterCard(card) {
  const viewport = els.content.getBoundingClientRect();
  const rect = card.getBoundingClientRect();
  const desiredLeft = els.content.scrollLeft + (rect.left + rect.width / 2) - (viewport.left + viewport.width / 2);
  const desiredTop = els.content.scrollTop + (rect.top + rect.height / 2) - (viewport.top + viewport.height / 2);
  return {
    left: Math.max(0, Math.min(Math.max(0, els.content.scrollWidth - els.content.clientWidth), desiredLeft)),
    top: Math.max(0, Math.min(Math.max(0, els.content.scrollHeight - els.content.clientHeight), desiredTop))
  };
}

function animateCardTransition(card, targetZoom, options = {}) {
  if (!card) return Promise.resolve(false);
  const selector = selectorForCard(card);
  const startZoom = Math.max(1, state.zoom);
  const endZoom = Math.max(1, clampZoom(targetZoom, card));
  const startLog = Math.log(startZoom);
  const endLog = Math.log(endZoom);
  const startScrollLeft = els.content.scrollLeft;
  const startScrollTop = els.content.scrollTop;
  const explicitDuration = Number(options.duration);
  const moveDuration = Math.max(160, Number(options.moveDuration) || explicitDuration || doubleClickTuning.moveDuration);
  const zoomDuration = Math.max(160, Number(options.zoomDuration) || explicitDuration || doubleClickTuning.zoomDuration);
  const zoomLead = Math.max(0, Number.isFinite(Number(options.zoomLead)) ? Number(options.zoomLead) : (explicitDuration ? 0 : doubleClickTuning.zoomLead));
  const totalDuration = Math.max(moveDuration, zoomLead + zoomDuration);

  cancelCardTransition(false);
  if (zoomMotion.frame) cancelAnimationFrame(zoomMotion.frame);
  zoomMotion.frame = 0;
  zoomMotion.direct = null;
  zoomMotion.velocity = 0;
  cancelPanInertia();
  cancelWheelPan();
  cancelFullscreenDetent();

  zoomMotion.focus = {
    selector,
    capturedZoom: state.zoom,
    startCenterX: card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2,
    startCenterY: card.getBoundingClientRect().top + card.getBoundingClientRect().height / 2
  };
  zoomMotion.anchor = null;
  zoomMotion.targetLog = endLog;
  zoomMotion.direction = Math.sign(endLog - startLog);
  zoomMotion.wasFullscreen = false;
  if (card.dataset.image) state.lastFocusedId = card.dataset.image;

  els.content.classList.add('double-click-animating');
  card.classList.add('double-click-target');

  if (options.sourceLaunch) {
    els.content.classList.add('source-launching');
    card.classList.add('source-launch-focus');
  }

  return new Promise((resolve) => {
    zoomMotion.navResolve = resolve;
    let startedAt = 0;
    const step = (time) => {
      if (!startedAt) startedAt = time;
      const elapsed = time - startedAt;
      const moveRaw = Math.max(0, Math.min(1, elapsed / moveDuration));
      const zoomRaw = Math.max(0, Math.min(1, (elapsed - zoomLead) / zoomDuration));
      const moveEase = cinematicEase(moveRaw);
      const zoomEase = cinematicEase(zoomRaw);

      state.zoom = Math.exp(startLog + (endLog - startLog) * zoomEase);
      applyZoomVisual();

      // Calculate a fresh exact center target after each zoom reflow, then move
      // toward it from the original view with one independent ease curve. This
      // avoids the old feedback loop that could jitter in larger folders.
      const centered = scrollPositionToCenterCard(card);
      els.content.scrollLeft = startScrollLeft + (centered.left - startScrollLeft) * moveEase;
      els.content.scrollTop = startScrollTop + (centered.top - startScrollTop) * moveEase;
      updateFullscreenPresentation();

      if (elapsed < totalDuration) {
        zoomMotion.navFrame = requestAnimationFrame(step);
        return;
      }

      state.zoom = endZoom;
      zoomMotion.targetLog = endLog;
      applyZoomVisual();
      const finalCenter = scrollPositionToCenterCard(card);
      els.content.scrollLeft = finalCenter.left;
      els.content.scrollTop = finalCenter.top;
      wheelPanMotion.positionX = finalCenter.left;
      wheelPanMotion.positionY = finalCenter.top;
      wheelPanMotion.targetX = finalCenter.left;
      wheelPanMotion.targetY = finalCenter.top;
      zoomMotion.navFrame = 0;
      zoomMotion.navResolve = null;
      clearDoubleClickTransitionVisuals();
      updateFullscreenPresentation();
      if (endZoom >= fullscreenZoomForCard(card) * .992) triggerFullscreenFlash(selector);
      persistActiveZoom();
      resolve(true);
    };
    zoomMotion.navFrame = requestAnimationFrame(step);
  });
}

function zoomOutFromFullscreen(card) {
  if (!card) return;
  const bounds = zoomBounds(card);
  const remembered = Number(previousZoom.value);
  const fallback = Math.max(bounds.min, Math.min(bounds.fullscreen * .58, 430));
  const target = Number.isFinite(remembered) && remembered < bounds.fullscreen * .88
    ? Math.max(bounds.min, remembered)
    : fallback;

  cancelFullscreenDetent();
  zoomMotion.wasFullscreen = false;
  els.content.classList.remove('fullscreen-stage', 'source-launching');
  els.content.querySelectorAll('.source-launch-focus').forEach((item) => item.classList.remove('source-launch-focus'));
  hideFullscreenIndicator();
  void animateCardTransition(card, target);
}

function animateCardToFullscreen(card, options = {}) {
  if (!card) return Promise.resolve(false);
  return animateCardTransition(card, fullscreenZoomForCard(card), options);
}

function cardNearestViewportPoint(clientX = window.innerWidth / 2, clientY = window.innerHeight / 2) {
  const direct = document.elementFromPoint(clientX, clientY)?.closest?.('[data-image], [data-movie]');
  if (direct && els.content.contains(direct)) return direct;

  const cards = [...els.content.querySelectorAll('[data-image], [data-movie]')];
  let closest = null;
  let closestDistance = Infinity;
  cards.forEach((card) => {
    const rect = card.getBoundingClientRect();
    if (rect.right < 0 || rect.bottom < 0 || rect.left > window.innerWidth || rect.top > window.innerHeight) return;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const insideX = clientX >= rect.left && clientX <= rect.right;
    const insideY = clientY >= rect.top && clientY <= rect.bottom;
    const distance = insideX && insideY ? 0 : Math.hypot(centerX - clientX, centerY - clientY);
    if (distance < closestDistance) {
      closest = card;
      closestDistance = distance;
    }
  });
  return closest;
}

function selectorForCard(card) {
  if (!card) return null;
  if (card.dataset.image) return `[data-image="${CSS.escape(card.dataset.image)}"]`;
  if (card.dataset.movie) return `[data-movie="${CSS.escape(card.dataset.movie)}"]`;
  return null;
}

function beginZoomFocus(clientX = window.innerWidth / 2, clientY = window.innerHeight / 2, forceNew = false) {
  const now = performance.now();
  const existing = zoomMotion.focus?.selector ? els.content.querySelector(zoomMotion.focus.selector) : null;
  const shouldCapture = forceNew || !existing || now > zoomMotion.inputActiveUntil;

  if (shouldCapture) {
    const card = cardNearestViewportPoint(clientX, clientY);
    if (card) {
      const rect = card.getBoundingClientRect();
      zoomMotion.focus = {
        selector: selectorForCard(card),
        capturedZoom: state.zoom,
        startCenterX: rect.left + rect.width / 2,
        startCenterY: rect.top + rect.height / 2
      };
    } else {
      zoomMotion.focus = null;
    }
    zoomMotion.anchor = null;
  }

  // A short focus session lets multiple wheel notches become one stable zoom.
  // The target is never recaptured between notches, which removes the small
  // repositioning jumps that were most visible close to fullscreen.
  zoomMotion.inputActiveUntil = now + 430;
  if (zoomMotion.focusTimer) clearTimeout(zoomMotion.focusTimer);
  zoomMotion.focusTimer = window.setTimeout(() => {
    if (performance.now() >= zoomMotion.inputActiveUntil && !zoomMotion.frame && !panMotion.active && !isNearFullscreenZoom()) {
      zoomMotion.focus = null;
      zoomMotion.anchor = null;
      zoomMotion.focusTimer = 0;
    }
  }, 470);
  return zoomMotion.focus;
}

function focusedCard(focusId = null, clientX = window.innerWidth / 2, clientY = window.innerHeight / 2) {
  if (focusId) return els.content.querySelector(`[data-image="${CSS.escape(focusId)}"]`);
  if (zoomMotion.focus?.selector) {
    const locked = els.content.querySelector(zoomMotion.focus.selector);
    if (locked) return locked;
  }
  return cardNearestViewportPoint(clientX, clientY);
}

function captureCinemaAnchor(clientX = window.innerWidth / 2, clientY = window.innerHeight / 2, focusId = null) {
  const viewport = els.content.getBoundingClientRect();
  const card = focusedCard(focusId, clientX, clientY);
  if (!card) {
    return {
      selector: null,
      screenX: clientX,
      screenY: clientY,
      ratioX: (els.content.scrollLeft + clientX - viewport.left) / Math.max(1, els.content.scrollWidth),
      ratioY: (els.content.scrollTop + clientY - viewport.top) / Math.max(1, els.content.scrollHeight)
    };
  }

  const rect = card.getBoundingClientRect();
  return {
    selector: selectorForCard(card),
    startLog: Math.log(Math.max(1, state.zoom)),
    startCenterX: rect.left + rect.width / 2,
    startCenterY: rect.top + rect.height / 2,
    viewportCenterX: viewport.left + viewport.width / 2,
    viewportCenterY: viewport.top + viewport.height / 2
  };
}

function fullscreenFocusSelector() {
  if (zoomMotion.anchor?.selector) return zoomMotion.anchor.selector;
  if (zoomMotion.focus?.selector) return zoomMotion.focus.selector;
  if (state.lastFocusedId) return `[data-image="${CSS.escape(state.lastFocusedId)}"]`;
  return null;
}

function smoothstep01(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function visibleImageRect(card) {
  if (!card) return null;
  const cardRect = card.getBoundingClientRect();
  if (cardRect.width <= 0 || cardRect.height <= 0) return null;
  const aspect = imageAspectForCard(card);
  const cardAspect = cardRect.width / cardRect.height;
  let width;
  let height;
  if (aspect >= cardAspect) {
    width = cardRect.width;
    height = width / aspect;
  } else {
    height = cardRect.height;
    width = height * aspect;
  }
  return {
    left: cardRect.left + (cardRect.width - width) / 2,
    top: cardRect.top + (cardRect.height - height) / 2,
    right: cardRect.left + (cardRect.width + width) / 2,
    bottom: cardRect.top + (cardRect.height + height) / 2,
    width,
    height,
    centerX: cardRect.left + cardRect.width / 2,
    centerY: cardRect.top + cardRect.height / 2
  };
}

function fullscreenMetrics(selector = fullscreenFocusSelector()) {
  const card = selector ? els.content.querySelector(selector) : null;
  const media = visibleImageRect(card);
  const viewport = els.content.getBoundingClientRect();
  if (!card || !media) return { card, media, viewport, arrived: false, touching: false, centered: false };

  const touchesHorizontal = Math.abs(media.left - viewport.left) <= FULLSCREEN_TOUCH_TOLERANCE
    && Math.abs(media.right - viewport.right) <= FULLSCREEN_TOUCH_TOLERANCE;
  const touchesVertical = Math.abs(media.top - viewport.top) <= FULLSCREEN_TOUCH_TOLERANCE
    && Math.abs(media.bottom - viewport.bottom) <= FULLSCREEN_TOUCH_TOLERANCE;
  const centered = Math.abs(media.centerX - (viewport.left + viewport.width / 2)) <= FULLSCREEN_TOUCH_TOLERANCE
    && Math.abs(media.centerY - (viewport.top + viewport.height / 2)) <= FULLSCREEN_TOUCH_TOLERANCE;
  const target = fullscreenZoomForCard(card);
  const reachedScale = state.zoom >= target * .992;
  const touching = touchesHorizontal || touchesVertical;

  return { card, media, viewport, target, touching, centered, arrived: reachedScale && centered && touching };
}

function placeFullscreenIndicator(media) {
  if (!els.fullscreenIndicator || !media) return;
  els.fullscreenIndicator.style.left = `${media.left}px`;
  els.fullscreenIndicator.style.top = `${media.top}px`;
  els.fullscreenIndicator.style.width = `${media.width}px`;
  els.fullscreenIndicator.style.height = `${media.height}px`;
}

function triggerFullscreenFlash(selector = fullscreenFocusSelector()) {
  const metrics = fullscreenMetrics(selector);
  if (!metrics.card || !metrics.media || !els.fullscreenIndicator) return;
  placeFullscreenIndicator(metrics.media);
  els.fullscreenIndicator.classList.remove('flash');
  void els.fullscreenIndicator.offsetWidth;
  els.fullscreenIndicator.classList.add('flash');
  if (zoomMotion.flashTimer) clearTimeout(zoomMotion.flashTimer);
  zoomMotion.flashTimer = window.setTimeout(() => {
    els.fullscreenIndicator.classList.remove('flash');
    zoomMotion.flashTimer = 0;
  }, 560);
}

function hideFullscreenIndicator() {
  if (!els.fullscreenIndicator) return;
  els.fullscreenIndicator.classList.remove('flash');
  els.fullscreenIndicator.style.opacity = '0';
  els.fullscreenIndicator.style.width = '0px';
  els.fullscreenIndicator.style.height = '0px';
  if (zoomMotion.flashTimer) clearTimeout(zoomMotion.flashTimer);
  zoomMotion.flashTimer = 0;
}

function updateFullscreenPresentation() {
  if (isMainFolderView() || isScrollView()) {
    els.content.classList.remove('fullscreen-stage', 'source-launching');
    els.content.querySelectorAll('.fullscreen-focus, .source-launch-focus').forEach((card) => {
      card.classList.remove('fullscreen-focus', 'source-launch-focus');
    });
    hideFullscreenIndicator();
    zoomMotion.wasFullscreen = false;
    return;
  }
  const selector = fullscreenFocusSelector();
  const metrics = fullscreenMetrics(selector);
  const arrived = metrics.arrived;
  const presentationActive = Boolean(selector && metrics.card && metrics.centered && state.zoom >= (metrics.target || Infinity) * .992);

  els.content.classList.toggle('fullscreen-stage', presentationActive);
  els.content.querySelectorAll('.fullscreen-focus').forEach((card) => card.classList.remove('fullscreen-focus'));
  if (presentationActive && metrics.card) metrics.card.classList.add('fullscreen-focus');

  if (arrived) {
    placeFullscreenIndicator(metrics.media);
    if (!zoomMotion.wasFullscreen) triggerFullscreenFlash(selector);
    if (zoomMotion.fullscreenLock && !Number.isFinite(zoomMotion.fullscreenLockUntil)) {
      zoomMotion.fullscreenLockUntil = performance.now() + 1000;
      scheduleFullscreenDetentRelease();
    }
  } else {
    hideFullscreenIndicator();
  }
  zoomMotion.wasFullscreen = arrived;
}
function applyZoomVisual() {
  const bounds = zoomBounds();
  state.zoom = clampZoom(state.zoom);
  if (isMainFolderView()) state.movieZoom = state.zoom;
  else if (!smallFolderOverviewZoom()) state.imageZoom = state.zoom;
  els.content.style.setProperty('--tile', `${state.zoom}px`);
  els.content.classList.toggle('density-tiny', state.zoom < 125);
  const grid = els.content.querySelector('.library-grid');
  if (grid) {
    grid.style.setProperty('--tile', `${state.zoom}px`);
    if (isMainFolderView()) {
      // The main folder view is a reflowing contact sheet, not a canvas that
      // flies one selected card toward the center.
      grid.style.setProperty('--grid-cols', String(gridColumnCount(grid.children.length)));
    }
  }
  els.zoomRange.min = String(bounds.min);
  els.zoomRange.max = String(bounds.max);
  els.zoomRange.value = String(state.zoom);
  updateFullscreenPresentation();
}

function persistActiveZoom() {
  if (isMainFolderView()) {
    state.movieZoom = state.zoom;
    safeStorageSet('imageBank.movieZoom', String(Math.round(state.zoom)));
  } else if (!smallFolderOverviewZoom()) {
    // The automatic 1–2 image overview is a navigation default, not a new
    // global Image Bank zoom preference.
    state.imageZoom = state.zoom;
    safeStorageSet('imageBank.zoom', String(Math.round(state.zoom)));
  }
}

function activateZoomForCurrentRoute() {
  if (isMainFolderView()) {
    const bounds = movieMenuZoomBounds();
    if (!(state.movieZoom > 0)) state.movieZoom = bounds.max;
    state.zoom = Math.max(bounds.min, Math.min(bounds.max, state.movieZoom));
  } else {
    const overview = smallFolderOverviewZoom();
    // One- and two-image folders always enter at a complete overview. The user
    // can zoom immediately from there, but never lands unexpectedly fullscreen.
    state.zoom = overview || Math.max(44, Number(state.imageZoom) || 410);
  }
  zoomMotion.targetLog = Math.log(Math.max(1, state.zoom));
  zoomMotion.velocity = 0;
  zoomMotion.anchor = null;
  zoomMotion.focus = null;
  zoomMotion.direct = null;
}

function anchorCenterTarget(anchor, zoomValue) {
  if (!anchor?.selector) return anchor;
  const fullscreenLog = Math.log(Math.max(1, fullscreenZoom(anchor.selector)));
  const zoomLog = Math.log(Math.max(1, zoomValue));
  const startLog = Math.min(anchor.startLog ?? zoomLog, fullscreenLog - .001);
  const span = Math.max(.18, fullscreenLog - startLog);

  // From a distant library view, the image under the mouse begins moving toward
  // center immediately. The movement finishes before the final fullscreen snap,
  // so the user always understands which frame is being chosen.
  const raw = (zoomLog - startLog) / span;
  const progress = smoothstep01(raw);
  return {
    selector: anchor.selector,
    screenX: anchor.startCenterX + (anchor.viewportCenterX - anchor.startCenterX) * progress,
    screenY: anchor.startCenterY + (anchor.viewportCenterY - anchor.startCenterY) * progress
  };
}

function freezeZoomAnchorForPan(clientX, clientY) {
  if (!zoomMotion.frame) return;
  const card = zoomMotion.anchor?.selector ? els.content.querySelector(zoomMotion.anchor.selector) : null;
  if (card) {
    const rect = card.getBoundingClientRect();
    zoomMotion.anchor = {
      selector: zoomMotion.anchor.selector,
      startLog: Math.log(Math.max(1, state.zoom)),
      startCenterX: rect.left + rect.width / 2,
      startCenterY: rect.top + rect.height / 2,
      viewportCenterX: rect.left + rect.width / 2,
      viewportCenterY: rect.top + rect.height / 2
    };
  } else {
    zoomMotion.anchor = captureCinemaAnchor(clientX, clientY);
  }
  zoomMotion.velocity *= .55;
  zoomMotion.panBlend = 1;
}

function shiftZoomAnchor(deltaX, deltaY) {
  const anchor = zoomMotion.anchor;
  if (!anchor) return;
  if (Number.isFinite(anchor.startCenterX)) anchor.startCenterX += deltaX;
  if (Number.isFinite(anchor.startCenterY)) anchor.startCenterY += deltaY;
  if (Number.isFinite(anchor.viewportCenterX) && panMotion.active) anchor.viewportCenterX += deltaX;
  if (Number.isFinite(anchor.viewportCenterY) && panMotion.active) anchor.viewportCenterY += deltaY;
  if (Number.isFinite(anchor.screenX)) anchor.screenX += deltaX;
  if (Number.isFinite(anchor.screenY)) anchor.screenY += deltaY;
}

function applyZoomStep(next, anchor) {
  state.zoom = clampZoom(next, anchor?.selector || null);
  applyZoomVisual();

  if (isMainFolderView()) {
    // Folder zoom only changes tile size and column count. It never selects,
    // centers, or flies a folder toward the middle of the screen.
    clampToVisualCoverage(1);
    updateFullscreenPresentation();
    return;
  }

  const resolved = anchorCenterTarget(anchor, state.zoom);

  if (resolved?.selector) {
    const card = els.content.querySelector(resolved.selector);
    if (card) {
      const rect = card.getBoundingClientRect();
      const errorX = rect.left + rect.width / 2 - resolved.screenX;
      const errorY = rect.top + rect.height / 2 - resolved.screenY;
      if (Math.abs(errorX) > .02) els.content.scrollLeft += errorX;
      if (Math.abs(errorY) > .02) els.content.scrollTop += errorY;
    }
  } else if (resolved && Number.isFinite(resolved.ratioX)) {
    const viewport = els.content.getBoundingClientRect();
    els.content.scrollLeft = resolved.ratioX * els.content.scrollWidth - (resolved.screenX - viewport.left);
    els.content.scrollTop = resolved.ratioY * els.content.scrollHeight - (resolved.screenY - viewport.top);
  }

  // Half-viewport gutters are kept only for the final few percent of the
  // full-frame move, where an outer image must be able to center. Everywhere
  // else the wall is blended back inside its real visual bounds so black
  // canvas never replaces the first/last row or column.
  const fullscreen = fullscreenZoom(anchor?.selector || null);
  const releaseSpan = Math.max(1, fullscreen * .035);
  const coverageWeight = smoothstep01((fullscreen - state.zoom) / releaseSpan);
  if (coverageWeight > 0) clampToVisualCoverage(coverageWeight);

  // Presentation must be evaluated after both centering and edge coverage.
  updateFullscreenPresentation();
}

function cancelFullscreenDetent() {
  if (zoomMotion.releaseTimer) clearTimeout(zoomMotion.releaseTimer);
  zoomMotion.releaseTimer = 0;
  zoomMotion.fullscreenLock = false;
  zoomMotion.fullscreenLockUntil = 0;
  zoomMotion.fullscreenDetentSatisfied = false;
  zoomMotion.pendingLog = 0;
  zoomMotion.pendingX = null;
  zoomMotion.pendingY = null;
}

function releaseFullscreenDetent() {
  if (zoomMotion.releaseTimer) clearTimeout(zoomMotion.releaseTimer);
  zoomMotion.releaseTimer = 0;
  zoomMotion.fullscreenLock = false;
  zoomMotion.fullscreenLockUntil = 0;
  zoomMotion.fullscreenDetentSatisfied = true;
}

function scheduleFullscreenDetentRelease() {
  if (!zoomMotion.fullscreenLock || !Number.isFinite(zoomMotion.fullscreenLockUntil)) return;
  if (zoomMotion.releaseTimer) clearTimeout(zoomMotion.releaseTimer);
  const remaining = Math.max(0, zoomMotion.fullscreenLockUntil - performance.now());
  zoomMotion.releaseTimer = window.setTimeout(releaseFullscreenDetent, remaining);
}

function armFullscreenDetent() {
  if (zoomMotion.releaseTimer) clearTimeout(zoomMotion.releaseTimer);
  zoomMotion.releaseTimer = 0;
  zoomMotion.fullscreenLock = true;
  zoomMotion.fullscreenLockUntil = Infinity;
  zoomMotion.fullscreenDetentSatisfied = false;
}

function fullscreenDetentBlocksZoomIn() {
  if (!zoomMotion.fullscreenLock) return false;
  if (!Number.isFinite(zoomMotion.fullscreenLockUntil)) return true;
  if (performance.now() < zoomMotion.fullscreenLockUntil) return true;
  releaseFullscreenDetent();
  return false;
}

function queueFullscreenInput(logStep, clientX = null, clientY = null) {
  if (logStep > 0 && fullscreenDetentBlocksZoomIn()) return;
  const bounds = zoomBounds();
  const nextLog = Math.max(Math.log(bounds.min), Math.min(Math.log(bounds.max), zoomMotion.targetLog + logStep));
  setZoom(Math.exp(nextLog), null, clientX, clientY, { bypassFullscreenSnap: logStep < 0 });
}

function finishZoom() {
  if (zoomMotion.frame) cancelAnimationFrame(zoomMotion.frame);
  zoomMotion.frame = 0;
  zoomMotion.lastTime = 0;
  zoomMotion.velocity = 0;
  const finalZoom = clampZoom(Math.exp(zoomMotion.targetLog));
  applyZoomStep(finalZoom, zoomMotion.anchor);
  if (zoomMotion.direction < 0 || finalZoom < fullscreenZoom(zoomMotion.anchor?.selector || null) * .965) {
    clampToVisualCoverage(1);
    updateFullscreenPresentation();
  }
  zoomMotion.quickSnap = false;
  zoomMotion.direct = null;
  persistActiveZoom();
  safeStorageSet('imageBank.previousZoom', String(Math.round(previousZoom.value)));
}

function animateZoom(time) {
  const elapsedMs = zoomMotion.lastTime ? Math.min(26, Math.max(4, time - zoomMotion.lastTime)) : 16;
  zoomMotion.lastTime = time;
  const dt = elapsedMs / 1000;

  if (zoomMotion.direct) {
    if (!zoomMotion.direct.startedAt) zoomMotion.direct.startedAt = time;
    const raw = Math.max(0, Math.min(1, (time - zoomMotion.direct.startedAt) / zoomMotion.direct.duration));
    // Quintic smootherstep gives double-click zoom zero velocity at both ends,
    // avoiding the abrupt launch and stop of the older short cubic transition.
    const eased = raw * raw * raw * (raw * (raw * 6 - 15) + 10);
    const nextLog = zoomMotion.direct.startLog + (zoomMotion.direct.endLog - zoomMotion.direct.startLog) * eased;
    applyZoomStep(Math.exp(nextLog), zoomMotion.anchor);
    if (raw >= 1) {
      finishZoom();
      return;
    }
    zoomMotion.frame = requestAnimationFrame(animateZoom);
    return;
  }

  const currentLog = Math.log(Math.max(1, state.zoom));
  const distance = zoomMotion.targetLog - currentLog;
  const blendingWithPan = panMotion.candidate || panMotion.active || zoomMotion.panBlend > .01;

  // A fast, critically damped zoom. Fullscreen recognition completes quickly,
  // but the locked image center remains continuous on every animation frame.
  const stiffness = blendingWithPan ? 72 : zoomMotion.quickSnap ? 210 : 132;
  const damping = blendingWithPan ? 28 : zoomMotion.quickSnap ? 30 : 23;
  zoomMotion.velocity += distance * stiffness * dt;
  zoomMotion.velocity *= Math.exp(-damping * dt);
  if (!panMotion.candidate && !panMotion.active) zoomMotion.panBlend = Math.max(0, zoomMotion.panBlend - dt * 6.5);

  let nextLog = currentLog + zoomMotion.velocity * dt;
  if ((distance > 0 && nextLog > zoomMotion.targetLog) || (distance < 0 && nextLog < zoomMotion.targetLog)) {
    nextLog = zoomMotion.targetLog;
    zoomMotion.velocity = 0;
  }
  applyZoomStep(Math.exp(nextLog), zoomMotion.anchor);

  if (Math.abs(distance) < .00022 && Math.abs(zoomMotion.velocity) < .0018) {
    finishZoom();
    return;
  }
  zoomMotion.frame = requestAnimationFrame(animateZoom);
}

function setZoom(value, focusId = null, clientX = null, clientY = null, options = {}) {
  if (zoomMotion.navFrame || zoomMotion.navResolve) cancelCardTransition(false);
  els.content.classList.remove('source-launching');
  els.content.querySelectorAll('.source-launch-focus').forEach((item) => item.classList.remove('source-launch-focus'));
  const x = clientX ?? window.innerWidth / 2;
  const y = clientY ?? window.innerHeight / 2;

  if (isMainFolderView()) {
    const current = currentZoomTarget();
    const next = clampZoom(value);
    zoomMotion.focus = null;
    zoomMotion.anchor = null;
    zoomMotion.direction = Math.sign(Math.log(Math.max(1, next)) - Math.log(Math.max(1, current)));
    zoomMotion.targetLog = Math.log(next);
    zoomMotion.direct = options.direct ? {
      startedAt: 0,
      startLog: Math.log(Math.max(1, state.zoom)),
      endLog: Math.log(Math.max(1, next)),
      duration: Number(options.duration) || 360
    } : null;
    if (!zoomMotion.frame) zoomMotion.frame = requestAnimationFrame(animateZoom);
    return;
  }

  if (focusId) {
    const explicit = els.content.querySelector(`[data-image="${CSS.escape(focusId)}"]`);
    if (explicit) {
      const rect = explicit.getBoundingClientRect();
      zoomMotion.focus = {
        selector: selectorForCard(explicit),
        capturedZoom: state.zoom,
        startCenterX: rect.left + rect.width / 2,
        startCenterY: rect.top + rect.height / 2
      };
      zoomMotion.inputActiveUntil = performance.now() + 430;
    }
  } else if (!zoomMotion.focus) {
    beginZoomFocus(x, y);
  }

  const wantedCard = focusedCard(focusId, x, y);
  const wantedSelector = selectorForCard(wantedCard);
  const bounds = zoomBounds(wantedCard);
  const current = currentZoomTarget();
  let next = clampZoom(value, wantedCard);
  const direction = Math.sign(Math.log(Math.max(1, next)) - Math.log(Math.max(1, current)));

  if (direction < 0) cancelFullscreenDetent();
  if (state.route !== 'movies' && direction > 0 && !options.skipFullscreenDetent) {
    const atFullscreen = state.zoom >= bounds.fullscreen * .988 || current >= bounds.fullscreen * .995;
    if (fullscreenDetentBlocksZoomIn()) return;
    if (atFullscreen && !zoomMotion.fullscreenDetentSatisfied) {
      zoomMotion.fullscreenLock = true;
      zoomMotion.fullscreenLockUntil = performance.now() + 1000;
      scheduleFullscreenDetentRelease();
      return;
    }
  }

  if (options.forceFullscreen) next = bounds.fullscreen;

  // Every aspect ratio owns its own full-frame target. As soon as the visible
  // image approaches contact with one opposing pair of viewport edges, finish
  // the last part as one clean snap. Zooming outward never traps the user.
  const shouldSnap = state.route !== 'movies' && (Boolean(options.forceFullscreen)
    || (!options.bypassFullscreenSnap
      && direction > 0
      && current < bounds.fullscreen
      && next >= bounds.fullscreen * FULLSCREEN_SNAP_RATIO));

  if (shouldSnap) {
    if (current < bounds.fullscreen * .88) previousZoom.value = Math.max(zoomBounds(wantedCard).min, current);
    next = bounds.fullscreen;
    zoomMotion.quickSnap = true;
    if (!options.skipFullscreenDetent) armFullscreenDetent();
  } else if (direction < 0) {
    zoomMotion.quickSnap = false;
    zoomMotion.wasFullscreen = false;
    els.content.classList.remove('fullscreen-stage');
  }

  const useDirectTransition = Boolean(options.direct || options.forceFullscreen || shouldSnap);
  if (useDirectTransition) {
    zoomMotion.direct = {
      startedAt: 0,
      startLog: Math.log(Math.max(1, state.zoom)),
      endLog: Math.log(Math.max(1, next)),
      duration: Number(options.duration) || (options.forceFullscreen ? 560 : options.direct ? 620 : 280)
    };
    zoomMotion.velocity = 0;
  } else {
    zoomMotion.direct = null;
  }

  const anchorIsUsable = zoomMotion.anchor?.selector && wantedSelector === zoomMotion.anchor.selector;
  if (!anchorIsUsable || focusId || options.forceNewAnchor) {
    zoomMotion.anchor = captureCinemaAnchor(x, y, focusId);
  }

  zoomMotion.direction = direction;
  zoomMotion.targetLog = Math.log(next);
  if (wantedCard?.dataset.image) state.lastFocusedId = wantedCard.dataset.image;
  if (!zoomMotion.frame) zoomMotion.frame = requestAnimationFrame(animateZoom);
}
function releaseFullscreenLockIfReady() {
  return true;
}

function relativeZoom(factor, clientX = null, clientY = null) {
  const x = clientX ?? window.innerWidth / 2;
  const y = clientY ?? window.innerHeight / 2;
  beginZoomFocus(x, y);
  const current = currentZoomTarget();
  const fullscreen = fullscreenZoom();
  let logFactor = Math.log(factor);
  if (state.route !== 'movies' && logFactor > 0 && current >= fullscreen * .995) logFactor *= .38;
  const bypass = logFactor < 0;
  setZoom(current * Math.exp(logFactor), null, x, y, { bypassFullscreenSnap: bypass });
}

function currentFullscreenCard() {
  const selector = fullscreenFocusSelector();
  const candidate = selector ? els.content.querySelector(selector) : null;
  if (candidate) {
    const rect = candidate.getBoundingClientRect();
    const viewport = els.content.getBoundingClientRect();
    const visible = rect.right > viewport.left && rect.left < viewport.right
      && rect.bottom > viewport.top && rect.top < viewport.bottom;
    if (visible) return candidate;
  }
  return cardNearestViewportPoint(window.innerWidth / 2, window.innerHeight / 2);
}

function directionalFullscreenCard(direction) {
  const cards = gridCardsForNavigation();
  const current = currentFullscreenCard();
  if (!current || !cards.includes(current)) return null;

  const currentTop = current.offsetTop;
  const currentLeft = current.offsetLeft;
  const currentCenterX = currentLeft + current.offsetWidth / 2;
  const rowTolerance = Math.max(4, current.offsetHeight * .18);

  if (direction === 'left' || direction === 'right') {
    const sameRow = cards.filter((card) => Math.abs(card.offsetTop - currentTop) <= rowTolerance);
    const candidates = sameRow.filter((card) => direction === 'left'
      ? card.offsetLeft < currentLeft - 1
      : card.offsetLeft > currentLeft + 1);
    candidates.sort((a, b) => direction === 'left'
      ? b.offsetLeft - a.offsetLeft
      : a.offsetLeft - b.offsetLeft);
    return candidates[0] || null;
  }

  const verticalCandidates = cards.filter((card) => direction === 'up'
    ? card.offsetTop < currentTop - rowTolerance
    : card.offsetTop > currentTop + rowTolerance);
  if (!verticalCandidates.length) return null;

  const targetTop = direction === 'up'
    ? Math.max(...verticalCandidates.map((card) => card.offsetTop))
    : Math.min(...verticalCandidates.map((card) => card.offsetTop));
  const targetRow = verticalCandidates.filter((card) => Math.abs(card.offsetTop - targetTop) <= rowTolerance);
  targetRow.sort((a, b) => {
    const aCenter = a.offsetLeft + a.offsetWidth / 2;
    const bCenter = b.offsetLeft + b.offsetWidth / 2;
    return Math.abs(aCenter - currentCenterX) - Math.abs(bCenter - currentCenterX);
  });
  return targetRow[0] || null;
}

function navigateFullscreen(direction) {
  const current = currentFullscreenCard();
  if (!current || !isFullscreenViewForCard(current)) return false;
  const target = directionalFullscreenCard(direction);
  if (!target) return true;
  void animateCardToFullscreen(target, { duration: 320 });
  return true;
}
function cancelPanInertia() {
  if (panMotion.inertiaFrame) cancelAnimationFrame(panMotion.inertiaFrame);
  panMotion.inertiaFrame = 0;
}

function cancelWheelPan() {
  if (wheelPanMotion.frame) cancelAnimationFrame(wheelPanMotion.frame);
  wheelPanMotion.frame = 0;
  wheelPanMotion.lastTime = 0;
  wheelPanMotion.velocityX = 0;
  wheelPanMotion.velocityY = 0;
  wheelPanMotion.positionX = els.content.scrollLeft;
  wheelPanMotion.positionY = els.content.scrollTop;
  wheelPanMotion.targetX = wheelPanMotion.positionX;
  wheelPanMotion.targetY = wheelPanMotion.positionY;
}

function animateWheelPan(time) {
  const elapsedMs = wheelPanMotion.lastTime ? Math.min(25, Math.max(4, time - wheelPanMotion.lastTime)) : 16;
  wheelPanMotion.lastTime = time;
  const dt = elapsedMs / 1000;
  const limits = scrollLimits();
  wheelPanMotion.targetX = Math.max(limits.minX, Math.min(limits.maxX, wheelPanMotion.targetX));
  wheelPanMotion.targetY = Math.max(limits.minY, Math.min(limits.maxY, wheelPanMotion.targetY));

  // Critically damped virtual scrolling turns stepped wheel notches into one
  // continuous horizontal or vertical movement without overshoot.
  const omega = 17;
  const distanceX = wheelPanMotion.targetX - wheelPanMotion.positionX;
  const distanceY = wheelPanMotion.targetY - wheelPanMotion.positionY;
  wheelPanMotion.velocityX += (omega * omega * distanceX - 2 * omega * wheelPanMotion.velocityX) * dt;
  wheelPanMotion.velocityY += (omega * omega * distanceY - 2 * omega * wheelPanMotion.velocityY) * dt;
  wheelPanMotion.positionX = Math.max(limits.minX, Math.min(limits.maxX, wheelPanMotion.positionX + wheelPanMotion.velocityX * dt));
  wheelPanMotion.positionY = Math.max(limits.minY, Math.min(limits.maxY, wheelPanMotion.positionY + wheelPanMotion.velocityY * dt));

  const beforeX = els.content.scrollLeft;
  const beforeY = els.content.scrollTop;
  els.content.scrollLeft = wheelPanMotion.positionX;
  els.content.scrollTop = wheelPanMotion.positionY;
  const movedX = els.content.scrollLeft - beforeX;
  const movedY = els.content.scrollTop - beforeY;
  if (zoomMotion.frame) shiftZoomAnchor(-movedX, -movedY);

  if (Math.hypot(distanceX, distanceY) < .12 && Math.hypot(wheelPanMotion.velocityX, wheelPanMotion.velocityY) < 1.2) {
    els.content.scrollLeft = wheelPanMotion.targetX;
    els.content.scrollTop = wheelPanMotion.targetY;
    wheelPanMotion.positionX = wheelPanMotion.targetX;
    wheelPanMotion.positionY = wheelPanMotion.targetY;
    wheelPanMotion.frame = 0;
    wheelPanMotion.lastTime = 0;
    wheelPanMotion.velocityX = 0;
    wheelPanMotion.velocityY = 0;
    return;
  }
  wheelPanMotion.frame = requestAnimationFrame(animateWheelPan);
}

function queueWheelPan(deltaX, deltaY) {
  cancelPanInertia();
  if (!wheelPanMotion.frame) {
    wheelPanMotion.positionX = els.content.scrollLeft;
    wheelPanMotion.positionY = els.content.scrollTop;
    wheelPanMotion.targetX = wheelPanMotion.positionX;
    wheelPanMotion.targetY = wheelPanMotion.positionY;
    wheelPanMotion.velocityX = 0;
    wheelPanMotion.velocityY = 0;
    wheelPanMotion.lastTime = 0;
  }
  const limits = scrollLimits();
  wheelPanMotion.targetX = Math.max(limits.minX, Math.min(limits.maxX, wheelPanMotion.targetX + deltaX));
  wheelPanMotion.targetY = Math.max(limits.minY, Math.min(limits.maxY, wheelPanMotion.targetY + deltaY));
  if (!wheelPanMotion.frame) wheelPanMotion.frame = requestAnimationFrame(animateWheelPan);
}

function visualGridBounds() {
  const grid = els.content.querySelector('.library-grid');
  const viewport = els.content.getBoundingClientRect();
  if (!grid) {
    return {
      left: 0,
      top: 0,
      right: els.content.scrollWidth,
      bottom: els.content.scrollHeight,
      width: els.content.scrollWidth,
      height: els.content.scrollHeight,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height
    };
  }

  const rect = grid.getBoundingClientRect();
  const style = getComputedStyle(grid);
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const paddingBottom = Number.parseFloat(style.paddingBottom) || 0;
  const left = els.content.scrollLeft + rect.left - viewport.left + paddingLeft;
  const top = els.content.scrollTop + rect.top - viewport.top + paddingTop;
  const right = els.content.scrollLeft + rect.right - viewport.left - paddingRight;
  const bottom = els.content.scrollTop + rect.bottom - viewport.top - paddingBottom;

  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    viewportWidth: viewport.width,
    viewportHeight: viewport.height
  };
}

function scrollLimits() {
  if (isMainFolderView() || isScrollView()) {
    // The main folder grid / Scroll View owns a true top-left origin. A short library never
    // gets centered inside synthetic half-screen gutters.
    return {
      minX: 0,
      maxX: Math.max(0, els.content.scrollWidth - els.content.clientWidth),
      minY: 0,
      maxY: Math.max(0, els.content.scrollHeight - els.content.clientHeight)
    };
  }

  const bounds = visualGridBounds();
  let minX = bounds.left;
  let maxX = bounds.right - bounds.viewportWidth;
  let minY = bounds.top;
  let maxY = bounds.bottom - bounds.viewportHeight;

  // minimumCoverZoom normally guarantees both ranges are valid. Centering is a
  // safe fallback for a single filtered result or a resize between frames.
  if (maxX < minX) minX = maxX = (bounds.left + bounds.right - bounds.viewportWidth) / 2;
  if (maxY < minY) minY = maxY = (bounds.top + bounds.bottom - bounds.viewportHeight) / 2;

  const rawMaxX = Math.max(0, els.content.scrollWidth - els.content.clientWidth);
  const rawMaxY = Math.max(0, els.content.scrollHeight - els.content.clientHeight);
  minX = Math.max(0, Math.min(rawMaxX, minX));
  maxX = Math.max(minX, Math.min(rawMaxX, maxX));
  minY = Math.max(0, Math.min(rawMaxY, minY));
  maxY = Math.max(minY, Math.min(rawMaxY, maxY));
  return { minX, maxX, minY, maxY };
}

function clampToVisualCoverage(weight = 1) {
  const limits = scrollLimits();
  const currentX = els.content.scrollLeft;
  const currentY = els.content.scrollTop;
  const targetX = Math.max(limits.minX, Math.min(limits.maxX, currentX));
  const targetY = Math.max(limits.minY, Math.min(limits.maxY, currentY));
  const amount = Math.max(0, Math.min(1, weight));
  els.content.scrollLeft = currentX + (targetX - currentX) * amount;
  els.content.scrollTop = currentY + (targetY - currentY) * amount;
  return {
    movedX: els.content.scrollLeft - currentX,
    movedY: els.content.scrollTop - currentY,
    targetX,
    targetY
  };
}

function edgeProximity(position, minimum, maximum, delta, softZone) {
  if (!delta || maximum <= minimum || softZone <= 0) return 0;
  const distance = delta < 0 ? position - minimum : maximum - position;
  return 1 - smoothstep01(distance / Math.max(1, softZone));
}

function applyPanDelta(deltaX, deltaY, options = {}) {
  const limits = scrollLimits();
  const speed = Number(options.speed) || 0;
  const inertia = Boolean(options.inertia);
  const beforeX = els.content.scrollLeft;
  const beforeY = els.content.scrollTop;

  // Direct grabbing stays one-to-one all the way to the final image. Edge
  // shaping is reserved for released throws so the library never feels empty.
  const baseZone = edgeTuning.range > 0 ? 18 + edgeTuning.range * 3.8 : 0;
  const speedExpansion = inertia ? Math.min(Math.max(window.innerWidth, window.innerHeight) * .42, speed * edgeTuning.range * 1.7) : 0;
  const zoneX = inertia ? baseZone + speedExpansion : 0;
  const zoneY = inertia ? baseZone + speedExpansion : 0;
  const proximityX = edgeProximity(beforeX, limits.minX, limits.maxX, deltaX, zoneX);
  const proximityY = edgeProximity(beforeY, limits.minY, limits.maxY, deltaY, zoneY);
  const resistance = edgeTuning.resistance / 100;
  const factorX = inertia ? Math.max(.025, 1 - proximityX * resistance * .985) : 1;
  const factorY = inertia ? Math.max(.025, 1 - proximityY * resistance * .985) : 1;
  const requestedX = beforeX + deltaX * factorX;
  const requestedY = beforeY + deltaY * factorY;

  els.content.scrollLeft = Math.max(limits.minX, Math.min(limits.maxX, requestedX));
  els.content.scrollTop = Math.max(limits.minY, Math.min(limits.maxY, requestedY));

  return {
    factorX,
    factorY,
    proximityX,
    proximityY,
    movedX: els.content.scrollLeft - beforeX,
    movedY: els.content.scrollTop - beforeY,
    hitXEdge: requestedX < limits.minX || requestedX > limits.maxX,
    hitYEdge: requestedY < limits.minY || requestedY > limits.maxY,
    atXEdge: els.content.scrollLeft <= limits.minX + .5 || els.content.scrollLeft >= limits.maxX - .5,
    atYEdge: els.content.scrollTop <= limits.minY + .5 || els.content.scrollTop >= limits.maxY - .5
  };
}

function canPanFromEvent(event) {
  if (event.button === 1 || spacePanHeld) return true;
  if (event.button !== 0) return false;
  const onReorderableImage = event.target.closest('.image-card') && (state.route === 'tag' || state.route === 'collection');
  return !onReorderableImage;
}

function beginPan(event) {
  if (!canPanFromEvent(event)) return;
  cancelPanInertia();
  cancelWheelPan();
  panMotion.candidate = true;
  panMotion.active = false;
  panMotion.pointerId = event.pointerId;
  panMotion.startX = panMotion.lastX = event.clientX;
  panMotion.startY = panMotion.lastY = event.clientY;
  panMotion.lastTime = performance.now();
  panMotion.velocityX = 0;
  panMotion.velocityY = 0;
  panMotion.zoomWasActive = Boolean(zoomMotion.frame);
  panMotion.samples = [{ x: event.clientX, y: event.clientY, time: panMotion.lastTime }];
}

function movePan(event) {
  if (!panMotion.candidate || event.pointerId !== panMotion.pointerId) return;
  const totalX = event.clientX - panMotion.startX;
  const totalY = event.clientY - panMotion.startY;
  if (!panMotion.active && Math.hypot(totalX, totalY) > 5) {
    panMotion.active = true;
    try { els.content.setPointerCapture(event.pointerId); } catch (error) { /* Pointer capture is optional. */ }
    els.content.classList.add('is-panning');
    hideHoverTitle();
    if (state.menuOpen) closeCursorMenu(true);
    if (panMotion.zoomWasActive || zoomMotion.frame) {
      freezeZoomAnchorForPan(event.clientX, event.clientY);
    }
  }
  if (!panMotion.active) return;

  event.preventDefault();
  const now = performance.now();
  const elapsed = Math.max(8, now - panMotion.lastTime);
  const deltaX = event.clientX - panMotion.lastX;
  const deltaY = event.clientY - panMotion.lastY;
  const scrollDeltaX = -deltaX;
  const scrollDeltaY = -deltaY;
  const result = applyPanDelta(scrollDeltaX, scrollDeltaY);

  // If zoom is still settling, move its anchor by the exact amount the image
  // wall moved on screen. This creates a quick handoff instead of a tug-of-war.
  if (zoomMotion.frame) shiftZoomAnchor(-result.movedX, -result.movedY);

  panMotion.velocityX = panMotion.velocityX * .54 + (scrollDeltaX / elapsed) * .46;
  panMotion.velocityY = panMotion.velocityY * .54 + (scrollDeltaY / elapsed) * .46;
  panMotion.lastX = event.clientX;
  panMotion.lastY = event.clientY;
  panMotion.lastTime = now;
  panMotion.samples.push({ x: event.clientX, y: event.clientY, time: now });
  panMotion.samples = panMotion.samples.filter((sample) => now - sample.time <= 130);
}

function releasePanVelocity() {
  const now = performance.now();
  const recent = panMotion.samples.filter((sample) => now - sample.time <= 120);
  if (recent.length < 2) return;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const elapsed = Math.max(16, last.time - first.time);
  const rawX = -(last.x - first.x) / elapsed;
  const rawY = -(last.y - first.y) / elapsed;
  const rawSpeed = Math.hypot(rawX, rawY);

  if (rawSpeed < .045 || throwTuning.strength <= 0) {
    panMotion.velocityX = 0;
    panMotion.velocityY = 0;
    return;
  }

  // Strength scales the entire release. Response changes how sharply quick
  // gestures separate from slow gestures while preserving the 2D throw angle.
  const strengthMultiplier = throwTuning.strength / 100;
  const responseExponent = .62 + throwTuning.response * .007;
  const speedBoost = Math.min(6.2, Math.pow(rawSpeed, responseExponent) * 1.45);
  const gain = (.58 + speedBoost) * strengthMultiplier;
  panMotion.velocityX = rawX * gain;
  panMotion.velocityY = rawY * gain;
}

function runPanInertia(time) {
  const previousTime = panMotion.lastTime || time;
  const elapsed = Math.min(34, Math.max(8, time - previousTime));
  panMotion.lastTime = time;
  const speed = Math.hypot(panMotion.velocityX, panMotion.velocityY);
  const result = applyPanDelta(
    panMotion.velocityX * elapsed,
    panMotion.velocityY * elapsed,
    { inertia: true, speed }
  );

  if (zoomMotion.frame) shiftZoomAnchor(-result.movedX, -result.movedY);

  const glideOffset = throwTuning.glide - 100;
  const baseFriction = Math.max(.82, Math.min(.972, .895 + glideOffset * .00062));
  const fastThrowCoast = Math.max(.035, Math.min(.10, .082 + glideOffset * .00008));
  const frameFriction = Math.min(.994, baseFriction + Math.min(fastThrowCoast, speed * .0135));
  const friction = Math.pow(frameFriction, elapsed / 16.67);
  const softness = edgeTuning.softness / 100;
  const edgeBrakeX = 1 - result.proximityX * softness * .58;
  const edgeBrakeY = 1 - result.proximityY * softness * .58;
  panMotion.velocityX *= friction * edgeBrakeX;
  panMotion.velocityY *= friction * edgeBrakeY;

  // The approach curve does most of the slowing. At contact, Stop Softness
  // controls how rounded the final landing feels without hiding the last row.
  if (result.hitXEdge) panMotion.velocityX *= Math.max(0, (1 - softness) * .34);
  if (result.hitYEdge) panMotion.velocityY *= Math.max(0, (1 - softness) * .34);
  if (result.atXEdge && Math.abs(result.movedX) < .05) panMotion.velocityX = 0;
  if (result.atYEdge && Math.abs(result.movedY) < .05) panMotion.velocityY = 0;

  if (Math.hypot(panMotion.velocityX, panMotion.velocityY) < .018) {
    panMotion.inertiaFrame = 0;
    return;
  }
  panMotion.inertiaFrame = requestAnimationFrame(runPanInertia);
}

function endPan(event) {
  if (!panMotion.candidate || (event.pointerId != null && event.pointerId !== panMotion.pointerId)) return;
  const wasActive = panMotion.active;
  panMotion.candidate = false;
  panMotion.active = false;
  panMotion.pointerId = null;
  els.content.classList.remove('is-panning');
  if (!wasActive) return;

  panMotion.suppressClickUntil = performance.now() + 320;
  if (performance.now() - panMotion.lastTime > 95) {
    panMotion.velocityX = 0;
    panMotion.velocityY = 0;
  } else {
    releasePanVelocity();
  }
  panMotion.samples = [];
  panMotion.lastTime = performance.now();
  zoomMotion.panBlend = Math.max(zoomMotion.panBlend, .72);
  if (Math.hypot(panMotion.velocityX, panMotion.velocityY) >= .018) {
    panMotion.inertiaFrame = requestAnimationFrame(runPanInertia);
  }
}

function shouldSuppressCardClick() {
  return performance.now() < panMotion.suppressClickUntil;
}

function render() {
  if (isMainFolderView() && !movieZoomInitialized) {
    const bounds = movieMenuZoomBounds();
    state.movieZoom = bounds.max;
    state.zoom = bounds.max;
    zoomMotion.targetLog = Math.log(bounds.max);
    movieZoomInitialized = true;
  }
  renderDrawer();
  renderContent();
  renderCursorMenu();
  void ensureColorSortData();
}

function renderDrawer() {
  els.movieCount.textContent = movies.length;
  els.allCount.textContent = images.length;
  els.favCount.textContent = images.filter((image) => image.favorite).length;
  const settingsOpen = els.settingsDrawer.classList.contains('open');
  els.drawerSubtitle.textContent = settingsOpen ? 'Settings' : routeName();
  els.routeHint.textContent = routeName();
  els.closeSettingsBtn.classList.toggle('hidden', !settingsOpen);
  els.settingsBtn.classList.toggle('active', settingsOpen);
  const movieMenu = isMainFolderView();
  document.body.classList.toggle('movie-menu-route', movieMenu);
  document.body.classList.toggle('show-movie-titles', movieTitleDisplay.showBeforeHover);
  els.showMovieTitlesToggle.checked = movieTitleDisplay.showBeforeHover;
  els.showTooltipsToggle.checked = tooltipSettings.enabled;
  els.betaIntervalsToggle.checked = betaIntervalSettings.enabled;
  els.backBtn.classList.toggle('hidden', movieMenu);
  els.zoomRange.disabled = false;
  els.zoomInBtn.disabled = false;
  els.zoomOutBtn.disabled = false;
  els.undoBtn.disabled = state.undo.length === 0;
  syncSortOptions();
  els.searchInput.value = state.search;
  els.colorPicker.value = state.targetColor;
  els.colorSortSection.classList.toggle('hidden', state.sort !== 'dominant');
  const imageViewChoicesVisible = usesImageCanvas();
  els.viewModeSection.classList.toggle('hidden', !imageViewChoicesVisible);
  els.viewModeSelect.value = state.viewMode;
  els.pageSizeRow.classList.toggle('hidden', state.viewMode !== 'scroll');
  els.pageSizeSelect.value = String(state.scrollDensity);
  els.zoomDock.classList.toggle('hidden', isScrollView());
  els.zoomRange.disabled = isScrollView();
  els.zoomInBtn.disabled = isScrollView();
  els.zoomOutBtn.disabled = isScrollView();
  els.zoomRange.value = state.zoom;
  renderControlPresetOptions();
  els.zoomProfileSelect.value = zoomProfile.id;
  els.zoomSpeedRange.value = zoomSpeed.value;
  els.zoomSpeedValue.value = `${Math.round(zoomSpeed.value)}%`;
  els.zoomSpeedSummary.textContent = `${Math.round(zoomSpeed.value)}%`;
  els.doubleClickMoveRange.value = doubleClickTuning.moveDuration;
  els.doubleClickZoomRange.value = doubleClickTuning.zoomDuration;
  els.doubleClickLeadRange.value = doubleClickTuning.zoomLead;
  els.doubleClickMoveValue.value = `${doubleClickTuning.moveDuration} ms`;
  els.doubleClickZoomValue.value = `${doubleClickTuning.zoomDuration} ms`;
  els.doubleClickLeadValue.value = `${doubleClickTuning.zoomLead} ms`;
  els.doubleClickReadback.textContent = `M${doubleClickTuning.moveDuration} · Z${doubleClickTuning.zoomDuration} · L${doubleClickTuning.zoomLead}`;
  els.doubleClickSummary.textContent = `M${doubleClickTuning.moveDuration} · Z${doubleClickTuning.zoomDuration} · L${doubleClickTuning.zoomLead}`;
  els.throwStrengthRange.value = throwTuning.strength;
  els.throwResponseRange.value = throwTuning.response;
  els.throwGlideRange.value = throwTuning.glide;
  els.throwStrengthValue.value = throwTuning.strength;
  els.throwResponseValue.value = throwTuning.response;
  els.throwGlideValue.value = throwTuning.glide;
  els.throwReadback.textContent = `S${throwTuning.strength} · R${throwTuning.response} · G${throwTuning.glide}`;
  els.throwSummary.textContent = `S${throwTuning.strength} · R${throwTuning.response} · G${throwTuning.glide}`;
  els.edgeRangeRange.value = edgeTuning.range;
  els.edgeResistanceRange.value = edgeTuning.resistance;
  els.edgeSoftnessRange.value = edgeTuning.softness;
  els.edgeRangeValue.value = edgeTuning.range;
  els.edgeResistanceValue.value = edgeTuning.resistance;
  els.edgeSoftnessValue.value = edgeTuning.softness;
  els.edgeReadback.textContent = `D${edgeTuning.range} · R${edgeTuning.resistance} · S${edgeTuning.softness}`;
  els.edgeSummary.textContent = `D${edgeTuning.range} · R${edgeTuning.resistance} · S${edgeTuning.softness}`;

  document.querySelectorAll('[data-route]').forEach((button) => button.classList.toggle('active', button.dataset.route === state.route));

  const tagNames = allTagNames();
  els.filterTags.innerHTML = tagNames.map((tag) => `
    <button class="chip ${state.activeTags.has(tag) ? 'active' : ''}" data-filter-tag="${escapeHtml(tag)}">
      <i class="chip-dot" style="background:${tagColor(tag)}"></i>${escapeHtml(tag)}
    </button>`).join('') || '<div class="storage-status">No tags yet.</div>';

  els.collectionNav.innerHTML = collections.map((collection) => `
    <button class="list-item ${state.route === 'collection' && state.currentCollection === collection.id ? 'active' : ''}" data-collection="${collection.id}">
      <span>${escapeHtml(collection.name)}</span><small>${collection.imageIds.length}</small>
    </button>`).join('') || '<div class="storage-status">No collections yet.</div>';

  els.tagNav.innerHTML = tagNames.map((tag) => `
    <button class="list-item ${state.route === 'tag' && state.currentTag === tag ? 'active' : ''}" data-tag-route="${escapeHtml(tag)}">
      <span>${escapeHtml(tag)}</span><small>${images.filter((image) => image.tags.includes(tag)).length}</small>
    </button>`).join('') || '<div class="storage-status">No tags yet.</div>';
}

function renderContent() {
  if (isMainFolderView()) renderMovies();
  else renderImages({ globalSort: isMainSortImageView() });
  applyZoomVisual();

  // Half-viewport gutters let even the first and last frame center perfectly.
  // The normal library origin is offset by the same amount, so the gutters are
  // invisible until the user intentionally throws or zooms to an outer edge.
  const canvasKey = isMainFolderView()
    ? `movies:${state.sort}`
    : `${state.route}:${state.currentMovie || state.currentTag || state.currentCollection || ''}:${state.sort}:${state.viewMode}:${state.scrollDensity}`;
  if (els.content.dataset.canvasKey !== canvasKey) {
    els.content.dataset.canvasKey = canvasKey;
    if (isMainFolderView() || isScrollView()) {
      els.content.scrollLeft = 0;
      els.content.scrollTop = 0;
    } else {
      els.content.scrollLeft = els.content.clientWidth / 2;
      els.content.scrollTop = els.content.clientHeight / 2;
    }
    clampToVisualCoverage(1);
    wheelPanMotion.positionX = els.content.scrollLeft;
    wheelPanMotion.positionY = els.content.scrollTop;
    wheelPanMotion.targetX = els.content.scrollLeft;
    wheelPanMotion.targetY = els.content.scrollTop;
  }
  renderCursorMenu();
}

function renderMovies() {
  const list = getVisibleMovies();
  const imageMap = buildMovieImagesMap();
  const target = hexToRgb(state.targetColor);
  if (!list.length) {
    els.content.innerHTML = '<div class="empty"><div><strong>No captures yet</strong>Play a video with Timeline Capture turned on. Each video will appear here as its own folder.</div></div>';
    return;
  }

  els.content.innerHTML = `<div class="library-grid movie-grid" style="--tile:${state.zoom}px;--grid-cols:${gridColumnCount(list.length)}">${list.map((movie) => {
    const cover = movieRepresentativeImage(movie, imageMap, target);
    const primaryTitle = movieDisplayTitle(movie);
    const secondaryTitle = String(movie.episodeTitle || '').trim();
    const titleLength = [...primaryTitle].length;
    const titleClass = titleLength > 100 ? 'title-ultra-long' : titleLength > 68 ? 'title-very-long' : titleLength > 38 ? 'title-long' : '';
    return `<article class="movie-card" data-movie="${movie.id}" data-aspect="1.7777778" style="--image-aspect:16 / 9">
      ${cropMediaMarkup(cover, movie.title, 'lazy', 'cover')}
      <div class="movie-title ${titleClass}"><strong>${escapeHtml(primaryTitle)}</strong>${secondaryTitle && secondaryTitle.toLowerCase() !== primaryTitle.toLowerCase() ? `<span>${escapeHtml(secondaryTitle)}</span>` : ''}</div>
    </article>`;
  }).join('')}</div>`;

  els.content.querySelectorAll('.movie-card').forEach((card) => {
    const movie = movieById(card.dataset.movie);
    card.addEventListener('click', (event) => {
      if (shouldSuppressCardClick()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      closeCursorMenu();
      navigate('movie', movie.id);
    });
    card.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.menuMode = 'movie';
      state.contextMovie = movie.id;
      state.cursorX = event.clientX;
      state.cursorY = event.clientY;
      state.menuOpen = true;
      document.body.classList.add('menu-open');
      renderCursorMenu();
    });
  });
}

function renderImages({ globalSort = false } = {}) {
  const allImages = getVisibleImages();
  if (!allImages.length) {
    els.content.innerHTML = '<div class="empty"><div><strong>No images match</strong>Clear the search or turn off a tag.</div></div>';
      return;
  }

  const list = allImages;
  const reorderable = !globalSort && !isScrollView() && (state.route === 'tag' || state.route === 'collection');
  const gridClass = isScrollView() ? 'library-grid image-grid scroll-grid' : 'library-grid image-grid infinite-grid';
  const scrollColumns = scrollColumnCount(state.scrollDensity);
  els.content.innerHTML = `<div class="${gridClass}" style="--tile:${state.zoom}px;--grid-cols:${gridColumnCount(list.length)};--scroll-cols:${scrollColumns}">${list.map((image, index) => {
    return `
    <article class="image-card ${state.selected.has(image.id) ? 'selected' : ''}" data-image="${image.id}" data-aspect="${croppedImageAspect(image)}" style="--image-aspect:${croppedImageAspect(image)}" draggable="${reorderable}">
      ${cropMediaMarkup(image, 'Captured frame', index < 32 ? 'eager' : 'lazy')}
      <div class="select-dot" aria-hidden="true"></div>
      <div class="image-meta"><time>${escapeHtml(image.timecode)}</time><span class="tag-dots">${image.tags.slice(0, 5).map((tag) => `<i style="background:${tagColor(tag)}"></i>`).join('')}</span></div>
    </article>`;
  }).join('')}</div>`;

  bindImageCards(list, reorderable);
  applyCineScanStudyTools();
}



function scrollColumnCount(targetVisible = DEFAULT_SCROLL_DENSITY) {
  const visible = Math.max(4, Math.min(200, Number(targetVisible) || DEFAULT_SCROLL_DENSITY));
  const viewportRatio = Math.max(.75, Math.min(3, window.innerWidth / Math.max(1, window.innerHeight)));
  return Math.max(2, Math.min(20, Math.round(Math.sqrt(visible * 9 * viewportRatio / 16))));
}

function bindImageCards(list, reorderable) {
  let dragId = null;
  els.content.querySelectorAll('.image-card').forEach((card) => {
    const image = imageById(card.dataset.image);
    let clickTimer = null;
    card.addEventListener('click', (event) => {
      event.stopPropagation();
      if (shouldSuppressCardClick()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (event.detail !== 1) return;
      const clickData = {
        id: card.dataset.image,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey
      };
      clickTimer = setTimeout(() => {
        closeCursorMenu(false);
        const id = clickData.id;
        if (clickData.shiftKey && state.selected.size) {
          const orderedIds = list.map((item) => item.id);
          const rawAnchor = orderedIds.indexOf([...state.selected].at(-1));
          const anchor = rawAnchor >= 0 ? rawAnchor : orderedIds.indexOf(id);
          const target = orderedIds.indexOf(id);
          const safeFrom = Math.min(anchor, target);
          const safeTo = Math.max(anchor, target);
          orderedIds.slice(safeFrom, safeTo + 1).forEach((itemId) => state.selected.add(itemId));
        } else if (clickData.metaKey || clickData.ctrlKey) {
          state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
        } else if (state.selected.size === 1 && state.selected.has(id)) {
          state.selected.clear();
        } else {
          state.selected.clear();
          state.selected.add(id);
        }
        refreshSelectionVisuals();
      }, 185);
    });
    card.addEventListener('dblclick', (event) => {
      if (shouldSuppressCardClick()) return;
      if (isScrollView()) { toast('Switch to Infinite View for cinematic double-click zoom'); return; }
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(clickTimer);
      closeCursorMenu(false);
      if (isFullscreenViewForCard(card)) {
        zoomOutFromFullscreen(card);
      } else {
        void animateCardToFullscreen(card);
      }
    });
    card.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const id = card.dataset.image;
      if (!state.selected.has(id)) {
        state.selected.clear();
        state.selected.add(id);
      }
      state.menuMode = 'images';
      state.cursorX = event.clientX;
      state.cursorY = event.clientY;
      state.menuOpen = true;
      document.body.classList.add('menu-open');
      refreshSelectionVisuals();
      renderCursorMenu();
    });

    if (reorderable) {
      card.addEventListener('dragstart', () => {
        dragId = card.dataset.image;
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        dragId = null;
        card.classList.remove('dragging');
        document.querySelectorAll('.drag-over').forEach((element) => element.classList.remove('drag-over'));
      });
      card.addEventListener('dragover', (event) => {
        event.preventDefault();
        card.classList.add('drag-over');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', (event) => {
        event.preventDefault();
        card.classList.remove('drag-over');
        if (!dragId || dragId === card.dataset.image) return;
        if (state.route === 'collection') reorderCollection(dragId, card.dataset.image);
        if (state.route === 'tag') reorderTagView(dragId, card.dataset.image);
      });
    }
  });
}

function ensureBankFalseColorFilter() {
  let svg = document.getElementById('bank-study-false-color-svg');
  if (!svg) {
    const ns = 'http://www.w3.org/2000/svg';
    svg = document.createElementNS(ns, 'svg');
    svg.id = 'bank-study-false-color-svg';
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;left:-9999px;top:-9999px;';
    const defs = document.createElementNS(ns, 'defs');
    const filter = document.createElementNS(ns, 'filter');
    filter.id = 'bank-study-false-color-filter';
    filter.setAttribute('x', '0'); filter.setAttribute('y', '0');
    filter.setAttribute('width', '100%'); filter.setAttribute('height', '100%');
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const luma = document.createElementNS(ns, 'feColorMatrix');
    luma.setAttribute('in', 'SourceGraphic');
    luma.setAttribute('type', 'matrix');
    luma.setAttribute('values', '0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0');
    luma.setAttribute('result', 'bankLuma');
    const transfer = document.createElementNS(ns, 'feComponentTransfer');
    transfer.setAttribute('in', 'bankLuma'); transfer.setAttribute('result', 'bankMapped');
    ['R','G','B'].forEach((channel) => {
      const fn = document.createElementNS(ns, `feFunc${channel}`);
      fn.setAttribute('type', 'table'); fn.dataset.bankChannel = channel; transfer.appendChild(fn);
    });
    const alpha = document.createElementNS(ns, 'feFuncA'); alpha.setAttribute('type', 'identity'); transfer.appendChild(alpha);
    const mix = document.createElementNS(ns, 'feComposite');
    mix.setAttribute('in', 'bankMapped'); mix.setAttribute('in2', 'SourceGraphic'); mix.setAttribute('operator', 'arithmetic');
    mix.setAttribute('k1', '0'); mix.setAttribute('k4', '0');
    filter.append(luma, transfer, mix); defs.appendChild(filter); svg.appendChild(defs); document.body.appendChild(svg);
  }
  const filter = svg.querySelector('#bank-study-false-color-filter');
  const table = cineScanStudyTools.falseColorTable;
  if (filter && table) {
    filter.querySelectorAll('[data-bank-channel]').forEach((fn) => {
      const values = table[fn.dataset.bankChannel];
      if (Array.isArray(values)) fn.setAttribute('tableValues', values.join(' '));
    });
    const mix = filter.querySelector('feComposite');
    const opacity = Math.max(0, Math.min(1, Number(cineScanStudyTools.falseColorOpacity) || .92));
    if (mix) { mix.setAttribute('k2', String(opacity)); mix.setAttribute('k3', String(1 - opacity)); }
  }
}

function studyLineColor() {
  const alpha = Math.max(.08, Math.min(1, Number(cineScanStudyTools.lineOpacity) || .95));
  return `rgba(255,255,255,${alpha})`;
}

function overlayBackground(type) {
  const c = studyLineColor();
  const w = Math.max(1, Math.min(4, Number(cineScanStudyTools.lineWidth) || 1.5));
  const lineX = (p) => `linear-gradient(90deg, transparent calc(${p}% - ${w/2}px), ${c} calc(${p}% - ${w/2}px), ${c} calc(${p}% + ${w/2}px), transparent calc(${p}% + ${w/2}px))`;
  const lineY = (p) => `linear-gradient(0deg, transparent calc(${p}% - ${w/2}px), ${c} calc(${p}% - ${w/2}px), ${c} calc(${p}% + ${w/2}px), transparent calc(${p}% + ${w/2}px))`;
  const map = {
    thirds: [lineX(33.333), lineX(66.666), lineY(33.333), lineY(66.666)],
    center: [lineX(50), lineY(50)],
    grid: [lineX(25), lineX(50), lineX(75), lineY(25), lineY(50), lineY(75)],
    safe: [lineX(5), lineX(95), lineY(5), lineY(95), lineX(10), lineX(90), lineY(10), lineY(90)],
    diagonals: [`linear-gradient(45deg, transparent calc(50% - ${w/2}px), ${c} calc(50% - ${w/2}px), ${c} calc(50% + ${w/2}px), transparent calc(50% + ${w/2}px))`, `linear-gradient(-45deg, transparent calc(50% - ${w/2}px), ${c} calc(50% - ${w/2}px), ${c} calc(50% + ${w/2}px), transparent calc(50% + ${w/2}px))`]
  };
  if (type === 'all') return [...map.thirds, ...map.center, ...map.diagonals, ...map.safe].join(',');
  return (map[type] || map.thirds).join(',');
}

function ensureBankStudyLayer(media, className) {
  let layer = media.querySelector(`:scope > .${className}`);
  if (!layer) { layer = document.createElement('div'); layer.className = className; media.appendChild(layer); }
  return layer;
}

function applyBankMatteLayer(media, layer) {
  layer.innerHTML = '';
  const aspect = Number.parseFloat(cineScanStudyTools.matte);
  if (!aspect || aspect <= 0 || cineScanStudyTools.matte === 'none') { layer.style.display = 'none'; return; }
  layer.style.display = 'block';
  const rect = media.getBoundingClientRect();
  const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
  let frameW = w, frameH = w / aspect;
  if (frameH > h) { frameH = h; frameW = h * aspect; }
  const left = (w - frameW) / 2, top = (h - frameH) / 2;
  const alpha = Math.max(0, Math.min(1, Number(cineScanStudyTools.matteDim) / 100));
  const shade = `rgba(0,0,0,${alpha})`;
  const pieces = [
    [0,0,w,top], [0,top+frameH,w,h-(top+frameH)], [0,top,left,frameH], [left+frameW,top,w-(left+frameW),frameH]
  ];
  pieces.forEach(([x,y,pw,ph]) => {
    if (pw <= 0 || ph <= 0) return;
    const item = document.createElement('i');
    item.style.cssText = `left:${x}px;top:${y}px;width:${pw}px;height:${ph}px;background:${shade};`;
    layer.appendChild(item);
  });
  if (cineScanStudyTools.matteEdges) {
    const frame = document.createElement('i');
    frame.style.cssText = `left:${left}px;top:${top}px;width:${frameW}px;height:${frameH}px;border:1.5px solid rgba(255,255,255,.9);box-sizing:border-box;`;
    layer.appendChild(frame);
  }
}

function applyCineScanStudyTools() {
  if (cineScanStudyTools.falseColorOn) ensureBankFalseColorFilter();
  els.content.querySelectorAll('.image-card').forEach((card) => {
    const selected = state.selected.has(card.dataset.image);
    card.classList.toggle('bank-study-active', selected);
    const media = card.querySelector('.image-media');
    const img = media?.querySelector('img');
    if (!media || !img) return;
    img.style.removeProperty('filter');
    img.style.removeProperty('-webkit-filter');
    if (selected && cineScanStudyTools.falseColorOn && cineScanStudyTools.falseColorTable) {
      img.style.setProperty('filter', 'url("#bank-study-false-color-filter")', 'important');
      img.style.setProperty('-webkit-filter', 'url("#bank-study-false-color-filter")', 'important');
    }
    const overlay = ensureBankStudyLayer(media, 'bank-study-overlay-layer');
    if (selected && cineScanStudyTools.overlayOn && cineScanStudyTools.overlay !== 'custom') {
      overlay.style.display = 'block';
      overlay.style.backgroundImage = overlayBackground(cineScanStudyTools.overlay);
    } else { overlay.style.display = 'none'; overlay.style.backgroundImage = ''; }
    const matte = ensureBankStudyLayer(media, 'bank-study-matte-layer');
    if (selected) applyBankMatteLayer(media, matte); else matte.style.display = 'none';
  });
}

function refreshSelectionVisuals() {
  els.content.querySelectorAll('.image-card').forEach((card) => {
    card.classList.toggle('selected', state.selected.has(card.dataset.image));
  });
  applyCineScanStudyTools();
}

function showHoverTitle(title, meta) {
  els.hoverTitle.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(meta)}</span>`;
  els.hoverTitle.classList.add('show');
}

function hideHoverTitle() {
  els.hoverTitle.classList.remove('show');
}

function openDrawer() {
  closeCursorMenu();
  closeSettings();
  els.drawer.classList.add('open');
  els.drawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  wakeUi();
}

function closeDrawer() {
  closeSettings();
  els.drawer.classList.remove('open');
  els.drawer.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
  wakeUi();
}

function openSettings() {
  closeCursorMenu();
  if (!els.drawer.classList.contains('open')) {
    els.drawer.classList.add('open');
    els.drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
  }
  els.settingsDrawer.classList.add('open');
  els.settingsDrawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('settings-open');
  renderDrawer();
  wakeUi();
}

function closeSettings() {
  els.settingsDrawer.classList.remove('open');
  els.settingsDrawer.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('settings-open');
  renderDrawer();
  wakeUi();
}

function closeCursorMenu(clearSelection = false) {
  state.menuOpen = false;
  state.contextMovie = null;
  state.contextTag = null;
  state.contextCollection = null;
  if (clearSelection) state.selected.clear();
  els.cursorMenu.classList.remove('show');
  els.cursorMenu.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('menu-open');
}

function positionCursorMenu() {
  const padding = 8;
  const rect = els.cursorMenu.getBoundingClientRect();
  let x = state.cursorX + 10;
  let y = state.cursorY + 10;
  if (x + rect.width > window.innerWidth - padding) x = state.cursorX - rect.width - 10;
  if (y + rect.height > window.innerHeight - padding) y = state.cursorY - rect.height - 10;
  els.cursorMenu.style.left = `${Math.max(padding, x)}px`;
  els.cursorMenu.style.top = `${Math.max(padding, y)}px`;
}

function renderCursorMenu() {
  if (!state.menuOpen) {
    els.cursorMenu.classList.remove('show');
    return;
  }

  if (state.menuMode === 'tag-admin') {
    const tag = String(state.contextTag || '');
    if (!tag || !allTagNames().includes(tag)) return closeCursorMenu();
    const count = images.filter((image) => image.tags.includes(tag)).length;
    els.cursorMenu.innerHTML = `
      <div class="cursor-head"><span class="cursor-admin-title">${escapeHtml(tag)}</span><button class="small-btn" data-cursor-close>×</button></div>
      <div class="cursor-admin-copy">${count} ${count === 1 ? 'image uses' : 'images use'} this tag.</div>
      <div class="cursor-danger-zone"><button class="cursor-delete-action" data-delete-tag>Delete tag</button></div>`;
    els.cursorMenu.classList.add('show');
    els.cursorMenu.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(positionCursorMenu);
    return;
  }

  if (state.menuMode === 'collection-admin') {
    const collection = collections.find((item) => item.id === state.contextCollection);
    if (!collection) return closeCursorMenu();
    const count = collection.imageIds.length;
    els.cursorMenu.innerHTML = `
      <div class="cursor-head"><span class="cursor-admin-title">${escapeHtml(collection.name)}</span><button class="small-btn" data-cursor-close>×</button></div>
      <div class="cursor-admin-copy">${count} ${count === 1 ? 'image is' : 'images are'} in this collection. Deleting the collection will not delete its images.</div>
      <div class="cursor-danger-zone"><button class="cursor-delete-action" data-delete-collection>Delete collection</button></div>`;
    els.cursorMenu.classList.add('show');
    els.cursorMenu.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(positionCursorMenu);
    return;
  }

  if (state.menuMode === 'movie') {
    const movie = movieById(state.contextMovie);
    if (!movie) return closeCursorMenu();
    els.cursorMenu.innerHTML = `
      <div class="cursor-head"><span>${escapeHtml(movie.title)}</span><button class="small-btn" data-cursor-close>×</button></div>
      <div class="cursor-actions" style="grid-template-columns:repeat(2,1fr)">
        <button class="cursor-action ${movie.favorite ? 'active' : ''}" data-movie-favorite title="Favorite">♥</button>
        <button class="cursor-action" data-movie-open title="Open">↗</button>
      </div>`;
    els.cursorMenu.classList.add('show');
    els.cursorMenu.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(positionCursorMenu);
    return;
  }

  const selected = [...state.selected].map(imageById).filter(Boolean);
  if (!selected.length) return closeCursorMenu();
  const allFavorite = selected.every((image) => image.favorite);
  const one = selected.length === 1;
  const canSetCover = one && state.route === 'movie';

  const tagChips = allTagNames().map((tag) => {
    const active = selected.every((image) => image.tags.includes(tag));
    return `<button class="cursor-chip ${active ? 'active' : ''}" data-toggle-tag="${escapeHtml(tag)}"><i style="background:${tagColor(tag)}"></i>${escapeHtml(tag)}</button>`;
  }).join('') || '<span class="storage-status">No tags yet.</span>';

  const collectionChips = collections.map((collection) => {
    const active = selected.every((image) => collection.imageIds.includes(image.id));
    return `<button class="cursor-chip ${active ? 'active' : ''}" data-toggle-collection="${collection.id}">${escapeHtml(collection.name)}</button>`;
  }).join('') || '<span class="storage-status">Create a collection from the menu first.</span>';

  // Timeline frames, screenshots and GIFs can all lead back to their source
  // when they were saved with a video URL and a playback timestamp.
  const sourceCapture = one && selected[0].pageUrl &&
    /^https?:\/\//i.test(String(selected[0].pageUrl)) &&
    ((selected[0].sourceTime != null && Number.isFinite(Number(selected[0].sourceTime))) || Number.isFinite(Number(selected[0].order)))
    ? selected[0] : null;
  const sourceAction = sourceCapture
    ? `<button class="cursor-source-action" data-go-source><span>Go to video</span><time>${escapeHtml(sourceCapture.timecode || '')}</time></button>`
    : '';
  const selectedMovie = one ? movieById(selected[0].movieId) : null;
  const resolutionNote = one ? resolutionRelationshipNote(selected[0]) : '';
  const bitrateValue = one ? Number(selected[0].estimatedVideoBitrateBps) || 0 : 0;
  const bitrateNote = one
    ? bitrateValue > 0
      ? `Estimated from decoded video bytes over ${Number(selected[0].bitrateSampleSeconds || 0).toFixed(1)}s. This is not the service's advertised encode bitrate.`
      : 'The protected player did not expose a usable bitrate counter for this frame.'
    : '';
  const metadata = one ? `<div class="cursor-metadata">
      <div><span>Video frame</span><strong>${escapeHtml(metadataResolution(selected[0]))}</strong></div>
      <div><span>Saved image</span><strong>${escapeHtml(savedResolution(selected[0]))}</strong></div>
      <div><span>Capture file</span><strong>${escapeHtml(formatBytes(captureFileSize(selected[0])))}</strong></div>
      <div><span>Est. video rate</span><strong class="${bitrateValue > 0 ? '' : 'metadata-unknown'}">${escapeHtml(formatBitrate(bitrateValue))}</strong></div>
      <div><span>Playback</span><strong class="${Number(selected[0].totalVideoFrames) ? '' : 'metadata-unknown'}">${escapeHtml(playbackQualityLabel(selected[0]))}</strong></div>
      <div><span>Capture method</span><strong>${escapeHtml(selected[0].captureMethod || 'Unknown')}</strong></div>
      <div><span>Timestamp</span><strong>${escapeHtml(selected[0].timecode || 'Unknown')}</strong></div>
      ${bitrateNote ? `<p class="cursor-resolution-note">${escapeHtml(bitrateNote)}</p>` : ''}
      ${resolutionNote ? `<p class="cursor-resolution-note">${escapeHtml(resolutionNote)}</p>` : ''}
    </div>` : '';
  const fileActions = one ? `<div class="cursor-file-actions">
      <button data-download-selected>Download</button>
      <button data-show-in-folder>Show in folder</button>
    </div>` : '';
  const folderCropTools = one && selectedMovie ? `<div class="cursor-folder-tools">
      <button data-crop-folder>Crop movie folder</button>
      ${cropIsFull(selectedMovie.crop) ? '' : '<button data-reset-folder-crop>Undo folder crop</button>'}
    </div>` : '';

  els.cursorMenu.innerHTML = `
    <div class="cursor-head"><span>${selected.length} selected</span><button class="small-btn" data-cursor-close>×</button></div>
    ${metadata}
    ${fileActions}
    ${sourceAction}
    ${folderCropTools}
    <div class="cursor-actions" style="grid-template-columns:repeat(4,1fr)">
      <button class="cursor-action ${allFavorite ? 'active' : ''}" data-selected-favorite title="Favorite">♥</button>
      <button class="cursor-action ${state.menuSection === 'tags' ? 'active' : ''}" data-menu-section="tags" title="Tags"><span class="cursor-tag-dot" aria-hidden="true"></span></button>
      <button class="cursor-action ${state.menuSection === 'collections' ? 'active' : ''}" data-menu-section="collections" title="Collections">＋</button>
      <button class="cursor-action" data-set-cover title="Set movie cover" ${canSetCover ? '' : 'disabled'}>▣</button>
    </div>
    <div class="cursor-section">
      <div class="cursor-label-row"><div class="cursor-label">${state.menuSection === 'collections' ? 'Collections' : 'Tags'}</div>${state.menuSection === 'tags' ? '<button class="text-btn" data-create-tag>New tag</button>' : ''}</div>
      <div class="cursor-chips">${state.menuSection === 'collections' ? collectionChips : tagChips}</div>
    </div>
    <div class="cursor-danger-zone">
      <button class="cursor-delete-action" data-delete-selected>${selected.length === 1 ? 'Delete frame' : `Delete ${selected.length} frames`}</button>
    </div>`;
  els.cursorMenu.classList.add('show');
  els.cursorMenu.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(positionCursorMenu);
}

function selectedImageDownloadPayload(image) {
  const movie = movieById(image.movieId);
  return {
    id: image.id,
    src: (() => { const src = ensureImageSrc(image); try { return new URL(src, location.href).href; } catch { return src; } })(),
    movieTitle: movie?.title || image.title || 'Timeline Capture',
    title: image.title || movie?.title || 'Captured frame',
    timecode: image.timecode || '00:00:00',
    mimeType: image.mimeType || image.blob?.type || ''
  };
}

async function downloadSelectedImage(revealInFolder = false) {
  const image = [...state.selected].map(imageById).find(Boolean);
  if (!image) return;
  try {
    toast(revealInFolder ? 'Preparing file location…' : 'Downloading image…');
    const result = await sendExtensionMessage({
      type: 'CSCT_DOWNLOAD_IMAGE_BANK_IMAGE',
      image: selectedImageDownloadPayload(image),
      reveal: revealInFolder
    });
    if (revealInFolder) toast('Opened image in its Downloads folder');
    else toast(`Saved to Downloads/${result?.filename || 'Timeline Capture'}`);
  } catch (error) {
    console.error(error);
    if (!revealInFolder && ensureImageSrc(image)) {
      try {
        const movie = movieById(image.movieId);
        const mime = String(image.mimeType || image.blob?.type || '').toLowerCase();
        const extension = mime.includes('gif') ? 'gif' : mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
        const safeTitle = String(movie?.title || image.title || 'Timeline Capture').replace(/[\/:*?"<>|]/g, ' ').trim();
        const safeTime = String(image.timecode || '00:00:00').replaceAll(':', '-');
        const anchor = document.createElement('a');
        anchor.href = ensureImageSrc(image);
        anchor.download = `${safeTitle} ${safeTime}.${extension}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        toast('Image downloaded');
        return;
      } catch (fallbackError) {
        console.error(fallbackError);
      }
    }
    toast(revealInFolder ? 'Could not show this image in its folder' : 'Image download failed');
  }
}

function timecodeToSeconds(value) {
  const parts = String(value || '').split(':').map(Number);
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return 0;
  while (parts.length < 3) parts.unshift(0);
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

async function sendExtensionMessage(message) {
  if (!globalThis.chrome?.runtime?.sendMessage) throw new Error('CineScan extension messaging is unavailable.');
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error || 'CineScan did not respond.');
  return response.result;
}

async function goToSelectedSourceTimestamp() {
  const image = [...state.selected].map(imageById).find((item) => item?.pageUrl &&
    /^https?:\/\//i.test(String(item.pageUrl)) &&
    ((item.sourceTime != null && Number.isFinite(Number(item.sourceTime))) || Number.isFinite(Number(item.order))));
  if (!image) return;
  const movie = movieById(image.movieId);
  const preciseTime = image.sourceTime != null && Number.isFinite(Number(image.sourceTime))
    ? Number(image.sourceTime)
    : Number.isFinite(Number(image.order)) ? Number(image.order) : timecodeToSeconds(image.timecode);
  const frame = {
    id: image.id,
    pageUrl: image.pageUrl,
    pageKey: image.pageKey || '',
    sourceLabel: image.sourceLabel || movie?.source || '',
    title: image.title || movie?.title || '',
    time: Math.max(0, preciseTime),
    timeLabel: image.timecode || ''
  };
  closeCursorMenu(false);

  // The Image Bank lives in an iframe inside the source page. Hand the seek
  // back to its parent so the current video can be used without opening a
  // second tab or losing the user's saved playback context.
  if (window.parent !== window) {
    postBankMessage({ type: 'TIMELINE_CAPTURE_BANK_GO_TO_SOURCE', frame });
    return;
  }

  // Standalone Image Bank fallback (for users opening its URL directly).
  try {
    await sendExtensionMessage({ type: 'CSCT_NAVIGATE_TO_FRAME', frame });
  } catch (error) {
    console.error('[CineScan] Go to video failed:', error);
    toast('The source video could not be opened.');
  }
}

async function animateSourceStillToBlack(card) {
  const overlay = document.createElement('div');
  overlay.className = 'source-transition-layer';
  const shade = document.createElement('div');
  shade.className = 'source-transition-shade';
  overlay.appendChild(shade);

  const imageElement = card?.querySelector('img');
  const mediaElement = card?.querySelector('.image-media') || imageElement;
  let flyingImage = null;
  if (card && imageElement && mediaElement) {
    const rect = mediaElement.getBoundingClientRect();
    flyingImage = mediaElement.cloneNode(true);
    flyingImage.classList.add('source-transition-image');
    flyingImage.setAttribute('aria-hidden', 'true');
    Object.assign(flyingImage.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`
    });
    overlay.appendChild(flyingImage);
  }

  document.body.appendChild(overlay);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  shade.classList.add('visible');

  if (flyingImage) {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const cropAspect = imageAspectForCard(card);
    const scale = cropAspect >= viewportWidth / viewportHeight
      ? viewportWidth / Math.max(1, cropAspect)
      : viewportHeight;
    const targetWidth = cropAspect >= viewportWidth / viewportHeight ? viewportWidth : viewportHeight * cropAspect;
    const targetHeight = cropAspect >= viewportWidth / viewportHeight ? viewportWidth / cropAspect : viewportHeight;
    const targetLeft = (viewportWidth - targetWidth) / 2;
    const targetTop = (viewportHeight - targetHeight) / 2;
    const animation = flyingImage.animate([
      {
        left: flyingImage.style.left,
        top: flyingImage.style.top,
        width: flyingImage.style.width,
        height: flyingImage.style.height,
        opacity: 1,
        filter: 'brightness(1)'
      },
      {
        left: `${targetLeft}px`,
        top: `${targetTop}px`,
        width: `${targetWidth}px`,
        height: `${targetHeight}px`,
        opacity: 1,
        filter: 'brightness(1)'
      }
    ], {
      duration: 720,
      easing: 'cubic-bezier(.2,.82,.18,1)',
      fill: 'forwards'
    });
    await animation.finished.catch(() => {});
    const fade = flyingImage.animate([
      { opacity: 1 },
      { opacity: 0 }
    ], {
      duration: 360,
      easing: 'ease-in-out',
      fill: 'forwards'
    });
    await fade.finished.catch(() => {});
  } else {
    await wait(850);
  }

  return {
    remove() {
      overlay.remove();
    }
  };
}


function updateCropEditorBox() {
  const crop = normalizeCrop(cropEditorState.draft);
  cropEditorState.draft = crop;
  els.cropBox.style.left = `${crop.x * 100}%`;
  els.cropBox.style.top = `${crop.y * 100}%`;
  els.cropBox.style.width = `${crop.width * 100}%`;
  els.cropBox.style.height = `${crop.height * 100}%`;
  const sourceWidth = els.cropPreview.naturalWidth || 0;
  const sourceHeight = els.cropPreview.naturalHeight || 0;
  const pixelWidth = sourceWidth ? Math.max(1, Math.round(sourceWidth * crop.width)) : 0;
  const pixelHeight = sourceHeight ? Math.max(1, Math.round(sourceHeight * crop.height)) : 0;
  const percent = `${(crop.width * 100).toFixed(1)}% × ${(crop.height * 100).toFixed(1)}%`;
  els.cropReadout.textContent = pixelWidth && pixelHeight
    ? `${pixelWidth} × ${pixelHeight}px · ${percent}`
    : percent;
}

function layoutCropStage() {
  const image = imageById(cropEditorState.imageId);
  if (!image || !els.cropPreview.naturalWidth || !els.cropPreview.naturalHeight) return;
  const maxWidth = Math.min(window.innerWidth - 74, 1180);
  const maxHeight = Math.min(window.innerHeight - 190, 760);
  const scale = Math.min(maxWidth / els.cropPreview.naturalWidth, maxHeight / els.cropPreview.naturalHeight);
  els.cropStage.style.width = `${Math.max(260, els.cropPreview.naturalWidth * scale)}px`;
  els.cropStage.style.height = `${Math.max(150, els.cropPreview.naturalHeight * scale)}px`;
  updateCropEditorBox();
}

async function openCropEditor(image) {
  const movie = image && movieById(image.movieId);
  if (!image || !movie) return;
  closeCursorMenu(false);
  cropEditorState.movieId = movie.id;
  cropEditorState.imageId = image.id;
  cropEditorState.draft = cloneCrop(movie.crop);
  els.cropTitle.textContent = `Crop ${movie.title}`;
  const folderCount = images.filter((item) => item.movieId === movie.id).length;
  els.cropSubtitle.textContent = `Applies to all ${folderCount} images. Originals stay untouched.`;
  els.cropApplyBtn.textContent = `Apply to ${folderCount} images`;
  els.cropPreview.src = ensureImageSrc(image);
  els.cropEditor.classList.add('open');
  els.cropEditor.setAttribute('aria-hidden', 'false');
  document.body.classList.add('crop-open');
  if (els.cropPreview.complete) layoutCropStage();
  else els.cropPreview.addEventListener('load', layoutCropStage, { once: true });
  updateCropEditorBox();
}

function closeCropEditor() {
  cropEditorState.drag = null;
  cropEditorState.movieId = null;
  cropEditorState.imageId = null;
  els.cropEditor.classList.remove('open');
  els.cropEditor.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('crop-open');
}

function cropHandleAtPoint(event) {
  const box = els.cropBox.getBoundingClientRect();
  const hit = Math.max(18, Math.min(34, Math.min(box.width, box.height) * .08));
  const nearLeft = Math.abs(event.clientX - box.left) <= hit;
  const nearRight = Math.abs(event.clientX - box.right) <= hit;
  const nearTop = Math.abs(event.clientY - box.top) <= hit;
  const nearBottom = Math.abs(event.clientY - box.bottom) <= hit;
  if (nearTop && nearLeft) return 'nw';
  if (nearTop && nearRight) return 'ne';
  if (nearBottom && nearRight) return 'se';
  if (nearBottom && nearLeft) return 'sw';
  if (nearTop) return 'n';
  if (nearRight) return 'e';
  if (nearBottom) return 's';
  if (nearLeft) return 'w';
  return 'move';
}

function beginCropDrag(event) {
  if (event.button !== 0) return;
  const stageRect = els.cropStage.getBoundingClientRect();
  const boxRect = els.cropBox.getBoundingClientRect();
  if (event.clientX < boxRect.left - 30 || event.clientX > boxRect.right + 30
      || event.clientY < boxRect.top - 30 || event.clientY > boxRect.bottom + 30) return;
  const explicitHandle = event.target.closest('[data-crop-handle]')?.dataset.cropHandle;
  const handle = explicitHandle || cropHandleAtPoint(event);
  cropEditorState.drag = {
    pointerId: event.pointerId,
    handle,
    startX: event.clientX,
    startY: event.clientY,
    stageWidth: Math.max(1, stageRect.width),
    stageHeight: Math.max(1, stageRect.height),
    crop: cloneCrop(cropEditorState.draft)
  };
  try { els.cropStage.setPointerCapture?.(event.pointerId); } catch {}
  event.preventDefault();
  event.stopPropagation();
}

function moveCropDrag(event) {
  const drag = cropEditorState.drag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const dx = (event.clientX - drag.startX) / drag.stageWidth;
  const dy = (event.clientY - drag.startY) / drag.stageHeight;
  const minimum = .01;
  const start = drag.crop;
  let { x, y, width, height } = start;

  if (drag.handle === 'move') {
    x = Math.max(0, Math.min(1 - width, start.x + dx));
    y = Math.max(0, Math.min(1 - height, start.y + dy));
  } else {
    if (drag.handle.includes('e')) width = Math.max(minimum, Math.min(1 - start.x, start.width + dx));
    if (drag.handle.includes('s')) height = Math.max(minimum, Math.min(1 - start.y, start.height + dy));
    if (drag.handle.includes('w')) {
      const right = start.x + start.width;
      x = Math.max(0, Math.min(right - minimum, start.x + dx));
      width = right - x;
    }
    if (drag.handle.includes('n')) {
      const bottom = start.y + start.height;
      y = Math.max(0, Math.min(bottom - minimum, start.y + dy));
      height = bottom - y;
    }
  }

  cropEditorState.draft = normalizeCrop({ x, y, width, height });
  updateCropEditorBox();
  event.preventDefault();
}

function endCropDrag(event) {
  if (!cropEditorState.drag || cropEditorState.drag.pointerId !== event.pointerId) return;
  cropEditorState.drag = null;
  try { els.cropStage.releasePointerCapture?.(event.pointerId); } catch {}
}

async function applyMovieCrop(movie, nextCrop, label = 'folder crop') {
  if (!movie) return;
  const previous = cloneCrop(movie.crop);
  const normalized = cloneCrop(nextCrop);
  movie.crop = normalized;
  await persistMovie(movie);
  pushUndo(label, () => {
    movie.crop = previous;
    void persistMovie(movie);
  });
  renderContent();
  renderDrawer();
}

async function applyCropEditor() {
  const movie = movieById(cropEditorState.movieId);
  if (!movie) return closeCropEditor();
  await applyMovieCrop(movie, cropEditorState.draft, 'folder crop');
  closeCropEditor();
  toast('Non-destructive crop applied to the folder');
}

async function resetSelectedFolderCrop() {
  const image = [...state.selected].map(imageById).find(Boolean);
  const movie = image && movieById(image.movieId);
  if (!movie || cropIsFull(movie.crop)) return;
  await applyMovieCrop(movie, { x: 0, y: 0, width: 1, height: 1 }, 'folder crop reset');
  closeCursorMenu(false);
  toast('Folder crop removed');
}

function dbDelete(storeName, id) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const request = transaction.objectStore(storeName).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function deleteSelectedImages() {
  const selected = [...state.selected].map(imageById).filter(Boolean);
  if (!selected.length) return;
  const label = selected.length === 1 ? 'this frame' : `${selected.length} frames`;
  if (!window.confirm(`Delete ${label}?`)) return;

  if (!database) database = await openDatabase();
  for (const image of selected) {
    try {
      if (image.timelineCapture) {
        await sendExtensionMessage({ type: 'CSCT_DELETE_FRAME_EVERYWHERE', id: image.id });
      } else if (image.imported) {
        await dbDelete('images', image.id);
      }
    } catch (error) {
      console.error(error);
    }
    const index = images.findIndex((item) => item.id === image.id);
    if (index >= 0) images.splice(index, 1);
    collections.forEach((collection) => {
      collection.imageIds = collection.imageIds.filter((id) => id !== image.id);
    });
    persistCollections();
  }

  const affectedMovieIds = new Set(selected.map((image) => image.movieId));
  for (const movieId of affectedMovieIds) {
    if (images.some((image) => image.movieId === movieId)) continue;
    const movieIndex = movies.findIndex((movie) => movie.id === movieId);
    const movie = movies[movieIndex];
    if (movie?.imported) {
      try { await dbDelete('movies', movieId); } catch (error) { console.error(error); }
    }
    if (movieIndex >= 0) movies.splice(movieIndex, 1);
    if (state.currentMovie === movieId) {
      persistActiveZoom();
      state.route = 'movies';
      state.currentMovie = null;
      activateZoomForCurrentRoute();
    }
  }

  state.selected.clear();
  closeCursorMenu(false);
  await updateStorageStatus();
  render();
  toast(selected.length === 1 ? 'Frame deleted' : `${selected.length} frames deleted`);
}

async function toggleSelectedFavorite() {
  const selected = [...state.selected].map(imageById).filter(Boolean);
  if (!selected.length) return;
  const old = selected.map((image) => [image.id, image.favorite]);
  const makeFavorite = selected.some((image) => !image.favorite);
  selected.forEach((image) => { image.favorite = makeFavorite; });
  pushUndo('favorites', () => {
    old.forEach(([id, value]) => { imageById(id).favorite = value; });
    old.forEach(([id]) => persistImage(imageById(id)));
  });
  await Promise.all(selected.map(persistImage));
  render();
}

async function toggleTagForSelection(tag) {
  const selected = [...state.selected].map(imageById).filter(Boolean);
  if (!selected.length) return;
  const old = selected.map((image) => [image.id, [...image.tags]]);
  const remove = selected.every((image) => image.tags.includes(tag));
  selected.forEach((image) => {
    if (remove) image.tags = image.tags.filter((item) => item !== tag);
    else if (!image.tags.includes(tag)) image.tags.push(tag);
  });
  pushUndo('tag change', () => {
    old.forEach(([id, tags]) => { imageById(id).tags = tags; });
    old.forEach(([id]) => persistImage(imageById(id)));
  });
  await Promise.all(selected.map(persistImage));
  render();
}

function toggleCollectionForSelection(collectionId) {
  const collection = collections.find((item) => item.id === collectionId);
  if (!collection) return;
  const old = [...collection.imageIds];
  const selectedIds = [...state.selected];
  if (!selectedIds.length) return;
  const remove = selectedIds.every((id) => collection.imageIds.includes(id));
  if (remove) collection.imageIds = collection.imageIds.filter((id) => !selectedIds.includes(id));
  else selectedIds.forEach((id) => { if (!collection.imageIds.includes(id)) collection.imageIds.push(id); });
  pushUndo('collection change', () => {
    collection.imageIds = old;
    persistCollections();
    renderDrawer();
  });
  persistCollections();
  renderDrawer();
  renderCursorMenu();
  toast(remove
    ? `Removed ${selectedIds.length} from ${collection.name}`
    : `Added ${selectedIds.length} to ${collection.name}`);
}

async function setSelectedCover() {
  const id = [...state.selected][0];
  const image = imageById(id);
  const movie = image && movieById(image.movieId);
  if (!image || !movie) return;
  const old = movie.cover;
  movie.cover = image.id;
  pushUndo('movie cover', () => {
    movie.cover = old;
    persistMovie(movie);
  });
  await persistMovie(movie);
  toast('Movie cover updated');
  render();
}

function reorderCollection(from, to) {
  const collection = collections.find((item) => item.id === state.currentCollection);
  if (!collection) return;
  const old = [...collection.imageIds];
  const fromIndex = collection.imageIds.indexOf(from);
  const toIndex = collection.imageIds.indexOf(to);
  if (fromIndex < 0 || toIndex < 0) return;
  collection.imageIds.splice(fromIndex, 1);
  collection.imageIds.splice(toIndex, 0, from);
  persistCollections();
  pushUndo('collection reorder', () => {
    collection.imageIds = old;
    persistCollections();
  });
  render();
}

function reorderTagView(from, to) {
  const tag = state.currentTag;
  if (!tagOrders[tag]) tagOrders[tag] = images.filter((image) => image.tags.includes(tag)).map((image) => image.id);
  const old = [...tagOrders[tag]];
  const fromIndex = tagOrders[tag].indexOf(from);
  const toIndex = tagOrders[tag].indexOf(to);
  if (fromIndex < 0 || toIndex < 0) return;
  tagOrders[tag].splice(fromIndex, 1);
  tagOrders[tag].splice(toIndex, 0, from);
  pushUndo('tag reorder', () => { tagOrders[tag] = old; });
  state.sort = 'custom';
  render();
}

async function deleteTagByName(tagName) {
  const tag = String(tagName || '').trim();
  if (!tag || !allTagNames().includes(tag)) return;
  if (!window.confirm(`Delete the tag “${tag}”? The images will remain in the library.`)) return;

  const affected = images.filter((image) => image.tags.includes(tag));
  affected.forEach((image) => { image.tags = image.tags.filter((item) => item !== tag); });
  customTags.delete(tag);
  delete tagOrders[tag];
  state.activeTags.delete(tag);
  persistCustomTags();
  await Promise.all(affected.map((image) => persistImage(image)));

  if (state.route === 'tag' && state.currentTag === tag) {
    persistActiveZoom();
    state.route = 'movies';
    state.currentTag = null;
    state.sort = 'capture';
    activateZoomForCurrentRoute();
  }
  closeCursorMenu(false);
  render();
  toast(`Tag deleted · ${tag}`);
}

function deleteCollectionById(collectionId) {
  const index = collections.findIndex((item) => item.id === collectionId);
  if (index < 0) return;
  const collection = collections[index];
  if (!window.confirm(`Delete the collection “${collection.name}”? Its images will remain in the library.`)) return;
  collections.splice(index, 1);
  persistCollections();
  if (state.route === 'collection' && state.currentCollection === collection.id) {
    persistActiveZoom();
    state.route = 'movies';
    state.currentCollection = null;
    state.sort = 'capture';
    activateZoomForCurrentRoute();
  }
  closeCursorMenu(false);
  render();
  toast(`Collection deleted · ${collection.name}`);
}

function createTag({ assignToSelection = false } = {}) {
  const name = window.prompt('Tag name', '');
  const cleaned = String(name || '').trim();
  if (!cleaned) return;
  const existing = allTagNames().find((tag) => tag.toLowerCase() === cleaned.toLowerCase());
  const tag = existing || cleaned;
  customTags.add(tag);
  persistCustomTags();
  if (assignToSelection && state.selected.size) {
    const selected = [...state.selected].map(imageById).filter(Boolean);
    selected.forEach((image) => { if (!image.tags.includes(tag)) image.tags.push(tag); });
    void Promise.all(selected.map(persistImage));
  }
  render();
  renderCursorMenu();
  toast(`Tag created · ${tag}`);
}

function createCollection() {
  const name = window.prompt('Collection name', 'New Collection');
  if (!name?.trim()) return;
  const collection = { id: `c-${Date.now()}`, name: name.trim(), imageIds: [...state.selected] };
  collections.push(collection);
  persistCollections();
  pushUndo('new collection', () => {
    collections = collections.filter((item) => item.id !== collection.id);
    persistCollections();
  });
  persistActiveZoom();
  state.route = 'collection';
  state.currentCollection = collection.id;
  state.currentMovie = null;
  state.currentTag = null;
  state.sort = 'custom';
  activateZoomForCurrentRoute();
  closeDrawer();
  render();
}

async function toggleMovieFavorite(movie) {
  const old = movie.favorite;
  movie.favorite = !movie.favorite;
  pushUndo('movie favorite', () => {
    movie.favorite = old;
    persistMovie(movie);
  });
  await persistMovie(movie);
  render();
}

function navigate(route, id = null) {
  persistActiveZoom();
  state.route = route;
  state.currentMovie = route === 'movie' ? id : null;
  state.currentTag = route === 'tag' ? id : null;
  state.currentCollection = route === 'collection' ? id : null;
  state.selected.clear();
  closeCursorMenu();
  if (route === 'movie') state.sort = 'capture';
  if (route === 'tag' || route === 'collection') state.sort = 'custom';
  if (route === 'movies' || route === 'all' || route === 'favorites') state.sort = state.sort === 'custom' ? 'capture' : state.sort;
  activateZoomForCurrentRoute();
  els.content.scrollTop = 0;
  closeDrawer();
  render();
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('CineScanImageBankPG', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('movies')) db.createObjectStore('movies', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function dbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

function dbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const request = transaction.objectStore(storeName).put(value);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function dbPutMany(storeName, values) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    values.forEach((value) => store.put(value));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error(`Could not save ${storeName}`));
    transaction.onabort = () => reject(transaction.error || new Error(`Saving ${storeName} was aborted`));
  });
}

function dbDeleteMany(storeName, keys) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    keys.forEach((key) => store.delete(key));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error(`Could not delete ${storeName}`));
    transaction.onabort = () => reject(transaction.error || new Error(`Deleting ${storeName} was aborted`));
  });
}

function mergeStoredLibrary(storedMovies, storedImages, { removeMissing = false } = {}) {
  const storedMovieIds = new Set(storedMovies.map((movie) => movie.id));
  const storedImageIds = new Set(storedImages.map((image) => image.id));

  if (removeMissing) {
    for (let index = images.length - 1; index >= 0; index -= 1) {
      const image = images[index];
      if (!image?.imported || storedImageIds.has(image.id)) continue;
      if (image.src?.startsWith?.('blob:')) URL.revokeObjectURL(image.src);
      images.splice(index, 1);
      state.selected.delete(image.id);
    }
    for (let index = movies.length - 1; index >= 0; index -= 1) {
      const movie = movies[index];
      if (movie?.imported && !storedMovieIds.has(movie.id)) movies.splice(index, 1);
    }
  }

  storedMovies.forEach((movie) => {
    const existing = movieById(movie.id);
    if (existing) Object.assign(existing, movie, { imported: true });
    else movies.push({ ...movie, imported: true });
  });

  storedImages.forEach((record) => {
    const existing = imageById(record.id);
    if (existing) {
      Object.assign(existing, record, {
        imported: true,
        blob: record.blob
      });
      return;
    }
    images.push({
      ...record,
      src: '',
      imported: true,
      blob: record.blob
    });
  });
}

function postBankMessage(message) {
  if (window.parent === window) return;
  try { window.parent.postMessage(message, '*'); } catch (error) {}
}

function afterTwoFrames() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function currentBankUiStatus(expectedFrameId = '') {
  const expectedFramePresent = expectedFrameId ? Boolean(imageById(expectedFrameId)) : null;
  const renderedCards = Array.from(document.querySelectorAll('.image-card'));
  const expectedFrameRendered = expectedFrameId
    ? renderedCards.some((card) => card.dataset.image === expectedFrameId)
    : null;
  return {
    loadedImageCount: images.filter((image) => image.imported).length,
    loadedMovieCount: movies.filter((movie) => movie.imported).length,
    visibleImageCount: renderedCards.length,
    expectedFramePresent,
    expectedFrameRendered,
    route: state.route,
    currentMovieId: state.currentMovie || ''
  };
}

async function reloadLocalLibrary({ removeMissing = false } = {}) {
  if (!database) database = await openDatabase();
  const [allStoredMovies, allStoredImages] = await Promise.all([dbGetAll('movies'), dbGetAll('images')]);
  const storedMovies = allStoredMovies.filter((movie) => movie.id !== LEGACY_COLOR_TEST_MOVIE_ID);
  const storedImages = allStoredImages.filter((image) => image.movieId !== LEGACY_COLOR_TEST_MOVIE_ID);
  if (storedMovies.length !== allStoredMovies.length || storedImages.length !== allStoredImages.length) {
    void Promise.all([
      dbDelete('movies', LEGACY_COLOR_TEST_MOVIE_ID),
      dbDeleteMany('images', allStoredImages.filter((image) => image.movieId === LEGACY_COLOR_TEST_MOVIE_ID).map((image) => image.id))
    ]).catch(() => {});
  }
  mergeStoredLibrary(storedMovies, storedImages, { removeMissing });
  renderDrawer();
  renderContent();
  void updateStorageStatus();
  void ensureColorSortData();
  await afterTwoFrames();
  return {
    databaseImageCount: storedImages.length,
    loadedImageCount: images.filter((image) => image.imported).length,
    loadedMovieCount: movies.filter((movie) => movie.imported).length
  };
}

async function loadLocalLibrary() {
  try {
    database = await openDatabase();
    return await reloadLocalLibrary({ removeMissing: true });
  } catch (error) {
    console.error(error);
    els.storageStatus.textContent = 'Local storage could not be opened.';
    throw error;
  }
}

async function refreshWholeBank(requestId, expectedFrameId = '') {
  try {
    const counts = await reloadLocalLibrary({ removeMissing: true });
    const ui = currentBankUiStatus(expectedFrameId);
    postBankMessage({
      type: 'TIMELINE_CAPTURE_BANK_REFRESH_RESULT',
      requestId,
      expectedFrameId,
      ok: true,
      ...counts,
      ...ui
    });
  } catch (error) {
    console.error('Image Bank could not reload the complete capture database.', error);
    postBankMessage({
      type: 'TIMELINE_CAPTURE_BANK_REFRESH_RESULT',
      requestId,
      expectedFrameId,
      ok: false,
      error: error?.message || String(error)
    });
  }
}

async function refreshCapturedFrame(frameId, requestId = '') {
  try {
    if (!database) database = await openDatabase();
    const record = await dbGet('images', frameId);
    if (!record) throw new Error(`Image Bank database did not contain frame ${frameId}`);
    const storedMovie = await dbGet('movies', record.movieId);
    if (storedMovie) {
      const existingMovie = movieById(storedMovie.id);
      if (existingMovie) Object.assign(existingMovie, storedMovie, { imported: true });
      else movies.push({ ...storedMovie, imported: true });
    }

    const existingImage = imageById(record.id);
    if (existingImage) {
      Object.assign(existingImage, record, {
        imported: true,
        blob: record.blob
      });
    } else {
      images.push({
        ...record,
        src: '',
        imported: true,
        blob: record.blob
      });
    }

    renderDrawer();
    renderContent();
    void ensureColorSortData();
    await updateStorageStatus();
    await afterTwoFrames();
    const storedImages = await dbGetAll('images');
    const ui = currentBankUiStatus(frameId);
    postBankMessage({
      type: 'TIMELINE_CAPTURE_BANK_REFRESH_RESULT',
      requestId,
      expectedFrameId: frameId,
      ok: true,
      databaseImageCount: storedImages.length,
      ...ui
    });
  } catch (error) {
    console.error('Image Bank could not refresh the new Timeline Capture frame.', error);
    postBankMessage({
      type: 'TIMELINE_CAPTURE_BANK_REFRESH_RESULT',
      requestId,
      expectedFrameId: frameId,
      ok: false,
      error: error?.message || String(error)
    });
  }
}

window.addEventListener('message', (event) => {
  const message = event?.data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'CINESCAN_BANK_TOOL_STATE') {
    cineScanStudyTools = { ...cineScanStudyTools, ...(message.tools || {}) };
    applyCineScanStudyTools();
    return;
  }
  if (message.type === 'TIMELINE_CAPTURE_BANK_SETTINGS') {
    betaIntervalSettings.enabled = Boolean(message.betaIntervalsEnabled);
    if (els.betaIntervalsToggle) els.betaIntervalsToggle.checked = betaIntervalSettings.enabled;
    return;
  }
  if (message.type === 'TIMELINE_CAPTURE_FRAME_SAVED') {
    void refreshCapturedFrame(message.frameId, message.requestId || '');
    return;
  }
  if (message.type === 'TIMELINE_CAPTURE_BANK_REFRESH_ALL') {
    noteBankOpenedForTooltips(message.requestId || '');
    void refreshWholeBank(message.requestId || '', message.expectedFrameId || '');
  }
});

async function persistImage(image) {
  if (!database || !image?.imported || !image.blob) return;
  try {
    await dbPut('images', imageRecordForStorage(image));
  } catch (error) {
    console.error(error);
  }
}

async function persistMovie(movie) {
  if (!movie) return;
  if (!database) database = await openDatabase();
  try {
    await dbPut('movies', {
      id: movie.id,
      title: movie.title,
      source: movie.source,
      started: movie.started,
      favorite: movie.favorite,
      cover: movie.cover,
      imported: true,
      timelineCapture: Boolean(movie.timelineCapture),
      pageUrl: movie.pageUrl || '',
      pageKey: movie.pageKey || '',
      showTitle: movie.showTitle || '',
      episodeTitle: movie.episodeTitle || '',
      seasonName: movie.seasonName || '',
      episodeNumber: movie.episodeNumber || '',
      seasonNumber: movie.seasonNumber || '',
      crop: cloneCrop(movie.crop)
    });
  } catch (error) {
    console.error(error);
  }
}


function oklabToRgb(lab = { L: 0, a: 0, b: 0 }) {
  const lRoot = Number(lab.L) + .3963377774 * Number(lab.a) + .2158037573 * Number(lab.b);
  const mRoot = Number(lab.L) - .1055613458 * Number(lab.a) - .0638541728 * Number(lab.b);
  const sRoot = Number(lab.L) - .0894841775 * Number(lab.a) - 1.291485548 * Number(lab.b);
  const l = lRoot ** 3;
  const m = mRoot ** 3;
  const ss = sRoot ** 3;
  const red = 4.0767416621 * l - 3.3077115913 * m + .2309699292 * ss;
  const green = -1.2684380046 * l + 2.6097574011 * m - .3413193965 * ss;
  const blue = -.0041960863 * l - .7034186147 * m + 1.707614701 * ss;
  return [red, green, blue].map((channel) => Math.round(linearChannelToSrgb(channel) * 255));
}

function deterministicKMeansOklab(points, clusterCount = COLOR_CLUSTER_COUNT, iterations = 10) {
  if (!points.length) return [];
  const k = Math.max(1, Math.min(clusterCount, points.length));
  const mean = points.reduce((sum, point) => ({ L: sum.L + point.L, a: sum.a + point.a, b: sum.b + point.b }), { L: 0, a: 0, b: 0 });
  mean.L /= points.length;
  mean.a /= points.length;
  mean.b /= points.length;
  const centroids = [mean];
  while (centroids.length < k) {
    let bestPoint = points[0];
    let bestDistance = -1;
    for (const point of points) {
      let nearest = Infinity;
      for (const centroid of centroids) {
        const distance = (point.L - centroid.L) ** 2 + (point.a - centroid.a) ** 2 + (point.b - centroid.b) ** 2;
        if (distance < nearest) nearest = distance;
      }
      if (nearest > bestDistance) { bestDistance = nearest; bestPoint = point; }
    }
    centroids.push({ L: bestPoint.L, a: bestPoint.a, b: bestPoint.b });
  }
  let counts = new Uint32Array(k);
  for (let pass = 0; pass < iterations; pass += 1) {
    const sumsL = new Float64Array(k);
    const sumsA = new Float64Array(k);
    const sumsB = new Float64Array(k);
    counts = new Uint32Array(k);
    for (const point of points) {
      let closest = 0;
      let closestDistance = Infinity;
      for (let cluster = 0; cluster < k; cluster += 1) {
        const centroid = centroids[cluster];
        const distance = (point.L - centroid.L) ** 2 + (point.a - centroid.a) ** 2 + (point.b - centroid.b) ** 2;
        if (distance < closestDistance) { closestDistance = distance; closest = cluster; }
      }
      counts[closest] += 1;
      sumsL[closest] += point.L;
      sumsA[closest] += point.a;
      sumsB[closest] += point.b;
    }
    for (let cluster = 0; cluster < k; cluster += 1) {
      if (!counts[cluster]) continue;
      centroids[cluster] = { L: sumsL[cluster] / counts[cluster], a: sumsA[cluster] / counts[cluster], b: sumsB[cluster] / counts[cluster] };
    }
  }
  return centroids.map((centroid, index) => ({ color: oklabToRgb(centroid), share: counts[index] / points.length, count: counts[index] }))
    .filter((cluster) => cluster.count > 0)
    .sort((a, b) => b.count - a.count);
}

async function clusterColorFromFile(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const sampleWidth = 88;
    const sampleHeight = Math.max(1, Math.round(sampleWidth * bitmap.height / Math.max(1, bitmap.width)));
    const canvas = document.createElement('canvas');
    canvas.width = sampleWidth;
    canvas.height = sampleHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, sampleWidth, sampleHeight);
    const data = context.getImageData(0, 0, sampleWidth, sampleHeight).data;
    const points = [];
    let redLinear = 0;
    let greenLinear = 0;
    let blueLinear = 0;
    let alphaWeight = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3] / 255;
      if (alpha <= 0) continue;
      const rgb = [data[index], data[index + 1], data[index + 2]];
      points.push(rgbToOklab(rgb));
      redLinear += srgbChannelToLinear(rgb[0] / 255) * alpha;
      greenLinear += srgbChannelToLinear(rgb[1] / 255) * alpha;
      blueLinear += srgbChannelToLinear(rgb[2] / 255) * alpha;
      alphaWeight += alpha;
    }
    const divisor = Math.max(.0001, alphaWeight);
    const averageColor = [redLinear, greenLinear, blueLinear].map((value) => Math.round(linearChannelToSrgb(value / divisor) * 255));
    const colorPalette = deterministicKMeansOklab(points, COLOR_CLUSTER_COUNT, 10);
    const clusterColor = colorPalette[0]?.color || averageColor;
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return { averageColor, clusterColor, dominant: clusterColor, colorPalette, ...dimensions };
  } catch (error) {
    const fallback = [128, 128, 128];
    return { averageColor: fallback, clusterColor: fallback, dominant: fallback, colorPalette: [{ color: fallback, share: 1, count: 1 }], width: 1280, height: 800 };
  }
}

async function analyzePackagedDemoColors() {
  const sources = [...new Set(images.filter((image) => !image.imported).map((image) => image.src))];
  const results = new Map();
  const batchSize = 6;
  const yieldToInteraction = () => new Promise((resolve) => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(resolve, { timeout: 90 });
    else window.setTimeout(resolve, 12);
  });

  // Analyze the large demo library in small idle batches. Doing all 500 frames
  // at once can steal frames from zooming and throwing on lower-power machines.
  for (let start = 0; start < sources.length; start += batchSize) {
    const batch = sources.slice(start, start + batchSize);
    await Promise.all(batch.map(async (source) => {
      try {
        const response = await fetch(source);
        const blob = await response.blob();
        results.set(source, await clusterColorFromFile(blob));
      } catch (error) {
        // Demo metadata remains usable if a packaged image cannot be sampled.
      }
    }));
    await yieldToInteraction();
  }

  images.forEach((image) => {
    if (!image.imported && results.has(image.src)) {
      const sampled = results.get(image.src);
      image.averageColor = sampled.averageColor;
      image.clusterColor = sampled.clusterColor;
      image.colorPalette = sampled.colorPalette;
      image.dominant = sampled.clusterColor;
      image.dominantAnalyzed = true;
      image.colorAnalysisVersion = COLOR_ANALYSIS_VERSION;
    }
  });
  if (state.sort === 'dominant' || state.sort === 'spectrum') renderContent();
}

function imageRecordForStorage(image) {
  return {
    id: image.id,
    movieId: image.movieId,
    order: image.order,
    timecode: image.timecode,
    favorite: Boolean(image.favorite),
    tags: Array.isArray(image.tags) ? image.tags : [],
    averageColor: Array.isArray(image.averageColor) ? image.averageColor : imageAverageColor(image),
    clusterColor: imageAverageColor(image),
    colorPalette: Array.isArray(image.colorPalette) ? image.colorPalette : [],
    dominant: imageAverageColor(image),
    dominantAnalyzed: image.dominantAnalyzed === true,
    colorAnalysisVersion: Number(image.colorAnalysisVersion) || 0,
    width: image.width,
    height: image.height,
    sourceWidth: image.sourceWidth || image.width || 0,
    sourceHeight: image.sourceHeight || image.height || 0,
    totalVideoFrames: image.totalVideoFrames || 0,
    droppedVideoFrames: image.droppedVideoFrames || 0,
    corruptedVideoFrames: image.corruptedVideoFrames || 0,
    decodedVideoBytes: image.decodedVideoBytes || 0,
    estimatedVideoBitrateBps: image.estimatedVideoBitrateBps || 0,
    bitrateSampleSeconds: image.bitrateSampleSeconds || 0,
    bitrateSource: image.bitrateSource || '',
    captureFileBytes: image.captureFileBytes || image.blob?.size || 0,
    captureMethod: image.captureMethod || '',
    mimeType: image.mimeType || image.blob?.type || '',
    blob: image.blob,
    imported: true,
    timelineCapture: Boolean(image.timelineCapture),
    pageUrl: image.pageUrl || '',
    pageKey: image.pageKey || '',
    sourceLabel: image.sourceLabel || '',
    title: image.title || '',
    showTitle: image.showTitle || '',
    episodeTitle: image.episodeTitle || '',
    seasonName: image.seasonName || '',
    episodeNumber: image.episodeNumber || '',
    seasonNumber: image.seasonNumber || '',
    createdAt: image.createdAt || Date.now()
  };
}

async function importFiles(fileList) {
  if (!database) database = await openDatabase();
  const files = [...fileList].filter((file) => file.type.startsWith('image/'));
  if (!files.length) return;
  const defaultTitle = files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : `Imported Capture ${new Date().toLocaleDateString()}`;
  const title = window.prompt('Movie or capture folder title', defaultTitle);
  if (!title?.trim()) return;
  const source = window.prompt('Movie / streamed source', 'Local Import') || 'Local Import';
  const movieId = `local-${Date.now()}`;
  const started = new Date().toISOString().slice(0, 10);
  const movie = { id: movieId, title: title.trim(), source: source.trim(), started, favorite: false, cover: '', imported: true };
  movies.push(movie);

  toast(`Importing ${files.length} image${files.length === 1 ? '' : 's'}…`);
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const sampled = await clusterColorFromFile(file);
    const id = `${movieId}-${index + 1}`;
    const image = {
      id,
      movieId,
      order: index,
      timecode: `00:00:${String(index).padStart(2, '0')}`,
      favorite: false,
      tags: [],
      averageColor: sampled.averageColor,
      clusterColor: sampled.clusterColor,
      colorPalette: sampled.colorPalette,
      dominant: sampled.clusterColor,
      dominantAnalyzed: true,
      colorAnalysisVersion: COLOR_ANALYSIS_VERSION,
      width: sampled.width,
      height: sampled.height,
      blob: file,
      imported: true,
      src: URL.createObjectURL(file)
    };
    if (!movie.cover) movie.cover = id;
    images.push(image);
    await persistImage(image);
  }
  await persistMovie(movie);
  await updateStorageStatus();
  navigate('movie', movie.id);
  toast('Images saved locally');
}

async function updateStorageStatus() {
  try {
    const estimate = await navigator.storage.estimate();
    const usage = formatBytes(estimate.usage || 0);
    const quota = estimate.quota ? formatBytes(estimate.quota) : 'available device storage';
    els.storageStatus.textContent = `Real local storage · ${usage} used of ${quota}`;
  } catch (error) {
    els.storageStatus.textContent = 'Real local IndexedDB storage';
  }
}

function setThrowTuning(key, value) {
  markControlsAsCurrent();
  throwTuning[key] = Number(value);
  clampThrowTuning();
  safeStorageSet(`imageBank.throw${key[0].toUpperCase()}${key.slice(1)}`, String(throwTuning[key]));
  renderDrawer();
}

function resetThrowTuning() {
  markControlsAsCurrent();
  throwTuning.strength = DEFAULT_THROW_TUNING.strength;
  throwTuning.response = DEFAULT_THROW_TUNING.response;
  throwTuning.glide = DEFAULT_THROW_TUNING.glide;
  ['strength', 'response', 'glide'].forEach((key) => {
    safeStorageSet(`imageBank.throw${key[0].toUpperCase()}${key.slice(1)}`, String(throwTuning[key]));
  });
  renderDrawer();
  toast('Throw tuning reset');
}

async function copyThrowPreset() {
  const text = throwPresetText();
  try {
    await navigator.clipboard.writeText(text);
    toast('Throw settings copied');
  } catch (error) {
    window.prompt('Copy these throw settings', text);
  }
}

function setEdgeTuning(key, value) {
  markControlsAsCurrent();
  edgeTuning[key] = Number(value);
  clampEdgeTuning();
  safeStorageSet(`imageBank.edge${key[0].toUpperCase()}${key.slice(1)}`, String(edgeTuning[key]));
  renderDrawer();
}

function setDoubleClickTuning(key, value) {
  markControlsAsCurrent();
  doubleClickTuning[key] = Number(value);
  clampDoubleClickTuning();
  const storageKey = key === 'moveDuration'
    ? 'imageBank.doubleClickMoveDuration'
    : key === 'zoomDuration'
      ? 'imageBank.doubleClickZoomDuration'
      : 'imageBank.doubleClickZoomLead';
  safeStorageSet(storageKey, String(doubleClickTuning[key]));
  renderDrawer();
}

function resetDoubleClickTuning() {
  markControlsAsCurrent();
  doubleClickTuning.moveDuration = DEFAULT_DOUBLE_CLICK_TUNING.moveDuration;
  doubleClickTuning.zoomDuration = DEFAULT_DOUBLE_CLICK_TUNING.zoomDuration;
  doubleClickTuning.zoomLead = DEFAULT_DOUBLE_CLICK_TUNING.zoomLead;
  safeStorageSet('imageBank.doubleClickMoveDuration', String(doubleClickTuning.moveDuration));
  safeStorageSet('imageBank.doubleClickZoomDuration', String(doubleClickTuning.zoomDuration));
  safeStorageSet('imageBank.doubleClickZoomLead', String(doubleClickTuning.zoomLead));
  renderDrawer();
  toast('Double-click transition reset');
}

function resetEdgeTuning() {
  markControlsAsCurrent();
  edgeTuning.range = DEFAULT_EDGE_TUNING.range;
  edgeTuning.resistance = DEFAULT_EDGE_TUNING.resistance;
  edgeTuning.softness = DEFAULT_EDGE_TUNING.softness;
  ['range', 'resistance', 'softness'].forEach((key) => {
    safeStorageSet(`imageBank.edge${key[0].toUpperCase()}${key.slice(1)}`, String(edgeTuning[key]));
  });
  renderDrawer();
  toast('Edge tuning reset');
}

async function copyEdgePreset() {
  const text = edgePresetText();
  try {
    await navigator.clipboard.writeText(text);
    toast('Edge settings copied');
  } catch (error) {
    window.prompt('Copy these edge settings', text);
  }
}

async function copyDoubleClickPreset() {
  const text = doubleClickPresetText();
  try {
    await navigator.clipboard.writeText(text);
    toast('Double-click settings copied');
  } catch (error) {
    window.prompt('Copy these double-click settings', text);
  }
}


els.menuBtn.addEventListener('click', openDrawer);
els.settingsBtn.addEventListener('click', openSettings);
els.closeDrawerBtn.addEventListener('click', closeDrawer);
els.closeSettingsBtn.addEventListener('click', closeSettings);
els.backBtn.addEventListener('click', () => { if (isMainSortImageView()) { state.sort = 'capture'; activateZoomForCurrentRoute(); render(); } else navigate('movies'); });
els.undoBtn.addEventListener('click', undo);
els.importBtn.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', async (event) => {
  await importFiles(event.target.files);
  event.target.value = '';
});
els.newCollectionBtn.addEventListener('click', createCollection);
els.newTagBtn.addEventListener('click', () => createTag());
els.clearTagsBtn.addEventListener('click', () => {
  state.activeTags.clear();
  render();
});
els.searchInput.addEventListener('input', (event) => {
  state.search = event.target.value;
  renderContent();
  void ensureColorSortData();
});
els.sortSelect.addEventListener('change', (event) => {
  state.sort = event.target.value;
  activateZoomForCurrentRoute();
  renderDrawer();
  renderContent();
  void ensureColorSortData();
});
els.viewModeSelect.addEventListener('change', (event) => {
  state.viewMode = event.target.value === 'scroll' ? 'scroll' : 'infinite';
  safeStorageSet('imageBank.viewMode', state.viewMode);
  activateZoomForCurrentRoute();
  renderDrawer();
  renderContent();
});
els.pageSizeSelect.addEventListener('change', (event) => {
  state.scrollDensity = Math.max(4, Math.min(200, Number(event.target.value) || DEFAULT_SCROLL_DENSITY));
  safeStorageSet('imageBank.scrollDensity', String(state.scrollDensity));
  renderContent();
});

els.colorPicker.addEventListener('input', (event) => {
  state.targetColor = event.target.value;
  renderContent();
  void ensureColorSortData();
});
els.zoomRange.addEventListener('input', (event) => {
  const x = window.innerWidth / 2;
  const y = window.innerHeight / 2;
  beginZoomFocus(x, y);
  setZoom(Number(event.target.value), null, x, y);
});
els.zoomOutBtn.addEventListener('click', () => relativeZoom(1 / 1.22));
els.zoomInBtn.addEventListener('click', () => relativeZoom(1.22));
els.controlPresetSelect.addEventListener('change', (event) => applyControlPresetById(event.target.value));
els.mainControlPresetSelect.addEventListener('change', (event) => applyControlPresetById(event.target.value));
els.saveControlPresetBtn.addEventListener('click', saveCurrentControlPreset);
els.deleteControlPresetBtn.addEventListener('click', deleteCurrentControlPreset);
els.zoomProfileSelect.addEventListener('change', (event) => setZoomProfile(event.target.value));
els.zoomSpeedRange.addEventListener('input', (event) => {
  markControlsAsCurrent();
  zoomSpeed.value = Math.max(60, Math.min(2000, Number(event.target.value) || zoomProfileDefaultSpeed(zoomProfile.id)));
  safeStorageSet(zoomProfileStorageKey(zoomProfile.id), String(zoomSpeed.value));
  safeStorageSet('imageBank.zoomSpeed', String(zoomSpeed.value));
  els.zoomSpeedValue.value = `${Math.round(zoomSpeed.value)}%`;
  els.zoomSpeedSummary.textContent = `${Math.round(zoomSpeed.value)}%`;
  renderControlPresetOptions();
});
els.resetZoomSpeedBtn.addEventListener('click', () => {
  markControlsAsCurrent();
  zoomSpeed.value = zoomProfileDefaultSpeed(zoomProfile.id);
  safeStorageSet(zoomProfileStorageKey(zoomProfile.id), String(zoomSpeed.value));
  safeStorageSet('imageBank.zoomSpeed', String(zoomSpeed.value));
  renderDrawer();
  toast(`${ZOOM_PROFILE_DEFINITIONS[zoomProfile.id].label} zoom reset`);
});
els.doubleClickMoveRange.addEventListener('input', (event) => setDoubleClickTuning('moveDuration', event.target.value));
els.doubleClickZoomRange.addEventListener('input', (event) => setDoubleClickTuning('zoomDuration', event.target.value));
els.doubleClickLeadRange.addEventListener('input', (event) => setDoubleClickTuning('zoomLead', event.target.value));
els.resetDoubleClickBtn.addEventListener('click', resetDoubleClickTuning);
els.copyDoubleClickBtn.addEventListener('click', copyDoubleClickPreset);
els.throwStrengthRange.addEventListener('input', (event) => setThrowTuning('strength', event.target.value));
els.throwResponseRange.addEventListener('input', (event) => setThrowTuning('response', event.target.value));
els.throwGlideRange.addEventListener('input', (event) => setThrowTuning('glide', event.target.value));
els.resetThrowBtn.addEventListener('click', resetThrowTuning);
els.copyThrowBtn.addEventListener('click', copyThrowPreset);
els.edgeRangeRange.addEventListener('input', (event) => setEdgeTuning('range', event.target.value));
els.edgeResistanceRange.addEventListener('input', (event) => setEdgeTuning('resistance', event.target.value));
els.edgeSoftnessRange.addEventListener('input', (event) => setEdgeTuning('softness', event.target.value));
els.resetEdgeBtn.addEventListener('click', resetEdgeTuning);
els.copyEdgeBtn.addEventListener('click', copyEdgePreset);
els.showMovieTitlesToggle.addEventListener('change', (event) => {
  movieTitleDisplay.showBeforeHover = Boolean(event.target.checked);
  safeStorageSet('imageBank.showMovieTitlesBeforeHover', movieTitleDisplay.showBeforeHover ? 'true' : 'false');
  document.body.classList.toggle('show-movie-titles', movieTitleDisplay.showBeforeHover);
});
els.showTooltipsToggle.addEventListener('change', (event) => {
  tooltipSettings.enabled = Boolean(event.target.checked);
  safeStorageSet('imageBank.tooltipsEnabled', tooltipSettings.enabled ? 'true' : 'false');
  if (!tooltipSettings.enabled) dismissBankTip();
});
els.betaIntervalsToggle.addEventListener('change', (event) => {
  betaIntervalSettings.enabled = Boolean(event.target.checked);
  postBankMessage({
    type: 'TIMELINE_CAPTURE_BANK_SET_BETA_INTERVALS',
    enabled: betaIntervalSettings.enabled
  });
  toast(betaIntervalSettings.enabled ? 'Beta 1–3 second intervals enabled' : 'Beta intervals disabled');
});
els.bankTipClose.addEventListener('click', dismissBankTip);

els.drawer.addEventListener('click', (event) => {
  const routeButton = event.target.closest('[data-route]');
  if (routeButton) navigate(routeButton.dataset.route);
  const collectionButton = event.target.closest('[data-collection]');
  if (collectionButton) navigate('collection', collectionButton.dataset.collection);
  const tagButton = event.target.closest('[data-tag-route]');
  if (tagButton) navigate('tag', tagButton.dataset.tagRoute);
  const filterButton = event.target.closest('[data-filter-tag]');
  if (filterButton) {
    const tag = filterButton.dataset.filterTag;
    state.activeTags.has(tag) ? state.activeTags.delete(tag) : state.activeTags.add(tag);
    render();
  }
});

els.drawer.addEventListener('contextmenu', (event) => {
  const collectionButton = event.target.closest('[data-collection]');
  const tagButton = event.target.closest('[data-tag-route]');
  if (!collectionButton && !tagButton) return;
  event.preventDefault();
  event.stopPropagation();
  state.menuMode = collectionButton ? 'collection-admin' : 'tag-admin';
  state.contextCollection = collectionButton?.dataset.collection || null;
  state.contextTag = tagButton?.dataset.tagRoute || null;
  state.cursorX = event.clientX;
  state.cursorY = event.clientY;
  state.menuOpen = true;
  document.body.classList.add('menu-open');
  renderCursorMenu();
});

els.cursorMenu.addEventListener('click', async (event) => {
  event.stopPropagation();
  if (event.target.closest('[data-cursor-close]')) {
    closeCursorMenu(true);
    renderContent();
    return;
  }
  if (event.target.closest('[data-delete-tag]')) {
    await deleteTagByName(state.contextTag);
    return;
  }
  if (event.target.closest('[data-delete-collection]')) {
    deleteCollectionById(state.contextCollection);
    return;
  }
  if (event.target.closest('[data-movie-open]')) {
    const id = state.contextMovie;
    closeCursorMenu();
    navigate('movie', id);
    return;
  }
  if (event.target.closest('[data-movie-favorite]')) {
    const movie = movieById(state.contextMovie);
    if (movie) await toggleMovieFavorite(movie);
    return;
  }
  if (event.target.closest('[data-download-selected]')) {
    await downloadSelectedImage(false);
    return;
  }
  if (event.target.closest('[data-show-in-folder]')) {
    await downloadSelectedImage(true);
    return;
  }
  if (event.target.closest('[data-go-source]')) {
    await goToSelectedSourceTimestamp();
    return;
  }
  if (event.target.closest('[data-crop-folder]')) {
    const image = [...state.selected].map(imageById).find(Boolean);
    if (image) await openCropEditor(image);
    return;
  }
  if (event.target.closest('[data-reset-folder-crop]')) {
    await resetSelectedFolderCrop();
    return;
  }
  if (event.target.closest('[data-delete-selected]')) {
    await deleteSelectedImages();
    return;
  }
  if (event.target.closest('[data-selected-favorite]')) {
    await toggleSelectedFavorite();
    return;
  }
  const sectionButton = event.target.closest('[data-menu-section]');
  if (sectionButton) {
    state.menuSection = sectionButton.dataset.menuSection;
    renderCursorMenu();
    return;
  }
  if (event.target.closest('[data-set-cover]')) {
    await setSelectedCover();
    return;
  }
  if (event.target.closest('[data-create-tag]')) {
    createTag({ assignToSelection: true });
    return;
  }
  const tagButton = event.target.closest('[data-toggle-tag]');
  if (tagButton) {
    await toggleTagForSelection(tagButton.dataset.toggleTag);
    return;
  }
  const collectionButton = event.target.closest('[data-toggle-collection]');
  if (collectionButton) {
    toggleCollectionForSelection(collectionButton.dataset.toggleCollection);
    return;
  }
});

els.cropCloseBtn.addEventListener('click', closeCropEditor);
els.cropCancelBtn.addEventListener('click', closeCropEditor);
els.cropResetBtn.addEventListener('click', () => {
  cropEditorState.draft = { x: 0, y: 0, width: 1, height: 1 };
  updateCropEditorBox();
});
els.cropApplyBtn.addEventListener('click', () => { void applyCropEditor(); });
els.cropStage.addEventListener('pointerdown', beginCropDrag);
window.addEventListener('pointermove', moveCropDrag, { passive: false });
window.addEventListener('pointerup', endCropDrag);
window.addEventListener('pointercancel', endCropDrag);
els.cropEditor.addEventListener('pointerdown', (event) => {
  if (event.target === els.cropEditor) closeCropEditor();
});
window.addEventListener('resize', () => {
  if (els.cropEditor.classList.contains('open')) layoutCropStage();
});

document.addEventListener('pointermove', wakeUi, { passive: true });
document.addEventListener('pointerdown', (event) => {
  if (event.target.closest('#drawer, #settingsDrawer, #menuBtn, #settingsBtn, #cursorMenu, #zoomDock, #backBtn, #bankTip')) return;
  if (state.menuOpen) {
    closeCursorMenu(true);
    renderContent();
  }
  if (els.settingsDrawer.classList.contains('open')) closeSettings();
});

function handleFullscreenArrowKey(event) {
  const direction = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[event.key];
  if (!direction || event.altKey || event.ctrlKey || event.metaKey) return;
  const active = document.activeElement;
  const editing = active?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName);
  if (editing || state.menuOpen || els.drawer.classList.contains('open') || els.settingsDrawer.classList.contains('open')) return;
  const current = currentFullscreenCard();
  if (!current || !isFullscreenViewForCard(current)) return;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  navigateFullscreen(direction);
}

window.addEventListener('keydown', handleFullscreenArrowKey, true);

document.addEventListener('keydown', (event) => {
  const textEditing = document.activeElement?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    undo();
    return;
  }
  if (event.key === 'Escape') {
    if (textEditing) {
      document.activeElement?.blur?.();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (els.cropEditor.classList.contains('open')) {
      closeCropEditor();
    } else if (state.menuOpen) {
      closeCursorMenu(true);
      renderContent();
    } else if (els.settingsDrawer.classList.contains('open')) {
      closeSettings();
    } else if (els.drawer.classList.contains('open')) {
      closeDrawer();
    } else if (isMainSortImageView()) {
      state.sort = 'capture';
      activateZoomForCurrentRoute();
      render();
    } else if (state.route !== 'movies') {
      navigate('movies');
    } else {
      postBankMessage({ type: 'TIMELINE_CAPTURE_BANK_REQUEST_CLOSE' });
    }
    return;
  }
  if (textEditing) return;
  if (event.code === 'Space') {
    event.preventDefault();
    spacePanHeld = true;
    document.body.classList.add('space-pan');
    return;
  }
  if (event.key === '=' || event.key === '+') relativeZoom(1.22);
  if (event.key === '-' || event.key === '_') relativeZoom(1 / 1.22);
  if (event.key.toLowerCase() === 'f' && state.selected.size) toggleSelectedFavorite();
  if (event.key.toLowerCase() === 'm') els.drawer.classList.contains('open') ? closeDrawer() : openDrawer();
});

window.addEventListener('resize', () => applyCineScanStudyTools(), { passive: true });

window.addEventListener('wheel', (event) => {
  if (!els.content.contains(event.target) || isScrollView()) return;
  event.preventDefault();
}, { passive: false, capture: true });

['gesturestart', 'gesturechange', 'gestureend'].forEach((eventName) => {
  window.addEventListener(eventName, (event) => {
    if (!els.content.contains(event.target) || isScrollView()) return;
    event.preventDefault();
  }, { passive: false, capture: true });
});

els.content.addEventListener('wheel', (event) => {
  if (isScrollView()) return;
  event.preventDefault();
  event.stopPropagation();
  const precisionWheel = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && (
    Math.abs(event.deltaX) > 0 ||
    !Number.isInteger(event.deltaY) ||
    Math.abs(event.deltaY) < 45
  );
  if (IS_MAC_PLATFORM && precisionWheel) inputProfile.probableTrackpadUntil = performance.now() + 1600;
  const modeScale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? 16
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? window.innerHeight
      : 1;
  let pixelX = event.deltaX * modeScale;
  let pixelY = event.deltaY * modeScale;

  if (!event.ctrlKey && !event.metaKey) {
    // Discrete wheel notches and trackpad deltas both feed the same spring.
    // Shift-wheel becomes horizontal while native two-axis trackpads keep both.
    if (event.shiftKey && Math.abs(pixelX) < Math.abs(pixelY)) {
      pixelX += pixelY;
      pixelY = 0;
    }
    queueWheelPan(pixelX, pixelY);
    return;
  }

  cancelWheelPan();
  cancelPanInertia();
  beginZoomFocus(event.clientX, event.clientY);
  const pixelDelta = pixelY || pixelX;
  const zoomMultiplier = zoomSpeed.value / 100;
  let logStep = Math.max(-.42, Math.min(.42, -pixelDelta * .00125 * zoomMultiplier));
  const bounds = zoomBounds();
  const current = currentZoomTarget();

  // Once a tile reaches the fullscreen detent, continued zooming inward stays
  // available but becomes intentionally slower for precise inspection.
  if (state.route !== 'movies' && logStep > 0 && current >= bounds.fullscreen * .995) logStep *= .38;

  const nextLog = Math.max(Math.log(bounds.min), Math.min(Math.log(bounds.max), zoomMotion.targetLog + logStep));
  setZoom(
    Math.exp(nextLog),
    null,
    event.clientX,
    event.clientY,
    { bypassFullscreenSnap: logStep < 0 }
  );
}, { passive: false });

els.content.addEventListener('pointerdown', beginPan, { capture: true });
els.content.addEventListener('pointermove', movePan, { passive: false });
els.content.addEventListener('pointerup', endPan);
els.content.addEventListener('pointercancel', endPan);

document.addEventListener('keyup', (event) => {
  if (event.code !== 'Space') return;
  spacePanHeld = false;
  document.body.classList.remove('space-pan');
});
window.addEventListener('blur', () => {
  spacePanHeld = false;
  document.body.classList.remove('space-pan');
  endPan({ pointerId: panMotion.pointerId });
});

window.addEventListener('resize', () => {
  if (state.menuOpen) positionCursorMenu();
  zoomMotion.targetLog = Math.log(clampZoom(Math.exp(zoomMotion.targetLog)));
  state.zoom = clampZoom(state.zoom);
  updateGridColumns();
  if (zoomMotion.anchor?.selector) {
    const viewport = els.content.getBoundingClientRect();
    zoomMotion.anchor.viewportCenterX = viewport.left + viewport.width / 2;
    zoomMotion.anchor.viewportCenterY = viewport.top + viewport.height / 2;
  }
  applyZoomVisual();
  clampToVisualCoverage(1);
});

document.body.classList.toggle('mac-input', IS_MAC_PLATFORM);
render();
void loadLocalLibrary()
  .then((status) => {
    postBankMessage({
      type: 'TIMELINE_CAPTURE_BANK_READY',
      version: IMAGE_BANK_APP_VERSION,
      ...status
    });
  })
  .catch((error) => {
    postBankMessage({
      type: 'TIMELINE_CAPTURE_BANK_READY',
      version: IMAGE_BANK_APP_VERSION,
      error: error?.message || String(error)
    });
  });

wakeUi();
