#!/usr/bin/env node
/**
 * Codex Astralis — Database Builder (Phase 1+)
 *
 * Fetches the HYG Star Database (CC BY-SA 4.0) and enriches stars with
 * Japanese labels and Japanese Wikipedia article titles via Wikidata SPARQL.
 *
 * Usage:
 *   node scripts/build_db.mjs
 *   node scripts/build_db.mjs --refresh   # Ignore local temp cache
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const OUTPUT_BASE_PATH = path.join(DATA_DIR, "stars_base.json");
const TRADITIONS_MASTER_PATH = path.join(DATA_DIR, "traditions_master.json");
const CACHE_DIR = path.join(os.tmpdir(), "codex-astralis-cache");

// Verified Japanese Wikipedia article overrides for bright multi-star systems
// where Wikidata splits HIP codes across components and system items.
const VERIFIED_JA_OVERRIDES = {
  "hip-21421": { label: "アルデバラン", wikiQuery: "アルデバラン" },
  "hip-71683": { label: "リギル・ケンタウルス", wikiQuery: "ケンタウルス座アルファ星" },
  "hip-71681": { label: "トリマン", wikiQuery: "ケンタウルス座アルファ星" }
};

const USER_AGENT =
  "CodexAstralisDBBuilder/1.0 (https://gggggura-dot.github.io/codex-astralis/; static educational astronomy viewer)";

const HYG_CANDIDATE_URLS = [
  "https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv",
  "https://raw.githubusercontent.com/astronexus/HYG-Database/master/hygdata_v3.csv",
  "https://codeberg.org/astronexus/hyg/raw/branch/main/data/hyg/CURRENT/hyg_v42.csv.gz"
];

const WIKIDATA_SPARQL_ENDPOINT = "https://query.wikidata.org/sparql";
const MAG_THRESHOLD = 4.5;
const WIKIDATA_BATCH_SIZE = 150;
const WIKIDATA_DELAY_MS = 1000;

const SOLAR_SYSTEM_RECORDS = [
  {
    id: "sun",
    properName: "Sun",
    label: "太陽",
    wikiQuery: "太陽",
    constellation: null,
    ra: null,
    dec: null,
    mag: -26.74,
    spect: "G2V",
    traditionKeys: []
  },
  {
    id: "moon",
    properName: "Moon",
    label: "月",
    wikiQuery: "月",
    constellation: null,
    ra: null,
    dec: null,
    mag: null,
    spect: null,
    traditionKeys: []
  },
  {
    id: "mercury",
    properName: "Mercury",
    label: "水星",
    wikiQuery: "水星",
    constellation: null,
    ra: null,
    dec: null,
    mag: null,
    spect: null,
    traditionKeys: []
  },
  {
    id: "venus",
    properName: "Venus",
    label: "金星",
    wikiQuery: "金星",
    constellation: null,
    ra: null,
    dec: null,
    mag: null,
    spect: null,
    traditionKeys: []
  },
  {
    id: "mars",
    properName: "Mars",
    label: "火星",
    wikiQuery: "火星",
    constellation: null,
    ra: null,
    dec: null,
    mag: null,
    spect: null,
    traditionKeys: []
  },
  {
    id: "jupiter",
    properName: "Jupiter",
    label: "木星",
    wikiQuery: "木星",
    constellation: null,
    ra: null,
    dec: null,
    mag: null,
    spect: null,
    traditionKeys: []
  },
  {
    id: "saturn",
    properName: "Saturn",
    label: "土星",
    wikiQuery: "土星",
    constellation: null,
    ra: null,
    dec: null,
    mag: null,
    spect: null,
    traditionKeys: []
  }
];

const REFRESH_CACHE = process.argv.includes("--refresh");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function round(num, digits) {
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

/**
 * Lightweight RFC-4180 CSV line parser.
 */
function parseCsvLine(line) {
  const result = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      result.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  result.push(field);
  return result;
}

async function fetchHygCsv() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, "hyg_catalog.csv");

  if (!REFRESH_CACHE && fs.existsSync(cachePath)) {
    console.log(`[HYG] Using cached catalog: ${cachePath}`);
    return fs.readFileSync(cachePath, "utf8");
  }

  let lastError = null;
  for (const url of HYG_CANDIDATE_URLS) {
    try {
      console.log(`[HYG] Downloading: ${url}`);
      const res = await fetch(url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/csv,application/octet-stream,*/*"
        }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const arrayBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      const csvText = url.endsWith(".gz")
        ? zlib.gunzipSync(buf).toString("utf8")
        : buf.toString("utf8");

      if (!csvText.includes("hip,") && !csvText.includes('"hip",')) {
        throw new Error("Downloaded payload does not look like HYG CSV");
      }

      fs.writeFileSync(cachePath, csvText, "utf8");
      console.log(`[HYG] Downloaded and cached (${(csvText.length / 1024 / 1024).toFixed(2)} MB)`);
      return csvText;
    } catch (err) {
      lastError = err;
      console.warn(`[HYG] Candidate failed (${url}): ${err.message}`);
    }
  }

  throw new Error(`All HYG download candidates failed. Last error: ${lastError?.message}`);
}

function extractFilteredStars(csvText) {
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) {
    throw new Error("HYG CSV appears empty");
  }

  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (name) => header.indexOf(name);

  const idxId = col("id");
  const idxHip = col("hip");
  const idxHd = col("hd");
  const idxHr = col("hr");
  const idxBf = col("bf");
  const idxProper = col("proper");
  const idxRa = col("ra");
  const idxDec = col("dec");
  const idxMag = col("mag");
  const idxSpect = col("spect");
  const idxCon = col("con");
  const idxComp = col("comp");

  if (idxRa < 0 || idxDec < 0 || idxMag < 0) {
    throw new Error(`Required columns missing in HYG header: ${header.join(", ")}`);
  }

  const byId = new Map();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    const cols = parseCsvLine(line);
    const hygId = idxId >= 0 ? cols[idxId]?.trim() : String(i);
    const proper = idxProper >= 0 ? cols[idxProper]?.trim() : "";
    const magStr = cols[idxMag]?.trim();
    const mag = magStr !== "" ? Number(magStr) : NaN;

    if (!Number.isFinite(mag)) continue;

    // Exclude the Sun (handled in SOLAR_SYSTEM_RECORDS)
    if (proper === "Sol" || hygId === "0" || mag < -20) continue;

    // Filter: mag <= 4.5 OR has proper name
    if (mag > MAG_THRESHOLD && !proper) continue;

    const ra = Number(cols[idxRa]);
    const dec = Number(cols[idxDec]);
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) continue;

    const hip = idxHip >= 0 ? cols[idxHip]?.trim() : "";
    const hd = idxHd >= 0 ? cols[idxHd]?.trim() : "";
    const hr = idxHr >= 0 ? cols[idxHr]?.trim() : "";
    const bf = idxBf >= 0 ? cols[idxBf]?.trim() : "";
    const spect = idxSpect >= 0 ? cols[idxSpect]?.trim() : "";
    const con = idxCon >= 0 ? cols[idxCon]?.trim() : "";
    const comp = idxComp >= 0 ? cols[idxComp]?.trim() : "";

    // Skip unnamed secondary companion rows that lack HIP/HD/HR identifiers
    if (!hip && !hd && !hr && !proper && comp && comp !== "1") continue;

    let id;
    if (hip) {
      id = `hip-${hip}`;
    } else if (hd) {
      id = `hd-${hd}`;
    } else if (hr) {
      id = `hr-${hr}`;
    } else {
      id = `hyg-${hygId}`;
    }

    const record = {
      id,
      _hip: hip || null,
      _hd: hd || null,
      _bf: bf || null,
      properName: proper || null,
      label: proper || bf || (hip ? `HIP ${hip}` : hd ? `HD ${hd}` : `HYG ${hygId}`),
      wikiQuery: null,
      constellation: con || null,
      ra: round(ra, 4),
      dec: round(dec, 4),
      mag: round(mag, 2),
      spect: spect || null,
      traditionKeys: []
    };

    // Deduplicate if multiple components share the same HIP/HD ID:
    // prefer entry with properName, then brighter magnitude.
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, record);
    } else {
      const replace =
        (!existing.properName && record.properName) ||
        (Boolean(existing.properName) === Boolean(record.properName) && record.mag < existing.mag);
      if (replace) {
        byId.set(id, record);
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.mag - b.mag);
}

function pickPreferredWiki(jaWiki, jaLabel, parentJaWiki, parentJaLabel) {
  // If direct wiki is a component subpage (e.g. "シリウスA") and parent has main article ("シリウス"), prefer parent
  const directLooksLikeComponent =
    Boolean(jaWiki && parentJaWiki && /[A-Z]$/.test(jaWiki) && !/[A-Z]$/.test(parentJaWiki));
  if (directLooksLikeComponent) {
    return {
      jaWiki: parentJaWiki,
      jaLabel: parentJaLabel || parentJaWiki.replace(/\s*\([^)]+\)\s*$/, "")
    };
  }
  const resolvedWiki = jaWiki || parentJaWiki || null;
  const resolvedLabel =
    jaLabel ||
    parentJaLabel ||
    (resolvedWiki ? resolvedWiki.replace(/\s*\([^)]+\)\s*$/, "") : null);
  return { jaWiki: resolvedWiki, jaLabel: resolvedLabel };
}

async function queryWikidataBatch(codes) {
  const valuesClause = codes.map((c) => `"${c.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(" ");
  const sparql = `
SELECT ?code ?jaLabel ?jaWiki ?parentJaLabel ?parentJaWiki WHERE {
  VALUES ?code { ${valuesClause} }
  ?item wdt:P528 ?code .
  OPTIONAL {
    ?article schema:about ?item ;
             schema:isPartOf <https://ja.wikipedia.org/> ;
             schema:name ?jaWiki .
  }
  OPTIONAL {
    ?item rdfs:label ?jaLabel .
    FILTER(LANG(?jaLabel) = "ja")
  }
  OPTIONAL {
    ?item wdt:P361 ?parent .
    ?parentArticle schema:about ?parent ;
                   schema:isPartOf <https://ja.wikipedia.org/> ;
                   schema:name ?parentJaWiki .
    OPTIONAL {
      ?parent rdfs:label ?parentJaLabel .
      FILTER(LANG(?parentJaLabel) = "ja")
    }
  }
}
`.trim();

  const url = `${WIKIDATA_SPARQL_ENDPOINT}?query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/sparql-results+json"
    }
  });

  if (!res.ok) {
    throw new Error(`Wikidata SPARQL HTTP ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  const map = new Map();

  for (const binding of json?.results?.bindings ?? []) {
    const code = binding.code?.value;
    if (!code) continue;
    const picked = pickPreferredWiki(
      binding.jaWiki?.value || null,
      binding.jaLabel?.value || null,
      binding.parentJaWiki?.value || null,
      binding.parentJaLabel?.value || null
    );
    if (!picked.jaLabel && !picked.jaWiki) continue;

    const prev = map.get(code);
    const preferNew =
      !prev ||
      (!prev.jaWiki && picked.jaWiki) ||
      (prev.jaWiki && picked.jaWiki && /[A-Z]$/.test(prev.jaWiki) && !/[A-Z]$/.test(picked.jaWiki)) ||
      (!prev.jaLabel && picked.jaLabel);
    if (preferNew) {
      map.set(code, {
        jaLabel: picked.jaLabel || prev?.jaLabel || null,
        jaWiki: picked.jaWiki || prev?.jaWiki || null
      });
    }
  }

  return map;
}

async function queryWikidataByProperNames(names) {
  const valuesClause = names
    .map((n) => `"${n.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"@en`)
    .join(" ");
  const sparql = `
SELECT ?enName ?jaLabel ?jaWiki WHERE {
  VALUES ?enName { ${valuesClause} }
  ?item rdfs:label ?enName ;
        wdt:P59 ?con .
  ?article schema:about ?item ;
           schema:isPartOf <https://ja.wikipedia.org/> ;
           schema:name ?jaWiki .
  OPTIONAL {
    ?item rdfs:label ?jaLabel .
    FILTER(LANG(?jaLabel) = "ja")
  }
}
`.trim();

  const url = `${WIKIDATA_SPARQL_ENDPOINT}?query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/sparql-results+json"
    }
  });

  if (!res.ok) {
    throw new Error(`Wikidata properName SPARQL HTTP ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  const map = new Map();

  for (const binding of json?.results?.bindings ?? []) {
    const enName = binding.enName?.value;
    if (!enName) continue;
    const jaWiki = binding.jaWiki?.value || null;
    const jaLabel = binding.jaLabel?.value || (jaWiki ? jaWiki.replace(/\s*\([^)]+\)\s*$/, "") : null);
    if (!jaWiki) continue;
    if (!map.has(enName)) {
      map.set(enName, { jaLabel, jaWiki });
    }
  }

  return map;
}

async function enrichWithWikidata(stars) {
  const cachePath = path.join(CACHE_DIR, "wikidata_ja_cache.json");
  let cache = {};
  if (!REFRESH_CACHE && fs.existsSync(cachePath)) {
    try {
      cache = JSON.parse(fs.readFileSync(cachePath, "utf8"));
      console.log(`[Wikidata] Loaded cache with ${Object.keys(cache).length} catalog entries`);
    } catch {
      cache = {};
    }
  }

  const hipCodesNeeded = [];
  for (const star of stars) {
    if (star._hip) {
      const code = `HIP ${star._hip}`;
      if (!(code in cache)) {
        hipCodesNeeded.push(code);
      }
    }
  }

  const uniqueHipCodes = Array.from(new Set(hipCodesNeeded));
  if (uniqueHipCodes.length > 0) {
    const totalBatches = Math.ceil(uniqueHipCodes.length / WIKIDATA_BATCH_SIZE);
    console.log(`[Wikidata] Querying ${uniqueHipCodes.length} HIP codes in ${totalBatches} batches...`);

    for (let i = 0; i < uniqueHipCodes.length; i += WIKIDATA_BATCH_SIZE) {
      const batchIndex = Math.floor(i / WIKIDATA_BATCH_SIZE) + 1;
      const batch = uniqueHipCodes.slice(i, i + WIKIDATA_BATCH_SIZE);
      try {
        const resultMap = await queryWikidataBatch(batch);
        for (const code of batch) {
          cache[code] = resultMap.get(code) || null;
        }
        console.log(
          `[Wikidata] HIP batch ${batchIndex}/${totalBatches}: matched ${resultMap.size}/${batch.length}`
        );
      } catch (err) {
        console.warn(`[Wikidata] HIP batch ${batchIndex}/${totalBatches} failed: ${err.message}`);
      }
      if (i + WIKIDATA_BATCH_SIZE < uniqueHipCodes.length) {
        await sleep(WIKIDATA_DELAY_MS);
      }
    }
  }

  // Secondary pass: HD codes for stars that still have no jaWiki/jaLabel
  const hdCodesNeeded = [];
  for (const star of stars) {
    const hipHit = star._hip ? cache[`HIP ${star._hip}`] : null;
    if (!hipHit?.jaWiki && star._hd) {
      const code = `HD ${star._hd}`;
      if (!(code in cache)) {
        hdCodesNeeded.push(code);
      }
    }
  }

  const uniqueHdCodes = Array.from(new Set(hdCodesNeeded));
  if (uniqueHdCodes.length > 0) {
    const totalBatches = Math.ceil(uniqueHdCodes.length / WIKIDATA_BATCH_SIZE);
    console.log(`[Wikidata] Querying ${uniqueHdCodes.length} fallback HD codes in ${totalBatches} batches...`);

    for (let i = 0; i < uniqueHdCodes.length; i += WIKIDATA_BATCH_SIZE) {
      const batchIndex = Math.floor(i / WIKIDATA_BATCH_SIZE) + 1;
      const batch = uniqueHdCodes.slice(i, i + WIKIDATA_BATCH_SIZE);
      try {
        const resultMap = await queryWikidataBatch(batch);
        for (const code of batch) {
          cache[code] = resultMap.get(code) || null;
        }
        console.log(
          `[Wikidata] HD batch ${batchIndex}/${totalBatches}: matched ${resultMap.size}/${batch.length}`
        );
      } catch (err) {
        console.warn(`[Wikidata] HD batch ${batchIndex}/${totalBatches} failed: ${err.message}`);
      }
      if (i + WIKIDATA_BATCH_SIZE < uniqueHdCodes.length) {
        await sleep(WIKIDATA_DELAY_MS);
      }
    }
  }

  // Tertiary pass: properName lookup for named stars missing jaWiki or stuck on a component page
  const properNamesNeeded = [];
  for (const star of stars) {
    if (!star.properName) continue;
    const hipHit = star._hip ? cache[`HIP ${star._hip}`] : null;
    const hdHit = star._hd ? cache[`HD ${star._hd}`] : null;
    const existingWiki = hipHit?.jaWiki || hdHit?.jaWiki || null;
    const needsLookup = !existingWiki || /[A-Z]$/.test(existingWiki);
    const key = `PROPER_V2:${star.properName}`;
    if (needsLookup && !(key in cache)) {
      properNamesNeeded.push(star.properName);
    }
  }

  const uniqueProperNames = Array.from(new Set(properNamesNeeded));
  if (uniqueProperNames.length > 0) {
    const totalBatches = Math.ceil(uniqueProperNames.length / WIKIDATA_BATCH_SIZE);
    console.log(
      `[Wikidata] Querying ${uniqueProperNames.length} proper names in ${totalBatches} batches...`
    );

    for (let i = 0; i < uniqueProperNames.length; i += WIKIDATA_BATCH_SIZE) {
      const batchIndex = Math.floor(i / WIKIDATA_BATCH_SIZE) + 1;
      const batch = uniqueProperNames.slice(i, i + WIKIDATA_BATCH_SIZE);
      try {
        const resultMap = await queryWikidataByProperNames(batch);
        for (const name of batch) {
          cache[`PROPER_V2:${name}`] = resultMap.get(name) || null;
        }
        console.log(
          `[Wikidata] ProperName batch ${batchIndex}/${totalBatches}: matched ${resultMap.size}/${batch.length}`
        );
      } catch (err) {
        console.warn(`[Wikidata] ProperName batch ${batchIndex}/${totalBatches} failed: ${err.message}`);
      }
      if (i + WIKIDATA_BATCH_SIZE < uniqueProperNames.length) {
        await sleep(WIKIDATA_DELAY_MS);
      }
    }
  }

  fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2), "utf8");

  let jaLabelCount = 0;
  let jaWikiCount = 0;

  for (const star of stars) {
    const hipInfo = star._hip ? cache[`HIP ${star._hip}`] : null;
    const hdInfo = star._hd ? cache[`HD ${star._hd}`] : null;
    const properInfo = star.properName ? cache[`PROPER_V2:${star.properName}`] : null;

    let jaWiki = hipInfo?.jaWiki || hdInfo?.jaWiki || null;
    let jaLabel = hipInfo?.jaLabel || hdInfo?.jaLabel || null;

    if (properInfo?.jaWiki && (!jaWiki || /[A-Z]$/.test(jaWiki))) {
      jaWiki = properInfo.jaWiki;
      jaLabel = properInfo.jaLabel || jaLabel;
    }

    if (jaWiki) {
      star.wikiQuery = jaWiki;
      jaWikiCount++;
    }

    if (jaLabel) {
      star.label = jaLabel;
      jaLabelCount++;
    } else if (jaWiki) {
      star.label = jaWiki.replace(/\s*\([^)]+\)\s*$/, "");
      jaLabelCount++;
    }
  }

  console.log(
    `[Wikidata] Enriched ${stars.length} stars: jaLabel=${jaLabelCount}, jaWiki=${jaWikiCount}`
  );
}

function loadTraditionsMaster() {
  if (!fs.existsSync(TRADITIONS_MASTER_PATH)) {
    console.warn(`[Traditions] ${TRADITIONS_MASTER_PATH} not found; skipping auto-mapping.`);
    return null;
  }
  return JSON.parse(fs.readFileSync(TRADITIONS_MASTER_PATH, "utf8"));
}

function buildTraditionMapper(master) {
  if (!master) {
    return () => [];
  }

  const constellationMap = new Map();
  const zodiacByCon = new Map();
  const mansions = [];
  const planetKeys = new Set();

  for (const [key, entry] of Object.entries(master)) {
    if (entry.category === "constellation") {
      const code = key.replace(/^constellation:/, "");
      constellationMap.set(code, key);
      if (Array.isArray(entry.iauSubConstellations)) {
        for (const sub of entry.iauSubConstellations) {
          constellationMap.set(sub, key);
        }
      }
    } else if (entry.category === "zodiac" && entry.constellation) {
      zodiacByCon.set(entry.constellation, key);
    } else if (
      entry.category === "mansion" &&
      typeof entry.raMin === "number" &&
      typeof entry.raMax === "number"
    ) {
      mansions.push({ key, raMin: entry.raMin, raMax: entry.raMax });
    } else if (entry.category === "planet") {
      planetKeys.add(key);
    }
  }

  return function mapRecordTraditions(record) {
    const keys = [];

    // 1. Classical planet key (for Solar System fixed records)
    const planetKey = `planet:${record.id}`;
    if (planetKeys.has(planetKey)) {
      keys.push(planetKey);
    }

    // 2. Ptolemy 48 constellation key (including Argo Navis sub-constellations)
    if (record.constellation && constellationMap.has(record.constellation)) {
      keys.push(constellationMap.get(record.constellation));
    }

    // 3. Zodiac sign key (for stars in the 12 zodiacal constellations)
    if (record.constellation && zodiacByCon.has(record.constellation)) {
      keys.push(zodiacByCon.get(record.constellation));
    }

    // 4. Chinese 28 Mansions key (from J2000 Right Ascension)
    if (typeof record.ra === "number" && Number.isFinite(record.ra)) {
      const raNorm = ((record.ra % 24) + 24) % 24;
      for (const m of mansions) {
        const match =
          m.raMin <= m.raMax
            ? raNorm >= m.raMin && raNorm < m.raMax
            : raNorm >= m.raMin || raNorm < m.raMax;
        if (match) {
          keys.push(m.key);
          break;
        }
      }
    }

    return keys;
  };
}

function stripInternalFields(star, mapTraditions) {
  const override = VERIFIED_JA_OVERRIDES[star.id];
  const record = {
    id: star.id,
    properName: star.properName,
    label: override?.label || star.label,
    wikiQuery: override?.wikiQuery || star.wikiQuery,
    constellation: star.constellation,
    ra: star.ra,
    dec: star.dec,
    mag: star.mag,
    spect: star.spect,
    traditionKeys: []
  };
  record.traditionKeys = mapTraditions(record);
  return record;
}

async function main() {
  const csvText = await fetchHygCsv();
  const stars = extractFilteredStars(csvText);
  console.log(
    `[HYG] Extracted ${stars.length} stars (mag <= ${MAG_THRESHOLD} or properName present)`
  );

  await enrichWithWikidata(stars);

  const traditionsMaster = loadTraditionsMaster();
  const mapTraditions = buildTraditionMapper(traditionsMaster);

  const solarRecords = SOLAR_SYSTEM_RECORDS.map((r) => ({
    ...r,
    traditionKeys: mapTraditions(r)
  }));
  const starRecords = stars.map((s) => stripInternalFields(s, mapTraditions));
  const output = [...solarRecords, ...starRecords];

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_BASE_PATH, JSON.stringify(output, null, 2) + "\n", "utf8");

  const withProper = output.filter((r) => r.properName).length;
  const withWiki = output.filter((r) => r.wikiQuery).length;
  const withTraditions = output.filter((r) => r.traditionKeys.length > 0).length;
  console.log(`\n[Done] Wrote ${output.length} records to ${OUTPUT_BASE_PATH}`);
  console.log(`       Solar System: ${solarRecords.length}, HYG Stars: ${starRecords.length}`);
  console.log(
    `       With properName: ${withProper}, With ja wikiQuery: ${withWiki}, With traditionKeys: ${withTraditions}/${output.length}`
  );
  console.log("\n[Sample: first 3 records]");
  console.log(JSON.stringify(output.slice(0, 3), null, 2));
  console.log("\n[Sample: first 3 stars]");
  console.log(JSON.stringify(output.slice(solarRecords.length, solarRecords.length + 3), null, 2));
}

main().catch((err) => {
  console.error("[Error]", err);
  process.exit(1);
});
