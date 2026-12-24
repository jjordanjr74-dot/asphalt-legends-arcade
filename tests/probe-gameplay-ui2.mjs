#!/usr/bin/env node
/**
 * DIAGNOSTIC #2 (not a gate — the runner only globs *.test.mjs).
 *
 * Facts this settles, before the gameplay UI contract is written:
 *   A. skully restart journey: does an aimed flick score + advance hudTarget,
 *      and does re-activating the active mode tab (same tab, no reload) put
 *      hudTarget back to 'Box #1' so the next flick scores again?
 *   B. foursquare double-fire with a known multiplier (streak forced to 0 and
 *      the bodega/VIP bonuses zeroed): one click delta, one Enter delta, and a
 *      ~600 ms held Enter (native key repeat) with the activation count.
 *   C. phone orientation 390x844 and 844x390: overflow, control geometry,
 *      covered controls, clipped text.
 *
 *   node tests/probe-gameplay-ui2.mjs [--timeout ms]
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
  const out = { errors: [] };
  const srv = await startServer(REPO, 8143);
  const chrome = newestChromium();
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: true, protocolTimeout: 180000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars']
  });

  const instrument = async (page) => {
    await page.evaluateOnNewDocument(() => {
      window.__probe = { quickActionClicks: 0, allClicks: 0 };
      document.addEventListener('click', (e) => {
        window.__probe.allClicks += 1;
        if (e.target && e.target.closest && e.target.closest('#btnQuickAction')) window.__probe.quickActionClicks += 1;
      }, true);
    });
  };
  const boot = async (page, ms = 120000) => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (await page.evaluate(() => window.__ASPHALT_3D_ACTIVE === true).catch(() => false)) return true;
      await wait(200);
    }
    return false;
  };

  // ============================================================ A + B: desktop
  const page = await browser.newPage();
  page.on('pageerror', (e) => out.errors.push(String((e && e.message) || e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') out.errors.push(m.text().slice(0, 200)); });
  await instrument(page);
  await page.setViewport({ width: 1440, height: 1600 });
  await page.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
  out.booted = await boot(page);
  await wait(1500);

  const state = () => page.evaluate(() => ({
    mode: typeof currentMode !== 'undefined' ? currentMode : null,
    score: typeof score !== 'undefined' ? score : null,
    streak: typeof streak !== 'undefined' ? streak : null,
    hudTarget: document.getElementById('hudTarget').textContent.trim(),
    hudScore: document.getElementById('hudScore').textContent.trim(),
    skullyTarget: typeof skullyCap !== 'undefined' && skullyCap ? skullyCap.target : null,
    shotActive: typeof skullyShotActive !== 'undefined' ? skullyShotActive : null,
    capSpeed: typeof skullyCap !== 'undefined' && skullyCap ? Math.round(Math.hypot(skullyCap.vx, skullyCap.vy) * 100) / 100 : null,
    fsRally: typeof fsRallyCount !== 'undefined' ? fsRallyCount : null,
    clicks: window.__probe.quickActionClicks
  }));
  const clickMode = async (m) => {
    await page.evaluate((mode) => { const b = document.querySelector(`.mode-tab[data-mode="${mode}"]`); if (b) b.click(); }, m);
    await wait(700);
  };
  const flick = async () => { await page.evaluate(() => { document.getElementById('btnQuickAction').click(); }); };
  const arm = () => page.evaluate(() => {
    // Known multiplier: streak 0 -> 1x, no VIP trial, no mystery-bag bonus pending.
    streak = 0;
    const st = window.__asphaltEng;
    if (st) { st.bodegaHits = 0; st.vipTrialShotsLeft = 0; st.lastScore = score; }
    window.__probe.quickActionClicks = 0;
    return { score, mult: 1 };
  });
  const settle = async (ms = 900) => wait(ms);

  // ---- A: skully restart journey -------------------------------------------
  await clickMode('skully');
  out.skully = [];
  for (let cycle = 1; cycle <= 2; cycle++) {
    const before = await state();
    await flick();
    // wait for the cap to come to rest (score is awarded by the render loop)
    let after = null;
    for (let i = 0; i < 40; i++) {
      await wait(300);
      after = await state();
      if (after.hudTarget !== before.hudTarget || (after.capSpeed === 0 && after.shotActive === false)) break;
    }
    // restart in the same tab: the mode tab that is already active
    await clickMode('skully');
    await wait(500);
    const restarted = await state();
    // a new action after the restart
    await flick();
    let afterRestart = null;
    for (let i = 0; i < 40; i++) {
      await wait(300);
      afterRestart = await state();
      if (afterRestart.hudTarget !== restarted.hudTarget || (afterRestart.capSpeed === 0 && afterRestart.shotActive === false)) break;
    }
    out.skully.push({ cycle, before, after, restarted, afterRestart });
  }

  // ---- B: double-fire with a known multiplier ------------------------------
  await clickMode('foursquare');
  await wait(600);
  const fire = {};
  fire.arm1 = await arm();
  await wait(400);
  fire.before1 = await state();
  await flick();
  await settle(700);
  fire.afterOneClick = await state();

  fire.arm2 = await arm();
  await wait(400);
  fire.before2 = await state();
  await page.evaluate(() => document.getElementById('btnQuickAction').focus());
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await settle(700);
  fire.afterOneEnter = await state();

  fire.arm3 = await arm();
  await wait(400);
  fire.before3 = await state();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 15; i++) { await wait(40); await page.keyboard.down('Enter'); }
  await page.keyboard.up('Enter');
  await settle(700);
  fire.afterHoldEnter = await state();
  out.fire = fire;
  out.fireDeltas = {
    oneClick: fire.afterOneClick.score - fire.before1.score,
    oneClickActivations: fire.afterOneClick.clicks - fire.before1.clicks,
    oneEnter: fire.afterOneEnter.score - fire.before2.score,
    oneEnterActivations: fire.afterOneEnter.clicks - fire.before2.clicks,
    holdEnter: fire.afterHoldEnter.score - fire.before3.score,
    holdEnterActivations: fire.afterHoldEnter.clicks - fire.before3.clicks
  };

  // ---- C: phone orientation ------------------------------------------------
  const measure = async (page2) => page2.evaluate(() => {
    const de = document.documentElement;
    const vw = window.innerWidth, vh = window.innerHeight;
    const ids = ['btnQuickAction', 'btnAudioToggle', 'blockSwitcher', 'lockerToggle', 'cabinetToggle', 'arcadeCanvas', 'announcerToggle'];
    const controls = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el) { controls[id] = { missing: true }; continue; }
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const cx = Math.min(vw - 2, Math.max(1, r.left + r.width / 2));
      const cy = Math.min(vh - 2, Math.max(1, r.top + r.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      const covered = !(hit && (hit === el || el.contains(hit)));
      controls[id] = {
        rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
        w: Math.round(r.width), h: Math.round(r.height),
        inside: r.left >= -1 && r.top >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1,
        covered, hitTag: hit ? hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') : null
      };
    }
    // text clipping: elements that clip their own text
    const clipped = [];
    const all = document.querySelectorAll('.arcade-cabinet *, .hud-stat, .ctrl-btn, .mode-tab, .skully-pill, .nost-head, .nost-card label, .nost-card');
    for (const el of all) {
      const cs = getComputedStyle(el);
      if (cs.overflow !== 'hidden' && cs.overflow !== 'clip') continue;
      const txt = (el.textContent || '').trim();
      if (!txt) continue;
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
        clipped.push({ el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).split(' ')[0] : ''), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight, txt: txt.slice(0, 40) });
      }
      if (clipped.length > 12) break;
    }
    const wide = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > de.clientWidth + 1) wide.push({ el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''), right: Math.round(r.right) });
    }
    wide.sort((a, b) => b.right - a.right);
    return { vw, vh, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, controls, clipped, widest: wide.slice(0, 6) };
  });

  out.phones = {};
  for (const [name, vp] of [['portrait390x844', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ['landscape844x390', { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    const p2 = await browser.newPage();
    p2.on('pageerror', (e) => out.errors.push(name + ': ' + String((e && e.message) || e).slice(0, 200)));
    p2.on('console', (m) => { if (m.type() === 'error') out.errors.push(name + ': ' + m.text().slice(0, 200)); });
    await instrument(p2);
    await p2.setViewport(vp);
    await p2.goto(`${srv.origin}/index.html`, { waitUntil: 'load', timeout });
    const ok = await boot(p2);
    await wait(1500);
    out.phones[name] = { booted: ok, onLoad: await measure(p2) };
    await p2.evaluate(() => { const b = document.querySelector('.mode-tab[data-mode="foursquare"]'); if (b) b.click(); });
    await wait(1200);
    out.phones[name].afterModeSwitch = await measure(p2);
    await p2.close().catch(() => {});
  }

  await browser.close().catch(() => {});
  srv.server.close();
  console.log(JSON.stringify(out));
}

main().catch((e) => { console.log(JSON.stringify({ error: String((e && e.stack) || e).slice(0, 2000) })); process.exit(0); });
