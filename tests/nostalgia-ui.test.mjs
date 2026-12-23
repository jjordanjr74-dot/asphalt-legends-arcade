#!/usr/bin/env node
/**
 * Street Classics — NOSTALGIA UI CONTRACT TEST
 * ---------------------------------------------------------------------------
 * Drives the real page (same approach as gate.mjs) and asserts the behaviour
 * the nostalgia pack work is supposed to deliver:
 *
 *   1. era billboards are mounted on the buildings AND paint pixels
 *   2. switching the block changes the billboard set (and leaves the game mode alone)
 *   3. equipping an outfit recolors the token and survives a reload
 *   4. a personal best / 3-in-a-row turns over a collectible the cabinet marks owned,
 *      and that ownership survives a reload
 *   5. nothing overflows at 390x844 with both new panels open
 *   6. zero console errors / page errors across every one of those steps
 *
 *   node tests/nostalgia-ui.test.mjs [--base url] [--port n] [--chrome path]
 *                                   [--artifacts dir] [--timeout ms] [--verbose]
 *
 * Verdict is ONE json line on stdout. Exit codes: 0 PASS, 1 FAIL, 2 CANNOT-RUN.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolveRepo();

function resolveRepo() {
  const here = process.cwd();
  if (here && here.includes('asphalt-legends-arcade')) return here;
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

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

function parseArgs(argv) {
  const out = { base: null, port: 8123, chrome: null, artifacts: path.join(HERE, 'artifacts'), timeout: 30000, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--base') out.base = next();
    else if (a === '--port') out.port = Number(next());
    else if (a === '--chrome') out.chrome = next();
    else if (a === '--artifacts') out.artifacts = path.resolve(next());
    else if (a === '--timeout') out.timeout = Number(next());
    else if (a === '--verbose') out.verbose = true;
    else if (a.startsWith('--')) throw new Error(`unknown flag: ${a}`);
  }
  return out;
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
  return s.length > 260 ? s.slice(0, 257) + '…' : s;
};

async function run(opts, log) {
  const checks = [];
  const errors = [];
  const screenshots = [];
  const notes = [];
  const t0 = Date.now();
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

  let page = null;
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

  const boot = async (p) => {
    const deadline = Date.now() + opts.timeout;
    while (Date.now() < deadline) {
      const ok = await p.evaluate(() => window.__ASPHALT_3D_ACTIVE === true && !!window.AsphaltNostalgia).catch(() => false);
      if (ok) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  };

  // The packs arrive over fetch, so after a reload the DOM shows built-in
  // defaults for a moment. Wait for the real packs (or give up and test the
  // documented degradation path instead of racing it).
  const waitPacks = async (p, ms = 6000) => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      const loaded = await p.evaluate(() => {
        const n = window.AsphaltNostalgia;
        if (!n || !n.packStatus) return 0;
        return Object.values(n.packStatus()).filter((v) => v === 'pack').length;
      }).catch(() => 0);
      if (loaded > 0) return loaded;
      await new Promise((r) => setTimeout(r, 200));
    }
    return 0;
  };

  const shot = async (p, name) => {
    const file = path.join(opts.artifacts, name);
    try {
      await p.screenshot({ path: file, type: 'png' });
      const st = await fsp.stat(file);
      if (st.size > 2048) { screenshots.push(file); return file; }
    } catch { /* recorded below as a failed check */ }
    return null;
  };

  try {
    page = await browser.newPage();
    collect(page, 'desktop');
    await page.setViewport({ width: 1440, height: 1600 });
    phase = 'load';
    await page.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout: opts.timeout });
    const booted = await boot(page);
    await waitPacks(page);
    await new Promise((r) => setTimeout(r, 1400));

    if (!booted) {
      add('boot', 'fail', 'window.__ASPHALT_3D_ACTIVE / window.AsphaltNostalgia never became ready');
      return finish(null);
    }
    add('boot', 'pass', '3D engine active and window.AsphaltNostalgia present');

    // ---------------------------------------------------------------- packs
    phase = 'packs';
    const packInfo = await page.evaluate(() => {
      const n = window.AsphaltNostalgia;
      return { status: n.packStatus ? n.packStatus() : null, debug: n.debug ? n.debug() : null };
    });
    const loaded = packInfo.debug ? packInfo.debug.loaded : [];
    const missing = Object.entries(packInfo.status || {}).filter(([, v]) => v !== 'pack').map(([k]) => k);
    add('packs', 'pass',
      missing.length
        ? `${loaded.length}/4 packs on disk (${loaded.join(', ')}); degraded to built-in period defaults: ${missing.join(', ')}`
        : `4/4 packs loaded from data/nostalgia/ (${loaded.join(', ')})`,
      { observed: packInfo });
    notes.push(`storage backend: ${packInfo.debug ? packInfo.debug.storage : 'unknown'}`);

    // ------------------------------------------------------ billboard mounting
    phase = 'billboards';
    // The boards are rebuilt the moment the pack signature lands; wait for the
    // count to hold still so we measure the content that ships, not the fallback.
    let lastCount = -1;
    for (let i = 0; i < 20; i++) {
      const c = await page.evaluate(() => (window.__asphalt3d ? window.__asphalt3d.boardCount() : -1)).catch(() => -1);
      if (c === lastCount && c >= 6) break;   // pack content settled (4 = degraded default)
      lastCount = c;
      await new Promise((r) => setTimeout(r, 400));
    }
    const boards = await page.evaluate(() => {
      if (!window.__asphalt3d) return null;
      return { boards: window.__asphalt3d.boards(), anchors: window.__asphalt3d.anchors(), count: window.__asphalt3d.boardCount() };
    });
    if (!boards) {
      add('boards-mounted', 'fail', 'window.__asphalt3d debug surface missing (3D engine did not build boards)');
    } else {
      const offWall = boards.boards.filter((b) => {
        // every board must sit against a building front it actually belongs to
        const anchor = boards.anchors.find((a) => Math.abs(a.x - b.x) < 6);
        if (!anchor) return true;
        if (Math.abs(b.y - (anchor.yFront - 2.6)) > 1.5) return true;   // flush to the wall plane
        if (b.z < 40 || b.z > anchor.h + 20) return true;                // inside the facade height
        if (!b.text) return true;
        return false;
      });
      const ok = boards.boards.length >= 4 && offWall.length === 0;
      add('boards-mounted', ok ? 'pass' : 'fail',
        `${boards.boards.length} boards on ${boards.anchors.length} facades; ` +
        (offWall.length ? `${offWall.length} not flush to a wall: ${chevron(JSON.stringify(offWall))}` : 'all flush to their own building front'),
        { observed: boards });
    }

    // ---------------------------------------------------- billboards paint pixels
    phase = 'billboard-pixels';
    const pixels = await page.evaluate(async () => {
      const api = window.__asphalt3d;
      if (!api) return null;
      const wait = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await wait();
      api.setBoardsVisible(true);
      await wait();
      const on = api.sampleBoardCenters();
      api.setBoardsVisible(false);
      await wait();
      const off = api.sampleBoardCenters();
      api.setBoardsVisible(true);
      await wait();
      const delta = on.map((a, i) => {
        const b = off[i] || { rgb: [0, 0, 0] };
        return Math.abs(a.rgb[0] - b.rgb[0]) + Math.abs(a.rgb[1] - b.rgb[1]) + Math.abs(a.rgb[2] - b.rgb[2]);
      });
      return { on: on.map((o) => o.rgb), off: off.map((o) => o.rgb), onScreen: on.map((o) => o.onScreen), delta };
    });
    if (!pixels) {
      add('boards-paint', 'fail', 'framebuffer sampler unavailable');
    } else {
      const visible = pixels.delta.filter((d) => d >= 12).length;
      add('boards-paint', visible >= Math.max(2, Math.ceil(pixels.delta.length / 2)) ? 'pass' : 'fail',
        `${visible}/${pixels.delta.length} board centers change by >=12/765 when boards are hidden (delta ${pixels.delta.join(',')})`,
        { observed: pixels });
    }

    await shot(page, 'nostalgia-brooklyn.png');

    // ------------------------------------------------------------ block switch
    phase = 'block-switch';
    const beforeSwitch = await page.evaluate(() => ({
      boards: (window.__asphalt3d || {}).boards ? window.__asphalt3d.boards().map((b) => b.text) : [],
      accent: getComputedStyle(document.documentElement).getPropertyValue('--nostalgia-accent').trim(),
      hud: document.getElementById('hudModeName').textContent.trim(),
      mode: typeof currentMode !== 'undefined' ? currentMode : null,
      props: (window.__asphalt3d || {}).propCount ? window.__asphalt3d.propCount() : 0
    }));
    await page.select('#blockSwitcher', 'chicago_79');
    await new Promise((r) => setTimeout(r, 1200));
    const afterSwitch = await page.evaluate(() => ({
      boards: (window.__asphalt3d || {}).boards ? window.__asphalt3d.boards().map((b) => b.text) : [],
      accent: getComputedStyle(document.documentElement).getPropertyValue('--nostalgia-accent').trim(),
      hud: document.getElementById('hudModeName').textContent.trim(),
      mode: typeof currentMode !== 'undefined' ? currentMode : null,
      pack: window.AsphaltNostalgia.current,
      badge: document.getElementById('activeBlockBadge').textContent.trim(),
      meta: document.getElementById('blockPickerMeta').textContent.trim(),
      locker: document.querySelectorAll('#lockerGrid .nost-card').length,
      props: (window.__asphalt3d || {}).propCount ? window.__asphalt3d.propCount() : 0,
      caption: (document.getElementById('announcerCaption') || {}).textContent || ''
    }));
    const changed = JSON.stringify(beforeSwitch.boards) !== JSON.stringify(afterSwitch.boards);
    const modeKept = beforeSwitch.mode === afterSwitch.mode && beforeSwitch.hud === afterSwitch.hud;
    add('block-switch', changed && modeKept && afterSwitch.pack === 'chicago_79' ? 'pass' : 'fail',
      `boards ${changed ? 'changed' : 'DID NOT change'} (${beforeSwitch.boards.length}→${afterSwitch.boards.length}), ` +
      `accent ${beforeSwitch.accent}→${afterSwitch.accent}, hud "${afterSwitch.hud}" ${modeKept ? 'preserved' : 'BROKE'}, ` +
      `badge "${afterSwitch.badge}", meta "${afterSwitch.meta}", props ${beforeSwitch.props}→${afterSwitch.props}, ` +
      `announcer caption "${chevron(afterSwitch.caption)}"`,
      { observed: { beforeSwitch, afterSwitch } });
    await shot(page, 'nostalgia-chicago.png');

    // back to the first block so later steps are stable
    await page.select('#blockSwitcher', 'brooklyn_84');
    await new Promise((r) => setTimeout(r, 900));

    // --------------------------------------------------------- outfit + reload
    phase = 'outfit';
    const fit = await page.evaluate(async () => {
      const cards = Array.from(document.querySelectorAll('#lockerGrid [data-outfit]'));
      if (!cards.length) return null;
      const pick = cards[1] || cards[0];
      pick.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        id: pick.getAttribute('data-outfit'),
        cards: cards.length,
        selected: document.querySelectorAll('#lockerGrid [aria-pressed="true"]').length,
        cap: window.AsphaltNostalgia.capColors(),
        token: (window.__asphalt3d && window.__asphalt3d.playerToken) ? window.__asphalt3d.playerToken() : null,
        meta: document.getElementById('lockerMeta').textContent.trim(),
        css: getComputedStyle(document.documentElement).getPropertyValue('--nostalgia-accent').trim()
      };
    });
    if (!fit) {
      add('outfit-persist', 'fail', 'no outfit cards rendered');
    } else {
      await page.reload({ waitUntil: 'load', timeout: 60000 });
      await boot(page);
      await waitPacks(page);
      await new Promise((r) => setTimeout(r, 1200));
      const afterReload = await page.evaluate(() => ({
        equipped: window.AsphaltNostalgia.equippedOutfit() ? window.AsphaltNostalgia.equippedOutfit().id : null,
        cap: window.AsphaltNostalgia.capColors(),
        token: (window.__asphalt3d && window.__asphalt3d.playerToken) ? window.__asphalt3d.playerToken() : null,
        selectedCard: (document.querySelector('#lockerGrid [aria-pressed="true"]') || {}).getAttribute
          ? document.querySelector('#lockerGrid [aria-pressed="true"]').getAttribute('data-outfit')
          : null,
        storage: window.AsphaltNostalgia.debug().storage
      }));
      const tok = (afterReload.token || {}).fill || '';
      const tokOk = tok.toLowerCase() === String(fit.cap.fill).toLowerCase() || afterReload.token === null;
      const ok = afterReload.equipped === fit.id &&
        afterReload.selectedCard === fit.id &&
        afterReload.cap.fill === fit.cap.fill &&
        afterReload.cap.stroke === fit.cap.stroke &&
        tokOk;
      add('outfit-persist', ok ? 'pass' : 'fail',
        `equipped ${fit.id} (${fit.meta}), token ${fit.cap.fill}/${fit.cap.stroke}, 3D token ${fit.token ? fit.token.fill : 'n/a'}; after reload ` +
        `equipped ${afterReload.equipped}, selected ${afterReload.selectedCard}, token ${afterReload.cap.fill}/${afterReload.cap.stroke}, ` +
        `3D token ${tok || 'n/a'} [${afterReload.storage}]`,
        { observed: { fit, afterReload } });
    }

    // ------------------------------------------------- collectible drop + reload
    phase = 'cabinet-drop';
    const drop = await page.evaluate(() => {
      const ownedBefore = document.querySelectorAll('#cabinetGrid .nost-card.owned').length;
      // Drive the real reward path: a personal best in the live HUD tick.
      // eslint-disable-next-line no-undef
      if (typeof score !== 'undefined' && typeof updateHUD === 'function') {
        score = Math.max(score, 0) + 4800;
        streak = 3;
        updateHUD();
      }
      return {
        ownedBefore,
        ownedAfter: document.querySelectorAll('#cabinetGrid .nost-card.owned').length,
        total: document.querySelectorAll('#cabinetGrid .nost-card').length,
        count: window.AsphaltNostalgia.ownedCount(),
        meta: document.getElementById('cabinetMeta').textContent.trim(),
        dropLine: document.getElementById('cabinetDropLine').textContent.trim()
      };
    });
    await new Promise((r) => setTimeout(r, 400));
    await shot(page, 'nostalgia-cabinet.png');
    await page.reload({ waitUntil: 'load', timeout: opts.timeout });
    await boot(page);
    await waitPacks(page);
    await new Promise((r) => setTimeout(r, 1200));
    const dropAfterReload = await page.evaluate(() => ({
      owned: document.querySelectorAll('#cabinetGrid .nost-card.owned').length,
      count: window.AsphaltNostalgia.ownedCount(),
      meta: document.getElementById('cabinetMeta').textContent.trim()
    }));
    const gotOne = drop.ownedAfter > drop.ownedBefore;
    add('cabinet-drop', gotOne && dropAfterReload.owned >= drop.ownedAfter ? 'pass' : 'fail',
      `owned before ${drop.ownedBefore}, after the personal best ${drop.ownedAfter}/${drop.total} (${drop.meta}; "${drop.dropLine}"); ` +
      `after reload ${dropAfterReload.owned} (${dropAfterReload.meta})`,
      { observed: { drop, dropAfterReload } });

    // ------------------------------------------------------ block persistence
    phase = 'block-persist';
    await page.select('#blockSwitcher', 'pueblo_86');
    await new Promise((r) => setTimeout(r, 1000));
    await page.reload({ waitUntil: 'load', timeout: 60000 });
    await boot(page);
    await waitPacks(page);
    await new Promise((r) => setTimeout(r, 1800));
    const persisted = await page.evaluate(() => ({
      pack: window.AsphaltNostalgia.current,
      hood: typeof currentHood !== 'undefined' ? currentHood : null,
      boards: window.__asphalt3d ? window.__asphalt3d.boards().map((b) => b.text) : [],
      badge: document.getElementById('activeBlockBadge').textContent.trim(),
      select: (document.getElementById('blockSwitcher') || {}).value,
      hud: document.getElementById('hudModeName').textContent.trim()
    }));
    const puebloWorld = persisted.boards.some((t) => /PUEBLO|MILL GATE|CHILE|HISTORIC/i.test(t));
    add('block-persist', persisted.pack === 'pueblo_86' && persisted.hood === 'pueblo' && puebloWorld ? 'pass' : 'fail',
      `after reload the block is ${persisted.pack} / hood ${persisted.hood} / select ${persisted.select} / badge "${persisted.badge}", ` +
      `3D boards ${puebloWorld ? 'match Pueblo' : 'still show another block'}: ${chevron(persisted.boards.join(' · '))}`,
      { observed: persisted });

    // ------------------------------------------------------- panels & keyboard
    phase = 'a11y';
    const a11y = await page.evaluate(() => {
      const lockerToggle = document.getElementById('lockerToggle');
      const cabinetToggle = document.getElementById('cabinetToggle');
      const cabinetBody = document.getElementById('cabinetBody');
      const startsOpen = cabinetBody.hidden === false;
      cabinetToggle.click();
      const collapsed = cabinetBody.hidden === true && cabinetToggle.getAttribute('aria-expanded') === 'false';
      cabinetToggle.click();
      const reopened = cabinetBody.hidden === false && cabinetToggle.getAttribute('aria-expanded') === 'true';
      const cards = Array.from(document.querySelectorAll('#lockerGrid [data-outfit]'));
      const heights = cards.map((c) => Math.round(c.getBoundingClientRect().height));
      const focusable = cards.every((c) => { c.focus(); return document.activeElement === c; });
      const swatch = document.querySelector('.nost-card .nost-cap');
      return {
        hasWiring: !!(lockerToggle && lockerToggle.getAttribute('aria-controls') && cabinetToggle.getAttribute('aria-controls')),
        startsOpen, collapsed, reopened,
        cardCount: cards.length,
        minCardHeight: heights.length ? Math.min(...heights) : 0,
        focusable,
        selectHeight: Math.round(document.getElementById('blockSwitcher').getBoundingClientRect().height),
        swatchColors: swatch ? getComputedStyle(swatch).backgroundColor : null
      };
    });
    const a11yOk = a11y.hasWiring && a11y.startsOpen && a11y.collapsed && a11y.reopened &&
      a11y.focusable && a11y.minCardHeight >= 44 && a11y.selectHeight >= 44;
    add('panels-a11y', a11yOk ? 'pass' : 'fail',
      `aria-controls wired, collapse ${a11y.collapsed ? 'works' : 'BROKEN'}, reopen ${a11y.reopened ? 'works' : 'BROKEN'}, ` +
      `${a11y.cardCount} equip buttons all focusable=${a11y.focusable}, smallest card ${a11y.minCardHeight}px, block picker ${a11y.selectHeight}px`,
      { observed: a11y });

    // ------------------------------------------------------ 390x844 no overflow
    phase = 'mobile';
    let mob = null;
    const mobPage = await browser.newPage();
    collect(mobPage, 'mobile');
    await mobPage.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await mobPage.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout: opts.timeout });
    await boot(mobPage);
    await new Promise((r) => setTimeout(r, 1000));
    mob = await mobPage.evaluate(() => {
      const measure = () => {
        const de = document.documentElement;
        const wide = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.right > de.clientWidth + 1 && r.width > 0) wide.push({ el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''), right: Math.round(r.right) });
        }
        wide.sort((a, b) => b.right - a.right);
        return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, widest: wide.slice(0, 5) };
      };
      const out = { panelsOpen: measure() };
      // open every block, both panels stay open by default; also exercise the picker
      const sel = document.getElementById('blockSwitcher');
      if (sel) { sel.value = 'crenshaw_88'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      return new Promise((resolve) => setTimeout(() => {
        out.afterSwitch = measure();
        out.cards = document.querySelectorAll('#lockerGrid .nost-card').length + document.querySelectorAll('#cabinetGrid .nost-card').length;
        out.hud = document.getElementById('hudModeName').textContent.trim();
        resolve(out);
      }, 900));
    });
    const bad = [mob.panelsOpen, mob.afterSwitch].filter((m) => m.scrollWidth > m.clientWidth + 1);
    add('no-h-overflow-390x844', bad.length === 0 ? 'pass' : 'fail',
      bad.length
        ? `scrollWidth ${bad[0].scrollWidth} > clientWidth ${bad[0].clientWidth} (widest: ${chevron(bad[0].widest.map((w) => `${w.el}@${w.right}px`).join(', '))})`
        : `scrollWidth ${mob.afterSwitch.scrollWidth} <= clientWidth ${mob.afterSwitch.clientWidth} + 1 with the locker + cabinet open (${mob.cards} cards)`,
      { observed: mob });
    await mobPage.screenshot({ path: path.join(opts.artifacts, 'nostalgia-390.png'), type: 'png' }).catch(() => {});
    screenshots.push(path.join(opts.artifacts, 'nostalgia-390.png'));
    await mobPage.close().catch(() => {});

    // -------------------------------------------------------------- console
    phase = 'console';
    add('console-clean', errors.length === 0 ? 'pass' : 'fail',
      errors.length === 0
        ? 'zero console errors and zero page errors through load, switches, equip, drops and reloads'
        : `${errors.length} error(s): ${chevron(errors.map((e) => `[${e.phase}/${e.page}] ${e.text}`).join(' | '))}`,
      { observed: errors });

    return finish(null);
  } catch (e) {
    return finish(`test crashed: ${e.message.split('\n')[0]}`);
  } finally {
    await browser?.close().catch(() => {});
    srv.server?.close();
  }

  function finish(fatal) {
    const failed = checks.filter((c) => c.status === 'fail');
    const verdict = fatal ? 'CANNOT-RUN' : failed.length ? 'FAIL' : 'PASS';
    const report = {
      test: 'asphalt-nostalgia-ui',
      generatedAt: new Date().toISOString(),
      verdict,
      exitCode: fatal ? 2 : failed.length ? 1 : 0,
      checks: checks.map((c) => ({ id: c.id, status: c.status, detail: c.detail })),
      failures: failed.map((c) => `${c.id}: ${c.detail}`),
      errors,
      notes,
      screenshots,
      evidence: Object.fromEntries(checks.filter((c) => c.observed).map((c) => [c.id, c.observed])),
      reason: fatal || undefined,
      repo: REPO,
      durationMs: Date.now() - t0
    };
    try {
      fs.writeFileSync(path.join(opts.artifacts, 'nostalgia-verdict.json'), JSON.stringify(report, null, 2));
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
  out = { test: 'asphalt-nostalgia-ui', verdict: 'CANNOT-RUN', exitCode: 2, reason: String(e && e.message || e) };
}
process.stdout.write(JSON.stringify(out) + '\n');
process.exitCode = out.exitCode;
