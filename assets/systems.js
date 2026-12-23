/* ============================================================================
 * Street Classics Arcade — LiveOps / Economy / Telemetry module
 * ----------------------------------------------------------------------------
 * Zero-dependency, offline-first, no network calls, no real-money path.
 * Exposes window.AsphaltSystems (live instance) and Window.AsphaltStore (pure API).
 * All persistence is versioned localStorage under the 'asphalt.v1' namespace and
 * degrades to an in-memory store when storage is unavailable (private mode).
 * ==========================================================================*/
(function (root) {
  'use strict';

  var VERSION = 1;
  var NS = 'asphalt.v1';
  var STATE_KEY = NS + '.state';

  var DAY_MS = 86400000;
  var LIMITS = {
    coins: 1000000000000,   // 1e12 hard ceiling, keeps arithmetic inside safe integers
    gems: 1000000,
    runs: 40,               // run-history ring buffer cap
    events: 150             // telemetry ring buffer cap
  };

  // Escalating daily-streak rewards (index = streak day - 1, capped at last entry).
  var STREAK_REWARDS = [
    { coins: 25, gems: 0 },
    { coins: 50, gems: 0 },
    { coins: 100, gems: 1 },
    { coins: 150, gems: 0 },
    { coins: 250, gems: 0 },
    { coins: 400, gems: 2 },
    { coins: 650, gems: 3 }
  ];

  // Cosmetic sink table. Coins and/or gems; no cash, no real-money path anywhere.
  var COSMETICS = [
    { id: 'chalk_gold', name: 'Gold-Flake Chalk', coins: 600, gems: 0 },
    { id: 'cap_neon', name: 'Neon Wax Cap', coins: 1200, gems: 2 },
    { id: 'spaldeen_pink', name: 'Bodega Pink Spaldeen', coins: 900, gems: 0 },
    { id: 'court_goldenhour', name: 'Golden-Hour Court', coins: 2500, gems: 6 },
    { id: 'trail_chrome', name: 'Chrome Skid Trail', coins: 1800, gems: 3 }
  ];

  // LiveOps cadence: fixed epoch, 3-day window, 3-day cooldown, rotating slate.
  var EVENT_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0); // Thu 2026-01-01T00:00:00Z
  var EVENT_WINDOW_DAYS = 3;
  var EVENT_CYCLE_DAYS = 6;
  var EVENTS = [
    { id: 'double_coins', name: 'Double Coin Block Party', emoji: '🪙', multiplier: 2 },
    { id: 'golden_hour', name: 'Golden Hour Rush', emoji: '🌇', multiplier: 2 },
    { id: 'marble_rush', name: 'Ring Taw Rush', emoji: '🔵', multiplier: 3 },
    { id: 'jacks_jam', name: 'Sidewalk Jacks Jam', emoji: '🟡', multiplier: 2 }
  ];

  var POINTS_PER_COIN = 100;
  var RUN_COIN_CAP = 1000;
  var STREAK_BONUS_MIN = 3;
  var STREAK_BONUS_PER_LEVEL = 25;
  var STREAK_BONUS_CAP = 150;

  var MODES = ['skully', 'foursquare', 'stoopball', 'marbles', 'jacks'];
  var TELEMETRY_EVENTS = ['mode_start', 'mode_end', 'score', 'streak_claim', 'event_seen'];

  // ---------------------------------------------------------------- utilities
  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function toInt(v, fallback) {
    var n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n)) return fallback === undefined ? 0 : fallback;
    n = n < 0 ? Math.ceil(n) : Math.floor(n);
    return n === 0 ? 0 : n; // normalise -0
  }

  function clampInt(v, min, max) {
    var n = toInt(v, min);
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function copy(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function nowMs(now) {
    return isNum(now) ? now : Date.now();
  }

  function todayUtcDay(now) {
    return Math.floor(nowMs(now) / DAY_MS);
  }

  function modeId(mode) {
    return MODES.indexOf(mode) === -1 ? 'skully' : mode;
  }

  // ------------------------------------------------------------ day-streak math
  // Streak day numbers are UTC-day indexes so a run at 23:59 UTC and 00:01 UTC
  // count as consecutive days regardless of the player's local timezone.
  function utcDayNumber(ms) {
    return Math.floor(nowMs(ms) / DAY_MS);
  }

  /**
   * Pure streak transition. Never double-awards: a second call on the same UTC
   * day returns status 'already_claimed' with a zero reward.
   * @returns {{streak:Object, status:String, days:Number, reward:{coins:Number,gems:Number}}}
   */
  function streakClaim(streak, now) {
    var s = streak || {};
    var today = utcDayNumber(now);
    var last = isNum(s.lastClaimDay) ? Math.floor(s.lastClaimDay) : null;
    var prevDays = clampInt(s.days, 0, 100000);
    var best = clampInt(s.best, 0, 100000);

    var state = {
      lastClaimDay: last,
      days: prevDays,
      best: Math.max(best, prevDays)
    };

    if (last !== null && last > today) {
      // Clock rolled backwards (or stored value is from the future): award nothing,
      // keep the streak intact rather than silently resetting it.
      return { streak: state, status: 'clock_skew', days: prevDays, reward: { coins: 0, gems: 0 } };
    }
    if (last !== null && last === today) {
      return { streak: state, status: 'already_claimed', days: prevDays, reward: { coins: 0, gems: 0 } };
    }

    var days, status;
    if (last !== null && last === today - 1) {
      days = prevDays + 1;
      status = 'continued';
    } else {
      days = 1;
      status = last === null ? 'started' : 'reset';
    }

    var tier = STREAK_REWARDS[Math.min(days, STREAK_REWARDS.length) - 1];
    state.lastClaimDay = today;
    state.days = days;
    state.best = Math.max(state.best, days);

    return {
      streak: state,
      status: status,
      days: days,
      reward: { coins: tier.coins, gems: tier.gems }
    };
  }

  // --------------------------------------------------------- event window math
  /**
   * Deterministic LiveOps schedule derived from a fixed epoch — no server, no clock
   * drift beyond the player's own device clock.
   * @returns {{index:Number,id:String,name:String,emoji:String,multiplier:Number,
   *            active:Boolean,startMs:Number,endMs:Number,msRemaining:Number,
   *            nextStartMs:Number}}
   */
  function eventWindow(now, epochMs) {
    var epoch = isNum(epochMs) ? epochMs : EVENT_EPOCH_MS;
    var t = nowMs(now);
    var cycleMs = EVENT_CYCLE_DAYS * DAY_MS;
    var windowMs = EVENT_WINDOW_DAYS * DAY_MS;
    var index = Math.floor((t - epoch) / cycleMs);
    var cycleStart = epoch + index * cycleMs;
    var startMs = cycleStart;
    var endMs = cycleStart + windowMs;
    var ev = EVENTS[((index % EVENTS.length) + EVENTS.length) % EVENTS.length];
    var active = t >= startMs && t < endMs;

    return {
      index: index,
      id: ev.id,
      name: ev.name,
      emoji: ev.emoji,
      multiplier: active ? Math.max(1, toInt(ev.multiplier, 1)) : 1,
      active: active,
      startMs: startMs,
      endMs: endMs,
      msRemaining: active ? Math.max(0, endMs - t) : 0,
      // The next window start is always in the FUTURE: while a window is live that
      // is the following cycle, and in the cooldown it is the same window that has
      // already ended, one cycle on. Returning startMs/endMs pointed at a moment
      // that had already passed, so every "next event in ..." read was nonsense.
      nextStartMs: t < startMs ? startMs : startMs + cycleMs
    };
  }

  // ------------------------------------------------------------- wallet math
  function walletAdd(wallet, coins, gems) {
    var w = wallet || {};
    var nextCoins = clampInt(w.coins, 0, LIMITS.coins) + clampInt(coins, 0, LIMITS.coins);
    var nextGems = clampInt(w.gems, 0, LIMITS.gems) + clampInt(gems, 0, LIMITS.gems);
    return {
      coins: clampInt(nextCoins, 0, LIMITS.coins),
      gems: clampInt(nextGems, 0, LIMITS.gems)
    };
  }

  function costOf(cost) {
    var c = cost || {};
    return {
      coins: clampInt(c.coins, 0, LIMITS.coins),
      gems: clampInt(c.gems, 0, LIMITS.gems)
    };
  }

  function canAfford(wallet, cost) {
    var w = wallet || {};
    var c = costOf(cost);
    return clampInt(w.coins, 0, LIMITS.coins) >= c.coins && clampInt(w.gems, 0, LIMITS.gems) >= c.gems;
  }

  /**
   * Pure spend. Never produces a negative balance: an unaffordable spend leaves the
   * wallet untouched and reports the shortfall.
   */
  function walletSpend(wallet, cost) {
    var w = {
      coins: clampInt((wallet || {}).coins, 0, LIMITS.coins),
      gems: clampInt((wallet || {}).gems, 0, LIMITS.gems)
    };
    var c = costOf(cost);
    if (!canAfford(w, c)) {
      return {
        ok: false,
        reason: 'insufficient_funds',
        wallet: w,
        shortfall: {
          coins: Math.max(0, c.coins - w.coins),
          gems: Math.max(0, c.gems - w.gems)
        }
      };
    }
    return {
      ok: true,
      reason: 'ok',
      wallet: { coins: w.coins - c.coins, gems: w.gems - c.gems },
      shortfall: { coins: 0, gems: 0 }
    };
  }

  /**
   * Pure run payout: 1 coin per 100 points (capped), plus a hot-streak bonus,
   * multiplied while a LiveOps window is open.
   */
  function runReward(points, streak, multiplier) {
    var p = Math.max(0, toInt(points, 0));
    var m = Math.max(1, toInt(multiplier, 1));
    var st = Math.max(0, toInt(streak, 0));
    var base = Math.min(RUN_COIN_CAP, Math.floor(p / POINTS_PER_COIN));
    var streakBonus = st >= STREAK_BONUS_MIN
      ? Math.min(STREAK_BONUS_CAP, (st - 2) * STREAK_BONUS_PER_LEVEL)
      : 0;
    var coins = clampInt(Math.floor((base + streakBonus) * m), 0, LIMITS.coins);
    return { coins: coins, base: base, streakBonus: streakBonus, multiplier: m };
  }

  function cosmeticCost(id) {
    for (var i = 0; i < COSMETICS.length; i++) {
      if (COSMETICS[i].id === id) return { coins: COSMETICS[i].coins, gems: COSMETICS[i].gems };
    }
    return null;
  }

  // ------------------------------------------------------------------ schema
  function emptyState() {
    var modes = {};
    for (var i = 0; i < MODES.length; i++) {
      modes[MODES[i]] = { best: 0, plays: 0, lastAt: 0 };
    }
    return {
      v: VERSION,
      wallet: { coins: 0, gems: 0 },
      streak: { lastClaimDay: null, days: 0, best: 0 },
      cosmetics: { owned: [] },
      modes: modes,
      runs: [],
      telemetry: { enabled: true, events: [], lastEventIndex: null },
      meta: { createdAt: 0, updatedAt: 0 }
    };
  }

  function sanitizeEvents(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || typeof e !== 'object') continue;
      var name = typeof e.e === 'string' ? e.e.slice(0, 40) : '';
      if (!name) continue;
      var rec = { e: name, t: clampInt(e.t, 0, 9007199254740991) };
      if (typeof e.m === 'string' && MODES.indexOf(e.m) !== -1) rec.m = e.m;
      if (isNum(e.v)) rec.v = clampInt(e.v, -LIMITS.coins, LIMITS.coins);
      if (typeof e.x === 'string') rec.x = e.x.slice(0, 40);
      out.push(rec);
    }
    return out.slice(-LIMITS.events);
  }

  function sanitizeRuns(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object') continue;
      if (typeof r.m !== 'string' || MODES.indexOf(r.m) === -1) continue;
      out.push({
        m: r.m,
        s: clampInt(r.s, 0, LIMITS.coins),
        c: clampInt(r.c, 0, LIMITS.coins),
        a: clampInt(r.a, 0, 9007199254740991)
      });
    }
    return out.slice(-LIMITS.runs);
  }

  /**
   * Versioned migration. Accepts null/garbage/legacy shapes (v0 flat keys, string
   * numbers, missing sections) and always returns a valid v1 state.
   */
  function migrate(raw) {
    var from = 0;
    var src = raw;

    if (typeof src === 'string') {
      try { src = JSON.parse(src); } catch (e) { src = null; }
    }
    if (!src || typeof src !== 'object' || Array.isArray(src)) {
      var blank = emptyState();
      blank.meta.createdAt = 0;
      return { state: blank, from: 0, changed: true, ok: false };
    }

    from = toInt(src.v, 0);
    var state = emptyState();

    // Legacy v0 flat shape: {coins, gems, streak, highScore}
    var walletSrc = src.wallet && typeof src.wallet === 'object' ? src.wallet : src;
    state.wallet.coins = clampInt(walletSrc.coins, 0, LIMITS.coins);
    state.wallet.gems = clampInt(walletSrc.gems, 0, LIMITS.gems);

    var streakSrc = src.streak && typeof src.streak === 'object' ? src.streak : src;
    var legacyDaysSrc = typeof src.streak === 'number' ? src.streak
      : (streakSrc.days !== undefined ? streakSrc.days : streakSrc.streakDays);
    var legacyDays = clampInt(legacyDaysSrc, 0, 100000);
    state.streak.days = legacyDays;
    state.streak.best = Math.max(legacyDays, clampInt(streakSrc.best, 0, 100000));
    if (isNum(streakSrc.lastClaimDay)) state.streak.lastClaimDay = Math.floor(streakSrc.lastClaimDay);
    else if (isNum(streakSrc.lastClaimUtcDay)) state.streak.lastClaimDay = Math.floor(streakSrc.lastClaimUtcDay);

    if (src.cosmetics && Array.isArray(src.cosmetics.owned)) {
      for (var i = 0; i < src.cosmetics.owned.length; i++) {
        var id = src.cosmetics.owned[i];
        if (typeof id === 'string' && cosmeticCost(id) && state.cosmetics.owned.indexOf(id) === -1) {
          state.cosmetics.owned.push(id);
        }
      }
    }

    if (src.modes && typeof src.modes === 'object') {
      for (var m = 0; m < MODES.length; m++) {
        var rec = src.modes[MODES[m]];
        if (rec && typeof rec === 'object') {
          state.modes[MODES[m]] = {
            best: clampInt(rec.best, 0, LIMITS.coins),
            plays: clampInt(rec.plays, 0, 1000000),
            lastAt: clampInt(rec.lastAt, 0, 9007199254740991)
          };
        }
      }
    }

    state.runs = sanitizeRuns(src.runs);

    if (src.telemetry && typeof src.telemetry === 'object') {
      state.telemetry.enabled = src.telemetry.enabled !== false;
      state.telemetry.events = sanitizeEvents(src.telemetry.events);
      if (isNum(src.telemetry.lastEventIndex)) {
        state.telemetry.lastEventIndex = Math.floor(src.telemetry.lastEventIndex);
      }
    }

    if (src.meta && typeof src.meta === 'object') {
      state.meta.createdAt = clampInt(src.meta.createdAt, 0, 9007199254740991);
      state.meta.updatedAt = clampInt(src.meta.updatedAt, 0, 9007199254740991);
    }

    var changed = from !== VERSION || JSON.stringify(src) !== JSON.stringify(state);
    state.v = VERSION;
    return { state: state, from: from, changed: changed, ok: true };
  }

  // ------------------------------------------------------------------ storage
  function detectStorage() {
    try {
      var s = root.localStorage;
      if (!s) return null;
      var probe = NS + '.probe';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return null;
    }
  }

  /**
   * Wraps a Storage-like object. Any read/write throw falls back to memory so the
   * game keeps its wallet for the session in private mode / blocked storage.
   */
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
          } catch (e) { /* fall through to memory */ }
        }
        return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
      },
      set: function (key, value) {
        mem[key] = String(value);
        if (persistent) {
          try {
            storage.setItem(key, String(value));
            return true;
          } catch (e) {
            persistent = false;
            return false;
          }
        }
        return false;
      },
      remove: function (key) {
        delete mem[key];
        if (persistent) {
          try { storage.removeItem(key); } catch (e) {}
        }
      }
    };
  }

  // ------------------------------------------------------------------ runtime
  function createSystems(options) {
    var opts = options || {};
    var store = opts.store || createStore(opts.storage === undefined ? detectStorage() : opts.storage);
    var clock = typeof opts.now === 'function' ? opts.now : function () { return Date.now(); };
    var listeners = [];
    var loadResult = migrate(store.get(STATE_KEY));
    var state = loadResult.state;
    var t0 = clock();
    if (!state.meta.createdAt) state.meta.createdAt = t0;

    var session = {
      runs: 0,
      points: 0,
      bestRun: 0,
      bestStreak: 0,
      coinsEarned: 0,
      startedAt: t0
    };
    var live = {
      mode: null,
      startScore: 0,
      score: 0,
      streak: 0,
      startedAt: 0
    };

    function emit(change) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](change, state); } catch (e) {}
      }
    }

    function save() {
      state.meta.updatedAt = clock();
      var ok = store.set(STATE_KEY, JSON.stringify(state));
      return ok;
    }

    function logEvent(name, data) {
      if (state.telemetry.enabled === false) return false;
      if (TELEMETRY_EVENTS.indexOf(name) === -1) return false;
      var rec = { e: name, t: clock() };
      if (data) {
        if (typeof data.mode === 'string') rec.m = modeId(data.mode);
        if (isNum(data.value)) rec.v = clampInt(data.value, -LIMITS.coins, LIMITS.coins);
        if (typeof data.tag === 'string') rec.x = data.tag.slice(0, 40);
      }
      state.telemetry.events.push(rec);
      if (state.telemetry.events.length > LIMITS.events) {
        state.telemetry.events = state.telemetry.events.slice(-LIMITS.events);
      }
      return true;
    }

    function claimStreak(when) {
      var result = streakClaim(state.streak, when === undefined ? clock() : when);
      if (result.status === 'already_claimed' || result.status === 'clock_skew') {
        return result;
      }
      state.streak = result.streak;
      state.wallet = walletAdd(state.wallet, result.reward.coins, result.reward.gems);
      session.coinsEarned += result.reward.coins;
      logEvent('streak_claim', { value: result.days });
      save();
      emit({ type: 'streak', status: result.status, days: result.days, reward: result.reward });
      return result;
    }

    function noteScore(mode, score, streak) {
      var m = modeId(mode);
      var next = Math.max(0, toInt(score, 0));
      if (live.mode === m && live.score > 0 && next === 0) {
        // The score fell back to zero without a mode change: a new run started in
        // the SAME mode (a fresh game, or the 2-player turn swap, which assigns the
        // incoming player's score). Close the finished run here, otherwise its end
        // score stays the baseline and max(0, s - baseline) swallows every point of
        // the new run, which then banks as `skipped`.
        endRun(m, live.score, live.streak);
        live.startScore = 0;
      }
      if (live.mode !== m) {
        if (live.mode !== null) {
          // Mode changed without an explicit endRun: close the previous segment.
          endRun(live.mode, live.score, live.streak);
        }
        live.mode = m;
        // The first observation of a session starts from a zero baseline: points
        // scored before the module's first HUD tick still belong to this run.
        live.startScore = live.startedAt ? Math.max(0, toInt(score, 0)) : 0;
        live.startedAt = clock();
        logEvent('mode_start', { mode: m });
        emit({ type: 'mode_start', mode: m });
      }
      live.score = Math.max(0, toInt(score, 0));
      live.streak = Math.max(0, toInt(streak, 0));
      if (live.streak > session.bestStreak) session.bestStreak = live.streak;
      return live.score;
    }

    function endRun(mode, score, streak, when) {
      var m = modeId(mode);
      var at = when === undefined ? clock() : when;
      var s = Math.max(0, toInt(score, 0));
      var strk = Math.max(0, toInt(streak, 0));
      var delta = 0;

      if (live.mode === m) {
        delta = Math.max(0, s - live.startScore);
      } else if (live.mode === null) {
        delta = s; // page loaded mid-session: nothing banked yet
      }

      if (delta <= 0) {
        // Nothing banked: still move the baseline forward so points are never
        // double counted on the next flush.
        if (live.mode === m) live.startScore = Math.max(live.startScore, s);
        return { coins: 0, gems: 0, points: 0, event: activeEvent(), skipped: true };
      }

      var ev = activeEvent();
      var payout = runReward(delta, strk, ev.multiplier);
      state.wallet = walletAdd(state.wallet, payout.coins, 0);
      session.runs += 1;
      session.points += delta;
      session.coinsEarned += payout.coins;
      if (delta > session.bestRun) session.bestRun = delta;

      var rec = state.modes[m] || { best: 0, plays: 0, lastAt: 0 };
      state.modes[m] = {
        best: Math.max(rec.best, s),
        plays: rec.plays + 1,
        lastAt: at
      };

      state.runs.push({ m: m, s: s, c: payout.coins, a: at });
      if (state.runs.length > LIMITS.runs) state.runs = state.runs.slice(-LIMITS.runs);

      logEvent('score', { mode: m, value: delta });
      logEvent('mode_end', { mode: m, value: s });

      live.startScore = s;
      live.mode = m;
      live.score = s;
      if (!live.startedAt) live.startedAt = at;
      save();
      emit({ type: 'run_end', mode: m, points: delta, coins: payout.coins, event: ev });
      return { coins: payout.coins, gems: 0, points: delta, payout: payout, event: ev };
    }

    function flush() {
      if (live.mode === null) return { coins: 0, gems: 0, points: 0, skipped: true };
      return endRun(live.mode, live.score, live.streak);
    }

    function activeEvent(when) {
      return eventWindow(when === undefined ? clock() : when, opts.eventEpoch);
    }

    function wallet() {
      return { coins: state.wallet.coins, gems: state.wallet.gems };
    }

    function buyCosmetic(id) {
      var cost = cosmeticCost(id);
      if (!cost) return { ok: false, reason: 'unknown_item', wallet: wallet() };
      if (state.cosmetics.owned.indexOf(id) !== -1) {
        return { ok: false, reason: 'already_owned', wallet: wallet() };
      }
      var res = walletSpend(state.wallet, cost);
      if (!res.ok) return { ok: false, reason: res.reason, wallet: res.wallet, shortfall: res.shortfall };
      state.wallet = res.wallet;
      state.cosmetics.owned.push(id);
      save();
      emit({ type: 'purchase', id: id, cost: cost });
      return { ok: true, reason: 'ok', id: id, wallet: wallet() };
    }

    function setTelemetryEnabled(enabled) {
      state.telemetry.enabled = !!enabled;
      save();
      emit({ type: 'telemetry', enabled: state.telemetry.enabled });
      return state.telemetry.enabled;
    }

    function seenEvent(when) {
      var ev = activeEvent(when);
      if (!ev.active) return null;
      if (state.telemetry.lastEventIndex === ev.index) return ev;
      state.telemetry.lastEventIndex = ev.index;
      logEvent('event_seen', { value: ev.index });
      save();
      return ev;
    }

    return {
      version: VERSION,
      storageKey: STATE_KEY,
      store: store,
      migratedFrom: loadResult.from,
      migrated: loadResult.from !== VERSION,
      getState: function () { return state; },
      snapshot: function () { return copy(state); },
      save: save,
      reload: function () {
        var res = migrate(store.get(STATE_KEY));
        state = res.state;
        emit({ type: 'reload' });
        return state;
      },
      // economy
      wallet: wallet,
      addCoins: function (coins, gems) {
        state.wallet = walletAdd(state.wallet, coins, gems);
        save();
        emit({ type: 'wallet' });
        return wallet();
      },
      canAfford: function (cost) { return canAfford(state.wallet, cost); },
      buyCosmetic: buyCosmetic,
      owned: function () { return state.cosmetics.owned.slice(); },
      // streaks
      claimStreak: claimStreak,
      streak: function () { return copy(state.streak); },
      // liveops
      activeEvent: activeEvent,
      seenEvent: seenEvent,
      // runs
      noteScore: noteScore,
      endRun: endRun,
      flush: flush,
      live: function () { return copy(live); },
      history: function () { return copy(state.runs); },
      perMode: function () { return copy(state.modes); },
      session: function () { return copy(session); },
      // telemetry
      log: logEvent,
      telemetryEnabled: function () { return state.telemetry.enabled !== false; },
      telemetryEvents: function () { return copy(state.telemetry.events); },
      setTelemetryEnabled: setTelemetryEnabled,
      clearTelemetry: function () {
        state.telemetry.events = [];
        save();
        emit({ type: 'telemetry' });
      },
      // events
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

  // ---------------------------------------------------------------- DOM wiring
  function fmt(n) {
    var v = toInt(n, 0);
    try { return v.toLocaleString(); } catch (e) { return String(v); }
  }

  function flash(msg) {
    if (typeof root.flashMessage === 'function') {
      root.flashMessage(msg);
      return;
    }
    var cap = typeof document !== 'undefined' && document.getElementById('announcerCaption');
    if (cap) {
      cap.textContent = msg;
      cap.hidden = false;
      clearTimeout(cap._sysT);
      cap._sysT = setTimeout(function () { cap.hidden = true; }, 3800);
    }
  }

  function caption(msg) {
    // Reuse the page's announcer/caption pipeline (caption always, audio optional).
    if (typeof root.speakLine === 'function') {
      root.speakLine(msg, null);
      return;
    }
    var cap = typeof document !== 'undefined' && document.getElementById('announcerCaption');
    if (cap) {
      cap.textContent = msg;
      cap.hidden = false;
      clearTimeout(cap._sysT);
      cap._sysT = setTimeout(function () { cap.hidden = true; }, 3800);
    }
  }

  function bootDom(app) {
    var byId = function (id) { return document.getElementById(id); };

    function render() {
      var st = app.getState();
      var wEl = byId('hudWallet');
      if (wEl) wEl.textContent = '🪙 ' + fmt(st.wallet.coins) + ' · 💎 ' + fmt(st.wallet.gems);
      var dEl = byId('hudDaily');
      if (dEl) dEl.textContent = (st.streak.days || 0) + 'd';
      var statEl = byId('hudWalletStat');
      if (statEl) {
        statEl.title = (st.telemetry.enabled === false
          ? 'Local telemetry OFF (click to enable)'
          : 'Local-only save · click to opt out of local telemetry') +
          (app.store.persistent ? '' : ' · storage unavailable: session-only wallet');
      }
      var streakEl = byId('hudDailyStat');
      if (streakEl) {
        var ev = app.activeEvent();
        streakEl.title = 'Daily street streak (UTC day) · best ' + (st.streak.best || 0) + 'd' +
          (ev.active ? ' · ' + ev.emoji + ' ' + ev.name + ' ×' + ev.multiplier : '');
      }
    }

    app.onChange(render);
    render();

    // Daily streak claim at load: idempotent, so repeated reloads never double-pay.
    var claim = app.claimStreak();
    if (claim.status === 'continued' || claim.status === 'started' || claim.status === 'reset') {
      if (claim.reward.coins > 0) {
        var gemNote = claim.reward.gems > 0 ? ' + ' + claim.reward.gems + '💎' : '';
        flash('🔥 DAY ' + claim.days + ' STREET STREAK · +' + fmt(claim.reward.coins) + ' COINS' + gemNote);
        caption('Daily streak banked. Day ' + claim.days + ' on the block — ' + claim.reward.coins + ' coins in the tin.');
      }
      render();
    }

    // LiveOps event seen (once per event window).
    var ev = app.seenEvent();
    if (ev && ev.active) {
      setTimeout(function () {
        flash(ev.emoji + ' LIVE NOW: ' + ev.name.toUpperCase() + ' · ' + ev.multiplier + '× COINS ON EVERY RUN!');
      }, 2400);
    }

    // HUD wallet tile doubles as the local-telemetry opt-out (no new sections).
    var statEl = byId('hudWalletStat');
    if (statEl) {
      statEl.style.cursor = 'pointer';
      statEl.addEventListener('click', function () {
        var on = app.setTelemetryEnabled(!app.telemetryEnabled());
        flash(app.telemetryEnabled() === false
          ? '🔒 LOCAL TELEMETRY OFF · NO EVENTS WILL BE RECORDED'
          : '📴 LOCAL TELEMETRY ON · STORED ON THIS DEVICE ONLY');
        render();
        return on;
      });
    }

    // Bank the run when the tab is hidden or the page unloads.
    var bank = function () {
      var res = app.flush();
      if (res && res.coins > 0) {
        flash('🪙 RUN BANKED · +' + fmt(res.coins) + ' COINS');
      }
    };
    window.addEventListener('pagehide', bank);
    window.addEventListener('beforeunload', bank);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') bank();
    });

    // URL opt-out: ?notrack=1
    try {
      if (new URLSearchParams(window.location.search).get('notrack') === '1') {
        app.setTelemetryEnabled(false);
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------------- exports
  var API = {
    version: VERSION,
    namespace: NS,
    storageKey: STATE_KEY,
    LIMITS: LIMITS,
    DAY_MS: DAY_MS,
    STREAK_REWARDS: STREAK_REWARDS,
    COSMETICS: COSMETICS,
    EVENTS: EVENTS,
    EVENT_EPOCH_MS: EVENT_EPOCH_MS,
    EVENT_WINDOW_DAYS: EVENT_WINDOW_DAYS,
    EVENT_CYCLE_DAYS: EVENT_CYCLE_DAYS,
    MODES: MODES,
    TELEMETRY_EVENTS: TELEMETRY_EVENTS,
    // pure functions
    utcDayNumber: utcDayNumber,
    streakClaim: streakClaim,
    eventWindow: eventWindow,
    walletAdd: walletAdd,
    walletSpend: walletSpend,
    canAfford: canAfford,
    runReward: runReward,
    cosmeticCost: cosmeticCost,
    migrate: migrate,
    emptyState: emptyState,
    createStore: createStore,
    detectStorage: detectStorage,
    createSystems: createSystems,
    toInt: toInt,
    clampInt: clampInt
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  }

  root.AsphaltStore = API;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      var app = createSystems();
      app.pure = API;
      root.AsphaltSystems = app;
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { bootDom(app); });
      } else {
        bootDom(app);
      }
    } catch (e) {
      // Never let the economy layer break the game.
      if (root.console && root.console.warn) root.console.warn('[AsphaltSystems] init failed', e);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
