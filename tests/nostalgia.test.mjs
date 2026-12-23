/**
 * Unit tests for scripts/nostalgia_check.mjs — the nostalgia pack gate.
 * Run: node --test tests/nostalgia.test.mjs
 *
 * These tests drive the pure validation functions directly, plus two
 * integration tests that spawn the CLI to prove the exit-code contract
 * (0 PASS / 1 FAIL / 2 COULD-NOT-MEASURE).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BANNED_MODERN_TOKENS,
  CONTRACT_KEYS,
  ID_PREFIX,
  ITEM_KEYS,
  MINIMUMS,
  PLACEMENTS,
  PROFANITY,
  REAL_MARKS,
  REQUIRED_PACKS,
  collectStrings,
  countsOf,
  eraField,
  findBannedTokens,
  findRealMarks,
  formatTable,
  idIndex,
  isHexColor,
  loadPacks,
  loadVoiceKeys,
  plantAnachronism,
  plantBannedToken,
  runSelftest,
  validateAll,
  validatePack,
  yearFromPackId
} from '../scripts/nostalgia_check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const CLI = path.join(REPO, 'scripts', 'nostalgia_check.mjs');

const { packs: PACKS } = loadPacks();
const VOICE_KEYS = loadVoiceKeys();
const BY_ID = Object.fromEntries(PACKS.map((p) => [p.pack, p]));
const OPTS = { voiceKeys: VOICE_KEYS || [] };

/** Deep-clone a real pack and let `fn` break exactly one thing about it. */
function mutate(packId, fn) {
  const copy = JSON.parse(JSON.stringify(PACKS.find((p) => p.pack === packId)));
  fn(copy);
  return copy;
}

const codesOf = (pack) => new Set(validatePack(pack, OPTS).errors.map((e) => e.code));

function expectCode(pack, code) {
  const result = validatePack(pack, OPTS);
  assert.equal(result.ok, false, `expected ${code} to fail the pack, but it passed`);
  assert.ok(
    result.errors.some((e) => e.code === code),
    `expected ${code}, got ${JSON.stringify([...new Set(result.errors.map((e) => e.code))])}`
  );
  return result;
}

// ---------------------------------------------------------------------------
// 1. primitives
// ---------------------------------------------------------------------------

test('isHexColor accepts 3- and 6-digit hex only', () => {
  assert.equal(isHexColor('#fff'), true);
  assert.equal(isHexColor('#A51C1C'), true);
  assert.equal(isHexColor('#123456'), true);
  assert.equal(isHexColor('123456'), false, 'missing leading # must fail');
  assert.equal(isHexColor('#12345'), false, '5 digits is not hex');
  assert.equal(isHexColor('#1234567'), false, '8-digit rgba hex is out of contract');
  assert.equal(isHexColor('red'), false);
  assert.equal(isHexColor(null), false);
});

test('yearFromPackId maps the two-digit suffix to a real year', () => {
  assert.equal(yearFromPackId('brooklyn_84'), 1984);
  assert.equal(yearFromPackId('chicago_79'), 1979);
  assert.equal(yearFromPackId('crenshaw_88'), 1988);
  assert.equal(yearFromPackId('pueblo_86'), 1986);
  assert.equal(yearFromPackId('somewhere_04'), 2004);
  assert.equal(yearFromPackId('brooklyn'), null);
});

test('collectStrings walks nested arrays and objects with paths', () => {
  const found = collectStrings({ a: 'one', b: [{ c: 'two' }], d: { e: { f: 'three' } } });
  assert.deepEqual(
    found.map((f) => f.path),
    ['$.a', '$.b[0].c', '$.d.e.f']
  );
  assert.deepEqual(
    found.map((f) => f.value),
    ['one', 'two', 'three']
  );
});

test('eraField: cars use year, slang carries no date, rest use era', () => {
  assert.equal(eraField('cars'), 'year');
  assert.equal(eraField('slang'), null);
  assert.equal(eraField('billboards'), 'era');
  assert.equal(eraField('homes'), 'era');
});

// ---------------------------------------------------------------------------
// 2. banned modern vocabulary
// ---------------------------------------------------------------------------

test('banned-token list covers every token named in the brief', () => {
  const required = [
    'smartphone',
    'cell phone',
    'wifi',
    'streaming',
    'app',
    'selfie',
    'hybrid',
    'electric car',
    'ev',
    'bitcoin',
    'crypto',
    'drone',
    'tablet',
    'laptop',
    'internet',
    'online',
    'instagram',
    'tiktok',
    'meme',
    'influencer',
    'podcast',
    'gender reveal',
    'uber',
    'tesla'
  ];
  for (const token of required) {
    assert.ok(BANNED_MODERN_TOKENS.includes(token), `missing banned token: ${token}`);
  }
});

test('findBannedTokens catches each required token in running prose', () => {
  const required = [
    'smartphone',
    'cell phone',
    'wifi',
    'streaming',
    'app',
    'selfie',
    'hybrid',
    'electric car',
    'ev',
    'bitcoin',
    'crypto',
    'drone',
    'tablet',
    'laptop',
    'internet',
    'online',
    'instagram',
    'tiktok',
    'meme',
    'influencer',
    'podcast',
    'gender reveal',
    'uber',
    'tesla'
  ];
  for (const token of required) {
    const hit = findBannedTokens(`Yo, that ${token} is wild.`);
    assert.deepEqual(hit, [token], `"${token}" was not caught in prose`);
  }
});

test('findBannedTokens matches whole words only, not substrings', () => {
  assert.deepEqual(findBannedTokens('The gravel truck is in a happy mood.'), [], '"ev" must not fire inside words');
  assert.deepEqual(findBannedTokens('She applied for the graveyard shift.'), [], '"app" must not fire inside "applied"');
  assert.deepEqual(findBannedTokens('Same application, different day.'), []);
  assert.deepEqual(findBannedTokens('The strap on the icebox broke.'), []);
});

test('banned-token scan is case-insensitive and hyphen tolerant', () => {
  assert.deepEqual(findBannedTokens('SMARTPHONE in the park.'), ['smartphone']);
  assert.deepEqual(findBannedTokens('a cell-phone on the corner'), ['cell phone']);
});

test('a clean period line trips no banned tokens at all', () => {
  const line = 'Pull the cap out the chalk box and walk it to thirteen.';
  assert.deepEqual(findBannedTokens(line), []);
});

// ---------------------------------------------------------------------------
// 3. profanity / slur gate
// ---------------------------------------------------------------------------

test('profanity list carries the slurs the cultural brief forbids', () => {
  for (const slur of ['nigger', 'spic', 'chink', 'kike', 'wetback', 'beaner', 'fag']) {
    assert.ok(PROFANITY.includes(slur), `missing slur guard: ${slur}`);
  }
});

test('profanity in a slang line fails the pack', () => {
  const broken = mutate('brooklyn_84', (p) => {
    p.slang[0].line = 'That shot was some damn luck.';
  });
  expectCode(broken, 'PROFANITY');
});

// ---------------------------------------------------------------------------
// 4. real trademarks
// ---------------------------------------------------------------------------

test('real trademarks on a billboard brand fail the pack', () => {
  const broken = mutate('chicago_79', (p) => {
    p.billboards[0].brand = 'Coca-Cola';
  });
  expectCode(broken, 'BRAND_REAL_MARK');
});

test('every real pack uses only fictional billboard brands', () => {
  for (const pack of PACKS) {
    for (const board of pack.billboards) {
      assert.deepEqual(findRealMarks(board.brand), [], `${pack.pack}/${board.id} brand "${board.brand}" is a real mark`);
    }
  }
  assert.ok(REAL_MARKS.length > 20, 'mark list should stay broad enough to matter');
});

// ---------------------------------------------------------------------------
// 5. anachronism rules
// ---------------------------------------------------------------------------

test('pack era + 1 is allowed, pack era + 2 is an anachronism', () => {
  const atCeiling = mutate('brooklyn_84', (p) => {
    p.billboards[0].era = 1985; // 1984 + 1
  });
  assert.equal(validatePack(atCeiling, OPTS).ok, true, 'a 1985 board in a 1984 pack must be allowed');

  const overCeiling = mutate('brooklyn_84', (p) => {
    p.billboards[0].era = 1986; // 1984 + 2
  });
  expectCode(overCeiling, 'ERA_FUTURE');
  assert.ok(
    validatePack(overCeiling, OPTS).errors.some((e) => e.code === 'ERA_FUTURE' && e.message.includes('1984')),
    'the error must name the pack ceiling it violated'
  );
});

test('a 1988 car year in a 1979 pack is an anachronism', () => {
  const broken = mutate('chicago_79', (p) => {
    p.cars[0].year = 1988;
  });
  expectCode(broken, 'ERA_FUTURE');
});

test('a 1988 billboard in a 1979 pack is an anachronism', () => {
  const broken = mutate('chicago_79', (p) => {
    p.billboards[7].era = 1988;
  });
  expectCode(broken, 'ERA_FUTURE');
});

test('every real pack item sits at or under its own era ceiling', () => {
  for (const pack of PACKS) {
    const ceiling = pack.era + 1;
    for (const category of Object.keys(MINIMUMS)) {
      const list = category === 'marbles' || category === 'tops' ? pack.collectibles[category] : pack[category];
      const field = eraField(category);
      if (!field) continue;
      for (const item of list) {
        assert.ok(
          item[field] <= ceiling,
          `${pack.pack}/${category}/${item.id} has ${field} ${item[field]} > ceiling ${ceiling}`
        );
      }
    }
  }
});

test('missing era is caught rather than assumed', () => {
  const broken = mutate('pueblo_86', (p) => {
    delete p.props[0].era;
  });
  expectCode(broken, 'ITEM_ERA_MISSING');
});

test('a pack whose id suffix disagrees with its era fails', () => {
  const broken = mutate('pueblo_86', (p) => {
    p.era = 1996;
  });
  expectCode(broken, 'ERA_ID_MISMATCH');
});

// ---------------------------------------------------------------------------
// 6. structure, ids, counts
// ---------------------------------------------------------------------------

test('all four real packs pass the gate', () => {
  const result = validateAll(PACKS, OPTS);
  assert.deepEqual(
    [...new Set(PACKS.map((p) => p.pack))].sort(),
    [...REQUIRED_PACKS].sort(),
    'the four contracted packs must all be present'
  );
  for (const r of result.packs) {
    assert.equal(r.ok, true, `${r.packId} failed: ${JSON.stringify(r.errors)}`);
  }
  assert.equal(result.verdict, 'PASS');
  assert.equal(result.errors.length, 0);
});

test('each real pack meets every contract minimum', () => {
  for (const pack of PACKS) {
    const counts = countsOf(pack);
    for (const [category, min] of Object.entries(MINIMUMS)) {
      assert.ok(counts[category] >= min, `${pack.pack}.${category} has ${counts[category]} < ${min}`);
    }
  }
});

test('dropping items below the minimum fails the pack', () => {
  const broken = mutate('crenshaw_88', (p) => {
    p.billboards = p.billboards.slice(0, 7); // one short of the 8 required
  });
  const result = expectCode(broken, 'COUNT_BELOW_MIN');
  assert.ok(validatePack(broken, OPTS).errors.some((e) => e.message.includes('8')));
});

test('duplicate ids inside a pack fail', () => {
  const broken = mutate('crenshaw_88', (p) => {
    p.outfits[1].id = p.outfits[0].id;
  });
  expectCode(broken, 'ID_DUPLICATE');
  assert.equal(idIndex(PACKS.find((p) => p.pack === 'crenshaw_88')).dupes.length, 0);
});

test('an id reused across two packs fails the collection gate', () => {
  const a = JSON.parse(JSON.stringify(BY_ID.brooklyn_84));
  const b = JSON.parse(JSON.stringify(BY_ID.chicago_79));
  b.props[0].id = a.props[0].id;
  const result = validateAll([a, b], OPTS);
  assert.ok(result.errors.some((e) => e.code === 'ID_CROSS_PACK'));
  assert.equal(result.verdict, 'FAIL');
});

test('an id with the wrong category prefix fails', () => {
  const broken = mutate('pueblo_86', (p) => {
    p.homes[0].id = 'home_pb_wrong';
  });
  expectCode(broken, 'ID_PREFIX');
});

test('real packs expose exactly the contract v1 key set', () => {
  for (const pack of PACKS) {
    assert.deepEqual(Object.keys(pack).sort(), [...CONTRACT_KEYS].sort(), `${pack.pack} drifted from contract v1`);
    for (const category of Object.keys(ITEM_KEYS)) {
      const list = category === 'marbles' || category === 'tops' ? pack.collectibles[category] : pack[category];
      for (const item of list) {
        const extra = Object.keys(item).filter((k) => !ITEM_KEYS[category].includes(k));
        assert.deepEqual(extra, [], `${pack.pack}/${item.id} has non-contract field(s) ${extra.join(', ')}`);
      }
    }
  }
});

test('a stray top-level key or item field fails as contract drift', () => {
  const topLevel = mutate('brooklyn_84', (p) => {
    p.mood = 'nostalgic';
  });
  expectCode(topLevel, 'KEY_UNEXPECTED');

  const itemLevel = mutate('brooklyn_84', (p) => {
    p.outfits[0].price = 40;
  });
  expectCode(itemLevel, 'ITEM_KEY_UNEXPECTED');
});

test('a missing required pack fails the collection gate', () => {
  const result = validateAll(PACKS.filter((p) => p.pack !== 'pueblo_86'), OPTS);
  assert.equal(result.verdict, 'FAIL');
  assert.ok(result.errors.some((e) => e.code === 'PACK_REQUIRED_MISSING' && e.message.includes('pueblo_86')));
});

test('no packs at all is COULD-NOT-MEASURE, not PASS and not FAIL', () => {
  const result = validateAll([], OPTS);
  assert.equal(result.verdict, 'COULD-NOT-MEASURE');
  assert.equal(result.measured, false);
  assert.notEqual(result.verdict, 'PASS');
});

// ---------------------------------------------------------------------------
// 7. colors, palette, layout fields
// ---------------------------------------------------------------------------

test('a malformed item color fails', () => {
  const broken = mutate('brooklyn_84', (p) => {
    p.billboards[0].colors = ['#a51c1c', 'red'];
  });
  expectCode(broken, 'COLOR_HEX');
});

test('an empty colors array fails', () => {
  const broken = mutate('chicago_79', (p) => {
    p.cars[0].colors = [];
  });
  expectCode(broken, 'COLORS_EMPTY');
});

test('a palette missing a key or holding a bad hex fails', () => {
  const noKey = mutate('crenshaw_88', (p) => {
    delete p.palette.sky;
  });
  expectCode(noKey, 'PALETTE_KEY');

  const badHex = mutate('crenshaw_88', (p) => {
    p.palette.accent = 'teal-ish';
  });
  expectCode(badHex, 'PALETTE_HEX');
});

test('a billboard tilt outside the renderable range fails', () => {
  const broken = mutate('pueblo_86', (p) => {
    p.billboards[0].tilt_deg = 45;
  });
  expectCode(broken, 'TILT_RANGE');
});

// ---------------------------------------------------------------------------
// 8. category-specific shape
// ---------------------------------------------------------------------------

test('an outfit missing a part slot fails', () => {
  const broken = mutate('brooklyn_84', (p) => {
    delete p.outfits[0].parts.shoes;
  });
  expectCode(broken, 'OUTFIT_PART_MISSING');
});

test('an outfit without cultural provenance fails', () => {
  const broken = mutate('chicago_79', (p) => {
    p.outfits[2].culturally_from = '';
  });
  expectCode(broken, 'OUTFIT_PROVENANCE');
});

test('every real outfit names a non-empty source culture', () => {
  for (const pack of PACKS) {
    for (const outfit of pack.outfits) {
      assert.ok(outfit.culturally_from.trim().length > 10, `${outfit.id} needs a real provenance`);
      for (const slot of ['top', 'bottom', 'shoes', 'accessory']) {
        assert.ok(outfit.parts[slot], `${outfit.id} missing ${slot}`);
      }
    }
  }
});

test('a prop placed somewhere impossible fails', () => {
  const broken = mutate('crenshaw_88', (p) => {
    p.props[0].placement = 'sidewalk';
  });
  const result = expectCode(broken, 'PROP_PLACEMENT');
  assert.ok(result.errors.some((e) => e.message.includes(PLACEMENTS.join('|'))));
});

test('a home with a throwaway detail fails', () => {
  const broken = mutate('pueblo_86', (p) => {
    p.homes[0].detail = 'nice house';
  });
  expectCode(broken, 'HOME_DETAIL_THIN');
});

// ---------------------------------------------------------------------------
// 9. slang audio wiring
// ---------------------------------------------------------------------------

test('an unknown slang audio_key fails, because the line would be silent', () => {
  const broken = mutate('brooklyn_84', (p) => {
    p.slang[0].audio_key = 'never_recorded_line';
  });
  expectCode(broken, 'AUDIO_KEY_UNKNOWN');
});

test('an empty audio_key is allowed and every voiced key resolves', () => {
  const keys = new Set(VOICE_KEYS);
  for (const pack of PACKS) {
    for (const line of pack.slang) {
      assert.equal(typeof line.audio_key, 'string');
      if (line.audio_key !== '') {
        assert.ok(keys.has(line.audio_key), `${pack.pack}/${line.id} points at missing voice key ${line.audio_key}`);
      }
    }
  }
});

test('a slang line with no real meaning fails', () => {
  const broken = mutate('pueblo_86', (p) => {
    p.slang[0].meaning = 'cool';
  });
  expectCode(broken, 'SLANG_MEANING_THIN');
});

test('modern vocabulary inside a slang line fails', () => {
  const broken = mutate('crenshaw_88', (p) => {
    p.slang[3].line = 'No doubt, check your app.';
  });
  expectCode(broken, 'BANNED_TOKEN');
});

test('modern vocabulary anywhere in a pack fails, not just in slang', () => {
  const broken = mutate('pueblo_86', (p) => {
    p.billboards[1].text = 'FREE WIFI WITH EVERY ORDER';
  });
  expectCode(broken, 'BANNED_TOKEN');
});

// ---------------------------------------------------------------------------
// 10. selftest + rendering + CLI exit codes
// ---------------------------------------------------------------------------

test('plantAnachronism mutates a copy, never the source pack', () => {
  const source = BY_ID.chicago_79;
  const before = source.billboards.length;
  const planted = plantAnachronism(source);
  assert.equal(source.billboards.length, before, 'source pack must be untouched');
  assert.ok(planted.billboards.length > before);
  assert.ok(validatePack(planted, OPTS).errors.some((e) => e.code === 'ERA_FUTURE'));
});

test('plantBannedToken injects the modern token it promises', () => {
  const planted = plantBannedToken(BY_ID.chicago_79, 'smartphone');
  const codes = codesOf(planted);
  assert.ok(codes.has('BANNED_TOKEN'));
  assert.ok(planted.slang.some((s) => s.line.includes('smartphone')));
});

test('runSelftest: baseline stays green, every plant goes red', () => {
  const st = runSelftest(PACKS, OPTS);
  assert.equal(st.cases[0].actual, 'PASS');
  assert.equal(st.selftest_ok, true);
  assert.equal(st.verdict, 'FAIL', 'the emitted verdict must be FAIL when the gate is proven red');
  for (const c of st.cases.slice(1)) {
    assert.equal(c.actual, 'FAIL', `${c.name} did not go red`);
    assert.equal(c.pass, true, `${c.name} was not caught`);
  }
});

test('formatTable renders one row per pack plus the verdict', () => {
  const result = validateAll(PACKS, OPTS);
  const table = formatTable(result);
  for (const pack of PACKS) assert.ok(table.includes(pack.pack), `table missing ${pack.pack}`);
  assert.ok(table.includes('verdict: PASS'));
  assert.ok(table.includes('SCHEMA CONTRACT v1'));
});

test('CLI exits 0 on the real packs and prints one parseable json verdict', () => {
  const out = spawnSync(process.execPath, [CLI, '--json'], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  const verdict = JSON.parse(out.stdout.trim().split('\n').pop());
  assert.equal(verdict.verdict, 'PASS');
  assert.equal(verdict.exit, 0);
  assert.equal(verdict.packs.length, 4);
});

test('CLI exits 1 when a pack breaks the contract', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nostalgia-bad-'));
  try {
    for (const pack of PACKS) {
      const copy = JSON.parse(JSON.stringify(pack));
      if (copy.billboards[0]) copy.billboards[0].era = copy.era + 5;
      fs.writeFileSync(path.join(dir, `${copy.pack}.json`), JSON.stringify(copy));
    }
    const out = spawnSync(process.execPath, [CLI, '--json', '--dir', dir], { encoding: 'utf8' });
    assert.equal(out.status, 1, out.stdout + out.stderr);
    const verdict = JSON.parse(out.stdout.trim().split('\n').pop());
    assert.equal(verdict.verdict, 'FAIL');
    assert.ok(verdict.errorCount > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI exits 2 when it cannot measure', () => {
  const out = spawnSync(process.execPath, [CLI, '--json', '--dir', path.join(REPO, 'data', 'no-such-dir')], {
    encoding: 'utf8'
  });
  assert.equal(out.status, 2);
  const verdict = JSON.parse(out.stdout.trim().split('\n').pop());
  assert.equal(verdict.verdict, 'COULD-NOT-MEASURE');
});

test('CLI --selftest exits 1 and reports every plant caught', () => {
  const out = spawnSync(process.execPath, [CLI, '--selftest', '--json'], { encoding: 'utf8' });
  assert.equal(out.status, 1);
  const verdict = JSON.parse(out.stdout.trim().split('\n').pop());
  assert.equal(verdict.verdict, 'FAIL');
  assert.equal(verdict.selftest_ok, true);
  assert.equal(verdict.baseline, 'PASS');
  assert.ok(verdict.plants.length >= 2);
  for (const plant of verdict.plants) assert.equal(plant.caught, true, `${plant.plant} escaped`);
});
