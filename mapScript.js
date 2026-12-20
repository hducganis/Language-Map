// Track unique ids, languages, and unique speakers per language across all loaded CSV files
const uniqueIds = new Set();
const uniqueLanguages = new Set();
const globalLanguageCounts = new Map(); // key: language -> Set of unique respondent Ids
const personLanguages = new Map();      // key: respondent Id -> Set of distinct languages spoken

// Track per-building stats: buildingName -> { responseIds: Set, languageCounts: Map<lang, Set<id>> }
const buildingStats = new Map();

// ---------------------------------------------------------------------------
// Seward Place Grouping (South vs. North of Roger Hull)
// ---------------------------------------------------------------------------
const SEWARD_SOUTH_LABEL = "Seward Place Housing (South)";
const SEWARD_NORTH_LABEL = "Seward Place Housing (North)";

// 201–233 Seward Pl (South of Roger Hull)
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

// 301–329 Seward Pl (North of Roger Hull)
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

function normalizeBuildingName(rawBuilding) {
  if (SEWARD_SOUTH_BUILDINGS.has(rawBuilding)) return SEWARD_SOUTH_LABEL;
  if (SEWARD_NORTH_BUILDINGS.has(rawBuilding)) return SEWARD_NORTH_LABEL;
  return rawBuilding;
}

// Building Highlights lookup (single string OR array of swipeable highlights)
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

// Overlap adjacent tiles by 1px to eliminate sub-pixel grid seams across all skins and zoom levels
(function () {
  const originalInitTile = L.GridLayer.prototype._initTile;
  L.GridLayer.include({
    _initTile: function (tile) {
      originalInitTile.call(this, tile);
      const tileSize = this.getTileSize();
      tile.style.width = tileSize.x + 0 + "px";
      tile.style.height = tileSize.y + 0 + "px";
    }
  });
})();

const ZOOM = true; // true to display zoom controls, false otherwise

const DEFAULT_CAMPUS_ZOOM = 16;
const DEFAULT_INSET_ZOOM = 18;

// The area visitors are allowed to see on the main campus map: [southwest corner, northeast corner]
const campusBounds_halfWindow = L.latLngBounds(
  [42.8130, -73.9375], // southwest
  [42.8220, -73.9205]  // northeast
);

// Adjust these small offsets to nudge the campus on screen:
// Positive LAT_SHIFT -> campus moves DOWN | Negative LAT_SHIFT -> campus moves UP
// Negative LON_SHIFT -> campus moves RIGHT | Positive LON_SHIFT -> campus moves LEFT
const LAT_SHIFT = 0.0;
const LON_SHIFT = -0.0035;

// Expand the bounds to include both the original campus AND the shifted view
const campusBounds_fullWindow = L.latLngBounds(
  [42.8130 + LAT_SHIFT, -73.9380 + LON_SHIFT], // southwest
  [42.8220 + LAT_SHIFT, -73.9160 + LON_SHIFT]  // northeast
);

// Map Center coordinates
const MAP_CENTER = [42.8175 + LAT_SHIFT, -73.9300 + LON_SHIFT];

// Kelly Adirondack Center coordinates
const KELLY_CENTER = [42.789156, -73.881045];

// Kelly Adirondack Center bounds
const kellyBounds = L.latLngBounds(
  [42.7887, -73.8826], // southwest
  [42.7895, -73.8815]  // northeast
);

function isKellyCenter(lat, lon) {
  return lat < 42.80 && lon > -73.90;
}

// Add your Jawg access token here
const JAWG_ACCESS_TOKEN = "y1OYv63med0QMZo8xD9mcrqlFPiBVSttPCydHAp6QbpURzxfC82TJxrUlzgBeG5U";

// Jawg Streets tile URL template
const UNION_STYLE_ID = "dba8f3ff-7b03-4878-8b59-5d3fe3ef6ecb"; // From Jawg Lab
const STYLE_ID = "jawg-dark"; // From Jawg Lab
const JAWG_TILE_URL = `https://tile.jawg.io/${UNION_STYLE_ID}/{z}/{x}/{y}{r}.png?access-token=${JAWG_ACCESS_TOKEN}`;
const JAWG_ATTRIBUTION = '<a href="https://www.jawg.io?utm_medium=map&utm_source=cruz" target="_blank">&copy; <b>Jawg</b>Maps</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// ---------------------------------------------------------------------------
// 1. Initialize Main Campus Map
// ---------------------------------------------------------------------------
const map = L.map("map", {
  center: MAP_CENTER,
  zoom: DEFAULT_CAMPUS_ZOOM,
  maxZoom: 18,
  minZoom: 16,
  zoomControl: ZOOM,
  zoomSnap: 1,              // Allows smooth fractional zoom steps instead of hard integer jumps
  zoomDelta: 1,              // Smooth mouse-wheel step increments
  wheelPxPerZoomLevel: 120,    // Natural deceleration curve for mouse wheels
  maxBounds: campusBounds_fullWindow,   // visitor can't pan outside this box
  maxBoundsViscosity: 1.0               // 1.0 = hard wall, lower = bouncy edge
});

L.tileLayer(JAWG_TILE_URL, {
  maxZoom: 18,
  minZoom: 16,
  subdomains: 'abcd',          // Balances requests across 4 parallel channels
  keepBuffer: 4,               // Retains 4 extra rows/columns of tiles around viewport to prevent blank fringes
  updateInterval: 100,         // Throttles tile updates during dragging to maintain 60 FPS
  updateWhenZooming: false,
  updateWhenIdle: true,
  attribution: JAWG_ATTRIBUTION
}).addTo(map);

// ---------------------------------------------------------------------------
// 2. Initialize Inset Map (Kelly Adirondack Center)
// ---------------------------------------------------------------------------
const insetMap = L.map("inset-map", {
  center: KELLY_CENTER,
  zoom: DEFAULT_INSET_ZOOM,
  minZoom: 18,
  maxZoom: 19,
  zoomControl: false,
  zoomSnap: 1,              // Allows smooth fractional zoom steps instead of hard integer jumps
  zoomDelta: 1,              // Smooth mouse-wheel step increments
  wheelPxPerZoomLevel: 120,    // Natural deceleration curve for mouse wheels
  maxBounds: kellyBounds,
  maxBoundsViscosity: 1.0,
  attributionControl: false
});

L.tileLayer(JAWG_TILE_URL, {
  maxZoom: 19,
  minZoom: 18,
  subdomains: 'abcd',          // Balances requests across 4 parallel channels
  keepBuffer: 4,               // Retains 4 extra rows/columns of tiles around viewport to prevent blank fringes
  updateInterval: 100,         // Throttles tile updates during dragging to maintain 60 FPS
  attribution: false           // Keep the inset map uncluttered
}).addTo(insetMap);

// ---------------------------------------------------------------------------
// Custom Icons
// ---------------------------------------------------------------------------
const pinIcon = L.icon({
  iconUrl: "icons/pin1.png",
  iconSize: [30, 30]
});

const buttonIcon = L.icon({
  iconUrl: "icons/button.png",
  iconSize: [15, 15]
});

const frenchIcon = L.icon({
  iconUrl: "icons/flags/franceFlag.png",
  iconSize: [20, 20]
});

// ---------------------------------------------------------------------------
// Helpers & CSV Loading
// ---------------------------------------------------------------------------
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function capitalize(text) {
  return text.replace(/\b\w/g, letter => letter.toUpperCase());
}

// The three csv files written by build_points.py
const POINT_FILES = [
  "data/plotting_data/student_points.csv",
  "data/plotting_data/staff_points.csv",
  "data/plotting_data/faculty_points.csv"
];

function plotPoints(url) {
  return fetch(url)
    .then(response => {
      if (!response.ok) {
        throw new Error(`Could not load ${url} (${response.status})`);
      }
      return response.text();
    })
    .then(text => {
      const lines = text.trim().split(/\r?\n/);
      let count = 0;

      // Skip header row: Id,Language,Latitude,Longitude,Building
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === "") continue;

        // Split into 5 columns (preserving any commas inside Building name)
        const parts = line.split(",");
        const id = parts[0];
        const language = parts[1];
        const lat = parts[2];
        const lon = parts[3];
        const rawBuilding = parts.slice(4).join(",").replace(/^"|"$/g, "").trim() || "Unknown Building";
        const building = normalizeBuildingName(rawBuilding);

        const latitude = Number(lat);
        const longitude = Number(lon);

        if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
          console.warn(`Skipping row ${i + 1} of ${url}: ${line}`);
          continue;
        }

        const trimmedId = id ? id.trim() : "";
        if (trimmedId !== "") {
          uniqueIds.add(trimmedId);
        }

        const normalizedLang = language.trim().toLowerCase();
        uniqueLanguages.add(normalizedLang);

        // Track unique speakers (respondent Ids) per language across the entire map
        if (!globalLanguageCounts.has(normalizedLang)) {
          globalLanguageCounts.set(normalizedLang, new Set());
        }
        if (trimmedId !== "") {
          globalLanguageCounts.get(normalizedLang).add(trimmedId);

          // Track distinct languages spoken by each unique person
          if (!personLanguages.has(trimmedId)) {
            personLanguages.set(trimmedId, new Set());
          }
          personLanguages.get(trimmedId).add(normalizedLang);
        }

        // Record per-building stats
        if (!buildingStats.has(building)) {
          buildingStats.set(building, {
            responseIds: new Set(),
            languageCounts: new Map()
          });
        }
        const stats = buildingStats.get(building);
        if (trimmedId !== "") {
          stats.responseIds.add(trimmedId);
        }

        // Track unique speakers (respondent Ids) per language in this building
        if (!stats.languageCounts.has(normalizedLang)) {
          stats.languageCounts.set(normalizedLang, new Set());
        }
        if (trimmedId !== "") {
          stats.languageCounts.get(normalizedLang).add(trimmedId);
        }

        const targetMap = isKellyCenter(latitude, longitude) ? insetMap : map;
        const clusterGroup = getBuildingClusterGroup(building, targetMap);

        L.marker([latitude, longitude], {
          icon: buttonIcon,
          language: normalizedLang
        }).addTo(clusterGroup);

        count++;
      }

      console.log(`Added ${count} pins from ${url}`);
      return count;
    })
    .catch(error => {
      console.error(error);
      return 0;
    });
}

// Plot markers across all categories
Promise.all(POINT_FILES.map(plotPoints)).then(counts => {
  const total = counts.reduce((sum, count) => sum + count, 0);
  console.log(`Added ${total} language pins from ${uniqueIds.size} unique responses`);

  const totalResponsesEl = document.getElementById("stat-total-responses");
  const uniqueLangsEl = document.getElementById("stat-unique-langs");
  if (totalResponsesEl) totalResponsesEl.textContent = uniqueIds.size.toLocaleString();
  if (uniqueLangsEl) uniqueLangsEl.textContent = uniqueLanguages.size.toLocaleString();

  renderRankedLanguages("main-languages-list", globalLanguageCounts);

  // Compute multilingual speaker counts (2+, 3+, and 4+ languages)
  let twoOrMore = 0;
  let threeOrMore = 0;
  let fourOrMore = 0;
  let fiveOrMore = 0;
  let sixOrMore = 0;

  for (const langs of personLanguages.values()) {
    if (langs.size >= 2) twoOrMore++;
    if (langs.size >= 3) threeOrMore++;
    if (langs.size >= 4) fourOrMore++;
    if (langs.size >= 5) fiveOrMore++;
    if (langs.size >= 6) sixOrMore++;
  }

  LANGUAGE_FACTS = [
    `<strong>${twoOrMore.toLocaleString()}</strong> people speak <strong>2</strong> or more languages.`,
    `<strong>${threeOrMore.toLocaleString()}</strong> people speak <strong>3</strong> or more languages.`,
    `<strong>${fourOrMore.toLocaleString()}</strong> people speak <strong>4</strong> or more languages.`,
    `<strong>${fiveOrMore.toLocaleString()}</strong> people speak <strong>5</strong> or more languages.`,
    `<strong>${sixOrMore.toLocaleString()}</strong> people speak <strong>6</strong> or more languages.`
  ];

  currentFactIndex = 0;
  if (factTextEl) {
    factTextEl.innerHTML = LANGUAGE_FACTS[0];
  }
});


// ---------------------------------------------------------------------------
// Side Panel Interactivity (Toggle, Rotating Facts & Building Detail View)
// ---------------------------------------------------------------------------
const sidePanel = document.getElementById("side-panel");
const panelToggle = document.getElementById("panel-toggle");
const mainPanelView = document.getElementById("main-panel-view");
const buildingPanelView = document.getElementById("building-panel-view");

if (panelToggle && sidePanel) {
  panelToggle.addEventListener("click", () => {
    const isCollapsed = sidePanel.classList.toggle("collapsed");
    document.body.classList.toggle("panel-collapsed", isCollapsed);

    // -> when clicking reveals the panel, <- when clicking hides the panel
    panelToggle.innerHTML = isCollapsed ? "&rarr;" : "&larr;";
    panelToggle.title = isCollapsed ? "Show Side Panel" : "Hide Side Panel";
    panelToggle.setAttribute("aria-label", panelToggle.title);
  });
}

let LANGUAGE_FACTS = [
  "Loading map highlights..."
];

let currentFactIndex = 0;
const factTextEl = document.getElementById("fact-text");
const nextFactBtn = document.getElementById("next-fact-btn");

if (nextFactBtn && factTextEl) {
  nextFactBtn.addEventListener("click", () => {
    currentFactIndex = (currentFactIndex + 1) % LANGUAGE_FACTS.length;
    factTextEl.innerHTML = LANGUAGE_FACTS[currentFactIndex];
  });
}

// Swipeable Building Highlights (e.g., Seward Place theme houses)
let currentBuildingHighlights = [];
let currentBuildingHighlightIndex = 0;
const buildingHighlightTextEl = document.getElementById("building-highlights-text");
const nextBuildingHighlightBtn = document.getElementById("next-building-highlight-btn");

if (nextBuildingHighlightBtn && buildingHighlightTextEl) {
  nextBuildingHighlightBtn.addEventListener("click", () => {
    if (currentBuildingHighlights.length <= 1) return;
    currentBuildingHighlightIndex =
      (currentBuildingHighlightIndex + 1) % currentBuildingHighlights.length;
    buildingHighlightTextEl.textContent =
      currentBuildingHighlights[currentBuildingHighlightIndex];
  });
}

function renderRankedLanguages(listElId, languageCounts) {
  const listEl = document.getElementById(listElId);
  if (!listEl) return;

  const rankedLangs = Array.from(languageCounts.entries())
    .map(([lang, value]) => [lang, value instanceof Set ? value.size : value])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  listEl.innerHTML = rankedLangs
    .map(([lang, count]) => `
      <li class="lang-rank-item">
        <span class="lang-name">${escapeHtml(capitalize(lang))}</span>
        <span class="lang-count">${count.toLocaleString()}</span>
      </li>
    `)
    .join("");
}

function showBuildingPanel(buildingName) {
  const stats = buildingStats.get(buildingName);
  if (!stats || !mainPanelView || !buildingPanelView) return;

  // 1. Building Name Header
  const headerEl = document.getElementById("building-header-name");
  if (headerEl) headerEl.textContent = buildingName;

  // 2. Building Overview Stats
  const respEl = document.getElementById("building-stat-responses");
  const langEl = document.getElementById("building-stat-langs");
  if (respEl) respEl.textContent = stats.responseIds.size.toLocaleString();
  if (langEl) langEl.textContent = stats.languageCounts.size.toLocaleString();

  // 3. Building Highlights (single string OR swipeable list of theme houses)
  const highlightData = BUILDING_HIGHLIGHTS[buildingName];
  if (Array.isArray(highlightData) && highlightData.length > 0) {
    currentBuildingHighlights = highlightData;
    currentBuildingHighlightIndex = 0;
    if (buildingHighlightTextEl) {
      buildingHighlightTextEl.textContent = currentBuildingHighlights[0];
    }
    if (nextBuildingHighlightBtn) {
      nextBuildingHighlightBtn.classList.toggle("hidden", highlightData.length <= 1);
    }
  } else {
    currentBuildingHighlights = [];
    currentBuildingHighlightIndex = 0;
    if (buildingHighlightTextEl) {
      buildingHighlightTextEl.textContent =
        highlightData ||
        "Campus building with community members contributing to Union's linguistic diversity.";
    }
    if (nextBuildingHighlightBtn) {
      nextBuildingHighlightBtn.classList.add("hidden");
    }
  }

  // 4. Ranked List of Spoken Languages
  renderRankedLanguages("building-languages-list", stats.languageCounts);

  // Swap to building view
  mainPanelView.classList.add("hidden");
  buildingPanelView.classList.remove("hidden");

  // Auto-expand the side panel if it is currently collapsed
  if (sidePanel && sidePanel.classList.contains("collapsed") && panelToggle) {
    panelToggle.click();
  }
}

function showMainPanel() {
  if (!mainPanelView || !buildingPanelView) return;
  buildingPanelView.classList.add("hidden");
  mainPanelView.classList.remove("hidden");

  // Smoothly zoom out and re-center on the full campus
  map.flyTo(MAP_CENTER, DEFAULT_CAMPUS_ZOOM, {
    duration: 0.6
  });
}

// Clicking anywhere on either map brings the side panel back to the main display
map.on("click", showMainPanel);
insetMap.on("click", showMainPanel);


// ---------------------------------------------------------------------------
// Per-Building Cluster Groups (Strictly One Cluster Per Building)
// ---------------------------------------------------------------------------
const buildingClusters = new Map(); // key: building name -> L.markerClusterGroup

function getBuildingClusterGroup(buildingName, targetMap) {
  const key = `${targetMap === insetMap ? "inset" : "main"}::${buildingName}`;
  if (buildingClusters.has(key)) {
    return buildingClusters.get(key);
  }

  const group = L.markerClusterGroup({
    maxClusterRadius: 1500,       // Large radius so all pins in THIS building/group always stay in 1 cluster
    singleMarkerMode: true,       // Even a building with 1 language gets a consistent badge
    spiderfyOnMaxZoom: false,
    showCoverageOnHover: false,
    zoomToBoundsOnClick: false,   // Open the building side panel instead of zooming
    iconCreateFunction: function (cluster) {
      const markers = cluster.getAllChildMarkers();
      const distinctLangs = new Set(markers.map(m => m.options.language));
      const count = distinctLangs.size;

      const size = count >= 15 ? 40 : count >= 5 ? 34 : 28;

      return L.divIcon({
        html: `<div class="lang-cluster-badge" title="${escapeHtml(buildingName)}: ${count} distinct language${count === 1 ? "" : "s"}">${count}</div>`,
        className: "lang-cluster-icon",
        iconSize: L.point(size, size)
      });
    }
  });

  function handleBuildingClick(e) {
    L.DomEvent.stopPropagation(e); // Prevent the map click listener from resetting to the main panel
    showBuildingPanel(buildingName);

    // Smoothly center and zoom in on the clicked building
    const targetZoom = targetMap === insetMap ? 19 : 18;
    targetMap.flyTo(e.layer.getLatLng(), targetZoom, {
      duration: 0.6 // Animation speed in seconds
    });
  }

  // Multi-point clusters fire "clusterclick"; single-point clusters fire "click"
  group.on("clusterclick", handleBuildingClick);
  group.on("click", handleBuildingClick);

  targetMap.addLayer(group);
  buildingClusters.set(key, group);
  return group;
}
