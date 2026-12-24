/**
 * The three gameplay guards that the browser release gate proves behaviourally,
 * checked here as cheap always-on source assertions.
 *
 * Why both: the browser gate (tests/gameplay-ui.test.mjs) is the real proof, but it
 * needs puppeteer-core, a chromium binary and 300+ seconds, so it is deliberately
 * out of the unit sweep. These tests are the floor that runs in every sweep and
 * goes red the moment one of the three guards is deleted from index.html.
 *
 * Each guard ships with a planted-defect proof, per the house rule that a check
 * that has never failed is not a check.
 *
 *   node --test tests/gameplay-guards.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');

const inlineBlocks = (source) => {
  const blocks = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(source)) !== null) blocks.push(m[1]);
  return blocks;
};
const inlineSource = (source) => inlineBlocks(source).join('\n');

// ---------------------------------------------------------------- guard 1
// Native key repeat is not a player action. Without this guard, holding Enter on
// the Flick button activated it once per OS repeat: measured on f042fae, one
// 600 ms hold produced 16 activations and +10,720 points in 4-Square.
function hasKeyRepeatGuard(source) {
  const src = inlineSource(source);
  const listener = /addEventListener\(\s*['"]keydown['"][\s\S]{0,600}?\}\s*,\s*true\s*\)/.exec(src);
  if (!listener) return false;
  const body = listener[0];
  return /\.repeat\b/.test(body) &&
    /preventDefault\s*\(\s*\)/.test(body) &&
    /BUTTON/.test(body) &&
    /(arcade-cabinet|cabinet-controls|mode-tabs)/.test(body);
}

test('the cabinet swallows native key repeat, so one press stays one action', () => {
  assert.equal(hasKeyRepeatGuard(html), true,
    'index.html must ignore repeated keydowns on cabinet buttons (see the measured double-activation on f042fae)');
});

test('the key-repeat guard check can fail (planted-defect proof)', () => {
  const planted = html.replace(/if \(!e\.repeat \|\| e\.isComposing\) return;/, 'if (false) return;');
  assert.notEqual(planted, html, 'the planted defect must actually change the source');
  assert.equal(hasKeyRepeatGuard(planted), false, 'removing the repeat check must turn the guard red');
});

// ---------------------------------------------------------------- guard 2
// A run restart in the same tab. Before this, "Fresh Chalk" re-racked the round but
// kept the score, so the only way to start a clean run was to reload the page.
const startOverButton = /<button[^>]*id="btnStartOver"[^>]*onclick="startOverRun\(\)"/i;

function hasRestartControl(source) {
  if (!startOverButton.test(source)) return false;
  const fn = /function startOverRun\s*\(\s*\)\s*\{[\s\S]*?\n {4}\}/.exec(inlineSource(source));
  if (!fn) return false;
  const body = fn[0];
  const zeroesScore = /\bscore\s*=\s*0\s*;/.test(body);
  const zeroesStreak = /\bstreak\s*=\s*0\s*;/.test(body);
  const movesEngagementBaseline = /lastScore\s*=\s*0/.test(body);
  const resetsRound = /resetCurrentGame\s*\(\s*\)/.test(body);
  return zeroesScore && zeroesStreak && movesEngagementBaseline && resetsRound;
}

test('a run restart exists in the same tab and puts the score back to zero', () => {
  assert.equal(hasRestartControl(html), true,
    'index.html must carry #btnStartOver wired to startOverRun(), which zeroes score, streak and the round');
});

test('the run restart also moves the engagement baseline, or the next hit pays nothing', () => {
  const body = /function startOverRun\s*\(\s*\)\s*\{[\s\S]*?\n {4}\}/.exec(inlineSource(html));
  assert.ok(body, 'startOverRun must exist');
  assert.match(body[0], /lastScore\s*=\s*0/, 'the engagement strip multiplies a delta against its own lastScore baseline');
});

test('the run-restart check can fail (planted-defect proof)', () => {
  const planted = html.replace(/score = 0;\s*\r?\n\s*streak = 0;/, 'streak = 0;');
  assert.notEqual(planted, html, 'the planted defect must actually change the source');
  assert.equal(hasRestartControl(planted), false, 'a restart that keeps the score must turn the guard red');
});

// ---------------------------------------------------------------- guard 3
// Landscape phones: the play canvas is 448px tall, a phone on its side is ~390px,
// so the surface a player drags on could not be on screen at all (measured on
// f042fae at 844x390: canvas rect [62,-29,782,419] inside a 390px viewport).
function hasShortViewportRule(source) {
  const rule = /@media\s*\(max-height:\s*5[0-9]0px\)\s*\{[\s\S]*?canvas#arcadeCanvas\s*\{[\s\S]*?\}/.exec(source);
  if (!rule) return false;
  const body = rule[0];
  return /aspect-ratio:\s*720\s*\/\s*448/.test(body) && /max-height:\s*calc\(100vh/.test(body);
}

test('a short viewport caps the playfield to the screen with its aspect held', () => {
  assert.equal(hasShortViewportRule(html), true,
    'index.html must cap canvas#arcadeCanvas by viewport height on landscape phones without squashing the 3D street');
});

test('the short-viewport rule check can fail (planted-defect proof)', () => {
  const planted = html.replace(/max-height:\s*calc\(100vh - 118px\) !important;/g, 'max-height: 448px !important;');
  assert.notEqual(planted, html, 'the planted defect must actually change the source');
  assert.equal(hasShortViewportRule(planted), false, 'a canvas that cannot shrink must turn the rule red');
});

test("the short-viewport breakpoint is a real bound, not a tautology", () => {
  // Reviewer finding 2026-12-23: the previous assertion built "5" + one digit + "0",
  // so it could only ever produce 500-590 and compared it to 844 — it could not fail.
  // Parse the actual number, then prove the bound rejects a taller breakpoint.
  const parse = (src) => {
    const m = /@media\s*\(max-height:\s*(\d+)px\)/.exec(src);
    return m ? Number(m[1]) : null;
  };
  const actual = parse(html);
  assert.ok(actual !== null, 'the short-viewport query must exist');
  assert.ok(actual <= 600, `breakpoint must fire well below a portrait phone (got ${actual}px)`);

  const planted = html.replace(/@media\s*\(max-height:\s*\d+px\)/, '@media (max-height: 744px)');
  assert.notEqual(planted, html, 'the planted breakpoint must actually change the source');
  const plantedPx = parse(planted);
  assert.equal(plantedPx <= 600, false, `a ${plantedPx}px breakpoint must be rejected — proves the bound can fail`);
});
