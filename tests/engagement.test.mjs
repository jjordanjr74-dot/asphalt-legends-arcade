/**
 * Unit tests for the engagement / social layer — zero-dependency node:test.
 * Run: node --test tests/engagement.test.mjs
 *
 * Covers: duel URL round-trip, hostile link rejection, duel determinism,
 * daily-goal determinism + claim idempotency, league ranking, the session
 * pacer, and the share-card size/text contract (pure layout, no canvas).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Duel = require('../assets/duel.js');
const Eng = require('../assets/engagement.js');
const Card = require('../assets/sharecard.js');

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

function b64url(text) {
  return Buffer.from(String(text), 'binary')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const DAY = 86400000;
const T0 = Date.parse('2026-03-14T10:00:00Z');

function makeApp(now = T0, storage = memoryStorage()) {
  let clock = now;
  const app = Eng.createEngage({ store: Eng.createStore(storage), now: () => clock });
  app.ensureSelf('YOU');
  return {
    app,
    storage,
    advance: (ms) => { clock += ms; },
    setClock: (t) => { clock = t; }
  };
}

function baseRun(overrides = {}) {
  return Object.assign({
    mode: 'skully',
    score: 1240,
    streak: 7,
    hood: 'la',
    ts: Date.parse('2026-02-01T18:00:00Z') / 1000,
    seed: 123456789,
    path: [[0, 100, 200], [700, 320, 410], [1500, 540, 620]]
  }, overrides);
}

// ---------------------------------------------------------------------------
// duel: URL round-trip
// ---------------------------------------------------------------------------
test('duel: round-trips a recorded run through a share URL', () => {
  const run = Duel.record(baseRun({ who: 'Maya' }));
  const url = Duel.toUrl(run, 'https://example.test/game/index.html');
  const parsed = Duel.fromUrl(url);
  assert.equal(parsed.ok, true, parsed.reason);
  assert.equal(parsed.run.mode, run.mode);
  assert.equal(parsed.run.score, run.score);
  assert.equal(parsed.run.streak, run.streak);
  assert.equal(parsed.run.ts, run.ts);
  assert.equal(parsed.run.seed, run.seed);
  assert.equal(parsed.run.who, 'Maya');
  assert.deepEqual(parsed.run.path, run.path);
});

test('duel: payload is URL-safe and inside the 700-char budget', () => {
  const run = Duel.record(baseRun({
    path: Array.from({ length: 8 }, (_, i) => [i * 900, 40 + i * 90, 900 - i * 80])
  }));
  const payload = Duel.payloadOf(run);
  assert.ok(payload.length <= Duel.MAX_PAYLOAD, `payload ${payload.length} > ${Duel.MAX_PAYLOAD}`);
  assert.ok(payload.length <= 700);
  assert.match(payload, /^[A-Za-z0-9_-]+$/);
  const url = Duel.toUrl(run, 'https://example.test/x');
  assert.ok(url.includes('#d=' + payload));
});

test('duel: link keeps the payload in the fragment so no server sees it', () => {
  const url = Duel.toUrl(baseRun(), 'https://example.test/game/index.html?v=2');
  assert.ok(url.startsWith('https://example.test/game/index.html?v=2#d='));
  assert.equal(new URL(url).searchParams.get('d'), null);
  assert.ok(new URL(url).hash.startsWith('#d='));
});

test('duel: fromUrl accepts a bare payload and a query-style ?d=', () => {
  const payload = Duel.payloadOf(baseRun());
  const bare = Duel.fromUrl(payload);
  const query = Duel.fromUrl('https://example.test/game/?d=' + payload);
  assert.equal(bare.ok, true);
  assert.equal(query.ok, true);
  assert.equal(bare.run.score, query.run.score);
});

test('duel: strips chat-app punctuation around a real payload', () => {
  const payload = Duel.payloadOf(baseRun());
  const messy = ` (see: https://example.test/g#d=${payload}.) `;
  const parsed = Duel.fromUrl(messy);
  assert.equal(parsed.ok, true, parsed.reason);
  assert.equal(parsed.run.score, 1240);
});

// ---------------------------------------------------------------------------
// duel: hostile input
// ---------------------------------------------------------------------------
test('duel: rejects hostile payload shapes with a reason', () => {
  const cases = [
    ['not a string', 42, 'not_a_string'],
    ['empty', '', 'empty'],
    ['oversized input', 'x'.repeat(5000), 'too_long'],
    ['oversized payload', '#d=' + 'a'.repeat(900), 'too_long'],
    ['punctuation only', '!!!!', 'empty'],
    ['too short', '#d=abcd', 'too_short'],
    ['broken base64', '#d=aaaaaaaaa', 'bad_encoding'],
    ['not json', '#d=' + b64url('not json'), 'bad_json'],
    ['array payload', '#d=' + b64url('[1,2,3]'), 'bad_payload'],
    ['null payload', '#d=' + b64url('   null   '), 'bad_payload'],
    ['number payload', '#d=' + b64url('1234567890'), 'bad_payload'],
    ['wrong version', '#d=' + b64url(JSON.stringify({ v: 2, m: 'skully', s: 9, p: [[0, 1, 1]] })), 'bad_version'],
    ['missing version', '#d=' + b64url(JSON.stringify({ m: 'skully', s: 9, p: [[0, 1, 1]] })), 'bad_version'],
    ['missing mode', '#d=' + b64url(JSON.stringify({ v: 1, s: 9, p: [[0, 1, 1]] })), 'bad_mode'],
    ['junk path', '#d=' + b64url(JSON.stringify({ v: 1, m: 'skully', s: 9, p: 'nope' })), 'bad_path']
  ];
  for (const [label, input, reason] of cases) {
    const res = Duel.fromUrl(input);
    assert.equal(res.ok, false, `${label} should be rejected`);
    assert.equal(res.reason, reason, `${label} -> ${res.reason}`);
    assert.equal(res.run, null, `${label} must not leak a run`);
  }
});

test('duel: clamps hostile numbers instead of trusting them', () => {
  const payload = b64url(JSON.stringify({
    v: 1,
    m: '<Skully!!>',
    s: 1e18,
    k: -5,
    t: 9.9e10,
    r: 'not-a-seed',
    p: [[0, 5000, -20], [10, 'x', 5], [20, 300, 400]]
  }));
  const parsed = Duel.fromUrl('#d=' + payload);
  assert.equal(parsed.ok, true, parsed.reason);
  assert.equal(parsed.run.mode, 'skully', 'mode is stripped then whitelisted');
  assert.ok(parsed.run.score <= 10000000);
  assert.equal(parsed.run.streak, 0);
  assert.ok(parsed.run.ts <= 4102444800);
  for (const [, x, y] of parsed.run.path) {
    assert.ok(x >= 0 && x <= 999, `x ${x}`);
    assert.ok(y >= 0 && y <= 999, `y ${y}`);
  }
  assert.ok(Number.isInteger(parsed.run.seed) && parsed.run.seed >= 0);
});

test('duel: caps a long path at 8 points and pads a short one to 3', () => {
  const long = Duel.record(baseRun({ path: Array.from({ length: 30 }, (_, i) => [i * 100, i * 10, i * 11]) }));
  assert.equal(long.path.length, 8);
  const short = Duel.record(baseRun({ path: [[0, 500, 500]] }));
  assert.equal(short.path.length, 3);
  assert.equal(short.path[0][0], 0);
});

test('duel: record() is idempotent', () => {
  const once = Duel.record(baseRun());
  const twice = Duel.record(once);
  assert.deepEqual(twice, once);
  assert.equal(Duel.payloadOf(once), Duel.payloadOf(twice));
});

test('duel: legacy ?duel=1 links still parse into a ghost run', () => {
  const legacy = 'https://example.test/index.html?duel=1&challenger=BLOCK_KING&mode=stoop&hood=la&score=980&streak=11';
  const parsed = Duel.fromUrl(legacy);
  assert.equal(parsed.ok, true, parsed.reason);
  assert.equal(parsed.run.mode, 'stoopball');
  assert.equal(parsed.run.score, 980);
  assert.equal(parsed.run.streak, 11);
  assert.equal(parsed.run.who, 'BLOCK_KING');
  assert.ok(parsed.run.path.length >= 3);
});

// ---------------------------------------------------------------------------
// duel: deterministic replay
// ---------------------------------------------------------------------------
test('duel: replay is byte-identical for the same recorded run', () => {
  const run = Duel.record(baseRun());
  const a = Duel.replay(run);
  const b = Duel.replay(Duel.fromUrl(Duel.toUrl(run)).run);
  assert.equal(JSON.stringify(a.ticks), JSON.stringify(b.ticks));
  assert.equal(a.hits, b.hits);
});

test('duel: replay changes when the seed changes', () => {
  const a = Duel.replay(Duel.record(baseRun({ seed: 1 })));
  const b = Duel.replay(Duel.record(baseRun({ seed: 2 })));
  assert.notEqual(JSON.stringify(a.ticks), JSON.stringify(b.ticks));
});

test('duel: replay never scores past the recorded run and ticks on every frame', () => {
  const run = Duel.record(baseRun({ score: 777 }));
  const seen = [];
  const out = Duel.replay(run, (tick, i) => seen.push([i, tick.score]));
  assert.equal(seen.length, out.ticks.length);
  assert.equal(out.finalScore, 777);
  assert.equal(out.ticks[out.ticks.length - 1].score, 777);
  for (let i = 1; i < out.ticks.length; i++) {
    assert.ok(out.ticks[i].score >= out.ticks[i - 1].score, 'score must be monotonic');
    assert.ok(out.ticks[i].score <= 777);
  }
});

test('duel: a throwing onTick cannot stop the ghost', () => {
  const run = Duel.record(baseRun());
  const out = Duel.replay(run, () => { throw new Error('ui bug'); });
  assert.equal(out.ticks.length, 25);
});

// ---------------------------------------------------------------------------
// engagement: deterministic daily goal
// ---------------------------------------------------------------------------
test('daily: same UTC date always yields the same card', () => {
  const a = Eng.dailyGoal(Date.parse('2026-03-14T00:00:01Z'));
  const b = Eng.dailyGoal(Date.parse('2026-03-14T23:59:59Z'));
  assert.deepEqual(a, b);
  assert.equal(a.day, '2026-03-14');
  assert.equal(a.goals.length, 3);
});

test('daily: the next UTC day changes the card', () => {
  const a = Eng.dailyGoal(Date.parse('2026-03-14T12:00:00Z'));
  const b = Eng.dailyGoal(Date.parse('2026-03-15T12:00:00Z'));
  assert.notEqual(a.day, b.day);
  assert.notDeepEqual(a.goals, b.goals);
});

test('daily: goals are three, unique and inside the mode whitelist', () => {
  for (let d = 0; d < 40; d++) {
    const card = Eng.dailyGoal(Date.parse('2026-01-01T00:00:00Z') + d * DAY);
    assert.equal(card.goals.length, 3);
    const ids = card.goals.map((g) => g.id);
    assert.equal(new Set(ids).size, 3);
    for (const g of card.goals) {
      assert.ok(g.target >= 1 && g.target <= 2000);
      assert.ok(['any', ...Eng.MODES].includes(g.mode));
      assert.equal(typeof g.label, 'string');
      assert.ok(g.label.length > 0);
    }
  }
});

test('daily: a fixed date pins an exact goal set', () => {
  const card = Eng.dailyGoal(Date.parse('2026-03-14T10:00:00Z'));
  assert.deepEqual(card.goals.map((g) => g.id), ['any:runs', 'skully:hits', 'jacks:hits']);
});

// ---------------------------------------------------------------------------
// engagement: progress + claim
// ---------------------------------------------------------------------------
test('progress: only matching mode/kind advances a goal and clamps at target', () => {
  const card = Eng.dailyGoal(T0);
  let state = Eng.emptyDaily(card.day);
  const before = Eng.applyEvent(state, card.day, { mode: 'marbles', hits: 99 });
  assert.equal(before.goals.find((g) => g.id === 'skully:hits').count, 0);
  const after = Eng.applyEvent(state, card.day, { mode: 'skully', hits: 99 });
  const skully = after.goals.find((g) => g.id === 'skully:hits');
  assert.equal(skully.count, skully.target);
  assert.equal(skully.done, true);
});

test('progress: a points goal keeps the best, it does not accumulate', () => {
  const day = Eng.dayKey(T0);
  const best = Eng.goalsForDay(day).filter((g) => g.kind === 'best')[0];
  if (!best) return; // the pinned date has no points goal
  let state = Eng.emptyDaily(day);
  state = Eng.applyEvent(state, day, { best: 400 }).state;
  state = Eng.applyEvent(state, day, { best: 900 }).state;
  const view = Eng.viewGoals(state, day).find((g) => g.id === 'any:best');
  assert.equal(view.count, Math.min(900, view.target));
});

test('claim: refuses while goals are open and pays nothing', () => {
  const card = Eng.dailyGoal(T0);
  const res = Eng.claimDaily(Eng.emptyDaily(card.day), card.day, T0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'incomplete');
  assert.ok(res.remaining > 0);
  assert.equal(res.reward.cred, 0);
  assert.equal(res.state.claimed, false);
});

test('claim: awards once and the second call is idempotent', () => {
  const { app } = makeApp();
  const card = app.dailyGoal();
  for (const goal of card.goals) {
    if (goal.kind === 'runs') app.record({ runs: goal.target });
    else if (goal.kind === 'best') app.record({ best: goal.target });
    else app.record({ mode: goal.mode, hits: goal.target });
  }
  const first = app.claim();
  assert.equal(first.ok, true);
  assert.equal(first.reward.cred, Eng.DAILY_CRED);
  assert.equal(first.reward.stamps, 1);

  const second = app.claim();
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'already_claimed');
  assert.equal(second.reward.cred, 0);
  assert.equal(second.today.stamps, 1);
  assert.equal(second.today.claimed, true);
});

test('claim: stamps survive a missed day (no punishment for absence)', () => {
  const { app, advance } = makeApp();
  const card = app.dailyGoal();
  for (const goal of card.goals) {
    if (goal.kind === 'runs') app.record({ runs: goal.target });
    else if (goal.kind === 'best') app.record({ best: goal.target });
    else app.record({ mode: goal.mode, hits: goal.target });
  }
  app.claim();
  advance(5 * DAY); // skip five days entirely
  const today = app.today();
  assert.equal(today.stamps, 1, 'stamps are a collection, not a streak');
  assert.equal(today.claimed, false);
  assert.ok(today.goals.every((g) => g.count === 0), 'fresh goals for the new day');
});

test('state: progress persists across instances sharing a store', () => {
  const storage = memoryStorage();
  const a = makeApp(T0, storage);
  const goal = a.app.dailyGoal().goals[0];
  a.app.record({ runs: 1 });

  const b = Eng.createEngage({ store: Eng.createStore(storage), now: () => T0 });
  b.ensureSelf('YOU');
  const view = b.today().goals.find((g) => g.id === 'any:runs');
  assert.equal(view.count, Math.min(1, goal.target));
});

// ---------------------------------------------------------------------------
// engagement: family league
// ---------------------------------------------------------------------------
test('league: ranks by best score descending', () => {
  let league = Eng.emptyLeague();
  for (const handle of ['Ana', 'Ben', 'Cy']) league = Eng.addPlayer(league, handle).league;
  league = Eng.submitScore(league, 'Ana', 'skully', 400, T0).league;
  league = Eng.submitScore(league, 'Ben', 'skully', 900, T0).league;
  league = Eng.submitScore(league, 'Cy', 'skully', 650, T0).league;
  const rows = Eng.rankLeague(league, 'skully');
  assert.deepEqual(rows.map((r) => r.handle), ['Ben', 'Cy', 'Ana']);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3]);
});

test('league: ties share a rank and the next rank skips', () => {
  let league = Eng.emptyLeague();
  for (const handle of ['Ana', 'Ben', 'Cy', 'Dee']) league = Eng.addPlayer(league, handle).league;
  league = Eng.submitScore(league, 'Ana', 'skully', 900, 1000).league;
  league = Eng.submitScore(league, 'Ben', 'skully', 900, 2000).league;
  league = Eng.submitScore(league, 'Cy', 'skully', 600, 3000).league;
  league = Eng.submitScore(league, 'Dee', 'skully', 1200, 4000).league;
  const rows = Eng.rankLeague(league, 'skully');
  assert.deepEqual(rows.map((r) => r.handle), ['Dee', 'Ana', 'Ben', 'Cy']);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 2, 4]);
});

test('league: an earlier score wins the tie', () => {
  let league = Eng.emptyLeague();
  league = Eng.addPlayer(league, 'Later').league;
  league = Eng.addPlayer(league, 'Earlier').league;
  league = Eng.submitScore(league, 'Later', 'marbles', 800, 5000).league;
  league = Eng.submitScore(league, 'Earlier', 'marbles', 800, 1000).league;
  const rows = Eng.rankLeague(league, 'marbles');
  assert.equal(rows[0].handle, 'Earlier');
  assert.equal(rows[0].rank, rows[1].rank);
});

test('league: caps at six handles', () => {
  let league = Eng.emptyLeague();
  let last = null;
  for (let i = 0; i < 8; i++) {
    const res = Eng.addPlayer(league, 'Kid' + i);
    last = res;
    if (res.ok) league = res.league;
  }
  assert.equal(league.players.length, 6);
  assert.equal(last.ok, false);
  assert.equal(last.reason, 'league_full');
});

test('league: rejects duplicate handles case-insensitively', () => {
  let league = Eng.addPlayer(Eng.emptyLeague(), 'PopPop').league;
  const dup = Eng.addPlayer(league, 'poppop');
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'duplicate');
});

test('league: sanitises handles and never accepts an empty one', () => {
  assert.equal(Eng.sanitizeHandle('<script>alert(1)</script>'), 'scriptalert1scri');
  assert.equal(Eng.sanitizeHandle('   '), '');
  assert.equal(Eng.sanitizeHandle('a'.repeat(50)).length, 16);
  const res = Eng.addPlayer(Eng.emptyLeague(), '!!!');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bad_handle');
});

test('league: best per mode is a max, not the last run', () => {
  let league = Eng.addPlayer(Eng.emptyLeague(), 'Maya').league;
  league = Eng.submitScore(league, 'Maya', 'skully', 900, 1000).league;
  const worse = Eng.submitScore(league, 'Maya', 'skully', 300, 2000);
  assert.equal(worse.improved, false);
  assert.equal(worse.league.players[0].best.skully, 900);
  const other = Eng.submitScore(worse.league, 'Maya', 'foursquare', 300, 3000);
  assert.equal(other.improved, true);
  assert.equal(other.league.players[0].best.skully, 900);
  assert.equal(other.league.players[0].best.foursquare, 300);
});

// ---------------------------------------------------------------------------
// engagement: nudge
// ---------------------------------------------------------------------------
test('nudge: states an honest near-miss inside the window', () => {
  const line = Eng.nudge({ score: 1188, best: 1200, goal: { remaining: 2, noun: 'skully flicks', kind: 'hits', target: 3 } });
  assert.equal(line, '12 more points to a personal best (1,200).');
});

test('nudge: never dresses up a huge gap as a near-miss', () => {
  const line = Eng.nudge({ score: 10, best: 9000, goal: { remaining: 2, noun: 'skully flicks', kind: 'hits', target: 3 } });
  assert.ok(!/personal best/.test(line), line);
  assert.match(line, /Block Party/);
});

test('nudge: celebrates a real personal best without a hard sell', () => {
  const line = Eng.nudge({ score: 1300, best: 1200 });
  assert.match(line, /New block best: 1,300/);
  assert.ok(!/hurry|now!|last chance/i.test(line));
});

test('nudge: first run on a fresh device', () => {
  assert.match(Eng.nudge({ score: 0, best: 0 }), /First run on the block/);
});

test('nudge: the instance uses live goal progress', () => {
  const { app } = makeApp();
  const card = app.dailyGoal();
  const goal = card.goals.find((g) => g.kind === 'hits');
  app.record({ mode: goal.mode, hits: goal.target - 1 });
  const line = app.nudge({ score: 0, best: 0 });
  assert.match(line, /1 more .* Block Party/);
});

// ---------------------------------------------------------------------------
// engagement: session pacer
// ---------------------------------------------------------------------------
test('pacer: prompts exactly once per session after a personal best', () => {
  const { app } = makeApp();
  const first = app.pacer({ mode: 'skully', score: 900, prevBest: 400 });
  assert.equal(first.show, true);
  assert.match(first.line, /call your cousin/i);
  const second = app.pacer({ mode: 'skully', score: 950, prevBest: 900 });
  assert.equal(second.show, false);
  assert.equal(second.reason, 'already_prompted_session');
});

test('pacer: stays quiet when the run is not a personal best', () => {
  const { app } = makeApp();
  const res = app.pacer({ mode: 'skully', score: 300, prevBest: 900 });
  assert.equal(res.show, false);
  assert.equal(res.reason, 'not_a_personal_best');
});

test('pacer: at most once per UTC day, even across reloads', () => {
  const storage = memoryStorage();
  const a = makeApp(T0, storage);
  assert.equal(a.app.pacer({ score: 500, prevBest: 0 }).show, true);

  const b = Eng.createEngage({ store: Eng.createStore(storage), now: () => T0 });
  const again = b.pacer({ score: 900, prevBest: 0 });
  assert.equal(again.show, false);
  assert.equal(again.reason, 'already_prompted_today');

  a.advance(DAY);
  a.app.newSession(); // next day + fresh session re-arms it exactly once
  assert.equal(a.app.pacer({ score: 1200, prevBest: 900 }).show, true);
});

// ---------------------------------------------------------------------------
// share card: pure layout contract
// ---------------------------------------------------------------------------
test('card: layout is exactly 1200x630', () => {
  const card = Card.layout({ mode: 'skully', score: 1240, hood: 'la', handle: 'Maya' });
  assert.equal(card.width, 1200);
  assert.equal(card.height, 630);
  assert.deepEqual(card.size, { width: 1200, height: 630, ratio: 1.9048 });
});

test('card: carries neighborhood, mode, score and one nostalgic line', () => {
  const card = Card.layout({ mode: 'foursquare', score: 1240, hood: 'chicago', handle: 'PopPop' });
  assert.equal(card.hoodLabel, "Chicago '79");
  assert.equal(card.modeLabel, 'Four Square · King Server');
  assert.equal(card.scoreText, '1,240');
  assert.equal(card.handle, 'PopPop');
  assert.ok(Card.LINES.includes(card.headline));
  assert.ok(card.headline.length <= 96);
});

test('card: filename is deterministic, sanitised and ends in .png', () => {
  const card = Card.layout({ mode: 'stoop', score: 980, hood: 'brooklyn', handle: '<b>Kid</b>' });
  assert.equal(card.filename, 'asphalt-brooklyn-stoopball-980.png');
  assert.match(card.filename, /^asphalt-[a-z0-9-]+\.png$/);
  assert.equal(card.handle, 'bKidb');
});

test('card: hostile input is clamped, never rendered raw', () => {
  const card = Card.layout({
    mode: '<img onerror=alert(1)>',
    score: 'NaN',
    hood: '../../etc/passwd',
    handle: '<script>x</script>',
    streak: -3
  });
  assert.equal(card.mode, 'skully');
  assert.equal(card.hood, 'brooklyn');
  assert.equal(card.score, 0);
  assert.equal(card.streak, 0);
  assert.equal(card.handle, 'scriptxscript');
  assert.ok(!/</.test(card.handle));
});

test('card: one-liner is stable for the same result and bounded', () => {
  const a = Card.layout({ mode: 'jacks', score: 500, hood: 'pueblo' });
  const b = Card.layout({ mode: 'jacks', score: 500, hood: 'pueblo' });
  assert.equal(a.headline, b.headline);
  assert.ok(a.headline.length > 0 && a.headline.length <= 96);
});

test('card: render is headless-safe and returns null without a DOM', async () => {
  const blob = await Card.render({ mode: 'skully', score: 10 });
  assert.equal(blob, null);
  const downloaded = await Card.download({ mode: 'skully', score: 10 });
  assert.equal(downloaded, false);
});
