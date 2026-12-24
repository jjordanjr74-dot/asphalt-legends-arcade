#!/usr/bin/env node
/** DIAGNOSTIC #3 — verifies the three product changes before the gate is written.
 *   A. btnStartOver exists, resets score/streak/hudTarget, and the next flick scores
 *   B. a held Enter on the Flick button now activates ONCE
 *   C. 844x390 landscape: the canvas fits inside the viewport, aspect held
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = path.resolve(HERE, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
let timeout = 90000;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) if (argv[i] === '--timeout') timeout = Number(argv[++i]);

function newestChromium() {
  const out = [];
  const push = (p) => { if (p && fs.existsSync(p)) out.push(p); };
  try { const root = path.join(process.env.LOCALAPPDATA || '', 'puppeteer', 'chrome'); for (const d of fs.readdirSync(root)) push(path.join(root, d, 'chrome-win64', 'chrome.exe')); } catch {}
  try {
    const root = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
    for (const d of fs.readdirSync(root).filter((x) => /^chromium-\d+$/.test(x))) {
      for (const sub of ['chrome-win64', 'chrome-win', 'chrome-linux']) push(path.join(root, d, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome'));
    }
  } catch {}
  for (const p of ['C:/Program Files/Google/Chrome/Application/chrome.exe']) push(p);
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
  const out = { errors: [] };
  const srv = await startServer(REPO, 8145);
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({
    executablePath: newestChromium(), headless: true, protocolTimeout: 180000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required']
  });
  const tab = await browser.newPage();
  tab.on('pageerror', (e) => out.errors.push(String((e && e.message) || e).slice(0, 200)));
  tab.on('console', (m) => { if (m.type() === 'error') out.errors.push(m.text().slice(0, 200)); });
  await tab.evaluateOnNewDocument(() => {
    window.__probe = { quickActionClicks: 0 };
    document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#btnQuickAction')) window.__probe.quickActionClicks += 1; }, true);
  });
  await tab.setViewport({ width: 1440, height: 1600 });
  await tab.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
  const boot = async (pg) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) { if (await pg.evaluate(() => window.__ASPHALT_3D_ACTIVE === true).catch(() => false)) return true; await wait(200); }
    return false;
  };
  out.booted = await boot(tab);
  await wait(1500);
  const state = () => tab.evaluate(() => ({
    score: score, streak: streak,
    hudScore: document.getElementById('hudScore').textContent.trim(),
    hudTarget: document.getElementById('hudTarget').textContent.trim(),
    hudStreak: document.getElementById('hudStreak').textContent.trim(),
    clicks: window.__probe.quickActionClicks,
    hasStartOver: !!document.getElementById('btnStartOver')
  }));
  const clickMode = async (m) => { await tab.evaluate((mode) => document.querySelector(`.mode-tab[data-mode="${mode}"]`).click(), m); await wait(700); };
  const flick = async () => tab.evaluate(() => document.getElementById('btnQuickAction').click());
  const startOver = async () => { await tab.evaluate(() => { const b = document.getElementById('btnStartOver'); if (b) b.click(); }); await wait(600); };
  const arm = () => tab.evaluate(() => {
    streak = 0;
    const st = window.__asphaltEng;
    if (st) { st.bodegaHits = 0; st.vipTrialShotsLeft = 0; st.lastScore = score; st.lastStreak = 0; }
    window.__probe.quickActionClicks = 0;
  });

  await clickMode('foursquare');
  out.journey = [];
  for (let cycle = 1; cycle <= 2; cycle++) {
    await startOver();
    const start = await state();
    await flick();
    await wait(700);
    const afterAction = await state();
    await startOver();
    const restarted = await state();
    await flick();
    await wait(700);
    const afterRestartAction = await state();
    out.journey.push({ cycle, start, afterAction, restarted, afterRestartAction });
  }

  // held Enter
  await arm();
  await wait(400);
  const beforeHold = await state();
  await tab.evaluate(() => document.getElementById('btnQuickAction').focus());
  await tab.keyboard.down('Enter');
  for (let i = 0; i < 15; i++) { await wait(40); await tab.keyboard.down('Enter'); }
  await tab.keyboard.up('Enter');
  await wait(700);
  const afterHold = await state();
  out.hold = { beforeHold, afterHold, activations: afterHold.clicks - beforeHold.clicks, delta: afterHold.score - beforeHold.score };

  // landscape
  const land = await browser.newPage();
  land.on('pageerror', (e) => out.errors.push('land: ' + String((e && e.message) || e).slice(0, 200)));
  await land.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await land.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
  out.landBooted = await boot(land);
  await wait(1500);
  out.landscape = await land.evaluate(() => {
    const r = document.getElementById('arcadeCanvas').getBoundingClientRect();
    const wrap = document.querySelector('.canvas-wrap').getBoundingClientRect();
    const de = document.documentElement;
    return {
      vw: innerWidth, vh: innerHeight, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth,
      canvas: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
      canvasAspect: Math.round((r.width / r.height) * 1000) / 1000,
      wrapHeight: Math.round(wrap.height),
      fitsV: r.top >= -1 && r.bottom <= innerHeight + 1,
      fitsH: r.left >= -1 && r.right <= innerWidth + 1
    };
  });
  // portrait regression check (must not change)
  const port = await browser.newPage();
  await port.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await port.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
  out.portBooted = await boot(port);
  await wait(1200);
  out.portrait = await port.evaluate(() => {
    const r = document.getElementById('arcadeCanvas').getBoundingClientRect();
    const de = document.documentElement;
    return { vw: innerWidth, vh: innerHeight, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, canvas: [Math.round(r.width), Math.round(r.height)], canvasAspect: Math.round((r.width / r.height) * 1000) / 1000 };
  });

  await browser.close().catch(() => {});
  srv.server.close();
  console.log(JSON.stringify(out));
}
main().catch((e) => { console.log(JSON.stringify({ error: String((e && e.stack) || e).slice(0, 1500) })); process.exit(0); });
