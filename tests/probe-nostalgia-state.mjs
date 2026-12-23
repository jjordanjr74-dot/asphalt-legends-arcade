#!/usr/bin/env node
/**
 * DIAGNOSTIC (not a gate — the runner only globs *.test.mjs).
 *
 * Prints the live state of the two things the nostalgia UI contract fails on:
 *   1. who writes the 3D player-token colour, and whether it survives a reload
 *   2. why the 3D boards keep the previous block's copy after a reload
 *
 *   node tests/probe-nostalgia-state.mjs [--timeout ms]
 *
 * One JSON line on stdout. Exit 0 always (this is a measuring instrument).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = path.resolve(HERE, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

const argv = process.argv.slice(2);
let timeout = 60000;
for (let i = 0; i < argv.length; i++) if (argv[i] === '--timeout') timeout = Number(argv[++i]);

function newestChromium() {
  const out = [];
  const push = (p) => { if (p && fs.existsSync(p)) out.push(p); };
  try {
    const root = path.join(process.env.LOCALAPPDATA || '', 'puppeteer', 'chrome');
    for (const d of fs.readdirSync(root)) push(path.join(root, d, 'chrome-win64', 'chrome.exe'));
  } catch {}
  try {
    const root = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
    for (const d of fs.readdirSync(root).filter((x) => /^chromium-\d+$/.test(x))) {
      for (const sub of ['chrome-win64', 'chrome-win', 'chrome-linux']) push(path.join(root, d, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome'));
    }
  } catch {}
  for (const p of ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']) push(p);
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
    server.once('error', (e) => { if (e.code === 'EADDRINUSE') server.listen(0, '127.0.0.1'); else reject(e); });
    server.once('listening', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
    server.listen(preferredPort || 0, '127.0.0.1');
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const errors = [];
  const out = { step: 'start', errors };
  const srv = await startServer(REPO, 8137);
  const chrome = newestChromium();
  if (!chrome) { console.log(JSON.stringify({ error: 'no chromium' })); srv.server.close(); return; }
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: true, protocolTimeout: 180000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars']
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push({ kind: 'pageerror', text: String((e && e.stack) || e).split('\n').slice(0, 2).join(' | ').slice(0, 300) }));
  page.on('console', (m) => { if (m.type() === 'error') errors.push({ kind: 'console', text: m.text().slice(0, 200) }); });

  // --- instrumentation (in-page only, no repo file touched) -------------------
  // Counts every rAF callback and records the first exception thrown inside one,
  // so "the 3D world stopped updating" can be told from "the update ran and did
  // not change anything".
  await page.evaluateOnNewDocument(() => {
    window.__raf = { total: 0, errors: [], engineFrames: 0, ctl: 0 };
    const orig = window.requestAnimationFrame.bind(window);
    // Control loop: if this keeps ticking while the engine's chain does not, the
    // engine stopped re-queueing itself; if neither ticks, the browser stopped
    // servicing rAF and the measurement says nothing about the game.
    (function control() { window.__raf.ctl += 1; orig(control); })();
    window.requestAnimationFrame = (cb) => orig((ts) => {
      window.__raf.total += 1;
      try { cb(ts); } catch (e) {
        if (window.__raf.errors.length < 5) window.__raf.errors.push(String((e && e.message) || e));
        throw e;
      }
    });
  });

  await page.setViewport({ width: 1440, height: 1600 });

  const boot = async () => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const ok = await page.evaluate(() => window.__ASPHALT_3D_ACTIVE === true && !!window.AsphaltNostalgia).catch(() => false);
      if (ok) return true;
      await wait(200);
    }
    return false;
  };
  const waitPacks = async () => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const n = await page.evaluate(() => {
        const a = window.AsphaltNostalgia;
        if (!a || !a.packStatus) return 0;
        return Object.values(a.packStatus()).filter((v) => v === 'pack').length;
      }).catch(() => 0);
      if (n > 0) return n;
      await wait(200);
    }
    return 0;
  };

  const snap = () => page.evaluate(() => {
    const n = window.AsphaltNostalgia;
    const t3 = window.__asphalt3d || {};
    return {
      pack: n.current,
      packStatus: n.packStatus ? n.packStatus() : null,
      equipped: n.equippedOutfit ? (n.equippedOutfit() || {}).id || null : null,
      capColors: n.capColors(),
      token3d: t3.playerToken ? t3.playerToken() : 'NO_API',
      boardCount: t3.boardCount ? t3.boardCount() : -1,
      boards: t3.boards ? t3.boards().map((b) => b.text) : [],
      currentHood: typeof currentHood !== 'undefined' ? currentHood : 'UNDEFINED',
      badge: (document.getElementById('activeBlockBadge') || {}).textContent || '',
      select: (document.getElementById('blockSwitcher') || {}).value,
      mode: typeof currentMode !== 'undefined' ? currentMode : 'UNDEFINED',
      bodyStorage: n.debug ? n.debug().storage : null,
      raf: window.__raf ? { total: window.__raf.total, ctl: window.__raf.ctl, errors: window.__raf.errors.slice() } : null
    };
  });

  // Sample a short time series: a value frozen across 10 frames while rAF keeps
  // ticking is a code path that no longer runs, not a slow frame.
  const series = async (label, samples = 10, gapMs = 120) => {
    const s = [];
    for (let i = 0; i < samples; i++) {
      s.push(await page.evaluate(() => ({
        token: (window.__asphalt3d && window.__asphalt3d.playerToken()) || null,
        boards: window.__asphalt3d ? window.__asphalt3d.boardCount() : -1,
        raf: window.__raf ? window.__raf.total : -1,
        ctl: window.__raf ? window.__raf.ctl : -1
      }))); 
      await wait(gapMs);
    }
    out[label] = s;
  };

  out.step = 'first-load';
  await page.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
  out.booted = await boot();
  out.packsLoaded = await waitPacks();
  await wait(1500);
  out.initial = await snap();
  await series('series_initial');

  // equip the second outfit card, exactly like the contract test does
  out.step = 'equip';
  const fit = await page.evaluate(async () => {
    const cards = Array.from(document.querySelectorAll('#lockerGrid [data-outfit]'));
    if (!cards.length) return null;
    const pick = cards[1] || cards[0];
    pick.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { id: pick.getAttribute('data-outfit'), count: cards.length };
  });
  await wait(600);
  out.afterEquip = { fit, snap: await snap() };

  out.step = 'reload-after-equip';
  await page.reload({ waitUntil: 'load', timeout });
  await boot(); await waitPacks(); await wait(1500);
  out.afterReload1 = await snap();
  await series('series_reload1');

  out.step = 'switch-pueblo';
  await page.select('#blockSwitcher', 'pueblo_86');
  await wait(1500);
  out.afterPuebloSwitch = await snap();
  await series('series_puebloSwitch');

  out.step = 'reload-after-pueblo';
  await page.reload({ waitUntil: 'load', timeout });
  await boot(); await waitPacks(); await wait(2000);
  out.afterReload2 = await snap();

  await browser.close();
  srv.server.close();
  console.log(JSON.stringify(out, null, 1));
}

main().catch((e) => { console.log(JSON.stringify({ error: String(e && e.stack || e) })); process.exit(0); });
