#!/usr/bin/env node
/**
 * Street Classics — GAMEPLAY UI CONTRACT TEST
 * ---------------------------------------------------------------------------
 * The three release-gate legs the nostalgia contract could not see, because a
 * bare "the score changed" assertion cannot tell one player action from six:
 *
 *   1. DOUBLE-FIRE      one action counts once. In 4-Square one Street Flick is
 *                       worth exactly +140 and one increment of the rank ladder.
 *                       Measured three ways: a quiet control window (no input,
 *                       no drift), ONE real mouse click, and a ~600 ms HELD
 *                       activation (a real keyboard repeats Enter keydown while
 *                       the key is down; each repeat used to activate the button
 *                       again, so one press banked a dozen scoring hits).
 *   2. RESTART JOURNEY  before -> input -> after, then restart in the SAME TAB
 *                       (no reload) and the state must come back to where it
 *                       started with a new action still scoring. Twice, to prove
 *                       it is repeatable. A page-lifetime marker proves the tab
 *                       was never reloaded.
 *   3. PHONE ORIENTATION  390x844 portrait AND 844x390 landscape: no horizontal
 *                       overflow, every primary control inside the viewport and
 *                       hittable at its own centre (not covered by an overlay),
 *                       and no text clipped by its own box.
 *
 *   node tests/gameplay-ui.test.mjs [--base url] [--port n] [--chrome path]
 *                                   [--artifacts dir] [--timeout ms] [--repo dir]
 *                                   [--plant double-fire|restart|landscape]...
 *                                   [--selftest] [--verbose]
 *
 * Verdict is ONE json line on stdout. Exit codes: 0 PASS, 1 FAIL, 2 COULD-NOT-MEASURE.
 * Per-check status is pass / fail / cannot-measure; "could not measure" is never
 * rounded up to a pass and never reported as a failure.
 *
 * --repo points the static server at another checkout (used to drive the
 * pre-fix commit out of a throwaway git worktree while the harness itself still
 * runs from the checkout that owns tests/node_modules).
 * --plant injects a defect into the page before it loads, so the check can be
 * proved to bite; --selftest runs one pass with all three plants in and must come
 * back FAIL with double-fire, restart-journey and phone-landscape among the reds.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

// In 4-Square one Street Flick is worth this much before any streak multiplier.
// It is the game's own award (index.html: triggerQuickShot -> score += 140).
const FLICK_AWARD = 140;

const PLANTS = {
  'double-fire': () => {
    // A second activation path for the same press: the classic double-count.
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('#btnQuickAction') && window.triggerQuickShot) {
        window.triggerQuickShot();
      }
    }, true);
  },
  restart: () => {
    // A restart control that looks wired but keeps the score.
    window.addEventListener('DOMContentLoaded', () => {
      const b = document.getElementById('btnStartOver');
      if (b) b.onclick = function () { if (window.flashMessage) window.flashMessage('NEW RUN'); };
    });
  },
  landscape: () => {
    // A playfield wider than the phone it is being played on.
    window.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = 'canvas#arcadeCanvas{width:1200px !important;max-width:1200px !important;height:auto !important;}';
      document.head.appendChild(st);
    });
  }
};

function parseArgs(argv) {
  const out = {
    base: null, port: 8147, chrome: null, artifacts: path.join(HERE, 'artifacts'),
    timeout: 120000, verbose: false, repo: null, plants: [], selftest: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--base') out.base = next();
    else if (a === '--port') out.port = Number(next());
    else if (a === '--chrome') out.chrome = next();
    else if (a === '--artifacts') out.artifacts = path.resolve(next());
    else if (a === '--timeout') out.timeout = Number(next());
    else if (a === '--repo') out.repo = path.resolve(next());
    else if (a === '--plant') out.plants.push(next());
    else if (a === '--selftest') out.selftest = true;
    else if (a === '--verbose') out.verbose = true;
    else if (a.startsWith('--')) throw new Error(`unknown flag: ${a}`);
  }
  if (out.selftest) out.plants = ['double-fire', 'restart', 'landscape'];
  for (const p of out.plants) if (!PLANTS[p]) throw new Error(`unknown plant: ${p} (have ${Object.keys(PLANTS).join(', ')})`);
  return out;
}

function resolveRepo(override) {
  if (override) return override;
  const here = process.cwd();
  if (here && fs.existsSync(path.join(here, 'index.html')) && /asphalt-legends-arcade/.test(here)) return here;
  return path.resolve(HERE, '..');
}

function newestChromium() {
  const out = [];
  const push = (p) => { if (p && fs.existsSync(p)) out.push(p); };
  if (process.env.GATE_CHROME) push(process.env.GATE_CHROME);
  for (const root of [path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')]) {
    let entries = [];
    try { entries = fs.readdirSync(root); } catch { continue; }
    entries.filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      .forEach((d) => {
        for (const sub of ['chrome-win64', 'chrome-win', 'chrome-linux', 'chrome-mac']) {
          const p = path.join(root, d, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome');
          if (fs.existsSync(p)) { out.push(p); return; }
        }
      });
  }
  for (const p of [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  ]) push(p);
  return out[0] || null;
}

function startServer(root, preferredPort) {
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end('bad'); return; }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.resolve(root, '.' + p);
    if (!file.startsWith(path.resolve(root))) { res.writeHead(403).end('forbidden'); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE') server.listen(0, '127.0.0.1');
      else reject(e);
    });
    server.once('listening', () => resolve({ server, port: server.address().port, origin: `http://127.0.0.1:${server.address().port}` }));
    server.listen(preferredPort || 0, '127.0.0.1');
  });
}

const chevron = (v) => {
  const s = String(v == null ? '' : v);
  return s.length > 300 ? s.slice(0, 297) + '…' : s;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// What the page must expose before any leg can be measured. Injected before the
// page's own scripts so the counters see every activation, and so a
// page-lifetime marker exists that a reload would replace.
const INSTRUMENT = () => {
  window.__gate = {
    bootId: 'boot-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    flickActivations: 0,
    startOverActivations: 0,
    clicks: 0
  };
  document.addEventListener('click', (e) => {
    window.__gate.clicks += 1;
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#btnQuickAction')) window.__gate.flickActivations += 1;
    if (t.closest('#btnStartOver')) window.__gate.startOverActivations += 1;
  }, true);
};

async function run(opts, log) {
  const checks = [];
  const errors = [];
  const screenshots = [];
  const t0 = Date.now();
  const REPO = resolveRepo(opts.repo);
  const add = (id, status, detail, extra = {}) => {
    checks.push({ id, status, detail, ...extra });
    log(`[${status}] ${id}: ${detail}`);
  };

  await fsp.mkdir(opts.artifacts, { recursive: true }).catch(() => {});

  let srv;
  try {
    srv = opts.base ? { server: null, origin: opts.base } : await startServer(REPO, opts.port);
  } catch (e) {
    return finish(`could not start static server: ${e.message}`);
  }

  const chrome = opts.chrome || newestChromium();
  if (!chrome) { srv.server?.close(); return finish('no chromium binary found (set --chrome or GATE_CHROME)'); }

  let puppeteer;
  try {
    puppeteer = (await import('puppeteer-core')).default;
  } catch (e) {
    srv.server?.close();
    return finish(`puppeteer-core unavailable: ${e.message}`);
  }

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      protocolTimeout: 180000,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--enable-unsafe-swiftshader',
        '--use-angle=swiftshader',
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
        '--hide-scrollbars'
      ]
    });
  } catch (e) {
    srv.server?.close();
    return finish(`browser launch failed: ${e.message}`);
  }

  let phase = 'boot';
  const collect = (p, name) => {
    p.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      errors.push({ phase, page: name, kind: 'console.error', text: msg.text().slice(0, 400) });
    });
    p.on('pageerror', (e) => {
      errors.push({ phase, page: name, kind: 'pageerror', text: String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ').slice(0, 500) });
    });
  };

  const prep = async (p) => {
    await p.evaluateOnNewDocument(INSTRUMENT);
    for (const name of opts.plants) await p.evaluateOnNewDocument(PLANTS[name]);
  };

  const boot = async (p) => {
    const deadline = Date.now() + opts.timeout;
    while (Date.now() < deadline) {
      const ok = await p.evaluate(() => window.__ASPHALT_3D_ACTIVE === true && typeof score !== 'undefined').catch(() => false);
      if (ok) return true;
      await sleep(200);
    }
    return false;
  };

  const shot = async (p, name) => {
    const file = path.join(opts.artifacts, name);
    try {
      await p.screenshot({ path: file, type: 'png' });
      const st = await fsp.stat(file);
      if (st.size > 2048) { screenshots.push(file); return file; }
    } catch { /* best effort; the check detail carries the real evidence */ }
    return null;
  };

  try {
    const page = await browser.newPage();
    collect(page, 'desktop');
    await prep(page);
    await page.setViewport({ width: 1440, height: 1600 });
    phase = 'load';
    await page.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout: opts.timeout });
    const booted = await boot(page);
    await sleep(1600);

    if (!booted) {
      add('boot', 'cannot-measure', 'window.__ASPHALT_3D_ACTIVE never became true with a readable score global');
      return finish(null);
    }
    const gallery = await page.evaluate(() => ({
      bootId: window.__gate.bootId,
      cabinet: !!document.querySelector('.arcade-cabinet'),
      tabs: document.querySelectorAll('.mode-tab').length,
      startOver: !!document.getElementById('btnStartOver'),
      flick: !!document.getElementById('btnQuickAction'),
      score: score,
      mode: typeof currentMode !== 'undefined' ? currentMode : null
    }));
    add('boot', gallery.tabs === 5 && gallery.cabinet && gallery.flick ? 'pass' : 'fail',
      `3D engine active, ${gallery.tabs} mode tabs, cabinet present, score global readable (score=${gallery.score}, mode=${gallery.mode}), ` +
      `Flick button ${gallery.flick ? 'present' : 'MISSING'}, Start Over button ${gallery.startOver ? 'present' : 'MISSING'}`,
      { observed: gallery });

    const state = () => page.evaluate(() => ({
      bootId: window.__gate.bootId,
      score: score,
      streak: streak,
      mode: typeof currentMode !== 'undefined' ? currentMode : null,
      hudScore: document.getElementById('hudScore').textContent.trim(),
      hudTarget: document.getElementById('hudTarget').textContent.trim(),
      hudStreak: document.getElementById('hudStreak').textContent.trim(),
      hudMode: document.getElementById('hudModeName').textContent.trim(),
      flickActivations: window.__gate.flickActivations,
      startOverActivations: window.__gate.startOverActivations,
      rally: typeof fsRallyCount !== 'undefined' ? fsRallyCount : null
    }));

    // Start-of-run baseline comes from the PRODUCT's own reset, never from test
    // writes. Start Over (index.html startOverRun) zeroes score and streak and
    // moves the engagement strip's lastScore/bodegaHits baseline itself. The test
    // only clicks the real button and reads back what the page reports. A click
    // that fails is not swallowed: it throws and the run is not reported green.
    const startOver = async () => {
      await clearModal();
      await page.click('#btnStartOver');
      await sleep(900);
      await clearModal();
    };

    const clickMode = async (mode) => {
      await page.evaluate((m) => {
        const b = document.querySelector(`.mode-tab[data-mode="${m}"]`);
        if (b) b.click();
      }, mode);
      await sleep(900);
    };

    // A modal left open by the engagement strip would swallow the next click and
    // read as a product failure, so clear it before every deliberate action.
    const clearModal = () => page.evaluate(() => {
      const m = document.getElementById('asphaltEngagementModal');
      if (m && getComputedStyle(m).display !== 'none' && typeof window.__closeAsphaltModal === 'function') {
        window.__closeAsphaltModal();
      }
    }).catch(() => {});

    // ------------------------------------------------------------ DOUBLE-FIRE
    phase = 'double-fire';
    await clickMode('foursquare');
    const modeNow = await state();
    if (modeNow.mode !== 'foursquare') {
      add('double-fire', 'fail', `could not put the cabinet into 4-Square (mode=${modeNow.mode}); cannot measure one action`);
    } else {
      // Every leg starts from the product's own Start Over state (score 0, streak 0),
      // so the legs' increments are comparable to each other. Activation counts are
      // read as a DIFFERENCE of window.__gate.flickActivations (the instrumentation
      // listener's counter, which this test never writes), not as a reset value.
      // 1. quiet control window: the score must not move on its own, otherwise a
      //    delta cannot be attributed to the action at all.
      await startOver();
      await sleep(300);
      const quietBefore = await state();
      await sleep(700);
      const quietAfter = await state();
      const drift = quietAfter.score - quietBefore.score;

      // 2. exactly one deliberate action, delivered as a real mouse click.
      await startOver();
      await sleep(300);
      const singleBefore = await state();
      await clearModal();
      await page.click('#btnQuickAction');
      await sleep(800);
      const singleAfter = await state();
      const singleDelta = singleAfter.score - singleBefore.score;
      const singleActivations = singleAfter.flickActivations - singleBefore.flickActivations;
      const oneOk = drift === 0 && singleDelta === FLICK_AWARD && singleActivations === 1;

      // 3. a HELD activation, the way a real keyboard delivers it: one press,
      //    then the repeat keydowns the OS sends while the key stays down. Its
      //    increment must equal the single press's increment from the same start.
      await startOver();
      await sleep(300);
      const holdBefore = await state();
      await page.evaluate(() => document.getElementById('btnQuickAction').focus());
      await page.keyboard.down('Enter');
      for (let i = 0; i < 15; i++) { await sleep(40); await page.keyboard.down('Enter'); }
      await page.keyboard.up('Enter');
      await sleep(800);
      const holdAfter = await state();
      const holdDelta = holdAfter.score - holdBefore.score;
      const holdActivations = holdAfter.flickActivations - holdBefore.flickActivations;
      const holdOk = holdDelta === singleDelta && holdActivations === 1;

      add('double-fire', oneOk && holdOk ? 'pass' : 'fail',
        `one click: +${singleDelta} in ${singleActivations} activation(s) with a quiet control window drift of ${drift}; ` +
        `held Enter ~600 ms: +${holdDelta} in ${holdActivations} activation(s) — the held press must match the single press increment of ${singleDelta} from the same start. ` +
        `score ${singleBefore.score}→${singleAfter.score} (hud "${singleAfter.hudScore}"), rank "${quietBefore.hudTarget}"→"${singleAfter.hudTarget}", ` +
        `held score ${holdBefore.score}→${holdAfter.score}, rally counter ${singleBefore.rally}→${singleAfter.rally}`,
        { observed: { quietBefore, quietAfter, singleBefore, singleAfter, holdBefore, holdAfter, drift, singleDelta, singleActivations, holdDelta, holdActivations } });
      await shot(page, 'gameplay-double-fire.png');
    }

    // -------------------------------------------------------- RESTART JOURNEY
    phase = 'restart';
    const cycles = [];
    for (let cycle = 1; cycle <= 2; cycle++) {
      // The cycle starts from the product's own Start Over state; that reading is
      // the baseline every assertion compares to.
      await startOver();
      await clearModal();
      const start = await state();
      await page.click('#btnQuickAction').catch(() => {});
      await sleep(800);
      const afterAction = await state();
      await clearModal();
      await page.click('#btnStartOver').catch(() => {});
      await sleep(900);
      const restarted = await state();
      await clearModal();
      await page.click('#btnQuickAction').catch(() => {});
      await sleep(800);
      const afterRestartAction = await state();
      cycles.push({
        cycle, start, afterAction, restarted, afterRestartAction,
        scored: afterAction.score - start.score === FLICK_AWARD,
        backToStart: restarted.score === start.score &&
          restarted.hudTarget === start.hudTarget &&
          restarted.hudScore === start.hudScore &&
          restarted.streak === start.streak,
        scoresAgainAfterRestart: afterRestartAction.score - start.score === FLICK_AWARD,
        sameTab: start.bootId === restarted.bootId && start.bootId === afterRestartAction.bootId
      });
    }
    const restartOk = cycles.every((c) => c.scored && c.backToStart && c.scoresAgainAfterRestart && c.sameTab);
    add('restart-journey', restartOk ? 'pass' : 'fail',
      cycles.map((c) => `cycle ${c.cycle}: ${c.start.score}@${c.start.hudTarget} → flick → ${c.afterAction.score}@${c.afterAction.hudTarget}` +
        ` → Start Over → ${c.restarted.score}@${c.restarted.hudTarget} (${c.backToStart ? 'back to start' : 'DID NOT return to start'})` +
        ` → flick → ${c.afterRestartAction.score}@${c.afterRestartAction.hudTarget} (${c.scoresAgainAfterRestart ? 'scores again' : 'NO SCORE'})` +
        ` [${c.sameTab ? 'same tab, no reload' : 'PAGE RELOADED'}]`).join(' | '),
      { observed: cycles });
    await shot(page, 'gameplay-restart.png');

    // ------------------------------------------------------ PHONE ORIENTATION
    const controlsOfInterest = ['#btnQuickAction', '#btnAudioToggle', '#btnStartOver', '#blockSwitcher',
      '#lockerToggle', '#cabinetToggle', '#announcerToggle', '#arcadeCanvas', '#skullySnapToggle'];

    const measure = (p) => p.evaluate((selectors) => {
      const de = document.documentElement;
      const vw = window.innerWidth, vh = window.innerHeight;
      const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
        (el.classList && el.classList.length ? '.' + el.classList[0] : '');
      const controls = [];
      const targets = selectors.map((s) => [s, document.querySelector(s)]).filter(([, el]) => !!el);
      // every game tab is a primary control too
      document.querySelectorAll('.mode-tab').forEach((el) => targets.push(['.mode-tab[data-mode=' + el.getAttribute('data-mode') + ']', el]));
      for (const [sel, el] of targets) {
        // A control in a panel that is collapsed on this game mode is not on
        // screen by design; only rendered controls can be "inside the viewport".
        if (el.getClientRects().length === 0) { controls.push({ sel, rendered: false }); continue; }
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
        const cx = Math.min(vw - 2, Math.max(1, r.left + r.width / 2));
        const cy = Math.min(vh - 2, Math.max(1, r.top + r.height / 2));
        const hit = document.elementFromPoint(cx, cy);
        controls.push({
          sel,
          rendered: true,
          rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
          w: Math.round(r.width), h: Math.round(r.height),
          inside: r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1,
          hittable: !!hit && (hit === el || el.contains(hit)),
          hit: hit ? describe(hit) : null
        });
      }
      const rendered = controls.filter((c) => c.rendered);
      const clipped = [];
      const boxes = document.querySelectorAll('.arcade-cabinet *, .hud-stat, .ctrl-btn, .mode-tab, .skully-pill, .announcer-caption, .nost-head, .nost-card');
      for (const el of boxes) {
        const cs = getComputedStyle(el);
        if (cs.overflow !== 'hidden' && cs.overflow !== 'clip') continue;
        const txt = (el.textContent || '').trim();
        if (!txt) continue;
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
          clipped.push({ el: describe(el), scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight, text: txt.slice(0, 40) });
        }
        if (clipped.length > 8) break;
      }
      const wide = [];
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > de.clientWidth + 1) wide.push({ el: describe(el), right: Math.round(r.right) });
      }
      wide.sort((a, b) => b.right - a.right);
      return {
        vw, vh, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth,
        controls: rendered, hiddenControls: controls.filter((c) => !c.rendered).map((c) => c.sel),
        clipped, widest: wide.slice(0, 5)
      };
    }, controlsOfInterest);

    const orientation = async (name, label, viewport) => {
      const p = await browser.newPage();
      collect(p, name);
      await prep(p);
      await p.setViewport(viewport);
      phase = name;
      await p.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout: opts.timeout });
      const ok = await boot(p);
      await sleep(1500);
      if (!ok) {
        await p.close().catch(() => {});
        add(name, 'cannot-measure', `${label}: the page never became playable, so nothing about its layout could be measured`);
        return;
      }
      const onLoad = await measure(p);
      await p.evaluate(() => { const b = document.querySelector('.mode-tab[data-mode="foursquare"]'); if (b) b.click(); });
      await sleep(1200);
      const afterSwitch = await measure(p);
      await shot(p, `gameplay-${name}.png`);
      await p.close().catch(() => {});

      const overflow = [onLoad, afterSwitch].filter((m) => m.scrollWidth > m.clientWidth + 1);
      const notInside = [...onLoad.controls, ...afterSwitch.controls].filter((c) => !c.inside);
      const covered = [...onLoad.controls, ...afterSwitch.controls].filter((c) => c.inside && !c.hittable);
      const clipped = [...onLoad.clipped, ...afterSwitch.clipped];
      const pass = overflow.length === 0 && notInside.length === 0 && covered.length === 0 && clipped.length === 0;
      add(name, pass ? 'pass' : 'fail',
        `${label}: scrollWidth ${afterSwitch.scrollWidth} vs clientWidth ${afterSwitch.clientWidth}` +
        `${overflow.length ? ` — OVERFLOWS (widest ${chevron(overflow[0].widest.map((w) => `${w.el}@${w.right}px`).join(', '))})` : ' (no horizontal overflow)'}; ` +
        `${onLoad.controls.length} primary controls measured on load and ${afterSwitch.controls.length} after a game switch: ` +
        `${notInside.length ? `OUTSIDE the viewport: ${chevron(notInside.map((c) => `${c.sel}${JSON.stringify(c.rect)}`).join(', '))}` : 'all inside the viewport'}; ` +
        `${covered.length ? `COVERED: ${chevron(covered.map((c) => `${c.sel} hit ${c.hit}`).join(', '))}` : 'all hittable at their own centre'}; ` +
        `${clipped.length ? `CLIPPED TEXT: ${chevron(clipped.map((c) => `${c.el} ${c.scrollW}x${c.scrollH} in ${c.clientW}x${c.clientH} "${c.text}"`).join(', '))}` : 'no clipped text'}`,
        { observed: { onLoad, afterSwitch, notInside, covered, clipped } });
    };

    await orientation('phone-portrait', '390x844 portrait', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await orientation('phone-landscape', '844x390 landscape', { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

    // -------------------------------------------------------------- console
    phase = 'console';
    add('console-clean', errors.length === 0 ? 'pass' : 'fail',
      errors.length === 0
        ? 'zero console errors and zero page errors through clicks, holds, restarts and both phone viewports'
        : `${errors.length} error(s): ${chevron(errors.map((e) => `[${e.phase}/${e.page}] ${e.text}`).join(' | '))}`,
      { observed: errors });

    return finish(null);
  } catch (e) {
    return finish(`test crashed: ${String(e.message || e).split('\n')[0]}`);
  } finally {
    await browser?.close().catch(() => {});
    srv.server?.close();
  }

  function finish(fatal) {
    const failed = checks.filter((c) => c.status === 'fail');
    const unknown = checks.filter((c) => c.status === 'cannot-measure');
    const verdict = fatal ? 'COULD-NOT-MEASURE' : failed.length ? 'FAIL' : unknown.length ? 'COULD-NOT-MEASURE' : 'PASS';
    const report = {
      test: 'asphalt-gameplay-ui',
      generatedAt: new Date().toISOString(),
      repo: REPO,
      plants: opts.plants,
      verdict,
      exitCode: verdict === 'PASS' ? 0 : verdict === 'FAIL' ? 1 : 2,
      checks: checks.map((c) => ({ id: c.id, status: c.status, detail: c.detail })),
      failures: failed.map((c) => `${c.id}: ${c.detail}`),
      couldNotMeasure: unknown.map((c) => `${c.id}: ${c.detail}`),
      errors,
      screenshots,
      evidence: Object.fromEntries(checks.filter((c) => c.observed).map((c) => [c.id, c.observed])),
      reason: fatal || undefined,
      durationMs: Date.now() - t0
    };
    try {
      fs.writeFileSync(path.join(opts.artifacts, 'gameplay-verdict.json'), JSON.stringify(report, null, 2));
    } catch { /* artifacts are best effort */ }
    return report;
  }
}

const opts = parseArgs(process.argv.slice(2));
const verbose = (m) => { if (opts.verbose) process.stderr.write(m + '\n'); };
let out;
try {
  out = await run(opts, verbose);
} catch (e) {
  out = { test: 'asphalt-gameplay-ui', verdict: 'COULD-NOT-MEASURE', exitCode: 2, reason: String((e && e.message) || e) };
}
process.stdout.write(JSON.stringify(out) + '\n');
process.exitCode = out.exitCode;
