/* ============================================================================
 * Asphalt Legends Arcade — zero-cost engagement layer
 * ----------------------------------------------------------------------------
 *  a) Block Party: a daily 3-goal card derived deterministically from the UTC
 *     date (same date = same card on every device, no server, no A/B service),
 *     with persisted progress and an idempotent claim.
 *  b) Nudge: one honest line the HUD can show. It only ever states a real
 *     number that was actually measured — never a manufactured near-miss.
 *  c) Family league: up to 6 local handles with a best score per mode, ranked
 *     with competition ranking (ties share a rank, the next rank skips).
 *  d) Session pacer: one "call your cousin" share prompt, only after a real
 *     personal best, at most once per session AND once per UTC day.
 *
 * No network, no dependencies, no timers that punish absence, no pay-to-win.
 * Persistence lives under the existing 'asphalt.v1' namespace and degrades to
 * memory when storage is blocked (private mode).
 * ==========================================================================*/
(function (root) {
  'use strict';

  var VERSION = 1;
  var NS = 'asphalt.v1';
  var KEYS = {
    daily: NS + '.blockparty',
    league: NS + '.familyleague',
    pacer: NS + '.pacer'
  };

  var DAY_MS = 86400000;
  var MODES = ['skully', 'foursquare', 'stoopball', 'marbles', 'jacks'];
  var MODE_ALIASES = {
    skully: 'skully', skull: 'skully',
    foursquare: 'foursquare', '4square': 'foursquare', four: 'foursquare',
    stoopball: 'stoopball', stoop: 'stoopball',
    marbles: 'marbles', marble: 'marbles',
    jacks: 'jacks', jack: 'jacks'
  };
  var LEAGUE_MAX = 6;
  var HANDLE_MAX = 16;
  var STAMP_TARGET = 7;
  var DAILY_CRED = 120;
  var NUDGE_GAP = 250;          // only call a gap a "near miss" inside this
  var MAX_SCORE = 10000000;
  var MAX_COUNT = 100000;

  // Mode-specific counters. `hits` = scoring events the cabinet reports for
  // that mode (each flick / point / sewer / knock / scoop calls updateHUD).
  var MODE_GOALS = {
    skully: { kind: 'hits', noun: 'skully flicks', targets: [2, 3, 4] },
    foursquare: { kind: 'hits', noun: 'four-square points', targets: [1, 2, 3] },
    stoopball: { kind: 'hits', noun: 'stoop-ball sewers', targets: [2, 3, 4] },
    marbles: { kind: 'hits', noun: 'marble knocks', targets: [1, 2, 3] },
    jacks: { kind: 'hits', noun: 'jacks scoops', targets: [1, 2, 3] }
  };
  var UNIVERSAL = {
    runs: { kind: 'runs', noun: 'runs on any court', targets: [2, 3] },
    best: { kind: 'best', noun: 'points in one run', targets: [600, 900, 1200] }
  };

  // ------------------------------------------------------------------ helpers
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function clampInt(v, min, max, fallback) {
    var n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n)) n = fallback === undefined ? min : fallback;
    n = n < 0 ? Math.ceil(n) : Math.floor(n);
    if (n < min) n = min;
    if (n > max) n = max;
    return n === 0 ? 0 : n;
  }

  function copy(obj) { return JSON.parse(JSON.stringify(obj)); }

  function nowMs(now) { return isNum(now) ? now : Date.now(); }

  function dayKey(now) {
    var d = new Date(nowMs(now));
    var y = d.getUTCFullYear();
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function dayNumber(now) { return Math.floor(nowMs(now) / DAY_MS); }

  function hash32(str) {
    var s = String(str);
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i) & 0xff;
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

  function normMode(value) {
    var s = String(value == null ? '' : value).toLowerCase().replace(/[^a-z0-9]/g, '');
    return MODE_ALIASES[s] || 'skully';
  }

  function fmt(n) {
    var v = clampInt(n, 0, MAX_SCORE, 0);
    try { return v.toLocaleString('en-US'); } catch (e) { return String(v); }
  }

  // ------------------------------------------------------------- daily goals
  function makeGoal(mode, kind, target, noun) {
    var label;
    if (kind === 'runs') label = 'play ' + target + ' runs on any court';
    else if (kind === 'best') label = 'put ' + fmt(target) + ' points in one run';
    else label = 'land ' + target + ' ' + noun;
    return {
      id: mode + ':' + kind,
      mode: mode,
      kind: kind,
      target: target,
      noun: noun,
      label: label
    };
  }

  /**
   * The Block Party card for a given UTC day. Pure: same day string always
   * yields the exact same three goals, so every device shows the same card and
   * a reload can never re-roll a goal the player is halfway through.
   */
  function goalsForDay(day) {
    var seed = hash32('blockparty|' + String(day));
    var rng = mulberry32(seed);
    var goals = [];

    var runTarget = UNIVERSAL.runs.targets[Math.floor(rng() * UNIVERSAL.runs.targets.length)];
    goals.push(makeGoal('any', 'runs', runTarget, UNIVERSAL.runs.noun));

    var pool = MODES.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    for (var k = 0; k < 2; k++) {
      var mode = pool[k];
      var def = MODE_GOALS[mode];
      var target = def.targets[Math.floor(rng() * def.targets.length)];
      goals.push(makeGoal(mode, def.kind, target, def.noun));
    }
    return goals;
  }

  function dailyGoal(now) {
    var day = dayKey(now);
    return {
      v: VERSION,
      day: day,
      title: 'Block Party',
      goals: goalsForDay(day),
      seed: hash32('blockparty|' + day)
    };
  }

  function goalKey(g) { return g.mode + ':' + g.kind; }

  // ------------------------------------------------------------ daily state
  function emptyDaily(day) {
    return {
      v: VERSION,
      day: day,
      counts: {},
      claimed: false,
      claimedAt: 0,
      stamps: 0,
      totalClaims: 0
    };
  }

  function sanitizeCounts(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    var keys = Object.keys(raw).slice(0, 12);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!/^[a-z]+:[a-z]+$/.test(k)) continue;
      var v = clampInt(raw[k], 0, MAX_COUNT, 0);
      if (v > 0) out[k] = v;
    }
    return out;
  }

  /**
   * Normalise persisted daily state. A new UTC day resets the card's progress
   * but NEVER the stamp card: missing a day costs you nothing retroactively,
   * it simply starts a fresh set of goals.
   */
  function normaliseDaily(raw, day) {
    var src = raw;
    if (typeof src === 'string') {
      try { src = JSON.parse(src); } catch (e) { src = null; }
    }
    if (!src || typeof src !== 'object' || Array.isArray(src)) return emptyDaily(day);

    var stamps = clampInt(src.stamps, 0, MAX_COUNT, 0);
    var totalClaims = clampInt(src.totalClaims, 0, MAX_COUNT, 0);
    if (String(src.day) !== String(day)) {
      var fresh = emptyDaily(day);
      fresh.stamps = stamps;
      fresh.totalClaims = totalClaims;
      return fresh;
    }
    return {
      v: VERSION,
      day: day,
      counts: sanitizeCounts(src.counts),
      claimed: src.claimed === true,
      claimedAt: clampInt(src.claimedAt, 0, 9007199254740991, 0),
      stamps: stamps,
      totalClaims: totalClaims
    };
  }

  function goalView(daily, goal) {
    var count = clampInt((daily.counts || {})[goalKey(goal)], 0, MAX_COUNT, 0);
    var capped = Math.min(count, goal.target);
    return {
      id: goal.id,
      mode: goal.mode,
      kind: goal.kind,
      label: goal.label,
      noun: goal.noun,
      target: goal.target,
      count: capped,
      remaining: Math.max(0, goal.target - capped),
      done: capped >= goal.target,
      pct: goal.target ? Math.round((capped / goal.target) * 100) : 0
    };
  }

  function viewGoals(daily, day) {
    var goals = goalsForDay(day);
    var out = [];
    for (var i = 0; i < goals.length; i++) out.push(goalView(daily, goals[i]));
    return out;
  }

  function normEvents(ev) {
    if (!ev || typeof ev !== 'object') return [];
    var mode = ev.mode === undefined ? 'any' : normMode(ev.mode);
    var out = [];
    if (typeof ev.kind === 'string' && isNum(ev.n)) {
      out.push({ mode: ev.mode ? normMode(ev.mode) : 'any', kind: ev.kind, n: clampInt(ev.n, 0, MAX_COUNT, 0), set: false });
    }
    if (isNum(ev.hits)) out.push({ mode: mode, kind: 'hits', n: clampInt(ev.hits, 0, MAX_COUNT, 0), set: false });
    if (isNum(ev.runs)) out.push({ mode: 'any', kind: 'runs', n: clampInt(ev.runs, 0, MAX_COUNT, 0), set: false });
    if (isNum(ev.best)) out.push({ mode: 'any', kind: 'best', n: clampInt(ev.best, 0, MAX_SCORE, 0), set: true });
    return out;
  }

  /**
   * Pure progress reducer. `hits`/`runs` accumulate, `best` keeps the maximum.
   * Progress is clamped to the goal target so a hostile caller cannot inflate
   * a card beyond its own goal.
   */
  function applyEvent(dailyState, day, ev) {
    var daily = normaliseDaily(dailyState, day);
    var events = normEvents(ev);
    var goals = goalsForDay(day);
    var completed = [];

    for (var e = 0; e < events.length; e++) {
      var item = events[e];
      for (var g = 0; g < goals.length; g++) {
        var goal = goals[g];
        if (goal.mode !== events[e].mode && goal.mode !== 'any') continue;
        if (goal.kind !== events[e].kind) continue;
        var key = goalKey(goal);
        var prev = clampInt(daily.counts[goal.id], 0, MAX_COUNT, 0);
        var next = events[e].set ? Math.max(prev, events[e].n) : prev + events[e].n;
        daily.counts[goal.id] = Math.min(goal.target, clampInt(next, 0, MAX_COUNT, 0));
        if (prev < goal.target && daily.counts[goal.id] >= goal.target) completed.push(goal.id);
      }
    }

    var views = viewGoals(daily, day);
    var allDone = views.every(function (g) { return g.done; });
    return { state: daily, completed: completed, allDone: allDone, goals: views };
  }

  /**
   * Idempotent claim. The second call on the same day returns
   * 'already_claimed' with a zero reward and leaves state byte-identical.
   */
  function claimDaily(dailyState, day, now) {
    var daily = normaliseDaily(dailyState, day);
    var views = viewGoals(daily, day);
    var remaining = views.filter(function (g) { return !g.done; }).length;

    if (daily.claimed) {
      return {
        ok: false,
        reason: 'already_claimed',
        reward: { cred: 0, stamps: daily.stamps, stampUnlocked: false },
        state: daily,
        goals: views
      };
    }
    if (remaining > 0) {
      return {
        ok: false,
        reason: 'incomplete',
        remaining: remaining,
        reward: { cred: 0, stamps: daily.stamps, stampUnlocked: false },
        state: daily,
        goals: views
      };
    }

    daily.claimed = true;
    daily.claimedAt = clampInt(now === undefined ? Date.now() : now, 0, 9007199254740991, 0);
    daily.stamps = clampInt(daily.stamps + 1, 0, MAX_COUNT, 0);
    daily.totalClaims = clampInt(daily.totalClaims + 1, 0, MAX_COUNT, 0);
    return {
      ok: true,
      reason: 'claimed',
      reward: {
        cred: DAILY_CRED,
        stamps: daily.stamps,
        stampUnlocked: daily.stamps % STAMP_TARGET === 0
      },
      state: daily,
      goals: views
    };
  }

  // ------------------------------------------------------------------ nudge
  /**
   * One-line, truthful nudge. Preconditions: every number comes from measured
   * state. If the gap to a personal best is large it is NOT called a near miss;
   * we fall through to the daily goal instead. No timers, no loss framing.
   */
  function nudge(ctx) {
    var c = ctx || {};
    var score = clampInt(c.score, 0, MAX_SCORE, 0);
    var best = clampInt(c.best, 0, MAX_SCORE, 0);
    var goal = c.goal || null;

    if (score > 0 && best > 0 && score > best) {
      return 'New block best: ' + fmt(score) + '. That is the number to beat now.';
    }
    var gap = best - score;
    if (score > 0 && best > 0 && gap > 0 && gap <= NUDGE_GAP) {
      return fmt(gap) + ' more points to a personal best (' + fmt(best) + ').';
    }
    if (goal && goal.remaining > 0) {
      var unit = goal.noun || 'more';
      if (goal.kind === 'best') return 'Today\'s Block Party wants ' + fmt(goal.target) + ' in one run.';
      return goal.remaining + ' more ' + unit + ' to finish today\'s Block Party.';
    }
    if (goal && goal.done && c.claimable) return 'Block Party complete. Claim your stamp.';
    if (best > 0) return 'Best on this block is ' + fmt(best) + '. One clean run takes it.';
    return 'First run on the block. The number to beat is all yours.';
  }

  // ----------------------------------------------------------------- league
  function sanitizeHandle(raw) {
    var s = String(raw == null ? '' : raw)
      .replace(/[^A-Za-z0-9 _-]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return s.slice(0, HANDLE_MAX);
  }

  function emptyLeague() {
    return { v: VERSION, self: 'YOU', players: [] };
  }

  function emptyBest() {
    var best = {};
    for (var i = 0; i < MODES.length; i++) best[MODES[i]] = 0;
    return best;
  }

  function emptyAt() {
    var at = {};
    for (var i = 0; i < MODES.length; i++) at[MODES[i]] = 0;
    return at;
  }

  function normaliseLeague(raw) {
    var src = raw;
    if (typeof src === 'string') {
      try { src = JSON.parse(src); } catch (e) { src = null; }
    }
    if (!src || typeof src !== 'object' || Array.isArray(src)) return emptyLeague();

    var league = emptyLeague();
    league.self = sanitizeHandle(src.self) || 'YOU';
    var list = Array.isArray(src.players) ? src.players.slice(0, LEAGUE_MAX) : [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p || typeof p !== 'object') continue;
      var handle = sanitizeHandle(p.handle);
      if (!handle) continue;
      var key = handle.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      var best = emptyBest();
      var at = emptyAt();
      for (var m = 0; m < MODES.length; m++) {
        var mode = MODES[m];
        if (p.best && typeof p.best === 'object') best[mode] = clampInt(p.best[mode], 0, MAX_SCORE, 0);
        if (p.at && typeof p.at === 'object') at[mode] = clampInt(p.at[mode], 0, 9007199254740991, 0);
      }
      league.players.push({
        id: sanitizeHandle(p.id) || 'p' + hash32(key).toString(36),
        handle: handle,
        best: best,
        at: at
      });
    }
    return league;
  }

  function findPlayer(league, idOrHandle) {
    var wanted = String(idOrHandle == null ? '' : idOrHandle);
    var lower = wanted.toLowerCase();
    for (var i = 0; i < league.players.length; i++) {
      var p = league.players[i];
      if (p.id === wanted || p.handle.toLowerCase() === lower) return p;
    }
    return null;
  }

  function uniqueId(league, handle) {
    var base = 'p' + hash32(handle.toLowerCase()).toString(36);
    var id = base;
    var n = 1;
    while (findPlayer(league, id)) { id = base + '-' + n; n++; }
    return id;
  }

  function addPlayer(leagueState, handle, now) {
    var league = normaliseLeague(leagueState);
    var clean = sanitizeHandle(handle);
    if (!clean) return { ok: false, reason: 'bad_handle', league: league, player: null };
    if (findPlayer(league, clean)) return { ok: false, reason: 'duplicate', league: league, player: null };
    if (league.players.length >= LEAGUE_MAX) return { ok: false, reason: 'league_full', league: league, player: null };
    var player = {
      id: uniqueId(league, clean),
      handle: clean,
      best: emptyBest(),
      at: emptyAt()
    };
    league.players.push(player);
    return { ok: true, reason: 'added', league: league, player: player, addedAt: clampInt(now, 0, 9007199254740991, 0) };
  }

  function removePlayer(leagueState, idOrHandle) {
    var league = normaliseLeague(leagueState);
    var player = findPlayer(league, idOrHandle);
    if (!player) return { ok: false, reason: 'not_found', league: league };
    league.players = league.players.filter(function (p) { return p.id !== player.id; });
    return { ok: true, reason: 'removed', league: league };
  }

  function submitScore(league, handleOrId, mode, score, now) {
    var l = normaliseLeague(league);
    var player = findPlayer(l, handleOrId);
    if (!player) return { ok: false, reason: 'not_found', league: l, improved: false };
    var m = normMode(mode);
    var value = clampInt(score, 0, MAX_SCORE, 0);
    var prev = clampInt(player.best[m], 0, MAX_SCORE, 0);
    if (value > prev) {
      player.best[m] = value;
      player.at[m] = clampInt(now, 0, 9007199254740991, 0);
      return { ok: true, reason: 'improved', league: l, improved: true, previous: prev, best: value };
    }
    return { ok: true, reason: 'no_change', league: l, improved: false, previous: prev, best: prev };
  }

  /**
   * Competition ranking: score desc, earlier achievement first, handle asc.
   * Equal scores share a rank and the next rank skips (1,1,3).
   */
  function rankLeague(leagueState, mode) {
    var league = normaliseLeague(leagueState);
    var m = normMode(mode);
    var rows = league.players.map(function (p) {
      return {
        id: p.id,
        handle: p.handle,
        score: clampInt(p.best[m], 0, MAX_SCORE, 0),
        at: clampInt(p.at[m], 0, 9007199254740991, 0)
      };
    });
    rows.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      var atA = a.at || Number.MAX_SAFE_INTEGER;
      var atB = b.at || Number.MAX_SAFE_INTEGER;
      if (atA !== atB) return atA - atB;
      return a.handle.toLowerCase() < b.handle.toLowerCase() ? -1 : (a.handle.toLowerCase() > b.handle.toLowerCase() ? 1 : 0);
    });
    var prevScore = null;
    var prevRank = 0;
    for (var i = 0; i < rows.length; i++) {
      if (prevScore === null || rows[i].score !== prevScore) {
        rows[i].rank = i + 1;
        prevRank = i + 1;
        prevScore = rows[i].score;
      } else {
        rows[i].rank = prevRank;
      }
      rows[i].isSelf = rows[i].handle.toLowerCase() === league.self.toLowerCase();
    }
    return rows;
  }

  // ----------------------------------------------------------------- storage
  function detectStorage() {
    try {
      var s = root.localStorage;
      if (!s) return null;
      var probe = NS + '.probe.social';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return null;
    }
  }

  function createStore(storage) {
    var mem = {};
    var persistent = !!storage;
    return {
      get persistent() { return persistent; },
      get: function (key) {
        if (persistent) {
          try {
            var v = storage.getItem(key);
            if (v !== null && v !== undefined) return v;
          } catch (e) { /* fall through */ }
        }
        return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
      },
      set: function (key, value) {
        mem[key] = String(value);
        if (persistent) {
          try { storage.setItem(key, String(value)); return true; } catch (e) { persistent = false; return false; }
        }
        return false;
      },
      remove: function (key) {
        delete mem[key];
        if (persistent) { try { storage.removeItem(key); } catch (e) {} }
      }
    };
  }

  // ---------------------------------------------------------------- instance
  function createEngage(options) {
    var opts = options || {};
    var store = opts.store || createStore(opts.storage === undefined ? detectStorage() : opts.storage);
    var clock = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
    var listeners = [];

    var daily = normaliseDaily(store.get(KEYS.daily), dayKey(clock()));
    var league = normaliseLeague(store.get(KEYS.league));
    var pacerState = { lastPromptDay: '' };
    try {
      var p = JSON.parse(store.get(KEYS.pacer) || 'null');
      if (p && typeof p === 'object') pacerState.lastPromptDay = String(p.lastPromptDay || '');
    } catch (e) { /* fresh pacer */ }

    // Session-scoped only: a reload is a new session and re-arms the prompt.
    var session = { prompted: false, startedAt: clock(), runs: 0 };

    function emit(change) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](change); } catch (e) {}
      }
    }

    function saveDaily() { store.set(KEYS.daily, JSON.stringify(daily)); }
    function saveLeague() { store.set(KEYS.league, JSON.stringify(league)); }
    function savePacer() { store.set(KEYS.pacer, JSON.stringify(pacerState)); }

    function rollDay() {
      var today = dayKey(clock());
      if (daily.day !== today) {
        daily = normaliseDaily(daily, today);
        saveDaily();
      }
      return daily;
    }

    function today() {
      var d = rollDay();
      var views = viewGoals(d, d.day);
      return {
        day: d.day,
        title: 'Block Party',
        goals: views,
        done: views.every(function (g) { return g.done; }),
        allDone: views.every(function (g) { return g.done; }),
        claimable: !d.claimed && views.every(function (g) { return g.done; }),
        claimed: d.claimed,
        claimedAt: d.claimedAt,
        stamps: d.stamps,
        stampTarget: STAMP_TARGET,
        stampReady: d.stamps > 0 && d.stamps % STAMP_TARGET === 0,
        totalClaims: d.totalClaims
      };
    }

    function record(ev) {
      var d = rollDay();
      var res = applyEvent(d, d.day, ev);
      daily = res.state;
      saveDaily();
      session.runs += ev && isNum(ev.runs) ? clampInt(ev.runs, 0, 10, 0) : 1;
      emit({ type: 'progress', completed: res.completed, allDone: res.allDone });
      return { completed: res.completed, allDone: res.allDone, today: today() };
    }

    function claim() {
      var d = rollDay();
      var res = claimDaily(d, d.day, clock());
      if (res.ok) {
        daily = res.state;
        saveDaily();
        emit({ type: 'claim', reward: res.reward });
      }
      return { ok: res.ok, reason: res.reason, remaining: res.remaining || 0, reward: res.reward, today: today() };
    }

    function nudgeNow(input) {
      var i = input || {};
      var t = today();
      var pending = t.goals.filter(function (g) { return !g.done; });
      pending.sort(function (a, b) { return a.remaining - b.remaining; });
      return nudge({
        score: i.score,
        best: i.best,
        goal: pending[0] || null,
        claimable: t.claimable
      });
    }

    function pacer(input) {
      var i = input || {};
      var score = clampInt(i.score, 0, MAX_SCORE, 0);
      var prevBest = i.prevBest !== undefined ? clampInt(i.prevBest, 0, MAX_SCORE, 0)
        : (i.best !== undefined ? clampInt(i.best, 0, MAX_SCORE, 0) : 0);
      if (!(score > prevBest)) return { show: false, reason: 'not_a_personal_best', line: '' };
      if (session.prompted) return { show: false, reason: 'already_prompted_session', line: '' };
      var todayKey = dayKey(clock());
      if (pacerState.lastPromptDay === todayKey) {
        return { show: false, reason: 'already_prompted_today', line: '' };
      }
      session.prompted = true;
      pacerState.lastPromptDay = todayKey;
      savePacer();
      emit({ type: 'pacer', score: score });
      return {
        show: true,
        reason: 'personal_best',
        line: 'You just put ' + fmt(score) + ' on the block. Call your cousin and dare them to beat it.'
      };
    }

    function addPlayerLocal(handle) {
      var res = addPlayer(league, handle, clock());
      if (res.ok) { league = res.league; saveLeague(); emit({ type: 'league', action: 'add', player: res.player }); }
      return res;
    }

    function removePlayerLocal(idOrHandle) {
      var res = removePlayer(league, idOrHandle);
      if (res.ok) { league = res.league; saveLeague(); emit({ type: 'league', action: 'remove' }); }
      return res;
    }

    function submit(handleOrId, mode, score) {
      var res = submitScore(league, handleOrId, mode, score, clock());
      if (res.ok && res.improved) { league = res.league; saveLeague(); emit({ type: 'league', mode: normMode(mode), score: res.best }); }
      return res;
    }

    function setSelf(handle) {
      var clean = sanitizeHandle(handle);
      if (!clean) return { ok: false, reason: 'bad_handle' };
      league.self = clean;
      saveLeague();
      emit({ type: 'league', action: 'self', handle: clean });
      return { ok: true, handle: clean };
    }

    function ensureSelf(handle) {
      var clean = sanitizeHandle(handle || league.self || 'YOU') || 'YOU';
      league.self = clean;
      var res = { ok: true, created: false };
      if (!findPlayer(league, clean) && league.players.length < LEAGUE_MAX) {
        res = addPlayerLocal(clean);
        res.created = true;
      } else {
        saveLeague();
      }
      return res;
    }

    return {
      version: VERSION,
      keys: KEYS,
      store: store,
      dayKey: function () { return dayKey(clock()); },
      dailyGoal: function () { return dailyGoal(clock()); },
      today: today,
      record: record,
      claim: claim,
      nudge: nudgeNow,
      pacer: pacer,
      league: function () { return copy(league); },
      addPlayer: addPlayerLocal,
      removePlayer: removePlayerLocal,
      submit: submit,
      rank: function (mode) { return rankLeague(league, mode); },
      best: function (mode) {
        var m = normMode(mode);
        var p = findPlayer(league, league.self);
        return p ? clampInt(p.best[m], 0, MAX_SCORE, 0) : 0;
      },
      setSelf: setSelf,
      ensureSelf: ensureSelf,
      session: function () {
        return { prompted: session.prompted, runs: session.runs, startedAt: session.startedAt };
      },
      newSession: function () { session.prompted = false; session.startedAt = clock(); },
      reload: function () {
        daily = normaliseDaily(store.get(KEYS.daily), dayKey(clock()));
        league = normaliseLeague(store.get(KEYS.league));
        emit({ type: 'reload' });
      },
      onChange: function (cb) {
        if (typeof cb !== 'function') return function () {};
        listeners.push(cb);
        return function () {
          var i = listeners.indexOf(cb);
          if (i !== -1) listeners.splice(i, 1);
        };
      }
    };
  }

  // ------------------------------------------------------------------- API
  var API = {
    version: VERSION,
    namespace: NS,
    keys: KEYS,
    DAY_MS: DAY_MS,
    MODES: MODES,
    LEAGUE_MAX: LEAGUE_MAX,
    STAMP_TARGET: STAMP_TARGET,
    DAILY_CRED: DAILY_CRED,
    NUDGE_GAP: NUDGE_GAP,
    MODE_GOALS: MODE_GOALS,
    UNIVERSAL: UNIVERSAL,
    dayKey: dayKey,
    dayNumber: dayNumber,
    hash32: hash32,
    mulberry32: mulberry32,
    goalsForDay: goalsForDay,
    dailyGoal: dailyGoal,
    emptyDaily: emptyDaily,
    normaliseDaily: normaliseDaily,
    viewGoals: viewGoals,
    applyEvent: applyEvent,
    claimDaily: claimDaily,
    nudge: nudge,
    sanitizeHandle: sanitizeHandle,
    emptyLeague: emptyLeague,
    normaliseLeague: normaliseLeague,
    addPlayer: addPlayer,
    removePlayer: removePlayer,
    submitScore: submitScore,
    rankLeague: rankLeague,
    createStore: createStore,
    detectStorage: detectStorage,
    createEngage: createEngage,
    clampInt: clampInt
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;

  // ------------------------------------------------------------- live reads
  // Bare `typeof score` works across classic scripts (the cabinet declares
  // `let score` at top level) and is safe when the cabinet is absent.
  function liveValues() {
    var out = { score: null, streak: null, mode: null };
    try { if (typeof score !== 'undefined' && typeof score === 'number' && isFinite(score)) out.score = score; } catch (e) {}
    try { if (typeof streak !== 'undefined' && typeof streak === 'number' && isFinite(streak)) out.streak = streak; } catch (e) {}
    try { if (typeof currentMode !== 'undefined' && typeof currentMode === 'string') out.mode = normMode(currentMode); } catch (e) {}
    if (out.mode === null) out.mode = 'skully';
    return out;
  }

  // -------------------------------------------------------------- DOM wiring
  function mountSocial(app) {
    if (typeof document === 'undefined' || !document.body) return null;
    if (document.getElementById('asphaltBlockParty')) return root.__asphaltSocial || null;

    var cabinet = document.querySelector('.arcade-cabinet');
    var hudBar = document.querySelector('.hud-bar');
    var card = document.createElement('section');
    card.id = 'asphaltBlockParty';
    card.setAttribute('aria-label', 'Daily Block Party goals');
    card.style.cssText = [
      'box-sizing:border-box', 'max-width:100%', 'margin:8px 0', 'padding:10px 12px',
      'background:linear-gradient(180deg,#FFF8E1 0%,#FFE9B8 100%)',
      'border:2.5px solid #1C1613', 'border-radius:14px', 'color:#1C1613',
      'font-family:"Plus Jakarta Sans",system-ui,-apple-system,Segoe UI,sans-serif',
      'font-size:0.82rem', 'overflow-wrap:anywhere'
    ].join(';');
    card.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
        '<strong style="font-size:0.78rem;letter-spacing:0.06em;">🔥 BLOCK PARTY</strong>' +
        '<span id="bpDay" style="font-size:0.72rem;font-weight:800;opacity:0.75;"></span>' +
      '</div>' +
      '<ul id="bpGoals" style="list-style:none;margin:6px 0 0;padding:0;display:grid;gap:5px;"></ul>' +
      '<p id="bpNudge" role="status" aria-live="polite" style="margin:7px 0 0;font-weight:700;font-size:0.8rem;"></p>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">' +
        '<button type="button" id="bpClaimBtn" style="min-height:34px;padding:0 10px;border:2px solid #1C1613;border-radius:9px;background:#F4C430;color:#1C1613;font-weight:800;font-size:0.74rem;cursor:pointer;">CLAIM</button>' +
        '<button type="button" id="bpDuelBtn" style="min-height:34px;padding:0 10px;border:2px solid #1C1613;border-radius:9px;background:#FFFDF7;color:#1C1613;font-weight:800;font-size:0.74rem;cursor:pointer;">📲 DUEL</button>' +
        '<button type="button" id="bpCardBtn" style="min-height:34px;padding:0 10px;border:2px solid #1C1613;border-radius:9px;background:#FFFDF7;color:#1C1613;font-weight:800;font-size:0.74rem;cursor:pointer;">🖼 RESULT CARD</button>' +
      '</div>' +
      '<div id="bpStamps" style="margin-top:7px;font-size:0.72rem;font-weight:800;opacity:0.8;"></div>';

    if (cabinet && hudBar && hudBar.parentNode === cabinet) cabinet.insertBefore(card, hudBar);
    else if (hudBar && hudBar.parentNode) hudBar.parentNode.insertBefore(card, hudBar);
    else if (cabinet) cabinet.appendChild(card);
    else document.body.appendChild(card);

    var refs = {
      day: document.getElementById('bpDay'),
      goals: document.getElementById('bpGoals'),
      nudge: document.getElementById('bpNudge'),
      claim: document.getElementById('bpClaimBtn'),
      duel: document.getElementById('bpDuelBtn'),
      share: document.getElementById('bpCardBtn'),
      stamps: document.getElementById('bpStamps')
    };

    var live = { mode: null, score: 0, streak: 0, hits: 0, startedAt: 0, path: [] };
    var lastRun = null;
    var pointer = { x: 500, y: 500 };

    function now() { return Date.now(); }

    function flash(msg) {
      if (typeof root.flashMessage === 'function') {
        try { root.flashMessage(msg); return; } catch (e) { /* fall through */ }
      }
      var cap = document.getElementById('announcerCaption');
      if (!cap) return;
      cap.textContent = msg;
      cap.hidden = false;
      clearTimeout(cap._socialT);
      cap._socialT = setTimeout(function () { cap.hidden = true; }, 3800);
    }

    function render() {
      var t = app.today();
      if (refs.day) refs.day.textContent = t.day;
      if (refs.goals) {
        refs.goals.innerHTML = '';
        for (var i = 0; i < t.goals.length; i++) {
          var g = t.goals[i];
          var li = document.createElement('li');
          li.style.cssText = 'display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center;min-width:0;';
          var label = document.createElement('span');
          label.style.cssText = 'min-width:0;overflow-wrap:anywhere;' + (g.done ? 'text-decoration:line-through;opacity:0.7;' : '');
          label.textContent = (g.done ? '✓ ' : '• ') + g.label;
          var count = document.createElement('strong');
          count.style.cssText = 'font-variant-numeric:tabular-nums;';
          count.textContent = g.count + '/' + g.target;
          li.appendChild(label);
          li.appendChild(count);
          refs.goals.appendChild(li);
        }
      }
      if (refs.claim) {
        refs.claim.disabled = !t.allDone || t.claimed;
        refs.claim.textContent = t.claimed ? 'STAMP COLLECTED' : (t.allDone ? 'CLAIM +' + DAILY_CRED + ' CRED' : 'IN PROGRESS');
        refs.claim.style.opacity = refs.claim.disabled ? '0.55' : '1';
      }
      if (refs.stamps) {
        refs.stamps.textContent = 'STAMP CARD ' + (t.stamps % STAMP_TARGET) + '/' + STAMP_TARGET +
          ' · ' + t.totalClaims + ' CARD' + (t.totalClaims === 1 ? '' : 'S') + ' DONE · never expires';
      }
      if (refs.nudge) {
        refs.nudge.textContent = app.nudge({
          score: lastRun ? lastRun.score : live.score,
          best: app.best(live.mode || 'skully')
        });
      }
    }

    function startRun(mode) {
      live.mode = mode || 'skully';
      live.score = 0;
      live.streak = 0;
      live.hits = 0;
      live.startedAt = now();
      live.path = [];
    }

    function finishRun() {
      var mode = live.mode;
      var score = live.score;
      var hits = live.hits;
      if (!mode || !(score > 0)) { startRun(mode); return; }
      var prevBest = app.best(mode);
      app.record({ mode: mode, hits: Math.max(1, hits), runs: 1, best: score });
      var self = app.league().self;
      app.submit(self, mode, score);
      if (root.AsphaltDuel && typeof root.AsphaltDuel.record === 'function') {
        try {
          lastRun = root.AsphaltDuel.record({
            mode: mode,
            score: score,
            streak: live.streak,
            path: live.path,
            who: self
          });
        } catch (e) { lastRun = null; }
      }
      var p = app.pacer({ mode: mode, score: score, prevBest: prevBest });
      startRun(mode);
      render();
      if (p.show) {
        flash(p.line);
        if (refs.nudge) refs.nudge.textContent = p.line;
      }
    }

    function onScoreTick() {
      var v = liveValues();
      if (v.score === null) return;
      if (live.mode === null) { startRun(v.mode); return; }
      if (v.mode && v.mode !== live.mode) { finishRun(); startRun(v.mode); return; }
      if (v.score > live.score) {
        live.hits += 1;
        live.score = v.score;
        live.streak = v.streak || live.streak;
      } else if (v.score < live.score) {
        // A mid-run penalty is not the end of a run: the Marbles foul does score -= 25, which
        // used to bank the run mid-play and then bank it again at the real end (double rewards).
        // Only a drop to zero is a reset worth finishing.
        if (v.score === 0) finishRun();
        live.score = v.score;
      } else if (v.streak !== null) {
        live.streak = Math.max(live.streak, v.streak);
      }
    }

    // --- scoring hook: updateHUD() is called by the cabinet on every scoring
    // event and on reset, so wrapping it gives exact hit counts without
    // touching index.html.
    function attachScoringHook() {
      if (typeof root.updateHUD !== 'function' || root.updateHUD.__asphaltSocial) return false;
      var original = root.updateHUD;
      var patched = function () {
        var res;
        try {
          res = original.apply(this, arguments);
        } finally {
          try { onScoreTick(); } catch (e) { /* never break the cabinet */ }
        }
        return res;
      };
      patched.__asphaltSocial = true;
      root.updateHUD = patched;
      return true;
    }

    // --- input sampling: 3-8 compact points of real pointer input per run.
    var canvas = document.getElementById('arcadeCanvas');
    if (canvas && canvas.addEventListener) {
      canvas.addEventListener('pointerdown', function (ev) {
        try {
          var r = canvas.getBoundingClientRect();
          if (!r || !r.width || !r.height) return;
          pointer.x = Math.max(0, Math.min(999, Math.round(((ev.clientX - r.left) / r.width) * 999)));
          pointer.y = Math.max(0, Math.min(999, Math.round(((ev.clientY - r.top) / r.height) * 999)));
          if (!live.mode) startRun(liveValues().mode);
          if (live.path.length < 8) {
            live.path.push([Math.max(0, now() - live.startedAt), pointer.x, pointer.y]);
          }
        } catch (e) { /* sampling is best-effort */ }
      }, { passive: true });
    }

    // --- buttons
    if (refs.claim) {
      refs.claim.addEventListener('click', function () {
        var res = app.claim();
        if (res.ok) {
          flash('🔥 BLOCK PARTY COMPLETE · +' + res.reward.cred + ' STREET CRED' +
            (res.reward.stampUnlocked ? ' · NEW CHALK UNLOCKED' : ''));
        } else if (res.reason === 'already_claimed') {
          flash('Block Party stamp already collected today. Fresh goals at midnight UTC.');
        } else {
          flash(res.remaining + ' goal' + (res.remaining === 1 ? '' : 's') + ' left on today\'s Block Party.');
        }
        render();
      });
    }

    function receiptFor(run) {
      var modeLabel = { skully: 'Skully', foursquare: 'Four Square', stoopball: 'Stoop Ball', marbles: 'Marbles', jacks: 'Bocce Jacks' }[run.mode] || run.mode;
      return '🏆 ASPHALT LEGENDS · BLOCK DUEL\n' +
        '🕹️ ' + modeLabel + ' · ' + run.mode.toUpperCase() + '\n' +
        '🔥 Score to beat: ' + fmt(run.score) + ' PTS' + (run.streak ? ' (' + run.streak + '🔥 streak)' : '') + '\n' +
        '👉 ' + (root.AsphaltDuel ? root.AsphaltDuel.toUrl(run) : '');
    }

    function openModal(kicker, title, body, receipt, actions) {
      var modal = document.getElementById('asphaltEngagementModal');
      if (!modal) { if (receipt) flash(receipt.split('\n')[0]); return false; }
      var k = document.getElementById('asphaltModalKicker');
      var t = document.getElementById('asphaltModalTitle');
      var b = document.getElementById('asphaltModalBody');
      var r = document.getElementById('asphaltModalReceipt');
      var a = document.getElementById('asphaltModalActions');
      if (k) k.textContent = kicker;
      if (t) t.textContent = title;
      if (b) b.textContent = body;
      if (r) {
        r.textContent = receipt || '';
        r.style.display = receipt ? 'block' : 'none';
      }
      if (a) {
        a.innerHTML = '';
        for (var i = 0; i < actions.length; i++) {
          (function (spec) {
            var el = document.createElement(spec.href ? 'a' : 'button');
            el.textContent = spec.label;
            el.className = spec.className || 'modal-cta-primary';
            if (spec.href) {
              el.href = spec.href;
              el.target = '_blank';
              el.rel = 'noopener';
            } else {
              el.type = 'button';
              el.addEventListener('click', spec.onClick);
            }
            a.appendChild(el);
          })(actions[i]);
        }
      }
      modal.style.display = 'flex';
      return true;
    }

    function closeModal() {
      var modal = document.getElementById('asphaltEngagementModal');
      if (modal) modal.style.display = 'none';
    }

    function duelRun() {
      if (lastRun) return lastRun;
      var v = liveValues();
      if (root.AsphaltDuel && v.score) {
        return root.AsphaltDuel.record({ mode: v.mode, score: v.score, streak: v.streak || 0, path: live.path, who: app.league().self });
      }
      return null;
    }

    if (refs.duel) {
      refs.duel.addEventListener('click', function () {
        var run = duelRun();
        if (!run || !(run.score > 0)) { flash('Land a scoring run first — then dare the block.'); return; }
        if (!root.AsphaltDuel) { flash('Duel links need assets/duel.js loaded.'); return; }
        var url = root.AsphaltDuel.toUrl(run);
        var receipt = receiptFor(run);
        openModal(
          '⚔️ BLOCK DUEL',
          'DARE THEM TO BEAT ' + fmt(run.score) + ' PTS',
          'This link carries your run (mode, score, streak and a 3-8 point ghost path) in the URL itself. No server, no account.',
          receipt,
          [
            {
              label: '📋 COPY CHALLENGE', className: 'modal-cta-primary', onClick: function () {
                var text = receipt + '\n' + url;
                if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) {
                  navigator.clipboard.writeText(text).catch(function () {});
                }
                flash('📲 DUEL LINK COPIED');
                closeModal();
              }
            },
            {
              label: '📲 SHARE', className: 'modal-cta-gold', onClick: function () {
                if (root.navigator && navigator.share) {
                  try {
                    navigator.share({ title: 'Beat my block record', text: receipt, url: url }).catch(function () {});
                  } catch (e) { flash('Share unavailable — link copied instead.'); }
                } else {
                  flash('Share unavailable — use COPY CHALLENGE.');
                }
              }
            },
            { label: 'BACK TO THE BLOCK', className: 'modal-cta-close', onClick: closeModal }
          ]
        );
      });
    }

    if (refs.share) {
      refs.share.addEventListener('click', function () {
        var run = duelRun();
        var sc = root.AsphaltShareCard;
        if (!run || !(run.score > 0)) { flash('Land a scoring run first — then grab the card.'); return; }
        if (!sc || typeof sc.share !== 'function') {
          openModal('🖼 RESULT CARD', 'SHARE CARD NEEDS assets/sharecard.js', 'The text receipt still works without it.', receiptFor(run), [
            { label: 'BACK', className: 'modal-cta-close', onClick: closeModal }
          ]);
          return;
        }
        try {
          sc.share({ mode: run.mode, score: run.score, streak: run.streak, hood: run.hood, handle: app.league().self })
            .catch(function () { flash('Card export blocked by the browser.'); });
        } catch (e) {
          flash('Card export blocked by the browser.');
        }
      });
    }

    // --- incoming duel from a shared link (hash payload or legacy ?duel=1)
    var incomingRun = null;
    function readIncoming() {
      if (!root.AsphaltDuel || !root.location) return;
      var res = root.AsphaltDuel.fromUrl(String(root.location.href));
      if (!res.ok) return;
      var run = res.run;
      incomingRun = run;
      var banner = document.getElementById('incomingDuelBanner');
      var text = document.getElementById('incomingDuelText');
      if (banner && text) {
        text.textContent = '⚔️ CHALLENGE' + (run.who ? ' FROM ' + run.who.toUpperCase() : '') +
          ': BEAT ' + fmt(run.score) + ' PTS ON ' + run.mode.toUpperCase();
        banner.style.display = 'flex';
      }
    }

    // --- family league board, anchored to the real leaderboard section
    function mountLeague() {
      var list = document.getElementById('leaderboardList');
      if (!list || document.getElementById('asphaltFamilyLeague')) return;
      var grid = list.parentNode;
      if (!grid || !grid.parentNode) return;
      var wrap = document.createElement('div');
      wrap.id = 'asphaltFamilyLeague';
      wrap.className = 'board-card';
      wrap.style.cssText = 'margin-top:14px;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;';
      wrap.innerHTML =
        '<h3 style="margin-bottom:6px;">👨‍👩‍👧‍👦 The Family League</h3>' +
        '<p style="font-size:0.84rem;color:var(--ink-secondary);margin-bottom:8px;">Up to 6 handles on this device. Best score per game, ranked. No accounts, no server.</p>' +
        '<ol id="aflRows" style="list-style:none;margin:0 0 8px;padding:0;display:grid;gap:6px;"></ol>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
          '<input id="aflHandle" type="text" maxlength="16" placeholder="Cousin handle" style="flex:1 1 140px;min-width:0;min-height:36px;padding:0 10px;border:2px solid #1C1613;border-radius:9px;font-weight:700;" />' +
          '<button type="button" id="aflAdd" style="min-height:36px;padding:0 12px;border:2px solid #1C1613;border-radius:9px;background:#F4C430;color:#1C1613;font-weight:800;cursor:pointer;">ADD</button>' +
        '</div>' +
        '<div id="aflNote" style="margin-top:8px;font-size:0.78rem;font-weight:800;color:var(--accent-teal);"></div>';
      grid.parentNode.insertBefore(wrap, grid.nextSibling);

      var rows = document.getElementById('aflRows');
      var input = document.getElementById('aflHandle');
      var add = document.getElementById('aflAdd');
      var note = document.getElementById('aflNote');

      function renderLeague() {
        var mode = liveValues().mode;
        var ranked = app.rank(mode);
        rows.innerHTML = '';
        if (!ranked.length) {
          var empty = document.createElement('li');
          empty.textContent = 'No handles yet. Add the cousins.';
          empty.style.cssText = 'font-size:0.82rem;opacity:0.75;';
          rows.appendChild(empty);
        }
        for (var i = 0; i < ranked.length; i++) {
          var p = ranked[i];
          var li = document.createElement('li');
          li.style.cssText = 'display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center;font-size:0.84rem;min-width:0;';
          var rk = document.createElement('strong');
          rk.textContent = '#' + p.rank;
          var name = document.createElement('span');
          name.textContent = p.handle + (p.isSelf ? ' (you)' : '');
          name.style.cssText = 'min-width:0;overflow-wrap:anywhere;';
          var sc = document.createElement('strong');
          sc.className = 'mono';
          sc.textContent = p.score ? fmt(p.score) : '—';
          li.appendChild(rk); li.appendChild(name); li.appendChild(sc);
          rows.appendChild(li);
        }
        note.textContent = 'Ranking: ' + mode.toUpperCase() + ' best · ties share a rank';
      }

      add.addEventListener('click', function () {
        var res = app.addPlayer(input.value);
        if (!res.ok) {
          note.textContent = res.reason === 'league_full' ? 'League is full (6 handles max).'
            : res.reason === 'duplicate' ? 'That handle is already on the board.'
            : 'Type letters, numbers, spaces, - or _.';
        } else {
          note.textContent = 'Added ' + res.player.handle + '.';
          input.value = '';
        }
        renderLeague();
      });

      app.onChange(renderLeague);
      renderLeague();
      return renderLeague;
    }

    mountLeague();
    readIncoming();
    app.ensureSelf();
    attachScoringHook();
    app.onChange(render);
    render();

    // A duel link pasted/navigated while the game is already open is a
    // hashchange, not a reload — re-scan so the challenge still lands.
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('hashchange', function () { try { readIncoming(); } catch (e) {} });
      root.addEventListener('popstate', function () { try { readIncoming(); } catch (e) {} });
    }

    if (typeof root.addEventListener === 'function') {
      root.addEventListener('pagehide', function () { try { finishRun(); } catch (e) {} });
    }

    var api = {
      app: app,
      render: render,
      finishRun: finishRun,
      lastRun: function () { return lastRun; },
      incoming: function () { return incomingRun; },
      flash: flash
    };
    root.__asphaltSocial = api;
    return api;
  }

  function safeBoot(app) {
    try {
      app.mount = function () { return mountSocial(app); };
      mountSocial(app);
    } catch (e) {
      if (root.console && root.console.warn) root.console.warn('[AsphaltEngage] mount skipped', e);
    }
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      var app = createEngage();
      app.pure = API;
      root.AsphaltEngage = app;
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { safeBoot(app); });
      } else {
        safeBoot(app);
      }
    } catch (e) {
      if (root.console && root.console.warn) root.console.warn('[AsphaltEngage] init skipped', e);
      root.AsphaltEngage = API;
    }
  } else {
    root.AsphaltEngage = API;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

