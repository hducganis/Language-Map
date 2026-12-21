// ---------------------------------------------------------------------------
// Configuration & Constants
// ---------------------------------------------------------------------------
const POINTS_CSV_URL = "data/plotting_data/points.csv";

const MAP_CONFIG = {
  showZoomControl: true,
  defaultCampusZoom: 16,
  defaultInsetZoom: 18,
  latShift: 0.0,
  lonShift: -0.0035,
  kellyCenter: [42.789156, -73.881045],
  kellyBounds: L.latLngBounds([42.7887, -73.8826], [42.7895, -73.8815]),
  jawgAccessToken: "y1OYv63med0QMZo8xD9mcrqlFPiBVSttPCydHAp6QbpURzxfC82TJxrUlzgBeG5U",
  jawgStyleId: "dba8f3ff-7b03-4878-8b59-5d3fe3ef6ecb",
  jawgAttribution:
    '<a href="https://www.jawg.io?utm_medium=map&utm_source=cruz" target="_blank">&copy; <b>Jawg</b>Maps</a> ' +
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
};

MAP_CONFIG.campusCenter = [
  42.8175 + MAP_CONFIG.latShift,
  -73.9300 + MAP_CONFIG.lonShift
];

MAP_CONFIG.campusBounds = L.latLngBounds(
  [42.8130 + MAP_CONFIG.latShift, -73.9380 + MAP_CONFIG.lonShift],
  [42.8220 + MAP_CONFIG.latShift, -73.9160 + MAP_CONFIG.lonShift]
);

MAP_CONFIG.jawgTileUrl =
  `https://tile.jawg.io/${MAP_CONFIG.jawgStyleId}/{z}/{x}/{y}{r}.png?access-token=${MAP_CONFIG.jawgAccessToken}`;

// Seward Place Grouping (South vs. North of Roger Hull)
const SEWARD_SOUTH_LABEL = "Seward Place Housing (South)";
const SEWARD_NORTH_LABEL = "Seward Place Housing (North)";

const SEWARD_SOUTH_BUILDINGS = new Set([
  "ARTS House",
  "Thurston House",
  "Maker House",
  "Entrepreneurship House",
  "Symposium House",
  "1206496965",
  "Seward Place (Way 1206496965)",
  "Seward Place (Way 1206496961)",
  "Seward Place (Way 1206496960)",
  "Seward Place (Way 1206496962)",
  "Seward Place (Way 1206496963)",
  "Seward Place (Way 1206496969)",
  "Seward Place (Way 1206496970)",
  "Seward Place (Way 1206496971)"
]);

const SEWARD_NORTH_BUILDINGS = new Set([
  "Iris House",
  "Dickens House",
  "Serenity House",
  "Tech House",
  "Seward Place (Way 1243335576)",
  "Seward Place (Way 1243335577)",
  "Seward Place (Way 1243335578)",
  "Seward Place (Way 1243335579)",
  "Seward Place (Way 1243335580)",
  "Seward Place (Way 1243335581)",
  "Seward Place (Way 1243335582)",
  "Seward Place (Way 1243335583)",
  "Seward Place (Way 1243335585)",
  "Seward Place (Way 1243335584)"
]);

const BUILDING_HIGHLIGHTS = {
  "Peter Irving Wold Center": "Home to Engineering, Computer Science, and interdisciplinary research labs.",
  "Humanities Building": "Houses Modern Languages & Literatures, Classics, English, and History.",
  "Social Sciences Building": "Home to Economics, Political Science, Sociology, and Anthropology.",
  [SEWARD_SOUTH_LABEL]: [
    "ARTS House",
    "Thurston House",
    "Maker House",
    "Entrepreneurship House",
    "Multicultural Greek Council",
    "Symposium House"
  ],
  [SEWARD_NORTH_LABEL]: [
    "Iris House",
    "Dickens House",
    "Serenity House",
    "Tech House"
  ]
};

const DEFAULT_BUILDING_HIGHLIGHT =
  "Campus building with community members contributing to Union's linguistic diversity.";

const MULTILINGUAL_THRESHOLDS = [2, 3, 4, 5, 6];

// ---------------------------------------------------------------------------
// Application State & DOM References
// ---------------------------------------------------------------------------
const state = {
  uniqueIds: new Set(),
  uniqueLanguages: new Set(),
  globalLanguageCounts: new Map(), // language -> Set<id>
  personLanguages: new Map(),      // id -> Set<language>
  buildingStats: new Map(),        // building -> { responseIds: Set<id>, languageCounts: Map<lang, Set<id>> }
  buildingClusters: new Map(),     // "main|inset::building" -> L.markerClusterGroup
  languageFacts: ["Loading map highlights..."],
  currentFactIndex: 0,
  currentBuildingHighlights: [],
  currentBuildingHighlightIndex: 0
};

const DOM = {
  sidePanel: document.getElementById("side-panel"),
  panelToggle: document.getElementById("panel-toggle"),
  mainPanelView: document.getElementById("main-panel-view"),
  buildingPanelView: document.getElementById("building-panel-view"),
  totalResponses: document.getElementById("stat-total-responses"),
  uniqueLangs: document.getElementById("stat-unique-langs"),
  factText: document.getElementById("fact-text"),
  nextFactBtn: document.getElementById("next-fact-btn"),
  buildingHeaderName: document.getElementById("building-header-name"),
  buildingStatResponses: document.getElementById("building-stat-responses"),
  buildingStatLangs: document.getElementById("building-stat-langs"),
  buildingHighlightText: document.getElementById("building-highlights-text"),
  nextBuildingHighlightBtn: document.getElementById("next-building-highlight-btn")
};

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------
function normalizeBuildingName(rawBuilding) {
  if (SEWARD_SOUTH_BUILDINGS.has(rawBuilding)) return SEWARD_SOUTH_LABEL;
  if (SEWARD_NORTH_BUILDINGS.has(rawBuilding)) return SEWARD_NORTH_LABEL;
  return rawBuilding;
}

function isKellyCenter(lat, lon) {
  return lat < 42.80 && lon > -73.90;
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function capitalize(text) {
  return text.replace(/\b\w/g, letter => letter.toUpperCase());
}

function addToMapSet(mapObj, key, value) {
  if (!mapObj.has(key)) {
    mapObj.set(key, new Set());
  }
  if (value !== "") {
    mapObj.get(key).add(value);
  }
}

// ---------------------------------------------------------------------------
// Map Initialization
// ---------------------------------------------------------------------------
function applyTileSeamPatch() {
  const originalInitTile = L.GridLayer.prototype._initTile;
  L.GridLayer.include({
    _initTile: function (tile) {
      originalInitTile.call(this, tile);
      const tileSize = this.getTileSize();
      tile.style.width = `${tileSize.x}px`;
      tile.style.height = `${tileSize.y}px`;
    }
  });
}

function addJawgTileLayer(targetMap, { minZoom, maxZoom, attribution = false, extraOptions = {} }) {
  L.tileLayer(MAP_CONFIG.jawgTileUrl, {
    minZoom,
    maxZoom,
    subdomains: "abcd",
    keepBuffer: 4,
    updateInterval: 100,
    attribution,
    ...extraOptions
  }).addTo(targetMap);
}

function initMaps() {
  applyTileSeamPatch();

  const mainMap = L.map("map", {
    center: MAP_CONFIG.campusCenter,
    zoom: MAP_CONFIG.defaultCampusZoom,
    minZoom: 16,
    maxZoom: 18,
    zoomControl: MAP_CONFIG.showZoomControl,
    zoomSnap: 1,
    zoomDelta: 1,
    wheelPxPerZoomLevel: 120,
    maxBounds: MAP_CONFIG.campusBounds,
    maxBoundsViscosity: 1.0
  });

  addJawgTileLayer(mainMap, {
    minZoom: 16,
    maxZoom: 18,
    attribution: MAP_CONFIG.jawgAttribution,
    extraOptions: { updateWhenZooming: false, updateWhenIdle: true }
  });

  const insetMap = L.map("inset-map", {
    center: MAP_CONFIG.kellyCenter,
    zoom: MAP_CONFIG.defaultInsetZoom,
    minZoom: 18,
    maxZoom: 19,
    zoomControl: false,
    zoomSnap: 1,
    zoomDelta: 1,
    wheelPxPerZoomLevel: 120,
    maxBounds: MAP_CONFIG.kellyBounds,
    maxBoundsViscosity: 1.0,
    attributionControl: false
  });

  addJawgTileLayer(insetMap, {
    minZoom: 18,
    maxZoom: 19,
    attribution: false
  });

  return { mainMap, insetMap };
}

const { mainMap, insetMap } = initMaps();

const buttonIcon = L.icon({
  iconUrl: "icons/button.png",
  iconSize: [15, 15]
});

// ---------------------------------------------------------------------------
// Per-Building Cluster Groups
// ---------------------------------------------------------------------------
function createClusterIcon(buildingName, cluster) {
  const markers = cluster.getAllChildMarkers();
  const distinctLangs = new Set(markers.map(m => m.options.language));
  const count = distinctLangs.size;
  const size = count >= 15 ? 40 : count >= 5 ? 34 : 28;
  const tooltip = `${escapeHtml(buildingName)}: ${count} distinct language${count === 1 ? "" : "s"}`;

  return L.divIcon({
    html: `<div class="lang-cluster-badge" title="${tooltip}">${count}</div>`,
    className: "lang-cluster-icon",
    iconSize: L.point(size, size)
  });
}

function getBuildingClusterGroup(buildingName, targetMap) {
  const key = `${targetMap === insetMap ? "inset" : "main"}::${buildingName}`;
  if (state.buildingClusters.has(key)) {
    return state.buildingClusters.get(key);
  }

  const group = L.markerClusterGroup({
    maxClusterRadius: 1500,
    singleMarkerMode: true,
    spiderfyOnMaxZoom: false,
    showCoverageOnHover: false,
    zoomToBoundsOnClick: false,
    iconCreateFunction: cluster => createClusterIcon(buildingName, cluster)
  });

  const handleBuildingClick = e => {
    L.DomEvent.stopPropagation(e);
    showBuildingPanel(buildingName);

    const targetZoom = targetMap === insetMap ? 19 : 18;
    targetMap.flyTo(e.layer.getLatLng(), targetZoom, { duration: 0.6 });
  };

  group.on("clusterclick", handleBuildingClick);
  group.on("click", handleBuildingClick);

  targetMap.addLayer(group);
  state.buildingClusters.set(key, group);
  return group;
}

// ---------------------------------------------------------------------------
// CSV Parsing, Stats Recording & Marker Plotting
// ---------------------------------------------------------------------------
function parseCsvRow(line) {
  // Expected columns: Id,Language,Latitude,Longitude,Building
  const parts = line.split(",");
  const id = (parts[0] || "").trim();
  const language = (parts[1] || "").trim().toLowerCase();
  const latitude = Number(parts[2]);
  const longitude = Number(parts[3]);
  const rawBuilding =
    parts.slice(4).join(",").replace(/^"|"$/g, "").trim() || "Unknown Building";

  if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
    return null;
  }

  return {
    id,
    language,
    latitude,
    longitude,
    building: normalizeBuildingName(rawBuilding)
  };
}

function recordPointStats({ id, language, building }) {
  if (id !== "") {
    state.uniqueIds.add(id);
    addToMapSet(state.personLanguages, id, language);
  }

  state.uniqueLanguages.add(language);
  addToMapSet(state.globalLanguageCounts, language, id);

  if (!state.buildingStats.has(building)) {
    state.buildingStats.set(building, {
      responseIds: new Set(),
      languageCounts: new Map()
    });
  }

  const stats = state.buildingStats.get(building);
  if (id !== "") {
    stats.responseIds.add(id);
  }
  addToMapSet(stats.languageCounts, language, id);
}

function addPointMarker({ latitude, longitude, language, building }) {
  const targetMap = isKellyCenter(latitude, longitude) ? insetMap : mainMap;
  const clusterGroup = getBuildingClusterGroup(building, targetMap);

  L.marker([latitude, longitude], {
    icon: buttonIcon,
    language
  }).addTo(clusterGroup);
}

async function loadAndPlotPoints(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Could not load ${url} (${response.status})`);
    }

    const text = await response.text();
    const lines = text.trim().split(/\r?\n/);
    let pinCount = 0;

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line === "") continue;

      const row = parseCsvRow(line);
      if (!row) {
        console.warn(`Skipping row ${i + 1} of ${url}: ${line}`);
        continue;
      }

      recordPointStats(row);
      addPointMarker(row);
      pinCount++;
    }

    console.log(
      `Added ${pinCount} language pins from ${state.uniqueIds.size} unique responses (${url})`
    );
    updateMainPanelStats();
  } catch (error) {
    console.error(error);
  }
}

// ---------------------------------------------------------------------------
// Side Panel Rendering & Interactivity
// ---------------------------------------------------------------------------
function renderRankedLanguages(listElId, languageCounts) {
  const listEl = document.getElementById(listElId);
  if (!listEl) return;

  const rankedLangs = Array.from(languageCounts.entries())
    .map(([lang, value]) => [lang, value instanceof Set ? value.size : value])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  listEl.innerHTML = rankedLangs
    .map(
      ([lang, count]) => `
        <li class="lang-rank-item">
          <span class="lang-name">${escapeHtml(capitalize(lang))}</span>
          <span class="lang-count">${count.toLocaleString()}</span>
        </li>
      `
    )
    .join("");
}

function computeMultilingualFacts() {
  return MULTILINGUAL_THRESHOLDS.map(threshold => {
    let count = 0;
    for (const langs of state.personLanguages.values()) {
      if (langs.size >= threshold) count++;
    }
    return `<strong>${count.toLocaleString()}</strong> people speak <strong>${threshold}</strong> or more languages.`;
  });
}

function updateMainPanelStats() {
  if (DOM.totalResponses) {
    DOM.totalResponses.textContent = state.uniqueIds.size.toLocaleString();
  }
  if (DOM.uniqueLangs) {
    DOM.uniqueLangs.textContent = state.uniqueLanguages.size.toLocaleString();
  }

  renderRankedLanguages("main-languages-list", state.globalLanguageCounts);

  state.languageFacts = computeMultilingualFacts();
  state.currentFactIndex = 0;
  if (DOM.factText) {
    DOM.factText.innerHTML = state.languageFacts[0];
  }
}

function updateBuildingHighlights(buildingName) {
  const highlightData = BUILDING_HIGHLIGHTS[buildingName];
  const isList = Array.isArray(highlightData) && highlightData.length > 0;

  state.currentBuildingHighlights = isList ? highlightData : [];
  state.currentBuildingHighlightIndex = 0;

  if (DOM.buildingHighlightText) {
    DOM.buildingHighlightText.textContent = isList
      ? highlightData[0]
      : highlightData || DEFAULT_BUILDING_HIGHLIGHT;
  }

  if (DOM.nextBuildingHighlightBtn) {
    DOM.nextBuildingHighlightBtn.classList.toggle("hidden", !isList || highlightData.length <= 1);
  }
}

function showBuildingPanel(buildingName) {
  const stats = state.buildingStats.get(buildingName);
  if (!stats || !DOM.mainPanelView || !DOM.buildingPanelView) return;

  if (DOM.buildingHeaderName) DOM.buildingHeaderName.textContent = buildingName;
  if (DOM.buildingStatResponses) {
    DOM.buildingStatResponses.textContent = stats.responseIds.size.toLocaleString();
  }
  if (DOM.buildingStatLangs) {
    DOM.buildingStatLangs.textContent = stats.languageCounts.size.toLocaleString();
  }

  updateBuildingHighlights(buildingName);
  renderRankedLanguages("building-languages-list", stats.languageCounts);

  DOM.mainPanelView.classList.add("hidden");
  DOM.buildingPanelView.classList.remove("hidden");

  if (DOM.sidePanel && DOM.sidePanel.classList.contains("collapsed") && DOM.panelToggle) {
    DOM.panelToggle.click();
  }
}

function showMainPanel() {
  if (!DOM.mainPanelView || !DOM.buildingPanelView) return;

  DOM.buildingPanelView.classList.add("hidden");
  DOM.mainPanelView.classList.remove("hidden");

  mainMap.flyTo(MAP_CONFIG.campusCenter, MAP_CONFIG.defaultCampusZoom, { duration: 0.6 });
}

function bindUIEvents() {
  if (DOM.panelToggle && DOM.sidePanel) {
    DOM.panelToggle.addEventListener("click", () => {
      const isCollapsed = DOM.sidePanel.classList.toggle("collapsed");
      document.body.classList.toggle("panel-collapsed", isCollapsed);

      DOM.panelToggle.innerHTML = isCollapsed ? "&rarr;" : "&larr;";
      DOM.panelToggle.title = isCollapsed ? "Show Side Panel" : "Hide Side Panel";
      DOM.panelToggle.setAttribute("aria-label", DOM.panelToggle.title);
    });
  }

  if (DOM.nextFactBtn && DOM.factText) {
    DOM.nextFactBtn.addEventListener("click", () => {
      state.currentFactIndex = (state.currentFactIndex + 1) % state.languageFacts.length;
      DOM.factText.innerHTML = state.languageFacts[state.currentFactIndex];
    });
  }

  if (DOM.nextBuildingHighlightBtn && DOM.buildingHighlightText) {
    DOM.nextBuildingHighlightBtn.addEventListener("click", () => {
      if (state.currentBuildingHighlights.length <= 1) return;
      state.currentBuildingHighlightIndex =
        (state.currentBuildingHighlightIndex + 1) % state.currentBuildingHighlights.length;
      DOM.buildingHighlightText.textContent =
        state.currentBuildingHighlights[state.currentBuildingHighlightIndex];
    });
  }

  mainMap.on("click", showMainPanel);
  insetMap.on("click", showMainPanel);
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
bindUIEvents();
loadAndPlotPoints(POINTS_CSV_URL);
