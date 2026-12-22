#!/usr/bin/env node
/**
 * Codex Astralis — Database Integrity Validator
 *
 * Validates:
 * 1. JSON syntax of data/stars_base.json, data/traditions_master.json, data/stars_lore.json
 * 2. Referential integrity:
 *    - Every traditionKey in stars_base.json exists in traditions_master.json
 *    - Every key in stars_lore.json exists as an id in stars_base.json
 * 3. Schema constraints:
 *    - Unique IDs in stars_base.json
 *    - Valid historical type enum ("史料ベース" | "編纂・対応表" | "編纂・解釈")
 *    - Minimum 2 sources per lore entry, non-empty region/ref/note
 *    - gloss starts with "欄外注釈："
 *    - steps has 4 elements starting with 呼称： / 整える： / 刻む： / 閉じる：
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "..", "data");

const BASE_PATH = path.join(DATA_DIR, "stars_base.json");
const MASTER_PATH = path.join(DATA_DIR, "traditions_master.json");
const LORE_PATH = path.join(DATA_DIR, "stars_lore.json");

const VALID_TYPES = new Set(["史料ベース", "編纂・対応表", "編纂・解釈"]);
const STEP_PREFIXES = ["呼称：", "整える：", "刻む：", "閉じる："];

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function main() {
  const errors = [];

  const base = readJson(BASE_PATH);
  const master = readJson(MASTER_PATH);
  const lore = fs.existsSync(LORE_PATH) ? readJson(LORE_PATH) : {};

  // 1. Validate traditions_master.json
  const masterKeys = new Set(Object.keys(master));
  if (masterKeys.size < 80) {
    errors.push(`traditions_master.json has unexpectedly few entries: ${masterKeys.size}`);
  }
  for (const [key, entry] of Object.entries(master)) {
    if (!entry.region || !entry.ref || !entry.note) {
      errors.push(`traditions_master[${key}]: missing region/ref/note`);
    }
    if (!VALID_TYPES.has(entry.type)) {
      errors.push(`traditions_master[${key}]: invalid type "${entry.type}"`);
    }
  }

  // 2. Validate stars_base.json
  if (!Array.isArray(base) || base.length === 0) {
    errors.push("stars_base.json must be a non-empty array");
  }
  const baseIds = new Set();
  let mappedCount = 0;

  for (const item of base) {
    if (!item.id || typeof item.id !== "string") {
      errors.push(`stars_base item missing string id`);
      continue;
    }
    if (baseIds.has(item.id)) {
      errors.push(`stars_base duplicate id: ${item.id}`);
    }
    baseIds.add(item.id);

    if (!item.label || typeof item.label !== "string") {
      errors.push(`stars_base[${item.id}]: missing label`);
    }
    if (!Array.isArray(item.traditionKeys)) {
      errors.push(`stars_base[${item.id}]: traditionKeys must be an array`);
    } else {
      if (item.traditionKeys.length > 0) mappedCount++;
      for (const tKey of item.traditionKeys) {
        if (!masterKeys.has(tKey)) {
          errors.push(`stars_base[${item.id}]: unknown traditionKey "${tKey}"`);
        }
      }
    }
  }

  // 3. Validate stars_lore.json
  if (typeof lore !== "object" || lore === null || Array.isArray(lore)) {
    errors.push("stars_lore.json must be an object keyed by star id");
  } else {
    for (const [id, entry] of Object.entries(lore)) {
      if (!baseIds.has(id)) {
        errors.push(`stars_lore[${id}]: id does not exist in stars_base.json`);
      }
      if (!Array.isArray(entry.sources) || entry.sources.length < 2) {
        errors.push(`stars_lore[${id}]: sources must be an array of at least 2 items`);
      } else {
        entry.sources.forEach((src, idx) => {
          if (!src.region || !src.ref || !src.note) {
            errors.push(`stars_lore[${id}].sources[${idx}]: missing region/ref/note`);
          }
          if (!VALID_TYPES.has(src.type)) {
            errors.push(`stars_lore[${id}].sources[${idx}]: invalid type "${src.type}"`);
          }
        });
      }

      if (typeof entry.gloss !== "string" || !entry.gloss.startsWith("欄外注釈：")) {
        errors.push(`stars_lore[${id}]: gloss must start with "欄外注釈："`);
      }

      if (!Array.isArray(entry.steps) || entry.steps.length !== 4) {
        errors.push(`stars_lore[${id}]: steps must be an array of 4 items`);
      } else {
        entry.steps.forEach((step, idx) => {
          if (typeof step !== "string" || !step.startsWith(STEP_PREFIXES[idx])) {
            errors.push(
              `stars_lore[${id}].steps[${idx}]: must start with "${STEP_PREFIXES[idx]}"`
            );
          }
        });
      }
    }
  }

  console.log("=== Codex Astralis DB Validation ===");
  console.log(`stars_base.json       : ${base.length} records (mapped: ${mappedCount}/${base.length})`);
  console.log(`traditions_master.json: ${masterKeys.size} keys`);
  console.log(`stars_lore.json       : ${Object.keys(lore).length} entries`);
  console.log(`Errors                : ${errors.length}`);

  if (errors.length > 0) {
    for (const err of errors.slice(0, 30)) {
      console.error(`  - ${err}`);
    }
    if (errors.length > 30) {
      console.error(`  ... and ${errors.length - 30} more errors`);
    }
    process.exit(1);
  }

  console.log("ALL CHECKS PASSED.");
}

main();
