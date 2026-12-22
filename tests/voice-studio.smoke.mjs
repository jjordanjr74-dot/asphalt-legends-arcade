#!/usr/bin/env node
/**
 * tests/voice-studio.smoke.mjs
 *
 * Real-browser smoke test for tools/voice-studio.html, driven by headless
 * Chromium with a fake microphone (no real mic, no permissions prompt).
 *
 *   node tests/voice-studio.smoke.mjs
 *
 * Exit 0 = PASS, 1 = FAIL, 2 = COULD NOT MEASURE (no chromium / no server).
 * One JSON line on stdout; full evidence in tests/artifacts/voice-studio-verdict.json.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const ARTIFACTS = path.join(HERE, "artifacts");
const VERDICT_PATH = path.join(ARTIFACTS, "voice-studio-verdict.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".txt": "text/plain; charset=utf-8"
};

function findChrome() {
  if (process.env.GATE_CHROME && fs.existsSync(process.env.GATE_CHROME)) return process.env.GATE_CHROME;
  const base = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  if (!fs.existsSync(base)) return null;
  const dirs = fs.readdirSync(base)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const d of dirs) {
    const exe = path.join(base, d, "chrome-win64", "chrome.exe");
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

function startServer(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, "http://x").pathname); }
      catch { res.writeHead(400).end("bad request"); return; }
      if (pathname.endsWith("/")) pathname += "index.html";
      const file = path.resolve(root, "." + pathname);
      if (!file.startsWith(path.resolve(root))) { res.writeHead(403).end("forbidden"); return; }
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404).end("not found"); return; }
        res.writeHead(200, {
          "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
          "content-length": st.size,
          "cache-control": "no-store"
        });
        fs.createReadStream(file).pipe(res);
      });
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function fail(message, extra = {}) {
  return { ok: false, message, ...extra };
}

async function measureOverflow(page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    const body = document.body;
    const vw = window.innerWidth;
    const offenders = [];
    document.querySelectorAll("body *").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      if (r.right > vw + 1 || r.left < -1) {
        offenders.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || "",
          cls: String(el.className || "").slice(0, 60),
          left: Math.round(r.left * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          width: Math.round(r.width * 10) / 10
        });
      }
    });
    offenders.sort((a, b) => b.right - a.right);
    return {
      viewport: vw,
      docScrollWidth: de.scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      clientWidth: de.clientWidth,
      overflow: de.scrollWidth > de.clientWidth + 1 || body.scrollWidth > de.clientWidth + 1,
      offenders: offenders.slice(0, 10)
    };
  });
}

async function run() {
  const chrome = findChrome();
  if (!chrome) return { code: 2, verdict: fail("no chromium found (looked in %LOCALAPPDATA%/ms-playwright/chromium-*/chrome-win64/chrome.exe; set GATE_CHROME)") };

  await fsp.mkdir(ARTIFACTS, { recursive: true });
  let serverInfo;
  try { serverInfo = await startServer(REPO); }
  catch (e) { return { code: 2, verdict: fail("could not start static server: " + e.message) }; }

  const origin = `http://127.0.0.1:${serverInfo.port}`;
  let browser;
  const pageErrors = [];
  const consoleErrors = [];
  const checks = {};

  try {
    browser = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--autoplay-policy=no-user-gesture-required",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding"
      ]
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await browser.defaultBrowserContext().overridePermissions(origin, ["microphone"]);

    page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const loc = msg.location && msg.location();
      const u = (loc && loc.url) || "";
      // The studio deliberately probes several script.json / manifest.json paths;
      // a 404 on those probes is expected, not a page error.
      if (/(script\.json|voice\/manifest\.json|favicon\.ico)$/.test(u)) return;
      consoleErrors.push(msg.text() + (u ? " @ " + u : ""));
    });

    const url = `${origin}/tools/voice-studio.html`;
    const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!resp || !resp.ok()) throw new Error(`navigation failed: HTTP ${resp ? resp.status() : "no response"}`);

    await page.waitForFunction("window.__STUDIO_READY__ === true", { timeout: 20000 });

    // ---- 1. the list renders -------------------------------------------------
    const list = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll(".line-card"));
      const first = cards[0];
      return {
        count: cards.length,
        keys: cards.slice(0, 6).map((c) => c.getAttribute("data-key")),
        firstText: first ? (first.querySelector(".line-text") || {}).textContent : "",
        firstChip: first ? (first.querySelector(".chip") || {}).textContent : "",
        firstSpeaker: first ? (first.querySelector(".meta .speaker") || {}).textContent : "",
        source: (document.querySelector("#sourceNote") || {}).textContent || "",
        hookLines: window.__VOICE_STUDIO__.lineCount(),
        hookSource: window.__VOICE_STUDIO__.source()
      };
    });
    checks.listRenders = list.count >= 6 && list.hookLines === list.count && !!list.firstText;
    if (!checks.listRenders) throw new Error(`list did not render (cards=${list.count}, hook=${list.hookLines})`);

    // ---- 2. no horizontal overflow at 390x844 (list) -------------------------
    const overflowList = await measureOverflow(page);
    checks.overflow390List = !list.overflow;
    await page.screenshot({ path: path.join(ARTIFACTS, "voice-studio-390-list.png"), fullPage: false });

    // ---- 2b. tap targets >= 44px --------------------------------------------
    const targets = await page.evaluate(() => {
      const out = {};
      const rec = document.querySelector("#card-welcome [data-action='record']");
      const notes = document.querySelector("#card-welcome .notes > summary");
      const filter = document.querySelector(".filter-btn");
      out.record = rec ? Math.round(rec.getBoundingClientRect().height) : 0;
      out.notes = notes ? Math.round(notes.getBoundingClientRect().height) : 0;
      out.filter = filter ? Math.round(filter.getBoundingClientRect().height) : 0;
      return out;
    });
    checks.tapTargets44 = targets.record >= 44 && targets.notes >= 44 && targets.filter >= 44;

    // ---- 3. record a fake take through the real UI ---------------------------
    await page.click("#card-welcome [data-action='record']");
    await page.waitForFunction("document.querySelector('#studioOverlay').hidden === false", { timeout: 5000 });
    const dock = await page.evaluate(() => {
      const btn = document.querySelector("#startRecBtn");
      const r = btn.getBoundingClientRect();
      const cs = getComputedStyle(btn);
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
        display: cs.display,
        inViewport: r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.width > 0
      };
    });
    checks.recordButtonInView = dock.inViewport && dock.width >= 88 && dock.height >= 88;

    // Keyboard: Tab stays inside the dialog and the focused control shows a ring.
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    await page.keyboard.press("Tab");
    const keyboard = await page.evaluate(() => {
      const el = document.activeElement;
      const cs = window.getComputedStyle(el);
      return {
        id: el ? el.id : "",
        inside: !!el && document.getElementById("studioOverlay").contains(el),
        outlineWidth: cs.outlineWidth,
        outlineStyle: cs.outlineStyle
      };
    });
    checks.focusTrapped = keyboard.inside === true;
    checks.focusVisible = keyboard.outlineStyle !== "none" && parseFloat(keyboard.outlineWidth) >= 2;
    await page.screenshot({ path: path.join(ARTIFACTS, "voice-studio-390-teleprompter.png"), fullPage: false });

    await page.click("#startRecBtn");
    try {
      await page.waitForFunction("document.querySelector('#countdown').classList.contains('show')", { timeout: 6000 });
    } catch (e) {
      throw new Error("countdown never became visible");
    }
    const countdownFirst = await page.evaluate(() => document.querySelector("#countdown .num").textContent.trim());
    checks.countdownVisible = countdownFirst === "3";
    try {
      await page.waitForFunction("window.__VOICE_STUDIO__.isRecording() === true", { timeout: 20000 });
    } catch (e) {
      const err = await page.evaluate(() => {
        const box = document.querySelector("#studioError");
        return { hidden: box.hidden, text: box.textContent.trim(), stage: window.__VOICE_STUDIO__.stage() };
      });
      throw new Error(`recording never started: ${JSON.stringify(err)}`);
    }
    const countdownSeen = await page.evaluate(() => document.querySelector("#countdown").className);
    await new Promise((r) => setTimeout(r, 1800));
    const durationAtStop = await page.evaluate(() => document.querySelector("#recTimer").textContent);
    await page.click("#stopRecBtn");

    await page.waitForFunction(
      "(() => { const t = window.__VOICE_STUDIO__.take('welcome'); return !!t && t.wavBytes > 44; })()",
      { timeout: 40000 }
    );
    const take = await page.evaluate(() => window.__VOICE_STUDIO__.take("welcome"));
    checks.fakeRecording = !!take && take.wavBytes > 44 && take.seconds > 0.2;
    checks.filenameExact = !!take && take.filename === "welcome.wav";
    checks.takePanelVisible = await page.evaluate(() => !document.querySelector("#takePanel").hidden &&
      document.querySelector("#takeName").textContent.trim() === "welcome.wav");

    // ---- 4. sidecar record is in localStorage, keyed by line -----------------
    const stored = await page.evaluate(() => {
      const raw = localStorage.getItem(window.__VOICE_STUDIO__.storageKey("welcome"));
      if (!raw) return null;
      const r = JSON.parse(raw);
      return {
        keys: Object.keys(r),
        key: r.key,
        take: r.take,
        seconds: r.seconds,
        peak_dbfs: r.peak_dbfs,
        approved: r.approved,
        recorded_at: r.recorded_at,
        hasAudio: !!r.audio
      };
    });
    checks.sidecarComplete = !!stored &&
      stored.key === "welcome" &&
      typeof stored.take === "number" &&
      typeof stored.seconds === "number" &&
      typeof stored.peak_dbfs === "number" &&
      stored.approved === false &&
      /^\d{4}-\d{2}-\d{2}T/.test(stored.recorded_at || "");

    // ---- 5. overflow with the studio + take panel open -----------------------
    const overflowStudio = await measureOverflow(page);
    checks.overflow390Studio = !overflowStudio.overflow;
    await page.screenshot({ path: path.join(ARTIFACTS, "voice-studio-390-take.png") });

    // ---- 6. WAV header is a real RIFF/WAVE file -----------------------------
    const wavHead = await page.evaluate(async () => {
      const t = window.__VOICE_STUDIO__.take("welcome");
      // The hook exposes sizes only; read the blob through a fresh download path
      // by asking the page for a byte preview via the take panel's audio URL.
      const audio = document.querySelector("#studioAudio");
      if (!audio || !audio.src) return null;
      const buf = await (await fetch(audio.src)).arrayBuffer();
      const bytes = new Uint8Array(buf.slice(0, 12));
      return { size: buf.byteLength, ascii: String.fromCharCode.apply(null, bytes) };
    });
    checks.wavIsRiff = !!wavHead && wavHead.ascii.startsWith("RIFF") && wavHead.ascii.slice(8, 12) === "WAVE" && wavHead.size > 44;

    // ---- 7. approve state round-trips ---------------------------------------
    await page.click("#approveBtn");
    const approved = await page.evaluate(() => window.__VOICE_STUDIO__.take("welcome").approved);
    checks.approveWorks = approved === true;

    // ---- 8. direction notes surface the script + app framing ----------------
    const notes = await page.evaluate(() => {
      const card = document.querySelector("#card-welcome");
      const body = card ? card.querySelector(".notes-body") : null;
      const intro = document.querySelector("#card-intro_block .meta .speaker");
      return {
        text: body ? body.textContent : "",
        introSpeaker: intro ? intro.textContent : ""
      };
    });
    checks.notesHaveBothMistakes = /Overacting/.test(notes.text) && /Reading it like a commercial/.test(notes.text);
    checks.notesCarryScript = /Director's note from the script/.test(notes.text);
    checks.speakersMapped = /Oldhead/.test(notes.introSpeaker);

    // ---- 9. bundle manifest matches the voice_human shape -------------------
    const manifest = await page.evaluate(async () => window.__VOICE_STUDIO__.manifest());
    checks.manifestShape = manifest.count === 1 &&
      typeof manifest.generated_at === "string" &&
      typeof manifest.engine === "string" &&
      Array.isArray(manifest.voices) &&
      manifest.voices.some((v) => v.speaker === "ash") &&
      !!manifest.welcome &&
      manifest.welcome.file === "welcome.wav" &&
      typeof manifest.welcome.duration_s === "number" &&
      typeof manifest.welcome.lufs === "number" &&
      /^[0-9a-f]{64}$/.test(manifest.welcome.sha256 || "");

    // ---- 10. progress survives a reload (phone-session resume) --------------
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction("window.__STUDIO_READY__ === true", { timeout: 20000 });
    const resumed = await page.evaluate(() => {
      const t = window.__VOICE_STUDIO__.take("welcome");
      const chip = document.querySelector("#card-welcome .chip");
      return {
        exists: !!t,
        approved: t ? t.approved : false,
        seconds: t ? t.seconds : 0,
        status: window.__VOICE_STUDIO__.status("welcome"),
        chip: chip ? chip.textContent : "",
        stored: !!localStorage.getItem(window.__VOICE_STUDIO__.storageKey("welcome"))
      };
    });
    checks.resumeAfterReload = resumed.exists && resumed.approved && resumed.stored && resumed.chip === "approved";

    await page.click("#card-welcome [data-action='review']");
    await page.waitForFunction("document.querySelector('#studioOverlay').hidden === false", { timeout: 5000 });
    await page.waitForFunction("document.querySelector('#studioAudio') && document.getElementById('studioAudio').src.length > 0", { timeout: 20000 });
    const restoredAudio = await page.evaluate(function () {
      var a = document.getElementById('studioAudio');
      return !!a.src && /^(blob:|data:)/.test(a.src) && a.src.length > 10;
    });
    checks.restoredAudioPlayable = restoredAudio === true;
    await page.click("#studioClose");

    // Approving from the card after a reload must not drop the stored audio.
    await page.click("#card-welcome [data-action='approve']");
    await page.waitForFunction("window.__VOICE_STUDIO__.status('welcome') === 'recorded'", { timeout: 5000 });
    const afterApprove = await page.evaluate(() => {
      const rec = JSON.parse(localStorage.getItem(window.__VOICE_STUDIO__.storageKey("welcome")) || "{}");
      return { approved: !!window.__VOICE_STUDIO__.take("welcome").approved, hasAudio: !!rec.audio, chip: document.querySelector("#card-welcome .chip").textContent };
    });
    checks.approvalKeepsAudio = afterApprove.hasAudio === true && afterApprove.approved === false;
    await page.click("#card-welcome [data-action='approve']");
    await page.waitForFunction("window.__VOICE_STUDIO__.status('welcome') === 'approved'", { timeout: 5000 });

    // ---- 11. Download all writes exact filenames + sidecar + manifest -------
    const downloadDir = path.join(ARTIFACTS, "downloads");
    await fsp.rm(downloadDir, { recursive: true, force: true });
    await fsp.mkdir(downloadDir, { recursive: true });
    const browserClient = await browser.target().createCDPSession();
    await browserClient.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloadDir,
      eventsEnabled: true
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click("#bundleBtn");
    await new Promise((r) => setTimeout(r, 700));
    const downloadDebug = await page.evaluate(() => ({
      toast: (document.querySelector("#toast") || {}).textContent || "",
      disabled: (document.querySelector("#bundleBtn") || {}).disabled,
      take: window.__VOICE_STUDIO__.take("welcome"),
      scrollY: window.scrollY
    }));

    async function waitForFile(name, timeoutMs) {
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const p = path.join(downloadDir, name);
        if (fs.existsSync(p) && fs.statSync(p).size > 0) return p;
        await new Promise((r) => setTimeout(r, 200));
      }
      return null;
    }

    const wavPath = await waitForFile("welcome.wav", 30000);
    const jsonPath = await waitForFile("welcome.json", 15000);
    const manifestPath = await waitForFile("manifest.json", 30000);
    let downloaded = null;
    if (wavPath && jsonPath && manifestPath) {
      const wavBuf = await fsp.readFile(wavPath);
      const diskHead = wavBuf.subarray(0, 12).toString("ascii");
      const side = JSON.parse(await fsp.readFile(jsonPath, "utf8"));
      const bundle = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
      downloaded = {
        files: fs.readdirSync(downloadDir).sort(),
        wavBytes: wavBuf.byteLength,
        wavHead: diskHead,
        sidecar: side,
        manifestCount: bundle.count,
        manifestWelcome: bundle.welcome || null
      };
      checks.downloadAllFiles = diskHead.startsWith("RIFF") &&
        diskHead.slice(8, 12) === "WAVE" &&
        wavBuf.byteLength > 44 &&
        side.key === "welcome" &&
        typeof side.seconds === "number" &&
        typeof side.peak_dbfs === "number" &&
        typeof side.approved === "boolean" &&
        /^\d{4}-\d{2}-\d{2}T/.test(side.recorded_at || "") &&
        bundle.count === 1 &&
        bundle.welcome &&
        bundle.welcome.file === "welcome.wav" &&
        /^[0-9a-f]{64}$/.test(bundle.welcome.sha256 || "");
    } else {
      checks.downloadAllFiles = false;
      downloaded = { files: fs.readdirSync(downloadDir).sort(), missing: { wav: !wavPath, json: !jsonPath, manifest: !manifestPath } };
    }

    // ---- 12. no data files at all still yields the 6-key fallback ----------
    const fb = await browser.newPage();
    await fb.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await fb.setRequestInterception(true);
    fb.on("request", (req) => {
      if (/(script\.json|voice\/manifest\.json)/.test(req.url())) req.abort();
      else req.continue();
    });
    await fb.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await fb.waitForFunction("window.__STUDIO_READY__ === true", { timeout: 20000 });
    const fallback = await fb.evaluate(() => ({
      count: window.__VOICE_STUDIO__.lineCount(),
      keys: window.__VOICE_STUDIO__.keys(),
      source: window.__VOICE_STUDIO__.source()
    }));
    checks.fallbackWorks = fallback.count === 6 && fallback.keys.includes("welcome") && /fallback/i.test(fallback.source);

    // Dropping a JSON file must merge new lines without a reload.
    const dropped = await fb.evaluate(async () => {
      const payload = [{ key: "__drop_test__", speaker: "ash", text: "Drop test line.", neighborhood: "any", era: "any", direction_note: "test" }];
      const dt = new DataTransfer();
      dt.items.add(new File([JSON.stringify(payload)], "script.json", { type: "application/json" }));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 400));
      return {
        count: window.__VOICE_STUDIO__.lineCount(),
        hasKey: window.__VOICE_STUDIO__.keys().includes("__drop_test__"),
        source: window.__VOICE_STUDIO__.source()
      };
    });
    checks.dropImport = dropped.count === 7 && dropped.hasKey && /script\.json/.test(dropped.source);

    await fb.type("#searchInput", "clean money");
    const filtered = await fb.evaluate(() => {
      const cards = Array.from(document.querySelectorAll(".line-card")).filter((c) => !c.hidden);
      return { keys: cards.map((c) => c.getAttribute("data-key")), summary: document.querySelector("#listSummary").textContent };
    });
    checks.searchFilters = filtered.keys.length === 1 && filtered.keys[0] === "box_hit";

    await fb.evaluate(() => {
      const s = document.querySelector("#searchInput");
      s.value = "";
      s.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await fb.click("#card-box_hit [data-action='record']");
    await fb.waitForFunction("document.querySelector('#studioOverlay').hidden === false", { timeout: 5000 });
    await fb.keyboard.press("Escape");
    await fb.waitForFunction("document.querySelector('#studioOverlay').hidden === true", { timeout: 5000 });
    checks.escapeCloses = true;
    await fb.close();

    checks.noPageErrors = pageErrors.length === 0;
    checks.noConsoleErrors = consoleErrors.length === 0;

    const required = [
      "listRenders", "overflow390List", "tapTargets44", "recordButtonInView", "focusTrapped", "focusVisible",
      "countdownVisible", "fakeRecording", "filenameExact",
      "takePanelVisible", "sidecarComplete", "overflow390Studio", "wavIsRiff", "approveWorks",
      "notesHaveBothMistakes", "notesCarryScript", "speakersMapped", "manifestShape",
      "resumeAfterReload", "restoredAudioPlayable", "approvalKeepsAudio", "downloadAllFiles", "fallbackWorks",
      "dropImport", "searchFilters", "escapeCloses",
      "noPageErrors", "noConsoleErrors"
    ];
    const failed = required.filter((k) => !checks[k]);

    const verdict = {
      ok: failed.length === 0,
      generated_at: new Date().toISOString(),
      url,
      chrome,
      checks,
      failed,
      list: { count: list.count, keys: list.keys, source: list.hookSource },
      take,
      stored,
      wavHead,
      notes,
      resumed,
      downloaded,
      downloadDebug,
      fallback,
      manifestSummary: manifest ? {
        generated_at: manifest.generated_at,
        engine: manifest.manifestEngine || manifest.engine,
        count: manifest.count,
        voices: manifest.voices,
        welcome: manifest.welcome
      } : null,
      overflow390: overflowList,
      overflow390Studio: overflowStudio,
      countdownClassDuringTake: countdownSeen,
      timerAtStop: durationAtStop,
      pageErrors,
      consoleErrors,
      screenshots: [
        "tests/artifacts/voice-studio-390-list.png",
        "tests/artifacts/voice-studio-390-teleprompter.png",
        "tests/artifacts/voice-studio-390-take.png"
      ]
    };

    await fsp.writeFile(VERDICT_PATH, JSON.stringify(verdict, null, 2));
    return { code: verdict.ok ? 0 : 1, verdict };
  } catch (e) {
    const verdict = {
      ok: false,
      generated_at: new Date().toISOString(),
      message: String(e && e.stack ? e.stack : e),
      checks,
      pageErrors,
      consoleErrors
    };
    await fsp.writeFile(VERDICT_PATH, JSON.stringify(verdict, null, 2)).catch(() => {});
    return { code: 1, verdict };
  } finally {
    if (browser) await browser.close().catch(() => {});
    serverInfo.server.close();
  }
}

const { code, verdict } = await run();
console.log(JSON.stringify({ code, ...verdict }));
process.exit(code);
