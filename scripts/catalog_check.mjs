#!/usr/bin/env node
/**
 * Catalog gate — the "N-in-1" number must be the same everywhere, and true.
 * ---------------------------------------------------------------------------
 * This shipped as 3-in-1 in the manifest and 5-in-1 on the page at the same
 * time, twice, because the number was typed by hand into seven different files.
 * So the number is not copied here either: it is DERIVED from the code, then
 * every claim is checked against it.
 *
 *   truth  = the mode list in assets/systems.js (MODES) — the whitelist the
 *            game actually runs; any other value falls back to skully
 *   must agree with truth:
 *     - index.html's [data-mode] tab set
 *     - the per-game art set assets/game_<mode>.jpg
 *   every "N-in-1" / "N in 1" string in the shipped files must equal truth.
 *
 *   node scripts/catalog_check.mjs             # gate the real repo
 *   node scripts/catalog_check.mjs --selftest   # prove the gate goes red
 *   node scripts/catalog_check.mjs --json
 *
 * Exit codes: 0 PASS, 1 FAIL, 2 COULD-NOT-MEASURE.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

export const CONTRACT = 'catalog-v1';
export const VERDICT = { PASS: 'PASS', FAIL: 'FAIL', COULD_NOT_MEASURE: 'COULD-NOT-MEASURE' };
export const EXIT = { PASS: 0, FAIL: 1, COULD_NOT_MEASURE: 2 };

/** Files that carry a user-visible or machine-readable count claim. */
export const CLAIM_FILES = [
  'manifest.json',
  '.well-known/mcp.json',
  'api/tools.json',
  'design-tokens.dtcg.json',
  'assets/sharecard.js',
  'assets/engagement.js',
  'index.html'
];

const COUNT_RE = /(\d+)\s*(?:-|–|\s)\s*in\s*(?:-|\s)?\s*1\b/gi;

export function findCountClaims(text) {
  const out = [];
  COUNT_RE.lastIndex = 0;
  for (const m of String(text || '').matchAll(COUNT_RE)) {
    out.push({ claim: m[0].replace(/\s+/g, ' ').trim(), value: Number(m[1]), index: m.index });
  }
  return out;
}

/** Pulls the JS string literals out of `const MODES = [...]`. */
export function parseModes(systemsJs) {
  const m = /MODES\s*=\s*\[([\s\S]*?)\]/.exec(String(systemsJs || ''));
  if (!m) return null;
  const modes = [...m[1].matchAll(/['"]([a-z0-9_-]+)['"]/gi)].map((x) => x[1].toLowerCase());
  return modes.length ? modes : null;
}

export function parseTabs(html) {
  return [...String(html || '').matchAll(/data-mode="([a-z0-9_-]+)"/gi)].map((m) => m[1].toLowerCase());
}

export function parseArtModes(files) {
  return (files || [])
    .map((f) => /(?:^|[\\/])game_([a-z0-9_-]+)\.jpg$/i.exec(f))
    .filter(Boolean)
    .map((m) => m[1].toLowerCase());
}

const uniqSorted = (a) => [...new Set(a)].sort();

/** Pure core: everything the gate decides, from supplied content. */
export function evaluate({ systemsJs, html, artFiles, claims }) {
  const failures = [];
  const modes = parseModes(systemsJs);
  if (!modes) {
    return { fatal: 'assets/systems.js has no parsable MODES list', failures, truth: null };
  }
  const truth = uniqSorted(modes);
  if (truth.length !== modes.length) failures.push(`MODES lists a duplicate mode: [${modes.join(', ')}]`);

  const tabs = uniqSorted(parseTabs(html));
  if (tabs.length === 0) failures.push('index.html has no [data-mode] tabs — cannot confirm the catalog is playable');
  const missingTabs = truth.filter((m) => !tabs.includes(m));
  const extraTabs = tabs.filter((m) => !truth.includes(m));
  if (missingTabs.length) failures.push(`index.html is missing a tab for: ${missingTabs.join(', ')}`);
  if (extraTabs.length) failures.push(`index.html offers a mode the engine does not run: ${extraTabs.join(', ')}`);

  const art = uniqSorted(parseArtModes(artFiles));
  const missingArt = truth.filter((m) => !art.includes(m));
  if (missingArt.length) failures.push(`no game art for: ${missingArt.join(', ')} (expected assets/game_<mode>.jpg)`);

  const n = truth.length;
  const claimHits = [];
  for (const { file, text } of claims || []) {
    for (const c of findCountClaims(text)) {
      claimHits.push({ file, ...c });
      if (c.value !== n) {
        failures.push(`${file} claims "${c.claim}" but ${n} games ship (${truth.join(', ')})`);
      }
    }
  }

  return { fatal: null, failures, truth, tabs, art, count: n, claims: claimHits };
}

export function load(root = REPO) {
  const read = (rel) => {
    try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; }
  };
  const systemsJs = read('assets/systems.js');
  const html = read('index.html');
  if (!systemsJs || !html) return { error: 'assets/systems.js or index.html is missing' };

  let artFiles = [];
  try {
    artFiles = fs.readdirSync(path.join(root, 'assets')).filter((f) => /^game_.*\.jpg$/i.test(f));
  } catch { /* reported as a failure by evaluate() */ }

  const claims = [];
  for (const rel of CLAIM_FILES) {
    const text = read(rel);
    if (text === null) continue; // an absent optional file is not a claim
    claims.push({ file: rel, text });
  }
  return { systemsJs, html, artFiles, claims };
}

export function run({ root = REPO } = {}) {
  const loaded = load(root);
  if (loaded.error) {
    return { contract: CONTRACT, verdict: VERDICT.COULD_NOT_MEASURE, exit: EXIT.COULD_NOT_MEASURE, blocking: [loaded.error], failures: [], claims: [] };
  }
  const res = evaluate(loaded);
  if (res.fatal) {
    return { contract: CONTRACT, verdict: VERDICT.COULD_NOT_MEASURE, exit: EXIT.COULD_NOT_MEASURE, blocking: [res.fatal], failures: [], claims: [] };
  }
  if (res.claims.length === 0) {
    return {
      contract: CONTRACT,
      verdict: VERDICT.COULD_NOT_MEASURE,
      exit: EXIT.COULD_NOT_MEASURE,
      blocking: ['no "N-in-1" claim found in any shipped file — nothing to verify'],
      failures: [],
      claims: []
    };
  }
  const verdict = res.failures.length ? VERDICT.FAIL : VERDICT.PASS;
  return {
    contract: CONTRACT,
    verdict,
    exit: EXIT[verdict === VERDICT.PASS ? 'PASS' : 'FAIL'],
    count: res.count,
    modes: res.truth,
    tabs: res.tabs,
    art: res.art,
    claims: res.claims,
    failures: res.failures,
    blocking: []
  };
}

/** Plants five defects; each must turn the gate red on its own. */
export function selftest() {
  const systems = "var MODES = ['skully', 'foursquare', 'stoopball', 'marbles', 'jacks'];";
  const html = '<button data-mode="skully"></button><button data-mode="foursquare"></button>' +
    '<button data-mode="stoopball"></button><button data-mode="marbles"></button><button data-mode="jacks"></button>' +
    '<p>5-in-1 Street Arcade</p>';
  const art = ['game_skully.jpg', 'game_foursquare.jpg', 'game_stoopball.jpg', 'game_marbles.jpg', 'game_jacks.jpg'];
  const good = [{ file: 'manifest.json', text: '{"name":"Street Classics: 5-in-1 Street Game Arcade"}' }];

  const plants = [];
  const base = evaluate({ systemsJs: systems, html, artFiles: art, claims: good });
  plants.push({ id: 'clean-catalog-passes', caught: base.failures.length === 0 && base.count === 5, detail: base.failures.join('; ') });

  const stale = evaluate({ systemsJs: systems, html, artFiles: art, claims: [{ file: 'manifest.json', text: '"Street Classics: 3-in-1 Street Game Arcade"' }] });
  plants.push({ id: 'stale-3-in-1-claim', caught: stale.failures.some((f) => /claims "3-in-1"/.test(f)), detail: stale.failures.join('; ') });

  const fourModes = systems.replace("'jacks'", '');
  const shortEngine = evaluate({ systemsJs: fourModes, html, artFiles: art, claims: good });
  plants.push({ id: 'engine-drops-a-mode', caught: shortEngine.failures.some((f) => /offers a mode the engine does not run/.test(f)), detail: shortEngine.failures.join('; ') });

  const twoTabs = evaluate({ systemsJs: systems, html: '<button data-mode="skully"></button><p>5-in-1</p>', artFiles: art, claims: good });
  plants.push({ id: 'ui-drops-three-tabs', caught: twoTabs.failures.some((f) => /missing a tab for/.test(f)), detail: twoTabs.failures.join('; ') });

  const noArtForJacks = evaluate({ systemsJs: systems, html, artFiles: art.filter((f) => f !== 'game_jacks.jpg'), claims: good });
  plants.push({ id: 'missing-game-art', caught: noArtForJacks.failures.some((f) => /no game art for: jacks/.test(f)), detail: noArtForJacks.failures.join('; ') });

  const duplicate = evaluate({ systemsJs: "var MODES = ['skully','skully'];", html, artFiles: art, claims: good });
  plants.push({ id: 'duplicate-mode', caught: duplicate.failures.some((f) => /duplicate mode/.test(f)), detail: duplicate.failures.join('; ') });

  const caught = plants.filter((p) => p.caught).length;
  const pass = caught === plants.length;
  return { selftest: pass ? 'PASS' : 'FAIL', exit: pass ? EXIT.PASS : EXIT.FAIL, plants, caught, total: plants.length };
}

export function formatTable(v) {
  const lines = [];
  lines.push('CATALOG GATE — ' + CONTRACT);
  lines.push('-'.repeat(78));
  if (v.count) {
    lines.push(`  games that ship: ${v.count}  (${v.modes.join(', ')})`);
    lines.push(`  index.html tabs: ${v.tabs.length}   game art files: ${v.art.length}`);
    lines.push('');
    lines.push('  count claims found:');
    for (const c of v.claims) lines.push(`    ${c.file}: "${c.claim}"`);
  }
  if (v.blocking.length) { lines.push(''); for (const b of v.blocking) lines.push('  ! ' + b); }
  if (v.failures.length) {
    lines.push('');
    lines.push('FAILURES');
    for (const f of v.failures) lines.push('  x ' + f);
  }
  lines.push('-'.repeat(78));
  lines.push(`VERDICT ${v.verdict} (exit ${v.exit})`);
  return lines.join('\n') + '\n';
}

export function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  if (argv.includes('--selftest')) {
    const st = selftest();
    if (!json) {
      process.stdout.write('CATALOG GATE SELFTEST\n');
      for (const p of st.plants) process.stdout.write(`  ${p.caught ? 'CAUGHT' : 'MISS  '}  ${p.id}${p.caught ? '' : ' => ' + p.detail}\n`);
      process.stdout.write(`  caught ${st.caught}/${st.total}\nSELFTEST ${st.selftest}\n`);
    }
    process.stdout.write(JSON.stringify(st) + '\n');
    return st.exit;
  }
  const verdict = run({});
  if (!json) process.stdout.write(formatTable(verdict));
  process.stdout.write(JSON.stringify(verdict) + '\n');
  return verdict.exit;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) process.exitCode = main();
