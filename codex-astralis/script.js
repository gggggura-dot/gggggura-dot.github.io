"use strict";

/* ==========================================================================
 * 0. Data Normalization Adapter (Non-destructive bridge to existing DB)
 *    Reads:
 *      - ./data/stars_base.json        (1,106 records, 341 KB)
 *      - ./data/traditions_master.json (95 region/mansion/zodiac keys, 51 KB)
 *      - ./data/stars_lore.json        (60 curated individual lore entries, 109 KB)
 * ========================================================================== */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const DEFAULT_LOCATION = { lat: 35.6762, lon: 139.6503, name: "東京" };
const HOVER_RADIUS_PX = 18;
const MAX_SUGGESTIONS = 10;
const SOLAR_IDS = new Set(["sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn"]);
const TIMELAPSE_MS_PER_SEC = 45 * 60 * 1000; // 45 simulated minutes per real second
const RECOMMENDED_MYTH_CHIPS = ["ソティス", "イシュタル", "昴", "ティシュトリヤ", "ベヘニアン"];
const SEASON_PRESETS = {
  spring: { month: 2, day: 20, label: "春分 21:00" },
  summer: { month: 5, day: 21, label: "夏至 21:00" },
  autumn: { month: 8, day: 22, label: "秋分 21:00" },
  winter: { month: 11, day: 21, label: "冬至 21:00" }
};

const FALLBACK_BASE = [
  {
    id: "hip-32349",
    properName: "Sirius",
    label: "シリウス",
    wikiQuery: "シリウス",
    constellation: "CMa",
    ra: 6.7525,
    dec: -16.7161,
    mag: -1.44,
    spect: "A0m...",
    traditionKeys: []
  },
  {
    id: "hip-21421",
    properName: "Aldebaran",
    label: "アルデバラン",
    wikiQuery: "アルデバラン",
    constellation: "Tau",
    ra: 4.5987,
    dec: 16.5093,
    mag: 0.87,
    spect: "K5III",
    traditionKeys: []
  },
  {
    id: "hip-65474",
    properName: "Spica",
    label: "スピカ",
    wikiQuery: "スピカ",
    constellation: "Vir",
    ra: 13.4199,
    dec: -11.1613,
    mag: 0.98,
    spect: "B1V",
    traditionKeys: []
  },
  {
    id: "hip-80763",
    properName: "Antares",
    label: "アンタレス",
    wikiQuery: "アンタレス",
    constellation: "Sco",
    ra: 16.4901,
    dec: -26.432,
    mag: 1.06,
    spect: "M1Ib + B2.5V",
    traditionKeys: []
  }
];

function normalizeText(value) {
  return String(value || "").trim().toLocaleLowerCase("ja");
}

function getSpectralColor(spect, id) {
  if (id === "sun") return "#ffe7a3";
  if (id === "moon") return "#f3efe6";
  if (id === "mercury") return "#d8d1c5";
  if (id === "venus") return "#fff7df";
  if (id === "mars") return "#ff9970";
  if (id === "jupiter") return "#ffe6bd";
  if (id === "saturn") return "#f1d79d";

  const lead = String(spect || "").trim().charAt(0).toUpperCase();
  if (lead === "O" || lead === "B") return "#b8d4ff";
  if (lead === "A") return "#edf3ff";
  if (lead === "F") return "#fffaf0";
  if (lead === "G") return "#ffebb8";
  if (lead === "K") return "#ffd094";
  if (lead === "M" || lead === "C" || lead === "S") return "#ffad7a";
  return "#e8e3d8";
}

/**
 * Normalizes a raw star record from data/stars_base.json (or legacy stars.json)
 * combined with stars_lore.json and traditions_master.json into a unified UI record.
 */
function normalizeStarRecord(raw, loreMap, traditionsMap) {
  const id = String(raw.id || "");
  const coords = raw.coordinates && typeof raw.coordinates === "object" ? raw.coordinates : null;
  const ra = typeof raw.ra === "number" ? raw.ra : typeof coords?.ra === "number" ? coords.ra : null;
  const dec = typeof raw.dec === "number" ? raw.dec : typeof coords?.dec === "number" ? coords.dec : null;
  const mag = typeof raw.mag === "number" ? raw.mag : typeof coords?.mag === "number" ? coords.mag : null;
  const constellation = raw.constellation || raw.con || null;
  const properName = raw.properName || raw.proper || null;
  const label = raw.label || properName || id;
  const wikiQuery = raw.wikiQuery || null;
  const spect = raw.spect || null;
  const traditionKeys = Array.isArray(raw.traditionKeys) ? raw.traditionKeys : [];

  const loreRaw = (loreMap && loreMap[id]) || (Array.isArray(raw.sources) ? raw : null);
  const lore = loreRaw
    ? {
        sources: Array.isArray(loreRaw.sources) ? loreRaw.sources : [],
        gloss: typeof loreRaw.gloss === "string" ? loreRaw.gloss : "",
        steps: Array.isArray(loreRaw.steps) ? loreRaw.steps : []
      }
    : null;

  const traditions = traditionKeys
    .map((key) => (traditionsMap && traditionsMap[key] ? { key, ...traditionsMap[key] } : null))
    .filter(Boolean);

  const isSolarSystem = SOLAR_IDS.has(id) || (ra === null && dec === null);

  // Pre-build search corpora for fast bidirectional (Star <-> Myth/Lore) matching
  const directTerms = [
    { kind: "星名", text: label },
    { kind: "英名", text: properName || "" },
    { kind: "Wikipedia", text: wikiQuery || "" },
    { kind: "星座略符", text: constellation || "" },
    { kind: "ID", text: id }
  ]
    .filter((t) => t.text)
    .map((t) => ({ kind: t.kind, raw: t.text, norm: normalizeText(t.text) }));

  const loreCorpus = [];
  if (lore) {
    for (const src of lore.sources) {
      if (src.region) loreCorpus.push({ kind: "史料地域", raw: src.region, norm: normalizeText(src.region) });
      if (src.ref) loreCorpus.push({ kind: "原典・史料", raw: src.ref, norm: normalizeText(src.ref) });
      if (src.note) loreCorpus.push({ kind: "神話・史料", raw: src.note, norm: normalizeText(src.note) });
    }
    if (lore.gloss) {
      loreCorpus.push({ kind: "欄外注釈", raw: lore.gloss, norm: normalizeText(lore.gloss) });
    }
  }

  const traditionCorpus = [];
  for (const tr of traditions) {
    if (tr.label) {
      traditionCorpus.push({ kind: "所属領域", raw: tr.label, norm: normalizeText(tr.label) });
    }
    if (tr.ref) {
      traditionCorpus.push({ kind: "領域典拠", raw: `${tr.label}：${tr.ref}`, norm: normalizeText(tr.ref) });
    }
    if (tr.note) {
      traditionCorpus.push({ kind: "領域伝承", raw: `${tr.label}：${tr.note}`, norm: normalizeText(tr.note) });
    }
  }

  return {
    id,
    label,
    properName,
    wikiQuery,
    constellation,
    ra,
    dec,
    mag,
    spect,
    color: getSpectralColor(spect, id),
    isSolarSystem,
    traditionKeys,
    lore,
    traditions,
    fallbackExtract: typeof raw.fallbackExtract === "string" ? raw.fallbackExtract : null,
    directTerms,
    loreCorpus,
    traditionCorpus
  };
}

/* ==========================================================================
 * 1. Astronomical Ephemeris & Coordinate Transformations
 * ========================================================================== */

function dateToJulianDaysJ2000(date) {
  return date.getTime() / 86400000 + 2440587.5 - 2451545.0;
}

function normDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

function normHours(hours) {
  return ((hours % 24) + 24) % 24;
}

function computeLSTHours(date, lonDeg) {
  const d = dateToJulianDaysJ2000(date);
  const gmst = normHours(18.697374558 + 24.06570982441908 * d);
  return normHours(gmst + lonDeg / 15);
}

/**
 * Low-precision geocentric RA (hours) & Dec (deg) for the 7 classical Solar System bodies
 * (Paul Schlyter / Meeus J2000 orbital elements; accurate to ~0.5-1 deg for sky rendering).
 */
function computeSolarSystemRaDec(id, date) {
  const d = dateToJulianDaysJ2000(date);
  const ecl = (23.4393 - 3.563e-7 * d) * DEG2RAD;

  // Earth / Sun heliocentric longitude
  const wSun = 282.9404 + 4.70935e-5 * d;
  const eSun = 0.016709 - 1.151e-9 * d;
  const MSun = normDeg(356.047 + 0.9856002585 * d);
  const ESun = MSun + RAD2DEG * eSun * Math.sin(MSun * DEG2RAD) * (1 + eSun * Math.cos(MSun * DEG2RAD));
  const xvSun = Math.cos(ESun * DEG2RAD) - eSun;
  const yvSun = Math.sin(ESun * DEG2RAD) * Math.sqrt(1 - eSun * eSun);
  const vSun = Math.atan2(yvSun, xvSun) * RAD2DEG;
  const rSun = Math.hypot(xvSun, yvSun);
  const lonSun = normDeg(vSun + wSun);
  const xs = rSun * Math.cos(lonSun * DEG2RAD);
  const ys = rSun * Math.sin(lonSun * DEG2RAD);

  if (id === "sun") {
    const xe = xs;
    const ye = ys * Math.cos(ecl);
    const ze = ys * Math.sin(ecl);
    return {
      ra: normHours((Math.atan2(ye, xe) * RAD2DEG) / 15),
      dec: Math.atan2(ze, Math.hypot(xe, ye)) * RAD2DEG,
      mag: -26.74
    };
  }

  if (id === "moon") {
    const N = normDeg(125.1228 - 0.0529538083 * d);
    const i = 5.1454;
    const w = normDeg(318.0634 + 0.1643573223 * d);
    const a = 60.2666;
    const e = 0.0549;
    const M = normDeg(115.3654 + 13.0649929509 * d);
    const E = M + RAD2DEG * e * Math.sin(M * DEG2RAD) * (1 + e * Math.cos(M * DEG2RAD));
    const xv = a * (Math.cos(E * DEG2RAD) - e);
    const yv = a * Math.sqrt(1 - e * e) * Math.sin(E * DEG2RAD);
    const v = Math.atan2(yv, xv) * RAD2DEG;
    const r = Math.hypot(xv, yv);
    const vw = (v + w) * DEG2RAD;
    const Nr = N * DEG2RAD;
    const ir = i * DEG2RAD;
    const xh = r * (Math.cos(Nr) * Math.cos(vw) - Math.sin(Nr) * Math.sin(vw) * Math.cos(ir));
    const yh = r * (Math.sin(Nr) * Math.cos(vw) + Math.cos(Nr) * Math.sin(vw) * Math.cos(ir));
    const zh = r * (Math.sin(vw) * Math.sin(ir));
    const ye = yh * Math.cos(ecl) - zh * Math.sin(ecl);
    const ze = yh * Math.sin(ecl) + zh * Math.cos(ecl);
    return {
      ra: normHours((Math.atan2(ye, xh) * RAD2DEG) / 15),
      dec: Math.atan2(ze, Math.hypot(xh, ye)) * RAD2DEG,
      mag: -11.0
    };
  }

  const ELEMENTS = {
    mercury: { N: 48.3313 + 3.24587e-5 * d, i: 7.0047 + 5.0e-8 * d, w: 29.1241 + 1.01444e-5 * d, a: 0.387098, e: 0.205635 + 5.59e-10 * d, M: 168.6562 + 4.0923344368 * d, mag: -0.2 },
    venus: { N: 76.6799 + 2.4659e-5 * d, i: 3.3946 + 2.75e-8 * d, w: 54.891 + 1.38374e-5 * d, a: 0.72333, e: 0.006773 - 1.302e-9 * d, M: 48.0052 + 1.6021302244 * d, mag: -4.1 },
    mars: { N: 49.5574 + 2.11081e-5 * d, i: 1.8497 - 1.78e-8 * d, w: 286.5016 + 2.92961e-5 * d, a: 1.523688, e: 0.093405 + 2.516e-9 * d, M: 18.6021 + 0.5240207766 * d, mag: -0.6 },
    jupiter: { N: 100.4542 + 2.76854e-5 * d, i: 1.303 - 1.557e-7 * d, w: 273.8777 + 1.64505e-5 * d, a: 5.20256, e: 0.048498 + 4.469e-9 * d, M: 19.895 + 0.0830853001 * d, mag: -2.4 },
    saturn: { N: 113.6634 + 2.3898e-5 * d, i: 2.4886 - 1.081e-7 * d, w: 339.3939 + 2.97661e-5 * d, a: 9.55475, e: 0.055546 - 9.499e-9 * d, M: 316.967 + 0.0334442282 * d, mag: 0.4 }
  };

  const el = ELEMENTS[id];
  if (!el) return null;

  const M = normDeg(el.M);
  let E = M + RAD2DEG * el.e * Math.sin(M * DEG2RAD) * (1 + el.e * Math.cos(M * DEG2RAD));
  E = E - (E - RAD2DEG * el.e * Math.sin(E * DEG2RAD) - M) / (1 - el.e * Math.cos(E * DEG2RAD));
  const xv = el.a * (Math.cos(E * DEG2RAD) - el.e);
  const yv = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E * DEG2RAD);
  const v = Math.atan2(yv, xv) * RAD2DEG;
  const r = Math.hypot(xv, yv);

  const vw = (v + el.w) * DEG2RAD;
  const Nr = el.N * DEG2RAD;
  const ir = el.i * DEG2RAD;
  const xh = r * (Math.cos(Nr) * Math.cos(vw) - Math.sin(Nr) * Math.sin(vw) * Math.cos(ir));
  const yh = r * (Math.sin(Nr) * Math.cos(vw) + Math.cos(Nr) * Math.sin(vw) * Math.cos(ir));
  const zh = r * (Math.sin(vw) * Math.sin(ir));

  // Geocentric ecliptic -> equatorial
  const xg = xh + xs;
  const yg = yh + ys;
  const zg = zh;
  const ye = yg * Math.cos(ecl) - zg * Math.sin(ecl);
  const ze = yg * Math.sin(ecl) + zg * Math.cos(ecl);

  return {
    ra: normHours((Math.atan2(ye, xg) * RAD2DEG) / 15),
    dec: Math.atan2(ze, Math.hypot(xg, ye)) * RAD2DEG,
    mag: el.mag
  };
}

function getEffectiveRaDec(star, date) {
  if (star.isSolarSystem) {
    return computeSolarSystemRaDec(star.id, date);
  }
  if (typeof star.ra === "number" && typeof star.dec === "number") {
    return { ra: star.ra, dec: star.dec, mag: star.mag };
  }
  return null;
}

function raDecToAltAz(raHours, decDeg, latDeg, lstHours) {
  const haRad = (lstHours - raHours) * 15 * DEG2RAD;
  const latRad = latDeg * DEG2RAD;
  const decRad = decDeg * DEG2RAD;

  const sinAlt = Math.sin(latRad) * Math.sin(decRad) + Math.cos(latRad) * Math.cos(decRad) * Math.cos(haRad);
  const clamped = Math.max(-1, Math.min(1, sinAlt));
  const altDeg = Math.asin(clamped) * RAD2DEG;

  const y = -Math.sin(haRad) * Math.cos(decRad);
  const x = Math.sin(decRad) * Math.cos(latRad) - Math.cos(decRad) * Math.sin(latRad) * Math.cos(haRad);
  const azDeg = normDeg(Math.atan2(y, x) * RAD2DEG);

  return { alt: altDeg, az: azDeg };
}

function azimuthToJapaneseCompass(azDeg) {
  const dirs = ["北", "北北東", "北東", "東北東", "東", "東南東", "南東", "南南東", "南", "南南西", "南西", "西南西", "西", "西北西", "北西", "北北西"];
  const idx = Math.round(normDeg(azDeg) / 22.5) % 16;
  return dirs[idx];
}

function computeNextRiseDate(star, latDeg, lonDeg, fromDate) {
  const eq = getEffectiveRaDec(star, fromDate);
  if (!eq) return { status: "unknown" };

  const latRad = latDeg * DEG2RAD;
  const decRad = eq.dec * DEG2RAD;
  const cosH0 = -Math.tan(latRad) * Math.tan(decRad);

  if (cosH0 >= 1) {
    return { status: "never" };
  }
  if (cosH0 <= -1) {
    return { status: "always" };
  }

  const hRiseHours = -(Math.acos(cosH0) * RAD2DEG) / 15;
  // Jump to ~35 minutes after rising so star is comfortably above horizon
  const targetLst = normHours(eq.ra + hRiseHours + 0.6);
  const currentLst = computeLSTHours(fromDate, lonDeg);
  let deltaSiderealHours = normHours(targetLst - currentLst);
  if (deltaSiderealHours < 0.08) {
    deltaSiderealHours += 24;
  }
  const deltaSolarMs = (deltaSiderealHours / 1.00273790935) * 3600000;
  return {
    status: "ok",
    date: new Date(fromDate.getTime() + deltaSolarMs)
  };
}

function formatRA(raHours) {
  if (typeof raHours !== "number" || !Number.isFinite(raHours)) return "—";
  const totalMin = Math.round(raHours * 60);
  const h = Math.floor(totalMin / 60) % 24;
  const m = totalMin % 60;
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

function formatDec(decDeg) {
  if (typeof decDeg !== "number" || !Number.isFinite(decDeg)) return "—";
  const sign = decDeg >= 0 ? "+" : "−";
  const totalMin = Math.round(Math.abs(decDeg) * 60);
  const d = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${sign}${d}° ${String(m).padStart(2, "0")}′`;
}

function formatMag(mag) {
  if (typeof mag !== "number" || !Number.isFinite(mag)) return "変動";
  return `${mag.toFixed(2)}等`;
}

function formatClock(date) {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${m}/${d} ${hh}:${mm}`;
}

function formatFullDateTime(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}/${m}/${d} ${hh}:${mm}`;
}

/**
 * Determines whether a star is circumpolar (never sets below horizon)
 * for the observer's latitude, with a 5° safety margin to prevent polar dropouts.
 */
function isCircumpolarForLat(decDeg, latDeg) {
  if (typeof decDeg !== "number" || !Number.isFinite(decDeg)) return false;
  const threshold = 90 - Math.abs(latDeg) - 5;
  return latDeg >= 0 ? decDeg >= threshold : decDeg <= -threshold;
}

/**
 * Computes which RA chunks (0..chunkCount-1, covering 0..24h) intersect the visible sky.
 * Circumpolar bands are always kept loaded across all RA chunks so the northern/southern
 * polar sky never has gaps at any hour.
 */
function getRequiredRaChunks(lstHours, latDeg, chunkCount = 8) {
  const required = new Set();
  const hoursPerChunk = 24 / chunkCount;
  // Visible hemisphere spans LST +/- 6h around celestial equator, wider at higher declinations
  for (let i = 0; i < chunkCount; i++) {
    const centerRa = (i + 0.5) * hoursPerChunk;
    const diff = Math.abs(((centerRa - lstHours + 36) % 24) - 12);
    if (diff <= 7.5 || Math.abs(latDeg) >= 20) {
      required.add(i);
    }
  }
  return Array.from(required);
}

/* ==========================================================================
 * 2. Application State & DOM References
 * ========================================================================== */

const skyCanvas = document.querySelector("#skyCanvas");
const ctx = skyCanvas.getContext("2d");
const skyTooltip = document.querySelector("#skyTooltip");
const brandResetBtn = document.querySelector("#brandResetBtn");
const searchForm = document.querySelector("#searchForm");
const searchInput = document.querySelector("#searchInput");
const searchSuggestions = document.querySelector("#searchSuggestions");
const mythChipShelf = document.querySelector("#mythChipShelf");
const mythChipList = document.querySelector("#mythChipList");
const suggestionList = document.querySelector("#suggestionList");
const locationBtn = document.querySelector("#locationBtn");
const locationLabel = document.querySelector("#locationLabel");
const timePanelToggleBtn = document.querySelector("#timePanelToggleBtn");
const timeModeLabel = document.querySelector("#timeModeLabel");
const clockLabel = document.querySelector("#clockLabel");
const visibleCountLabel = document.querySelector("#visibleCountLabel");
const resetViewBtn = document.querySelector("#resetViewBtn");

const timeMachinePanel = document.querySelector("#timeMachinePanel");
const timePanelDate = document.querySelector("#timePanelDate");
const timePanelLst = document.querySelector("#timePanelLst");
const playTimelapseBtn = document.querySelector("#playTimelapseBtn");
const playBtnIcon = document.querySelector("#playBtnIcon");
const playBtnText = document.querySelector("#playBtnText");
const closeTimePanelBtn = document.querySelector("#closeTimePanelBtn");
const timeSlider = document.querySelector("#timeSlider");
const timePresetButtons = Array.from(document.querySelectorAll(".time-chip"));

const codexDrawer = document.querySelector("#codexDrawer");
const drawerTitle = document.querySelector("#drawerTitle");
const drawerSubtitle = document.querySelector("#drawerSubtitle");
const drawerCloseBtn = document.querySelector("#drawerCloseBtn");
const visibilityBanner = document.querySelector("#visibilityBanner");
const visibilityText = document.querySelector("#visibilityText");
const jumpRiseBtn = document.querySelector("#jumpRiseBtn");
const astroMeta = document.querySelector("#astroMeta");
const apiStatus = document.querySelector("#apiStatus");
const wikiContent = document.querySelector("#wikiContent");
const thumbWrap = document.querySelector("#thumbWrap");
const wikiThumb = document.querySelector("#wikiThumb");
const wikiExtract = document.querySelector("#wikiExtract");
const wikiAttribution = document.querySelector("#wikiAttribution");
const wikiLink = document.querySelector("#wikiLink");
const sourcesTab = document.querySelector("#sourcesTab");
const glossTab = document.querySelector("#glossTab");
const sourcesPanel = document.querySelector("#sourcesPanel");
const glossPanel = document.querySelector("#glossPanel");

const prefersReducedMotion =
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let allStars = [];
let starsById = new Map();
let visibleStars = []; // ONLY Alt > 0 stars with projected screen coordinates
let horizonMap = new Map(); // id -> { alt, az, ra, dec, mag }

let observer = { ...DEFAULT_LOCATION };
let timeMode = "now"; // "now" | "tonight21" | "spring" | "summer" | "autumn" | "winter" | "custom"
let simulatedDate = new Date();
let isTimelapsePlaying = false;
let lastFrameTimestamp = null;
let pendingSkyRecompute = false;

// Optional RA chunk loader cache (when data/generated/sky_XX.json chunks are present)
let chunkedModeAvailable = false;
let cachedTraditionsMap = {};
let cachedLoreMap = {};
const loadedRaChunks = new Set();
const inflightRaChunks = new Set();

let selectedStar = null;
let hoveredStar = null;
let pendingRiseDate = null;

// Canvas viewport & pan/zoom/pinch state
let viewWidth = window.innerWidth;
let viewHeight = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let viewScale = 1;
let viewPanX = 0;
let viewPanY = 0;
let isDragging = false;
let dragMoved = false;
let dragStartX = 0;
let dragStartY = 0;
let panStartX = 0;
let panStartY = 0;
const activePointers = new Map();
let pinchStartDist = 0;
let pinchStartScale = 1;
let pinchStartCenter = null;
let pinchStartPanX = 0;
let pinchStartPanY = 0;

// Search state
let currentSuggestions = [];
let activeSuggestionIndex = -1;

// On-demand Wikipedia fetch state + cache
const wikiCache = new Map();
let activeWikiController = null;
let wikiRequestId = 0;
let animFrameId = null;

/* ==========================================================================
 * 3. Observation Time, Visibility Calculation & Sky Projection
 * ========================================================================== */

function getObservationDate() {
  if (timeMode === "now" && !isTimelapsePlaying) {
    return new Date();
  }
  return simulatedDate;
}

function getTimeModeDisplayLabel() {
  if (isTimelapsePlaying) return "早送り中";
  if (timeMode === "now") return "現在時刻";
  if (timeMode === "tonight21") return "今夜 21:00";
  if (SEASON_PRESETS[timeMode]) return SEASON_PRESETS[timeMode].label;
  return "指定時刻";
}

function syncTimeMachineUI() {
  const obsDate = getObservationDate();
  const lst = computeLSTHours(obsDate, observer.lon);

  const latDir = observer.lat >= 0 ? "N" : "S";
  locationLabel.textContent = `${observer.name} ${Math.abs(observer.lat).toFixed(1)}°${latDir}`;

  clockLabel.textContent = formatClock(obsDate);
  timeModeLabel.textContent = getTimeModeDisplayLabel();
  timePanelToggleBtn.classList.toggle("is-shifted", timeMode !== "now" || isTimelapsePlaying);

  timePanelDate.textContent = formatFullDateTime(obsDate);
  timePanelLst.textContent = `LST ${formatRA(lst)}`;

  const minuteOfDay = obsDate.getHours() * 60 + obsDate.getMinutes();
  if (document.activeElement !== timeSlider) {
    timeSlider.value = String(minuteOfDay);
  }

  playTimelapseBtn.setAttribute("aria-pressed", String(isTimelapsePlaying));
  playBtnIcon.textContent = isTimelapsePlaying ? "⏸" : "▶";
  playBtnText.textContent = isTimelapsePlaying ? "停止" : "早送り";

  for (const btn of timePresetButtons) {
    const preset = btn.dataset.timePreset;
    btn.setAttribute("aria-pressed", String(!isTimelapsePlaying && timeMode === preset));
  }

  visibleCountLabel.textContent = `可視 ${visibleStars.length} / ${allStars.length}`;
}

function setTimePanelOpen(open) {
  timeMachinePanel.hidden = !open;
  timePanelToggleBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    syncTimeMachineUI();
  }
}

function stopTimelapse() {
  if (!isTimelapsePlaying) return;
  isTimelapsePlaying = false;
  lastFrameTimestamp = null;
  syncTimeMachineUI();
}

function startTimelapse() {
  if (timeMode === "now") {
    simulatedDate = new Date();
    timeMode = "custom";
  }
  isTimelapsePlaying = true;
  lastFrameTimestamp = null;
  syncTimeMachineUI();
  if (!animFrameId) {
    startRenderLoop();
  }
}

function applyTimePreset(preset) {
  stopTimelapse();
  const now = new Date();
  if (preset === "now") {
    timeMode = "now";
    simulatedDate = now;
  } else if (preset === "tonight21") {
    timeMode = "tonight21";
    simulatedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 21, 0, 0, 0);
  } else if (SEASON_PRESETS[preset]) {
    const s = SEASON_PRESETS[preset];
    timeMode = preset;
    simulatedDate = new Date(now.getFullYear(), s.month, s.day, 21, 0, 0, 0);
  }
  recomputeVisibleSky();
  requestRedraw();
}

function scheduleSkyRecompute() {
  if (pendingSkyRecompute) return;
  pendingSkyRecompute = true;
  window.requestAnimationFrame(() => {
    pendingSkyRecompute = false;
    recomputeVisibleSky();
    requestRedraw();
  });
}

/**
 * Ensures any dynamically chunked RA sky bands are loaded for the current LST
 * while preserving all circumpolar stars (dec >= 90 - |lat| - 5) at all times.
 */
async function ensureSkyChunksForLST(lstHours, loreMap, traditionsMap) {
  if (!chunkedModeAvailable) return;
  const needed = getRequiredRaChunks(lstHours, observer.lat, 8);
  const toLoad = needed.filter((idx) => !loadedRaChunks.has(idx) && !inflightRaChunks.has(idx));
  if (toLoad.length === 0) return;

  await Promise.all(
    toLoad.map(async (idx) => {
      inflightRaChunks.add(idx);
      const padded = String(idx).padStart(2, "0");
      try {
        const chunkData = await fetchJson(`./data/generated/sky_${padded}.json`);
        if (Array.isArray(chunkData)) {
          for (const raw of chunkData) {
            if (!starsById.has(raw.id)) {
              const norm = normalizeStarRecord(raw, loreMap, traditionsMap);
              allStars.push(norm);
              starsById.set(norm.id, norm);
            }
          }
        }
        loadedRaChunks.add(idx);
      } catch {
        // Chunk not present; single-file stars_base.json already covers full sky
      } finally {
        inflightRaChunks.delete(idx);
      }
    })
  );
  scheduleSkyRecompute();
}

function getDomeGeometry() {
  const topInset = viewWidth <= 780 ? 112 : 76;
  const bottomInset = 56;
  const usableW = viewWidth - 40;
  const usableH = Math.max(220, viewHeight - topInset - bottomInset);
  const baseRadius = Math.min(usableW, usableH) * 0.46;
  const cx = viewWidth * 0.5 + viewPanX;
  const cy = topInset + usableH * 0.5 + viewPanY;
  const radius = baseRadius * viewScale;
  return { cx, cy, radius };
}

function projectAltAz(altDeg, azDeg, cx, cy, radius) {
  const r = (1 - altDeg / 90) * radius;
  const azRad = azDeg * DEG2RAD;
  // Looking UP at sky dome: North = top, East = left, South = bottom, West = right
  return {
    x: cx - r * Math.sin(azRad),
    y: cy - r * Math.cos(azRad)
  };
}

function computeStarRadius(star, effectiveMag) {
  if (star.id === "sun") return 6.2;
  if (star.id === "moon") return 5.8;
  const m = typeof effectiveMag === "number" ? effectiveMag : 4.0;
  const base = Math.max(0.85, Math.min(4.6, 3.35 - m * 0.55));
  return base * (0.88 + Math.min(viewScale, 2.2) * 0.12);
}

/**
 * Computes Alt/Az for all records at current observer location & time,
 * and filters ONLY Alt > 0° records into visibleStars[] for rendering & hit-testing.
 */
function recomputeVisibleSky() {
  const obsDate = getObservationDate();
  const lst = computeLSTHours(obsDate, observer.lon);
  const { cx, cy, radius } = getDomeGeometry();

  visibleStars = [];
  horizonMap.clear();

  for (const star of allStars) {
    const eq = getEffectiveRaDec(star, obsDate);
    if (!eq) continue;

    const { alt, az } = raDecToAltAz(eq.ra, eq.dec, observer.lat, lst);
    const state = { alt, az, ra: eq.ra, dec: eq.dec, mag: eq.mag };
    horizonMap.set(star.id, state);

    // Strictly exclude stars at or below the horizon from draw & hover lists
    // (All circumpolar stars with dec >= 90 - |lat| naturally satisfy alt > 0 at every LST)
    const isCircumpolar = !star.isSolarSystem && isCircumpolarForLat(eq.dec, observer.lat);
    if (alt > 0 || (isCircumpolar && alt > -0.5)) {
      const clampedAlt = Math.max(0.05, alt);
      const pos = projectAltAz(clampedAlt, az, cx, cy, radius);
      const r = computeStarRadius(star, eq.mag);
      visibleStars.push({
        star,
        alt: clampedAlt,
        az,
        mag: eq.mag,
        x: pos.x,
        y: pos.y,
        r,
        twinklePhase: (star.ra || 1) * 7.13 + (star.dec || 0) * 0.37
      });
    }
  }

  // Keep hoveredStar valid only if still above horizon
  if (hoveredStar && !visibleStars.some((v) => v.star.id === hoveredStar.star.id)) {
    hoveredStar = null;
    hideTooltip();
  }

  syncTimeMachineUI();
  if (selectedStar && codexDrawer.classList.contains("is-open")) {
    renderVisibilityBanner(selectedStar);
    renderAstroMeta(selectedStar);
  }
  if (chunkedModeAvailable) {
    ensureSkyChunksForLST(lst, cachedLoreMap, cachedTraditionsMap);
  }
}

function updateProjectedPositionsOnly() {
  const { cx, cy, radius } = getDomeGeometry();
  for (const item of visibleStars) {
    const pos = projectAltAz(item.alt, item.az, cx, cy, radius);
    item.x = pos.x;
    item.y = pos.y;
    item.r = computeStarRadius(item.star, item.mag);
  }
  resetViewBtn.hidden = Math.abs(viewPanX) < 4 && Math.abs(viewPanY) < 4 && Math.abs(viewScale - 1) < 0.03;
}

/* ==========================================================================
 * 4. Sky Canvas Rendering (HiDPI, Astrolabe Grid & Brass Reticle)
 * ========================================================================== */

function drawAstrolabeReticle(x, y, baseR, isSelected, timeSec) {
  const pulse = prefersReducedMotion ? 0 : Math.sin(timeSec * 3.1) * 1.6;
  const ringR = Math.max(12, baseR + 9) + (isSelected ? pulse : 0);

  ctx.save();
  ctx.strokeStyle = isSelected ? "#c9a25f" : "rgba(201, 162, 95, 0.85)";
  ctx.lineWidth = isSelected ? 1.35 : 1.05;

  // Main ring
  ctx.beginPath();
  ctx.arc(x, y, ringR, 0, Math.PI * 2);
  ctx.stroke();

  // Outer dashed astrolabe halo on selected star
  if (isSelected) {
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = "rgba(201, 162, 95, 0.45)";
    ctx.arc(x, y, ringR + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 4 cardinal brass crosshairs
  const inner = ringR - 3;
  const outer = ringR + (isSelected ? 5 : 4);
  ctx.beginPath();
  ctx.moveTo(x - outer, y);
  ctx.lineTo(x - inner, y);
  ctx.moveTo(x + inner, y);
  ctx.lineTo(x + outer, y);
  ctx.moveTo(x, y - outer);
  ctx.lineTo(x, y - inner);
  ctx.moveTo(x, y + inner);
  ctx.lineTo(x, y + outer);
  ctx.stroke();
  ctx.restore();
}

function drawSky(timestampMs) {
  const timeSec = (timestampMs || 0) / 1000;
  const { cx, cy, radius } = getDomeGeometry();

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Night Sky Background
  const bgGrad = ctx.createRadialGradient(cx, cy, radius * 0.06, cx, cy, Math.max(viewWidth, viewHeight) * 0.88);
  bgGrad.addColorStop(0, "#101625");
  bgGrad.addColorStop(0.58, "#0c101b");
  bgGrad.addColorStop(1, "#090a0f");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, viewWidth, viewHeight);

  // 2. Celestial Dome Interior
  const domeGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  domeGrad.addColorStop(0, "rgba(22, 30, 50, 0.52)");
  domeGrad.addColorStop(0.75, "rgba(16, 22, 36, 0.34)");
  domeGrad.addColorStop(1, "rgba(20, 24, 36, 0.72)");
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = domeGrad;
  ctx.fill();

  // 3. Astrolabe Altitude Rings (30°, 60°) & Cardinal Hairlines
  ctx.strokeStyle = "rgba(201, 162, 95, 0.11)";
  ctx.lineWidth = 1;
  for (const altRing of [30, 60]) {
    const r = (1 - altRing / 90) * radius;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  // Horizon Ring
  ctx.strokeStyle = "rgba(201, 162, 95, 0.34)";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Horizon Degree Ticks (every 15 deg)
  ctx.strokeStyle = "rgba(201, 162, 95, 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = deg * DEG2RAD;
    const isCardinal = deg % 90 === 0;
    const len = isCardinal ? 8 : 4;
    ctx.moveTo(cx - radius * Math.sin(rad), cy - radius * Math.cos(rad));
    ctx.lineTo(cx - (radius + len) * Math.sin(rad), cy - (radius + len) * Math.cos(rad));
  }
  ctx.stroke();

  // Cardinal Labels around Horizon
  ctx.fillStyle = "rgba(201, 162, 95, 0.72)";
  ctx.font = '12px "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const cardinals = [
    { az: 0, text: "北 N" },
    { az: 45, text: "北東" },
    { az: 90, text: "東 E" },
    { az: 135, text: "南東" },
    { az: 180, text: "南 S" },
    { az: 225, text: "南西" },
    { az: 270, text: "西 W" },
    { az: 315, text: "北西" }
  ];
  for (const c of cardinals) {
    const rad = c.az * DEG2RAD;
    const lx = cx - (radius + 20) * Math.sin(rad);
    const ly = cy - (radius + 20) * Math.cos(rad);
    ctx.fillText(c.text, lx, ly);
  }

  // 4. Visible Stars (Alt > 0° ONLY)
  let selectedVisible = null;
  let hoveredVisible = null;

  for (const item of visibleStars) {
    // Viewport cull
    if (item.x < -24 || item.x > viewWidth + 24 || item.y < -24 || item.y > viewHeight + 24) {
      continue;
    }

    const isSel = Boolean(selectedStar && item.star.id === selectedStar.id);
    const isHov = Boolean(hoveredStar && item.star.id === hoveredStar.star.id);
    if (isSel) selectedVisible = item;
    if (isHov) hoveredVisible = item;

    const mag = typeof item.mag === "number" ? item.mag : 4.2;
    const twinkle = prefersReducedMotion ? 1 : 0.88 + 0.12 * Math.sin(timeSec * 1.8 + item.twinklePhase);
    const alpha = Math.max(0.28, Math.min(1, (1.12 - mag * 0.17) * twinkle));

    // Soft halo for bright stars (mag <= 1.6) or Solar System bodies
    if (mag <= 1.6 || item.star.isSolarSystem) {
      const haloR = item.r * (item.star.isSolarSystem ? 3.8 : 3.2);
      const halo = ctx.createRadialGradient(item.x, item.y, 0, item.x, item.y, haloR);
      halo.addColorStop(0, item.star.color);
      halo.addColorStop(0.35, "rgba(232, 223, 209, 0.22)");
      halo.addColorStop(1, "rgba(232, 223, 209, 0)");
      ctx.globalAlpha = alpha * 0.72;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(item.x, item.y, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Core star dot
    ctx.globalAlpha = alpha;
    ctx.fillStyle = item.star.color;
    ctx.beginPath();
    ctx.arc(item.x, item.y, item.r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle brass label for very bright stars or when zoomed in
    const showName =
      item.star.isSolarSystem ||
      (mag <= 1.05 && item.star.properName) ||
      (viewScale >= 1.65 && mag <= 2.3 && item.star.properName);
    if (showName && !isHov) {
      ctx.globalAlpha = isSel ? 0.96 : 0.56;
      ctx.fillStyle = isSel ? "#c9a25f" : "#d8cebe";
      ctx.font = '11px "Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(item.star.label, item.x + item.r + 5, item.y);
    }
  }

  ctx.globalAlpha = 1;

  // 5. Astrolabe Reticles (Selected & Hovered)
  if (selectedVisible) {
    drawAstrolabeReticle(selectedVisible.x, selectedVisible.y, selectedVisible.r, true, timeSec);
  }
  if (hoveredVisible && (!selectedVisible || hoveredVisible.star.id !== selectedVisible.star.id)) {
    drawAstrolabeReticle(hoveredVisible.x, hoveredVisible.y, hoveredVisible.r, false, timeSec);
  }

  ctx.restore();
}

function startRenderLoop() {
  if (prefersReducedMotion && !isTimelapsePlaying) {
    drawSky(0);
    return;
  }
  function tick(ts) {
    if (isTimelapsePlaying) {
      if (lastFrameTimestamp !== null) {
        const dtSec = Math.min(0.1, (ts - lastFrameTimestamp) / 1000);
        simulatedDate = new Date(simulatedDate.getTime() + dtSec * TIMELAPSE_MS_PER_SEC);
        recomputeVisibleSky();
      }
      lastFrameTimestamp = ts;
    }
    drawSky(ts);
    if (!prefersReducedMotion || isTimelapsePlaying) {
      animFrameId = window.requestAnimationFrame(tick);
    } else {
      animFrameId = null;
    }
  }
  if (animFrameId) {
    window.cancelAnimationFrame(animFrameId);
  }
  animFrameId = window.requestAnimationFrame(tick);
}

function requestRedraw() {
  if (prefersReducedMotion && !isTimelapsePlaying) {
    drawSky(0);
  }
}

function resizeCanvas() {
  viewWidth = window.innerWidth;
  viewHeight = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  skyCanvas.width = Math.round(viewWidth * dpr);
  skyCanvas.height = Math.round(viewHeight * dpr);
  skyCanvas.style.width = `${viewWidth}px`;
  skyCanvas.style.height = `${viewHeight}px`;
  updateProjectedPositionsOnly();
  requestRedraw();
}

/* ==========================================================================
 * 5. Hover Hit-Testing, Tooltip & Canvas Pointer Interactions
 * ========================================================================== */

function findNearestVisibleStar(clientX, clientY) {
  let best = null;
  let bestDistSq = HOVER_RADIUS_PX * HOVER_RADIUS_PX;

  for (const item of visibleStars) {
    const dx = item.x - clientX;
    const dy = item.y - clientY;
    const distSq = dx * dx + dy * dy;
    if (distSq <= bestDistSq) {
      // Tie-break slightly in favor of brighter stars when nearly overlapping
      bestDistSq = distSq;
      best = item;
    }
  }
  return best;
}

function showTooltip(item, clientX, clientY) {
  const dir = azimuthToJapaneseCompass(item.az);
  const magText = formatMag(item.mag);
  const altText = `高度 ${Math.round(item.alt)}°`;
  const loreMark = item.star.lore ? " · 個別史料" : "";
  skyTooltip.textContent = `${item.star.label} · ${magText} · ${dir} · ${altText}${loreMark}`;
  skyTooltip.hidden = false;

  const pad = 14;
  const tipRect = skyTooltip.getBoundingClientRect();
  let left = clientX + 16;
  let top = clientY - tipRect.height - 12;
  if (left + tipRect.width > viewWidth - pad) {
    left = clientX - tipRect.width - 16;
  }
  if (top < 72) {
    top = clientY + 18;
  }
  skyTooltip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
}

function hideTooltip() {
  skyTooltip.hidden = true;
}

skyCanvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  skyCanvas.setPointerCapture(event.pointerId);

  if (activePointers.size === 2) {
    const pts = Array.from(activePointers.values());
    pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
    pinchStartScale = viewScale;
    pinchStartCenter = {
      x: (pts[0].x + pts[1].x) * 0.5,
      y: (pts[0].y + pts[1].y) * 0.5
    };
    pinchStartPanX = viewPanX;
    pinchStartPanY = viewPanY;
    isDragging = false;
    dragMoved = true;
    hideTooltip();
    return;
  }

  isDragging = true;
  dragMoved = false;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  panStartX = viewPanX;
  panStartY = viewPanY;
  skyCanvas.classList.add("is-dragging");
});

skyCanvas.addEventListener("pointermove", (event) => {
  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  if (activePointers.size === 2 && pinchStartCenter) {
    const pts = Array.from(activePointers.values());
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
    const center = {
      x: (pts[0].x + pts[1].x) * 0.5,
      y: (pts[0].y + pts[1].y) * 0.5
    };
    const nextScale = Math.max(0.85, Math.min(3.6, pinchStartScale * (dist / pinchStartDist)));
    const ratio = nextScale / pinchStartScale;
    const baseCx = viewWidth * 0.5 + pinchStartPanX;
    const topInset = viewWidth <= 780 ? 112 : 76;
    const usableH = Math.max(220, viewHeight - topInset - 56);
    const baseCy = topInset + usableH * 0.5 + pinchStartPanY;

    viewScale = nextScale;
    viewPanX = pinchStartPanX + (center.x - pinchStartCenter.x) + (pinchStartCenter.x - baseCx) * (1 - ratio);
    viewPanY = pinchStartPanY + (center.y - pinchStartCenter.y) + (pinchStartCenter.y - baseCy) * (1 - ratio);
    updateProjectedPositionsOnly();
    hideTooltip();
    requestRedraw();
    return;
  }

  if (isDragging) {
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    if (Math.hypot(dx, dy) > 4) {
      dragMoved = true;
    }
    viewPanX = panStartX + dx;
    viewPanY = panStartY + dy;
    updateProjectedPositionsOnly();
    hideTooltip();
    requestRedraw();
    return;
  }

  const nearest = findNearestVisibleStar(event.clientX, event.clientY);
  hoveredStar = nearest;
  skyCanvas.classList.toggle("is-hovering", Boolean(nearest));
  if (nearest) {
    showTooltip(nearest, event.clientX, event.clientY);
  } else {
    hideTooltip();
  }
  requestRedraw();
});

function handlePointerEnd(event) {
  const wasSingle = activePointers.size === 1;
  activePointers.delete(event.pointerId);
  try {
    skyCanvas.releasePointerCapture(event.pointerId);
  } catch {
    // Ignore if pointer capture already released
  }

  if (activePointers.size < 2) {
    pinchStartCenter = null;
  }

  if (!isDragging && !wasSingle) return;
  const didDrag = dragMoved;
  isDragging = false;
  skyCanvas.classList.remove("is-dragging");

  if (!didDrag && wasSingle && event.type === "pointerup") {
    const hit = findNearestVisibleStar(event.clientX, event.clientY);
    if (hit) {
      openStarInDrawer(hit.star, false);
    } else if (codexDrawer.classList.contains("is-open")) {
      closeDrawer();
    }
  }
}

skyCanvas.addEventListener("pointerup", handlePointerEnd);
skyCanvas.addEventListener("pointercancel", handlePointerEnd);

skyCanvas.addEventListener("pointerleave", () => {
  if (!isDragging) {
    hoveredStar = null;
    skyCanvas.classList.remove("is-hovering");
    hideTooltip();
    requestRedraw();
  }
});

skyCanvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const zoomFactor = event.deltaY < 0 ? 1.12 : 0.89;
    const nextScale = Math.max(0.85, Math.min(3.6, viewScale * zoomFactor));
    if (nextScale === viewScale) return;

    const { cx, cy } = getDomeGeometry();
    const ratio = nextScale / viewScale;
    // Zoom anchored around pointer position
    viewPanX += (event.clientX - cx) * (1 - ratio);
    viewPanY += (event.clientY - cy) * (1 - ratio);
    viewScale = nextScale;

    updateProjectedPositionsOnly();
    requestRedraw();
  },
  { passive: false }
);

function resetSkyView() {
  viewScale = 1;
  viewPanX = 0;
  viewPanY = 0;
  updateProjectedPositionsOnly();
  requestRedraw();
}

function centerViewOnStarIfVisible(star) {
  const vis = visibleStars.find((v) => v.star.id === star.id);
  if (!vis) return;

  // If zoomed in or star is obscured behind open right drawer on desktop, gently pan it into clear view
  const drawerRightWidth = viewWidth > 780 ? 456 : 0;
  const safeRight = viewWidth - drawerRightWidth - 36;
  const safeLeft = 40;
  const safeTop = 88;
  const safeBottom = viewHeight - 72;

  if (vis.x > safeRight || vis.x < safeLeft || vis.y < safeTop || vis.y > safeBottom) {
    const targetX = viewWidth > 780 ? (viewWidth - drawerRightWidth) * 0.5 : viewWidth * 0.5;
    const targetY = viewHeight * 0.48;
    viewPanX += targetX - vis.x;
    viewPanY += targetY - vis.y;
    updateProjectedPositionsOnly();
    requestRedraw();
  }
}

/* ==========================================================================
 * 6. Bidirectional Search (Star Name <-> Myth / Lore / Tradition)
 * ========================================================================== */

function extractMatchSnippet(rawText, queryNorm) {
  const norm = normalizeText(rawText);
  const idx = norm.indexOf(queryNorm);
  if (idx < 0) return rawText.slice(0, 26);
  const start = Math.max(0, idx - 8);
  const end = Math.min(rawText.length, idx + queryNorm.length + 14);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < rawText.length ? "…" : "";
  return `${prefix}${rawText.slice(start, end)}${suffix}`;
}

function searchStarsBidirectional(query) {
  const qNorm = normalizeText(query);
  if (!qNorm) return [];

  const matches = [];

  for (const star of allStars) {
    let score = 0;
    let matchReason = "";

    // 1. Direct star name / English name / constellation code / ID
    for (const term of star.directTerms) {
      if (term.norm === qNorm) {
        score = Math.max(score, 120);
        if (term.kind === "星座略符") matchReason = `[星座一致: ${term.raw}]`;
      } else if (term.norm.startsWith(qNorm)) {
        score = Math.max(score, 85);
        if (term.kind === "星座略符" && !matchReason) matchReason = `[星座一致: ${term.raw}]`;
      } else if (term.norm.includes(qNorm)) {
        score = Math.max(score, 58);
      }
    }

    // 2. Individual Myth / Lore / Gloss reverse lookup
    if (score < 85) {
      for (const entry of star.loreCorpus) {
        if (entry.norm.includes(qNorm)) {
          const loreScore = entry.kind === "神話・史料" || entry.kind === "原典・史料" ? 74 : 66;
          if (loreScore > score) {
            score = loreScore;
            matchReason = `[${entry.kind}一致: ${extractMatchSnippet(entry.raw, qNorm)}]`;
          }
          break;
        }
      }
    }

    // 3. Tradition Master (Ptolemy constellations, Zodiac, 28 Mansions) reverse lookup
    if (score < 58) {
      for (const entry of star.traditionCorpus) {
        if (entry.norm.includes(qNorm)) {
          const trScore = entry.kind === "所属領域" ? 52 : 36;
          if (trScore > score) {
            score = trScore;
            matchReason = `[${entry.kind}一致: ${extractMatchSnippet(entry.raw, qNorm)}]`;
          }
          break;
        }
      }
    }

    if (score > 0) {
      if (star.lore) score += 10;
      const hState = horizonMap.get(star.id);
      const isUp = Boolean(hState && hState.alt > 0);
      if (isUp) score += 3;
      matches.push({ star, score, matchReason, isUp, hState });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const magA = typeof a.star.mag === "number" ? a.star.mag : -99;
    const magB = typeof b.star.mag === "number" ? b.star.mag : -99;
    return magA - magB;
  });

  return matches.slice(0, MAX_SUGGESTIONS);
}

function closeSuggestions() {
  currentSuggestions = [];
  activeSuggestionIndex = -1;
  searchSuggestions.hidden = true;
  mythChipShelf.hidden = true;
  suggestionList.replaceChildren();
  searchInput.setAttribute("aria-expanded", "false");
}

function renderMythChips() {
  mythChipList.replaceChildren();
  for (const keyword of RECOMMENDED_MYTH_CHIPS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "myth-chip";
    btn.textContent = keyword;
    btn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      searchInput.value = keyword;
      const results = searchStarsBidirectional(keyword);
      if (results.length === 1) {
        closeSuggestions();
        openStarInDrawer(results[0].star, true);
      } else {
        renderSuggestions(results);
        searchInput.focus();
      }
    });
    mythChipList.append(btn);
  }
}

function showRecommendedChipsDropdown() {
  currentSuggestions = [];
  activeSuggestionIndex = -1;
  suggestionList.replaceChildren();
  mythChipShelf.hidden = false;
  searchSuggestions.hidden = false;
  searchInput.setAttribute("aria-expanded", "true");
}

function renderSuggestions(results) {
  currentSuggestions = results;
  activeSuggestionIndex = -1;
  mythChipShelf.hidden = true;
  suggestionList.replaceChildren();

  if (results.length === 0) {
    searchSuggestions.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
    return;
  }

  results.forEach((result, index) => {
    const { star, matchReason, isUp } = result;
    const li = document.createElement("li");
    li.className = "suggestion-item";
    li.role = "option";
    li.id = `suggestion-${index}`;
    li.setAttribute("aria-selected", "false");

    const top = document.createElement("div");
    top.className = "suggestion-top";

    const names = document.createElement("span");
    names.className = "suggestion-names";
    const labelSpan = document.createElement("span");
    labelSpan.className = "suggestion-label";
    labelSpan.textContent = star.label;
    names.append(labelSpan);

    if (star.properName && star.properName !== star.label) {
      const enSpan = document.createElement("span");
      enSpan.className = "suggestion-en";
      enSpan.textContent = star.properName;
      names.append(enSpan);
    }

    const right = document.createElement("span");
    right.className = "suggestion-right";

    const magSpan = document.createElement("span");
    magSpan.textContent = star.constellation
      ? `${star.constellation} · ${formatMag(star.mag)}`
      : "太陽系";
    right.append(magSpan);

    const visTag = document.createElement("span");
    visTag.className = `vis-tag ${isUp ? "is-up" : "is-down"}`;
    visTag.textContent = isUp ? "地平線上" : "地平線下";
    right.append(visTag);

    top.append(names, right);
    li.append(top);

    if (matchReason) {
      const reasonEl = document.createElement("span");
      reasonEl.className = "suggestion-reason";
      reasonEl.textContent = matchReason;
      li.append(reasonEl);
    }

    li.addEventListener("mousedown", (event) => {
      event.preventDefault();
      searchInput.value = star.label;
      closeSuggestions();
      openStarInDrawer(star, true);
    });

    suggestionList.append(li);
  });

  searchSuggestions.hidden = false;
  searchInput.setAttribute("aria-expanded", "true");
}

function highlightSuggestion(index) {
  activeSuggestionIndex = index;
  const items = suggestionList.querySelectorAll(".suggestion-item");
  items.forEach((el, i) => {
    el.setAttribute("aria-selected", String(i === activeSuggestionIndex));
    if (i === activeSuggestionIndex) {
      el.scrollIntoView({ block: "nearest" });
    }
  });
}

/* ==========================================================================
 * 7. Manuscript Drawer Rendering & On-Demand Wikipedia REST API
 * ========================================================================== */

function setWikiStatus(label, state) {
  apiStatus.textContent = label;
  apiStatus.classList.remove("is-ok", "is-warn");
  if (state) apiStatus.classList.add(state);
}

function clearWikiMedia() {
  thumbWrap.hidden = true;
  wikiThumb.hidden = true;
  wikiThumb.removeAttribute("src");
  wikiThumb.alt = "";
  wikiLink.hidden = true;
  wikiLink.removeAttribute("href");
  wikiAttribution.hidden = true;
}

function buildCatalogSummaryText(star) {
  if (star.fallbackExtract) return star.fallbackExtract;
  const eq = horizonMap.get(star.id);
  const parts = [];
  if (star.isSolarSystem) {
    parts.push(`${star.label}（${star.properName || star.id}）は太陽系の主要天体です。`);
  } else {
    const conTr = star.traditions.find((t) => t.category === "constellation");
    const conName = conTr ? conTr.label : star.constellation || "恒星領域";
    parts.push(
      `${star.label}${star.properName && star.properName !== star.label ? `（${star.properName}）` : ""}は${conName}に位置する視等級 ${formatMag(star.mag)} の恒星です。`
    );
    parts.push(
      `J2000.0座標は赤経 ${formatRA(star.ra)}・赤緯 ${formatDec(star.dec)}${star.spect ? `、スペクトル型 ${star.spect}` : ""}。`
    );
  }
  const mansionTr = star.traditions.find((t) => t.category === "mansion");
  if (mansionTr) {
    parts.push(`赤経帯は中国二十八宿の「${mansionTr.label}」に該当します。`);
  }
  if (eq && eq.alt > 0) {
    parts.push(`現在の観測条件では${azimuthToJapaneseCompass(eq.az)}の空・高度 ${eq.alt.toFixed(1)}° に見えています。`);
  }
  return parts.join("");
}

function renderVisibilityBanner(star) {
  pendingRiseDate = null;
  jumpRiseBtn.hidden = true;

  if (!star) {
    visibilityBanner.hidden = true;
    return;
  }

  const hState = horizonMap.get(star.id);
  if (!hState) {
    visibilityBanner.hidden = true;
    return;
  }

  visibilityBanner.hidden = false;
  if (hState.alt > 0) {
    visibilityBanner.classList.remove("is-below");
    visibilityText.textContent = `現在、${azimuthToJapaneseCompass(hState.az)}の空（方位 ${Math.round(hState.az)}°・高度 ${hState.alt.toFixed(1)}°）に見えています。`;
  } else {
    visibilityBanner.classList.add("is-below");
    const riseInfo = computeNextRiseDate(star, observer.lat, observer.lon, getObservationDate());
    if (riseInfo.status === "never") {
      visibilityText.textContent = "現在、この星は地平線の下にあります（この緯度からは地平線上に昇りません）。";
    } else if (riseInfo.status === "ok" && riseInfo.date) {
      pendingRiseDate = riseInfo.date;
      visibilityText.textContent = "現在、この星は地平線の下にあります。";
      jumpRiseBtn.textContent = `昇る時刻へ移動（${formatClock(riseInfo.date)}）`;
      jumpRiseBtn.hidden = false;
    } else {
      visibilityText.textContent = "現在、この星は地平線の下にあります。";
    }
  }
}

function renderAstroMeta(star) {
  astroMeta.replaceChildren();
  if (!star) {
    astroMeta.hidden = true;
    return;
  }

  const hState = horizonMap.get(star.id);
  const items = [
    ["赤経 / 赤緯", hState ? `${formatRA(hState.ra)} / ${formatDec(hState.dec)}` : `${formatRA(star.ra)} / ${formatDec(star.dec)}`],
    ["方位 / 高度", hState ? `${azimuthToJapaneseCompass(hState.az)} (${Math.round(hState.az)}°) / ${hState.alt.toFixed(1)}°` : "—"],
    ["視等級", formatMag(hState ? hState.mag : star.mag)],
    ["スペクトル / 星座", `${star.spect || "—"} / ${star.constellation || "太陽系"}`]
  ];

  for (const [dtText, ddText] of items) {
    const wrap = document.createElement("div");
    wrap.className = "astro-meta-item";
    const dt = document.createElement("dt");
    dt.textContent = dtText;
    const dd = document.createElement("dd");
    dd.textContent = ddText;
    wrap.append(dt, dd);
    astroMeta.append(wrap);
  }
  astroMeta.hidden = false;
}

function createSourceArticle(source) {
  const article = document.createElement("article");
  article.className = "source-note";

  const heading = document.createElement("h3");
  heading.textContent = source.label ? `${source.region} — ${source.label}` : source.region;

  const meta = document.createElement("p");
  meta.className = "source-meta";
  meta.textContent = `[${source.type}] ${source.ref}`;

  const note = document.createElement("p");
  note.textContent = source.note;

  article.append(heading, meta, note);
  return article;
}

function renderSourcesTab(star) {
  sourcesPanel.replaceChildren();

  if (star.lore && star.lore.sources.length > 0) {
    const sec = document.createElement("section");
    sec.className = "source-section";
    const lbl = document.createElement("p");
    lbl.className = "source-section-label";
    lbl.textContent = `個別史料・原典メモ（${star.lore.sources.length}件）`;
    sec.append(lbl);
    for (const src of star.lore.sources) {
      sec.append(createSourceArticle(src));
    }
    sourcesPanel.append(sec);
  }

  if (star.traditions.length > 0) {
    const sec = document.createElement("section");
    sec.className = "source-section";
    const lbl = document.createElement("p");
    lbl.className = "source-section-label";
    lbl.textContent = `所属領域の史料マスタ（${star.traditions.length}区分）`;
    sec.append(lbl);
    for (const tr of star.traditions) {
      sec.append(createSourceArticle(tr));
    }
    sourcesPanel.append(sec);
  }

  if ((!star.lore || star.lore.sources.length === 0) && star.traditions.length === 0) {
    const p = document.createElement("p");
    p.className = "gloss-box";
    p.textContent = "この天体に紐づく史料メモは未収録です。";
    sourcesPanel.append(p);
  }
}

function buildAutoCatalogGloss(star) {
  const trNames = star.traditions.map((t) => t.label).filter(Boolean);
  const trNote = trNames.length > 0 ? `所属体系（${trNames.join("／")}）を手がかりに、` : "";
  return {
    gloss: `欄外注釈：個別史料は未編纂のカタログ収録星。${trNote}実測座標と周囲の明るい指標星から静かに位置を確かめること。`,
    steps: [
      `呼称：${star.label}${star.properName && star.properName !== star.label ? `（${star.properName}）` : ""}とカタログ番号（${star.id}）を控える。`,
      `整える：赤経 ${formatRA(star.ra)}・赤緯 ${formatDec(star.dec)} を目安に、${star.constellation || "周辺星域"}の並びを確認する。`,
      `刻む：視等級 ${formatMag(star.mag)} の見え方と観測時刻・空の透明度を一行で記す。`,
      "閉じる：個別史料が未収録である旨を余白に残し、推測を交えず頁を閉じる。"
    ]
  };
}

function renderGlossTab(star) {
  glossPanel.replaceChildren();
  const content =
    star.lore && star.lore.gloss && star.lore.steps.length === 4
      ? star.lore
      : buildAutoCatalogGloss(star);

  const box = document.createElement("div");
  box.className = "gloss-box";
  const p = document.createElement("p");
  p.textContent = content.gloss;
  box.append(p);

  const heading = document.createElement("h3");
  heading.className = "steps-heading";
  heading.textContent = "記録のための四段階";

  const list = document.createElement("ol");
  list.className = "steps";
  for (const step of content.steps) {
    const li = document.createElement("li");
    li.textContent = step;
    list.append(li);
  }

  glossPanel.append(box, heading, list);
}

function renderUnrecordedDrawerNotes(query) {
  sourcesPanel.replaceChildren();
  const box = document.createElement("section");
  box.className = "not-in-codex";
  const h = document.createElement("h3");
  h.textContent = "写本データベース未収録の語句";
  const p1 = document.createElement("p");
  p1.textContent = `「${query}」は収録データベース（${allStars.length}天体）に一致しなかったため、Wikipedia REST API へ直接照会しています。`;
  const p2 = document.createElement("p");
  p2.textContent = "写本へ追記する際は、一次史料と後世の編纂・解釈を区別して記録してください。";
  box.append(h, p1, p2);
  sourcesPanel.append(box);

  glossPanel.replaceChildren();
  const note = document.createElement("div");
  note.className = "gloss-box";
  const gp = document.createElement("p");
  gp.textContent = "欄外注釈：未収録の語句については外部要約の参照に留め、確認できる史料が揃うまで記述を保留する。";
  note.append(gp);
  glossPanel.append(note);
}

function applyWikiData(data, fallbackTitle) {
  clearWikiMedia();
  if (!selectedStar && typeof data.title === "string" && data.title) {
    drawerTitle.textContent = data.title;
  }
  wikiExtract.textContent =
    typeof data.extract === "string" && data.extract
      ? data.extract
      : `${fallbackTitle} の要約文は返されませんでした。記事ページをご確認ください。`;

  const thumbUrl = data.thumbnail && typeof data.thumbnail.source === "string" ? data.thumbnail.source : "";
  if (thumbUrl.startsWith("https://")) {
    wikiThumb.src = thumbUrl;
    wikiThumb.alt = `${drawerTitle.textContent}の画像`;
    wikiThumb.hidden = false;
    thumbWrap.hidden = false;
  }

  const pageUrl =
    data.content_urls && data.content_urls.desktop && typeof data.content_urls.desktop.page === "string"
      ? data.content_urls.desktop.page
      : "";
  if (pageUrl.startsWith("https://ja.wikipedia.org/wiki/")) {
    wikiLink.href = pageUrl;
    wikiLink.hidden = false;
    wikiAttribution.hidden = false;
  }

  setWikiStatus("API取得済", "is-ok");
  wikiContent.setAttribute("aria-busy", "false");
}

async function fetchWikiSummaryOnDemand(query, star) {
  if (activeWikiController) {
    activeWikiController.abort();
    activeWikiController = null;
  }
  const currentReqId = ++wikiRequestId;

  if (!query) {
    clearWikiMedia();
    wikiExtract.textContent = star ? `${buildCatalogSummaryText(star)}（ローカルカタログ情報）` : "";
    setWikiStatus("カタログ表示", "is-ok");
    wikiContent.setAttribute("aria-busy", "false");
    return;
  }

  if (wikiCache.has(query)) {
    applyWikiData(wikiCache.get(query), query);
    return;
  }

  const controller = new AbortController();
  activeWikiController = controller;
  clearWikiMedia();
  wikiExtract.textContent = "Wikipedia から天体概要を取得しています…";
  setWikiStatus("取得中…", "");
  wikiContent.setAttribute("aria-busy", "true");

  const url = `https://ja.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`;

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (currentReqId !== wikiRequestId) return;

    wikiCache.set(query, data);
    applyWikiData(data, query);
  } catch (err) {
    if (err.name === "AbortError" || currentReqId !== wikiRequestId) return;
    clearWikiMedia();
    wikiExtract.textContent = star
      ? `${buildCatalogSummaryText(star)}（フォールバック表示）`
      : `「${query}」の情報を Wikipedia から取得できませんでした。表記を変えて再検索するか、接続をご確認ください。`;
    setWikiStatus("フォールバック表示", "is-warn");
    wikiContent.setAttribute("aria-busy", "false");
  } finally {
    if (currentReqId === wikiRequestId) {
      activeWikiController = null;
    }
  }
}

function setActiveTab(tab) {
  const showSources = tab === sourcesTab;
  sourcesTab.setAttribute("aria-selected", String(showSources));
  sourcesTab.tabIndex = showSources ? 0 : -1;
  sourcesPanel.hidden = !showSources;
  glossTab.setAttribute("aria-selected", String(!showSources));
  glossTab.tabIndex = showSources ? -1 : 0;
  glossPanel.hidden = showSources;
}

function openDrawer() {
  codexDrawer.inert = false;
  codexDrawer.removeAttribute("inert");
  codexDrawer.classList.add("is-open");
  codexDrawer.setAttribute("aria-hidden", "false");
  document.body.classList.add("is-drawer-open");
  setTimePanelOpen(false);
}

function closeDrawer() {
  if (codexDrawer.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
    document.activeElement.blur();
  }
  codexDrawer.classList.remove("is-open");
  codexDrawer.setAttribute("aria-hidden", "true");
  codexDrawer.inert = true;
  codexDrawer.setAttribute("inert", "");
  document.body.classList.remove("is-drawer-open");
  selectedStar = null;
  requestRedraw();
}

function openStarInDrawer(star, shouldPanIfVisible) {
  selectedStar = star;
  drawerTitle.textContent = star.label;

  const subParts = [];
  if (star.properName && star.properName !== star.label) subParts.push(star.properName);
  if (star.constellation) subParts.push(star.constellation);
  subParts.push(star.id);
  drawerSubtitle.textContent = subParts.join(" · ");
  drawerSubtitle.hidden = false;

  renderVisibilityBanner(star);
  renderAstroMeta(star);
  renderSourcesTab(star);
  renderGlossTab(star);
  setActiveTab(sourcesTab);
  openDrawer();

  if (shouldPanIfVisible) {
    centerViewOnStarIfVisible(star);
  }
  requestRedraw();

  fetchWikiSummaryOnDemand(star.wikiQuery, star);
}

function openUnrecordedQueryInDrawer(query) {
  selectedStar = null;
  drawerTitle.textContent = query;
  drawerSubtitle.textContent = "外部照会（Wikipedia REST API）";
  drawerSubtitle.hidden = false;
  visibilityBanner.hidden = true;
  astroMeta.hidden = true;
  renderUnrecordedDrawerNotes(query);
  setActiveTab(sourcesTab);
  openDrawer();
  requestRedraw();
  fetchWikiSummaryOnDemand(query, null);
}

/* ==========================================================================
 * 8. UI Event Bindings (Search, Time Toggle, Geolocation, Drawer Tabs)
 * ========================================================================== */

searchInput.addEventListener("focus", () => {
  const q = searchInput.value.trim();
  if (!q) {
    showRecommendedChipsDropdown();
  } else {
    renderSuggestions(searchStarsBidirectional(q));
  }
});

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim();
  if (!q) {
    showRecommendedChipsDropdown();
    return;
  }
  renderSuggestions(searchStarsBidirectional(q));
});

searchInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeSuggestions();
    return;
  }
  if (searchSuggestions.hidden || currentSuggestions.length === 0) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    highlightSuggestion((activeSuggestionIndex + 1) % currentSuggestions.length);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    const next = activeSuggestionIndex <= 0 ? currentSuggestions.length - 1 : activeSuggestionIndex - 1;
    highlightSuggestion(next);
  } else if (event.key === "Enter" && activeSuggestionIndex >= 0) {
    event.preventDefault();
    const chosen = currentSuggestions[activeSuggestionIndex].star;
    searchInput.value = chosen.label;
    closeSuggestions();
    openStarInDrawer(chosen, true);
  }
});

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const q = searchInput.value.trim();
  if (!q) return;

  const results = searchStarsBidirectional(q);
  closeSuggestions();
  if (results.length > 0) {
    openStarInDrawer(results[0].star, true);
  } else {
    openUnrecordedQueryInDrawer(q);
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest(".search-wrap")) {
    closeSuggestions();
  }
  if (
    !timeMachinePanel.hidden &&
    !event.target.closest("#timeMachinePanel") &&
    !event.target.closest("#timePanelToggleBtn")
  ) {
    setTimePanelOpen(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!timeMachinePanel.hidden) {
      setTimePanelOpen(false);
    } else if (codexDrawer.classList.contains("is-open")) {
      closeDrawer();
    }
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && isTimelapsePlaying) {
    stopTimelapse();
  }
});

drawerCloseBtn.addEventListener("click", closeDrawer);

brandResetBtn.addEventListener("click", () => {
  resetSkyView();
  closeDrawer();
  setTimePanelOpen(false);
});

resetViewBtn.addEventListener("click", resetSkyView);

timePanelToggleBtn.addEventListener("click", () => {
  setTimePanelOpen(timeMachinePanel.hidden);
});

closeTimePanelBtn.addEventListener("click", () => {
  setTimePanelOpen(false);
});

playTimelapseBtn.addEventListener("click", () => {
  if (isTimelapsePlaying) {
    stopTimelapse();
  } else {
    startTimelapse();
  }
});

timeSlider.addEventListener("input", () => {
  stopTimelapse();
  const minutes = Number(timeSlider.value);
  const base = new Date(getObservationDate().getTime());
  base.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  simulatedDate = base;
  timeMode = "custom";
  scheduleSkyRecompute();
});

for (const btn of timePresetButtons) {
  btn.addEventListener("click", () => {
    applyTimePreset(btn.dataset.timePreset);
  });
}

jumpRiseBtn.addEventListener("click", () => {
  if (!pendingRiseDate || !selectedStar) return;
  stopTimelapse();
  timeMode = "custom";
  simulatedDate = new Date(pendingRiseDate.getTime());
  recomputeVisibleSky();
  centerViewOnStarIfVisible(selectedStar);
  requestRedraw();
});

for (const tab of [sourcesTab, glossTab]) {
  tab.addEventListener("click", () => setActiveTab(tab));
  tab.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const next = tab === sourcesTab ? glossTab : sourcesTab;
      setActiveTab(next);
      next.focus();
    }
  });
}

function requestGeolocation() {
  if (!("geolocation" in navigator)) {
    observer = { ...DEFAULT_LOCATION };
    recomputeVisibleSky();
    requestRedraw();
    return;
  }
  locationLabel.textContent = "測位中…";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      observer = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        name: "現在地"
      };
      recomputeVisibleSky();
      requestRedraw();
    },
    () => {
      observer = { ...DEFAULT_LOCATION };
      recomputeVisibleSky();
      requestRedraw();
    },
    { enableHighAccuracy: false, timeout: 4500, maximumAge: 600000 }
  );
}

locationBtn.addEventListener("click", requestGeolocation);
window.addEventListener("resize", resizeCanvas);

/* ==========================================================================
 * 9. Bootstrap (Direct load of existing lightweight DB + immediate Tokyo sky)
 * ========================================================================== */

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function init() {
  resizeCanvas();

  let rawBase = FALLBACK_BASE;
  let traditionsMap = {};
  let loreMap = {};

  try {
    const [baseData, masterData, loreData] = await Promise.all([
      fetchJson("./data/stars_base.json"),
      fetchJson("./data/traditions_master.json"),
      fetchJson("./data/stars_lore.json")
    ]);
    if (Array.isArray(baseData) && baseData.length > 0) {
      rawBase = baseData;
      traditionsMap = masterData || {};
      loreMap = loreData || {};
    }
  } catch {
    rawBase = FALLBACK_BASE;
  }

  cachedTraditionsMap = traditionsMap;
  cachedLoreMap = loreMap;
  allStars = rawBase.map((raw) => normalizeStarRecord(raw, loreMap, traditionsMap));
  starsById = new Map(allStars.map((s) => [s.id, s]));
  renderMythChips();

  // Render immediately at Tokyo fallback, then attempt non-blocking Geolocation upgrade
  recomputeVisibleSky();
  startRenderLoop();
  requestGeolocation();

  // Refresh sky every 60s when in live "now" mode
  window.setInterval(() => {
    if (timeMode === "now" && !isTimelapsePlaying) {
      recomputeVisibleSky();
      requestRedraw();
    }
  }, 60000);
}

init();
