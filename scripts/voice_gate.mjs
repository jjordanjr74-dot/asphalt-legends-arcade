#!/usr/bin/env node
/**
 * Voice / audio gate for Asphalt Legends: Street Arcade.
 * ---------------------------------------------------------------------------
 * Proves that every audio key the game can ask for actually exists as a file,
 * and that every file is a decodable, audible, un-clipped clip of a sane
 * length for an announcer line.
 *
 *   node scripts/voice_gate.mjs                # gate the real build
 *   node scripts/voice_gate.mjs --selftest     # prove the gate can go red (2 ways)
 *   node scripts/voice_gate.mjs --json         # machine-only output
 *   node scripts/voice_gate.mjs --no-probe     # key-set diff only (fast, no ffmpeg)
 *
 * Exit codes:
 *   0 = PASS                 (we measured: every referenced key resolves, every file plays)
 *   1 = FAIL                 (we measured, and something is broken)
 *   2 = COULD-NOT-MEASURE    (no ffprobe/ffmpeg, no reference sources, unreadable manifest)
 *
 * The human table goes to stdout; the last line of stdout is always ONE json
 * verdict (same convention as tests/gate.mjs and scripts/nostalgia_check.mjs).
 *
 * Everything above `main()` is pure (no disk, no child_process) so that
 * tests/voice.test.mjs can drive each rule without shelling out.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

export const CONTRACT = 'voice-v1';

export const LIMITS = {
  minDurationSec: 1.0,
  maxDurationSec: 13.0,
  silenceMeanDb: -45.0, // mean_volume below this == effectively silent
  clipMaxDb: -0.2, // max_volume above this == clipped / hot
  // The old TTS pipeline emitted exactly this triple. It is a *provenance*
  // marker, not a defect: reported as a warning with counts, never a hard fail.
  legacyTts: { channels: 1, sampleRate: 24000, bitRate: 128000 }
};

export const VERDICT = { PASS: 'PASS', FAIL: 'FAIL', COULD_NOT_MEASURE: 'COULD-NOT-MEASURE' };

export const EXIT = { PASS: 0, FAIL: 1, COULD_NOT_MEASURE: 2 };

// ---------------------------------------------------------------------------
// Key extraction (pure)
// ---------------------------------------------------------------------------

/** `./assets/voice/foo.mp3` or `assets/voice_human/foo.mp3` string literals. */
export function extractVoicePathKeys(text, dir = 'voice') {
  const out = new Set();
  const re = new RegExp(`(?:^|[^.\\w])(?:\\.\\/)?assets\\/${dir}\\/([A-Za-z0-9_-]+)\\.mp3`, 'g');
  for (const m of String(text).matchAll(re)) out.add(m[1]);
  return out;
}

/** `new Audio('./assets/voice/foo.mp3')` — the literal-URL form of the player. */
export function extractAudioCtorKeys(text) {
  const out = new Set();
  const re = /new\s+Audio\s*\(\s*(['"`])([^'"`]+?)\1\s*\)/g;
  for (const m of String(text).matchAll(re)) {
    const url = m[2];
    const hit = url.match(/assets\/(?:voice|voice_human)\/([A-Za-z0-9_-]+)\.mp3/);
    if (hit) out.add(hit[1]);
  }
  return out;
}

/** `playVoice('foo')` / `playClip('foo')` — key-only call sites. */
export function extractPlayVoiceKeys(text) {
  const out = new Set();
  const re = /\b(?:playVoice|playClip|playLine)\s*\(\s*(['"`])([A-Za-z0-9_-]+)\1/g;
  for (const m of String(text).matchAll(re)) out.add(m[2]);
  return out;
}

/**
 * The ANNOUNCER_CLIPS map is the real source of truth for which clip a given
 * event plays:  `'marbles:intro': 'mode_marbles',`. Values are audio keys.
 */
export function extractClipMapKeys(text) {
  const src = String(text);
  const start = src.search(/ANNOUNCER_CLIPS\s*=\s*\{/);
  if (start < 0) return new Set();
  let i = src.indexOf('{', start);
  let depth = 0;
  let end = -1;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) return new Set();
  const body = src.slice(src.indexOf('{', start) + 1, end);
  const out = new Set();
  const re = /(['"`])[^'"`]*:[^'"`]*\1\s*:\s*(['"`])([A-Za-z0-9_-]+)\2/g;
  for (const m of body.matchAll(re)) out.add(m[3]);
  return out;
}

/** True when the player builds the URL dynamically (`'.../' + name + '.mp3'`). */
export function hasDynamicKeyTemplate(text) {
  return /assets\/(?:voice|voice_human)\/['"`]\s*\+/.test(String(text));
}

/** `"audio_key": "box_hit"` from data/nostalgia/*.json (empty string == no audio). */
export function extractNostalgiaAudioKeys(rawTexts) {
  const out = new Set();
  for (const raw of rawTexts) {
    // JSON packs quote the key; assets/nostalgia.js writes it bare
    for (const m of String(raw).matchAll(/["']?audio_key["']?\s*:\s*["']([^"']*)["']/g)) {
      const k = m[1].trim();
      if (k) out.add(k);
    }
  }
  return out;
}

/**
 * assets/nostalgia.js keeps a hand-written allowlist of recordings that it
 * believes exist (`var VOICE_KEYS = { box_hit: 1, ... }`). Anything it names
 * must resolve, or the pack will offer a clip that cannot play.
 */
export function extractKeyAllowlist(text, varPattern = /VOICE_KEYS/i) {
  const src = String(text || '');
  const out = new Set();
  let start = -1;
  // scan every object literal declaration whose name matches the pattern
  const re = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*\{/g;
  for (const m of src.matchAll(re)) {
    if (!varPattern.test(m[1])) continue;
    start = m.index;
  }
  if (start < 0) return out;
  const open = src.indexOf('{', start);
  let depth = 0;
  let end = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) return out;
  const body = src.slice(open + 1, end);
  for (const m of body.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(?:1|true)\b/g)) out.add(m[1]);
  return out;
}

/** Union of every statically discoverable reference in one source blob. */
export function extractReferencedKeys(text) {
  const out = new Set();
  for (const set of [
    extractVoicePathKeys(text),
    extractAudioCtorKeys(text),
    extractPlayVoiceKeys(text),
    extractClipMapKeys(text)
  ]) for (const k of set) out.add(k);
  return out;
}

// ---------------------------------------------------------------------------
// Set diffing (pure)
// ---------------------------------------------------------------------------

/**
 * @param {Iterable<string>} referenced keys the code can ask for
 * @param {Iterable<string>} available  keys that resolve to a real file
 * @returns {{missing: string[], orphaned: string[], referenced: number, available: number}}
 */
export function diffKeySets(referenced, available) {
  const ref = new Set(referenced);
  const avail = new Set(available);
  const missing = [...ref].filter((k) => !avail.has(k)).sort();
  const orphaned = [...avail].filter((k) => !ref.has(k)).sort();
  return { missing, orphaned, referenced: ref.size, available: avail.size };
}

// ---------------------------------------------------------------------------
// Per-file decisions (pure)
// ---------------------------------------------------------------------------

export function isLegacyTtsMarker(metrics, limits = LIMITS) {
  const m = metrics || {};
  return (
    Number(m.channels) === limits.legacyTts.channels &&
    Number(m.sampleRate) === limits.legacyTts.sampleRate &&
    Number(m.bitRate) === limits.legacyTts.bitRate
  );
}

/**
 * Turn one probe's numbers into errors/warnings.
 * `metrics` is null when the file could not be probed at all.
 */
export function evaluateFileMetrics(key, metrics, limits = LIMITS) {
  const errors = [];
  const warnings = [];
  const m = metrics || {};

  if (!metrics) {
    return {
      key,
      ok: false,
      errors: [{ code: 'unprobeable', message: `${key}: ffprobe produced no stream data` }],
      warnings,
      metrics: null,
      legacyTts: false
    };
  }

  if (!m.codec) errors.push({ code: 'undecodable', message: `${key}: no audio stream` });

  const dur = Number(m.duration);
  if (!Number.isFinite(dur) || dur <= 0) {
    errors.push({ code: 'no-duration', message: `${key}: duration unreadable` });
  } else if (dur < limits.minDurationSec) {
    errors.push({
      code: 'too-short',
      message: `${key}: ${dur.toFixed(2)}s < ${limits.minDurationSec}s floor`
    });
  } else if (dur > limits.maxDurationSec) {
    errors.push({
      code: 'too-long',
      message: `${key}: ${dur.toFixed(2)}s > ${limits.maxDurationSec}s ceiling`
    });
  }

  const mean = m.meanVolumeDb === null || m.meanVolumeDb === undefined ? null : Number(m.meanVolumeDb);
  const max = m.maxVolumeDb === null || m.maxVolumeDb === undefined ? null : Number(m.maxVolumeDb);

  if (mean === null || !Number.isFinite(mean)) {
    errors.push({ code: 'no-loudness', message: `${key}: mean_volume not reported` });
  } else if (mean < limits.silenceMeanDb) {
    errors.push({
      code: 'silent',
      message: `${key}: mean_volume ${mean.toFixed(1)}dB < ${limits.silenceMeanDb}dB — effectively silent`
    });
  }

  if (max === null || !Number.isFinite(max)) {
    warnings.push({ code: 'no-peak', message: `${key}: max_volume not reported` });
  } else if (max > limits.clipMaxDb) {
    errors.push({
      code: 'clipped',
      message: `${key}: max_volume ${max.toFixed(2)}dB > ${limits.clipMaxDb}dB — clipping`
    });
  }

  const legacyTts = isLegacyTtsMarker(m, limits);
  if (legacyTts) {
    warnings.push({
      code: 'legacy-tts-marker',
      message: `${key}: mono ${limits.legacyTts.sampleRate}Hz ${limits.legacyTts.bitRate / 1000}kbps — legacy TTS provenance`
    });
  }

  return { key, ok: errors.length === 0, errors, warnings, metrics: m, legacyTts };
}

// ---------------------------------------------------------------------------
// Verdict assembly (pure)
// ---------------------------------------------------------------------------

/**
 * @param {object} input
 * @param {Array} input.files        per-file results from evaluateFileMetrics
 * @param {object} input.diff        result of diffKeySets
 * @param {number} input.humanCount  keys present in assets/voice_human
 * @param {number} input.scriptLines lines in assets/voice_human/script.json
 * @param {boolean} input.probed     false when --no-probe was used
 * @param {string[]} [input.notes]   extra COULD-NOT-MEASURE reasons
 */
export function buildVerdict(input) {
  const files = input.files || [];
  const diff = input.diff || { missing: [], orphaned: [], referenced: 0, available: 0 };
  const notes = input.notes || [];
  const blocking = input.blocking || [];
  const extra = input.extraWarnings || [];

  const fileErrors = files.flatMap((f) => f.errors.map((e) => ({ key: f.key, ...e })));
  const fileWarnings = files.flatMap((f) => f.warnings.map((w) => ({ key: f.key, ...w })));
  const legacyCount = files.filter((f) => f.legacyTts).length;

  // Declared-but-absent clips are non-blocking by default (the legacy clip
  // still answers), blocking when the caller opts into --strict-human.
  const warnings = input.strictHuman ? fileWarnings : [...fileWarnings, ...extra];
  const errors = input.strictHuman ? [...fileErrors, ...extra] : fileErrors;

  let verdict;
  let exit;
  if (inputsUnmeasurable(input, blocking)) {
    verdict = VERDICT.COULD_NOT_MEASURE;
    exit = EXIT.COULD_NOT_MEASURE;
  } else if (diff.missing.length > 0 || errors.length > 0) {
    verdict = VERDICT.FAIL;
    exit = EXIT.FAIL;
  } else {
    verdict = VERDICT.PASS;
    exit = EXIT.PASS;
  }

  return {
    contract: CONTRACT,
    verdict,
    exit,
    counts: {
      referencedKeys: diff.referenced,
      availableKeys: diff.available,
      filesOnDisk: files.length,
      filesProbed: files.filter((f) => f.metrics).length,
      missingKeys: diff.missing.length,
      orphanedKeys: diff.orphaned.length,
      fileErrors: errors.length,
      fileWarnings: warnings.length,
      legacyTtsMarker: legacyCount,
      humanFiles: input.humanCount || 0,
      humanScriptLines: input.scriptLines || 0
    },
    missingKeys: diff.missing,
    orphanedKeys: diff.orphaned,
    errors,
    warnings,
    notes,
    blocking,
    files: files.map((f) => ({
      key: f.key,
      ok: f.ok,
      durationSec: f.metrics && Number.isFinite(Number(f.metrics.duration)) ? Number(Number(f.metrics.duration).toFixed(2)) : null,
      codec: f.metrics ? f.metrics.codec : null,
      sampleRate: f.metrics ? f.metrics.sampleRate : null,
      channels: f.metrics ? f.metrics.channels : null,
      bitRate: f.metrics ? f.metrics.bitRate : null,
      integratedLufs: f.metrics && f.metrics.integratedLufs !== undefined ? f.metrics.integratedLufs : null,
      meanVolumeDb: f.metrics ? f.metrics.meanVolumeDb : null,
      maxVolumeDb: f.metrics ? f.metrics.maxVolumeDb : null,
      legacyTts: !!f.legacyTts
    }))
  };
}

function inputsUnmeasurable(input, blocking) {
  if (blocking.length > 0) return true;
  if (!input.diff) return true;
  if (input.diff.referenced === 0 && input.diff.available === 0) return true;
  const files = input.files || [];
  if (input.probed && files.length > 0 && files.every((f) => !f.metrics)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Measurement (impure: only used by main/selftest)
// ---------------------------------------------------------------------------

export function ffmpegAvailable() {
  const a = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
  const b = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  return { ffprobe: a.status === 0, ffmpeg: b.status === 0 };
}

/**
 * Cheap probe: stream parameters only (no decode). Used for the legacy-corpus
 * audit, which only needs channels / sample rate / bitrate.
 */
export function probeStreamInfo(absPath) {
  const r = spawnSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_name,sample_rate,channels,bit_rate',
      '-of', 'json', absPath],
    { encoding: 'utf8' }
  );
  if (r.status !== 0) return null;
  try {
    const s = JSON.parse(r.stdout).streams?.[0] || {};
    return {
      codec: s.codec_name || null,
      sampleRate: s.sample_rate ? Number(s.sample_rate) : null,
      channels: s.channels !== undefined ? Number(s.channels) : null,
      bitRate: s.bit_rate ? Number(s.bit_rate) : (s.bitrate ? Number(s.bitrate) : null)
    };
  } catch {
    return null;
  }
}

export function probeFile(absPath) {
  const p = spawnSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'a:0', '-show_entries',
      'stream=codec_name,sample_rate,channels,bit_rate',
      '-show_entries', 'format=duration,bit_rate', '-of', 'json', absPath],
    { encoding: 'utf8' }
  );
  if (p.status !== 0) return null;
  let json;
  try { json = JSON.parse(p.stdout); } catch { return null; }
  const s = (json.streams && json.streams[0]) || {};
  const f = json.format || {};

  const l = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-nostats', '-i', absPath,
      '-af', 'volumedetect,loudnorm=print_format=json', '-f', 'null', '-'],
    { encoding: 'utf8' }
  );
  const err = l.stderr || '';
  const meanM = err.match(/mean_volume:\s*(-?[\d.]+|-inf)\s*dB/);
  const maxM = err.match(/max_volume:\s*(-?[\d.]+|-inf)\s*dB/);
  const iM = err.match(/"input_i"\s*:\s*"(-?[\d.]+|-inf|nan)"/);
  const num = (s2) => {
    if (s2 === undefined) return null;
    if (s2 === '-inf') return -Infinity;
    const n = Number(s2);
    return Number.isFinite(n) ? n : null;
  };

  return {
    codec: s.codec_name || null,
    sampleRate: s.sample_rate ? Number(s.sample_rate) : null,
    channels: s.channels !== undefined ? Number(s.channels) : null,
    bitRate: s.bit_rate ? Number(s.bit_rate) : (f.bit_rate ? Number(f.bit_rate) : null),
    duration: f.duration ? Number(f.duration) : null,
    meanVolumeDb: num(meanM && meanM[1]),
    maxVolumeDb: num(maxM && maxM[1]),
    integratedLufs: iM ? (iM[1] === '-inf' ? -Infinity : Number(iM[1])) : null
  };
}

/**
 * A voice manifest maps audio key -> { file, text, ... }. Directories may also
 * carry metadata scalars/arrays (generated_at, engine, voices, count), which are
 * NOT keys. Only entries that look like clips count.
 */
export function manifestClipKeys(manifest) {
  if (!manifest || typeof manifest !== 'object') return [];
  return Object.keys(manifest).filter((k) => {
    const v = manifest[k];
    return v && typeof v === 'object' && !Array.isArray(v) && typeof v.file === 'string' && v.file.length > 0;
  });
}

export function readManifestKeys(file) {
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { keys: manifestClipKeys(m), manifest: m };
  } catch {
    return { keys: [], manifest: null };
  }
}

export function listMp3Keys(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).map((f) => f.replace(/\.mp3$/, ''));
  } catch {
    return [];
  }
}

/**
 * Full gate run against a repo root. Returns the verdict object.
 * @param {{root?: string, probe?: boolean, verbose?: boolean}} opts
 */
export function runGate(opts = {}) {
  const root = opts.root || REPO;
  const doProbe = opts.probe !== false;
  const strictHuman = !!opts.strictHuman;
  const notes = [];       // informational: never changes the verdict
  const blocking = [];    // why we could not obtain a measurement

  const htmlPath = path.join(root, 'index.html');
  const enginePath = path.join(root, 'assets', 'arcade_3d_engine.js');
  const nostalgiaDir = path.join(root, 'data', 'nostalgia');
  const voiceDir = path.join(root, 'assets', 'voice');
  const humanDir = path.join(root, 'assets', 'voice_human');

  if (!fs.existsSync(htmlPath)) blocking.push(`no index.html at ${htmlPath}`);

  let html = '';
  let engine = '';
  try { html = fs.readFileSync(htmlPath, 'utf8'); } catch { /* covered by note */ }
  try { engine = fs.readFileSync(enginePath, 'utf8'); } catch { /* optional */ }

  const engineless = root;
  const nostalgiaJsPath = path.join(root, 'assets', 'nostalgia.js');
  let nostalgiaJs = '';
  try { nostalgiaJs = fs.readFileSync(nostalgiaJsPath, 'utf8'); } catch { /* optional */ }

  const referenced = new Set([
    ...extractReferencedKeys(html),
    ...extractReferencedKeys(engine)
  ]);
  for (const k of extractKeyAllowlist(nostalgiaJs)) referenced.add(k);

  const dynamicTemplate = hasDynamicKeyTemplate(html) || hasDynamicKeyTemplate(engine);

  // nostalgia slang audio_key references
  let nostalgiaKeys = new Set();
  try {
    const raws = fs.readdirSync(nostalgiaDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => fs.readFileSync(path.join(nostalgiaDir, f), 'utf8'));
    nostalgiaKeys = extractNostalgiaAudioKeys(raws);
    for (const k of nostalgiaKeys) referenced.add(k);
  } catch {
    notes.push('no readable data/nostalgia/*.json (audio_key references not scanned)');
  }

  // available files: legacy dir + human dir + both manifests
  const legacyDisk = new Set(listMp3Keys(voiceDir));
  const humanDisk = new Set(listMp3Keys(humanDir));
  const legacyManifest = readManifestKeys(path.join(voiceDir, 'manifest.json'));
  const humanManifest = readManifestKeys(path.join(humanDir, 'manifest.json'));

  if (!fs.existsSync(voiceDir)) blocking.push(`no assets/voice at ${voiceDir}`);

  const available = new Set([...legacyDisk, ...humanDisk]);
  if (dynamicTemplate && available.size === 0) {
    blocking.push('dynamic key template found but no clips on disk');
  }

  const diff = diffKeySets(referenced, available);

  // A manifest that points at a file that is not on disk is a real gap. It is a
  // warning (the game falls back to the legacy clip), promoted to an error by
  // --strict-human so a release build can refuse an incomplete pack.
  const declaredGaps = [];
  for (const [dirName, man] of [['voice', legacyManifest], ['voice_human', humanManifest]]) {
    for (const k of man.keys) {
      const rel = man.manifest[k].file;
      const abs = path.isAbsolute(rel) ? rel : path.join(root, 'assets', dirName, path.basename(rel));
      if (!fs.existsSync(abs)) declaredGaps.push({ key: k, dir: dirName, file: rel });
    }
  }

  // Prefer the human recording when both exist for a key (that is what ships).
  const files = [];
  const tooling = doProbe ? ffmpegAvailable() : { ffprobe: false, ffmpeg: false };
  if (doProbe && (!tooling.ffprobe || !tooling.ffmpeg)) {
    blocking.push('ffprobe/ffmpeg not on PATH — cannot measure audio');
  }

  for (const key of [...available].sort()) {
    const humanPath = path.join(humanDir, key + '.mp3');
    const legacyPath = path.join(voiceDir, key + '.mp3');
    const abs = fs.existsSync(humanPath) ? humanPath : legacyPath;
    if (!fs.existsSync(abs)) continue;
    if (!doProbe || blocking.some((n) => n.startsWith('ffprobe/ffmpeg'))) {
      files.push({ key, ok: true, errors: [], warnings: [], metrics: null, legacyTts: false });
      continue;
    }
    const metrics = probeFile(abs);
    files.push(evaluateFileMetrics(key, metrics));
  }

  let scriptLines = 0;
  const scriptPath = path.join(humanDir, 'script.json');
  if (fs.existsSync(scriptPath)) {
    try {
      const s = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));
      scriptLines = Array.isArray(s) ? s.length : Object.keys(s).length;
    } catch { /* ignore, humanize_check reports it */ }
  }

  // Audit the legacy corpus on its own: the human pack shadows it key by key,
  // so counting shipped files hides how much old-pipeline audio is still there.
  let legacyAudit = null;
  if (doProbe && !blocking.some((n) => n.startsWith('ffprobe/ffmpeg'))) {
    const list = [...legacyDisk].sort();
    let marker = 0;
    let unreadable = 0;
    const nonMarker = [];
    for (const k of list) {
      const info = probeStreamInfo(path.join(voiceDir, k + '.mp3'));
      if (!info) { unreadable++; continue; }
      if (isLegacyTtsMarker(info)) marker++;
      else nonMarker.push(k);
    }
    legacyAudit = { files: list.length, ttsMarker: marker, other: nonMarker.length, unreadable, nonMarker };
  }

  const verdict = buildVerdict({
    files,
    diff,
    humanCount: humanDisk.size,
    scriptLines,
    probed: doProbe,
    notes,
    blocking,
    extraWarnings: declaredGaps.map((g) => ({
      key: g.key,
      code: 'declared-missing',
      message: `${g.dir}/manifest.json lists ${g.key} but ${g.dir}/${g.key}.mp3 does not exist`
    })),
    strictHuman: strictHuman && declaredGaps.length > 0
  });
  verdict.sources = {
    indexHtmlKeys: extractReferencedKeys(html).size,
    engineKeys: extractReferencedKeys(engine).size,
    nostalgiaJsAllowlist: extractKeyAllowlist(nostalgiaJs).size,
    nostalgiaKeys: nostalgiaKeys.size,
    legacyManifestKeys: legacyManifest.keys.length,
    humanManifestKeys: humanManifest.keys.length,
    dynamicTemplate
  };
  verdict.humanPack = {
    present: [...humanDisk].filter((k) => humanManifest.keys.includes(k)).length,
    onDisk: humanDisk.size,
    declared: humanManifest.keys.length,
    expected: legacyManifest.keys.length,
    missingFromKeys: legacyManifest.keys.filter((k) => !humanDisk.has(k)),
    missingFromDisk: humanManifest.keys.filter((k) => !humanDisk.has(k)),
    coveragePct: legacyManifest.keys.length
      ? Math.round((humanDisk.size / legacyManifest.keys.length) * 1000) / 10
      : 0
  };
  verdict.legacyPack = legacyAudit;
  return verdict;
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export function formatTable(v) {
  const lines = [];
  lines.push('VOICE GATE — ' + CONTRACT);
  lines.push('-'.repeat(78));
  const c = v.counts;
  lines.push(`referenced keys ${c.referencedKeys}   available ${c.availableKeys}   missing ${c.missingKeys}   orphaned ${c.orphanedKeys}`);
  lines.push(`files on disk ${c.filesOnDisk}   probed ${c.filesProbed}   errors ${c.fileErrors}   warnings ${c.fileWarnings}`);
  lines.push(`human pack ${c.humanFiles}/${v.humanPack ? v.humanPack.expected : '?'} (${v.humanPack ? v.humanPack.coveragePct : 0}%) on disk, ${v.humanPack ? v.humanPack.declared : 0} declared   legacy-TTS marker ${c.legacyTtsMarker}/${c.filesOnDisk} of the shipping files`);
  if (v.legacyPack) {
    lines.push(`legacy corpus audit: ${v.legacyPack.files} files, ${v.legacyPack.ttsMarker} carry the mono-24k-128k TTS fingerprint, ${v.legacyPack.other} do not`);
  }
  if (v.humanPack && v.humanPack.missingFromDisk.length) {
    lines.push(`human manifest gaps: ${v.humanPack.missingFromDisk.length} declared but not rendered -> ${v.humanPack.missingFromDisk.join(', ')}`);
  }
  if (v.missingKeys.length) lines.push('MISSING: ' + v.missingKeys.join(', '));
  if (v.errors.length) {
    lines.push('');
    lines.push('errors:');
    for (const e of v.errors) lines.push(`  x ${e.message}`);
  }
  if (v.notes && v.notes.length) {
    lines.push('');
    for (const n of v.notes) lines.push('  ! ' + n);
  }
  lines.push('');
  lines.push('key                  dur   sr     ch  kbps  mean   max   flags');
  for (const f of v.files) {
    const flags = [f.legacyTts ? 'legacy' : '', f.ok ? '' : 'ERR'].filter(Boolean).join(',');
    lines.push(
      [
        f.key.padEnd(20).slice(0, 20),
        String(f.durationSec === null ? '-' : f.durationSec).padStart(5),
        String(f.sampleRate === null ? '-' : f.sampleRate).padStart(6),
        String(f.channels === null ? '-' : f.channels).padStart(3),
        String(f.bitRate === null ? '-' : Math.round(f.bitRate / 1000)).padStart(5),
        (f.meanVolumeDb === null ? '-' : f.meanVolumeDb).toString().padStart(6),
        (f.maxVolumeDb === null ? '-' : f.maxVolumeDb).toString().padStart(6),
        ' ' + flags
      ].join(' ')
    );
  }
  lines.push('-'.repeat(78));
  lines.push(`VERDICT ${v.verdict} (exit ${v.exit})`);
  return lines.join('\n') + '\n';
}

/**
 * Build a minimal fixture document that keeps the REAL markup shapes from
 * index.html (the ANNOUNCER_CLIPS table and the playClip player) so the
 * selftest exercises real extraction, while referencing only a handful of
 * clips — 49 files x 3 probe passes would make the proof take minutes.
 */
export function buildFixtureHtml(realHtml, keys) {
  const src = String(realHtml || '');
  const allow = new Set(keys);
  const tableMatch = src.match(/ANNOUNCER_CLIPS\s*=\s*\{[\s\S]*?\n\s*\};/);

  let table;
  if (tableMatch) {
    // keep the REAL line shapes, but only the rows that resolve to fixture clips
    const kept = tableMatch[0]
      .split('\n')
      .filter((line) => {
        const m = line.match(/:\s*'([A-Za-z0-9_-]+)'\s*,?\s*$/);
        return !m || allow.has(m[1]);
      })
      .join('\n');
    table = kept;
  } else {
    table = 'const ANNOUNCER_CLIPS = {\n' + keys.map((k, i) => `      'ev${i}:hit': '${k}'`).join(',\n') + '\n    };';
  }
  return `<!doctype html>
<html><body>
  <script>
    ${table}
    function playClip(name) {
      if (typeof Audio === 'undefined') return false;
      activeClip = new Audio('./assets/voice/' + name + '.mp3');
      return true;
    }
  </script>
</body></html>
`;
}

// ---------------------------------------------------------------------------
// Self-test: prove the gate detects a missing key AND a silent file
// ---------------------------------------------------------------------------

export function selftest(opts = {}) {
  const probe = opts.probe !== false;
  const results = [];
  const base = path.join(os.tmpdir(), 'voice-gate-selftest-' + process.pid);
  const FIXTURE_KEYS = ['welcome', 'box_hit', 'mode_marbles'];
  const realHtml = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  const fixtureHtml = buildFixtureHtml(realHtml, FIXTURE_KEYS);

  const makeRoot = (name) => {
    const root = path.join(base, name);
    const voiceDir = path.join(root, 'assets', 'voice');
    fs.mkdirSync(voiceDir, { recursive: true });
    fs.writeFileSync(path.join(root, 'index.html'), fixtureHtml);
    for (const k of FIXTURE_KEYS) {
      const srcFile = path.join(REPO, 'assets', 'voice', k + '.mp3');
      if (fs.existsSync(srcFile)) fs.copyFileSync(srcFile, path.join(voiceDir, k + '.mp3'));
    }
    return root;
  };

  const scenarios = [
    {
      name: 'missing-key',
      plant: (root) => {
        const htmlPath = path.join(root, 'index.html');
        fs.writeFileSync(
          htmlPath,
          fs.readFileSync(htmlPath, 'utf8').replace(
            '</body>',
            "  <script>activeClip = new Audio('./assets/voice/zzz_ghost_probe.mp3');</script>\n</body>"
          )
        );
      },
      expect: (v) => v.verdict === 'FAIL' && v.missingKeys.includes('zzz_ghost_probe'),
      detail: (v) => 'missingKeys=' + JSON.stringify(v.missingKeys.filter((k) => k.startsWith('zzz_'))),
      note: 'planted reference to a non-existent clip'
    },
    {
      name: 'silent-file',
      plant: (root, ctx) => {
        const silent = path.join(root, 'assets', 'voice', 'zzz_silent.mp3');
        const g = spawnSync('ffmpeg', [
          '-hide_banner', '-v', 'error', '-f', 'lavfi',
          '-i', 'anullsrc=r=24000:cl=mono', '-t', '3', '-b:a', '128k', '-y', silent
        ], { encoding: 'utf8' });
        if (g.status !== 0) throw new Error('ffmpeg could not synthesize silent fixture: ' + g.stderr);
        // reference it so the key resolves, then let the loudness check catch it
        const htmlPath = path.join(root, 'index.html');
        fs.writeFileSync(
          htmlPath,
          fs.readFileSync(htmlPath, 'utf8').replace('</body>', "  <script>playVoice('zzz_silent');</script>\n</body>")
        );
        ctx.silentKey = 'zzz_silent';
      },
      expect: (v, ctx) => v.verdict === 'FAIL' && v.errors.some((e) => e.key === ctx.silentKey && e.code === 'silent'),
      detail: (v) => 'silentErrors=' + JSON.stringify(v.errors.filter((e) => e.code === 'silent').map((e) => e.key)),
      note: 'planted digitally silent clip'
    }
  ];

  let cleanStatus = 'unknown';
  try { fs.rmSync(base, { recursive: true, force: true }); } catch { /* fresh */ }

  for (const sc of scenarios) {
    const root = path.join(base, sc.name);
    const ctx = {};
    let verdict = null;
    let error = null;
    try {
      makeRoot(sc.name);
      sc.plant(root, ctx);
      verdict = runGate({ root, probe });
    } catch (e) {
      error = e.message;
    } finally {
      try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    const red = !!(verdict && sc.expect(verdict, ctx));
    results.push({
      scenario: sc.name,
      planted: sc.note,
      verdict: verdict ? verdict.verdict : 'ERROR',
      exit: verdict ? verdict.exit : null,
      detail: verdict ? sc.detail(verdict) : error,
      red
    });
  }

  // clean control: the same fixture with nothing planted must PASS, otherwise
  // "red on both" would be meaningless (a gate that is always red proves nothing).
  try {
    const root = path.join(base, 'clean');
    makeRoot('clean');
    const v = runGate({ root, probe });
    cleanStatus = v.verdict;
    fs.rmSync(root, { recursive: true, force: true });
  } catch (e) {
    cleanStatus = 'ERROR: ' + e.message;
  }

  const allRed = results.length === 2 && results.every((r) => r.red);
  const verdict = allRed && cleanStatus === 'PASS' ? 'PASS' : 'FAIL';
  return {
    selftest: verdict,
    exit: allRed ? EXIT.PASS : EXIT.FAIL,
    bothRed: allRed,
    cleanControl: cleanStatus,
    scenarios: results,
    sourceClean: !fs.existsSync(base) || fs.readdirSync(base).length === 0
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export function main(argv = process.argv.slice(2)) {
  const args = {
    json: argv.includes('--json'),
    selftest: argv.includes('--selftest'),
    probe: !argv.includes('--no-probe'),
    strictHuman: argv.includes('--strict-human')
  };

  if (args.selftest) {
    const st = selftest();
    if (!args.json) {
      process.stdout.write('VOICE GATE SELFTEST\n');
      for (const s of st.scenarios) {
        process.stdout.write(`  ${s.red ? 'RED ' : 'MISS'}  ${s.scenario.padEnd(12)} -> ${s.verdict} (exit ${s.exit})  ${s.detail}\n`);
      }
      process.stdout.write(`  clean control -> ${st.cleanControl}\n`);
      process.stdout.write(`SELFTEST ${st.selftest}\n`);
    }
    process.stdout.write(JSON.stringify(st) + '\n');
    return st.exit;
  }

  const verdict = runGate({ probe: args.probe, strictHuman: args.strictHuman });
  if (!args.json) process.stdout.write(formatTable(verdict));
  process.stdout.write(JSON.stringify(verdict) + '\n');
  return verdict.exit;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) process.exitCode = main();
