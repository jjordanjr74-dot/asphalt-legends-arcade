/**
 * Commerce + score honesty regression tests (2026-12-23).
 *
 * The build has no payment layer and no score server. These tests fail against the
 * code as it shipped and pass after the fix, so the page cannot quietly start
 * advertising a checkout or a shared leaderboard again.
 *
 * Failure shapes these lock in:
 *  1. index.html carried eight live https://buy.stripe.com Payment Links and three
 *     dollar prices while api/tools.json and .well-known/mcp.json declared
 *     commerce.status = "disabled" — the page sold what the manifests said did not exist.
 *  2. The Hall of Fame section printed five invented handles with invented scores as
 *     if they were real players, and its submit handler POSTed to /api/leaderboard,
 *     a route a static host answers with 404, then told the player the score was
 *     "verified" and "posted to the Block Board".
 *  3. api/tools.json advertised get_stoop_commentary and generate_custom_block, neither
 *     of which exists anywhere in the shipped JS.
 *
 * Run: node --test tests/commerce-honesty.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const json = (p) => JSON.parse(read(p));

const html = read('index.html');
const tools = json('api/tools.json');
const mcp = json('.well-known/mcp.json');

function section(id) {
  const open = html.indexOf(`id="${id}"`);
  assert.notEqual(open, -1, `section #${id} is missing`);
  const start = html.lastIndexOf('<section', open);
  const end = html.indexOf('</section>', open);
  assert.ok(start !== -1 && end !== -1, `section #${id} is not closed`);
  return html.slice(start, end);
}

test('no payment link is shipped in the page', () => {
  assert.equal(/buy\.stripe\.com/.test(html), false, 'index.html must not carry a Stripe Payment Link');
  assert.equal(/data-checkout="https?:/.test(html), false, 'no buy control may point at an external checkout');
  const pricing = section('pricing');
  assert.equal(/\$\d/.test(pricing), false, 'the pricing section must not print a dollar price while checkout is closed');
  assert.match(pricing, /not on sale/i, 'the pricing section must say the passes are not on sale');
});

test('checkout stays closed behind the parent gate', () => {
  assert.match(html, /var CHECKOUT_OPEN = false;/, 'CHECKOUT_OPEN must default to closed');
  assert.match(html, /gate\.id = 'scParentGate'/, 'the parent gate dialog builder is missing');
  assert.match(html, /href="terms\.html"/, 'the parent gate must link the terms');
  assert.match(html, /href="privacy\.html"/, 'the parent gate must link the privacy note');
  assert.match(html, /href="refund\.html"/, 'the parent gate must link the refund policy');
  for (const page of ['terms.html', 'privacy.html', 'refund.html']) {
    assert.ok(fs.existsSync(path.join(REPO, page)), `${page} must exist`);
  }
});

test('the Hall of Fame is device-local, not a claimed live board', () => {
  assert.equal(/\/api\/leaderboard/.test(html), false, 'the page must not call a leaderboard endpoint that has no route');
  assert.equal(/posted to the Block Board|Verified score/.test(html), false, 'no verified/posted-to-a-server claim may remain');
  assert.equal(/PopPop_Tru|Leo_Poojie|BedStuy84_Ace|Bessemer86_King|Bronzeville_Spaldeen/.test(html), false,
    'invented leaderboard handles must not be rendered as players');
  const board = section('leaderboard');
  assert.match(board, /saved on this device|saved locally|this browser only/i, 'the board must say it is device-local');
  assert.equal(/Live 5-in-1 Block Leaderboard/.test(board), false, 'the board must not be titled live');
  assert.match(html, /localStorage\.setItem\(LOCAL_BOARD_KEY/, 'saving a score must write to this device only');
});

test('both machine-readable manifests declare commerce disabled and name only implemented tools', () => {
  for (const [name, doc] of [['api/tools.json', tools], ['.well-known/mcp.json', mcp]]) {
    assert.equal(doc.commerce && doc.commerce.status, 'disabled', `${name} must declare commerce disabled`);
    assert.equal('offers' in doc, false, `${name} must not carry offers`);
    assert.equal(/price_usd|checkout_url/.test(JSON.stringify(doc)), false, `${name} must not carry prices or checkout urls`);
    assert.equal(/Vertex|Gemini-4-Argon/.test(JSON.stringify(doc)), false, `${name} must not claim a model lane the build cannot call`);
    const names = (doc.tools || []).map((t) => t.name);
    assert.ok(names.length > 0, `${name} must still describe the catalog tool`);
    for (const banned of ['get_leaderboard', 'submit_score', 'get_stoop_commentary', 'generate_custom_block']) {
      assert.equal(names.includes(banned), false, `${name} must not advertise ${banned}`);
    }
  }
  assert.deepEqual(tools.tools.map((t) => t.name), ['get_arcade_catalog']);
  assert.deepEqual(mcp.tools.map((t) => t.name), ['get_arcade_catalog']);
});

test('one game count across every shipped surface', () => {
  const surfaces = {
    'index.html title': /<title>([^<]*)<\/title>/.exec(html)[1],
    'manifest.json': read('manifest.json') + json('manifest.json').name + json('manifest.json').description,
    'api/tools.json': read('api/tools.json'),
    '.well-known/mcp.json': read('.well-known/mcp.json'),
  };
  for (const [name, text] of Object.entries(surfaces)) {
    assert.match(text, /5-in-1|Five Legendary|5 playable/i, `${name} must describe five games`);
    assert.equal(/3-in-1|4-in-1|6-in-1/.test(text), false, `${name} must not name another game count`);
  }
});
