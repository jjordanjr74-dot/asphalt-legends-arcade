/**
 * Regression tests for the three defects found by the external reviewer (Codex) on
 * 2026-12-22. Each one fails against the code as it shipped, and passes after the fix.
 *
 * Failure shapes these lock in:
 *  1. Inherited object keys ("constructor", "__proto__", "__proto__") passing a
 *     name->value whitelist because the lookup used truthiness instead of ownership.
 *  2. The same class in the share card's hood and badge maps.
 *  3. A mid-run score penalty (Marbles foul, -25) being treated as "run over", which
 *     banks the run early and again at the real end.
 *
 * Run: node --test tests/review-fixes.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Duel = require('../assets/duel.js');
const Card = require('../assets/sharecard.js');

const b64 = (obj) => Buffer.from(JSON.stringify(obj), 'binary')
  .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const POISON = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype'];

test('duel: an inherited object key never becomes a mode', () => {
  for (const key of POISON) {
    const res = Duel.fromUrl(b64({ v: 1, m: key, p: [[0, 1, 1]] }));
    if (!res.ok) continue;                       // rejecting the link outright is also correct
    assert.equal(typeof res.run.mode, 'string', `mode for "${key}" must be a string, got ${typeof res.run.mode}`);
    assert.ok(['skully', 'foursquare', 'stoopball', 'marbles', 'jacks'].includes(res.run.mode),
      `mode for "${key}" must be a real mode, got ${res.run.mode}`);
  }
});

test('duel: a poisoned mode cannot make a consumer throw', () => {
  for (const key of POISON) {
    const res = Duel.fromUrl(b64({ v: 1, m: key, p: [[0, 1, 1]] }));
    if (!res.ok) continue;
    assert.doesNotThrow(() => res.run.mode.toUpperCase(), `"${key}" produced a mode without toUpperCase`);
  }
});

test('sharecard: a poisoned hood falls back to brooklyn instead of throwing', () => {
  for (const key of POISON) {
    let out;
    assert.doesNotThrow(() => { out = Card.layout({ hood: key, score: 100 }); }, `hood "${key}" threw`);
    assert.equal(out.hood, 'brooklyn', `hood "${key}" resolved to ${out.hood}`);
  }
});

test('sharecard: a poisoned badge resolves to a real badge label', () => {
  const LABELS = ['NEW BLOCK BEST', 'GHOST DUEL', 'BLOCK PARTY', 'BLOCK RECORD'];
  for (const key of POISON) {
    let out;
    assert.doesNotThrow(() => { out = Card.layout({ badge: key, score: 100 }); }, `badge "${key}" threw`);
    // BADGES maps a key to a display string; an inherited key used to leak a Function here.
    assert.equal(typeof out.badge, 'string', `badge "${key}" leaked a ${typeof out.badge}`);
    assert.ok(LABELS.includes(out.badge), `badge "${key}" produced "${out.badge}"`);
    assert.notEqual(out.badgeKey, key, `badge "${key}" passed the whitelist`);
  }
});

test('sharecard: a valid badge still renders after the ownership check', () => {
  const out = Card.layout({ score: 100, badge: 'duel' });
  assert.equal(out.badgeKey, 'duel');
  assert.equal(out.badge, 'GHOST DUEL');
});

// The score-penalty defect lives in a closure (onScoreTick) and cannot be reached from a
// unit test without a DOM, so it is guarded at the source, the source-guard way.
test('engagement: a mid-run penalty does not finish the run', () => {
  const src = readFileSync(new URL('../assets/engagement.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /else if \(v\.score < live\.score\) \{\s*finishRun\(\);/,
    'a plain score decrease still banks the run');
  assert.match(src, /if \(v\.score === 0\) finishRun\(\);/,
    'the reset-to-zero condition is missing');
});

test('all three whitelist lookups check own properties', () => {
  const duel = readFileSync(new URL('../assets/duel.js', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../assets/sharecard.js', import.meta.url), 'utf8');
  assert.doesNotMatch(duel, /MODE_ALIASES\[s\]\s*\|\|/, 'duel looks up aliases without ownership');
  assert.match(duel, /hasOwnProperty\.call\(MODE_ALIASES/, 'duel is missing the ownership check');
  assert.doesNotMatch(card, /HOODS\[s\] \? s :/, 'sharecard looks up hoods without ownership');
  assert.match(card, /hasOwnProperty\.call\(HOODS/, 'sharecard is missing the hood ownership check');
  assert.match(card, /hasOwnProperty\.call\(BADGES/, 'sharecard is missing the badge ownership check');
});
