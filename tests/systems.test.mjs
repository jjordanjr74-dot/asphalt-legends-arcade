/**
 * Unit tests for assets/systems.js — zero-dependency node:test suite.
 * Run: node --test tests/systems.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Sys = require('../assets/systems.js');

const DAY = Sys.DAY_MS;
const EPOCH = Sys.EVENT_EPOCH_MS;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map
  };
}

function throwingStorage() {
  const boom = () => { throw new Error('QuotaExceededError'); };
  return { getItem: boom, setItem: boom, removeItem: boom };
}

function makeApp(nowMs = Date.UTC(2026, 2, 1, 12, 0, 0), storage = memoryStorage()) {
  let clock = nowMs;
  const app = Sys.createSystems({
    store: Sys.createStore(storage),
    now: () => clock
  });
  return { app, advance: (ms) => { clock += ms; }, setClock: (t) => { clock = t; } };
}

// ---------------------------------------------------------------------------
// day math
// ---------------------------------------------------------------------------
test('utcDayNumber counts UTC days, not local time', () => {
  assert.equal(Sys.utcDayNumber(0), 0);
  assert.equal(Sys.utcDayNumber(DAY - 1), 0);
  assert.equal(Sys.utcDayNumber(DAY), 1);
  assert.equal(Sys.utcDayNumber(DAY * 42 + 17), 42);
  // same calendar day in UTC across a DST-ish local shift still one day number
  assert.equal(Sys.utcDayNumber(Date.UTC(2026, 2, 1, 0, 0, 1)), Sys.utcDayNumber(Date.UTC(2026, 2, 1, 23, 59, 59)));
});

// ---------------------------------------------------------------------------
// streak idempotency + reset
// ---------------------------------------------------------------------------
test('streak: first claim starts at day 1 with the entry reward', () => {
  const r = Sys.streakClaim({ lastClaimDay: null, days: 0, best: 0 }, Date.UTC(2026, 2, 1, 9));
  assert.equal(r.status, 'started');
  assert.equal(r.days, 1);
  assert.equal(r.reward.coins, Sys.STREAK_REWARDS[0].coins);
  assert.equal(r.streak.lastClaimDay, Sys.utcDayNumber(Date.UTC(2026, 2, 1, 9)));
});

test('streak: never double-awards inside the same UTC day', () => {
  const first = Sys.streakClaim({ lastClaimDay: null, days: 0, best: 0 }, Date.UTC(2026, 2, 1, 0, 0, 5));
  const again = Sys.streakClaim(first.streak, Date.UTC(2026, 2, 1, 23, 59, 55));
  assert.equal(again.status, 'already_claimed');
  assert.equal(again.reward.coins, 0);
  assert.equal(again.reward.gems, 0);
  assert.equal(again.days, 1);
  assert.deepEqual(again.streak, first.streak);
});

test('streak: consecutive day escalates and caps at the reward table', () => {
  let streak = { lastClaimDay: null, days: 0, best: 0 };
  const rewards = [];
  for (let d = 0; d < 9; d++) {
    const r = Sys.streakClaim(streak, Date.UTC(2026, 2, 1 + d, 12));
    streak = r.streak;
    rewards.push(r.reward.coins);
    assert.equal(r.days, d + 1);
    if (d > 0) assert.equal(r.status, 'continued');
  }
  assert.deepEqual(rewards.slice(0, 3), [25, 50, 100]);
  assert.equal(rewards[6], 650);
  assert.equal(rewards[7], 650, 'past the table stays at the top tier');
  assert.equal(rewards[8], 650);
});

test('streak: a missed UTC day resets the count to 1', () => {
  const r = Sys.streakClaim({ lastClaimDay: Sys.utcDayNumber(Date.UTC(2026, 2, 1)), days: 5, best: 5 }, Date.UTC(2026, 2, 3, 8));
  assert.equal(r.status, 'reset');
  assert.equal(r.days, 1);
  assert.equal(r.reward.coins, 25);
  assert.equal(r.streak.best, 5, 'best is preserved even after a reset');
});

test('streak: a backwards clock awards nothing and keeps the streak', () => {
  const now = Date.UTC(2026, 2, 10, 12);
  const r = Sys.streakClaim({ lastClaimDay: Sys.utcDayNumber(now) + 3, days: 4, best: 4 }, now);
  assert.equal(r.status, 'clock_skew');
  assert.equal(r.reward.coins, 0);
  assert.equal(r.days, 4);
});

test('streak: instance claim is idempotent and pays once', () => {
  const { app } = makeApp();
  const a = app.claimStreak();
  const b = app.claimStreak();
  assert.equal(a.status, 'started');
  assert.equal(b.status, 'already_claimed');
  assert.equal(app.wallet().coins, a.reward.coins);
  assert.equal(app.streak().days, 1);
});

// ---------------------------------------------------------------------------
// event window boundaries
// ---------------------------------------------------------------------------
test('event: inactive just before the epoch window opens', () => {
  const ev = Sys.eventWindow(EPOCH - 1);
  assert.equal(ev.active, false);
  assert.equal(ev.multiplier, 1);
  assert.equal(ev.index, -1);
});

test('event: active exactly at window start and one ms before it closes', () => {
  const start = Sys.eventWindow(EPOCH);
  assert.equal(start.active, true);
  assert.equal(start.index, 0);
  assert.equal(start.id, 'double_coins');
  assert.equal(start.multiplier, 2);
  assert.equal(start.startMs, EPOCH);
  assert.equal(start.endMs, EPOCH + Sys.EVENT_WINDOW_DAYS * DAY);

  const lastMs = Sys.eventWindow(EPOCH + Sys.EVENT_WINDOW_DAYS * DAY - 1);
  assert.equal(lastMs.active, true);
  assert.equal(lastMs.multiplier, 2);
  assert.equal(lastMs.msRemaining, 1);
});

test('event: inactive exactly at window end (half-open interval)', () => {
  const ev = Sys.eventWindow(EPOCH + Sys.EVENT_WINDOW_DAYS * DAY);
  assert.equal(ev.active, false);
  assert.equal(ev.multiplier, 1);
  assert.equal(ev.msRemaining, 0);
});

test('event: next cycle rotates the slate and reopens after the cooldown', () => {
  const cycle = Sys.EVENT_CYCLE_DAYS * DAY;
  const nextOpen = Sys.eventWindow(EPOCH + Sys.EVENT_CYCLE_DAYS * DAY);
  assert.equal(ev2(nextOpen), 'golden_hour');
  assert.equal(nextOpen.active, true);

  const cooldown = Sys.eventWindow(EPOCH + Sys.EVENT_CYCLE_DAYS * DAY + Sys.EVENT_WINDOW_DAYS * DAY);
  assert.equal(cooldown.active, false);

  const index2 = Sys.eventWindow(EPOCH + cycle * 2 + 1);
  assert.equal(ev2(index2), 'marble_rush');
  assert.equal(index2.multiplier, 3);

  const wrapped = Sys.eventWindow(EPOCH + cycle * 4 + 1);
  assert.equal(ev2(wrapped), 'double_coins', 'slate wraps after four events');
});

function ev2(ev) { return ev.id; }

test('event: custom epoch overrides the default schedule', () => {
  const custom = EPOCH + 12345;
  const ev = Sys.eventWindow(custom + 10, custom);
  assert.equal(ev.active, true);
  assert.equal(ev.startMs, custom);
  assert.equal(Sys.eventWindow(custom - 10, custom).active, false);
});

// ---------------------------------------------------------------------------
// wallet guards
// ---------------------------------------------------------------------------
test('wallet: integer math clamps overflow and rejects negatives', () => {
  const w = Sys.walletAdd({ coins: 5, gems: 1 }, 10, 2);
  assert.deepEqual(w, { coins: 15, gems: 3 });

  const overflow = Sys.walletAdd({ coins: Sys.LIMITS.coins - 1, gems: 0 }, 999999, 0);
  assert.equal(overflow.coins, Sys.LIMITS.coins);
  assert.ok(Number.isSafeInteger(overflow.coins));

  const negative = Sys.walletAdd({ coins: 100, gems: 5 }, -500, -3);
  assert.deepEqual(negative, { coins: 100, gems: 5 });

  const junk = Sys.walletAdd({ coins: NaN, gems: '4' }, '7.9', undefined);
  assert.deepEqual(junk, { coins: 7, gems: 4 });

  const fractional = Sys.walletAdd({ coins: 0, gems: 0 }, 2.9, 0.5);
  assert.deepEqual(fractional, { coins: 2, gems: 0 });
});

test('wallet: spend never goes negative and reports the shortfall', () => {
  const poor = Sys.walletSpend({ coins: 10, gems: 0 }, { coins: 15, gems: 1 });
  assert.equal(poor.ok, false);
  assert.equal(poor.reason, 'insufficient_funds');
  assert.deepEqual(poor.wallet, { coins: 10, gems: 0 });
  assert.deepEqual(poor.shortfall, { coins: 5, gems: 1 });

  const exact = Sys.walletSpend({ coins: 15, gems: 1 }, { coins: 15, gems: 1 });
  assert.equal(exact.ok, true);
  assert.deepEqual(exact.wallet, { coins: 0, gems: 0 });

  // negative costs are clamped to zero, never a credit exploit
  const weird = Sys.walletSpend({ coins: 10, gems: 0 }, { coins: -500, gems: -2 });
  assert.equal(weird.ok, true);
  assert.deepEqual(weird.wallet, { coins: 10, gems: 0 });
});

test('wallet: cosmetic purchase is one-shot per item', () => {
  const { app } = makeApp();
  app.addCoins(5000, 10);
  const first = app.buyCosmetic('chalk_gold');
  assert.equal(first.ok, true);
  assert.equal(first.wallet.coins, 4400);
  const second = app.buyCosmetic('chalk_gold');
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'already_owned');
  const unknown = app.buyCosmetic('not_a_thing');
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, 'unknown_item');
  assert.deepEqual(app.owned(), ['chalk_gold']);
});

test('wallet: cosmetics cost table has no real-money field', () => {
  for (const item of Sys.COSMETICS) {
    assert.ok(item.id && item.name);
    assert.equal(typeof item.coins, 'number');
    assert.equal(typeof item.gems, 'number');
    assert.deepEqual(Object.keys(item).sort(), ['coins', 'gems', 'id', 'name']);
  }
});

// ---------------------------------------------------------------------------
// run rewards
// ---------------------------------------------------------------------------
test('runReward: 1 coin / 100 pts, streak bonus, event multiplier, cap', () => {
  assert.equal(Sys.runReward(0, 0, 1).coins, 0);
  assert.equal(Sys.runReward(999, 0, 1).coins, 9);
  assert.equal(Sys.runReward(1000, 0, 1).coins, 10);
  assert.equal(Sys.runReward(1000, 5, 1).coins, 10 + 75);
  assert.equal(Sys.runReward(1000, 5, 3).coins, (10 + 75) * 3);
  assert.equal(Sys.runReward(99999999, 0, 1).coins, 1000);
  assert.equal(Sys.runReward(-5000, -3, 1).coins, 0);
  assert.equal(Sys.runReward(500, 0, 0).coins, 5, 'multiplier below 1 is treated as 1');
});

test('runReward: integer output only', () => {
  const r = Sys.runReward(1234, 4, 2);
  assert.ok(Number.isInteger(r.coins));
  assert.ok(Number.isInteger(r.base));
  assert.ok(Number.isInteger(r.streakBonus));
});

// ---------------------------------------------------------------------------
// run history + session stats (bounded)
// ---------------------------------------------------------------------------
test('run history: ring buffer caps at LIMITS.runs and keeps newest last', () => {
  const { app, advance } = makeApp();
  const total = Sys.LIMITS.runs + 15;
  for (let i = 0; i < total; i++) {
    advance(1000);
    const base = i * 1000;
    app.noteScore('skully', base, 1);
    app.noteScore('skully', base + 5000, 3);
    app.endRun('skully', base + 5000, 3);
  }
  const history = app.history();
  assert.equal(history.length, Sys.LIMITS.runs);
  assert.equal(app.getState().runs.length, Sys.LIMITS.runs);
  assert.equal(app.perMode().skully.plays, total);
  assert.ok(app.history().at(-1).a > app.history()[0].a, 'newest run is last');
});

test('session stats: per-mode best, plays and last played', () => {
  const { app } = makeApp();
  app.noteScore('marbles', 0, 0);
  app.endRun('marbles', 4200, 2);
  app.noteScore('marbles', 4200, 0);
  app.endRun('marbles', 9000, 0);
  app.noteScore('jacks', 9000, 0);
  app.endRun('jacks', 9500, 0);

  const per = app.perMode();
  assert.equal(per.marbles.best, 9000);
  assert.equal(per.marbles.plays, 2);
  assert.ok(per.marbles.lastAt > 0);
  assert.equal(per.jacks.plays, 1);
  assert.equal(per.skully.plays, 0);
  assert.equal(app.session().runs, 3);
});

test('run end pays once — repeated flush does not double-award', () => {
  const { app } = makeApp();
  app.noteScore('stoopball', 1000, 1);
  const first = app.endRun('stoopball', 3000, 4);
  assert.ok(first.coins > 0);
  const before = app.wallet().coins;
  const second = app.flush();
  const third = app.flush();
  assert.equal(second.coins, 0);
  assert.equal(third.coins, 0);
  assert.equal(app.wallet().coins, before);
});

test('active event multiplier is applied to run payouts', () => {
  // Point the clock inside an event window.
  const insideEvent = EPOCH + 60 * 1000;
  const { app } = makeApp(insideEvent - 5000);
  app.noteScore('skully', 0, 0);
  const payout = app.endRun('skully', 2000, 3);
  assert.equal(payout.event.active, true);
  assert.equal(payout.event.multiplier, 2);
  assert.equal(payout.coins, (20 + 25) * 2);

  const quiet = Sys.eventWindow(EPOCH + Sys.EVENT_WINDOW_DAYS * DAY);
  assert.equal(quiet.active, false);
});

// ---------------------------------------------------------------------------
// telemetry
// ---------------------------------------------------------------------------
test('telemetry: events are bounded and carry no PII fields', () => {
  const { app } = makeApp();
  for (let i = 0; i < Sys.LIMITS.events + 30; i++) {
    app.log('mode_start', { mode: 'jacks', value: i });
  }
  const events = app.telemetryEvents();
  assert.equal(events.length, Sys.LIMITS.events);
  for (const ev of events) {
    assert.ok(['mode_start', 'mode_end', 'score', 'streak_claim', 'event_seen'].includes(ev.e));
    for (const key of Object.keys(ev)) {
      assert.ok(['e', 't', 'm', 'v', 'x'].includes(key), `unexpected telemetry key ${key}`);
    }
  }
  assert.ok(Number.isInteger(events.at(-1).v));
});

test('telemetry: unknown event names are rejected', () => {
  const { app } = makeApp();
  assert.equal(app.log('handle_submitted', { value: 1 }), false);
  assert.equal(app.telemetryEvents().length, 0);
});

test('telemetry: the opt-out flag blocks writes immediately', () => {
  const { app } = makeApp();
  app.log('mode_start', { mode: 'skully' });
  const before = app.telemetryEvents().length;
  assert.equal(app.setTelemetryEnabled(false), false);
  assert.equal(app.telemetryEnabled(), false);
  assert.equal(app.log('mode_start', { mode: 'skully' }), false);
  assert.equal(app.log('score', { mode: 'skully', value: 900 }), false);
  assert.equal(app.telemetryEvents().length, before);
  app.clearTelemetry();
  assert.equal(app.telemetryEvents().length, 0);
  assert.equal(app.setTelemetryEnabled(true), true);
  assert.equal(app.log('score', { mode: 'skully', value: 50 }), true);
});

test('telemetry: streak_claim and event_seen are recorded once per occurrence', () => {
  const { app } = makeApp(EPOCH + 1000);
  app.claimStreak();
  app.claimStreak();
  app.seenEvent();
  app.seenEvent();
  const events = app.telemetryEvents();
  assert.equal(events.filter(e => e.e === 'streak_claim').length, 1);
  assert.equal(events.filter(e => e.e === 'event_seen').length, 1);
});

test('telemetry: disabled state survives a save/load round trip', () => {
  const storage = memoryStorage();
  const a = Sys.createSystems({ store: Sys.createStore(storage), now: () => EPOCH });
  a.setTelemetryEnabled(false);
  a.save();
  const b = Sys.createSystems({ store: Sys.createStore(storage), now: () => EPOCH });
  assert.equal(b.telemetryEnabled(), false);
});

// ---------------------------------------------------------------------------
// storage-unavailable fallback
// ---------------------------------------------------------------------------
test('storage: detectStorage returns null when localStorage throws', () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('SecurityError: storage disabled'); }
  });
  try {
    assert.equal(Sys.detectStorage(), null);
  } finally {
    if (prior) Object.defineProperty(globalThis, 'localStorage', prior);
    else delete globalThis.localStorage;
  }
});

test('storage: throwing storage degrades to memory and keeps the wallet', () => {
  const app = Sys.createSystems({
    store: Sys.createStore(throwingStorage()),
    now: () => EPOCH + 5
  });
  app.addCoins(250, 2);
  app.noteScore('jacks', 0, 0);
  app.endRun('jacks', 1500, 2);
  assert.equal(app.store.persistent, false);
  assert.ok(app.wallet().coins > 250);
  assert.equal(app.telemetryEnabled(), true);
  // still fully usable in-session
  app.claimStreak();
  assert.equal(app.streak().days, 1);
});

test('storage: a store with a throwing setItem still reads back in-session', () => {
  const backing = new Map();
  const flaky = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {}
  };
  const app = Sys.createSystems({ store: Sys.createStore(flaky), now: () => EPOCH });
  app.addCoins(40, 0);
  app.reload();
  assert.equal(app.wallet().coins, 40, 'memory fallback survives a reload call');
});

test('storage: null storage never throws and starts clean', () => {
  const app = Sys.createSystems({ store: Sys.createStore(null), now: () => EPOCH });
  assert.equal(app.store.persistent, false);
  assert.deepEqual(app.wallet(), { coins: 0, gems: 0 });
  assert.equal(app.streak().days, 0);
});

// ---------------------------------------------------------------------------
// versioned persistence + migration
// ---------------------------------------------------------------------------
test('persistence: wallet/streak/modes round trip through the versioned key', () => {
  const storage = memoryStorage();
  const a = Sys.createSystems({ store: Sys.createStore(storage), now: () => EPOCH });
  a.addCoins(120, 3);
  a.claimStreak();
  a.noteScore('skully', 0, 0);
  a.endRun('skully', 5000, 5);
  const coins = a.wallet().coins;

  assert.ok(storage._map.has('asphalt.v1.state'));
  const raw = JSON.parse(storage._map.get('asphalt.v1.state'));
  assert.equal(raw.v, 1);

  const b = Sys.createSystems({ store: Sys.createStore(storage), now: () => EPOCH + 1000 });
  assert.equal(b.wallet().coins, coins);
  assert.equal(b.streak().days, 1);
  assert.equal(b.perMode().skully.best, 5000);
  assert.equal(b.migrated, false);
});

test('migration: legacy flat v0 payload upgrades to schema v1', () => {
  const legacy = { coins: '320', gems: '4', streak: 3, highScore: 12000 };
  const res = Sys.migrate(legacy);
  assert.equal(res.from, 0);
  assert.equal(res.state.v, 1);
  assert.deepEqual(res.state.wallet, { coins: 320, gems: 4 });
  assert.equal(res.state.streak.days, 3);
  assert.deepEqual(Object.keys(res.state.modes).sort(), Sys.MODES.slice().sort());
  assert.deepEqual(res.state.runs, []);
});

test('migration: garbage in, valid v1 out (explicit cases)', () => {
  const cases = [null, undefined, 'not json', 42, [], {}, { v: 'x' }, { v: 99, wallet: { coins: 12 } }];
  for (const bad of cases) {
    const res = Sys.migrate(bad);
    assert.equal(res.state.v, 1);
    assert.ok(res.state.wallet.coins >= 0);
    assert.ok(Array.isArray(res.state.runs));
    assert.ok(Array.isArray(res.state.telemetry.events));
    assert.equal(res.state.telemetry.events.length <= Sys.LIMITS.events, true);
  }
});

test('migration: oversized persisted arrays are trimmed and negatives clamped', () => {
  const bloated = {
    v: 1,
    wallet: { coins: -55, gems: 1e18 },
    streak: { lastClaimDay: 'nope', days: -4, best: 9 },
    runs: new Array(200).fill({ m: 'skully', s: 10, c: 1, a: 1 }),
    telemetry: { enabled: true, events: new Array(500).fill({ e: 'score', t: 1, v: 3 }) }
  };
  const res = Sys.migrate(bloated);
  assert.equal(res.state.wallet.coins, 0);
  assert.equal(res.state.wallet.gems, Sys.LIMITS.gems);
  assert.equal(res.state.streak.days, 0);
  assert.equal(res.state.streak.best, 9);
  assert.equal(res.state.runs.length, Sys.LIMITS.runs);
  assert.equal(res.state.telemetry.events.length, Sys.LIMITS.events);
});

test('migration: unknown mode records are dropped, known ones kept', () => {
  const res = Sys.migrate({ v: 1, modes: { skully: { best: 700, plays: 2, lastAt: 99 }, hack: { best: 1 } } });
  assert.equal(res.state.modes.skully.best, 700);
  assert.equal(res.state.modes.hack, undefined);
});

// ---------------------------------------------------------------------------
// API surface
// ---------------------------------------------------------------------------
test('exports the pure API surface the game relies on', () => {
  for (const fn of ['utcDayNumber', 'streakClaim', 'eventWindow', 'walletAdd', 'walletSpend', 'runReward', 'migrate', 'createStore', 'createSystems']) {
    assert.equal(typeof Sys[fn], 'function', fn);
  }
  assert.equal(Sys.namespace, 'asphalt.v1');
  assert.equal(Sys.storageKey, 'asphalt.v1.state');
  assert.equal(Sys.EVENTS.length > 0, true);
  assert.ok(Sys.EVENTS.every(e => e.multiplier >= 2));
});

test('a single run end emits mode_start/mode_end/score telemetry exactly once', () => {
  const { app } = makeApp();
  app.noteScore('foursquare', 0, 0);
  app.endRun('foursquare', 2000, 2);
  const names = app.telemetryEvents().map(e => e.e);
  assert.equal(names.filter(n => n === 'mode_start').length, 1);
  assert.equal(names.filter(n => n === 'mode_end').length, 1);
  assert.equal(names.filter(n => n === 'score').length, 1);
});

// ---------------------------------------------------------------------------
// index.html hook flow (score plumbing model)
// ---------------------------------------------------------------------------
test('first HUD tick mid-run banks every point already on the board', () => {
  const { app } = makeApp();
  // Page loaded, player already scored 4000 before the module saw a HUD update.
  app.noteScore('skully', 4000, 4);
  const payout = app.endRun('skully', 4000, 4);
  assert.equal(payout.points, 4000);
  assert.ok(payout.coins >= 40);
});

test('switching modes never double-counts the cumulative score', () => {
  const { app } = makeApp(EPOCH + Sys.EVENT_WINDOW_DAYS * DAY); // event closed: 1x
  app.noteScore('skully', 0, 0);
  app.noteScore('skully', 2000, 3);
  const first = app.endRun('skully', 2000, 3);   // switchMode hook
  app.noteScore('jacks', 2000, 0);               // next HUD tick in the new mode
  const idle = app.endRun('jacks', 2000, 0);     // no new points yet
  assert.equal(first.points, 2000);
  assert.equal(idle.points, 0);
  assert.equal(idle.coins, 0);
  app.noteScore('jacks', 2600, 1);
  const second = app.endRun('jacks', 2600, 1);
  assert.equal(second.points, 600, 'only the new segment is paid');
  assert.equal(second.coins, 6);
});

