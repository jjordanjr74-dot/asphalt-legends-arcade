#!/usr/bin/env node
/**
 * Copy / humanize gate for Street Classics: Street Arcade.
 * ---------------------------------------------------------------------------
 * The announcer text has to sound like a person from the block in 1979-1988,
 * not like a launch announcement. This gate reads the actual spoken text —
 * assets/voice_human/script.json when the human pack is present, otherwise the
 * legacy clips' manifest texts — plus every slang line in data/nostalgia/*.json,
 * and flags:
 *
 *   1. AI-speak        the "signs of AI writing" phrase set (leverage, elevate,
 *                      unleash, seamless, vibrant, journey, testament, "at the
 *                      end of the day", "when it comes to", "look no further",
 *                      "dive into", "game-changer", "not just X but Y", em-dash
 *                      pairs, exclamation chains)
 *   2. anachronisms    modern tokens (smartphone, wifi, app, streaming, selfie,
 *                      podcast, crypto, tesla/EV, drone, laptop, internet)
 *   3. flat rhythm     3+ consecutive lines opening on the same word, or 3+
 *                      consecutive lines with identical syllable counts
 *
 *   node scripts/humanize_check.mjs             # gate the real copy
 *   node scripts/humanize_check.mjs --selftest  # prove the gate goes red (5 plants)
 *   node scripts/humanize_check.mjs --json      # machine-only output
 *
 * Exit codes:
 *   0 = PASS               (we measured: no violations)
 *   1 = FAIL               (we measured, and the copy breaks the rules)
 *   2 = COULD-NOT-MEASURE  (no script.json, no manifest, no slang lines)
 *
 * Human table on stdout, one json verdict as the last stdout line — same
 * convention as tests/gate.mjs and scripts/nostalgia_check.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

export const CONTRACT = 'humanize-v1';
export const VERDICT = { PASS: 'PASS', FAIL: 'FAIL', COULD_NOT_MEASURE: 'COULD-NOT-MEASURE' };
export const EXIT = { PASS: 0, FAIL: 1, COULD_NOT_MEASURE: 2 };

// ---------------------------------------------------------------------------
// Rule tables
// ---------------------------------------------------------------------------

/**
 * Drawn from Wikipedia's "signs of AI writing" (WikiProject AI Cleanup) and the
 * marketing-copy tells that read as 2026, not 1984. Each entry is word-bounded
 * and case-insensitive so "app" cannot match "happenin'" and "EV" cannot match
 * "every".
 */
export const BANNED_PHRASES = [
  { id: 'leverage', pattern: /\bleverag(?:e|ed|es|ing)\b/i, label: 'leverage' },
  { id: 'elevate', pattern: /\belevat(?:e|ed|es|ing)\b/i, label: 'elevate' },
  { id: 'unleash', pattern: /\bunleash(?:ed|es|ing)?\b/i, label: 'unleash' },
  { id: 'seamless', pattern: /\bseamless(?:ly)?\b/i, label: 'seamless' },
  { id: 'vibrant', pattern: /\bvibrant(?:ly)?\b/i, label: 'vibrant' },
  { id: 'journey', pattern: /\bjourneys?\b/i, label: 'journey' },
  { id: 'testament', pattern: /\btestament\b/i, label: 'testament' },
  { id: 'tapestry', pattern: /\btapestry\b/i, label: 'tapestry' },
  { id: 'delve', pattern: /\bdelv(?:e|ed|es|ing)\b/i, label: 'delve' },
  { id: 'landscape-of', pattern: /\bthe\s+\w+\s+landscape\b/i, label: 'the ... landscape' },
  { id: 'at-the-end-of-the-day', pattern: /\bat\s+the\s+end\s+of\s+the\s+day\b/i, label: 'at the end of the day' },
  { id: 'when-it-comes-to', pattern: /\bwhen\s+it\s+comes\s+to\b/i, label: 'when it comes to' },
  { id: 'look-no-further', pattern: /\blook\s+no\s+further\b/i, label: 'look no further' },
  { id: 'dive-into', pattern: /\b(?:dive|diving|dive\s+deep)\s+into\b/i, label: 'dive into' },
  { id: 'lets-dive-in', pattern: /\blet'?s\s+dive\s+in\b/i, label: "let's dive in" },
  { id: 'game-changer', pattern: /\bgame[\s-]?changers?\b/i, label: 'game-changer' },
  { id: 'not-just-x-but-y', pattern: /\bnot\s+just\s+(?:a|an|the|about|another|any)?\s*[^.!?;]{1,48}?\s+but\s+(?:also\s+)?\w/i, label: 'not just X but Y' },
  { id: 'it-isnt-just', pattern: /\bit'?s\s+not\s+just\s+(?:a|an)\s+\w+[^.!?;]{0,40}\bit'?s\b/i, label: "it's not just a X, it's Y" },
  { id: 'fast-paced-world', pattern: /\bin\s+today'?s\s+[\w\s-]{0,24}world\b/i, label: "in today's ... world" },
  { id: 'elevate-your', pattern: /\belevate\s+your\s+\w+/i, label: 'elevate your ...' },
  { id: 'unlock-potential', pattern: /\bunlock(?:ing)?\s+(?:the\s+)?(?:full\s+)?potential\b/i, label: 'unlock potential' },
  { id: 'pushes-boundaries', pattern: /\bpush(?:es|ing)?\s+(?:the\s+)?boundar(?:y|ies)\b/i, label: 'push the boundaries' },
  { id: 'boasts', pattern: /\bboast(?:s|ing)?\b/i, label: 'boasts' },
  { id: 'stands-as', pattern: /\bstands?\s+as\s+a\s+\w+/i, label: 'stands as a ...' },
  { id: 'utmost', pattern: /\butmost\b/i, label: 'utmost' },
  { id: 'pivotal', pattern: /\bpivotal\b/i, label: 'pivotal' },
  { id: 'bustling', pattern: /\bbustling\b/i, label: 'bustling' },
  { id: 'nestled', pattern: /\bnestled\b/i, label: 'nestled' },
  { id: 'meticulous', pattern: /\bmeticulous(?:ly)?\b/i, label: 'meticulous' },
  { id: 'underscores', pattern: /\bunderscor(?:e|es|ed|ing)\b/i, label: 'underscores' },
  { id: 'in-conclusion', pattern: /\bin\s+conclusion\b/i, label: 'in conclusion' },
  { id: 'overall-comma', pattern: /^\s*\boverall\b\s*,/i, label: 'Overall, ...' }
];

/**
 * Words that did not exist yet (or meant something else) on these streets in
 * 1979-1988. Matched on word boundaries — "app" must not fire on "happenin'".
 */
export const MODERN_TOKENS = [
  { id: 'smartphone', pattern: /\bsmart\s?-?phones?\b/i, label: 'smartphone' },
  { id: 'wifi', pattern: /\bwi-?fi\b/i, label: 'wifi' },
  { id: 'app', pattern: /\bapps?\b/i, label: 'app' },
  { id: 'streaming', pattern: /\bstream(?:ing|ed)?\b/i, label: 'streaming' },
  { id: 'selfie', pattern: /\bselfies?\b/i, label: 'selfie' },
  { id: 'podcast', pattern: /\bpodcasts?\b/i, label: 'podcast' },
  { id: 'crypto', pattern: /\bcrypto\b|\bbitcoin\b|\bnft\b/i, label: 'crypto' },
  { id: 'ev', pattern: /\bevs?\b|\belectric\s+(?:car|vehicle|suv)\b|\btesla\b/i, label: 'EV / Tesla' },
  { id: 'drone', pattern: /\bdrone[sd]?\b/i, label: 'drone' },
  { id: 'laptop', pattern: /\blaptops?\b/i, label: 'laptop' },
  { id: 'internet', pattern: /\b(?:the\s+)?internet\b|\bonline\b|\bwebsite\b|\bweb\b/i, label: 'internet' },
  { id: 'email', pattern: /\be-?mails?\b|\btexting\b|\bsms\b/i, label: 'email / texting' },
  { id: 'social', pattern: /\binstagram\b|\btiktok\b|\bsocial\s+media\b|\bhashtag\b|\bviral\b/i, label: 'social media' },
  { id: 'gps', pattern: /\bgps\b|\bgps\b|\bgoogle\s+maps\b|\bnavigate\b/i, label: 'GPS' },
  { id: 'uber', pattern: /\buber\b|\blyft\b|\brideshare\b/i, label: 'ride-share' },
  { id: 'vr', pattern: /\bvirtual\s+reality\b|\bvr\b|\bmetaverse\b/i, label: 'VR' },
  { id: 'gig', pattern: /\bgig\s+economy\b|\bstartup\b|\bstart-up\b/i, label: 'gig economy' },
  { id: 'influencer', pattern: /\binfluencers?\b|\bcontent\s+creator\b/i, label: 'influencer' },
  { id: 'reboot', pattern: /\breboot\b|\bremaster(?:ed)?\b/i, label: 'reboot / remaster' }
];

/** A line may legitimately name a modern thing in order to contrast with it. */
export const ERA_CONTRAST = /\b(?:before|pre|long\s+before|way\s+back\s+before|back\s+when|nobody\s+had)\b[\w\s',-]{0,40}$/i;

export const RHYTHM = {
  minConsecutive: 3, // 3+ lines = a pattern, 2 = coincidence
  sameOpeningWord: true,
  sameSyllableCount: true
};

// ---------------------------------------------------------------------------
// Pure text analysis
// ---------------------------------------------------------------------------

export function normalizeLine(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** First spoken word, lowercased, punctuation stripped — null for empty lines. */
export function openingWord(text) {
  const m = normalizeLine(text).match(/^["'(]*([A-Za-z][A-Za-z'-]*)/);
  return m ? m[1].toLowerCase().replace(/[^a-z'-]/g, '') : null;
}

/** Vowel-group heuristic: good to +/-1, which is all a rhythm check needs. */
export function syllableCount(text) {
  const words = normalizeLine(text).toLowerCase().match(/[a-z']+/g) || [];
  let total = 0;
  for (const w of words) {
    if (w.length <= 2) { total += 1; continue; }
    const groups = w.match(/[aeiouy]+/g) || [];
    let n = groups.length;
    if (/e$/.test(w) && !/[aeiouy]e$/.test(w) && n > 1) n -= 1; // silent e
    if (/le$/.test(w) && n > 1) n += 0;
    total += Math.max(1, n);
  }
  return total;
}

export function findBannedPhrases(text) {
  const line = normalizeLine(text);
  const hits = [];
  for (const rule of BANNED_PHRASES) {
    const m = line.match(rule.pattern);
    if (m) hits.push({ rule: rule.id, label: m[0] || rule.label, index: m.index || 0 });
  }
  return dedupeByIds(line, hits);
}

export function findModernTokens(text, opts = {}) {
  const raw = normalizeLine(text);
  const hits = [];
  for (const rule of MODERN_TOKENS) {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : rule.pattern.flags + 'g');
    for (const m of raw.matchAll(re)) {
      const idx = m.index || 0;
      const contrast = ERA_CONTRAST.test(raw.slice(Math.max(0, idx - 48), idx));
      hits.push({ rule: rule.id, label: m[0], index: idx, eraContrast: contrast });
    }
  }
  // one hit per token id is enough to make the point
  const seen = new Set();
  return hits.filter((h) => (seen.has(h.rule) ? false : (seen.add(h.rule), true)));
}

/** "Wow!!! Do it!!" — two marks inside one sentence, or 4+ across the line. */
export function exclamationViolations(text) {
  const line = normalizeLine(text);
  const total = (line.match(/!/g) || []).length;
  const sentences = line.split(/(?<=[.!?])\s+/);
  const chained = sentences.filter((s) => (s.match(/!/g) || []).length >= 2);
  const adjacent = /!!/.test(line);
  const violations = [];
  if (adjacent) violations.push({ rule: 'exclaim-chain', label: 'adjacent exclamation marks (!)' });
  for (const s of chained) violations.push({ rule: 'exclaim-chain', label: s.trim().slice(0, 60) });
  if (total >= 4 && violations.length === 0) {
    violations.push({ rule: 'exclaim-chain', label: `${total} exclamation marks in one line` });
  }
  return violations;
}

export function emDashPairs(text) {
  const line = normalizeLine(text);
  const n = (line.match(/\u2014|\s--\s/g) || []).length;
  return n >= 2 ? [{ rule: 'em-dash-pair', label: `${n} em dashes in one line` }] : [];
}

/**
 * Flat rhythm: RHYTHM.minConsecutive or more consecutive lines that open on the
 * same word, or that have identical syllable counts. Reported once per run.
 */
export function rhythmViolations(lines) {
  const out = [];
  const items = (lines || []).map((l, i) => ({
    index: i,
    key: l.key,
    text: normalizeLine(l.text),
    opening: openingWord(l.text),
    syllables: syllableCount(l.text)
  })).filter((l) => l.text.length > 0);

  const runs = [];
  let run = [];
  for (const it of items) {
    if (run.length && it.opening && run[0].opening === it.opening) run.push(it);
    else {
      if (run.length) runs.push(run);
      run = it.opening ? [it] : [];
    }
  }
  if (run.length) runs.push(run);
  for (const r of runs) {
    if (r.length >= RHYTHM.minConsecutive) {
      out.push({
        rule: 'same-opening-word',
        label: `${r.length} lines open on "${r[0].opening}"`,
        keys: r.map((x) => x.key),
        severity: 'error'
      });
    }
  }

  let runSyl = [];
  for (const it of items) {
    if (runSyl.length && runSyl[0].syllables === it.syllables) runSyl.push(it);
    else {
      if (runSyl.length) {
        if (runSyl.length >= RHYTHM.minConsecutive && runSyl[0].syllables >= 3) {
          out.push({
            rule: 'same-syllables',
            label: `${runSyl.length} lines at ${runSyl[0].syllables} syllables`,
            keys: runSyl.map((x) => x.key),
            severity: 'error'
          });
        }
      }
      runSyl = [it];
    }
  }
  if (runSyl.length >= RHYTHM.minConsecutive && runSyl[0].syllables >= 3) {
    out.push({
      rule: 'same-syllables',
      label: `${runSyl.length} lines at ${runSyl[0].syllables} syllables`,
      keys: runSyl.map((x) => x.key),
      severity: 'error'
    });
  }
  return out;
}

function dedupeByIds(line, hits) {
  const seen = new Set();
  return hits.filter((h) => (seen.has(h.rule) ? false : (seen.add(h.rule), true)));
}

/**
 * Check one ordered list of lines (a "track"). Returns violations + warnings.
 * @param {Array<{key?: string, text: string}>} entries
 * @param {{source: string, checkRhythm?: boolean}} meta
 */
export function checkTrack(entries, meta = {}) {
  const source = meta.source || 'unknown';
  const violations = [];
  const warnings = [];
  const lines = (entries || []).filter((e) => e && typeof e.text === 'string' && e.text.trim());

  for (const e of lines) {
    const key = e.key || e.id || null;
    for (const h of findBannedPhrases(e.text)) {
      violations.push({ source, key, rule: h.rule, detail: h.label, line: e.text });
    }
    for (const h of findModernTokens(e.text)) {
      const rec = { source, key, rule: 'anachronism:' + h.rule, detail: h.label, line: e.text };
      if (h.eraContrast) warnings.push({ ...rec, code: 'era-contrast' });
      else violations.push(rec);
    }
    for (const h of exclamationViolations(e.text)) {
      violations.push({ source, key, rule: h.rule, detail: h.label, line: e.text });
    }
    for (const h of emDashPairs(e.text)) {
      violations.push({ source, key, rule: h.rule, detail: h.label, line: e.text });
    }
  }

  if (meta.checkRhythm !== false) {
    for (const r of rhythmViolations(lines)) {
      violations.push({
        source,
        key: (r.keys || []).slice(0, 3).join(','),
        rule: r.rule,
        detail: r.label,
        line: (r.keys || []).join(' -> ')
      });
    }
  }

  return { source, violations, warnings, lines: lines.length };
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

export function buildVerdict(input) {
  const tracks = input.tracks || [];
  const violations = tracks.flatMap((t) => t.violations);
  const warnings = tracks.flatMap((t) => t.warnings);
  const measured = tracks.reduce((n, t) => n + t.lines, 0);
  const notes = input.notes || [];
  const blocking = input.blocking || [];

  let verdict;
  let exit;
  if (blocking.length > 0 || measured === 0) {
    verdict = VERDICT.COULD_NOT_MEASURE;
    exit = EXIT.COULD_NOT_MEASURE;
  } else if (violations.length > 0) {
    verdict = VERDICT.FAIL;
    exit = EXIT.FAIL;
  } else {
    verdict = VERDICT.PASS;
    exit = EXIT.PASS;
  }

  const byRule = {};
  for (const v of violations) byRule[v.rule] = (byRule[v.rule] || 0) + 1;

  return {
    contract: CONTRACT,
    verdict,
    exit,
    counts: {
      tracks: tracks.length,
      linesMeasured: measured,
      violations: violations.length,
      warnings: warnings.length
    },
    byRule,
    sources: tracks.map((t) => ({ source: t.source, lines: t.lines })),
    violations,
    warnings,
    notes,
    blocking
  };
}

// ---------------------------------------------------------------------------
// Loading (impure)
// ---------------------------------------------------------------------------

export function loadScriptEntries(root = REPO) {
  const scriptPath = path.join(root, 'assets', 'voice_human', 'script.json');
  if (fs.existsSync(scriptPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(scriptPath, 'utf8'));
      const list = Array.isArray(j) ? j : Object.entries(j).map(([k, v]) => ({ key: k, text: typeof v === 'string' ? v : v && v.text }));
      return { source: 'assets/voice_human/script.json', entries: list.map((e) => ({ key: e.key, text: e.text || '' })) };
    } catch {
      return { source: 'assets/voice_human/script.json', entries: [], error: 'unreadable' };
    }
  }
  const manifestPath = path.join(root, 'assets', 'voice', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const entries = Object.entries(j)
        .filter(([, v]) => v && typeof v.text === 'string')
        .map(([k, v]) => ({ key: k, text: v.text }));
      return { source: 'assets/voice/manifest.json (legacy fallback)', entries };
    } catch {
      return { source: 'assets/voice/manifest.json', entries: [], error: 'unreadable' };
    }
  }
  return { source: 'none', entries: [], error: 'no script.json and no manifest.json' };
}

export function loadSlangEntries(root = REPO) {
  const dir = path.join(root, 'data', 'nostalgia');
  const out = [];
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return { source: 'data/nostalgia/*.json', entries: [], error: 'no nostalgia packs' };
  }
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const s of j.slang || []) {
        if (s && typeof s.line === 'string') out.push({ key: `${j.pack || f}:${s.id || 'slang'}`, text: s.line });
      }
    } catch { /* a broken pack is nostalgia_check's problem */ }
  }
  return { source: 'data/nostalgia/*.json slang', entries: out };
}

export function runCheck(opts = {}) {
  const root = opts.root || REPO;
  const notes = [];
  const blocking = [];
  const tracks = [];

  const script = opts.script || loadScriptEntries(root);
  if (script.error) blocking.push(`${script.source}: ${script.error}`);
  else {
    // rhythm only makes sense over the ordered spoken script
    tracks.push(checkTrack(script.entries, { source: script.source, checkRhythm: true }));
    if (script.source.includes('legacy')) notes.push('human script.json absent — measuring legacy manifest text');
  }

  const slang = opts.slang || loadSlangEntries(root);
  if (slang.error) notes.push(`${slang.source}: ${slang.error}`);
  else {
    // slang lines are a glossary, not a delivered sequence: no rhythm check
    tracks.push(checkTrack(slang.entries, { source: slang.source, checkRhythm: false }));
  }

  const verdict = buildVerdict({ tracks, notes, blocking });
  verdict.rhythmThreshold = RHYTHM.minConsecutive;
  return verdict;
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export function formatTable(v) {
  const lines = [];
  lines.push('HUMANIZE GATE — ' + CONTRACT);
  lines.push('-'.repeat(78));
  for (const s of v.sources) lines.push(`  ${s.source}: ${s.lines} lines`);
  lines.push(`violations ${v.counts.violations}   warnings/era-contrast ${v.counts.warnings}   lines measured ${v.counts.linesMeasured}`);
  if (v.counts.violations) {
    lines.push('');
    lines.push('VIOLATIONS');
    for (const x of v.violations) {
      lines.push(`  x [${x.rule}] ${x.key || '-'}`);
      lines.push(`      ${x.detail}`);
      lines.push(`      "${String(x.line).slice(0, 96)}"`);
    }
  }
  if (v.counts.warnings) {
    lines.push('');
    lines.push('WARNINGS (era-contrast — modern word used to name the thing that came later)');
    for (const w of v.warnings) {
      lines.push(`  ! [${w.rule}] ${w.key || '-'} :: "${w.detail}" in "${String(w.line).slice(0, 80)}"`);
    }
  }
  if (v.notes.length) { lines.push(''); for (const n of v.notes) lines.push('  - ' + n); }
  lines.push('-'.repeat(78));
  lines.push(`VERDICT ${v.verdict} (exit ${v.exit})`);
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Self-test: plant five violations, expect FAIL
// ---------------------------------------------------------------------------

export function selftest() {
  const plant = [
    { key: 'planted_banned', text: 'We leverage the whole block to elevate your game.' },
    { key: 'planted_modern', text: 'Grab your smartphone and pull up the app.' },
    { key: 'planted_exclaim', text: 'Come on!! Step up now!!' },
    { key: 'planted_opening_a', text: 'Fresh kicks on the stoop.' },
    { key: 'planted_opening_b', text: 'Fresh chalk on the box.' },
    { key: 'planted_opening_c', text: 'Fresh tar down the street.' },
    { key: 'planted_rhythm_1', text: 'The ball rolled under the car again.' },
    { key: 'planted_rhythm_2', text: 'The chalk washed off in the rain.' },
    { key: 'planted_rhythm_3', text: 'The game stopped when the streetlight came on.' }
  ];
  const track = checkTrack(plant, { source: 'selftest:plants', checkRhythm: true });
  const verdict = buildVerdict({ tracks: [track] });

  const found = new Set(track.violations.flatMap((v) => [v.rule, v.rule.replace(/^anachronism:/, '')]));
  const checks = {
    bannedPhrase: track.violations.some((v) => ['leverage', 'elevate'].includes(v.rule)),
    modernToken: track.violations.some((v) => v.rule === 'anachronism:smartphone' || v.rule === 'anachronism:app'),
    exclaimChain: track.violations.some((v) => v.rule === 'exclaim-chain'),
    sameOpeningWord: track.violations.some((v) => v.rule === 'same-opening-word'),
    sameSyllables: track.violations.some((v) => v.rule === 'same-syllables'),
    verdictFail: verdict.verdict === 'FAIL' && verdict.exit === 1
  };
  const plantedCount = Object.entries(checks).filter(([k]) => k !== 'verdictFail').length;
  const caught = Object.entries(checks).filter(([k, val]) => k !== 'verdictFail' && val).length;
  const pass = caught === plantedCount && checks.verdictFail;

  return {
    selftest: pass ? 'PASS' : 'FAIL',
    exit: pass ? EXIT.PASS : EXIT.FAIL,
    planted: plantedCount,
    caught,
    checks,
    verdict: verdict.verdict,
    exitCode: verdict.exit,
    violations: verdict.counts.violations,
    rules: [...found].sort()
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export function main(argv = process.argv.slice(2)) {
  const args = { json: argv.includes('--json'), selftest: argv.includes('--selftest') };

  if (args.selftest) {
    const st = selftest();
    if (!args.json) {
      process.stdout.write('HUMANIZE GATE SELFTEST\n');
      process.stdout.write(`  planted ${st.planted} violations, caught ${st.caught}\n`);
      for (const [k, v] of Object.entries(st.checks)) process.stdout.write(`  ${v ? 'CAUGHT' : 'MISS  '}  ${k}\n`);
      process.stdout.write(`  verdict ${st.verdict} (exit ${st.exitCode})\n`);
      process.stdout.write(`SELFTEST ${st.selftest}\n`);
    }
    process.stdout.write(JSON.stringify(st) + '\n');
    return st.exit;
  }

  const verdict = runCheck({});
  if (!args.json) process.stdout.write(formatTable(verdict));
  process.stdout.write(JSON.stringify(verdict) + '\n');
  return verdict.exit;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) process.exitCode = main();
