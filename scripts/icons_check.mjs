#!/usr/bin/env node
/**
 * PWA icon gate for Street Classics.
 * ---------------------------------------------------------------------------
 * manifest.json is a promise about pixels. This gate reads the actual PNG
 * container of every icon it declares (IHDR chunk, no decoding, no deps) and
 * refuses the build when:
 *
 *   1. declared file is missing on disk
 *   2. the IHDR width/height disagree with the declared "sizes" string
 *   3. a maskable icon carries an alpha channel (the maskable safe zone must be
 *      backed by opaque pixels, otherwise the platform paints it on black)
 *   4. the manifest ships no 192px and no 512px icon, or no maskable entry
 *
 *   node scripts/icons_check.mjs              # gate the real manifest
 *   node scripts/icons_check.mjs --selftest    # prove the gate goes red
 *   node scripts/icons_check.mjs --json        # machine verdict only
 *
 * Exit codes: 0 PASS, 1 FAIL, 2 COULD-NOT-MEASURE (no manifest / no icons).
 * Convention matches the other gates: human table on stdout, one JSON line last.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

export const CONTRACT = 'icons-v1';
export const VERDICT = { PASS: 'PASS', FAIL: 'FAIL', COULD_NOT_MEASURE: 'COULD-NOT-MEASURE' };
export const EXIT = { PASS: 0, FAIL: 1, COULD_NOT_MEASURE: 2 };

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ALPHA_COLOR_TYPES = new Set([4, 6]); // grey+alpha, truecolour+alpha

/** Reads a PNG's IHDR without decoding pixel data. */
export function readPngHeader(buf) {
  if (!buf || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25]
  };
}

const parseSize = (s) => {
  const m = /^(\d+)x(\d+)$/.exec(String(s || ''));
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
};

const isMaskable = (entry) => String(entry.purpose || '').split(/\s+/).includes('maskable');

/** Pure: takes the manifest object plus a resolver for file bytes. */
export function checkManifest(manifest, readFile) {
  const failures = [];
  const checked = [];
  const icons = manifest && Array.isArray(manifest.icons) ? manifest.icons : [];

  if (!icons.length) {
    return { failures: ['manifest.json declares no icons at all'], checked, fatal: true };
  }

  for (const entry of icons) {
    const src = String(entry.src || '');
    const label = src || '(no src)';
    if (!src) { failures.push('an icon entry has no src'); continue; }

    let buf;
    try {
      buf = readFile(src);
    } catch {
      failures.push(`${label}: declared in manifest.json but missing on disk`);
      continue;
    }

    const type = String(entry.type || '');
    if (type === 'image/svg+xml' || /\.svg$/i.test(src)) {
      // Vector entries are resolution-independent; "sizes":"any" is the only
      // honest declaration for them.
      if (String(entry.sizes).toLowerCase() !== 'any') {
        failures.push(`${label}: an SVG icon must declare sizes "any", got "${entry.sizes}"`);
      }
      checked.push({ src: label, kind: 'svg', ok: true });
      continue;
    }

    const hdr = readPngHeader(buf);
    if (!hdr) {
      failures.push(`${label}: not a readable PNG (bad signature or IHDR)`);
      continue;
    }

    const declared = parseSize(entry.sizes);
    if (!declared) {
      failures.push(`${label}: sizes "${entry.sizes}" is not a WxH pair`);
    } else if (declared.w !== hdr.width || declared.h !== hdr.height) {
      failures.push(
        `${label}: manifest says ${entry.sizes} but the file is really ${hdr.width}x${hdr.height}`
      );
    }

    if (isMaskable(entry) && ALPHA_COLOR_TYPES.has(hdr.colorType)) {
      failures.push(
        `${label}: maskable icon has an alpha channel (PNG colour type ${hdr.colorType}); ` +
          'the safe zone must be opaque or the launcher composites it onto black'
      );
    }

    checked.push({
      src: label,
      kind: 'png',
      width: hdr.width,
      height: hdr.height,
      colorType: hdr.colorType,
      maskable: isMaskable(entry),
      ok: true
    });
  }

  const pngs = checked.filter((c) => c.kind === 'png');
  if (!pngs.some((c) => c.width === 192 && c.height === 192)) failures.push('no 192x192 PNG icon');
  if (!pngs.some((c) => c.width === 512 && c.height === 512)) failures.push('no 512x512 PNG icon');
  if (!pngs.some((c) => c.maskable)) failures.push('no maskable PNG icon');

  return { failures, checked, fatal: false };
}

/** Minimal PNG writer used only by --selftest to plant known-good/bad pixels. */
export function writeTestPng(file, w, h, { alpha = false, rgb = [217, 78, 40] } = {}) {
  const colorType = alpha ? 6 : 2;
  const channels = alpha ? 4 : 3;
  const row = Buffer.alloc(1 + w * channels);
  for (let x = 0; x < w; x++) {
    row[1 + x * channels] = rgb[0];
    row[2 + x * channels] = rgb[1];
    row[3 + x * channels] = rgb[2];
    if (alpha) row[4 + x * channels] = 255;
  }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([
    PNG_SIG,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]));
}

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c ^ 0xffffffff;
}

export function loadManifest(root = REPO) {
  const file = path.join(root, 'manifest.json');
  if (!fs.existsSync(file)) return { error: `no manifest.json at ${file}` };
  try {
    return { manifest: JSON.parse(fs.readFileSync(file, 'utf8')), root };
  } catch (e) {
    return { error: `manifest.json is not valid JSON: ${e.message}` };
  }
}

export function run({ root = REPO } = {}) {
  const loaded = loadManifest(root);
  if (loaded.error) {
    return { contract: CONTRACT, verdict: VERDICT.COULD_NOT_MEASURE, exit: EXIT.COULD_NOT_MEASURE, checked: [], failures: [], blocking: [loaded.error] };
  }
  const readFile = (src) => fs.readFileSync(path.resolve(root, src.replace(/^\.\//, '')));
  const res = checkManifest(loaded.manifest, readFile);
  if (res.fatal) {
    return { contract: CONTRACT, verdict: VERDICT.COULD_NOT_MEASURE, exit: EXIT.COULD_NOT_MEASURE, checked: res.checked, failures: [], blocking: res.failures };
  }
  const verdict = res.failures.length ? VERDICT.FAIL : VERDICT.PASS;
  return {
    contract: CONTRACT,
    verdict,
    exit: EXIT[verdict === VERDICT.PASS ? 'PASS' : 'FAIL'],
    checked: res.checked,
    failures: res.failures,
    blocking: []
  };
}

/** Five plants, each of which must turn the gate red on its own. */
export function selftest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-gate-'));
  const readFileIn = (root) => (src) => fs.readFileSync(path.resolve(dir, src.replace(/^\.\//, '')));

  // clean baseline: 192 + 512 + opaque maskable
  writeTestPng(path.join(dir, 'i192.png'), 192, 192, { alpha: true });
  writeTestPng(path.join(dir, 'i512.png'), 512, 512, { alpha: true });
  writeTestPng(path.join(dir, 'm512.png'), 512, 512, { alpha: false });
  const clean = {
    icons: [
      { src: './i192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: './i512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: './m512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };

  const plants = [];
  const base = checkManifest(clean, readFileIn(dir));
  plants.push({ id: 'clean-manifest-passes', caught: base.failures.length === 0, detail: base.failures.join('; ') });

  const lying = { icons: [{ ...clean.icons[0], sizes: '512x512' }, clean.icons[1], clean.icons[2]] };
  const r1 = checkManifest(lying, readFileIn(dir));
  plants.push({ id: 'declared-size-lies', caught: r1.failures.some((f) => /but the file is really 192x192/.test(f)), detail: r1.failures.join('; ') });

  const ghost = { icons: [{ src: './nope.png', sizes: '192x192', type: 'image/png' }, clean.icons[1], clean.icons[2]] };
  const r2 = checkManifest(ghost, readFileIn(dir));
  plants.push({ id: 'missing-file', caught: r2.failures.some((f) => /missing on disk/.test(f)), detail: r2.failures.join('; ') });

  const translucent = { icons: [clean.icons[0], clean.icons[1], { src: './i512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
  const r3 = checkManifest(translucent, readFileIn(dir));
  plants.push({ id: 'maskable-with-alpha', caught: r3.failures.some((f) => /alpha channel/.test(f)), detail: r3.failures.join('; ') });

  const noMask = { icons: [clean.icons[0], clean.icons[1]] };
  const r4 = checkManifest(noMask, readFileIn(dir));
  plants.push({ id: 'no-maskable-entry', caught: r4.failures.some((f) => /no maskable PNG icon/.test(f)), detail: r4.failures.join('; ') });

  // 192px-only manifest: the 512px slot is empty even though a maskable entry exists.
  writeTestPng(path.join(dir, 'm192.png'), 192, 192, { alpha: false });
  const no512 = { icons: [clean.icons[0], { src: './m192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' }] };
  const r5 = checkManifest(no512, readFileIn(dir));
  plants.push({ id: 'no-512-icon', caught: r5.failures.some((f) => /no 512x512 PNG icon/.test(f)), detail: r5.failures.join('; ') });

  const caught = plants.filter((p) => p.caught).length;
  const pass = caught === plants.length;
  fs.rmSync(dir, { recursive: true, force: true });
  return { selftest: pass ? 'PASS' : 'FAIL', exit: pass ? EXIT.PASS : EXIT.FAIL, plants, caught, total: plants.length };
}

export function formatTable(v) {
  const lines = [];
  lines.push('ICONS GATE — ' + CONTRACT);
  lines.push('-'.repeat(78));
  for (const c of v.checked) {
    const dims = c.kind === 'png' ? `${c.width}x${c.height}` : 'vector';
    lines.push(`  ${c.ok ? 'ok' : 'x '} ${c.src}  ${dims}${c.maskable ? '  maskable' : ''}`);
  }
  if (v.blocking.length) { lines.push(''); for (const b of v.blocking) lines.push('  ! ' + b); }
  if (v.failures.length) {
    lines.push('');
    lines.push('FAILURES');
    for (const f of v.failures) lines.push('  x ' + f);
  }
  lines.push('-'.repeat(78));
  lines.push(`VERDICT ${v.verdict} (exit ${v.exit})`);
  return lines.join('\n') + '\n';
}

export function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  if (argv.includes('--selftest')) {
    const st = selftest();
    if (!json) {
      process.stdout.write('ICONS GATE SELFTEST\n');
      for (const p of st.plants) process.stdout.write(`  ${p.caught ? 'CAUGHT' : 'MISS  '}  ${p.id}${p.caught ? '' : ' => ' + p.detail}\n`);
      process.stdout.write(`  caught ${st.caught}/${st.total}\nSELFTEST ${st.selftest}\n`);
    }
    process.stdout.write(JSON.stringify(st) + '\n');
    return st.exit;
  }
  const verdict = run({});
  if (!json) process.stdout.write(formatTable(verdict));
  process.stdout.write(JSON.stringify(verdict) + '\n');
  return verdict.exit;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) process.exitCode = main();
