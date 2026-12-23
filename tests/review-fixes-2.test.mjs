/**
 * Regression tests for the second external-reviewer round (Codex, 2026-12-23) plus
 * the two measured nostalgia-UI contract failures (outfit-persist token colour,
 * block-persist board content). Every case here FAILS against the code as it
 * shipped and passes after the fix.
 *
 * Failure shapes these lock in:
 *  1. index.html calls onSkullyMiss() but never defines it: the miss branch throws a
 *     ReferenceError inside renderLoop, and because the next frame used to be queued
 *     at the END of that function, one miss froze the canvas for good.
 *  2. The duel-link handler guarded the whole block on `selectHood`, a function that
 *     does not exist in this build, so switchHood() never ran and a challenge link
 *     never moved the block its banner named.
 *  3. The Stoop Ball AIM preview and the shot itself carried two different sets of
 *     meter thresholds, so the label promised one riser and the ball scored another.
 *  4. The CSP omitted worker-src, so the pack loader's blob worker was refused on
 *     every boot (the module exists to keep that probe quiet) and the load silently
 *     fell back to plain fetch.
 *  5. AsphaltStore.eventWindow().nextStartMs was never in the future.
 *  6. A run that restarts inside the same mode (fresh game, or the 2-player turn
 *     swap which assigns the incoming player's score) kept the previous run's end
 *     score as its baseline, so every point of the new run was swallowed.
 *  7. The 3D player token took its colour from the frame the mesh was created on and
 *     the boards could settle on the engine's own hard-coded fallback, corrected
 *     only by a later frame — which never arrives when rAF is starved (background
 *     tab, low-end device, headless harness).
 *
 * Run: node --test tests/review-fixes-2.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const HERE = new URL('.', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, HERE), 'utf8');

const HTML = read('../index.html');
const ENGINE = read('../assets/arcade_3d_engine.js');
const HEADERS = read('../_headers');
const Store = require('../assets/systems.js');

// Negative assertions must look at code, not at the comments that explain the fix.
// (`//` inside a URL is harmless here: it only ever strips text we are not matching.)
const stripComments = (src) => src.replace(/^\s*\/\/.*$/gm, '');
const HTML_CODE = stripComments(HTML);
const ENGINE_CODE = stripComments(ENGINE);

/** Extract a top-level `function name(...) { ... }` body by brace matching. */
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start === -1) return null;
  let i = src.indexOf('{', start);
  if (i === -1) return null;
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, j + 1);
    }
  }
  return null;
}

// ---------------------------------------------------------------- 1. skully miss
test('index.html defines the miss handler it calls', () => {
  assert.match(HTML, /onSkullyMiss\(\);/, 'the miss branch should still report a miss');
  const def = extractFunction(HTML, 'onSkullyMiss');
  assert.ok(def, 'onSkullyMiss() is called but never defined: the miss branch throws');
  assert.match(def, /streak\s*=\s*0/, 'a miss must reset the streak');
});

test('renderLoop queues the next frame before doing any work', () => {
  const body = extractFunction(HTML, 'renderLoop');
  assert.ok(body, 'renderLoop is missing');
  const lines = body.split('\n').slice(1)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'));
  assert.equal(lines[0], 'requestAnimationFrame(renderLoop);',
    `a throw before the frame is re-queued freezes the canvas; first statement was: ${lines[0]}`);
  const requeues = body.match(/requestAnimationFrame\(renderLoop\)/g) || [];
  assert.equal(requeues.length, 1, 'the loop must re-queue exactly once per frame');
});

// --------------------------------------------------------------- 2. duel link
test('a duel link moves the block without depending on a function that does not exist', () => {
  assert.doesNotMatch(HTML_CODE, /selectHood/, 'selectHood does not exist in this build; guarding on it skips switchHood too');
  assert.match(HTML_CODE, /typeof switchHood === 'function'[\s\S]{0,400}switchHood\(tHood, hBtn\)/,
    'the duel handler must call switchHood(tHood, hBtn) directly');
});

// -------------------------------------------------------- 3. stoop aim preview
test('the aim preview and the shot resolve the same riser from the same function', () => {
  const src = extractFunction(HTML, 'stoopStepFor');
  assert.ok(src, 'stoopStepFor() is missing: preview and shot carry their own thresholds');
  const step = new Function(`${src}; return stoopStepFor;`)();

  // The shot's power curve peaks at meter 0.78 and is step 0 (top step) inside it.
  assert.equal(step(0.78), 0, 'a perfect meter must hit the top step');
  assert.equal(step(0.65), 0, 'meter 0.65 is inside the power window, so it must preview the top step');
  assert.equal(step(0.50), 1);
  assert.equal(step(0.30), 2, 'meter 0.30 is outside the window, so it must preview a lower riser');
  assert.equal(step(0.05), 3);

  assert.doesNotMatch(HTML_CODE, /stoopMeter > 0\.72/,
    'the preview still carries its own thresholds instead of calling stoopStepFor');
  const uses = HTML.match(/stoopStepFor\(stoopMeter\)/g) || [];
  assert.equal(uses.length, 2, `both the shot and the preview must call stoopStepFor(stoopMeter), found ${uses.length}`);
});

// --------------------------------------------------------------------- 4. CSP
test('every CSP that ships authorises the pack loader worker', () => {
  // script-src does not authorise blob: workers on its own: worker-src has to name
  // it. The pack loader builds a throwaway worker to keep a missing-pack probe off
  // the console, and that worker was refused on every boot.
  assert.match(HEADERS, /Content-Security-Policy:[^\n]*worker-src[^\n]*blob:/,
    '_headers CSP has no worker-src blob:, so the pack worker is refused');
  const meta = HTML.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  if (meta) {
    assert.match(meta[1], /worker-src[^;]*blob:/, 'the meta CSP has no worker-src blob:');
  }
});

// -------------------------------------------------- 5. LiveOps next window start
test('eventWindow().nextStartMs is always in the future', () => {
  const EV = Store.EVENT_EPOCH_MS;
  const DAY = Store.DAY_MS;

  const live = Store.eventWindow(EV + 12 * 3600 * 1000);
  assert.equal(live.active, true);
  assert.ok(live.nextStartMs > EV + 12 * 3600 * 1000, `next start ${live.nextStartMs} is not in the future`);
  assert.equal(live.nextStartMs, EV + Store.EVENT_CYCLE_DAYS * DAY);

  const cool = Store.eventWindow(EV + 4 * DAY);
  assert.equal(cool.active, false);
  assert.ok(cool.nextStartMs > EV + 4 * DAY, `cooldown next start ${cool.nextStartMs} is in the past`);
  assert.equal(cool.nextStartMs, EV + Store.EVENT_CYCLE_DAYS * DAY);
});

// ------------------------------------------- 6. a run that restarts is still banked
test('a second run in the same mode is banked after the score restarts', () => {
  const T = Date.UTC(2026, 0, 1, 12, 0, 0); // inside the first LiveOps window
  const app = systemsAt(T);

  app.noteScore('marbles', 1000, 0);
  const first = app.endRun('marbles', 1000, 0);
  assert.ok(first.coins > 0, `the first run banked nothing: ${JSON.stringify(first)}`);

  // A new run starts in the SAME mode: the score goes back to zero. This is what
  // the 2-player turn swap does (it assigns the incoming player's score).
  app.noteScore('marbles', 0, 0);
  app.noteScore('marbles', 800, 0);
  const second = app.endRun('marbles', 800, 0);

  assert.equal(second.skipped, undefined, `the second run was skipped: ${JSON.stringify(second)}`);
  assert.ok(second.points > 0, `the second run counted ${second.points} points`);
  assert.ok(second.coins > 0, 'the second run paid nothing');
  assert.equal(second.points, 800);
});

test('a mid-run score decrease that is not a restart is not banked twice', () => {
  const app = systemsAt(Date.UTC(2026, 0, 1, 12, 0, 0));
  app.noteScore('marbles', 1000, 0);
  app.endRun('marbles', 1000, 0);          // banks 1000, baseline moves to 1000
  app.noteScore('marbles', 975, 0);        // a foul (-25), not a new run
  const after = app.endRun('marbles', 1080, 0);
  assert.equal(after.points, 80, `only the points above the flushed baseline may pay, got ${after.points}`);
});

function systemsAt(nowMs) {
  return Store.createSystems({ storage: null, now: () => nowMs });
}

// ------------------------------------------- 7. 3D token colour / board content
test('the 3D token re-applies its colours on every call, not just at creation', () => {
  const fn = extractFunction(ENGINE, 'getOrCreateCapMesh');
  assert.ok(fn, 'getOrCreateCapMesh is missing');
  assert.match(fn, /capMeshes\.has\(id\)[\s\S]*material\.color\.set\(waxColor/,
    'an already-built token ignores the colour it was asked for');
  assert.doesNotMatch(ENGINE_CODE, /#FF2A54/i,
    'the token still invents #FF2A54, a colour that exists nowhere in the app');
  assert.match(ENGINE, /typeof skinFill !== 'undefined'/, 'the token should fall back to the 2D skin it shares with the HUD');
});

test('the boards cannot settle on the engine fallback while the pack layer has content', () => {
  assert.match(ENGINE, /billboardsBuiltFromApi/, 'nothing records whether the boards came from the pack layer');
  assert.match(ENGINE, /!billboardsBuiltFromApi \|\|[\s\S]{0,120}buildBillboards\(hoodKey\)/,
    'the rebuild gate does not force a rebuild after a fallback build');
  assert.match(ENGINE, /billboardsBuiltFromApi = Array\.isArray\(fromPack\)/,
    'the flag is never set from the pack content');
});

// --------------------------------- 8. the world must not wait for a frame
test('the 3D world refreshes from the pack layer, not only from rAF', () => {
  // Measured: headless rAF stopped after ~5 frames (a control loop froze with it),
  // so anything that only converges on a later frame never converges at all.
  assert.match(ENGINE_CODE, /function refreshFromNostalgia\(/, 'no frame-independent refresh path');
  assert.match(ENGINE_CODE, /window\.__asphaltAfterPacks\s*=\s*function/,
    'the pack layer completion hook is not wrapped, so a reload never refreshes the scene');
  assert.match(ENGINE_CODE, /addEventListener\('asphalt:outfit'/,
    'an outfit change does not refresh the 3D token outside the frame loop');
  assert.match(ENGINE_CODE, /refreshFromNostalgia: \(\) => refreshFromNostalgia\(\)/,
    'the refresh path is not exposed for the release gates');
});
