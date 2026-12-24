#!/usr/bin/env node
/**
 * DIAGNOSTIC (not a gate — the runner only globs *.test.mjs).
 *
 * Measures what a player action actually does to the score, and what a restart
 * in the same tab actually resets, so the gameplay UI contract can be written
 * against observed behaviour instead of assumptions:
 *
 *   1. per mode: state -> one Street Flick -> state -> restart (same tab) -> state
 *   2. foursquare double-fire: one click vs one Enter vs a held Enter (native repeat)
 *   3. pointer tap on the canvas in foursquare
 *
 *   node tests/probe-gameplay-ui.mjs [--timeout ms]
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
let timeout = 90000;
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
  const srv = await startServer(REPO, 8141);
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

  // Count real activations the page receives, so a score delta can be attributed
  // to a number of activations rather than guessed from the score itself.
  await page.evaluateOnNewDocument(() => {
    window.__probe = { clicks: 0, quickActionClicks: 0, keydowns: [], t0: Date.now() };
    document.addEventListener('click', (e) => {
      window.__probe.clicks += 1;
      const b = e.target && e.target.closest ? e.target.closest('#btnQuickAction') : null;
      if (b) window.__probe.quickActionClicks += 1;
    }, true);
    document.addEventListener('keydown', (e) => {
      if (window.__probe.keydowns.length < 40) window.__probe.keydowns.push({ key: e.key, repeat: !!e.repeat, trusted: !!e.isTrusted });
    }, true);
  });

  const t0 = Date.now();
  await page.setViewport({ width: 1440, height: 1600 });
  await page.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
  const boot = async () => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const ok = await page.evaluate(() => window.__ASPHALT_3D_ACTIVE === true).catch(() => false);
      if (ok) return true;
      await wait(200);
    }
    return false;
  };
  out.booted = await boot();
  out.bootMs = Date.now() - t0;
  await wait(1500);

  const snapshot = () => page.evaluate(() => {
    const g = (id) => { const el = document.getElementById(id); return el ? el.textContent.trim() : null; };
    return {
      mode: typeof currentMode !== 'undefined' ? currentMode : null,
      score: typeof score !== 'undefined' ? score : null,
      streak: typeof streak !== 'undefined' ? streak : null,
      hudMode: g('hudModeName'), hudTarget: g('hudTarget'), hudScore: g('hudScore'), hudStreak: g('hudStreak'),
      inst: g('hudInstruction'),
      marbleShots: typeof marbleShots !== 'undefined' ? marbleShots : null,
      marbleOut: typeof marblesOutCount === 'function' ? marblesOutCount() : null,
      jacksDrops: (typeof jacksBall !== 'undefined' && jacksBall) ? jacksBall.drops : null,
      jacksPicked: typeof jacksList !== 'undefined' ? jacksList.filter((k) => k.picked).length : null,
      fsRankIdx: typeof fsPlayerRankIdx !== 'undefined' ? fsPlayerRankIdx : null,
      fsRally: typeof fsRallyCount !== 'undefined' ? fsRallyCount : null,
      skullyTarget: (typeof skullyCap !== 'undefined' && skullyCap) ? skullyCap.target : null,
      skullyPos: (typeof skullyCap !== 'undefined' && skullyCap) ? [Math.round(skullyCap.x), Math.round(skullyCap.y)] : null,
      stoopStep: (typeof stoopBall !== 'undefined' && stoopBall) ? stoopBall.targetStepIdx : null,
      stoopFlight: (typeof stoopBall !== 'undefined' && stoopBall) ? stoopBall.inFlight : null,
      probe: window.__probe
    };
  });

  const clickMode = async (mode) => {
    await page.evaluate((m) => {
      const b = document.querySelector(`.mode-tab[data-mode="${m}"]`);
      if (b) b.click();
    }, mode);
    await wait(700);
  };
  const clickFlick = async () => {
    await page.evaluate(() => {
      const b = document.getElementById('btnQuickAction');
      if (b) b.click();
    });
  };

  // ---------------------------------------------------------------- per mode
  const modes = ['foursquare', 'stoopball', 'marbles', 'jacks', 'skully'];
  out.modes = [];
  for (const m of modes) {
    await clickMode(m);
    const before = await snapshot();
    await clickFlick();
    await wait(1400);
    const after = await snapshot();
    // restart in the same tab: re-activate the mode tab that is already active
    await clickMode(m);
    await wait(900);
    const restarted = await snapshot();
    // a second action after the restart, to see whether play continues
    await clickFlick();
    await wait(1400);
    const afterRestartAction = await snapshot();
    out.modes.push({ mode: m, before, after, restarted, afterRestartAction });
  }

  // ------------------------------------------------ foursquare double-fire lab
  await clickMode('foursquare');
  await wait(600);
  const lab = { };
  lab.base = await snapshot();

  // one programmatic click on the button
  await page.evaluate(() => { window.__probe.quickActionClicks = 0; window.__probe.keydowns = []; });
  await clickFlick();
  await wait(400);
  lab.oneClick = await snapshot();

  // one real mouse click through puppeteer (pointer + mouse + click)
  await page.evaluate(() => { window.__probe.quickActionClicks = 0; window.__probe.keydowns = []; });
  await page.click('#btnQuickAction').catch((e) => { lab.clickError = String(e.message); });
  await wait(400);
  lab.oneRealClick = await snapshot();

  // keyboard: focus the button, one Enter (keydown activates the button)
  await page.evaluate(() => { document.getElementById('btnQuickAction').focus(); window.__probe.quickActionClicks = 0; window.__probe.keydowns = []; });
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await wait(400);
  lab.oneEnter = await snapshot();

  // keyboard: hold Enter for ~600 ms the way a real keyboard repeats it
  await page.evaluate(() => { window.__probe.quickActionClicks = 0; window.__probe.keydowns = []; });
  await page.keyboard.down('Enter');
  for (let i = 0; i < 15; i++) { await wait(40); await page.keyboard.down('Enter'); }
  await page.keyboard.up('Enter');
  await wait(400);
  lab.holdEnter = await snapshot();

  // pointer tap on the canvas (foursquare scores on pointerdown)
  await page.evaluate(() => { window.__probe.quickActionClicks = 0; window.__probe.keydowns = []; });
  const box = await page.evaluate(() => {
    const c = document.getElementById('arcadeCanvas');
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  });
  lab.canvasBox = box;
  await page.mouse.click(box.x, box.y).catch((e) => { lab.tapError = String(e.message); });
  await wait(400);
  lab.oneCanvasTap = await snapshot();

  lab.scoreDeltas = {
    oneClick: lab.oneClick.score - lab.base.score,
    oneRealClick: lab.oneRealClick.score - lab.oneClick.score,
    oneEnter: lab.oneEnter.score - lab.oneRealClick.score,
    holdEnter: lab.holdEnter.score - lab.oneEnter.score,
    oneCanvasTap: lab.oneCanvasTap.score - lab.holdEnter.score
  };
  lab.clickCounts = {
    oneClick: lab.oneClick.probe.quickActionClicks,
    oneRealClick: lab.oneRealClick.probe.quickActionClicks,
    oneEnter: lab.oneEnter.probe.quickActionClicks,
    holdEnter: lab.holdEnter.probe.quickActionClicks,
    oneCanvasTap: lab.oneCanvasTap.probe.quickActionClicks
  };
  out.lab = lab;
  out.totalMs = Date.now() - t0;

  await browser.close().catch(() => {});
  srv.server.close();
  console.log(JSON.stringify(out));
}

main().catch((e) => { console.log(JSON.stringify({ error: String(e && e.stack || e).slice(0, 2000) })); process.exit(0); });
