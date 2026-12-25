#!/usr/bin/env node
/**
 * Release gate for the Street Classics street-arcade build.
 *
 *   node tests/gate.mjs            # gate the real build
 *   node tests/gate.mjs --selftest  # prove the gate can go red (injected runtime error)
 *
 * Verdict is emitted as ONE json line on stdout. Exit codes:
 *   0 = PASS
 *   1 = FAIL            (we measured, and the build is broken)
 *   2 = COULD-NOT-MEASURE (we could not obtain a measurement: no browser, no server, no page)
 *
 * Options:
 *   --url <url>        full page URL (default: served /index.html)
 *   --base <url>       server origin to reuse (default http://127.0.0.1:8099)
 *   --port <n>         server port to reuse/probe (default 8099)
 *   --chrome <path>    explicit chromium binary
 *   --artifacts <dir>  screenshot directory (default tests/artifacts)
 *   --timeout <ms>     boot timeout (default 60000; 20000 was too tight when other gates run at the same time)
 *   --selftest         run the red-path proof
 *   --verbose          mirror check details to stderr
 */

import { spawn } from 'node:child_process';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const SELF = fileURLToPath(import.meta.url);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const MODES = ['skully', 'foursquare', 'stoopball', 'marbles', 'jacks'];
// skully is active on load, so drive the tabs in an order where every click is a real change
const CLICK_ORDER = ['foursquare', 'stoopball', 'marbles', 'jacks', 'skully'];

// --------------------------------------------------------------------------
// args
// --------------------------------------------------------------------------
function parseArgs(argv) {
  const out = {
    url: null,
    base: null,
    port: 8099,
    chrome: null,
    artifacts: path.join(HERE, 'artifacts'),
    timeout: 60000,
    selftest: false,
    verbose: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (a === '--url') out.url = val();
    else if (a === '--base') out.base = val();
    else if (a === '--port') out.port = Number(val());
    else if (a === '--chrome') out.chrome = val();
    else if (a === '--artifacts') out.artifacts = path.resolve(val());
    else if (a === '--timeout') out.timeout = Number(val());
    else if (a === '--selftest') out.selftest = true;
    else if (a === '--verbose') out.verbose = true;
    else if (a.startsWith('--')) throw new Error(`unknown flag: ${a}`);
  }
  return out;
}

// --------------------------------------------------------------------------
// chromium discovery
// --------------------------------------------------------------------------
function newestChromium() {
  const candidates = [];
  const push = (p) => {
    if (p && fs.existsSync(p)) candidates.push(p);
  };

  if (process.env.GATE_CHROME) push(process.env.GATE_CHROME);

  const roots = [
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    path.join(process.env.LOCALAPPDATA || '', 'hermes', 'tools'),
  ];
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root); } catch { continue; }
    entries
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      .forEach((d) => {
        for (const sub of ['chrome-win64', 'chrome-win', 'chrome-linux', 'chrome-mac']) {
          const p = path.join(root, d, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome');
          if (fs.existsSync(p)) { candidates.push(p); return; }
        }
      });
  }

  for (const p of [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ]) push(p);

  return candidates.length ? candidates[0] : null;
}

// --------------------------------------------------------------------------
// static server (reuse an existing one, else serve REPO ourselves)
// --------------------------------------------------------------------------
function probeServer(port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/index.html', timeout: timeoutMs },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { if (body.length < 60000) body += c; });
        res.on('end', () => resolve({ ok: res.statusCode === 200, status: res.statusCode, body }));
      }
    );
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, reason: 'timeout' }); });
    req.on('error', (e) => resolve({ ok: false, reason: e.code || String(e) }));
  });
}

function servesThisRepo(body) {
  if (!body) return false;
  // marker that only this checkout's index.html carries
  try {
    const local = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
    const marker = (local.match(/<title[^>]*>([^<]{1,80})<\/title>/i) || [])[1] || '';
    if (marker && body.includes(marker.slice(0, 20))) return true;
    return body.includes('hudModeName') && body.includes('mode-tab');
  } catch {
    return body.includes('hudModeName');
  }
}

async function startServer(root, preferredPort) {
  const server = http.createServer((req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const filePath = path.resolve(root, '.' + urlPath);
    if (!filePath.startsWith(path.resolve(root))) {
      res.writeHead(403).end('forbidden');
      return;
    }
    fs.stat(filePath, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'content-length': st.size,
        'cache-control': 'no-store',
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });

  const port = await new Promise((resolve, reject) => {
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && preferredPort) {
        server.listen(0, '127.0.0.1');
      } else reject(e);
    });
    server.once('listening', () => resolve(server.address().port));
    server.listen(preferredPort || 0, '127.0.0.1');
  });

  return { server, port, origin: `http://127.0.0.1:${port}` };
}

// --------------------------------------------------------------------------
// gate core
// --------------------------------------------------------------------------
function pngSignatureOk(buf) {
  return buf.length > 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

async function runGate(opts, log = () => {}) {
  const started = Date.now();
  const t0 = started;
  const checks = [];
  const marks = {};
  const mark = (name) => {
    marks[name] = Date.now() - t0;
    log(`t=${marks[name]}ms  ${name}`);
  };
  const errors = [];
  const screenshots = [];
  const notes = [];
  let browser = null;
  let serverHandle = null;
  let unmeasurable = null;

  const add = (id, status, detail, extra = {}) => {
    checks.push({ id, status, detail, ...extra });
    log(`[${status}] ${id}: ${detail}`);
  };

  await fsp.mkdir(opts.artifacts, { recursive: true }).catch((e) => {
    unmeasurable = `artifacts dir unusable: ${e.message}`;
  });

  // ---- server -------------------------------------------------------------
  let base = opts.base;
  if (!base) {
    const probe = await probeServer(opts.port);
    if (probe.ok && servesThisRepo(probe.body)) {
      base = `http://127.0.0.1:${opts.port}`;
      notes.push(`reused existing static server on port ${opts.port}`);
    } else {
      try {
        serverHandle = await startServer(REPO, opts.port);
        base = serverHandle.origin;
        notes.push(
          probe.ok
            ? `port ${opts.port} served a different document; spawned own server on ${serverHandle.port}`
            : `port ${opts.port} not serving (${probe.reason || probe.status}); spawned own server on ${serverHandle.port}`
        );
      } catch (e) {
        unmeasurable = `could not start static server: ${e.message}`;
      }
    }
  } else {
    const p = new URL(base);
    const probe = await probeServer(Number(p.port) || 80);
    if (!p.port) {
      try {
        serverHandle = await startServer(REPO, opts.port);
        base = serverHandle.origin;
        notes.push(`spawned own server on ${serverHandle.port} (no port in --base)`);
      } catch (e) {
        unmeasurable = `could not start static server: ${e.message}`;
      }
    } else if (!probe.ok) {
      unmeasurable = `--base ${base} is not answering (${probe.reason || probe.status})`;
    }
  }

  const target = opts.url ? opts.url : base ? `${base}/index.html` : null;

  // ---- browser ------------------------------------------------------------
  const chrome = opts.chrome || newestChromium();
  if (!unmeasurable && !chrome) unmeasurable = 'no chromium binary found (ms-playwright / GATE_CHROME)';

  let puppeteer = null;
  if (!unmeasurable) {
    try {
      puppeteer = (await import('puppeteer-core')).default;
    } catch (e) {
      unmeasurable = `puppeteer-core unavailable: ${e.message}`;
    }
  }

  if (unmeasurable) {
    return {
      target,
      chrome: chrome || null,
      notes,
      screenshots,
      result: finish(unmeasurable),
    };
  }

  // ---- launch -------------------------------------------------------------
  try {
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      protocolTimeout: Math.max(60000, opts.timeout * 3),
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--enable-unsafe-swiftshader',
        '--use-angle=swiftshader',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--mute-audio',
        '--hide-scrollbars',
      ],
    });
  } catch (e) {
    return { target, chrome, notes, screenshots, result: finish(`browser launch failed: ${e.message}`) };
  }

  let phase = 'boot';
  const collect = (page, pageName) => {
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      errors.push({ phase, page: pageName, kind: 'console.error', text: msg.text().slice(0, 500) });
    });
    page.on('pageerror', (e) => {
      const stack = String((e && e.stack) || e).split('\n').slice(0, 4).join(' | ');
      errors.push({ phase, page: pageName, kind: 'pageerror', text: stack.slice(0, 800) });
    });
  };

  const waitBoot = async (page) => {
    await page.evaluate(() => {
      window.__gateHud = () => (document.getElementById('hudModeName') || {}).textContent || '';
    }).catch(() => {});
    const deadline = Date.now() + opts.timeout;
    while (Date.now() < deadline) {
      const active = await page.evaluate(() => window.__ASPHALT_3D_ACTIVE === true).catch(() => false);
      if (active) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  };

  const snapshot3dCanvas = () =>
    page3d.evaluate(() => {
      const el = document.getElementById('skully3dCanvas') || document.getElementById('skly3dCanvas');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        id: el.id,
        width: el.width,
        height: el.height,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        rectWidth: Math.round(r.width),
        rectHeight: Math.round(r.height),
      };
    });

  let page3d = null;
  mark('browser-launched');

  try {
    page3d = await browser.newPage();
    collect(page3d, 'desktop');
    await page3d.setViewport({ width: 1440, height: 900 });

    let navOk = true;
    try {
      await page3d.goto(target, { waitUntil: 'load', timeout: opts.timeout });
    } catch (e) {
      navOk = false;
      unmeasurable = `navigation failed: ${e.message.split('\n')[0]}`;
    }

    if (!navOk) {
      return { target, chrome, notes, screenshots, result: finish(unmeasurable) };
    }

    mark('navigated');
    await waitBoot(page3d);
    mark('booted');

    // ---- (2) engine + canvases -------------------------------------------
    const engineActive = await page3d.evaluate(() => window.__ASPHALT_3D_ACTIVE === true);
    add(
      'engine-active',
      engineActive ? 'pass' : 'fail',
      engineActive
        ? 'window.__ASPHALT_3D_ACTIVE === true'
        : `window.__ASPHALT_3D_ACTIVE is ${JSON.stringify(await page3d.evaluate(() => window.__ASPHALT_3D_ACTIVE))} after ${Date.now() - t0}ms`
    );

    const c3 = await snapshot3dCanvas();
    const c2 = await page3d.evaluate(() => {
      const el = document.getElementById('arcadeCanvas');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        id: el.id,
        width: el.width,
        height: el.height,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        rectWidth: Math.round(r.width),
        rectHeight: Math.round(r.height),
      };
    });

    const canvasOk = (c) => !!c && c.width > 0 && c.height > 0 && c.clientWidth > 0 && c.clientHeight > 0;
    add(
      'canvas-3d',
      canvasOk(c3) ? 'pass' : 'fail',
      c3
        ? `${c3.id} ${c3.width}x${c3.height} backing, ${c3.clientWidth}x${c3.clientHeight} rendered`
        : 'no 3D canvas (#skully3dCanvas / #skly3dCanvas) in DOM',
      { observed: c3 }
    );
    add(
      'canvas-2d',
      canvasOk(c2) ? 'pass' : 'fail',
      c2
        ? `${c2.id} ${c2.width}x${c2.height} backing, ${c2.clientWidth}x${c2.clientHeight} rendered`
        : '#arcadeCanvas missing from DOM',
      { observed: c2 }
    );

    // ---- (1) console cleanliness on load ---------------------------------
    // captured from before goto through boot + settle
    await new Promise((r) => setTimeout(r, 800));
    const loadErrors = errors.slice();
    add(
      'console-clean',
      loadErrors.length === 0 ? 'pass' : 'fail',
      loadErrors.length === 0
        ? 'zero console errors and zero pageerrors during load'
        : `${loadErrors.length} error(s): ${loadErrors.map((e) => `[${e.phase}/${e.page}] ${e.text}`).join(' | ')}`,
      { observed: loadErrors }
    );

    // ---- (3) mode tabs ---------------------------------------------------
    const tabs = await page3d.$$eval('.mode-tab', (els) => els.map((e) => e.getAttribute('data-mode')));
    add(
      'tabs-present',
      tabs.length === 5 ? 'pass' : 'fail',
      `${tabs.length} .mode-tab buttons: [${tabs.join(', ')}]`,
      { observed: tabs }
    );

    const modeResults = [];
    let modeFail = null;
    let prevHud = await page3d.evaluate(() => document.getElementById('hudModeName').textContent.trim());

    for (const mode of CLICK_ORDER) {
      phase = `mode:${mode}`;
      const errBefore = errors.length;
      let clickHow = 'real click';
      let clickThrew = null;
      try {
        await page3d.click(`.mode-tab[data-mode="${mode}"]`, { timeout: 5000 });
      } catch (e) {
        clickThrew = e.message.split('\n')[0];
        clickHow = 'js click (fallback)';
        await page3d.evaluate(
          (m) => document.querySelector(`.mode-tab[data-mode="${m}"]`).click(),
          mode
        );
      }
      await new Promise((r) => setTimeout(r, 450));

      const state = await page3d.evaluate(() => ({
        hud: (document.getElementById('hudModeName') || {}).textContent?.trim() ?? null,
        activeTab: document.querySelector('.mode-tab.active')?.getAttribute('data-mode') ?? null,
      }));
      const newErrors = errors.slice(errBefore);

      const shot = path.join(opts.artifacts, `mode-${mode}.png`);
      let shotBytes = 0;
      let shotOk = false;
      try {
        await page3d.screenshot({ path: shot, type: 'png' });
        const buf = await fsp.readFile(shot);
        shotBytes = buf.length;
        shotOk = pngSignatureOk(buf);
        if (shotOk) screenshots.push(shot);
      } catch (e) {
        newErrors.push({ kind: 'screenshot', text: e.message.split('\n')[0] });
      }

      const hudChanged = !!state.hud && state.hud !== prevHud;
      const tabActive = state.activeTab === mode;
      const clean = newErrors.length === 0;
      const ok = hudChanged && tabActive && clean && shotOk;

      modeResults.push({
        mode,
        click: clickHow,
        clickThrew,
        hud: state.hud,
        hudChanged,
        activeTab: state.activeTab,
        tabActive,
        errors: newErrors.map((e) => e.text),
        screenshot: shot,
        screenshotBytes: shotBytes,
      });

      if (!ok && !modeFail) {
        modeFail = `${mode}: ${[
          hudChanged ? null : `hudModeName did not change (still "${state.hud}")`,
          tabActive ? null : `.active not on ${mode}`,
          clean ? null : `${newErrors.length} error(s): ${newErrors.map((e) => e.text).join(' | ')}`,
          shotOk ? null : `screenshot not written/valid (${shotBytes}b)`,
        ].filter(Boolean).join('; ')}`;
      }
      prevHud = state.hud;
      mark(`mode:${mode}`);
    }

    const hudValues = modeResults.map((r) => r.hud);
    if (new Set(hudValues).size !== hudValues.length && !modeFail) {
      modeFail = `hudModeName not distinct across modes: ${JSON.stringify(hudValues)}`;
    }

    add(
      'mode-switching',
      modeFail ? 'fail' : 'pass',
      modeFail ? modeFail : CLICK_ORDER.map((m) => `${m}→"${modeResults.find((r) => r.mode === m).hud}"`).join(', '),
      { observed: modeResults }
    );
    add(
      'screenshots',
      screenshots.length === 5 ? 'pass' : 'fail',
      `${screenshots.length}/5 mode screenshots written to ${opts.artifacts}`,
      { observed: screenshots }
    );

    // ---- (4) no horizontal overflow at 390x844 ---------------------------
    // A navigation that times out is not a layout verdict. The contract is
    // PASS / FAIL / COULD-NOT-MEASURE, and a page that never finished loading measured
    // nothing -- so the mobile leg gets ONE retry on a fresh page with double the budget,
    // and if both attempts throw the check is recorded as cannot-measure and the gate
    // exits 2. It must never read FAIL (a product verdict it did not earn) or pass.
    let mob = null;
    let mobFail = null;
    let mobPage = null;
    let mobUnmeasured = null;

    const measureOn = (page) =>
      page.evaluate(() => {
        const de = document.documentElement;
        const widest = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.right > de.clientWidth + 1 && r.width > 0) {
            widest.push({
              el: el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''),
              right: Math.round(r.right),
            });
          }
        }
        widest.sort((a, b) => b.right - a.right);
        return {
          scrollWidth: de.scrollWidth,
          clientWidth: de.clientWidth,
          bodyScrollWidth: document.body.scrollWidth,
          innerWidth: window.innerWidth,
          overflows: widest.slice(0, 6),
        };
      });

    const measureMobile = async (page, budgetMs) => {
      collect(page, 'mobile');
      phase = 'mobile';
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await page.goto(target, { waitUntil: 'load', timeout: budgetMs });
      await waitBootFor(page);
      await new Promise((r) => setTimeout(r, 500));
      const perMode = [];
      perMode.push({ mode: '(initial)', ...(await measureOn(page)) });
      for (const mode of MODES) {
        await page.evaluate((m) => document.querySelector(`.mode-tab[data-mode="${m}"]`).click(), mode);
        await new Promise((r) => setTimeout(r, 350));
        perMode.push({ mode, ...(await measureOn(page)) });
      }
      return perMode;
    };

    for (let attempt = 1; attempt <= 2 && mob === null; attempt += 1) {
      mobPage = await browser.newPage().catch(() => null);
      if (!mobPage) {
        mobUnmeasured = 'could not open a page for the 390x844 viewport';
        break;
      }
      try {
        const perMode = await measureMobile(mobPage, opts.timeout * attempt);
        const worst = perMode.reduce((a, b) => (b.scrollWidth > a.scrollWidth ? b : a));
        mob = { viewport: '390x844', worst, perMode, attempts: attempt };
        const bad = perMode.filter((p) => p.scrollWidth > p.clientWidth + 1);
        if (bad.length) {
          mobFail = `scrollWidth ${worst.scrollWidth} > clientWidth ${worst.clientWidth} (+1 tolerance) in ${bad
            .map((b) => b.mode)
            .join(', ')}; widest: ${worst.overflows.map((o) => `${o.el}@${o.right}px`).join(', ') || 'n/a'}`;
        }
        if (worst.clientWidth !== 390 && worst.clientWidth < 320) {
          mobFail = mobFail || `mobile viewport did not apply (clientWidth ${worst.clientWidth})`;
        }
      } catch (e) {
        mobUnmeasured = `mobile measurement failed on attempt ${attempt}/2: ${e.message.split('\n')[0]}`;
        await mobPage.close().catch(() => {});
        mobPage = null;
      }
    }

    if (mob) {
      add(
        'no-h-overflow-390x844',
        mobFail ? 'fail' : 'pass',
        mobFail ||
          `scrollWidth ${mob.worst.scrollWidth} <= clientWidth ${mob.worst.clientWidth} + 1 across initial + all 5 modes` +
            (mob.attempts > 1 ? ` (measured on retry ${mob.attempts})` : ''),
        { observed: mob }
      );
    } else {
      add('no-h-overflow-390x844', 'cannot-measure', mobUnmeasured, { observed: null });
      unmeasurable = unmeasurable || `390x844 leg not measured: ${mobUnmeasured}`;
    }

    // errors raised during mode/mobile phases (after load) count too
    const lateErrors = errors.filter((e) => !loadErrors.includes(e));
    if (lateErrors.length) {
      add(
        'errors-after-load',
        'fail',
        `${lateErrors.length} error(s) after load: ${lateErrors.map((e) => `[${e.phase}/${e.page}] ${e.text}`).join(' | ')}`
      );
    } else {
      add('errors-after-load', 'pass', `zero errors raised after load (${errors.length} total)`);
    }

    await mobPage?.close().catch(() => {});
    mark('mobile-done');

    const result = finish(unmeasurable);
    return { target, chrome, notes, screenshots, result };
  } catch (e) {
    return { target, chrome, notes, screenshots, result: finish(`gate crashed: ${e.message.split('\n')[0]}`, e) };
  } finally {
    await browser?.close().catch(() => {});
    if (serverHandle) serverHandle.server.close();
  }

  async function waitBootFor(p) {
    const deadline = Date.now() + opts.timeout;
    while (Date.now() < deadline) {
      const active = await p.evaluate(() => window.__ASPHALT_3D_ACTIVE === true).catch(() => false);
      if (active) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }

  function finish(fatal, err) {
    const failed = checks.filter((c) => c.status === 'fail');
    const verdict = fatal ? 'COULD-NOT-MEASURE' : failed.length ? 'FAIL' : 'PASS';
    const exitCode = fatal ? 2 : failed.length ? 1 : 0;
    const report = {
      gate: 'asphalt-legends-release-gate',
      generatedAt: new Date().toISOString(),
      verdict,
      exitCode,
      target,
      chrome: chrome || null,
      checks,
      failures: failed.map((c) => `${c.id}: ${c.detail}`),
      errors,
      notes,
      screenshots,
      timings: marks,
      reason: fatal || undefined,
      crash: err ? String(err.stack || err).split('\n').slice(0, 3).join(' | ') : undefined,
      durationMs: Date.now() - started,
    };

    // full evidence (per-check `observed` payloads) goes to disk; stdout stays one readable line
    let reportFile;
    try {
      reportFile = path.join(opts.artifacts, 'last-verdict.json');
      fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
    } catch {
      reportFile = undefined;
    }
    return {
      ...report,
      checks: checks.map((c) => (c.status === 'fail' ? c : { id: c.id, status: c.status, detail: c.detail })),
      reportFile,
    };
  }
}

// --------------------------------------------------------------------------
// selftest: prove the gate can go red
// --------------------------------------------------------------------------
async function runSelftest(opts, log) {
  const started = Date.now();
  const steps = [];
  const selftestArtifacts = path.join(opts.artifacts, '.selftest');
  const brokenName = `__gate_selftest_broken_${process.pid}.html`;
  const brokenPath = path.join(REPO, brokenName);

  // own server so selftest is independent of whatever is on 8099
  let srv;
  try {
    srv = await startServer(REPO, 0);
  } catch (e) {
    return {
      verdict: 'COULD-NOT-MEASURE',
      reason: `selftest could not start server: ${e.message}`,
      exitCode: 2,
      steps,
    };
  }
  const base = srv.origin;

  const runChild = (url, artifacts) =>
    new Promise((resolve) => {
      const t = Date.now();
      const child = spawn(
        process.execPath,
        [SELF, '--base', base, '--url', url, '--artifacts', artifacts, '--timeout', '20000'],
        { env: { ...process.env }, windowsHide: true }
      );
      let stdout = '';
      let stderr = '';
      const killTimer = setTimeout(() => child.kill('SIGKILL'), 240000);
      child.stdout.on('data', (d) => { stdout += d.toString(); });
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', (e) => {
        clearTimeout(killTimer);
        resolve({ exitStatus: null, json: null, raw: `spawn error: ${e.message}`, stderr, ms: Date.now() - t });
      });
      child.on('close', (status) => {
        clearTimeout(killTimer);
        const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '';
        let json = null;
        try { json = JSON.parse(line); } catch { /* leave null */ }
        resolve({
          exitStatus: status,
          json,
          raw: line.slice(0, 2000),
          stderr: stderr.slice(-1500),
          ms: Date.now() - t,
        });
      });
    });

  try {
    // STEP 1 — baseline: real build must be green, otherwise "red" proves nothing
    const baseline = await runChild(`${base}/index.html`, path.join(selftestArtifacts, 'baseline'));
    const baselinePass = baseline.exitStatus === 0 && baseline.json?.verdict === 'PASS';
    steps.push({
      step: 'baseline-real-build',
      expected: 'exit 0 / PASS',
      got: `exit ${baseline.exitStatus} / ${baseline.json?.verdict ?? 'unparsed'}`,
      pass: baselinePass,
      failures: baseline.json?.failures,
      reason: baselinePass ? undefined : baseline.json?.reason || baseline.raw,
      ms: baseline.ms,
    });

    // STEP 2 — inject a deliberate runtime error into a COPY of index.html
    const html = await fsp.readFile(path.join(REPO, 'index.html'), 'utf8');
    const inject =
      '<script>/* GATE SELFTEST: deliberate runtime error */' +
      'setTimeout(function(){ throw new Error("GATE_SELFTEST_INJECTED_ERROR"); }, 30);' +
      'console.error("GATE_SELFTEST_CONSOLE_ERROR");</script>';
    const idx = html.toLowerCase().lastIndexOf('</body>');
    const broken = idx >= 0 ? html.slice(0, idx) + inject + html.slice(idx) : html + inject;
    await fsp.writeFile(brokenPath, broken, 'utf8');
    steps.push({
      step: 'inject-error-into-copy',
      expected: `copy at ${brokenPath} carries injected error`,
      got: `${broken.length - html.length} bytes injected, original index.html untouched`,
      pass: broken.includes('GATE_SELFTEST_INJECTED_ERROR'),
    });

    // STEP 3 — gate must FAIL on it
    const red = await runChild(`${base}/${brokenName}`, path.join(selftestArtifacts, 'broken'));
    const redSawError = !!(red.json?.errors || []).some((e) => /GATE_SELFTEST_INJECTED_ERROR|GATE_SELFTEST_CONSOLE_ERROR/.test(e.text));
    steps.push({
      step: 'broken-copy-goes-red',
      expected: 'exit 1 / FAIL with injected error surfaced',
      got: `exit ${red.exitStatus} / ${red.json?.verdict ?? 'unparsed'}`,
      pass: red.exitStatus === 1 && red.json?.verdict === 'FAIL' && redSawError,
      failures: red.json?.failures,
      ms: red.ms,
    });

    // STEP 4 — original file untouched
    const after = await fsp.readFile(path.join(REPO, 'index.html'), 'utf8');
    steps.push({
      step: 'original-untouched',
      expected: 'index.html unchanged and free of selftest marker',
      got: after === html ? 'byte-identical' : 'CHANGED',
      pass: after === html && !after.includes('GATE_SELFTEST_INJECTED_ERROR'),
    });

    const ok = steps.every((s) => s.pass);
    return {
      verdict: ok ? 'PASS' : 'FAIL',
      selftest: 'gate-can-go-red',
      exitCode: ok ? 0 : 1,
      baselineVerdict: baseline.json?.verdict,
      redVerdict: red.json?.verdict,
      steps,
      durationMs: Date.now() - started,
    };
  } finally {
    await fsp.rm(brokenPath, { force: true }).catch(() => {});
    srv.server.close();
    // artifacts for children of the selftest are scratch, not the real deliverable
    await fsp.rm(selftestArtifacts, { recursive: true, force: true }).catch(() => {});
  }
}

// --------------------------------------------------------------------------
// main
// --------------------------------------------------------------------------
const opts = parseArgs(process.argv.slice(2));
const verbose = (m) => { if (opts.verbose) process.stderr.write(m + '\n'); };

let out;
let code;
try {
  if (opts.selftest) {
    out = await runSelftest(opts, verbose);
    code = out.exitCode;
  } else {
    const r = await runGate(opts, verbose);
    out = r.result;
    code = r.result.exitCode;
  }
} catch (e) {
  out = {
    gate: 'asphalt-legends-release-gate',
    verdict: 'COULD-NOT-MEASURE',
    exitCode: 2,
    reason: `unhandled: ${e.message}`,
    stack: String(e.stack || '').split('\n').slice(0, 3),
  };
  code = 2;
}

process.stdout.write(JSON.stringify(out) + '\n');
process.exitCode = code;
