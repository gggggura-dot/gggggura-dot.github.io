"use strict";

/**
 * Sora Mood / 空の観測窓
 * Open-Meteo Weather Forecast API の現在気象データおよび日出・日没から、
 * WebGL2（太陽・大気散乱・3層FBM雲）＋ Canvas 2D（雨・雪・雷・光粒）で
 * 全天候リアルタイム背景を演算し、太陽高度に応じてUI視認性を自動調整する。
 */

const OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const BIGDATACLOUD_ENDPOINT = "https://api.bigdatacloud.net/data/reverse-geocode-client";
const HOVER_DEBOUNCE_MS = 400;
const MAP_TILES = {
  primary: {
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    options: {
      maxZoom: 16,
      attribution:
        'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a> &mdash; Esri, DeLorme, NAVTEQ'
    }
  },
  fallback: {
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    options: {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
    }
  }
};
const CURRENT_FIELDS = [
  "temperature_2m",
  "relative_humidity_2m",
  "is_day",
  "precipitation",
  "rain",
  "showers",
  "snowfall",
  "weather_code",
  "cloud_cover",
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  "wind_speed_10m",
  "wind_direction_10m"
].join(",");

const HOURLY_FIELDS = [
  "temperature_2m",
  "relative_humidity_2m",
  "precipitation",
  "rain",
  "showers",
  "snowfall",
  "weather_code",
  "cloud_cover",
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  "wind_speed_10m",
  "wind_direction_10m",
  "is_day"
].join(",");

const CITY_PRESETS = [
  { id: "tokyo", nameJa: "東京", nameEn: "TOKYO", hint: "基準・中緯度", latitude: 35.68, longitude: 139.65 },
  { id: "tromso", nameJa: "トロムソ", nameEn: "TROMSO", hint: "ノルウェー・極圏（白夜と極夜）", latitude: 69.65, longitude: 18.96 },
  { id: "reykjavik", nameJa: "レイキャビク", nameEn: "REYKJAVIK", hint: "アイスランド・高緯度の低い太陽", latitude: 64.15, longitude: -21.94 },
  { id: "singapore", nameJa: "シンガポール", nameEn: "SINGAPORE", hint: "赤道直下・真上の太陽とスコール", latitude: 1.35, longitude: 103.82 },
  { id: "ushuaia", nameJa: "ウシュアイア", nameEn: "USHUAIA", hint: "アルゼンチン・南半球最南端", latitude: -54.80, longitude: -68.30 },
  { id: "cairo", nameJa: "カイロ", nameEn: "CAIRO", hint: "エジプト・乾燥と快晴の空", latitude: 30.04, longitude: 31.24 }
];

const WMO_LABELS = {
  0: "快晴",
  1: "晴れ",
  2: "薄曇り",
  3: "曇り",
  45: "霧",
  48: "霧氷・濃霧",
  51: "弱い霧雨",
  53: "霧雨",
  55: "濃い霧雨",
  56: "着氷性の霧雨",
  57: "強い着氷性の霧雨",
  61: "小雨",
  63: "雨",
  65: "強い雨",
  66: "着氷性の小雨",
  67: "着氷性の強い雨",
  71: "小雪",
  73: "雪",
  75: "大雪",
  77: "霧雪",
  80: "弱いにわか雨",
  81: "にわか雨",
  82: "激しいにわか雨",
  85: "弱いにわか雪",
  86: "強いにわか雪",
  95: "雷雨",
  96: "ひょうを伴う雷雨",
  99: "激しい雷雨"
};

/**
 * 太陽高度（昼／夕／夜）＋荒天に応じたすりガラスUIパレット
 * どの空模様の上でも WCAG AA (4.5:1以上) を満たすコントラストを維持。
 */
const UI_PHASE_THEMES = {
  day: {
    uiSurface: "rgba(255, 255, 255, 0.76)",
    uiText: "#0f172a",
    uiMuted: "#334155",
    uiBorder: "rgba(15, 23, 42, 0.16)",
    uiShadow: "rgba(15, 23, 42, 0.14)",
    accent: "#0369a1",
    accentInk: "#ffffff",
    isDark: false
  },
  twilight: {
    uiSurface: "rgba(24, 16, 28, 0.68)",
    uiText: "#fff7ed",
    uiMuted: "#fed7aa",
    uiBorder: "rgba(254, 215, 170, 0.24)",
    uiShadow: "rgba(12, 8, 18, 0.36)",
    accent: "#fb923c",
    accentInk: "#1c1008",
    isDark: true
  },
  night: {
    uiSurface: "rgba(10, 17, 32, 0.72)",
    uiText: "#f1f5f9",
    uiMuted: "#cbd5e1",
    uiBorder: "rgba(203, 213, 225, 0.20)",
    uiShadow: "rgba(2, 6, 18, 0.42)",
    accent: "#38bdf8",
    accentInk: "#082f49",
    isDark: true
  },
  storm: {
    uiSurface: "rgba(14, 18, 28, 0.76)",
    uiText: "#f8fafc",
    uiMuted: "#cbd5e1",
    uiBorder: "rgba(226, 232, 240, 0.22)",
    uiShadow: "rgba(2, 6, 16, 0.46)",
    accent: "#facc15",
    accentInk: "#171717",
    isDark: true
  }
};

const WEATHER_TYPOGRAPHY = {
  clear: {
    groupLabel: "CLEAR",
    fontDisplay: '"Hiragino Sans", "BIZ UDPGothic", "Yu Gothic", sans-serif',
    displayWeight: "500",
    baseTracking: 0.06,
    moodDay: "「視界が澄んでいる。少しだけ遠くまで見渡せそう。」",
    moodTwilight: "「空のグラデーションがゆっくり傾いていく。深呼吸の夕暮れ。」",
    moodNight: "「澄んだ夜空に星が瞬く。静かに思考を整える時間。」"
  },
  cloudy: {
    groupLabel: "CLOUDY",
    fontDisplay: '"Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif',
    displayWeight: "500",
    baseTracking: 0.03,
    moodDay: "「やわらかい光が雲越しに落ちている。静かに手を動かす日。」",
    moodTwilight: "「雲の縁が茜色に染まっていく。一日の区切りを眺める時間。」",
    moodNight: "「低い雲が街の明かりをやわらかく受け止めている。落ち着いた夜。」"
  },
  fog: {
    groupLabel: "FOG",
    fontDisplay: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif',
    displayWeight: "400",
    baseTracking: 0.09,
    moodDay: "「輪郭がほどける空。急がず、手元のことだけ。」",
    moodTwilight: "「薄明と霧が混ざり合う時間。遠くの音がやわらぐ。」",
    moodNight: "「霧の向こうで時間がゆっくり進む。深い息をひとつ。」"
  },
  rain: {
    groupLabel: "RAIN",
    fontDisplay: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif',
    displayWeight: "400",
    baseTracking: 0.05,
    moodDay: "「雨音が背景をならしてくれる。内側に潜る時間。」",
    moodTwilight: "「雨粒が夕暮れの残光を弾いている。窓辺でひと休み。」",
    moodNight: "「濡れた窓の向こうに光がにじむ。今夜は急がなくていい。」"
  },
  snow: {
    groupLabel: "SNOW",
    fontDisplay: '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif',
    displayWeight: "500",
    baseTracking: 0.07,
    moodDay: "「音が吸い込まれる白。温かい飲み物をそばに。」",
    moodTwilight: "「暮れなずむ空から雪が舞い降りる。静けさが深まる。」",
    moodNight: "「雪あかりが夜をやわらかく照らす。静けさを味わうひととき。」"
  },
  storm: {
    groupLabel: "STORM",
    fontDisplay: '"Hiragino Sans", "BIZ UDPGothic", "Yu Gothic", sans-serif',
    displayWeight: "700",
    baseTracking: 0.01,
    moodDay: "「空気が張り詰めている。窓を閉めて、やり過ごそう。」",
    moodTwilight: "「厚い積乱雲が夕空を覆う。雷鳴の合間に息を整えて。」",
    moodNight: "「遠くで雷鳴が響く夜。明かりを灯して、落ち着いて待とう。」"
  }
};

/**
 * テスト・デモ用 観測シミュレーターのプリセット定義
 */
const SIM_PRESETS = {
  "clear-day": {
    label: "快晴の昼",
    nameJa: "シミュレーター（快晴の昼）",
    nameEn: "SIM · CLEAR DAY",
    localHours: 12.5,
    sunriseHours: 6.0,
    sunsetHours: 18.2,
    temperature: 24.6,
    humidity: 44,
    weatherCode: 0,
    cloudCover: 18,
    cloudLow: 2,
    cloudMid: 6,
    cloudHigh: 32,
    rain: 0,
    showers: 0,
    snowfall: 0,
    precipitation: 0,
    windSpeed: 9.5,
    windDirection: 235
  },
  "sunset-cumulus": {
    label: "夕焼けの積雲",
    nameJa: "シミュレーター（夕焼けの積雲）",
    nameEn: "SIM · SUNSET CUMULUS",
    localHours: 17.7,
    sunriseHours: 6.0,
    sunsetHours: 18.0,
    temperature: 19.4,
    humidity: 58,
    weatherCode: 2,
    cloudCover: 64,
    cloudLow: 60,
    cloudMid: 28,
    cloudHigh: 24,
    rain: 0,
    showers: 0,
    snowfall: 0,
    precipitation: 0,
    windSpeed: 15.0,
    windDirection: 260
  },
  "heavy-storm": {
    label: "土砂降り＆雷",
    nameJa: "シミュレーター（土砂降り＆雷）",
    nameEn: "SIM · HEAVY STORM",
    localHours: 14.5,
    sunriseHours: 6.0,
    sunsetHours: 18.0,
    temperature: 16.2,
    humidity: 94,
    weatherCode: 95,
    cloudCover: 95,
    cloudLow: 95,
    cloudMid: 88,
    cloudHigh: 65,
    rain: 15.0,
    showers: 3.0,
    snowfall: 0,
    precipitation: 18.0,
    windSpeed: 42.0,
    windDirection: 215
  },
  "snow-night": {
    label: "吹雪の夜",
    nameJa: "シミュレーター（吹雪の夜）",
    nameEn: "SIM · SNOWY NIGHT",
    localHours: 22.4,
    sunriseHours: 6.8,
    sunsetHours: 16.4,
    temperature: -6.4,
    humidity: 88,
    weatherCode: 75,
    cloudCover: 88,
    cloudLow: 85,
    cloudMid: 72,
    cloudHigh: 40,
    rain: 0,
    showers: 0,
    snowfall: 4.0,
    precipitation: 4.0,
    windSpeed: 46.0,
    windDirection: 305
  }
};

const MONITORED_VARS = [
  { name: "--ui-surface", isColor: true },
  { name: "--ui-text", isColor: true },
  { name: "--ui-muted", isColor: true },
  { name: "--accent", isColor: true },
  { name: "--ui-border", isColor: true },
  { name: "--font-display", isColor: false },
  { name: "--tracking", isColor: false },
  { name: "--blur-strength", isColor: false }
];

const dom = {
  skyCanvas: document.getElementById("skyCanvas"),
  precipCanvas: document.getElementById("precipCanvas"),
  statusBadge: document.getElementById("status-badge"),
  statusText: document.getElementById("status-text"),
  presetList: document.getElementById("preset-list"),
  geoButton: document.getElementById("geo-button"),
  coordForm: document.getElementById("coord-form"),
  latInput: document.getElementById("lat-input"),
  lonInput: document.getElementById("lon-input"),
  formMessage: document.getElementById("form-message"),
  fallbackBanner: document.getElementById("fallback-banner"),
  fallbackText: document.getElementById("fallback-text"),
  retryButton: document.getElementById("retry-button"),
  locationLine: document.getElementById("location-line"),
  locationSub: document.getElementById("location-sub"),
  temperatureValue: document.getElementById("temperature-value"),
  thermalBadge: document.getElementById("thermal-badge"),
  weatherLabel: document.getElementById("weather-label"),
  windValue: document.getElementById("wind-value"),
  cloudValue: document.getElementById("cloud-value"),
  humidityValue: document.getElementById("humidity-value"),
  daylightLabel: document.getElementById("daylight-label"),
  moodText: document.getElementById("mood-text"),
  monitorSummaryTag: document.getElementById("monitor-summary-tag"),
  monitorApiLine: document.getElementById("monitor-api-line"),
  monitorEngineLine: document.getElementById("monitor-engine-line"),
  varGrid: document.getElementById("var-grid"),
  simToggle: document.getElementById("sim-toggle"),
  simIndicator: document.getElementById("sim-indicator"),
  simModeTag: document.getElementById("sim-mode-tag"),
  simPanel: document.getElementById("sim-panel"),
  simSubtitle: document.getElementById("sim-subtitle"),
  simPresets: document.getElementById("sim-presets"),
  simTime: document.getElementById("sim-time"),
  simTimeOut: document.getElementById("sim-time-out"),
  simCloud: document.getElementById("sim-cloud"),
  simCloudOut: document.getElementById("sim-cloud-out"),
  simRain: document.getElementById("sim-rain"),
  simRainOut: document.getElementById("sim-rain-out"),
  simSnow: document.getElementById("sim-snow"),
  simSnowOut: document.getElementById("sim-snow-out"),
  mapDock: document.getElementById("map-dock"),
  mapPanel: document.getElementById("map-panel"),
  mapToggle: document.getElementById("map-toggle"),
  mapToggleLabel: document.getElementById("map-toggle-label"),
  mapResizeBtn: document.getElementById("map-resize-btn"),
  mapCloseBtn: document.getElementById("map-close-btn"),
  mapCoords: document.getElementById("map-coords"),
  mapPlace: document.getElementById("map-place"),
  mapViewport: document.getElementById("map-viewport"),
  observationMap: document.getElementById("observation-map"),
  mapCrosshair: document.getElementById("map-crosshair"),
  mapCrosshairH: document.getElementById("map-crosshair-h"),
  mapCrosshairV: document.getElementById("map-crosshair-v"),
  mapOfflineNote: document.getElementById("map-offline-note"),
  soundToggle: document.getElementById("sound-toggle"),
  soundIcon: document.getElementById("sound-icon"),
  soundLabel: document.getElementById("sound-label"),
  snapshotButton: document.getElementById("snapshot-button"),
  snapshotLabel: document.getElementById("snapshot-label"),
  theaterToggle: document.getElementById("theater-toggle"),
  theaterRestore: document.getElementById("theater-restore"),
  tlPlayBtn: document.getElementById("tl-play-btn"),
  tlPlayIcon: document.getElementById("tl-play-icon"),
  tlPlayLabel: document.getElementById("tl-play-label"),
  tlLiveBtn: document.getElementById("tl-live-btn"),
  tlReadout: document.getElementById("tl-readout"),
  tlSlider: document.getElementById("tl-slider")
};

/* ============================================================================
 * ユーティリティ・気象分類・太陽位置算出
 * ========================================================================== */

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngleDeg(a, b, t) {
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function normalizeLatLon(lat, lon) {
  const safeLat = clamp(Number(lat), -90, 90);
  const wrappedLon = ((((Number(lon) + 180) % 360) + 360) % 360) - 180;
  return { latitude: safeLat, longitude: wrappedLon };
}

function getGeocodeCacheKey(lat, lon) {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/**
 * BigDataCloud 逆ジオコーディング応答から読みやすい日本語地名（海上含む）を組み立てる。
 */
function formatBigDataCloudPlace(data) {
  if (!data || typeof data !== "object") return "";

  const parts = [];
  const pushUnique = (val) => {
    if (typeof val !== "string") return;
    const trimmed = val.trim();
    if (!trimmed) return;
    if (!parts.includes(trimmed)) {
      parts.push(trimmed);
    }
  };

  pushUnique(data.principalSubdivision);
  pushUnique(data.city);
  if (parts.length < 2) {
    pushUnique(data.locality);
  }

  const country = typeof data.countryName === "string" ? data.countryName.trim() : "";

  if (parts.length > 0 && country) {
    const localLabel = parts.join(" ");
    return localLabel === country ? country : `${localLabel}, ${country}`;
  }
  if (country) {
    return country;
  }

  // 海上・極域など国に属さない地点は localityInfo.informative から海洋名等を抽出
  const infoList =
    data.localityInfo && Array.isArray(data.localityInfo.informative)
      ? data.localityInfo.informative
      : [];

  if (infoList.length > 0) {
    const oceanHit = infoList.find((item) => {
      const desc = typeof item.description === "string" ? item.description.toLowerCase() : "";
      const name = typeof item.name === "string" ? item.name : "";
      return desc.includes("ocean") || desc.includes("sea") || /[洋海湾海峡]/.test(name);
    });
    if (oceanHit && typeof oceanHit.name === "string" && oceanHit.name.trim()) {
      return oceanHit.name.trim();
    }
    const lastNamed = [...infoList].reverse().find((item) => typeof item.name === "string" && item.name.trim());
    if (lastNamed) {
      return lastNamed.name.trim();
    }
  }

  if (typeof data.locality === "string" && data.locality.trim()) {
    return data.locality.trim();
  }

  return "";
}

function parseIsoHours(isoStr, fallbackHours) {
  if (typeof isoStr !== "string" || !isoStr.includes("T")) {
    return fallbackHours;
  }
  const timePart = isoStr.split("T")[1];
  const parts = timePart.split(":");
  const h = Number(parts[0]);
  const m = Number(parts[1] || 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return fallbackHours;
  }
  return clamp(h + m / 60, 0, 24);
}

function formatHoursToClock(hours) {
  const wrapped = ((hours % 24) + 24) % 24;
  let h = Math.floor(wrapped);
  let m = Math.round((wrapped - h) * 60);
  if (m === 60) {
    h = (h + 1) % 24;
    m = 0;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function formatCoordinatePair(lat, lon) {
  const latDir = lat >= 0 ? "N" : "S";
  const lonDir = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${latDir}, ${Math.abs(lon).toFixed(2)}°${lonDir}`;
}

function mapWeatherGroup(code) {
  if (code === 0 || code === 1) return "clear";
  if (code === 2 || code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code === 95 || code === 96 || code === 99) return "storm";
  return "cloudy";
}

function getWeatherLabel(code) {
  if (Object.prototype.hasOwnProperty.call(WMO_LABELS, code)) {
    return WMO_LABELS[code];
  }
  return "曇り";
}

function isRainWeatherCode(code) {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code === 95 || code === 96 || code === 99;
}

function isSnowWeatherCode(code) {
  return (code >= 71 && code <= 77) || code === 85 || code === 86;
}

function isStormWeatherCode(code) {
  return code === 95 || code === 96 || code === 99;
}

/**
 * daily.sunrise / daily.sunset と現地時刻・緯度から太陽の高度・方位角および
 * シェーダー用方向ベクトル uSunDir / uMoonDir を算出する（極夜・白夜にも対応）。
 */
function computeSolarGeometry(localHours, sunriseHours, sunsetHours, latitude = 35, isDayHint = null) {
  const hasSunrise = Number.isFinite(sunriseHours);
  const hasSunset = Number.isFinite(sunsetHours);
  const t = ((localHours % 24) + 24) % 24;
  const absLat = clamp(Math.abs(Number.isFinite(latitude) ? latitude : 35), 0, 90);

  const rawDayLength = hasSunrise && hasSunset ? sunsetHours - sunriseHours : 12.0;

  let elevRad;
  let azimRad;

  if (rawDayLength < 0.35 && isDayHint === 0) {
    // 極夜（太陽が地平線下を薄明付近までかすめる軌道）
    const noonDist = Math.cos(((t - 12) / 12) * Math.PI);
    elevRad = -0.26 + (noonDist + 1) * 0.095;
    azimRad = ((t - 12) / 12) * 0.85;
  } else if (rawDayLength > 23.65 && isDayHint === 1) {
    // 白夜（太陽が沈まず低く巡る軌道）
    const noonDist = Math.cos(((t - 12) / 12) * Math.PI);
    elevRad = 0.06 + (noonDist + 1) * 0.16;
    azimRad = ((t - 12) / 12) * 1.15;
  } else {
    const sr = hasSunrise ? clamp(sunriseHours, 0.5, 11.8) : 6.0;
    const ss = hasSunset ? clamp(sunsetHours, sr + 0.6, 23.5) : 18.0;
    const dayLength = Math.max(0.6, ss - sr);
    const nightLength = Math.max(0.6, 24 - dayLength);

    // 緯度と日照時間に応じて南中高度のピークを自然に調整（赤道は高く、高緯度冬は低く）
    const latFactor = 1 - (absLat / 90) * 0.55;
    const dayFactorScale = clamp(dayLength / 12, 0.32, 1.18);
    const maxElev = clamp(0.94 * latFactor * dayFactorScale, 0.22, 1.12);

    if (t >= sr && t <= ss) {
      const p = (t - sr) / dayLength;
      elevRad = Math.sin(p * Math.PI) * maxElev;
      azimRad = (p - 0.5) * 1.16;
    } else {
      const hoursAfterSunset = t > ss ? t - ss : t + 24 - ss;
      const pNight = clamp(hoursAfterSunset / nightLength, 0, 1);
      elevRad = -Math.sin(pNight * Math.PI) * 0.44;
      azimRad = (0.5 - pNight) * 1.16;
    }
  }

  const cosEl = Math.cos(elevRad);
  const sunX = Math.sin(azimRad) * cosEl;
  const sunY = Math.sin(elevRad);
  const sunZ = Math.cos(azimRad) * cosEl;
  const sunLen = Math.hypot(sunX, sunY, sunZ) || 1;
  const sunDir = [sunX / sunLen, sunY / sunLen, sunZ / sunLen];

  // 月は夜間に穏やかに天頂付近を横切る対向軌道に配置
  const moonElev = clamp(-elevRad * 1.35 + 0.08, -0.35, 0.62);
  const moonAzim = clamp(-azimRad * 0.85, -0.75, 0.75);
  const mCos = Math.cos(moonElev);
  const moonX = Math.sin(moonAzim) * mCos;
  const moonY = Math.sin(moonElev);
  const moonZ = Math.cos(moonAzim) * mCos;
  const moonLen = Math.hypot(moonX, moonY, moonZ) || 1;
  const moonDir = [moonX / moonLen, moonY / moonLen, moonZ / moonLen];

  let solarPhase = "day";
  if (sunDir[1] < -0.10) {
    solarPhase = "night";
  } else if (sunDir[1] <= 0.16) {
    solarPhase = "twilight";
  }

  const elevationDeg = Math.round((elevRad * 180) / Math.PI);
  return {
    sunDir,
    moonDir,
    solarPhase,
    elevationRad: elevRad,
    elevationDeg,
    azimuthRad: azimRad,
    isDaytime: sunDir[1] >= -0.02
  };
}

/**
 * 風速(km/h)と風向(気象方位deg: 風が吹いてくる方向)から移流ベクトルを作成。
 */
function computeWindVector(windSpeedKmh, windDirectionDeg) {
  const speed = clamp(Number.isFinite(windSpeedKmh) ? windSpeedKmh : 8, 0, 120);
  const dirDeg = Number.isFinite(windDirectionDeg) ? windDirectionDeg : 240;
  // 吹いていく方向 = 風向 + 180°
  const flowRad = ((dirDeg + 180) * Math.PI) / 180;
  // 雲の移流速度（無風時でもわずかに呼吸するように最小速度を確保）
  const cloudRate = 0.014 + (speed / 45) * 0.11;
  return {
    x: Math.sin(flowRad) * cloudRate,
    y: Math.cos(flowRad) * cloudRate,
    flowRad,
    speedKmh: speed
  };
}

function getThermalStyle(tempC, isDarkSurface) {
  if (typeof tempC !== "number" || Number.isNaN(tempC)) {
    return {
      label: "静穏",
      bg: isDarkSurface ? "rgba(241, 245, 249, 0.12)" : "rgba(15, 23, 42, 0.08)",
      ink: isDarkSurface ? "#f1f5f9" : "#0f172a",
      border: isDarkSurface ? "rgba(241, 245, 249, 0.24)" : "rgba(15, 23, 42, 0.22)"
    };
  }

  if (tempC >= 25) {
    return {
      label: "暖気 · WARM",
      bg: isDarkSurface ? "rgba(251, 146, 60, 0.22)" : "rgba(234, 88, 12, 0.12)",
      ink: isDarkSurface ? "#fed7aa" : "#9a3412",
      border: isDarkSurface ? "rgba(251, 146, 60, 0.45)" : "rgba(194, 65, 12, 0.35)"
    };
  }

  if (tempC <= 5) {
    return {
      label: "冷気 · FROST",
      bg: isDarkSurface ? "rgba(56, 189, 248, 0.20)" : "rgba(2, 132, 199, 0.12)",
      ink: isDarkSurface ? "#bae6fd" : "#075985",
      border: isDarkSurface ? "rgba(125, 211, 252, 0.42)" : "rgba(3, 105, 161, 0.35)"
    };
  }

  return {
    label: "穏やか · MILD",
    bg: isDarkSurface ? "rgba(241, 245, 249, 0.12)" : "rgba(15, 23, 42, 0.08)",
    ink: isDarkSurface ? "#e2e8f0" : "#0f172a",
    border: isDarkSurface ? "rgba(226, 232, 240, 0.24)" : "rgba(15, 23, 42, 0.22)"
  };
}

/* ============================================================================
 * 背景第1層: WebGL2 大気散乱 ＋ 3層FBMリアル雲シェーダー（2Dフォールバック付き）
 * ========================================================================== */

const SKY_VERTEX_SHADER = `#version 300 es
precision highp float;
void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = `#version 300 es
precision highp float;

out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uCloudLow;
uniform float uCloudMid;
uniform float uCloudHigh;
uniform vec2 uWindVec;
uniform vec2 uCloudOffset;
uniform float uPrecip;
uniform float uStorm;
uniform float uLightning;

const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm4(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * valueNoise(p);
    p = ROT * p * 2.03 + vec2(13.7, 9.2);
    amp *= 0.5;
  }
  return value;
}

float fbm5(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    value += amp * valueNoise(p);
    p = ROT * p * 2.02 + vec2(7.1, 11.4);
    amp *= 0.5;
  }
  return value;
}

/* 上層雲（筋雲・巻雲） */
float sampleHighCloud(vec2 uv, float cover) {
  if (cover <= 0.005) return 0.0;
  vec2 p = uv * vec2(0.45, 1.45) + uCloudOffset * 0.42;
  vec2 windDrift = uWindVec * 0.35;
  float warp = fbm4(p * 0.7 + windDrift + vec2(uTime * 0.008, -uTime * 0.005));
  float n = fbm4(p + vec2(warp * 1.15, warp * 0.35));
  float threshold = mix(0.76, 0.36, cover);
  return smoothstep(threshold, threshold + 0.28, n) * (0.28 + 0.52 * cover);
}

/* 中層雲（高積雲・高層雲） */
float sampleMidCloud(vec2 uv, float cover) {
  if (cover <= 0.005) return 0.0;
  vec2 p = uv * 0.65 + uCloudOffset * 0.72;
  float warp = fbm4(p * 0.65 - uWindVec * 0.25 - vec2(uTime * 0.01, uTime * 0.006));
  float n = fbm4(p + warp * 0.62);
  float threshold = mix(0.74, 0.26, cover);
  return smoothstep(threshold, threshold + 0.30, n) * (0.42 + 0.58 * cover);
}

/* 下層雲（立体的で厚い積雲・層雲） */
float sampleLowCloud(vec2 uv, float cover) {
  if (cover <= 0.005) return 0.0;
  vec2 p = uv * 0.92 + uCloudOffset * 1.15;
  vec2 morph = uWindVec * 0.4;
  vec2 warp = vec2(
    fbm4(p * 0.55 + morph + vec2(uTime * 0.014, 2.3)),
    fbm4(p * 0.55 - morph + vec2(5.2, -uTime * 0.012))
  );
  float base = fbm5(p + (warp - 0.5) * 0.85);
  float billow = fbm4(p * 2.1 - warp * 0.45);
  float shape = base * 0.78 + billow * 0.22;
  float threshold = mix(0.73, 0.20, cover);
  float edge = mix(0.24, 0.34, cover);
  return smoothstep(threshold, threshold + edge, shape) * (0.55 + 0.45 * cover);
}

/* 夜空の星（2層手続き星野） */
vec3 renderStars(vec3 rd, float nightFactor) {
  if (nightFactor <= 0.01 || rd.y <= 0.02) return vec3(0.0);
  vec2 sph = vec2(atan(rd.x, rd.z), asin(clamp(rd.y, -1.0, 1.0)));
  vec3 stars = vec3(0.0);

  for (int layer = 0; layer < 2; layer++) {
    float scale = (layer == 0) ? 95.0 : 165.0;
    vec2 gv = sph * scale;
    vec2 id = floor(gv);
    vec2 f = fract(gv) - 0.5;
    float rnd = hash21(id + float(layer) * 71.3);
    if (rnd > 0.978) {
      vec2 offset = vec2(hash21(id + 11.7), hash21(id + 29.3)) - 0.5;
      float d = length(f - offset * 0.65);
      float bright = smoothstep(0.14, 0.0, d);
      float twinkle = 0.68 + 0.32 * sin(uTime * (1.8 + rnd * 3.5) + rnd * 62.8);
      vec3 tint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.92, 0.78), hash21(id + 53.1));
      stars += tint * bright * twinkle * ((layer == 0) ? 1.05 : 0.65);
    }
  }

  float horizonFade = smoothstep(0.02, 0.26, rd.y);
  return stars * nightFactor * horizonFade;
}

void main() {
  vec2 uv = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  uv.x *= aspect;

  // カメラをやや上向きに設定し、広がりのある空と地平線の茜を両立
  vec3 forward = normalize(vec3(0.0, 0.32, 1.0));
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 camUp = cross(forward, right);
  vec3 rd = normalize(forward + uv.x * 0.74 * right + uv.y * 0.74 * camUp);

  vec3 sunDir = normalize(uSunDir);
  vec3 moonDir = normalize(uMoonDir);
  float sunY = sunDir.y;

  // 太陽高度に基づく昼・夕・薄明・夜の連続ウェイト
  float dayFactor = smoothstep(-0.06, 0.28, sunY);
  float sunsetFactor = smoothstep(-0.18, 0.01, sunY) * (1.0 - smoothstep(0.05, 0.36, sunY));
  float nightFactor = 1.0 - smoothstep(-0.18, 0.06, sunY);

  // 物理ベース風の大気散乱ベースカラー
  vec3 zenithDay = vec3(0.11, 0.36, 0.78);
  vec3 horizonDay = vec3(0.60, 0.81, 0.96);

  vec3 zenithSunset = vec3(0.14, 0.17, 0.38);
  vec3 horizonSunset = vec3(0.97, 0.42, 0.16);

  vec3 zenithNight = vec3(0.02, 0.04, 0.10);
  vec3 horizonNight = vec3(0.06, 0.10, 0.19);

  vec3 zenithCol = mix(zenithNight, zenithDay, dayFactor);
  zenithCol = mix(zenithCol, zenithSunset, sunsetFactor * 0.85);

  vec3 horizonCol = mix(horizonNight, horizonDay, dayFactor);
  horizonCol = mix(horizonCol, horizonSunset, sunsetFactor * 0.95);

  // 悪天候・降水時は大気の彩度を落として重厚な空へ
  float weatherDarken = clamp(uPrecip * 0.55 + uStorm * 0.65, 0.0, 0.85);
  vec3 gloomyZenith = mix(vec3(0.17, 0.21, 0.27), vec3(0.03, 0.04, 0.07), nightFactor);
  vec3 gloomyHorizon = mix(vec3(0.32, 0.37, 0.44), vec3(0.06, 0.08, 0.12), nightFactor);
  zenithCol = mix(zenithCol, gloomyZenith, weatherDarken * 0.78);
  horizonCol = mix(horizonCol, gloomyHorizon, weatherDarken * 0.72);

  float skyElev = clamp(rd.y, 0.0, 1.0);
  float scatterCurve = pow(1.0 - skyElev, 2.35);
  vec3 skyCol = mix(zenithCol, horizonCol, scatterCurve);

  // 朝夕の地平線付近の茜〜黄金バンド（太陽方向へ強く広がるMie散乱）
  float sunCos = max(dot(rd, sunDir), 0.0);
  float horizonBand = exp(-abs(rd.y) * 5.2);
  vec3 sunsetGlowCol = mix(vec3(1.0, 0.34, 0.12), vec3(1.0, 0.74, 0.34), pow(sunCos, 2.5));
  skyCol += sunsetGlowCol * sunsetFactor * horizonBand * (0.35 + 0.85 * pow(sunCos, 2.0)) * (1.0 - weatherDarken * 0.65);

  // 太陽本体＋ハロー（光の滲み）
  float sunVis = smoothstep(-0.08, 0.04, sunY) * smoothstep(-0.03, 0.02, rd.y);
  float sunDisc = smoothstep(0.9988, 0.9995, dot(rd, sunDir));
  float sunCorona = pow(sunCos, 38.0) * 0.65 + pow(sunCos, 6.0) * 0.22;
  vec3 sunTint = mix(vec3(1.0, 0.45, 0.15), vec3(1.0, 0.96, 0.86), smoothstep(0.0, 0.32, sunY));
  vec3 sunLight = sunTint * (sunDisc * 3.4 + sunCorona) * sunVis * (1.0 - weatherDarken * 0.82);
  skyCol += sunLight;

  // 夜空の星と月
  skyCol += renderStars(rd, nightFactor) * (1.0 - weatherDarken * 0.85);

  float moonVis = smoothstep(-0.05, 0.12, moonDir.y) * nightFactor * smoothstep(-0.02, 0.03, rd.y);
  float moonDot = dot(rd, moonDir);
  float moonDisc = smoothstep(0.9990, 0.99945, moonDot);
  float moonHalo = pow(max(moonDot, 0.0), 42.0) * 0.30 + pow(max(moonDot, 0.0), 8.0) * 0.07;
  skyCol += vec3(0.84, 0.90, 1.0) * (moonDisc * 1.45 + moonHalo) * moonVis * (1.0 - weatherDarken * 0.75);

  // 3層FBMリアル雲の演算（rd.y > 0 の空半球に遠近投影）
  if (rd.y > -0.02) {
    float projDenom = max(rd.y, 0.02) + 0.14 * (1.0 - clamp(rd.y, 0.0, 1.0));
    vec2 planeBase = rd.xz / projDenom;
    float horizonFade = smoothstep(-0.01, 0.16, rd.y);
    float distFade = exp(-length(planeBase) * 0.055);

    // 太陽方向へのオフセットベクトル（陰影計算用）
    vec2 lightStep = sunDir.xz / max(abs(sunDir.y) + 0.38, 0.38);
    lightStep = clamp(lightStep, vec2(-1.4), vec2(1.4));
    if (sunY < -0.05) {
      lightStep = moonDir.xz / max(abs(moonDir.y) + 0.45, 0.45);
    }

    // 雲の光色・影色（太陽高度と荒天に連動）
    vec3 litDay = vec3(1.0, 0.99, 0.97);
    vec3 litSunset = vec3(1.0, 0.56, 0.28);
    vec3 litNight = vec3(0.30, 0.38, 0.54);
    vec3 cloudLitCol = mix(litNight, litDay, dayFactor);
    cloudLitCol = mix(cloudLitCol, litSunset, sunsetFactor * 0.92);

    vec3 shadDay = vec3(0.46, 0.55, 0.68);
    vec3 shadSunset = vec3(0.28, 0.18, 0.30);
    vec3 shadNight = vec3(0.04, 0.07, 0.13);
    vec3 cloudShadCol = mix(shadNight, shadDay, dayFactor);
    cloudShadCol = mix(cloudShadCol, shadSunset, sunsetFactor * 0.9);

    // 降水・雷雲時の光学密度増加＆暗化
    float opticalBoost = 1.0 + uPrecip * 1.05 + uStorm * 1.15;
    cloudLitCol = mix(cloudLitCol, mix(vec3(0.32, 0.36, 0.42), vec3(0.09, 0.11, 0.16), nightFactor), weatherDarken * 0.72);
    cloudShadCol = mix(cloudShadCol, mix(vec3(0.11, 0.14, 0.19), vec3(0.02, 0.03, 0.05), nightFactor), weatherDarken * 0.80);

    // 雲の裏からの光の回り込み（前方散乱 / シルバーライニング）
    float forwardScatter = pow(sunCos, 7.0) * 0.75 + pow(sunCos, 28.0) * 1.2;
    vec3 rimGlowCol = mix(vec3(1.0, 0.46, 0.16), vec3(1.0, 0.97, 0.88), smoothstep(-0.02, 0.28, sunY));

    // --- 1. 上層雲（筋雲） ---
    float dHigh = sampleHighCloud(planeBase * 0.36, uCloudHigh) * horizonFade * distFade;
    if (dHigh > 0.002) {
      float dHighSun = sampleHighCloud(planeBase * 0.36 + lightStep * 0.18, uCloudHigh);
      float transHigh = exp(-max(dHighSun - dHigh * 0.3, 0.0) * 1.6);
      vec3 highCol = mix(cloudShadCol, cloudLitCol * 1.06, clamp(transHigh, 0.25, 1.0));
      // 夕暮れ時は上層雲が長く茜・桜色に輝く
      highCol += vec3(1.0, 0.50, 0.32) * sunsetFactor * 0.35;
      highCol += rimGlowCol * forwardScatter * (1.0 - dHigh) * sunVis * 0.35;
      float alphaHigh = clamp(dHigh * 0.75, 0.0, 0.82);
      skyCol = mix(skyCol, highCol, alphaHigh);
    }

    // --- 2. 中層雲 ---
    float dMid = sampleMidCloud(planeBase * 0.62, uCloudMid) * horizonFade * distFade;
    if (dMid > 0.002) {
      float dMidSun = sampleMidCloud(planeBase * 0.62 + lightStep * 0.22, uCloudMid);
      float shadowMid = exp(-dMidSun * 1.9 * opticalBoost);
      vec3 midCol = mix(cloudShadCol, cloudLitCol, clamp(shadowMid * 1.15, 0.08, 1.0));
      midCol += rimGlowCol * forwardScatter * exp(-dMid * 2.2) * sunVis * 0.55;
      midCol += vec3(0.75, 0.86, 1.0) * uLightning * (0.25 + 0.55 * dMid);
      float alphaMid = clamp(dMid * (0.88 + uPrecip * 0.25), 0.0, 0.92);
      skyCol = mix(skyCol, midCol, alphaMid);
    }

    // --- 3. 下層雲（厚く立体的な積雲・暗雲） ---
    float dLow = sampleLowCloud(planeBase * 1.0, uCloudLow) * horizonFade * distFade;
    if (dLow > 0.002) {
      // 太陽方向への2段階オフセットサンプリングによる立体陰影
      float dLowSunNear = sampleLowCloud(planeBase * 1.0 + lightStep * 0.14, uCloudLow);
      float dLowSunFar = sampleLowCloud(planeBase * 1.0 + lightStep * 0.34, uCloudLow);
      float opticalDepth = (dLowSunNear * 0.62 + dLowSunFar * 0.38) * (2.35 * opticalBoost);
      float directLight = exp(-opticalDepth);

      // 雲底の暗さと、太陽側のフチの輝き（パウダー効果＋シルバーライニング）
      float edgePowder = 1.0 - exp(-dLow * 3.2);
      float lightFactor = clamp(directLight * (0.55 + 0.70 * edgePowder), 0.04, 1.0);
      vec3 lowCol = mix(cloudShadCol, cloudLitCol, lightFactor);

      // 夕焼け時に積雲の底面と縁が赤く燃える演出
      float sunsetUnderGlow = sunsetFactor * smoothstep(0.05, 0.65, dLow) * (0.45 + 0.55 * pow(sunCos, 1.5));
      lowCol += vec3(1.0, 0.32, 0.08) * sunsetUnderGlow * (1.0 - weatherDarken * 0.7) * 0.62;

      // 雲の裏から差し込む太陽の回り込み光
      float silverLining = exp(-dLow * 2.8) * forwardScatter * sunVis * (1.0 - weatherDarken * 0.6);
      lowCol += rimGlowCol * silverLining * 0.95;

      // 雷雨時の雲内発光（稲妻の瞬間フラッシュ）
      if (uLightning > 0.005) {
        float boltPocket = valueNoise(planeBase * 0.8 + vec2(floor(uTime * 6.0), 3.1));
        lowCol += vec3(0.78, 0.88, 1.0) * uLightning * (0.35 + 1.15 * boltPocket) * (0.4 + 0.6 * dLow);
      }

      // 遠景の空気遠近法（地平線に向けて空色へ溶け込む）
      float aerial = 1.0 - smoothstep(0.0, 0.24, rd.y);
      lowCol = mix(lowCol, horizonCol, aerial * 0.55);

      float alphaLow = clamp(dLow * (1.05 + uPrecip * 0.35 + uStorm * 0.25), 0.0, 0.98);
      skyCol = mix(skyCol, lowCol, alphaLow);
    }
  } else {
    // 地平線より下の柔らかな霧・水面反射グラデーション
    float below = clamp(-rd.y * 4.2, 0.0, 1.0);
    vec3 groundMist = mix(horizonCol * 0.72, zenithCol * 0.45, below);
    skyCol = mix(horizonCol, groundMist, below);
  }

  // 雷フラッシュ時の大気全体のわずかな照り返し
  skyCol += vec3(0.68, 0.78, 0.98) * uLightning * 0.16;

  // ACES風ソフトトーンマッピング ＋ 微細ディザ（バンディング防止）
  skyCol = (skyCol * (2.51 * skyCol + 0.03)) / (skyCol * (2.43 * skyCol + 0.59) + 0.14);
  skyCol = clamp(skyCol, 0.0, 1.0);
  float dither = (hash21(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
  fragColor = vec4(skyCol + dither, 1.0);
}
`;

class SkyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.scale = 0.6;
    this.mode = "initializing";
    this.gl = null;
    this.program = null;
    this.vao = null;
    this.uniforms = {};
    this.ctx2d = null;
    this.cloudOffsetX = 0;
    this.cloudOffsetY = 0;

    this.initWebGL2();
    this.resize();
  }

  initWebGL2() {
    try {
      const gl = this.canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance"
      });
      if (!gl) {
        this.enableFallback2D("WebGL2非対応のため2Dフォールバック稼働中");
        return;
      }

      const vs = this.compileShader(gl, gl.VERTEX_SHADER, SKY_VERTEX_SHADER);
      const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, SKY_FRAGMENT_SHADER);
      if (!vs || !fs) {
        this.enableFallback2D("シェーダー初期化失敗のため2Dフォールバック稼働中");
        return;
      }

      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        this.enableFallback2D("WebGL2リンク失敗のため2Dフォールバック稼働中");
        return;
      }

      gl.deleteShader(vs);
      gl.deleteShader(fs);

      this.gl = gl;
      this.program = program;
      this.vao = gl.createVertexArray();
      this.uniforms = {
        uResolution: gl.getUniformLocation(program, "uResolution"),
        uTime: gl.getUniformLocation(program, "uTime"),
        uSunDir: gl.getUniformLocation(program, "uSunDir"),
        uMoonDir: gl.getUniformLocation(program, "uMoonDir"),
        uCloudLow: gl.getUniformLocation(program, "uCloudLow"),
        uCloudMid: gl.getUniformLocation(program, "uCloudMid"),
        uCloudHigh: gl.getUniformLocation(program, "uCloudHigh"),
        uWindVec: gl.getUniformLocation(program, "uWindVec"),
        uCloudOffset: gl.getUniformLocation(program, "uCloudOffset"),
        uPrecip: gl.getUniformLocation(program, "uPrecip"),
        uStorm: gl.getUniformLocation(program, "uStorm"),
        uLightning: gl.getUniformLocation(program, "uLightning")
      };
      this.mode = "webgl2";
    } catch (_error) {
      this.enableFallback2D("WebGL2例外のため2Dフォールバック稼働中");
    }
  }

  compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  enableFallback2D(reason) {
    this.gl = null;
    this.program = null;
    this.ctx2d = this.canvas.getContext("2d");
    this.mode = "fallback2d";
    this.fallbackReason = reason;
  }

  resize() {
    const width = Math.max(1, Math.round(window.innerWidth * this.scale));
    const height = Math.max(1, Math.round(window.innerHeight * this.scale));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (this.gl) {
      this.gl.viewport(0, 0, width, height);
    }
  }

  getEngineSummary() {
    if (this.mode === "webgl2") {
      return `WebGL2 Shader (${this.canvas.width}x${this.canvas.height}, 0.6x scale) + Canvas 2D Particles`;
    }
    return `Canvas 2D Fallback (${this.fallbackReason || "2D"}) + Canvas 2D Particles`;
  }

  render(state, elapsedSec, dtSec) {
    this.cloudOffsetX += state.windVecX * dtSec;
    this.cloudOffsetY += state.windVecY * dtSec;

    if (this.mode === "webgl2" && this.gl && this.program) {
      const gl = this.gl;
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);

      gl.uniform2f(this.uniforms.uResolution, this.canvas.width, this.canvas.height);
      gl.uniform1f(this.uniforms.uTime, elapsedSec);
      gl.uniform3f(this.uniforms.uSunDir, state.sunDir[0], state.sunDir[1], state.sunDir[2]);
      gl.uniform3f(this.uniforms.uMoonDir, state.moonDir[0], state.moonDir[1], state.moonDir[2]);
      gl.uniform1f(this.uniforms.uCloudLow, state.cloudLow);
      gl.uniform1f(this.uniforms.uCloudMid, state.cloudMid);
      gl.uniform1f(this.uniforms.uCloudHigh, state.cloudHigh);
      gl.uniform2f(this.uniforms.uWindVec, state.windVecX, state.windVecY);
      gl.uniform2f(this.uniforms.uCloudOffset, this.cloudOffsetX, this.cloudOffsetY);
      gl.uniform1f(this.uniforms.uPrecip, state.precipDarkness);
      gl.uniform1f(this.uniforms.uStorm, state.stormFactor);
      gl.uniform1f(this.uniforms.uLightning, state.lightning);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return;
    }

    this.renderFallback2D(state, elapsedSec);
  }

  renderFallback2D(state, elapsedSec) {
    const ctx = this.ctx2d;
    if (!ctx) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const sunY = state.sunDir[1];

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (sunY < -0.1) {
      grad.addColorStop(0, "#071024");
      grad.addColorStop(1, "#182848");
    } else if (sunY <= 0.16) {
      grad.addColorStop(0, "#232a52");
      grad.addColorStop(0.55, "#b34d3d");
      grad.addColorStop(1, "#f29a4b");
    } else if (state.stormFactor > 0.5 || state.precipDarkness > 0.5) {
      grad.addColorStop(0, "#2a3342");
      grad.addColorStop(1, "#556275");
    } else {
      grad.addColorStop(0, "#2b6cb0");
      grad.addColorStop(1, "#a7d4f2");
    }

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 太陽または月のグロー
    if (sunY > -0.05) {
      const sx = w * (0.5 + state.sunDir[0] * 0.45);
      const sy = h * (0.72 - clamp(sunY, 0, 0.9) * 0.65);
      const r = Math.min(w, h) * 0.32;
      const sunGrad = ctx.createRadialGradient(sx, sy, 2, sx, sy, r);
      sunGrad.addColorStop(0, "rgba(255, 248, 220, 0.85)");
      sunGrad.addColorStop(0.3, "rgba(255, 196, 120, 0.35)");
      sunGrad.addColorStop(1, "rgba(255, 196, 120, 0)");
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // 簡易雲レイヤー
    const cloudTotal = Math.max(state.cloudLow, state.cloudMid * 0.8, state.cloudHigh * 0.5);
    if (cloudTotal > 0.05) {
      const count = Math.round(5 + cloudTotal * 12);
      const isNight = sunY < -0.1;
      for (let i = 0; i < count; i++) {
        const cx = (((i * 173 + elapsedSec * (8 + state.windSpeed * 0.4)) % (w + 260)) - 130);
        const cy = h * (0.12 + ((i * 37) % 45) / 100);
        const rx = 90 + (i % 4) * 45;
        const ry = 28 + (i % 3) * 16;
        const cloudGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
        const alpha = (0.12 + cloudTotal * 0.35) * (isNight ? 0.6 : 1);
        cloudGrad.addColorStop(0, isNight ? `rgba(120, 140, 175, ${alpha})` : `rgba(255, 255, 255, ${alpha})`);
        cloudGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = cloudGrad;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (state.lightning > 0.02) {
      ctx.fillStyle = `rgba(220, 235, 255, ${state.lightning * 0.38})`;
      ctx.fillRect(0, 0, w, h);
    }
  }
}

/* ============================================================================
 * 背景第2層: Canvas 2D 降水（雨・雪・稲妻）＆晴れ時光粒パーティクルエンジン
 * ========================================================================== */

class PrecipRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 1;
    this.height = 1;
    this.dpr = 1;

    this.rainDrops = [];
    this.snowFlakes = [];
    this.dustMotes = [];

    this.lightningAlpha = 0;
    this.nextLightningIn = 3.2;
    this.boltSegments = [];
    this.boltAlpha = 0;
    this.onLightning = null;

    this.snowSprite = this.createSoftCircleSprite("255, 255, 255");
    this.dustSprite = this.createSoftCircleSprite("255, 245, 210");

    this.resize();
  }

  createSoftCircleSprite(rgb) {
    const size = 32;
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const c = off.getContext("2d");
    const g = c.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    g.addColorStop(0, `rgba(${rgb}, 0.95)`);
    g.addColorStop(0.45, `rgba(${rgb}, 0.48)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return off;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.ctx) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
  }

  spawnRainDrop(randomY) {
    const depth = 0.35 + Math.random() * 0.65;
    return {
      x: Math.random() * (this.width + 240) - 120,
      y: randomY ? Math.random() * this.height : -30 - Math.random() * 140,
      depth,
      speedJitter: 0.85 + Math.random() * 0.35,
      lenJitter: 0.78 + Math.random() * 0.48
    };
  }

  spawnSnowFlake(randomY) {
    const depth = 0.2 + Math.random() * 0.8; // 遠景(小・遅)〜近景(大・速・ぼけ)
    return {
      x: Math.random() * (this.width + 160) - 80,
      y: randomY ? Math.random() * this.height : -20 - Math.random() * 120,
      depth,
      phase: Math.random() * Math.PI * 2,
      swayFreq: 0.7 + Math.random() * 1.4,
      swayAmp: 12 + depth * 28
    };
  }

  spawnDustMote() {
    return {
      x: Math.random() * this.width,
      y: Math.random() * this.height,
      radius: 1.5 + Math.random() * 3.4,
      speedY: -4 - Math.random() * 10,
      driftX: (Math.random() - 0.5) * 14,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 0.6 + Math.random() * 1.1
    };
  }

  syncPool(pool, targetCount, factory) {
    while (pool.length < targetCount) {
      pool.push(factory(true));
    }
    if (pool.length > targetCount) {
      pool.length = targetCount;
    }
  }

  triggerLightning() {
    this.lightningAlpha = 0.85 + Math.random() * 0.15;
    this.boltAlpha = 1.0;

    if (typeof this.onLightning === "function") {
      this.onLightning();
    }

    // 上空の稲妻の枝分かれパスを生成
    const segments = [];
    let x = this.width * (0.15 + Math.random() * 0.70);
    let y = 0;
    const endY = this.height * (0.38 + Math.random() * 0.28);
    const steps = 11;
    const stepY = endY / steps;

    for (let i = 0; i < steps; i++) {
      const nx = x + (Math.random() - 0.5) * 76;
      const ny = y + stepY;
      segments.push({ x1: x, y1: y, x2: nx, y2: ny, width: 2.2 - i * 0.12 });

      if (i > 1 && i < steps - 2 && Math.random() < 0.42) {
        const bx = nx + (Math.random() - 0.5) * 110;
        const by = ny + stepY * (1.2 + Math.random() * 1.1);
        segments.push({ x1: nx, y1: ny, x2: bx, y2: by, width: 1.0 });
      }
      x = nx;
      y = ny;
    }
    this.boltSegments = segments;
  }

  render(state, elapsedSec, dtSec, reducedMotion) {
    const ctx = this.ctx;
    if (!ctx) return 0;

    ctx.clearRect(0, 0, this.width, this.height);

    const motionScale = reducedMotion ? 0.15 : 1.0;
    const dt = dtSec * motionScale;

    // 雷のランダムフラッシュ更新（WMO 95–99時）
    if (state.hasThunder && !reducedMotion) {
      this.nextLightningIn -= dtSec;
      if (this.nextLightningIn <= 0) {
        this.triggerLightning();
        // ときどき二重閃光を演出
        this.nextLightningIn = Math.random() < 0.28 ? 0.22 + Math.random() * 0.18 : 3.2 + Math.random() * 5.8;
      }
    } else {
      this.nextLightningIn = 2.5;
    }
    this.lightningAlpha = Math.max(0, this.lightningAlpha - dtSec * 3.4);
    this.boltAlpha = Math.max(0, this.boltAlpha - dtSec * 4.8);

    const hasRain = state.rainActive;
    const hasSnow = state.snowActive;

    // 風の水平方向成分（雨の斜め角度・雪の横流れ用）
    const windSin = Math.sin(state.windFlowRad);
    const windSign = Math.abs(windSin) < 0.25 ? (windSin >= 0 ? 0.35 : -0.35) : windSin;
    const horizontalWind = windSign * state.windSpeed;

    // 1. 雨パーティクル（50〜600本、降水量 mm/h に連続比例）
    if (hasRain) {
      const rateNorm = clamp(state.effectiveRainMm / 16, 0, 1);
      const count = Math.round(50 + rateNorm * 550);
      this.syncPool(this.rainDrops, count, (init) => this.spawnRainDrop(init));

      const baseSpeed = 520 + rateNorm * 620;
      const slantPxPerSec = horizontalWind * (9.5 + rateNorm * 6.0);
      const isDarkSky = state.sunDir[1] < 0.05 || state.stormFactor > 0.45;
      const strokeRgb = isDarkSky ? "206, 226, 250" : "230, 242, 255";

      ctx.lineCap = "round";
      for (let i = 0; i < this.rainDrops.length; i++) {
        const d = this.rainDrops[i];
        const vy = baseSpeed * d.depth * d.speedJitter;
        const vx = slantPxPerSec * d.depth;

        d.x += vx * dt;
        d.y += vy * dt;

        if (d.y > this.height + 40 || d.x < -160 || d.x > this.width + 160) {
          const fresh = this.spawnRainDrop(false);
          d.x = fresh.x;
          d.y = fresh.y;
          d.depth = fresh.depth;
        }

        const streakScale = (0.022 + rateNorm * 0.015) * d.lenJitter;
        const dx = vx * streakScale;
        const dy = vy * streakScale;
        const alpha = clamp((0.18 + rateNorm * 0.44) * d.depth, 0.10, 0.72);

        ctx.strokeStyle = `rgba(${strokeRgb}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 0.8 + d.depth * (0.75 + rateNorm * 0.6);
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + dx, d.y + dy);
        ctx.stroke();
      }
    } else {
      this.rainDrops.length = 0;
    }

    // 2. 雪パーティクル（40〜400個、降雪量 cm/h に連続比例、奥行き＋sinゆらぎ＋風横流れ）
    if (hasSnow) {
      const snowNorm = clamp(state.effectiveSnowCm / 4.5, 0, 1);
      const count = Math.round(40 + snowNorm * 360);
      this.syncPool(this.snowFlakes, count, (init) => this.spawnSnowFlake(init));

      const windDrift = horizontalWind * 4.8;

      for (let i = 0; i < this.snowFlakes.length; i++) {
        const f = this.snowFlakes[i];
        const vy = (36 + snowNorm * 58) * (0.35 + f.depth * 1.15);
        const sway = Math.sin(elapsedSec * f.swayFreq + f.phase) * f.swayAmp;
        const vx = windDrift * (0.4 + f.depth * 0.9) + sway;

        f.x += vx * dt;
        f.y += vy * dt;

        if (f.y > this.height + 24) {
          const fresh = this.spawnSnowFlake(false);
          f.x = fresh.x;
          f.y = fresh.y;
          f.depth = fresh.depth;
        } else if (f.x < -40) {
          f.x = this.width + 30;
        } else if (f.x > this.width + 40) {
          f.x = -30;
        }

        // 近景ほど大きく柔らかにぼかし、遠景ほど小さく繊細に描画
        const radius = 1.6 + f.depth * f.depth * 7.8;
        const alpha = clamp(0.28 + f.depth * 0.58, 0.22, 0.88);
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.snowSprite, f.x - radius, f.y - radius, radius * 2, radius * 2);
      }
      ctx.globalAlpha = 1;
    } else {
      this.snowFlakes.length = 0;
    }

    // 3. 晴れ時（降水なし＆太陽が出ているときのみ）大気の微細なチリ・光粒を漂わせる
    const sunOut = !hasRain && !hasSnow && state.sunDir[1] > 0.02 && state.cloudCover < 0.78;
    if (sunOut) {
      const clarity = clamp((1 - state.cloudCover) * clamp(state.sunDir[1] * 3.5, 0, 1), 0.15, 1);
      const moteCount = Math.round(18 + clarity * 26);
      this.syncPool(this.dustMotes, moteCount, () => this.spawnDustMote());

      for (let i = 0; i < this.dustMotes.length; i++) {
        const m = this.dustMotes[i];
        m.x += (m.driftX + horizontalWind * 0.35) * dt;
        m.y += (m.speedY + Math.sin(elapsedSec * 0.7 + m.phase) * 5) * dt;

        if (m.y < -12) m.y = this.height + 10;
        if (m.y > this.height + 12) m.y = -10;
        if (m.x < -12) m.x = this.width + 10;
        if (m.x > this.width + 12) m.x = -10;

        const shimmer = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsedSec * m.twinkleSpeed + m.phase));
        ctx.globalAlpha = shimmer * clarity * 0.38;
        ctx.drawImage(this.dustSprite, m.x - m.radius * 2, m.y - m.radius * 2, m.radius * 4, m.radius * 4);
      }
      ctx.globalAlpha = 1;
    } else {
      this.dustMotes.length = 0;
    }

    // 4. 稲妻ボルト＋画面フラッシュ
    if (this.boltAlpha > 0.02 && this.boltSegments.length > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(232, 244, 255, ${(this.boltAlpha * 0.92).toFixed(3)})`;
      ctx.shadowColor = "rgba(147, 197, 253, 0.9)";
      ctx.shadowBlur = 14;
      for (let i = 0; i < this.boltSegments.length; i++) {
        const seg = this.boltSegments[i];
        ctx.lineWidth = seg.width;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.lightningAlpha > 0.01) {
      ctx.fillStyle = `rgba(224, 238, 255, ${(this.lightningAlpha * 0.24).toFixed(3)})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    return this.lightningAlpha;
  }
}

/* ============================================================================
 * アプリケーション状態・描画同期・Open-Meteo通信・シミュレーター制御
 * ========================================================================== */

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

const skyRenderer = new SkyRenderer(dom.skyCanvas);
const precipRenderer = new PrecipRenderer(dom.precipCanvas);

/* ============================================================================
 * インタラクティブ観測マップ（Leaflet + 逆ジオコーディング + 双方向同期）
 * ========================================================================== */

class ObservationMapController {
  constructor() {
    this.map = null;
    this.tileLayer = null;
    this.usingFallbackTiles = false;
    this.marker = null;
    this.isOpen = false;
    this.isWide = false;
    this.isHovering = false;
    this.invalidateTimer = null;
    this.geocodeCache = new Map();
    this.hoverTimer = null;
    this.hoverController = null;
    this.clickController = null;
    this.pendingLocation = {
      latitude: CITY_PRESETS[0].latitude,
      longitude: CITY_PRESETS[0].longitude,
      nameJa: CITY_PRESETS[0].nameJa,
      source: "preset"
    };

    this.bindUIEvents();

    // デスクトップ幅では初期化前にパネルを表示して 0x0 初期化によるタイル欠けを防ぐ
    const defaultOpen = window.innerWidth >= 960;
    this.applyOpenDOM(defaultOpen);
    this.initLeaflet();
    if (defaultOpen) {
      this.scheduleInvalidateSize();
    }
  }

  bindUIEvents() {
    dom.mapToggle.addEventListener("click", () => {
      this.setOpen(!this.isOpen);
    });

    dom.mapCloseBtn.addEventListener("click", () => {
      this.setOpen(false);
    });

    dom.mapResizeBtn.addEventListener("click", () => {
      this.setWide(!this.isWide);
    });

    // マップ上のホイール・タッチ操作がページ全体へ伝播しないよう遮断
    dom.mapViewport.addEventListener(
      "wheel",
      (event) => {
        event.stopPropagation();
      },
      { passive: true }
    );

    dom.mapViewport.addEventListener("mouseleave", () => {
      this.handlePointerLeave();
    });
  }

  initLeaflet() {
    if (typeof window.L === "undefined") {
      dom.mapOfflineNote.hidden = false;
      return;
    }

    const L = window.L;
    dom.mapOfflineNote.hidden = true;

    const map = L.map(dom.observationMap, {
      center: [this.pendingLocation.latitude, this.pendingLocation.longitude],
      zoom: 5,
      minZoom: 2,
      maxZoom: 16,
      worldCopyJump: true,
      attributionControl: true,
      zoomControl: true
    });

    L.DomEvent.disableScrollPropagation(dom.mapPanel);
    L.DomEvent.disableClickPropagation(dom.mapPanel);

    const pinIcon = L.divIcon({
      className: "observe-pin-icon",
      html: "",
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });

    this.map = map;
    this.marker = L.marker([this.pendingLocation.latitude, this.pendingLocation.longitude], {
      icon: pinIcon,
      keyboard: false
    }).addTo(map);

    this.mountPrimaryTiles();

    map.on("mousemove", (event) => {
      this.handleMapHover(event);
    });

    map.on("mouseout", () => {
      this.handlePointerLeave();
    });

    map.on("click", (event) => {
      this.handleMapClick(event);
    });
  }

  mountPrimaryTiles() {
    if (!this.map || typeof window.L === "undefined") return;
    const L = window.L;
    this.usingFallbackTiles = false;
    dom.observationMap.classList.remove("is-osm-dark");

    const primaryLayer = L.tileLayer(MAP_TILES.primary.url, MAP_TILES.primary.options);
    primaryLayer.on("tileerror", () => {
      this.switchToFallbackTiles();
    });

    primaryLayer.addTo(this.map);
    if (this.tileLayer) {
      this.map.removeLayer(this.tileLayer);
    }
    this.tileLayer = primaryLayer;
  }

  switchToFallbackTiles() {
    if (!this.map || typeof window.L === "undefined" || this.usingFallbackTiles) return;
    this.usingFallbackTiles = true;

    const L = window.L;
    const fallbackLayer = L.tileLayer(MAP_TILES.fallback.url, MAP_TILES.fallback.options);
    fallbackLayer.addTo(this.map);

    if (this.tileLayer) {
      this.map.removeLayer(this.tileLayer);
    }
    this.tileLayer = fallbackLayer;
    dom.observationMap.classList.add("is-osm-dark");
    this.scheduleInvalidateSize();
  }

  applyOpenDOM(open) {
    this.isOpen = Boolean(open);
    dom.mapPanel.hidden = !this.isOpen;
    dom.mapDock.dataset.open = String(this.isOpen);
    dom.mapToggle.setAttribute("aria-expanded", String(this.isOpen));
    dom.mapToggleLabel.textContent = this.isOpen ? "地図を閉じる" : "地図を開く";

    // モバイル幅でシミュレーターと重ならないよう排他表示
    if (this.isOpen && window.innerWidth <= 640 && !dom.simPanel.hidden) {
      dom.simPanel.hidden = true;
      dom.simToggle.setAttribute("aria-expanded", "false");
    }
  }

  setOpen(open) {
    this.applyOpenDOM(open);

    if (this.isOpen && this.map) {
      this.scheduleInvalidateSize(true);
    }
  }

  setWide(wide) {
    this.isWide = Boolean(wide);
    dom.mapDock.dataset.size = this.isWide ? "wide" : "mini";
    dom.mapResizeBtn.setAttribute("aria-pressed", String(this.isWide));
    dom.mapResizeBtn.textContent = this.isWide ? "縮小" : "拡大";

    if (this.map) {
      this.scheduleInvalidateSize(false);
    }
  }

  scheduleInvalidateSize(recenter = false) {
    if (!this.map) return;

    const syncView = () => {
      if (!this.map) return;
      this.map.invalidateSize({ animate: false });
      if (recenter) {
        this.map.setView(
          [this.pendingLocation.latitude, this.pendingLocation.longitude],
          this.map.getZoom(),
          { animate: false }
        );
      }
    };

    // 即時・次フレーム・300ms後に invalidateSize() を実行してタイル欠けを防ぐ
    syncView();
    window.requestAnimationFrame(syncView);

    if (this.invalidateTimer !== null) {
      window.clearTimeout(this.invalidateTimer);
    }
    this.invalidateTimer = window.setTimeout(() => {
      this.invalidateTimer = null;
      syncView();
    }, 300);
  }

  refreshSize() {
    this.scheduleInvalidateSize(false);
  }

  updateReadout(latitude, longitude, placeText) {
    dom.mapCoords.textContent = formatCoordinatePair(latitude, longitude);
    if (typeof placeText === "string") {
      dom.mapPlace.textContent = placeText;
    }
  }

  cancelPendingHoverGeocode() {
    if (this.hoverTimer !== null) {
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    if (this.hoverController) {
      this.hoverController.abort();
      this.hoverController = null;
    }
  }

  async reverseGeocode(latitude, longitude, signal) {
    const key = getGeocodeCacheKey(latitude, longitude);
    if (this.geocodeCache.has(key)) {
      return this.geocodeCache.get(key);
    }

    const params = new URLSearchParams({
      latitude: latitude.toFixed(4),
      longitude: longitude.toFixed(4),
      localityLanguage: "ja"
    });
    const url = `${BIGDATACLOUD_ENDPOINT}?${params.toString()}`;

    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`Geocode HTTP ${response.status}`);
    }
    const data = await response.json();
    const placeName = formatBigDataCloudPlace(data);
    this.geocodeCache.set(key, placeName);
    return placeName;
  }

  handleMapHover(event) {
    if (!event || !event.latlng || !event.containerPoint) return;

    this.isHovering = true;
    const { latitude, longitude } = normalizeLatLon(event.latlng.lat, event.latlng.lng);

    // 1. 即時表示（0ms）: クロスヘア追従 ＋ 緯度・経度表示
    const px = clamp(event.containerPoint.x, 0, dom.mapViewport.clientWidth);
    const py = clamp(event.containerPoint.y, 0, dom.mapViewport.clientHeight);
    dom.mapCrosshair.hidden = false;
    dom.mapCrosshairH.style.transform = `translateY(${Math.round(py)}px)`;
    dom.mapCrosshairV.style.transform = `translateX(${Math.round(px)}px)`;

    const cacheKey = getGeocodeCacheKey(latitude, longitude);
    this.cancelPendingHoverGeocode();

    if (this.geocodeCache.has(cacheKey)) {
      const cached = this.geocodeCache.get(cacheKey);
      this.updateReadout(latitude, longitude, cached || "クリックでこの地点を観測");
      return;
    }

    this.updateReadout(latitude, longitude, "カーソル停止で地名を特定…");

    // 2. 静止時の地名特定（デバウンス 400ms ＋ AbortController）
    this.hoverTimer = window.setTimeout(async () => {
      this.hoverTimer = null;
      const controller = new AbortController();
      this.hoverController = controller;

      try {
        const placeName = await this.reverseGeocode(latitude, longitude, controller.signal);
        if (!this.isHovering || controller.signal.aborted) return;
        this.updateReadout(latitude, longitude, placeName || "クリックでこの地点を観測");
      } catch (error) {
        if (error && error.name === "AbortError") return;
        // 通信失敗時はエラーで止めず、緯度・経度表示のみを維持
        if (this.isHovering) {
          this.updateReadout(latitude, longitude, "クリックでこの地点を観測");
        }
      } finally {
        if (this.hoverController === controller) {
          this.hoverController = null;
        }
      }
    }, HOVER_DEBOUNCE_MS);
  }

  handlePointerLeave() {
    this.isHovering = false;
    this.cancelPendingHoverGeocode();
    dom.mapCrosshair.hidden = true;
    this.updateReadout(
      this.pendingLocation.latitude,
      this.pendingLocation.longitude,
      this.pendingLocation.nameJa || "地図上をホバーして地点を確認・クリックで移動"
    );
  }

  handleMapClick(event) {
    if (!event || !event.latlng) return;

    const { latitude, longitude } = normalizeLatLon(event.latlng.lat, event.latlng.lng);
    const cacheKey = getGeocodeCacheKey(latitude, longitude);
    const cachedPlace = this.geocodeCache.has(cacheKey) ? this.geocodeCache.get(cacheKey) : "";

    if (this.clickController) {
      this.clickController.abort();
      this.clickController = null;
    }

    const initialNameJa = cachedPlace || `地図の選択地点 (${formatCoordinatePair(latitude, longitude)})`;
    const target = {
      id: `map:${cacheKey}`,
      nameJa: initialNameJa,
      nameEn: "MAP POINT",
      latitude,
      longitude,
      source: "map"
    };

    observeLocation(target);

    // クリック時点で地名未取得ならバックグラウンドで特定し、取得後に表示名を更新
    if (!cachedPlace) {
      const controller = new AbortController();
      this.clickController = controller;
      this.reverseGeocode(latitude, longitude, controller.signal)
        .then((placeName) => {
          if (controller.signal.aborted || !placeName) return;
          if (lastTarget.id !== target.id) return;

          lastTarget.nameJa = placeName;
          this.pendingLocation.nameJa = placeName;

          if (liveSnapshot && !simState.active) {
            liveSnapshot.nameJa = placeName;
            dom.locationSub.textContent = `${placeName} · ${formatCoordinatePair(latitude, longitude)}`;
          }
          if (!this.isHovering) {
            this.updateReadout(latitude, longitude, placeName);
          }
        })
        .catch(() => {
          // 通信失敗時は座標ベースの表示をそのまま維持
        })
        .finally(() => {
          if (this.clickController === controller) {
            this.clickController = null;
          }
        });
    }
  }

  /**
   * 都市プリセット・フォーム入力・現在地・マップクリックと双方向同期する。
   */
  syncToLocation(target) {
    const { latitude, longitude } = normalizeLatLon(target.latitude, target.longitude);
    this.pendingLocation = {
      latitude,
      longitude,
      nameJa: target.nameJa,
      source: target.source
    };

    if (!this.isHovering) {
      this.updateReadout(latitude, longitude, target.nameJa);
    }

    if (!this.map || !this.marker) return;

    this.marker.setLatLng([latitude, longitude]);

    const currentZoom = this.map.getZoom();
    const targetZoom = target.source === "map" ? Math.max(currentZoom, 4) : 6;
    const reducedMotion = reducedMotionQuery.matches;

    if (reducedMotion || !this.isOpen) {
      this.map.setView([latitude, longitude], targetZoom, { animate: false });
    } else if (target.source === "map") {
      this.map.panTo([latitude, longitude], { animate: true, duration: 0.55 });
    } else {
      this.map.flyTo([latitude, longitude], targetZoom, { duration: 1.2 });
    }
  }
}

/* ============================================================================
 * 自然音ジェネレーター（Web Audio API・初期OFF・晴れ/穏やか時は完全無音）
 * ========================================================================== */

class NatureSoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.masterGain = null;
    this.rainGain = null;
    this.rainHissFilter = null;
    this.rainHissGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.thunderBuffer = null;
    this.lastState = null;
    this.thunderTimers = new Set();
  }

  initContext() {
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    const sr = ctx.sampleRate;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0, ctx.currentTime);
    masterGain.connect(ctx.destination);

    // 1. 雨音チェーン（ステレオ・ピンクノイズ → 中域ボディ＋高域シャー質感）
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 4);
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = pinkBuffer;
    rainSrc.loop = true;

    const rainBodyFilter = ctx.createBiquadFilter();
    rainBodyFilter.type = "bandpass";
    rainBodyFilter.frequency.setValueAtTime(1050, ctx.currentTime);
    rainBodyFilter.Q.setValueAtTime(0.65, ctx.currentTime);

    const rainBodyGain = ctx.createGain();
    rainBodyGain.gain.setValueAtTime(0.75, ctx.currentTime);

    const rainHissFilter = ctx.createBiquadFilter();
    rainHissFilter.type = "bandpass";
    rainHissFilter.frequency.setValueAtTime(3400, ctx.currentTime);
    rainHissFilter.Q.setValueAtTime(0.85, ctx.currentTime);

    const rainHissGain = ctx.createGain();
    rainHissGain.gain.setValueAtTime(0.25, ctx.currentTime);

    const rainGain = ctx.createGain();
    rainGain.gain.setValueAtTime(0, ctx.currentTime);

    rainSrc.connect(rainBodyFilter);
    rainBodyFilter.connect(rainBodyGain);
    rainBodyGain.connect(rainGain);

    rainSrc.connect(rainHissFilter);
    rainHissFilter.connect(rainHissGain);
    rainHissGain.connect(rainGain);

    rainGain.connect(masterGain);
    rainSrc.start();

    // 2. 強風音チェーン（ステレオ・ブラウンノイズ → ローパス＋緩やかなLFO揺らぎ）
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 5);
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = brownBuffer;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.setValueAtTime(220, ctx.currentTime);
    windFilter.Q.setValueAtTime(2.6, ctx.currentTime);

    const windLfo = ctx.createOscillator();
    windLfo.type = "sine";
    windLfo.frequency.setValueAtTime(0.11, ctx.currentTime);
    const windLfoDepth = ctx.createGain();
    windLfoDepth.gain.setValueAtTime(95, ctx.currentTime);
    windLfo.connect(windLfoDepth);
    windLfoDepth.connect(windFilter.frequency);

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0, ctx.currentTime);

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    windSrc.start();
    windLfo.start();

    // 3. 雷鳴用の共有ノイズバッファ
    this.thunderBuffer = this.createBrownNoiseBuffer(ctx, Math.max(3, Math.ceil(3.6)));

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.rainGain = rainGain;
    this.rainHissFilter = rainHissFilter;
    this.rainHissGain = rainHissGain;
    this.windGain = windGain;
    this.windFilter = windFilter;
    this.sampleRate = sr;

    return true;
  }

  createPinkNoiseBuffer(ctx, seconds) {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
      // ループつなぎ目のクリックを防ぐため端をクロスフェード
      const fadeSamples = Math.min(2048, Math.floor(length * 0.05));
      for (let i = 0; i < fadeSamples; i++) {
        const k = i / fadeSamples;
        data[length - fadeSamples + i] = data[length - fadeSamples + i] * (1 - k) + data[i] * k;
      }
    }
    return buffer;
  }

  createBrownNoiseBuffer(ctx, seconds) {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = clamp(lastOut * 3.2, -1, 1) * 0.55;
      }
      const fadeSamples = Math.min(2048, Math.floor(length * 0.05));
      for (let i = 0; i < fadeSamples; i++) {
        const k = i / fadeSamples;
        data[length - fadeSamples + i] = data[length - fadeSamples + i] * (1 - k) + data[i] * k;
      }
    }
    return buffer;
  }

  rampParam(param, targetValue, durationSec) {
    if (!this.ctx || !param) return;
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(targetValue, now + Math.max(0.03, durationSec));
  }

  async setEnabled(enabled) {
    this.enabled = Boolean(enabled);

    if (this.enabled) {
      const ok = this.initContext();
      if (!ok) {
        this.enabled = false;
        return false;
      }
      if (this.ctx.state === "suspended") {
        try {
          await this.ctx.resume();
        } catch (_e) {
          // ユーザー操作下なので通常は復帰する
        }
      }
      this.rampParam(this.masterGain.gain, document.hidden ? 0 : 1.0, 0.55);
      if (this.lastState) {
        this.update(this.lastState, 0.55);
      }
    } else {
      this.clearPendingThunder();
      if (this.ctx && this.masterGain) {
        this.rampParam(this.masterGain.gain, 0, 0.35);
      }
    }
    return this.enabled;
  }

  setVisibilityHidden(isHidden) {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    if (isHidden) {
      this.clearPendingThunder();
      this.rampParam(this.masterGain.gain, 0, 0.25);
    } else {
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      this.rampParam(this.masterGain.gain, 1.0, 0.55);
      if (this.lastState) {
        this.update(this.lastState, 0.45);
      }
    }
  }

  update(engineState, rampSec = 0.55) {
    this.lastState = {
      rainActive: Boolean(engineState.rainActive),
      effectiveRainMm: Number(engineState.effectiveRainMm) || 0,
      windSpeed: Number(engineState.windSpeed) || 0
    };

    if (!this.ctx || !this.rainGain || !this.windGain) return;

    // 1. 雨音（降水時のみ再生、晴れ・雪のみ時は無音）
    if (this.lastState.rainActive) {
      const rateNorm = clamp(this.lastState.effectiveRainMm / 16, 0, 1);
      const targetRainGain = 0.07 + rateNorm * 0.30;
      const hissFreq = 2600 + rateNorm * 3200;
      const hissGain = 0.14 + rateNorm * 0.48;
      this.rampParam(this.rainGain.gain, targetRainGain, rampSec);
      this.rampParam(this.rainHissFilter.frequency, hissFreq, rampSec);
      this.rampParam(this.rainHissGain.gain, hissGain, rampSec);
    } else {
      this.rampParam(this.rainGain.gain, 0, rampSec);
    }

    // 2. 強風音（20 km/h 以上でのみ低い風のうなりを再生、穏やか時は無音）
    if (this.lastState.windSpeed >= 20) {
      const windNorm = clamp((this.lastState.windSpeed - 20) / 38, 0, 1);
      const targetWindGain = 0.04 + windNorm * 0.32;
      const windFreq = 180 + windNorm * 240;
      this.rampParam(this.windGain.gain, targetWindGain, rampSec);
      this.rampParam(this.windFilter.frequency, windFreq, rampSec);
    } else {
      this.rampParam(this.windGain.gain, 0, rampSec);
    }
  }

  clearPendingThunder() {
    this.thunderTimers.forEach((id) => window.clearTimeout(id));
    this.thunderTimers.clear();
  }

  triggerThunder() {
    if (!this.enabled || !this.ctx || !this.masterGain || !this.thunderBuffer || document.hidden) {
      return;
    }

    // 稲妻から少し遅れて（0.35〜1.05秒後）低い雷鳴を発生
    const delayMs = 350 + Math.random() * 700;
    const timerId = window.setTimeout(() => {
      this.thunderTimers.delete(timerId);
      if (!this.enabled || !this.ctx || document.hidden) return;

      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.thunderBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.setValueAtTime(1.4, now);
      filter.frequency.setValueAtTime(340, now);
      filter.frequency.exponentialRampToValueAtTime(52, now + 3.1);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.75, now + 0.08);
      env.gain.linearRampToValueAtTime(0.32, now + 0.45);
      env.gain.linearRampToValueAtTime(0.50, now + 0.85);
      env.gain.linearRampToValueAtTime(0.0001, now + 3.3);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);

      src.start(now);
      src.stop(now + 3.4);
    }, delayMs);

    this.thunderTimers.add(timerId);
  }
}

const soundEngine = new NatureSoundEngine();
precipRenderer.onLightning = () => {
  soundEngine.triggerThunder();
};

let mapController = null;

let activeController = null;
let lastTarget = {
  id: CITY_PRESETS[0].id,
  nameJa: CITY_PRESETS[0].nameJa,
  nameEn: CITY_PRESETS[0].nameEn,
  latitude: CITY_PRESETS[0].latitude,
  longitude: CITY_PRESETS[0].longitude,
  source: "preset"
};

let liveSnapshot = null;
let currentDisplaySnapshot = null;
let hourlyForecast = [];
let simState = {
  active: false,
  presetId: "live",
  snapshot: null
};

const timelapseState = {
  active: false,
  playing: false,
  offsetHours: 0,
  speedHoursPerSec: 1.5,
  lastUiSyncMs: 0
};

const warpTransition = {
  active: false,
  startMs: 0,
  durationMs: 1200,
  from: null
};

let theaterMode = false;
let theaterIdleTimer = null;
let lastElapsedSec = 0;

// 背景エンジン用の現在値と目標値（滑らかに補間してシーン遷移を演出）
const targetEngine = {
  sunDir: [0.0, 0.55, 0.83],
  moonDir: [0.0, -0.45, 0.89],
  cloudCover: 0.35,
  cloudLow: 0.25,
  cloudMid: 0.20,
  cloudHigh: 0.15,
  windVecX: 0.025,
  windVecY: 0.01,
  windFlowRad: 1.0,
  windSpeed: 10,
  precipDarkness: 0,
  stormFactor: 0,
  rainActive: false,
  snowActive: false,
  effectiveRainMm: 0,
  effectiveSnowCm: 0,
  hasThunder: false,
  lightning: 0
};

const renderEngine = {
  ...targetEngine,
  sunDir: [...targetEngine.sunDir],
  moonDir: [...targetEngine.moonDir]
};

function beginWarpTransition() {
  if (reducedMotionQuery.matches) {
    warpTransition.active = false;
    return;
  }
  warpTransition.active = true;
  warpTransition.startMs = performance.now();
  warpTransition.from = {
    sunDir: [...renderEngine.sunDir],
    moonDir: [...renderEngine.moonDir],
    cloudCover: renderEngine.cloudCover,
    cloudLow: renderEngine.cloudLow,
    cloudMid: renderEngine.cloudMid,
    cloudHigh: renderEngine.cloudHigh,
    windVecX: renderEngine.windVecX,
    windVecY: renderEngine.windVecY,
    windSpeed: renderEngine.windSpeed,
    precipDarkness: renderEngine.precipDarkness,
    stormFactor: renderEngine.stormFactor,
    effectiveRainMm: renderEngine.effectiveRainMm,
    effectiveSnowCm: renderEngine.effectiveSnowCm
  };
}

/**
 * 観測スナップショットから背景目標値とUI（テキスト＋すりガラス変数）を一括更新する。
 */
function applyObservationSnapshot(snapshot, options = {}) {
  const {
    isFallback = false,
    isSimulated = false,
    isTimelapse = false,
    timelapseOffset = 0,
    simPresetLabel = "",
    useWarpLerp = false
  } = options;

  currentDisplaySnapshot = {
    ...snapshot,
    isFallback,
    isSimulated,
    isTimelapse,
    timelapseOffset
  };

  if (useWarpLerp) {
    beginWarpTransition();
  } else {
    warpTransition.active = false;
  }

  const solar = computeSolarGeometry(
    snapshot.localHours,
    snapshot.sunriseHours,
    snapshot.sunsetHours,
    snapshot.latitude,
    snapshot.isDayHint
  );
  const wind = computeWindVector(snapshot.windSpeed, snapshot.windDirection);

  const rainSum = Math.max(0, (snapshot.rain || 0) + (snapshot.showers || 0));
  const snowVal = Math.max(0, snapshot.snowfall || 0);
  const rainByCode = isRainWeatherCode(snapshot.weatherCode);
  const snowByCode = isSnowWeatherCode(snapshot.weatherCode);
  const hasThunder = isStormWeatherCode(snapshot.weatherCode);

  const rainActive = rainSum > 0.05 || (rainByCode && snowVal <= 0.05);
  const snowActive = snowVal > 0.05 || (snowByCode && rainSum <= 0.05);

  // WMOコードのみで降水量0のときは穏やかな最小値を与えて視覚整合性を保つ
  const effectiveRainMm = rainActive ? (rainSum > 0.05 ? rainSum : hasThunder ? 8.0 : 1.8) : 0;
  const effectiveSnowCm = snowActive ? (snowVal > 0.05 ? snowVal : 0.9) : 0;

  const cloudCover01 = clamp((snapshot.cloudCover || 0) / 100, 0, 1);
  const cloudLow01 = clamp((snapshot.cloudLow || 0) / 100, 0, 1);
  const cloudMid01 = clamp((snapshot.cloudMid || 0) / 100, 0, 1);
  const cloudHigh01 = clamp((snapshot.cloudHigh || 0) / 100, 0, 1);

  const precipIntensity = clamp(effectiveRainMm / 14 + effectiveSnowCm / 3.5, 0, 1);
  const stormFactor = hasThunder
    ? clamp(0.75 + precipIntensity * 0.25, 0.75, 1)
    : clamp(precipIntensity * 0.45 + (cloudLow01 > 0.85 ? 0.2 : 0), 0, 0.6);

  // 背景エンジン目標値を更新
  targetEngine.sunDir = solar.sunDir;
  targetEngine.moonDir = solar.moonDir;
  targetEngine.cloudCover = cloudCover01;
  targetEngine.cloudLow = cloudLow01;
  targetEngine.cloudMid = cloudMid01;
  targetEngine.cloudHigh = cloudHigh01;
  targetEngine.windVecX = wind.x;
  targetEngine.windVecY = wind.y;
  targetEngine.windFlowRad = wind.flowRad;
  targetEngine.windSpeed = wind.speedKmh;
  targetEngine.precipDarkness = precipIntensity;
  targetEngine.stormFactor = stormFactor;
  targetEngine.rainActive = rainActive;
  targetEngine.snowActive = snowActive;
  targetEngine.effectiveRainMm = effectiveRainMm;
  targetEngine.effectiveSnowCm = effectiveSnowCm;
  targetEngine.hasThunder = hasThunder;

  // 自然音エンジンへリアルタイム連動（晴れ・穏やか時は無音）
  soundEngine.update(targetEngine, isTimelapse ? 0.22 : 0.6);

  // UI視認性テーマ（太陽高度：昼／夕／夜 ＋ 荒天）
  const group = mapWeatherGroup(snapshot.weatherCode);
  const typo = WEATHER_TYPOGRAPHY[group] || WEATHER_TYPOGRAPHY.cloudy;

  let uiPhaseKey = solar.solarPhase;
  if (hasThunder || (precipIntensity > 0.55 && cloudLow01 > 0.75)) {
    uiPhaseKey = "storm";
  }
  const uiTheme = UI_PHASE_THEMES[uiPhaseKey] || UI_PHASE_THEMES.day;

  const windTrackingBoost = Math.min(wind.speedKmh * 0.0011, 0.045);
  const computedTracking = `${(typo.baseTracking + windTrackingBoost).toFixed(3)}em`;
  const thermal = getThermalStyle(snapshot.temperature, uiTheme.isDark);

  const cssVars = {
    "--ui-surface": uiTheme.uiSurface,
    "--ui-text": uiTheme.uiText,
    "--ui-muted": uiTheme.uiMuted,
    "--ui-border": uiTheme.uiBorder,
    "--ui-shadow": uiTheme.uiShadow,
    "--surface": uiTheme.uiSurface,
    "--ink": uiTheme.uiText,
    "--muted": uiTheme.uiMuted,
    "--border": uiTheme.uiBorder,
    "--accent": uiTheme.accent,
    "--accent-ink": uiTheme.accentInk,
    "--font-display": typo.fontDisplay,
    "--display-weight": typo.displayWeight,
    "--tracking": computedTracking,
    "--blur-strength": "12px",
    "--temp-badge-bg": thermal.bg,
    "--temp-badge-ink": thermal.ink,
    "--temp-badge-border": thermal.border
  };

  const rootStyle = document.documentElement.style;
  Object.entries(cssVars).forEach(([prop, value]) => {
    rootStyle.setProperty(prop, value);
  });

  document.body.dataset.weather = group;
  document.body.dataset.time = solar.isDaytime ? "day" : "night";
  document.body.dataset.solarPhase = uiPhaseKey;

  // 観測ステージの各DOMを textContent で安全に更新
  const clockText = formatHoursToClock(snapshot.localHours);
  const phaseEn = uiPhaseKey.toUpperCase();
  const phaseJa =
    solar.solarPhase === "day"
      ? `昼 · 高度 ${solar.elevationDeg}°`
      : solar.solarPhase === "twilight"
        ? `薄明/夕暮れ · ${solar.elevationDeg}°`
        : `夜 · ${clockText}`;

  const moodText =
    isFallback
      ? "「通信が途切れても、窓辺の静けさはそのまま。つながる頃にもう一度。」"
      : solar.solarPhase === "night"
        ? typo.moodNight
        : solar.solarPhase === "twilight"
          ? typo.moodTwilight
          : typo.moodDay;

  dom.locationLine.textContent = isTimelapse
    ? `${snapshot.nameEn} · ${clockText} (+${timelapseOffset.toFixed(1)}H / ${phaseEn} / ${typo.groupLabel})`
    : `${snapshot.nameEn} · ${clockText} (${phaseEn} / ${typo.groupLabel})`;
  dom.locationSub.textContent = isSimulated
    ? `${snapshot.nameJa}${simPresetLabel ? ` · ${simPresetLabel}` : ""}`
    : isTimelapse
      ? `${snapshot.nameJa} · ${formatCoordinatePair(snapshot.latitude, snapshot.longitude)}（+${timelapseOffset.toFixed(1)}時間後の予報）`
      : `${snapshot.nameJa} · ${formatCoordinatePair(snapshot.latitude, snapshot.longitude)}`;

  dom.temperatureValue.textContent =
    typeof snapshot.temperature === "number" && Number.isFinite(snapshot.temperature)
      ? `${snapshot.temperature.toFixed(1)}°C`
      : "--.-°C";
  dom.thermalBadge.textContent = thermal.label;
  dom.weatherLabel.textContent = isFallback ? "静かな曇り空（標準表示）" : getWeatherLabel(snapshot.weatherCode);
  dom.windValue.textContent = `${wind.speedKmh.toFixed(1)} km/h`;
  dom.cloudValue.textContent = `${Math.round(cloudCover01 * 100)}%`;
  dom.humidityValue.textContent =
    typeof snapshot.humidity === "number" && Number.isFinite(snapshot.humidity)
      ? `${Math.round(snapshot.humidity)}%`
      : "--%";
  dom.daylightLabel.textContent = isFallback ? "オフライン" : phaseJa;
  dom.moodText.textContent = moodText;

  // モニター更新
  dom.monitorSummaryTag.textContent = isSimulated
    ? `sim (${group} / ${uiPhaseKey})`
    : isFallback
      ? `fallback (${group} / ${uiPhaseKey})`
      : `${group} / ${uiPhaseKey}`;

  dom.monitorApiLine.textContent =
    `気象値: code=${snapshot.weatherCode} (${group}) / cloud[L:${Math.round(snapshot.cloudLow)}% M:${Math.round(snapshot.cloudMid)}% H:${Math.round(snapshot.cloudHigh)}%] / rain=${rainSum.toFixed(1)}mm / snow=${snowVal.toFixed(1)}cm / wind=${wind.speedKmh.toFixed(1)}km/h (${Math.round(snapshot.windDirection)}°) / sunElev=${solar.elevationDeg}°`;

  dom.monitorEngineLine.textContent =
    `Renderer: ${skyRenderer.getEngineSummary()} | SunDir=(${solar.sunDir.map((v) => v.toFixed(2)).join(", ")})`;

  renderVariableMonitor(cssVars);
}

function renderVariableMonitor(cssVars) {
  const fragment = document.createDocumentFragment();

  MONITORED_VARS.forEach((entry) => {
    const value = cssVars[entry.name] || "";
    const item = document.createElement("div");
    item.className = "var-item";

    const dt = document.createElement("dt");
    dt.className = "var-name";
    dt.textContent = entry.name;

    const dd = document.createElement("dd");
    dd.className = "var-value-row";

    if (entry.isColor) {
      const swatch = document.createElement("span");
      swatch.className = "var-swatch";
      swatch.style.backgroundColor = value;
      swatch.setAttribute("aria-hidden", "true");
      dd.appendChild(swatch);
    }

    const textSpan = document.createElement("span");
    textSpan.textContent = value;
    dd.appendChild(textSpan);

    item.appendChild(dt);
    item.appendChild(dd);
    fragment.appendChild(item);
  });

  dom.varGrid.replaceChildren(fragment);
}

function setStatus(state, label) {
  dom.statusBadge.dataset.state = state;
  dom.statusText.textContent = label;
}

function showFormMessage(message) {
  if (!message) {
    dom.formMessage.hidden = true;
    dom.formMessage.textContent = "";
    return;
  }
  dom.formMessage.textContent = message;
  dom.formMessage.hidden = false;
}

function updateActiveButtons(target) {
  const buttons = dom.presetList.querySelectorAll(".preset-button");
  buttons.forEach((btn) => {
    const isActive = target.source === "preset" && btn.dataset.cityId === target.id;
    btn.setAttribute("aria-pressed", String(isActive));
  });
  dom.geoButton.setAttribute("aria-pressed", String(target.source === "geolocation"));
}

function syncCoordinateInputs(latitude, longitude) {
  dom.latInput.value = Number(latitude).toFixed(4);
  dom.lonInput.value = Number(longitude).toFixed(4);
}

function syncSimulatorSliders(snapshot) {
  dom.simTime.value = snapshot.localHours.toFixed(1);
  dom.simTimeOut.textContent = formatHoursToClock(snapshot.localHours);

  const cloudVal = Math.round(clamp(snapshot.cloudCover, 0, 100));
  dom.simCloud.value = String(cloudVal);
  dom.simCloudOut.textContent = `${cloudVal}%`;

  const rainTotal = clamp((snapshot.rain || 0) + (snapshot.showers || 0), 0, 25);
  dom.simRain.value = rainTotal.toFixed(1);
  dom.simRainOut.textContent = `${rainTotal.toFixed(1)} mm/h`;

  const snowVal = clamp(snapshot.snowfall || 0, 0, 8);
  dom.simSnow.value = snowVal.toFixed(1);
  dom.simSnowOut.textContent = `${snowVal.toFixed(1)} cm/h`;
}

function updateSimUIState(mode, activePresetId, subtitle) {
  const isSim = mode === "sim";
  dom.simIndicator.dataset.mode = isSim ? "sim" : "live";
  dom.simModeTag.textContent = isSim ? "SIM" : "LIVE";
  dom.simSubtitle.textContent = subtitle;

  const presetBtns = dom.simPresets.querySelectorAll(".sim-preset-btn");
  presetBtns.forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === activePresetId));
  });
}

function renderFallback(target, reasonMessage) {
  const fallbackSnapshot = {
    nameJa: target.nameJa,
    nameEn: target.nameEn,
    latitude: target.latitude,
    longitude: target.longitude,
    localHours: 14.0,
    sunriseHours: 6.0,
    sunsetHours: 18.0,
    temperature: NaN,
    humidity: NaN,
    weatherCode: 3,
    cloudCover: 68,
    cloudLow: 52,
    cloudMid: 45,
    cloudHigh: 30,
    rain: 0,
    showers: 0,
    snowfall: 0,
    precipitation: 0,
    windSpeed: 8.0,
    windDirection: 240
  };
  liveSnapshot = fallbackSnapshot;

  if (!simState.active) {
    setStatus("offline", "オフライン表示");
    dom.fallbackText.textContent =
      reasonMessage || "通信できなかったため、静かな曇り空の標準テーマを表示しています。";
    dom.fallbackBanner.hidden = false;
    syncSimulatorSliders(fallbackSnapshot);
    applyObservationSnapshot(fallbackSnapshot, { isFallback: true });
  }
}

/**
 * 拡張版 Open-Meteo API から気象データ・雲量・降水・日出日没を取得する。
 */
async function observeLocation(target) {
  const normalized = normalizeLatLon(target.latitude, target.longitude);
  const safeTarget = {
    ...target,
    latitude: normalized.latitude,
    longitude: normalized.longitude
  };
  lastTarget = safeTarget;
  updateActiveButtons(safeTarget);
  syncCoordinateInputs(safeTarget.latitude, safeTarget.longitude);
  if (mapController) {
    mapController.syncToLocation(safeTarget);
  }
  showFormMessage("");
  dom.fallbackBanner.hidden = true;

  // 都市を切り替えたらLIVEモード・タイムラプスをリセット
  resetTimelapse(false);
  if (simState.active) {
    simState.active = false;
    simState.presetId = "live";
    simState.snapshot = null;
    updateSimUIState("live", "live", "実データを表示中");
  }

  if (activeController) {
    activeController.abort();
  }
  activeController = new AbortController();
  const currentController = activeController;

  setStatus("loading", "観測中…");

  const params = new URLSearchParams({
    latitude: String(safeTarget.latitude),
    longitude: String(safeTarget.longitude),
    current: CURRENT_FIELDS,
    hourly: HOURLY_FIELDS,
    daily: "sunrise,sunset",
    forecast_days: "2",
    timezone: "auto"
  });
  const url = `${OPEN_METEO_ENDPOINT}?${params.toString()}`;

  try {
    const response = await fetch(url, { signal: currentController.signal });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!data || !data.current) {
      throw new Error("気象データの形式が不正です");
    }

    const cur = data.current;
    const daily = data.daily || {};
    const sunriseIso0 = Array.isArray(daily.sunrise) ? daily.sunrise[0] : "";
    const sunsetIso0 = Array.isArray(daily.sunset) ? daily.sunset[0] : "";
    const sunriseIso1 = Array.isArray(daily.sunrise) && daily.sunrise[1] ? daily.sunrise[1] : sunriseIso0;
    const sunsetIso1 = Array.isArray(daily.sunset) && daily.sunset[1] ? daily.sunset[1] : sunsetIso0;

    const sunrise0 = parseIsoHours(sunriseIso0, 6.0);
    const sunset0 = parseIsoHours(sunsetIso0, 18.0);
    const sunrise1 = parseIsoHours(sunriseIso1, sunrise0);
    const sunset1 = parseIsoHours(sunsetIso1, sunset0);

    const snapshot = {
      nameJa: lastTarget.nameJa,
      nameEn: safeTarget.nameEn,
      latitude: safeTarget.latitude,
      longitude: safeTarget.longitude,
      localHours: parseIsoHours(cur.time, 12.0),
      sunriseHours: sunrise0,
      sunsetHours: sunset0,
      isDayHint: cur.is_day === 0 || cur.is_day === 1 ? cur.is_day : null,
      temperature: Number(cur.temperature_2m),
      humidity: Number(cur.relative_humidity_2m),
      weatherCode: Number(cur.weather_code),
      cloudCover: Number.isFinite(Number(cur.cloud_cover)) ? Number(cur.cloud_cover) : 0,
      cloudLow: Number.isFinite(Number(cur.cloud_cover_low)) ? Number(cur.cloud_cover_low) : 0,
      cloudMid: Number.isFinite(Number(cur.cloud_cover_mid)) ? Number(cur.cloud_cover_mid) : 0,
      cloudHigh: Number.isFinite(Number(cur.cloud_cover_high)) ? Number(cur.cloud_cover_high) : 0,
      rain: Number.isFinite(Number(cur.rain)) ? Number(cur.rain) : 0,
      showers: Number.isFinite(Number(cur.showers)) ? Number(cur.showers) : 0,
      snowfall: Number.isFinite(Number(cur.snowfall)) ? Number(cur.snowfall) : 0,
      precipitation: Number.isFinite(Number(cur.precipitation)) ? Number(cur.precipitation) : 0,
      windSpeed: Number.isFinite(Number(cur.wind_speed_10m)) ? Number(cur.wind_speed_10m) : 6,
      windDirection: Number.isFinite(Number(cur.wind_direction_10m)) ? Number(cur.wind_direction_10m) : 240
    };

    liveSnapshot = snapshot;
    hourlyForecast = buildHourlyTimeline(data.hourly, cur.time, snapshot, sunrise0, sunset0, sunrise1, sunset1);
    updateTimelapseAvailability();
    syncSimulatorSliders(snapshot);
    applyObservationSnapshot(snapshot, {
      isFallback: false,
      isSimulated: false,
      useWarpLerp: true
    });
    setStatus("live", "最新データ");
  } catch (error) {
    if (error && error.name === "AbortError") {
      return;
    }
    hourlyForecast = [];
    updateTimelapseAvailability();
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    const message = isOffline
      ? "現在オフラインのため、静かな曇り空の標準テーマを表示しています。"
      : "気象データの取得に失敗したため、標準テーマを表示しています。しばらくしてから再観測してください。";
    renderFallback(safeTarget, message);
  } finally {
    if (activeController === currentController) {
      activeController = null;
    }
  }
}

/* ============================================================================
 * 24時間タイムラプス（hourly データの構築・滑らかな補間・再生制御）
 * ========================================================================== */

function buildHourlyTimeline(hourly, currentIso, currentSnap, sr0, ss0, sr1, ss1) {
  if (!hourly || !Array.isArray(hourly.time) || hourly.time.length === 0) {
    return [];
  }

  const currentHourPrefix = typeof currentIso === "string" ? currentIso.slice(0, 13) : "";
  let startIdx = hourly.time.findIndex((t) => typeof t === "string" && t.slice(0, 13) === currentHourPrefix);
  if (startIdx < 0) {
    startIdx = 0;
  }

  const points = [
    {
      ...currentSnap,
      dayOffset: 0
    }
  ];

  const baseDateStr = typeof hourly.time[startIdx] === "string" ? hourly.time[startIdx].slice(0, 10) : "";

  for (let offset = 1; offset <= 24; offset++) {
    const idx = Math.min(startIdx + offset, hourly.time.length - 1);
    const iso = hourly.time[idx] || "";
    const isNextDay = Boolean(baseDateStr && iso.slice(0, 10) !== baseDateStr);

    const numAt = (arr, fallback) => {
      if (!Array.isArray(arr)) return fallback;
      const v = Number(arr[idx]);
      return Number.isFinite(v) ? v : fallback;
    };

    const isDayVal = Array.isArray(hourly.is_day) ? hourly.is_day[idx] : null;
    points.push({
      nameJa: currentSnap.nameJa,
      nameEn: currentSnap.nameEn,
      latitude: currentSnap.latitude,
      longitude: currentSnap.longitude,
      localHours: (currentSnap.localHours + offset) % 24,
      sunriseHours: isNextDay ? sr1 : sr0,
      sunsetHours: isNextDay ? ss1 : ss0,
      isDayHint: isDayVal === 0 || isDayVal === 1 ? isDayVal : null,
      temperature: numAt(hourly.temperature_2m, currentSnap.temperature),
      humidity: numAt(hourly.relative_humidity_2m, currentSnap.humidity),
      weatherCode: numAt(hourly.weather_code, currentSnap.weatherCode),
      cloudCover: numAt(hourly.cloud_cover, currentSnap.cloudCover),
      cloudLow: numAt(hourly.cloud_cover_low, currentSnap.cloudLow),
      cloudMid: numAt(hourly.cloud_cover_mid, currentSnap.cloudMid),
      cloudHigh: numAt(hourly.cloud_cover_high, currentSnap.cloudHigh),
      rain: numAt(hourly.rain, 0),
      showers: numAt(hourly.showers, 0),
      snowfall: numAt(hourly.snowfall, 0),
      precipitation: numAt(hourly.precipitation, 0),
      windSpeed: numAt(hourly.wind_speed_10m, currentSnap.windSpeed),
      windDirection: numAt(hourly.wind_direction_10m, currentSnap.windDirection),
      dayOffset: isNextDay ? 1 : 0
    });
  }

  return points;
}

function sampleHourlyAtOffset(offsetHours) {
  if (hourlyForecast.length === 0) return liveSnapshot;
  const clamped = clamp(offsetHours, 0, hourlyForecast.length - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(i0 + 1, hourlyForecast.length - 1);
  const frac = clamped - i0;

  const a = hourlyForecast[i0];
  const b = hourlyForecast[i1];
  const baseHours = liveSnapshot ? liveSnapshot.localHours : a.localHours;

  return {
    nameJa: lastTarget.nameJa,
    nameEn: lastTarget.nameEn,
    latitude: a.latitude,
    longitude: a.longitude,
    localHours: (baseHours + clamped) % 24,
    sunriseHours: frac < 0.5 ? a.sunriseHours : b.sunriseHours,
    sunsetHours: frac < 0.5 ? a.sunsetHours : b.sunsetHours,
    isDayHint: frac < 0.5 ? a.isDayHint : b.isDayHint,
    temperature: lerp(a.temperature, b.temperature, frac),
    humidity: lerp(a.humidity, b.humidity, frac),
    weatherCode: frac < 0.5 ? a.weatherCode : b.weatherCode,
    cloudCover: lerp(a.cloudCover, b.cloudCover, frac),
    cloudLow: lerp(a.cloudLow, b.cloudLow, frac),
    cloudMid: lerp(a.cloudMid, b.cloudMid, frac),
    cloudHigh: lerp(a.cloudHigh, b.cloudHigh, frac),
    rain: lerp(a.rain, b.rain, frac),
    showers: lerp(a.showers, b.showers, frac),
    snowfall: lerp(a.snowfall, b.snowfall, frac),
    precipitation: lerp(a.precipitation, b.precipitation, frac),
    windSpeed: lerp(a.windSpeed, b.windSpeed, frac),
    windDirection: lerpAngleDeg(a.windDirection, b.windDirection, frac)
  };
}

function updateTimelapseAvailability() {
  const ready = hourlyForecast.length > 1;
  dom.tlPlayBtn.disabled = !ready;
  dom.tlSlider.disabled = !ready;
  if (!ready) {
    dom.tlLiveBtn.disabled = true;
    dom.tlReadout.textContent = "予報データ待機中";
  } else if (!timelapseState.active) {
    dom.tlLiveBtn.disabled = true;
    const clock = liveSnapshot ? formatHoursToClock(liveSnapshot.localHours) : "--:--";
    dom.tlReadout.textContent = `LIVE (+0.0h · ${clock})`;
  }
}

function syncTimelapseControlsUI() {
  dom.tlPlayBtn.setAttribute("aria-pressed", String(timelapseState.playing));
  dom.tlPlayIcon.textContent = timelapseState.playing ? "⏸" : "▶";
  dom.tlPlayLabel.textContent = timelapseState.playing ? "一時停止" : "24h早送り";
  dom.tlSlider.value = timelapseState.offsetHours.toFixed(1);
  dom.tlLiveBtn.disabled = !timelapseState.active && !simState.active;

  if (!timelapseState.active) {
    const clock = liveSnapshot ? formatHoursToClock(liveSnapshot.localHours) : "--:--";
    dom.tlReadout.textContent = `LIVE (+0.0h · ${clock})`;
  } else {
    const baseHours = liveSnapshot ? liveSnapshot.localHours : 12;
    const totalHours = baseHours + timelapseState.offsetHours;
    const dayPrefix = totalHours >= 24 ? "翌" : "";
    dom.tlReadout.textContent = `+${timelapseState.offsetHours.toFixed(1)}h · ${dayPrefix}${formatHoursToClock(totalHours)}`;
  }
}

function applyTimelapseOffset(offsetHours) {
  if (hourlyForecast.length <= 1) return;

  // シミュレーター中なら解除して実予報タイムラプスへ移行
  if (simState.active) {
    simState.active = false;
    simState.presetId = "live";
    simState.snapshot = null;
    updateSimUIState("live", "live", "実予報タイムラプス表示中");
  }

  timelapseState.offsetHours = clamp(offsetHours, 0, 24);
  timelapseState.active = timelapseState.offsetHours > 0.01 || timelapseState.playing;

  const snap = sampleHourlyAtOffset(timelapseState.offsetHours);
  applyObservationSnapshot(snap, {
    isFallback: false,
    isSimulated: false,
    isTimelapse: timelapseState.active,
    timelapseOffset: timelapseState.offsetHours,
    useWarpLerp: false
  });
  syncTimelapseControlsUI();

  if (timelapseState.active) {
    setStatus("simulated", `24h予報 · +${timelapseState.offsetHours.toFixed(1)}h`);
  } else {
    setStatus("live", "最新データ");
  }
}

function resetTimelapse(restoreLive = true) {
  timelapseState.playing = false;
  timelapseState.active = false;
  timelapseState.offsetHours = 0;

  if (restoreLive) {
    if (simState.active) {
      simState.active = false;
      simState.presetId = "live";
      simState.snapshot = null;
      updateSimUIState("live", "live", "実データを表示中");
    }
    if (liveSnapshot) {
      const isLiveValid = Number.isFinite(liveSnapshot.temperature);
      syncSimulatorSliders(liveSnapshot);
      applyObservationSnapshot(liveSnapshot, {
        isFallback: !isLiveValid,
        isSimulated: false,
        useWarpLerp: true
      });
      setStatus(isLiveValid ? "live" : "offline", isLiveValid ? "最新データ" : "オフライン表示");
    }
  }
  syncTimelapseControlsUI();
}

function initTimelapseControls() {
  dom.tlPlayBtn.addEventListener("click", () => {
    if (hourlyForecast.length <= 1) return;
    if (!timelapseState.playing && timelapseState.offsetHours >= 23.95) {
      timelapseState.offsetHours = 0;
    }
    timelapseState.playing = !timelapseState.playing;
    if (timelapseState.playing) {
      timelapseState.active = true;
      applyTimelapseOffset(timelapseState.offsetHours);
    } else {
      syncTimelapseControlsUI();
    }
  });

  dom.tlSlider.addEventListener("input", () => {
    timelapseState.playing = false;
    applyTimelapseOffset(Number(dom.tlSlider.value));
  });

  dom.tlLiveBtn.addEventListener("click", () => {
    resetTimelapse(true);
  });
}

/* ============================================================================
 * 鑑賞モード（UI全隠し）＆ 空のポストカード保存（スナップショット）
 * ========================================================================== */

function resetTheaterIdleTimer() {
  if (theaterIdleTimer !== null) {
    window.clearTimeout(theaterIdleTimer);
    theaterIdleTimer = null;
  }
  dom.theaterRestore.classList.remove("is-idle");

  if (theaterMode) {
    theaterIdleTimer = window.setTimeout(() => {
      theaterIdleTimer = null;
      if (theaterMode) {
        dom.theaterRestore.classList.add("is-idle");
      }
    }, 2400);
  }
}

function setTheaterMode(enabled) {
  theaterMode = Boolean(enabled);
  document.body.classList.toggle("is-theater-mode", theaterMode);
  dom.theaterToggle.setAttribute("aria-pressed", String(theaterMode));
  resetTheaterIdleTimer();
}

function isEditableElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable === true;
}

function formatSnapshotTimestamp(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}${m}${d}-${hh}${mm}`;
}

function saveSkyPostcard() {
  // WebGL2黒画面バグ防止: 同一ターン内で直前に1フレーム描画してから即合成する
  const reducedMotion = reducedMotionQuery.matches;
  precipRenderer.render(renderEngine, lastElapsedSec, 0, reducedMotion);
  skyRenderer.render(renderEngine, lastElapsedSec, 0);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const outW = Math.min(2560, Math.max(640, Math.round(window.innerWidth * dpr)));
  const outH = Math.min(1600, Math.max(480, Math.round(window.innerHeight * dpr)));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. WebGL2の空・雲を合成
  ctx.drawImage(dom.skyCanvas, 0, 0, outW, outH);
  // 2. Canvas 2Dの雨・雪・光粒を合成
  ctx.drawImage(dom.precipCanvas, 0, 0, outW, outH);

  // 3. 左下に控えめなポストカード印字（明暗どちらの空でも読めるグラデ＋ドロップシャドウ）
  const pad = Math.round(Math.min(outW, outH) * 0.045);
  const vignette = ctx.createLinearGradient(0, outH * 0.62, 0, outH);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(6, 10, 20, 0.42)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, outH * 0.62, outW, outH * 0.38);

  const snap = currentDisplaySnapshot || liveSnapshot;
  const cityLabel = snap ? snap.nameJa : lastTarget.nameJa;
  const coordsLabel = snap
    ? formatCoordinatePair(snap.latitude, snap.longitude)
    : formatCoordinatePair(lastTarget.latitude, lastTarget.longitude);
  const clockLabel = snap ? formatHoursToClock(snap.localHours) : "--:--";
  const tempLabel =
    snap && typeof snap.temperature === "number" && Number.isFinite(snap.temperature)
      ? `${snap.temperature.toFixed(1)}°C`
      : "--.-°C";
  const weatherJa = snap ? getWeatherLabel(snap.weatherCode) : "観測中";

  const baseSize = Math.max(14, Math.round(Math.min(outW, outH) * 0.022));
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.62)";
  ctx.shadowBlur = Math.round(baseSize * 0.7);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;

  ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
  ctx.font = `500 ${Math.round(baseSize * 0.78)}px "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`;
  ctx.fillText("Sora Mood — 空の観測窓", pad, outH - pad);

  ctx.fillStyle = "rgba(255, 255, 255, 0.90)";
  ctx.font = `500 ${Math.round(baseSize * 0.88)}px ui-monospace, Consolas, monospace`;
  ctx.fillText(`${coordsLabel}  ·  ${clockLabel}`, pad, outH - pad - Math.round(baseSize * 1.25));

  ctx.fillStyle = "#ffffff";
  ctx.font = `600 ${Math.round(baseSize * 1.38)}px "Hiragino Sans", "Yu Gothic", sans-serif`;
  ctx.fillText(`${cityLabel}   ${tempLabel} · ${weatherJa}`, pad, outH - pad - Math.round(baseSize * 2.55));
  ctx.restore();

  const filename = `sora-mood-${formatSnapshotTimestamp(new Date())}.png`;
  const triggerDownload = (href, revokeAfter) => {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (revokeAfter) {
      window.setTimeout(() => URL.revokeObjectURL(href), 2000);
    }
  };

  if (typeof canvas.toBlob === "function") {
    canvas.toBlob((blob) => {
      if (!blob) return;
      triggerDownload(URL.createObjectURL(blob), true);
    }, "image/png");
  } else {
    triggerDownload(canvas.toDataURL("image/png"), false);
  }

  dom.snapshotLabel.textContent = "保存しました";
  window.setTimeout(() => {
    dom.snapshotLabel.textContent = "空を保存";
  }, 1600);
}

function initHeaderToolbar() {
  dom.soundToggle.addEventListener("click", async () => {
    const nextEnabled = !soundEngine.enabled;
    const isNowOn = await soundEngine.setEnabled(nextEnabled);
    dom.soundToggle.setAttribute("aria-pressed", String(isNowOn));
    dom.soundIcon.textContent = isNowOn ? "🔊" : "🔇";
    dom.soundLabel.textContent = isNowOn ? "音 ON" : "音 OFF";
  });

  dom.snapshotButton.addEventListener("click", () => {
    saveSkyPostcard();
  });

  dom.theaterToggle.addEventListener("click", () => {
    setTheaterMode(!theaterMode);
  });

  dom.theaterRestore.addEventListener("click", () => {
    setTheaterMode(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" && theaterMode) {
      setTheaterMode(false);
      return;
    }
    if ((event.key === "h" || event.key === "H") && !isEditableElement(document.activeElement)) {
      event.preventDefault();
      setTheaterMode(!theaterMode);
    }
  });

  ["mousemove", "pointerdown", "touchstart"].forEach((evtName) => {
    window.addEventListener(
      evtName,
      () => {
        if (theaterMode) {
          resetTheaterIdleTimer();
        }
      },
      { passive: true }
    );
  });

  document.addEventListener("visibilitychange", () => {
    const hidden = document.hidden;
    soundEngine.setVisibilityHidden(hidden);
    if (hidden && timelapseState.playing) {
      timelapseState.playing = false;
      syncTimelapseControlsUI();
    }
  });
}

/* ============================================================================
 * 観測シミュレーター（プリセット ＋ リアルタイムスライダー）
 * ========================================================================== */

function activateSimPreset(presetId) {
  dom.fallbackBanner.hidden = true;
  if (timelapseState.active || timelapseState.playing) {
    resetTimelapse(false);
  }

  if (presetId === "live") {
    simState.active = false;
    simState.presetId = "live";
    simState.snapshot = null;
    updateSimUIState("live", "live", "実データを表示中");

    if (liveSnapshot) {
      const isLiveValid = Number.isFinite(liveSnapshot.temperature);
      syncSimulatorSliders(liveSnapshot);
      applyObservationSnapshot(liveSnapshot, { isFallback: !isLiveValid, isSimulated: false });
      setStatus(isLiveValid ? "live" : "offline", isLiveValid ? "最新データ" : "オフライン表示");
    } else {
      observeLocation(lastTarget);
    }
    return;
  }

  const preset = SIM_PRESETS[presetId];
  if (!preset) return;

  const snapshot = {
    ...preset,
    latitude: lastTarget.latitude,
    longitude: lastTarget.longitude
  };

  simState.active = true;
  simState.presetId = presetId;
  simState.snapshot = snapshot;

  updateSimUIState("sim", presetId, `プリセット: ${preset.label}`);
  syncTimelapseControlsUI();
  syncSimulatorSliders(snapshot);
  applyObservationSnapshot(snapshot, {
    isFallback: false,
    isSimulated: true,
    simPresetLabel: preset.label
  });
  setStatus("simulated", `シミュレーター · ${preset.label}`);
}

function handleSimSliderInput() {
  dom.fallbackBanner.hidden = true;
  if (timelapseState.active || timelapseState.playing) {
    resetTimelapse(false);
  }

  const hours = Number(dom.simTime.value);
  const cloud = Number(dom.simCloud.value);
  const rain = Number(dom.simRain.value);
  const snow = Number(dom.simSnow.value);

  dom.simTimeOut.textContent = formatHoursToClock(hours);
  dom.simCloudOut.textContent = `${Math.round(cloud)}%`;
  dom.simRainOut.textContent = `${rain.toFixed(1)} mm/h`;
  dom.simSnowOut.textContent = `${snow.toFixed(1)} cm/h`;

  const base = simState.snapshot || liveSnapshot || SIM_PRESETS["clear-day"];

  // スライダー値から自然な3層雲量とWMOコードを推定
  const cloudLow = clamp(cloud * 0.92 + (rain > 2 || snow > 0.5 ? 25 : 0), 0, 100);
  const cloudMid = clamp(cloud * 0.78, 0, 100);
  const cloudHigh = clamp(cloud * 0.55 + (cloud < 30 ? cloud * 0.5 : 15), 0, 100);

  let weatherCode = 0;
  if (rain >= 12) {
    weatherCode = 95;
  } else if (rain >= 5) {
    weatherCode = 65;
  } else if (rain > 0) {
    weatherCode = 61;
  } else if (snow >= 2.5) {
    weatherCode = 75;
  } else if (snow > 0) {
    weatherCode = 73;
  } else if (cloud >= 80) {
    weatherCode = 3;
  } else if (cloud >= 35) {
    weatherCode = 2;
  } else if (cloud >= 12) {
    weatherCode = 1;
  } else {
    weatherCode = 0;
  }

  const windBoost = Math.max(base.windSpeed || 12, rain * 2.1 + snow * 7.5 + 8);

  const snapshot = {
    nameJa: "シミュレーター（カスタム調整）",
    nameEn: "SIM · CUSTOM",
    latitude: lastTarget.latitude,
    longitude: lastTarget.longitude,
    localHours: hours,
    sunriseHours: 6.0,
    sunsetHours: 18.0,
    temperature: snow > 0 ? Math.min(base.temperature || -2, -1.5) : Number.isFinite(base.temperature) ? base.temperature : 18.5,
    humidity: clamp(45 + cloud * 0.35 + (rain > 0 || snow > 0 ? 20 : 0), 30, 98),
    weatherCode,
    cloudCover: cloud,
    cloudLow,
    cloudMid,
    cloudHigh,
    rain,
    showers: 0,
    snowfall: snow,
    precipitation: rain + snow,
    windSpeed: windBoost,
    windDirection: base.windDirection || 250
  };

  simState.active = true;
  simState.presetId = "custom";
  simState.snapshot = snapshot;

  updateSimUIState("sim", "custom", "スライダーで手動調整中");
  syncTimelapseControlsUI();
  applyObservationSnapshot(snapshot, {
    isFallback: false,
    isSimulated: true,
    simPresetLabel: "カスタム"
  });
  setStatus("simulated", "シミュレーター");
}

/* ============================================================================
 * UIイベント初期化 ＋ 60fps メインアニメーションループ
 * ========================================================================== */

function initPresetButtons() {
  const fragment = document.createDocumentFragment();

  CITY_PRESETS.forEach((city) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preset-button";
    button.dataset.cityId = city.id;
    button.setAttribute("aria-pressed", "false");
    button.title = `${city.nameJa}（${city.hint}）`;
    button.textContent = city.nameJa;

    button.addEventListener("click", () => {
      observeLocation({
        id: city.id,
        nameJa: city.nameJa,
        nameEn: city.nameEn,
        latitude: city.latitude,
        longitude: city.longitude,
        source: "preset"
      });
    });

    fragment.appendChild(button);
  });

  dom.presetList.replaceChildren(fragment);
}

function handleCoordinateSubmit(event) {
  event.preventDefault();

  const rawLat = dom.latInput.value.trim();
  const rawLon = dom.lonInput.value.trim();

  if (rawLat === "" || rawLon === "") {
    showFormMessage("緯度と経度の両方を入力してください。");
    return;
  }

  const latitude = Number(rawLat);
  const longitude = Number(rawLon);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    showFormMessage("緯度・経度は半角数値で入力してください。");
    return;
  }

  if (latitude < -90 || latitude > 90) {
    showFormMessage("緯度は -90 から 90 の範囲で入力してください。");
    return;
  }

  if (longitude < -180 || longitude > 180) {
    showFormMessage("経度は -180 から 180 の範囲で入力してください。");
    return;
  }

  observeLocation({
    id: "custom",
    nameJa: "指定座標",
    nameEn: "CUSTOM POINT",
    latitude,
    longitude,
    source: "custom"
  });
}

function handleGeolocationClick() {
  showFormMessage("");

  if (!("geolocation" in navigator)) {
    showFormMessage("このブラウザは現在地取得（Geolocation API）に対応していません。都市プリセットまたは緯度・経度をご利用ください。");
    return;
  }

  const prevState = dom.statusBadge.dataset.state || "live";
  const prevLabel = dom.statusText.textContent || "最新データ";
  setStatus("loading", "現在地を取得中…");

  navigator.geolocation.getCurrentPosition(
    (position) => {
      observeLocation({
        id: "geolocation",
        nameJa: "現在地",
        nameEn: "CURRENT LOCATION",
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        source: "geolocation"
      });
    },
    (geoError) => {
      let message = "現在地を取得できませんでした。都市プリセットまたは緯度・経度入力をご利用ください。";
      if (geoError && geoError.code === geoError.PERMISSION_DENIED) {
        message = "位置情報の利用が許可されませんでした。都市プリセットや緯度・経度から空を観測できます。";
      } else if (geoError && geoError.code === geoError.TIMEOUT) {
        message = "現在地の取得がタイムアウトしました。もう一度お試しいただくか、都市を選択してください。";
      }
      showFormMessage(message);
      setStatus(prevState, prevLabel);
    },
    {
      enableHighAccuracy: false,
      timeout: 8000,
      maximumAge: 300000
    }
  );
}

function initSimulatorControls() {
  dom.simToggle.addEventListener("click", () => {
    const willOpen = dom.simPanel.hidden;
    dom.simPanel.hidden = !willOpen;
    dom.simToggle.setAttribute("aria-expanded", String(willOpen));
    if (willOpen && window.innerWidth <= 640 && mapController && mapController.isOpen) {
      mapController.setOpen(false);
    }
  });

  const presetButtons = dom.simPresets.querySelectorAll(".sim-preset-btn");
  presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activateSimPreset(btn.dataset.preset);
    });
  });

  [dom.simTime, dom.simCloud, dom.simRain, dom.simSnow].forEach((slider) => {
    slider.addEventListener("input", handleSimSliderInput);
  });
}

function startRenderLoop() {
  let prevMs = performance.now();
  const startMs = prevMs;

  function frame(nowMs) {
    const dtSec = Math.min((nowMs - prevMs) / 1000, 0.05);
    prevMs = nowMs;
    const elapsedSec = (nowMs - startMs) / 1000;
    lastElapsedSec = elapsedSec;
    const reducedMotion = reducedMotionQuery.matches;

    // 24hタイムラプス再生の進行（1.5時間/秒、+24h到達で自動停止）
    if (timelapseState.playing && hourlyForecast.length > 1) {
      const nextOffset = timelapseState.offsetHours + dtSec * timelapseState.speedHoursPerSec;
      if (nextOffset >= 24) {
        timelapseState.playing = false;
        applyTimelapseOffset(24);
      } else {
        timelapseState.offsetHours = nextOffset;
        if (nowMs - timelapseState.lastUiSyncMs >= 55) {
          timelapseState.lastUiSyncMs = nowMs;
          applyTimelapseOffset(nextOffset);
        }
      }
    }

    // 都市ワープ時は1.2秒の滑らかなイージング補間、通常操作時は指数補間
    if (warpTransition.active && warpTransition.from && !reducedMotion) {
      const progress = clamp((nowMs - warpTransition.startMs) / warpTransition.durationMs, 0, 1);
      const eased = easeInOutCubic(progress);
      const from = warpTransition.from;

      for (let i = 0; i < 3; i++) {
        renderEngine.sunDir[i] = lerp(from.sunDir[i], targetEngine.sunDir[i], eased);
        renderEngine.moonDir[i] = lerp(from.moonDir[i], targetEngine.moonDir[i], eased);
      }
      // 補間後の太陽方向ベクトルを再正規化
      const sLen = Math.hypot(renderEngine.sunDir[0], renderEngine.sunDir[1], renderEngine.sunDir[2]) || 1;
      renderEngine.sunDir[0] /= sLen;
      renderEngine.sunDir[1] /= sLen;
      renderEngine.sunDir[2] /= sLen;

      renderEngine.cloudCover = lerp(from.cloudCover, targetEngine.cloudCover, eased);
      renderEngine.cloudLow = lerp(from.cloudLow, targetEngine.cloudLow, eased);
      renderEngine.cloudMid = lerp(from.cloudMid, targetEngine.cloudMid, eased);
      renderEngine.cloudHigh = lerp(from.cloudHigh, targetEngine.cloudHigh, eased);
      renderEngine.windVecX = lerp(from.windVecX, targetEngine.windVecX, eased);
      renderEngine.windVecY = lerp(from.windVecY, targetEngine.windVecY, eased);
      renderEngine.windSpeed = lerp(from.windSpeed, targetEngine.windSpeed, eased);
      renderEngine.precipDarkness = lerp(from.precipDarkness, targetEngine.precipDarkness, eased);
      renderEngine.stormFactor = lerp(from.stormFactor, targetEngine.stormFactor, eased);
      renderEngine.effectiveRainMm = lerp(from.effectiveRainMm, targetEngine.effectiveRainMm, eased);
      renderEngine.effectiveSnowCm = lerp(from.effectiveSnowCm, targetEngine.effectiveSnowCm, eased);

      if (progress >= 1) {
        warpTransition.active = false;
      }
    } else {
      const smoothRate = simState.presetId === "custom" || timelapseState.active ? 14 : 4.2;
      const alpha = reducedMotion ? 1 : 1 - Math.exp(-smoothRate * dtSec);

      for (let i = 0; i < 3; i++) {
        renderEngine.sunDir[i] = lerp(renderEngine.sunDir[i], targetEngine.sunDir[i], alpha);
        renderEngine.moonDir[i] = lerp(renderEngine.moonDir[i], targetEngine.moonDir[i], alpha);
      }
      renderEngine.cloudCover = lerp(renderEngine.cloudCover, targetEngine.cloudCover, alpha);
      renderEngine.cloudLow = lerp(renderEngine.cloudLow, targetEngine.cloudLow, alpha);
      renderEngine.cloudMid = lerp(renderEngine.cloudMid, targetEngine.cloudMid, alpha);
      renderEngine.cloudHigh = lerp(renderEngine.cloudHigh, targetEngine.cloudHigh, alpha);
      renderEngine.windVecX = lerp(renderEngine.windVecX, targetEngine.windVecX, alpha);
      renderEngine.windVecY = lerp(renderEngine.windVecY, targetEngine.windVecY, alpha);
      renderEngine.windSpeed = lerp(renderEngine.windSpeed, targetEngine.windSpeed, alpha);
      renderEngine.precipDarkness = lerp(renderEngine.precipDarkness, targetEngine.precipDarkness, alpha);
      renderEngine.stormFactor = lerp(renderEngine.stormFactor, targetEngine.stormFactor, alpha);
      renderEngine.effectiveRainMm = lerp(renderEngine.effectiveRainMm, targetEngine.effectiveRainMm, alpha);
      renderEngine.effectiveSnowCm = lerp(renderEngine.effectiveSnowCm, targetEngine.effectiveSnowCm, alpha);
    }

    renderEngine.windFlowRad = targetEngine.windFlowRad;
    renderEngine.rainActive = targetEngine.rainActive;
    renderEngine.snowActive = targetEngine.snowActive;
    renderEngine.hasThunder = targetEngine.hasThunder;

    // 降水・雷・光粒を描画し、雷フラッシュ強度を空シェーダーへ渡す
    const lightningFlash = precipRenderer.render(renderEngine, elapsedSec, dtSec, reducedMotion);
    renderEngine.lightning = lightningFlash;

    // 空・太陽・3層FBM雲を描画
    skyRenderer.render(renderEngine, elapsedSec, reducedMotion ? dtSec * 0.1 : dtSec);

    window.requestAnimationFrame(frame);
  }

  window.requestAnimationFrame(frame);
}

function init() {
  initPresetButtons();
  initHeaderToolbar();
  initTimelapseControls();
  initSimulatorControls();
  mapController = new ObservationMapController();

  dom.coordForm.addEventListener("submit", handleCoordinateSubmit);
  dom.geoButton.addEventListener("click", handleGeolocationClick);
  dom.retryButton.addEventListener("click", () => {
    observeLocation(lastTarget);
  });

  window.addEventListener("resize", () => {
    skyRenderer.resize();
    precipRenderer.resize();
    if (mapController) {
      mapController.refreshSize();
    }
  });

  startRenderLoop();

  // 初期表示: デフォルト都市（東京）を観測
  observeLocation(lastTarget);
}

init();
