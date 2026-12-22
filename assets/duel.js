/* ============================================================================
 * Asphalt Legends Arcade — Ghost Duel links (zero-cost, no backend)
 * ----------------------------------------------------------------------------
 * A run is recorded as a compact, versioned payload and shared as a hash link:
 *     https://…/index.html#d=<base64url(compact json)>
 * A shared link is UNTRUSTED INPUT: wrong version, junk base64, non-object
 * JSON, absurd numbers, oversized bodies and non-ascii clutter are rejected or
 * clamped before the game ever sees them. Nothing leaves the browser — the
 * payload rides in the URL fragment, so file:// and static hosts both work.
 *
 * No network, no dependencies, no build step.
 * ==========================================================================*/
(function (root) {
  'use strict';

  var VERSION = 1;
  var MAX_PAYLOAD = 700;
  var MAX_INPUT = 4096;
  var MAX_SCORE = 10000000;
  var MAX_STREAK = 999;
  var MAX_TS = 4102444800;      // 2100-01-01T00:00:00Z, seconds
  var MAX_T = 60000;            // run timeline cap, ms
  var MAX_XY = 999;             // permille of the play area
  var MIN_POINTS = 3;
  var MAX_POINTS = 8;
  var TICKS = 24;

  var MODES = ['skully', 'foursquare', 'stoopball', 'marbles', 'jacks'];
  var HOODS = ['brooklyn', 'chicago', 'la', 'pueblo'];
  var MODE_ALIASES = {
    skully: 'skully', skull: 'skully', skullies: 'skully',
    foursquare: 'foursquare', '4square': 'foursquare', four: 'foursquare', fs: 'foursquare',
    stoopball: 'stoopball', stoop: 'stoopball',
    marbles: 'marbles', marble: 'marbles', ringtaw: 'marbles', ringer: 'marbles',
    jacks: 'jacks', jack: 'jacks', jacksies: 'jacks'
  };

  // ------------------------------------------------------------------ helpers
  function clampInt(v, min, max, fallback) {
    var n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n)) n = fallback === undefined ? min : fallback;
    n = n < 0 ? Math.ceil(n) : Math.floor(n);
    if (n < min) n = min;
    if (n > max) n = max;
    return n === 0 ? 0 : n;
  }

  function strip(value, maxLen) {
    if (typeof value !== 'string') return '';
    var s = value.replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
    return maxLen ? s.slice(0, maxLen) : s;
  }

  function normMode(value) {
    var s = strip(value, 32).toLowerCase().replace(/[ _-]/g, '');
    // Own-property check: 'constructor' / '__proto__' / 'toString' are inherited keys that
    // would otherwise pass the alias lookup and return a Function where a mode string belongs.
    return Object.prototype.hasOwnProperty.call(MODE_ALIASES, s) ? MODE_ALIASES[s] : 'skully';
  }

  function normHood(value) {
    var s = strip(value, 16).toLowerCase();
    return HOODS.indexOf(s) === -1 ? 'brooklyn' : s;
  }

  // FNV-1a, 32-bit. Deterministic on every engine (no Math.random anywhere).
  function hash32(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) & 0xff;
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --------------------------------------------------------------- base64url
  function encode64(ascii) {
    var out;
    if (typeof root.btoa === 'function') {
      try { out = root.btoa(ascii); } catch (e) { out = null; }
    }
    if (!out && typeof Buffer !== 'undefined') out = Buffer.from(ascii, 'binary').toString('base64');
    if (!out) throw new Error('no base64 encoder');
    return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decode64(text) {
    var b64 = String(text).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    if (typeof atob === 'function') {
      try { return atob(b64); } catch (e) { return null; }
    }
    if (typeof Buffer !== 'undefined') {
      try { return Buffer.from(b64, 'base64').toString('binary'); } catch (e) { return null; }
    }
    return null;
  }

  // ------------------------------------------------------------------- paths
  // Accepts [[t,x,y], …] or a flat [t,x,y,t,x,y,…] list, clamps every number,
  // drops garbage entries, downsamples to MAX_POINTS and pads short paths up to
  // MIN_POINTS so replay always has a real timeline to walk.
  function normPath(raw) {
    if (!Array.isArray(raw)) return null;
    var triples = [];
    var flat = raw.length >= 3 && !Array.isArray(raw[0]) && typeof raw[0] === 'number';
    if (flat) {
      for (var f = 0; f + 2 < raw.length; f += 3) triples.push([raw[f], raw[f + 1], raw[f + 2]]);
    } else {
      for (var i = 0; i < raw.length; i++) {
        var p = raw[i];
        if (Array.isArray(p) && p.length >= 2) triples.push([p[0], p[1], p[2]]);
        else if (p && typeof p === 'object') triples.push([p.t, p.x, p.y]);
      }
    }
    var pts = [];
    for (var j = 0; j < triples.length; j++) {
      var t = triples[j][0], x = triples[j][1], y = triples[j][2];
      if (!isFinite(Number(x)) || !isFinite(Number(y))) continue;
      pts.push([
        clampInt(t, 0, MAX_T, 0),
        clampInt(x, 0, MAX_XY, 0),
        clampInt(y, 0, MAX_XY, 0)
      ]);
    }
    if (!pts.length) return null;
    if (pts.length > MAX_POINTS) {
      var picked = [];
      for (var q = 0; q < MAX_POINTS; q++) {
        picked.push(pts[Math.round((q * (pts.length - 1)) / (MAX_POINTS - 1))]);
      }
      pts = picked;
    }
    while (pts.length < MIN_POINTS) {
      var last = pts[pts.length - 1];
      pts.push([clampInt(last[0] + 400, 0, MAX_T, last[0]), last[1], last[2]]);
    }
    // keep timestamps non-decreasing so replay interpolation is sane
    for (var k = 1; k < pts.length; k++) {
      if (pts[k][0] < pts[k - 1][0]) pts[k][0] = pts[k - 1][0];
    }
    return pts;
  }

  function synthPath(seed, score) {
    var rng = mulberry32(seed);
    var n = 4;
    var pts = [];
    for (var i = 0; i < n; i++) {
      pts.push([
        Math.round((i * 1800) / (n - 1)),
        Math.round(80 + rng() * 840),
        Math.round(80 + rng() * 840)
      ]);
    }
    if (score > 0 && pts.length) pts[pts.length - 1][2] = Math.round(80 + (score % 800));
    return pts;
  }

  // ------------------------------------------------------------------- runs
  function normTs(value) {
    var n = Number(value);
    if (!isFinite(n) || n <= 0) return Math.floor(Date.now() / 1000);
    // Accept milliseconds and fold them down to seconds.
    if (n > MAX_TS * 1000) n = n / 1000;
    return clampInt(n, 0, MAX_TS, 0);
  }

  /**
   * Normalise a live run into the canonical shape. Idempotent: feeding a
   * recorded run back in returns the same values, which is what makes links
   * and replays comparable.
   */
  function record(run) {
    var r = (run && typeof run === 'object') ? run : {};
    var mode = normMode(r.mode !== undefined ? r.mode : r.m);
    var score = clampInt(r.score !== undefined ? r.score : r.s, 0, MAX_SCORE, 0);
    var streak = clampInt(r.streak !== undefined ? r.streak : r.k, 0, MAX_STREAK, 0);
    var ts = normTs(r.ts !== undefined ? r.ts : r.t);
    var hood = normHood(r.hood !== undefined ? r.hood : r.h);
    var seed = isFinite(Number(r.seed !== undefined ? r.seed : r.r))
      ? (Number(r.seed !== undefined ? r.seed : r.r) >>> 0)
      : hash32(mode + '|' + score + '|' + streak + '|' + ts);
    var path = normPath(r.path !== undefined ? r.path : r.p) || synthPath(seed, score);
    var who = strip(r.who !== undefined ? r.who : (r.challenger || ''), 16);
    return {
      v: VERSION,
      mode: mode,
      score: score,
      streak: streak,
      ts: ts,
      seed: seed,
      hood: hood,
      who: who,
      path: path
    };
  }

  function payloadOf(run) {
    var r = record(run);
    var obj = { v: VERSION, m: r.mode, s: r.score, k: r.streak, t: r.ts, r: r.seed, p: [] };
    if (r.hood && r.hood !== 'brooklyn') obj.h = r.hood;
    if (r.who) obj.w = r.who;
    function flat(pts) {
      var out = [];
      for (var i = 0; i < pts.length; i++) out.push(pts[i][0], pts[i][1], pts[i][2]);
      return out;
    }
    obj.p = flat(r.path);
    var ascii = JSON.stringify(obj);
    // JSON above is ascii-only by construction (mode/hood are whitelisted).
    var payload = encode64(ascii);
    while (payload.length > MAX_PAYLOAD && obj.p.length > MIN_POINTS * 3) {
      obj.p = obj.p.slice(0, obj.p.length - 3);
      payload = encode64(JSON.stringify(obj));
    }
    return payload;
  }

  function baseUrl() {
    var loc = root.location;
    if (!loc || typeof loc.href !== 'string') return '';
    var href = loc.href.split('#')[0];
    href = href.replace(/([?&])d=[^&]*&?/, '$1').replace(/[?&]$/, '');
    return href;
  }

  /**
   * Share link. Payload is base64url of a versioned compact JSON object and is
   * hard-capped at 700 characters (path samples are dropped until it fits).
   */
  function toUrl(run, base) {
    var payload = payloadOf(run);
    if (payload.length > MAX_PAYLOAD) throw new Error('duel payload too large');
    var stem = typeof base === 'string' && base ? base.split('#')[0] : baseUrl();
    return stem + '#d=' + payload;
  }

  function reject(reason) {
    return { ok: false, reason: reason, run: null, payload: '' };
  }

  function extract(value) {
    var text = String(value).trim();
    if (!text) return '';
    if (text.length > MAX_INPUT) return null;
    var m = text.match(/[?#&]d=([^&#\s]+)/);
    if (m) return m[1];
    return text;
  }

  function legacyParams(text) {
    if (typeof text !== 'string' || text.indexOf('duel=1') === -1) return null;
    var query = text.split('#')[0];
    var qi = query.indexOf('?');
    if (qi === -1) return null;
    var params = {};
    var parts = query.slice(qi + 1).split('&');
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq === -1) continue;
      var k = parts[i].slice(0, eq).toLowerCase();
      var v = parts[i].slice(eq + 1);
      try { params[k] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { params[k] = v; }
    }
    if (params.mode === undefined && params.score === undefined) return null;
    return params;
  }

  /**
   * Parse a shared link (or a bare payload). Never throws, never returns
   * unclamped data, and reports a machine-readable rejection reason.
   */
  function fromUrl(value) {
    if (typeof value !== 'string') return reject('not_a_string');
    if (!value.trim()) return reject('empty');

    var legacy = legacyParams(value);
    if (legacy) {
      var legacyRun = record({
        mode: legacy.mode,
        score: legacy.score,
        streak: legacy.streak,
        hood: legacy.hood,
        ts: legacy.ts,
        who: legacy.challenger || legacy.name || ''
      });
      return { ok: true, reason: 'ok', run: legacyRun, payload: '', legacy: true };
    }

    var payload = extract(value);
    if (payload === null) return reject('too_long');
    // Chat apps tack punctuation onto links; strip anything outside base64url.
    payload = payload.replace(/[^A-Za-z0-9_-]/g, '');
    if (!payload) return reject('empty');
    if (payload.length > MAX_PAYLOAD) return reject('too_long');
    if (payload.length < 8) return reject('too_short');

    var ascii = decode64(payload);
    if (ascii === null) return reject('bad_encoding');

    var obj;
    try { obj = JSON.parse(ascii); } catch (e) { return reject('bad_json'); }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return reject('bad_payload');
    if (Number(obj.v) !== VERSION) return reject('bad_version');
    if (typeof obj.m !== 'string') return reject('bad_mode');
    if (!Array.isArray(obj.p)) return reject('bad_path');

    var path = normPath(obj.p);
    if (!path) return reject('bad_path');

    var run = record({
      v: VERSION,
      mode: obj.m,
      score: obj.s,
      streak: obj.k,
      ts: obj.t,
      seed: obj.r,
      hood: obj.h,
      who: obj.w,
      path: path
    });
    // A payload whose seed was junk still records fine; recompute from content.
    if (!isFinite(Number(obj.r))) run.seed = hash32(run.mode + '|' + run.score + '|' + run.streak + '|' + run.ts);
    return { ok: true, reason: 'ok', run: run, payload: payload };
  }

  // ----------------------------------------------------------------- replay
  function samplePath(pts, f) {
    var total = pts[pts.length - 1][0] || 1;
    var at = f * total;
    var i = 0;
    while (i < pts.length - 2 && pts[i + 1][0] < at) i++;
    var a = pts[i], b = pts[i + 1];
    var span = (b[0] - a[0]) || 1;
    var u = Math.max(0, Math.min(1, (at - a[0]) / span));
    return { x: a[1] + (b[1] - a[1]) * u, y: a[2] + (b[2] - a[2]) * u };
  }

  /**
   * Deterministic ghost playback. Same run -> byte-identical ticks, because the
   * only entropy is the recorded uint32 seed. `onTick(tick, index)` is called
   * synchronously and its exceptions are contained (the ghost never breaks the
   * live game).
   *
   * Ticks carry a monotonic score that ends exactly on the recorded score, so
   * the ghost can never "win" more than the run that produced it.
   */
  function replay(run, onTick) {
    var r = record(run);
    var rng = mulberry32((r.seed ^ 0x9e3779b9) >>> 0);
    var target = {
      x: 120 + (r.seed % 760),
      y: 120 + ((r.seed >>> 11) % 380)
    };
    var ticks = [];
    var hits = 0;
    var weight = 0;
    var dur = r.path[r.path.length - 1][0] || 1;
    var i, f, p;

    for (i = 0; i <= TICKS; i++) {
      f = i / TICKS;
      p = samplePath(r.path, f);
      var wobbleX = (rng() - 0.5) * 14;
      var wobbleY = (rng() - 0.5) * 14;
      var x = Math.max(0, Math.min(MAX_XY, p.x + wobbleX));
      var y = Math.max(0, Math.min(MAX_XY, p.y + wobbleY));
      var dx = x - target.x;
      var dy = y - target.y;
      var hit = Math.sqrt(dx * dx + dy * dy) < 120;
      if (hit) hits++;
      weight += hit ? 1 : 0.25;
      ticks.push({
        i: i,
        f: Math.round(f * 1000) / 1000,
        tMs: Math.round(f * dur),
        x: Math.round(x),
        y: Math.round(y),
        hit: hit,
        score: 0
      });
    }

    var acc = 0;
    for (i = 0; i < ticks.length; i++) {
      acc += ticks[i].hit ? 1 : 0.25;
      ticks[i].score = Math.min(r.score, Math.round(r.score * (acc / weight)));
    }
    ticks[ticks.length - 1].score = r.score;

    if (typeof onTick === 'function') {
      for (i = 0; i < ticks.length; i++) {
        try { onTick(ticks[i], i); } catch (e) { /* caller bug must not stop the ghost */ }
      }
    }

    return {
      ok: true,
      mode: r.mode,
      seed: r.seed,
      target: target,
      hits: hits,
      ticks: ticks,
      durationMs: dur,
      finalScore: r.score,
      length: ticks.length
    };
  }

  var API = {
    version: VERSION,
    MAX_PAYLOAD: MAX_PAYLOAD,
    MIN_POINTS: MIN_POINTS,
    MAX_POINTS: MAX_POINTS,
    MODES: MODES,
    HOODS: HOODS,
    record: record,
    toUrl: toUrl,
    fromUrl: fromUrl,
    replay: replay,
    payloadOf: payloadOf,
    normPath: normPath,
    normMode: normMode,
    hash32: hash32,
    mulberry32: mulberry32,
    clampInt: clampInt
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.AsphaltDuel = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
