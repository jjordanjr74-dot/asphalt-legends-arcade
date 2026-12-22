#!/usr/bin/env node
/**
 * Nostalgia pack gate for Asphalt Legends Arcade.
 * ---------------------------------------------------------------------------
 * Validates every data/nostalgia/*.json pack against SCHEMA CONTRACT v1 and the
 * era-authenticity rules (no anachronisms, no modern-tech tokens, no profanity,
 * no real trademarks posing as sponsor brands).
 *
 *   node scripts/nostalgia_check.mjs                # gate the real packs
 *   node scripts/nostalgia_check.mjs --selftest     # prove the gate can go red
 *   node scripts/nostalgia_check.mjs --json         # machine-only output
 *
 * Exit codes:
 *   0 = PASS                 (we measured, every pack is period-true)
 *   1 = FAIL                 (we measured, and a pack breaks the contract)
 *   2 = COULD-NOT-MEASURE    (no packs, unreadable JSON, no voice manifest)
 *
 * The human table goes to stdout. The last line of stdout is always ONE json
 * verdict, same convention as tests/gate.mjs.
 *
 * All validation logic is exported as pure functions (no disk access) so that
 * tests/nostalgia.test.mjs can drive each rule independently.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------
// Contract constants
// ---------------------------------------------------------------------------

export const CONTRACT = 'v1';

export const REQUIRED_PACKS = ['brooklyn_84', 'chicago_79', 'crenshaw_88', 'pueblo_86'];

export const MINIMUMS = {
  billboards: 8,
  outfits: 6,
  cars: 6,
  marbles: 8,
  tops: 6,
  slang: 12,
  props: 6,
  homes: 4
};

/** id prefix each category must use, per the contract examples. */
export const ID_PREFIX = {
  billboards: 'bb_',
  outfits: 'of_',
  cars: 'car_',
  marbles: 'mb_',
  tops: 'tp_',
  slang: 'sl_',
  props: 'pr_',
  homes: 'hm_'
};

export const PLACEMENTS = ['street', 'stoop', 'wall', 'roof'];

/** Marble styles that were in circulation in the 1970s-80s toy trade. */
export const MARBLE_STYLES = [
  "cat's-eye",
  'swirl',
  'clearie',
  'solid',
  'bumblebee',
  'onion skin',
  'toothpaste',
  'steelie',
  'peewee',
  'agate'
];

/** Top materials a kid could actually buy off a bodega rack or a dime store bin. */
export const TOP_MATERIALS = ['wood', 'tin', 'metal', 'plastic', 'clay'];

/**
 * Modern vocabulary that cannot exist inside a 1979-1989 street scene.
 * Matched on word boundaries against every string in a pack.
 */
export const BANNED_MODERN_TOKENS = [
  'smartphone',
  'cell phone',
  'cellphone',
  'mobile phone',
  'wifi',
  'wi-fi',
  'streaming',
  'app',
  'apps',
  'selfie',
  'hybrid',
  'electric car',
  'ev',
  'bitcoin',
  'crypto',
  'drone',
  'tablet',
  'laptop',
  'internet',
  'online',
  'instagram',
  'tiktok',
  'meme',
  'influencer',
  'podcast',
  'gender reveal',
  'uber',
  'tesla',
  'website',
  'email',
  'gps',
  'bluetooth',
  'hashtag',
  'livestream',
  'chatbot',
  'credit card',
  'debit card',
  'qr code',
  'vape',
  'vaping',
  'netflix',
  'spotify',
  'airpods',
  'sneaker drop',
  'streetwear'
];

/**
 * Profanity + slurs. Hard fail anywhere in a pack: these are family-facing
 * neighborhood packs and the cultural-care brief forbids slurs outright.
 */
export const PROFANITY = [
  'fuck',
  'fucking',
  'fucked',
  'motherfucker',
  'shit',
  'bullshit',
  'shitty',
  'bitch',
  'bastard',
  'asshole',
  'ass',
  'damn',
  'dammit',
  'hell',
  'crap',
  'piss',
  'dick',
  'cock',
  'pussy',
  'cunt',
  'whore',
  'slut',
  'hoe',
  'thot',
  'fag',
  'faggot',
  'retard',
  'retarded',
  'nigger',
  'nigga',
  'spic',
  'chink',
  'kike',
  'wetback',
  'beaner',
  'gook',
  'tranny'
];

/**
 * Real trademarks. A billboard brand may not be one of these: the packs use
 * era-styled fictional marks instead (see data/nostalgia/README.md).
 */
export const REAL_MARKS = [
  'coca-cola',
  'coca cola',
  'coke',
  'pepsi',
  'sprite',
  '7up',
  'dr pepper',
  'nike',
  'adidas',
  'converse',
  'reebok',
  'puma',
  'new balance',
  'levis',
  "levi's",
  'wrangler',
  'lee jeans',
  'mcdonalds',
  "mcdonald's",
  'burger king',
  "wendy's",
  'kfc',
  'budweiser',
  'miller',
  'coors',
  'schlitz',
  'pabst',
  'colt 45',
  'olde english',
  'st ides',
  'marlboro',
  'camel',
  'winston',
  'atari',
  'nintendo',
  'sega',
  'sony',
  'panasonic',
  'magnavox',
  'sears',
  'kmart',
  'k-mart',
  'jcpenney',
  'j.c. penney',
  'chevrolet',
  'chevy',
  'ford',
  'dodge',
  'cadillac',
  'buick',
  'oldsmobile',
  'pontiac',
  'spalding',
  'spaldeen',
  'dayton',
  'hughes aircraft',
  'dairy queen',
  'jordans',
  'air jordan',
  'gatorade',
  'twinkies',
  'hostess'
];

// ---------------------------------------------------------------------------
// Small helpers (pure)
// ---------------------------------------------------------------------------

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isHexColor(value) {
  return typeof value === 'string' && HEX_RE.test(value);
}

export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Two-digit suffix of a pack id -> four-digit year ('79' -> 1979, '04' -> 2004). */
export function yearFromPackId(packId) {
  if (typeof packId !== 'string') return null;
  const m = /_(\d{2})$/.exec(packId);
  if (!m) return null;
  const yy = Number(m[1]);
  return yy >= 30 ? 1900 + yy : 2000 + yy;
}

const tokenRegexCache = new Map();
function tokenRegex(token) {
  let re = tokenRegexCache.get(token);
  if (!re) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');
    re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    tokenRegexCache.set(token, re);
  }
  return re;
}

/** Every string in a pack, with the JSON-ish path it lives at. */
export function collectStrings(node, basePath = '$', out = []) {
  if (typeof node === 'string') {
    out.push({ path: basePath, value: node });
  } else if (Array.isArray(node)) {
    node.forEach((child, i) => collectStrings(child, `${basePath}[${i}]`, out));
  } else if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) collectStrings(node[key], `${basePath}.${key}`, out);
  }
  return out;
}

/** Which banned tokens appear in a block of text. */
export function findBannedTokens(text, tokens = BANNED_MODERN_TOKENS) {
  if (typeof text !== 'string' || !text) return [];
  return tokens.filter((t) => tokenRegex(t).test(text));
}

/** Which real trademarks appear in a block of text. */
export function findRealMarks(text, marks = REAL_MARKS) {
  return findBannedTokens(text, marks);
}

/**
 * Cars carry `year` (a model year); every other category carries `era`.
 * The anachronism rule applies to both.
 */
export function itemEra(category, item) {
  if (!item || typeof item !== 'object') return null;
  if (category === 'cars') return Number.isInteger(item.year) ? item.year : null;
  return Number.isInteger(item.era) ? item.era : null;
}

export function itemsOf(pack, category) {
  if (!pack || typeof pack !== 'object') return [];
  if (category === 'marbles' || category === 'tops') {
    const c = pack.collectibles;
    return c && Array.isArray(c[category]) ? c[category] : [];
  }
  return Array.isArray(pack[category]) ? pack[category] : [];
}

/** id -> [category, id] map across the whole pack, for duplicate detection. */
export function idIndex(pack) {
  const seen = new Map();
  const dupes = [];
  for (const category of Object.keys(ID_PREFIX)) {
    for (const item of itemsOf(pack, category)) {
      const id = item && item.id;
      if (!isNonEmptyString(id)) continue;
      const key = String(id).toLowerCase();
      if (seen.has(key)) {
        dupes.push({ id, firstIn: seen.get(key), secondIn: category });
      } else {
        seen.set(key, category);
      }
    }
  }
  return { ids: seen, dupes };
}

export function countsOf(pack) {
  const counts = {};
  for (const category of Object.keys(MINIMUMS)) counts[category] = itemsOf(pack, category).length;
  return counts;
}

// ---------------------------------------------------------------------------
// Per-category field requirements
// ---------------------------------------------------------------------------

const REQUIRED_FIELDS = {
  billboards: ['id', 'text', 'brand', 'colors', 'tilt_deg'],
  outfits: ['id', 'name', 'desc', 'parts', 'culturally_from'],
  cars: ['id', 'name', 'make', 'model', 'colors', 'fact'],
  marbles: ['id', 'name', 'style'],
  tops: ['id', 'name', 'material'],
  slang: ['id', 'line', 'meaning', 'audio_key'],
  props: ['id', 'name', 'placement'],
  homes: ['id', 'style', 'detail']
};

/**
 * Categories whose `era` is a *thing that already existed* (a building, a
 * vehicle) rather than a *new product*, so the floor is looser than the
 * nostalgia window. Slang carries no era at all in contract v1 — its freshness
 * is policed by the banned-token scan instead.
 */
const ERA_FLOOR = { homes: 1800, cars: 1800 };
const NO_ERA = new Set(['slang']);

/** The exact top-level keys of contract v1 — anything else is contract drift. */
export const CONTRACT_KEYS = [
  'pack',
  'city',
  'era',
  'palette',
  'billboards',
  'outfits',
  'cars',
  'collectibles',
  'slang',
  'props',
  'homes'
];

/** Allowed keys per item, so game code can destructure without guarding. */
export const ITEM_KEYS = {
  billboards: ['id', 'text', 'brand', 'era', 'colors', 'tilt_deg'],
  outfits: ['id', 'name', 'desc', 'era', 'parts', 'culturally_from'],
  cars: ['id', 'name', 'year', 'make', 'model', 'colors', 'fact'],
  marbles: ['id', 'name', 'style', 'era'],
  tops: ['id', 'name', 'material', 'era'],
  slang: ['id', 'line', 'meaning', 'audio_key'],
  props: ['id', 'name', 'era', 'placement'],
  homes: ['id', 'style', 'era', 'detail']
};

/** Which field carries the date for a category, or null if it carries none. */
export function eraField(category) {
  if (NO_ERA.has(category)) return null;
  return category === 'cars' ? 'year' : 'era';
}

// ---------------------------------------------------------------------------
// validatePack — the core gate
// ---------------------------------------------------------------------------

/**
 * @param {object} pack  parsed pack json
 * @param {object} [opts]
 * @param {string[]|Set<string>} [opts.voiceKeys]  keys in assets/voice/manifest.json
 * @returns {{packId:*, ok:boolean, counts:object, errors:Array, warnings:Array}}
 */
export function validatePack(pack, opts = {}) {
  const errors = [];
  const warnings = [];
  const add = (code, at, message) => errors.push({ code, path: at, message });
  const warn = (code, at, message) => warnings.push({ code, path: at, message });

  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    add('SHAPE_NOT_OBJECT', '$', 'pack is not a JSON object');
    return { packId: null, ok: false, counts: {}, errors, warnings };
  }

  const packId = pack.pack;

  // --- contract key set (drift guard) --------------------------------------
  for (const key of Object.keys(pack)) {
    if (!CONTRACT_KEYS.includes(key)) {
      add('KEY_UNEXPECTED', `$.${key}`, `"${key}" is not a contract v1 key — consumers destructure these names`);
    }
  }
  for (const key of CONTRACT_KEYS) {
    if (!(key in pack)) add('KEY_MISSING', `$.${key}`, `contract v1 key "${key}" is missing`);
  }

  // --- pack-level identity -------------------------------------------------
  if (!isNonEmptyString(packId)) {
    add('PACK_ID_MISSING', '$.pack', 'pack id is required');
  } else if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*_\d{2}$/.test(packId)) {
    add('PACK_ID_FORMAT', '$.pack', `pack id "${packId}" must look like city_yy (e.g. brooklyn_84)`);
  }

  if (!isNonEmptyString(pack.city)) add('CITY_MISSING', '$.city', 'city display name is required');
  if (!Number.isInteger(pack.era)) {
    add('ERA_MISSING', '$.era', 'pack era must be an integer year');
  } else if (pack.era < 1900 || pack.era > 1999) {
    add('ERA_RANGE', '$.era', `pack era ${pack.era} is outside the 1900-1999 nostalgia window`);
  }

  const idYear = yearFromPackId(packId);
  if (idYear !== null && Number.isInteger(pack.era) && idYear !== pack.era) {
    add(
      'ERA_ID_MISMATCH',
      '$.era',
      `pack id suffix says ${idYear} but era says ${pack.era}`
    );
  }

  // --- palette -------------------------------------------------------------
  const palette = pack.palette;
  if (!palette || typeof palette !== 'object') {
    add('PALETTE_MISSING', '$.palette', 'palette object is required');
  } else {
    for (const key of ['asphalt', 'sky', 'accent']) {
      if (!(key in palette)) add('PALETTE_KEY', `$.palette.${key}`, `palette.${key} is required`);
      else if (!isHexColor(palette[key])) {
        add('PALETTE_HEX', `$.palette.${key}`, `palette.${key} "${palette[key]}" is not a #hex color`);
      }
    }
  }

  // --- structure + counts --------------------------------------------------
  for (const category of Object.keys(REQUIRED_FIELDS)) {
    const list = itemsOf(pack, category);
    if (category === 'marbles' || category === 'tops') {
      if (!pack.collectibles || typeof pack.collectibles !== 'object') {
        add('SHAPE_COLLECTIBLES', '$.collectibles', 'collectibles object with marbles[] and tops[] is required');
      } else if (!Array.isArray(pack.collectibles[category])) {
        add('SHAPE_CATEGORY', `$.collectibles.${category}`, `${category} must be an array`);
      }
    } else if (!Array.isArray(pack[category])) {
      add('SHAPE_CATEGORY', `$.${category}`, `${category} must be an array`);
    }
    if (list.length < MINIMUMS[category]) {
      add(
        'COUNT_BELOW_MIN',
        `$.${category}`,
        `${category} has ${list.length}, contract needs >= ${MINIMUMS[category]}`
      );
    }
  }

  // --- per-item checks -----------------------------------------------------
  const futureCeiling = Number.isInteger(pack.era) ? pack.era + 1 : null;

  for (const category of Object.keys(REQUIRED_FIELDS)) {
    const list = itemsOf(pack, category);

    list.forEach((item, i) => {
      const at = `$.${category}[${i}]`;

      if (!item || typeof item !== 'object') {
        add('ITEM_NOT_OBJECT', at, 'item is not an object');
        return;
      }

      // required fields
      for (const field of REQUIRED_FIELDS[category]) {
        if (!(field in item)) {
          add('FIELD_MISSING', `${at}.${field}`, `${category} item is missing "${field}"`);
        }
      }

      // extra fields drift the contract the game code destructures
      for (const key of Object.keys(item)) {
        if (!ITEM_KEYS[category].includes(key)) {
          add('ITEM_KEY_UNEXPECTED', `${at}.${key}`, `"${key}" is not a contract v1 ${category} field`);
        }
      }

      // id shape + prefix
      if (isNonEmptyString(item.id)) {
        if (!item.id.startsWith(ID_PREFIX[category])) {
          add(
            'ID_PREFIX',
            `${at}.id`,
            `id "${item.id}" must start with "${ID_PREFIX[category]}" for ${category}`
          );
        }
        if (item.id.length < 5) add('ID_TOO_SHORT', `${at}.id`, `id "${item.id}" is too short to be unique-safe`);
      }

      // era / year (slang carries none in contract v1)
      const field = eraField(category);
      if (field) {
        const era = itemEra(category, item);
        if (era === null) {
          add('ITEM_ERA_MISSING', `${at}.${field}`, `${category} item needs an integer ${field}`);
        } else {
          const floor = ERA_FLOOR[category] ?? 1900;
          if (era < floor) add('ITEM_ERA_RANGE', `${at}.${field}`, `${era} predates the plausible floor of ${floor}`);
          if (era < 1800) add('ITEM_ERA_RANGE', `${at}.${field}`, `${era} is not a plausible calendar year`);
          if (futureCeiling !== null && era > futureCeiling) {
            add(
              'ERA_FUTURE',
              `${at}.${field}`,
              `${era} is after this pack's ceiling of ${futureCeiling} (pack era ${pack.era} + 1) — anachronism`
            );
          }
        }
      }

      // colors
      if ('colors' in item) {
        if (!Array.isArray(item.colors) || item.colors.length === 0) {
          add('COLORS_EMPTY', `${at}.colors`, 'colors must be a non-empty array');
        } else {
          item.colors.forEach((c, ci) => {
            if (!isHexColor(c)) add('COLOR_HEX', `${at}.colors[${ci}]`, `"${c}" is not a #hex color`);
          });
        }
      }

      // category-specific shape
      if (category === 'billboards') {
        if (!Number.isFinite(item.tilt_deg)) {
          add('TILT_INVALID', `${at}.tilt_deg`, 'tilt_deg must be a number');
        } else if (Math.abs(item.tilt_deg) > 20) {
          add('TILT_RANGE', `${at}.tilt_deg`, `tilt_deg ${item.tilt_deg} exceeds ±20 (board would clip)`);
        }
        if (isNonEmptyString(item.text) && item.text.length > 90) {
          warn('TEXT_LONG', `${at}.text`, `billboard copy is ${item.text.length} chars; may not fit a board`);
        }
        if (isNonEmptyString(item.brand)) {
          const marks = findRealMarks(item.brand);
          if (marks.length) {
            add(
              'BRAND_REAL_MARK',
              `${at}.brand`,
              `brand "${item.brand}" uses real trademark(s): ${marks.join(', ')} — use a fictional era mark`
            );
          }
        }
      }

      if (category === 'outfits') {
        const parts = item.parts;
        if (!parts || typeof parts !== 'object') {
          add('OUTFIT_PARTS', `${at}.parts`, 'parts object is required');
        } else {
          for (const slot of ['top', 'bottom', 'shoes', 'accessory']) {
            if (!isNonEmptyString(parts[slot])) {
              add('OUTFIT_PART_MISSING', `${at}.parts.${slot}`, `outfit part "${slot}" is required`);
            }
          }
        }
        if (isNonEmptyString(item.culturally_from) === false) {
          add('OUTFIT_PROVENANCE', `${at}.culturally_from`, 'culturally_from must name the real source of the look');
        }
      }

      if (category === 'marbles') {
        if (isNonEmptyString(item.style) && !MARBLE_STYLES.includes(item.style)) {
          warn(
            'MARBLE_STYLE_UNKNOWN',
            `${at}.style`,
            `style "${item.style}" is not in the known list (${MARBLE_STYLES.join(', ')})`
          );
        }
      }

      if (category === 'tops') {
        if (isNonEmptyString(item.material) && !TOP_MATERIALS.includes(item.material)) {
          warn(
            'TOP_MATERIAL_UNKNOWN',
            `${at}.material`,
            `material "${item.material}" is not in the known list (${TOP_MATERIALS.join(', ')})`
          );
        }
      }

      if (category === 'props') {
        if (isNonEmptyString(item.placement) && !PLACEMENTS.includes(item.placement)) {
          add(
            'PROP_PLACEMENT',
            `${at}.placement`,
            `placement "${item.placement}" must be one of ${PLACEMENTS.join('|')}`
          );
        }
      }

      if (category === 'homes') {
        if (isNonEmptyString(item.detail) && item.detail.trim().length < 15) {
          add('HOME_DETAIL_THIN', `${at}.detail`, 'home detail must be specific (>= 15 chars)');
        }
      }

      if (category === 'slang') {
        if (isNonEmptyString(item.meaning) && item.meaning.trim().length < 8) {
          add('SLANG_MEANING_THIN', `${at}.meaning`, 'slang meaning must actually explain the line (>= 8 chars)');
        }
        if (isNonEmptyString(item.line) && item.line.trim().length < 2) {
          add('SLANG_LINE_THIN', `${at}.line`, 'slang line must be a real utterance');
        }
        // audio_key: empty string, or a key that exists in the voice manifest
        if (typeof item.audio_key !== 'string') {
          add('SLANG_AUDIO_TYPE', `${at}.audio_key`, 'audio_key must be a string ("" when unvoiced)');
        } else if (item.audio_key !== '' && opts.voiceKeys) {
          const keys = opts.voiceKeys instanceof Set ? opts.voiceKeys : new Set(opts.voiceKeys);
          if (!keys.has(item.audio_key)) {
            add(
              'AUDIO_KEY_UNKNOWN',
              `${at}.audio_key`,
              `audio_key "${item.audio_key}" is not in assets/voice/manifest.json`
            );
          }
        }
      }

      // free-text scanning: modern tokens + profanity
      for (const { path: strPath, value } of collectStrings(item, at)) {
        const modern = findBannedTokens(value);
        if (modern.length) {
          add('BANNED_TOKEN', strPath, `modern token(s) ${modern.join(', ')} in "${truncate(value, 60)}"`);
        }
        const profane = findBannedTokens(value, PROFANITY);
        if (profane.length) {
          add('PROFANITY', strPath, `profane/slur term(s) ${profane.join(', ')} in "${truncate(value, 60)}"`);
        }
        const marks = findRealMarks(value);
        if (marks.length && category !== 'cars') {
          warn('REAL_MARK_IN_TEXT', strPath, `real trademark(s) ${marks.join(', ')} used descriptively`);
        }
      }
    });
  }

  // --- pack-level id uniqueness -------------------------------------------
  const { dupes } = idIndex(pack);
  for (const d of dupes) {
    add('ID_DUPLICATE', '$.id', `id "${d.id}" appears twice (${dupes.length} collision(s) in pack)`);
    break;
  }

  // --- pack-level free text (pack/city names) ------------------------------
  for (const { path: strPath, value } of collectStrings({ pack: pack.pack, city: pack.city }, '$')) {
    const modern = findBannedTokens(value);
    if (modern.length) add('BANNED_TOKEN', strPath, `modern token(s) ${modern.join(', ')}`);
  }

  return {
    packId: typeof packId === 'string' ? packId : null,
    era: Number.isInteger(pack.era) ? pack.era : null,
    counts: countsOf(pack),
    ok: errors.length === 0,
    errors,
    warnings
  };
}

function truncate(s, n) {
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

// ---------------------------------------------------------------------------
// validateAll — collection-level gate
// ---------------------------------------------------------------------------

export function validateAll(packs, opts = {}) {
  const errors = [];
  const warnings = [];

  if (!Array.isArray(packs) || packs.length === 0) {
    return {
      verdict: 'COULD-NOT-MEASURE',
      ok: false,
      measured: false,
      errors: [{ code: 'NO_PACKS', path: '$', message: 'no packs supplied' }],
      warnings,
      packs: [],
      totals: {}
    };
  }

  const results = packs.map((p) => validatePack(p, opts));
  const present = new Set(results.map((r) => r.packId).filter(Boolean));

  for (const required of REQUIRED_PACKS) {
    if (!present.has(required)) {
      errors.push({
        code: 'PACK_REQUIRED_MISSING',
        path: '$',
        message: `required pack "${required}" is missing`
      });
    }
  }

  // duplicate pack ids across the directory
  const seen = new Set();
  for (const id of results.map((r) => r.packId).filter(Boolean)) {
    if (seen.has(id)) {
      errors.push({ code: 'PACK_ID_DUPLICATE', path: '$', message: `pack "${id}" loaded twice` });
    }
    seen.add(id);
  }

  // ids must be unique across packs too, so a save file can reference one id
  const ownerOf = new Map();
  for (const pack of packs) {
    for (const category of Object.keys(ID_PREFIX)) {
      for (const item of itemsOf(pack, category)) {
        if (!isNonEmptyString(item && item.id)) continue;
        const key = `${category}:${String(item.id).toLowerCase()}`;
        if (ownerOf.has(key) && ownerOf.get(key) !== pack.pack) {
          errors.push({
            code: 'ID_CROSS_PACK',
            path: `${pack.pack}.${category}`,
            message: `id "${item.id}" also exists in pack "${ownerOf.get(key)}"`
          });
        } else {
          ownerOf.set(key, pack.pack);
        }
      }
    }
  }

  const totals = {};
  for (const category of Object.keys(MINIMUMS)) {
    totals[category] = results.reduce((n, r) => n + (r.counts[category] || 0), 0);
  }

  const ok = errors.length === 0 && results.every((r) => r.ok);
  return {
    verdict: ok ? 'PASS' : 'FAIL',
    ok,
    measured: true,
    contract: CONTRACT,
    packs: results,
    errors,
    warnings,
    totals
  };
}

// ---------------------------------------------------------------------------
// loadPacks — the only disk-touching part
// ---------------------------------------------------------------------------

export const DEFAULT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'nostalgia'
);

export const VOICE_MANIFEST = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'assets',
  'voice',
  'manifest.json'
);

export function loadPacks(dir = DEFAULT_DIR) {
  const problems = [];
  if (!fs.existsSync(dir)) {
    return { packs: [], problems: [{ code: 'DIR_MISSING', path: dir, message: 'pack directory not found' }] };
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  if (files.length === 0) {
    return { packs: [], problems: [{ code: 'DIR_EMPTY', path: dir, message: 'no .json packs in directory' }] };
  }
  const packs = [];
  for (const file of files) {
    const full = path.join(dir, file);
    try {
      const raw = fs.readFileSync(full, 'utf8');
      packs.push(JSON.parse(raw));
    } catch (err) {
      problems.push({ code: 'JSON_UNREADABLE', path: full, message: err.message });
    }
  }
  return { packs, problems, files };
}

export function loadVoiceKeys(file = VOICE_MANIFEST) {
  if (!fs.existsSync(file)) return null;
  try {
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Object.keys(manifest);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// selftest — plant anachronisms and prove the gate goes red
// ---------------------------------------------------------------------------

const clone = (v) => JSON.parse(JSON.stringify(v));

/** Build a 1988 billboard + a 1988 car to drop into a 1979 pack. */
export function plantAnachronism(pack) {
  const mutant = clone(pack);
  mutant.billboards = mutant.billboards || [];
  mutant.billboards.push({
    id: 'bb_planted_anachronism',
    text: 'PLANTED 1988 BOARD',
    brand: 'Planted Cola',
    era: 1988,
    colors: ['#cc0000'],
    tilt_deg: 0
  });
  mutant.cars = mutant.cars || [];
  mutant.cars.push({
    id: 'car_planted_anachronism',
    name: 'Planted 1988 Coupe',
    year: 1988,
    make: 'Planted',
    model: 'Anachronism',
    colors: ['#111111'],
    fact: 'A model year that cannot exist in a 1979 pack.'
  });
  return mutant;
}

/** Inject a modern-tech token into a slang line. */
export function plantBannedToken(pack, token = 'smartphone') {
  const mutant = clone(pack);
  mutant.slang = mutant.slang || [];
  mutant.slang.push({
    id: 'sl_planted_token',
    line: `Yo, pull out your ${token} and look at the block.`,
    meaning: `Planted modern token (${token}) that must be rejected.`,
    audio_key: ''
  });
  return mutant;
}

/** Put a real trademark on a billboard as if it were the sponsor. */
export function plantRealMark(pack, mark = 'nike') {
  const mutant = clone(pack);
  mutant.billboards = mutant.billboards || [];
  mutant.billboards.push({
    id: 'bb_planted_real_mark',
    text: 'JUST DO IT',
    brand: mark,
    era: mutant.era,
    colors: ['#ffffff'],
    tilt_deg: 0
  });
  return mutant;
}

/** Duplicate an existing id to prove uniqueness is enforced. */
export function plantDuplicateId(pack) {
  const mutant = clone(pack);
  if (mutant.billboards && mutant.billboards.length > 1) {
    mutant.billboards[1].id = mutant.billboards[0].id;
  }
  return mutant;
}

export function runSelftest(packs, opts = {}) {
  const cases = [];

  const baseline = validateAll(packs, opts);
  cases.push({
    name: 'baseline (real packs)',
    expect: 'PASS',
    actual: baseline.verdict,
    pass: baseline.verdict === 'PASS',
    detail: baseline.verdict === 'PASS' ? '' : `${baseline.errors.length + baseline.packs.reduce((n, p) => n + p.errors.length, 0)} error(s)`
  });

  const target = packs.find((p) => p.pack === 'chicago_79') || packs[0];

  if (target) {
    const plants = [
      {
        name: 'anachronism: 1988 billboard + 1988 car in a 1979 pack',
        mutant: plantAnachronism(target),
        code: 'ERA_FUTURE'
      },
      {
        name: 'banned token: "smartphone" in a slang line',
        mutant: plantBannedToken(target),
        code: 'BANNED_TOKEN'
      },
      {
        name: 'real trademark as billboard brand: "nike"',
        mutant: plantRealMark(target),
        code: 'BRAND_REAL_MARK'
      },
      {
        name: 'duplicate id across two billboards',
        mutant: plantDuplicateId(target),
        code: 'ID_DUPLICATE'
      }
    ];

    for (const plant of plants) {
      const result = validatePack(plant.mutant, opts);
      const codes = new Set(result.errors.map((e) => e.code));
      cases.push({
        name: plant.name,
        expect: 'FAIL',
        actual: result.ok ? 'PASS' : 'FAIL',
        pass: !result.ok && codes.has(plant.code),
        detail: result.ok ? 'plant was NOT caught (gate stayed green)' : [...codes].join(',')
      });
    }
  } else {
    cases.push({
      name: 'anachronism plants',
      expect: 'FAIL',
      actual: 'COULD-NOT-MEASURE',
      pass: false,
      detail: 'no packs available to mutate'
    });
  }

  const pass = cases.every((c) => c.pass);
  return {
    verdict: 'FAIL', // by design: the gate is supposed to report failure when polluted
    selftest_ok: pass,
    cases
  };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

export function formatTable(result) {
  const lines = [];
  lines.push('');
  lines.push('  NOSTALGIA PACK GATE — SCHEMA CONTRACT ' + CONTRACT);
  lines.push('  ' + '─'.repeat(96));
  lines.push(
    '  ' +
      pad('PACK', 16) +
      pad('ERA', 6) +
      pad('BB', 4) +
      pad('OFT', 5) +
      pad('CAR', 5) +
      pad('MB', 4) +
      pad('TOP', 5) +
      pad('SLG', 5) +
      pad('PRP', 5) +
      pad('HM', 4) +
      pad('WARN', 6) +
      'VERDICT'
  );
  lines.push('  ' + '─'.repeat(96));

  for (const r of result.packs) {
    const c = r.counts || {};
    const warns = (r.warnings || []).length;
    lines.push(
      '  ' +
        pad(String(r.packId || '?'), 16) +
        pad(String(packEraOf(result, r.packId) ?? '—'), 6) +
        pad(String(c.billboards ?? 0), 4) +
        pad(String(c.outfits ?? 0), 5) +
        pad(String(c.cars ?? 0), 5) +
        pad(String(c.marbles ?? 0), 4) +
        pad(String(c.tops ?? 0), 5) +
        pad(String(c.slang ?? 0), 5) +
        pad(String(c.props ?? 0), 5) +
        pad(String(c.homes ?? 0), 4) +
        pad(String(warns), 6) +
        (r.ok ? 'PASS' : `FAIL (${r.errors.length})`)
    );
  }
  lines.push('  ' + '─'.repeat(96));

  const allErrors = [
    ...result.errors,
    ...result.packs.flatMap((r) => r.errors.map((e) => ({ ...e, path: `${r.packId}${e.path.slice(1)}` })))
  ];
  if (allErrors.length) {
    lines.push('  FAILURES');
    for (const e of allErrors.slice(0, 60)) {
      lines.push(`   · [${e.code}] ${e.path} — ${e.message}`);
    }
    if (allErrors.length > 60) lines.push(`   … ${allErrors.length - 60} more`);
    lines.push('');
  }

  const warnCount = result.packs.reduce((n, r) => n + r.warnings.length, 0);
  lines.push(
    `  totals: ${Object.entries(result.totals || {})
      .map(([k, v]) => `${k}=${v}`)
      .join('  ')}`
  );
  lines.push(`  verdict: ${result.verdict}   (errors ${allErrors.length}, warnings ${warnCount})`);
  lines.push('');
  return lines.join('\n');
}

function packEraOf(result, packId) {
  const r = result.packs.find((p) => p.packId === packId);
  return r ? r.era : undefined;
}

function pad(s, n) {
  return String(s).length >= n ? String(s).slice(0, n - 1) + ' ' : String(s) + ' '.repeat(n - String(s).length);
}

export function formatSelftest(selftest) {
  const lines = ['', '  NOSTALGIA GATE SELFTEST — prove the gate can go red', '  ' + '─'.repeat(88)];
  for (const c of selftest.cases) {
    lines.push(
      `  ${c.pass ? 'OK  ' : 'BAD '} ${pad(c.expect, 6)} -> ${pad(c.actual, 5)} ${c.name}` +
        (c.detail ? `\n${' '.repeat(9)}[${c.detail}]` : '')
    );
  }
  lines.push('  ' + '─'.repeat(88));
  lines.push(`  selftest_ok: ${selftest.selftest_ok}  (verdict emitted: ${selftest.verdict})`);
  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { dir: DEFAULT_DIR, json: false, selftest: false, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir') args.dir = path.resolve(argv[++i]);
    else if (a === '--json') args.json = true;
    else if (a === '--selftest') args.selftest = true;
    else if (a === '--verbose') args.verbose = true;
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    process.stdout.write(
      'usage: node scripts/nostalgia_check.mjs [--selftest] [--json] [--verbose] [--dir <path>]\n'
    );
    return 0;
  }

  const { packs, problems } = loadPacks(args.dir);
  const voiceKeys = loadVoiceKeys();

  if (problems.length) {
    const out = {
      verdict: 'COULD-NOT-MEASURE',
      reason: problems.map((p) => `${p.code}: ${p.path} — ${p.message}`).join('; '),
      packs: []
    };
    process.stdout.write(JSON.stringify(out) + '\n');
    if (args.verbose) process.stderr.write(JSON.stringify(problems, null, 2) + '\n');
    return 2;
  }

  if (!voiceKeys) {
    const out = {
      verdict: 'COULD-NOT-MEASURE',
      reason: `assets/voice/manifest.json missing or unreadable — cannot validate slang audio_key`,
      packs: []
    };
    process.stdout.write(JSON.stringify(out) + '\n');
    return 2;
  }

  if (args.selftest) {
    const st = runSelftest(packs, { voiceKeys });
    const verdict = {
      verdict: st.verdict,
      selftest_ok: st.selftest_ok,
      baseline: st.cases[0].actual,
      plants: st.cases.slice(1).map((c) => ({ plant: c.name, expected: c.expect, actual: c.actual, caught: c.pass })),
      exit: 1
    };
    if (!args.json) process.stdout.write(formatSelftest(st));
    process.stdout.write(JSON.stringify(verdict) + '\n');
    return 1; // the gate is red on purpose: that is the proof it works
  }

  const result = validateAll(packs, { voiceKeys });
  const verdict = {
    verdict: result.verdict,
    contract: CONTRACT,
    packs: result.packs.map((r) => ({
      pack: r.packId,
      era: r.era,
      ok: r.ok,
      errors: r.errors.length,
      warnings: r.warnings.length,
      counts: r.counts
    })),
    totals: result.totals,
    errorCount: result.errors.length + result.packs.reduce((n, r) => n + r.errors.length, 0),
    exit: result.verdict === 'PASS' ? 0 : 1
  };

  if (!args.json) process.stdout.write(formatTable(result));
  process.stdout.write(JSON.stringify(verdict) + '\n');
  return result.verdict === 'PASS' ? 0 : 1;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) {
  process.exitCode = main();
}
