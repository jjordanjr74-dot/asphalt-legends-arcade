/**
 * Unit tests for the audio + copy QA gates.
 *   node --test tests/voice.test.mjs
 *
 * Pure logic only: every case drives an exported function from
 * scripts/voice_gate.mjs or scripts/humanize_check.mjs. Nothing here shells out
 * to ffprobe/ffmpeg or reads the real audio — the gates do that, the tests pin
 * the decisions the gates make about what they measured.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LIMITS,
  EXIT,
  VERDICT,
  extractVoicePathKeys,
  extractAudioCtorKeys,
  extractPlayVoiceKeys,
  extractClipMapKeys,
  extractNostalgiaAudioKeys,
  extractKeyAllowlist,
  extractReferencedKeys,
  hasDynamicKeyTemplate,
  manifestClipKeys,
  diffKeySets,
  evaluateFileMetrics,
  isLegacyTtsMarker,
  buildVerdict,
  buildFixtureHtml,
  manifestClipKeys as clipKeys
} from '../scripts/voice_gate.mjs';

import {
  BANNED_PHRASES,
  MODERN_TOKENS,
  findBannedPhrases,
  findModernTokens,
  exclamationViolations,
  emDashPairs,
  openingWord,
  syllableCount,
  rhythmViolations,
  checkTrack,
  buildVerdict as buildCopyVerdict,
  normalizeLine
} from '../scripts/humanize_check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Voice gate: key extraction
// ---------------------------------------------------------------------------

test('voice: extracts a literal assets/voice path', () => {
  const keys = extractVoicePathKeys(`<audio src="./assets/voice/welcome.mp3"></audio>`);
  assert.deepEqual([...keys], ['welcome']);
});

test('voice: extracts several literal paths and de-duplicates', () => {
  const html = `
    new Audio('assets/voice/mode_marbles.mp3');
    <source src="./assets/voice/box_hit.mp3">
    assets/voice/mode_marbles.mp3
  `;
  assert.deepEqual([...extractVoicePathKeys(html)].sort(), ['mode_marbles', 'box_hit'].sort());
});

test('voice: does not treat sfx or image folders as voice keys', () => {
  const html = `assets/sfx/boom.mp3 assets/img/cover.jpg ./assets/voice_human/welcome.mp3`;
  assert.deepEqual([...extractVoicePathKeys(html)], [], 'default dir is voice/ only');
  assert.deepEqual([...extractVoicePathKeys(html, 'voice_human')], ['welcome']);
});

test('voice: new Audio(...) recognises single, double and backtick quotes', () => {
  const src = `
    a = new Audio('./assets/voice/welcome.mp3');
    b = new Audio("assets/voice/box_hit.mp3");
    c = new Audio(\`assets/voice/fs_king.mp3\`);
  `;
  assert.deepEqual([...extractAudioCtorKeys(src)].sort(), ['box_hit', 'fs_king', 'welcome']);
});

test('voice: new Audio(...) with a non-voice url yields nothing', () => {
  assert.deepEqual([...extractAudioCtorKeys(`new Audio('./assets/sfx/horn.mp3')`)], []);
});

test('voice: playVoice/playClip key-only call sites are collected', () => {
  const src = `playVoice('welcome'); playClip("box_hit"); playLine('victory');`;
  assert.deepEqual([...extractPlayVoiceKeys(src)].sort(), ['box_hit', 'victory', 'welcome']);
});

test('voice: the dynamic player template is detected, and yields no false key', () => {
  const src = `activeClip = new Audio('./assets/voice/' + name + '.mp3');`;
  assert.equal(hasDynamicKeyTemplate(src), true);
  assert.equal(extractAudioCtorKeys(src).size, 0, 'no literal key exists to extract');
});

test('voice: ANNOUNCER_CLIPS values are the audio keys (left side is event)', () => {
  const html = `
    const ANNOUNCER_CLIPS = {
      'marbles:intro': 'mode_marbles',
      'jacks:drop': 'jacks_fumble',
      'hood:pueblo': 'hood_pueblo'
    };
  `;
  assert.deepEqual([...extractClipMapKeys(html)].sort(), ['hood_pueblo', 'jacks_fumble', 'mode_marbles']);
});

test('voice: a missing ANNOUNCER_CLIPS table is not an error', () => {
  assert.deepEqual([...extractClipMapKeys('const OTHER = { a: 1 };')], []);
});

test('voice: nostalgia audio_key is read from both JSON and bare-key JS form', () => {
  const json = `{"slang":[{"line":"Fresh.","audio_key":""},{"line":"Clack!","audio_key":"box_hit"}]}`;
  const js = `{ id: 'fb_sl_bk_1', line: 'Word is bond.', audio_key: 'combo_fire' }`;
  assert.deepEqual([...extractNostalgiaAudioKeys([json, js])].sort(), ['box_hit', 'combo_fire']);
});

test('voice: manifest metadata (engine/voices/count) is never counted as a clip key', () => {
  const manifest = {
    generated_at: '2026-12-22T02:34:58-0700',
    engine: 'piper',
    voices: [{ speaker: 'ash', model: 'en_US-ryan-high' }],
    count: 3,
    box_hit: { file: 'box_hit.mp3', text: 'Clean money.' },
    welcome: { file: 'welcome.mp3', text: 'Yo.' }
  };
  assert.deepEqual(manifestClipKeys(manifest).sort(), ['box_hit', 'welcome']);
  assert.deepEqual(clipKeys(null), []);
});

test('voice: a V O I C E _ K E Y S allowlist declares keys that must resolve', () => {
  const js = `
    var OTHER = { not_a_key: 1 };
    var VOICE_KEYS = {
      box_hit: 1, welcome: 1,
      fs_king: true
    };
  `;
  assert.deepEqual([...extractKeyAllowlist(js)].sort(), ['box_hit', 'fs_king', 'welcome']);
});

test('voice: an allowlist under another name is ignored', () => {
  assert.equal(extractKeyAllowlist('var SOUND_HELPERS = { box_hit: 1 };').size, 0);
  assert.equal(extractKeyAllowlist('').size, 0);
});

test('voice: extractReferencedKeys unions every pattern in one blob', () => {
  const html = `
    <audio src="assets/voice/a.mp3"></audio>
    new Audio('./assets/voice/b.mp3');
    playVoice('c');
    const ANNOUNCER_CLIPS = { 'x:y': 'd' };
  `;
  assert.deepEqual([...extractReferencedKeys(html)].sort(), ['a', 'b', 'c', 'd']);
});

// ---------------------------------------------------------------------------
// Voice gate: set diffing
// ---------------------------------------------------------------------------

test('voice: diff reports a referenced key with no file', () => {
  const d = diffKeySets(['welcome', 'ghost'], ['welcome']);
  assert.deepEqual(d.missing, ['ghost']);
  assert.equal(d.referenced, 2);
  assert.equal(d.available, 1);
});

test('voice: diff reports a file nobody references as orphaned, not missing', () => {
  const d = diffKeySets(['welcome'], ['welcome', 'unused_take']);
  assert.deepEqual(d.missing, []);
  assert.deepEqual(d.orphaned, ['unused_take']);
});

test('voice: diff of identical sets is empty and sorted output is stable', () => {
  const d = diffKeySets(['b', 'a'], ['a', 'b']);
  assert.deepEqual(d.missing, []);
  assert.deepEqual(d.orphaned, []);
  const d2 = diffKeySets(['z', 'a'], []);
  assert.deepEqual(d2.missing, ['a', 'z'], 'missing list is sorted for readable reports');
});

// ---------------------------------------------------------------------------
// Voice gate: per-file decisions
// ---------------------------------------------------------------------------

const goodMetrics = (over = {}) => ({
  codec: 'mp3',
  sampleRate: 44100,
  channels: 1,
  bitRate: 112000,
  duration: 6.2,
  meanVolumeDb: -18.4,
  maxVolumeDb: -1.6,
  ...over
});

test('voice: a healthy clip passes with no errors and no legacy marker', () => {
  const r = evaluateFileMetrics('welcome', goodMetrics());
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
  assert.equal(r.legacyTts, false);
});

test('voice: duration under the 1.0s floor is an error', () => {
  const r = evaluateFileMetrics('blip', goodMetrics({ duration: 0.6 }));
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].code, 'too-short');
});

test('voice: duration over the 13.0s ceiling is an error', () => {
  const r = evaluateFileMetrics('lecture', goodMetrics({ duration: 14.2 }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'too-long'));
});

test('voice: durations exactly on the bounds are accepted', () => {
  assert.equal(evaluateFileMetrics('min', goodMetrics({ duration: LIMITS.minDurationSec })).ok, true);
  assert.equal(evaluateFileMetrics('max', goodMetrics({ duration: LIMITS.maxDurationSec })).ok, true);
});

test('voice: a digitally silent file is an error (mean_volume < -45dB)', () => {
  const r = evaluateFileMetrics('zzz_silent', goodMetrics({ meanVolumeDb: -91, maxVolumeDb: -91 }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'silent'));
});

test('voice: a hot/clipped file is an error (max_volume > -0.2dB)', () => {
  const r = evaluateFileMetrics('hot', goodMetrics({ maxVolumeDb: -0.05 }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.code === 'clipped'));
  assert.equal(evaluateFileMetrics('edge', goodMetrics({ maxVolumeDb: -0.2 })).ok, true, 'exactly -0.2 is allowed');
});

test('voice: an unprobeable file is an error, not a pass', () => {
  const r = evaluateFileMetrics('dead', null);
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].code, 'unprobeable');
});

test('voice: the legacy TTS triple (mono 24k 128k) is a warning, never an error', () => {
  const legacy = goodMetrics({ sampleRate: 24000, channels: 1, bitRate: 128000 });
  const r = evaluateFileMetrics('mode_marbles', legacy);
  assert.equal(r.legacyTts, true);
  assert.equal(r.ok, true, 'provenance warning must not fail the gate');
  assert.ok(r.warnings.some((w) => w.code === 'legacy-tts-marker'));
});

test('voice: isLegacyTtsMarker needs all three values to match', () => {
  assert.equal(isLegacyTtsMarker({ sampleRate: 24000, channels: 1, bitRate: 128000 }), true);
  assert.equal(isLegacyTtsMarker({ sampleRate: 24000, channels: 2, bitRate: 128000 }), false);
  assert.equal(isLegacyTtsMarker({ sampleRate: 44100, channels: 1, bitRate: 128000 }), false);
  assert.equal(isLegacyTtsMarker({ sampleRate: 24000, channels: 1, bitRate: 96000 }), false);
  assert.equal(isLegacyTtsMarker(null), false);
});

// ---------------------------------------------------------------------------
// Voice gate: verdict shape and three-state exit codes
// ---------------------------------------------------------------------------

const okDiff = { missing: [], orphaned: [], referenced: 3, available: 3 };

test('voice: verdict PASS when every key resolves and every file is healthy', () => {
  const v = buildVerdict({
    files: [evaluateFileMetrics('a', goodMetrics()), evaluateFileMetrics('b', goodMetrics())],
    diff: okDiff,
    humanCount: 0,
    scriptLines: 0,
    probed: true
  });
  assert.equal(v.verdict, VERDICT.PASS);
  assert.equal(v.exit, EXIT.PASS);
  assert.equal(v.exit, 0);
  assert.equal(v.counts.filesProbed, 2);
  assert.deepEqual(v.missingKeys, []);
});

test('voice: verdict FAIL when a referenced key has no file', () => {
  const v = buildVerdict({
    files: [evaluateFileMetrics('a', goodMetrics())],
    diff: { missing: ['ghost'], orphaned: [], referenced: 2, available: 1 },
    probed: true
  });
  assert.equal(v.verdict, VERDICT.FAIL);
  assert.equal(v.exit, 1);
  assert.deepEqual(v.missingKeys, ['ghost']);
});

test('voice: verdict FAIL when a file probe finds silence', () => {
  const v = buildVerdict({
    files: [evaluateFileMetrics('zzz_silent', goodMetrics({ meanVolumeDb: -90 }))],
    diff: okDiff,
    probed: true
  });
  assert.equal(v.verdict, VERDICT.FAIL);
  assert.equal(v.exit, 1);
  assert.ok(v.errors.some((e) => e.code === 'silent'));
});

test('voice: verdict COULD-NOT-MEASURE (exit 2) when nothing was measurable', () => {
  const v = buildVerdict({
    files: [],
    diff: { missing: [], orphaned: [], referenced: 0, available: 0 },
    probed: true
  });
  assert.equal(v.verdict, VERDICT.COULD_NOT_MEASURE);
  assert.equal(v.exit, 2);
});

test('voice: missing ffmpeg is COULD-NOT-MEASURE, never a silent PASS', () => {
  const v = buildVerdict({
    files: [evaluateFileMetrics('a', null)],
    diff: okDiff,
    probed: true,
    blocking: ['ffprobe/ffmpeg not on PATH — cannot measure audio']
  });
  assert.equal(v.verdict, VERDICT.COULD_NOT_MEASURE);
  assert.equal(v.exit, EXIT.COULD_NOT_MEASURE);
});

test('voice: verdict JSON carries counts, a per-file table and legacy count', () => {
  const legacy = evaluateFileMetrics('mode_marbles', goodMetrics({ sampleRate: 24000, bitRate: 128000 }));
  const modern = evaluateFileMetrics('box_hit', goodMetrics());
  const v = buildVerdict({ files: [legacy, modern], diff: okDiff, humanCount: 7, scriptLines: 49, probed: true });
  assert.equal(v.counts.legacyTtsMarker, 1);
  assert.equal(v.counts.humanFiles, 7);
  assert.equal(v.counts.humanScriptLines, 49);
  assert.equal(v.files.length, 2);
  assert.deepEqual(Object.keys(v.files[0]).sort(), [
    'bitRate', 'channels', 'codec', 'durationSec', 'integratedLufs', 'key',
    'legacyTts', 'maxVolumeDb', 'meanVolumeDb', 'ok', 'sampleRate'
  ]);
  assert.equal(v.files[0].durationSec, 6.2);
});

test('voice: --strict-human promotes a declared-but-absent clip to an error', () => {
  const extra = [{ key: 'box_hit', code: 'declared-missing', message: 'voice_human lists box_hit but the file is absent' }];
  const soft = buildVerdict({ files: [evaluateFileMetrics('a', goodMetrics())], diff: okDiff, probed: true, extraWarnings: extra });
  const hard = buildVerdict({ files: [evaluateFileMetrics('a', goodMetrics())], diff: okDiff, probed: true, extraWarnings: extra, strictHuman: true });
  assert.equal(soft.verdict, VERDICT.PASS);
  assert.equal(soft.counts.fileWarnings, 1);
  assert.equal(hard.verdict, VERDICT.FAIL);
});

test('voice: the selftest fixture keeps only the clips it copies', () => {
  const html = `
    const ANNOUNCER_CLIPS = {
      'a:1': 'welcome',
      'b:2': 'ghost_key',
      'c:3': 'box_hit'
    };`;
  const fixture = buildFixtureHtml(html, ['welcome', 'box_hit']);
  const keys = [...extractClipMapKeys(fixture)].sort();
  assert.deepEqual(keys, ['box_hit', 'welcome']);
  assert.equal(hasDynamicKeyTemplate(fixture), true, 'fixture keeps the real player shape');
});

// ---------------------------------------------------------------------------
// Humanize gate: banned phrases
// ---------------------------------------------------------------------------

test('copy: "leverage" and "elevate" are banned', () => {
  const hits = findBannedPhrases('We leverage the curb and elevate every run.');
  assert.deepEqual(hits.map((h) => h.rule).sort(), ['elevate', 'leverage']);
});

test('copy: banned phrases are matched case-insensitively', () => {
  assert.ok(findBannedPhrases('SEAMLESS transition into the next block.').some((h) => h.rule === 'seamless'));
  assert.ok(findBannedPhrases('A Vibrant street scene.').some((h) => h.rule === 'vibrant'));
});

test('copy: phrase-level clichés are caught', () => {
  assert.ok(findBannedPhrases('At the end of the day, it is just chalk.').some((h) => h.rule === 'at-the-end-of-the-day'));
  assert.ok(findBannedPhrases('When it comes to stoop ball, hands win.').some((h) => h.rule === 'when-it-comes-to'));
  assert.ok(findBannedPhrases('Look no further than the stoop.').some((h) => h.rule === 'look-no-further'));
  assert.ok(findBannedPhrases("Let's dive into the rules.").some((h) => h.rule === 'dive-into'));
  assert.ok(findBannedPhrases('This is a game-changer for the block.').some((h) => h.rule === 'game-changer'));
});

test('copy: "not just X but Y" is caught', () => {
  const hits = findBannedPhrases('This is not just a game but a whole block tradition.');
  assert.ok(hits.some((h) => h.rule === 'not-just-x-but-y'));
});

test('copy: era-true lines with no tells are clean', () => {
  const clean = [
    "Yo, welcome to the block! Step up to the chalk line and show the crew what you got.",
    'Word is bond.',
    "Ooh, scatter foul! Missed the catch before the second bounce!"
  ];
  for (const line of clean) assert.deepEqual(findBannedPhrases(line), [], line);
});

test('copy: "stage" and "journey" do not fire on ordinary words like "clever"', () => {
  assert.deepEqual(findBannedPhrases('That was a clever flick off the stoop.'), []);
  assert.equal(findBannedPhrases('Every journey starts at the chalk line.').length, 1);
});

// ---------------------------------------------------------------------------
// Humanize gate: anachronisms
// ---------------------------------------------------------------------------

test('copy: "smartphone" and "app" are anachronisms', () => {
  const hits = findModernTokens('Grab your smartphone and open the app.');
  assert.deepEqual(hits.map((h) => h.rule).sort(), ['app', 'smartphone']);
});

test('copy: "app" does not match inside "happenin\'"', () => {
  assert.deepEqual(findModernTokens("What's happenin'?"), []);
});

test('copy: streaming, wifi, crypto, laptop and internet are anachronisms', () => {
  for (const s of ['We were streaming the game.', 'No wifi on this block.', 'He bought crypto.', 'Open the laptop.', 'Check the internet.']) {
    assert.ok(findModernTokens(s).length >= 1, s);
  }
});

test('copy: a deliberate era contrast is marked, not failed', () => {
  const hits = findModernTokens('Before smartphones, the whole block was our stadium!');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].eraContrast, true, 'the "before X" frame is allowed and reported as a warning');
  const bad = findModernTokens('Pull out your smartphone and film this.');
  assert.equal(bad[0].eraContrast, false);
});

test('copy: checkTrack routes era contrast to warnings and violations to failures', () => {
  const track = checkTrack(
    [
      { key: 'a', text: 'Before smartphones, the street was the stadium.' },
      { key: 'b', text: 'Open the app and post the clip.' }
    ],
    { source: 't', checkRhythm: false }
  );
  assert.equal(track.violations.length, 1);
  assert.equal(track.violations[0].rule, 'anachronism:app');
  assert.equal(track.warnings.length, 1);
  assert.equal(track.warnings[0].code, 'era-contrast');
});

// ---------------------------------------------------------------------------
// Humanize gate: punctuation tells
// ---------------------------------------------------------------------------

test('copy: adjacent exclamation marks are a chain', () => {
  assert.ok(exclamationViolations('Come on!! Step up now!!').some((v) => v.rule === 'exclaim-chain'));
});

test('copy: a single terminal exclamation per sentence is announcer register, not a chain', () => {
  assert.deepEqual(exclamationViolations('Right in the chalk box! Take your bonus turn!'), []);
});

test('copy: two em dashes in one line is a pair', () => {
  assert.equal(emDashPairs('The block — our block — was the stadium.').length, 1);
  assert.deepEqual(emDashPairs('Bed-Stuy — brownstones and tar.'), [], 'a single dash is fine');
});

// ---------------------------------------------------------------------------
// Humanize gate: rhythm
// ---------------------------------------------------------------------------

test('copy: opening word is lowercased and punctuation-stripped', () => {
  assert.equal(openingWord('"Fresh." kicks on the stoop'), 'fresh');
  assert.equal(openingWord('   ...nothing here'), null);
});

test('copy: syllable counting is stable for the lines it is used on', () => {
  assert.equal(syllableCount('Fresh.'), 1);
  assert.equal(syllableCount('Word is bond.'), 3);
  assert.equal(syllableCount('Knock those glassies clean out the chalk ring.'), 9);
});

test('copy: 3 consecutive lines with the same opening word is a rhythm violation', () => {
  const hits = rhythmViolations([
    { key: 'a', text: 'Fresh chalk on the box.' },
    { key: 'b', text: 'Fresh kicks on the stoop.' },
    { key: 'c', text: 'Fresh tar down the street.' }
  ]);
  assert.ok(hits.some((h) => h.rule === 'same-opening-word'));
});

test('copy: 2 consecutive lines with the same opening word is still fine', () => {
  const hits = rhythmViolations([
    { key: 'a', text: 'Fresh chalk on the box.' },
    { key: 'b', text: 'Fresh kicks on the stoop.' },
    { key: 'c', text: 'Somebody call the corner.' }
  ]);
  assert.equal(hits.filter((h) => h.rule === 'same-opening-word').length, 0);
});

test('copy: 3 consecutive lines with identical syllable counts is a rhythm violation', () => {
  const hits = rhythmViolations([
    { key: 'a', text: 'We ran the whole block in the heat.' },
    { key: 'b', text: 'The dark tar stuck right to my shoes.' },
    { key: 'c', text: 'The block was quiet after the rain.' }
  ]);
  assert.ok(hits.some((h) => h.rule === 'same-syllables'));
});

test('copy: short lines are exempt from the syllable-count rule', () => {
  const hits = rhythmViolations([
    { key: 'a', text: 'Fresh.' },
    { key: 'b', text: 'Def.' },
    { key: 'c', text: 'Fly.' }
  ]);
  assert.equal(hits.filter((h) => h.rule === 'same-syllables').length, 0, '2-syllable-or-less lines cannot carry rhythm');
});

// ---------------------------------------------------------------------------
// Humanize gate: verdict
// ---------------------------------------------------------------------------

test('copy: verdict PASS with no violations', () => {
  const track = checkTrack([{ key: 'a', text: 'Word is bond.' }], { source: 't' });
  const v = buildCopyVerdict({ tracks: [track] });
  assert.equal(v.verdict, 'PASS');
  assert.equal(v.exit, 0);
  assert.equal(v.counts.violations, 0);
});

test('copy: verdict FAIL and exit 1 with any violation', () => {
  const track = checkTrack([{ key: 'a', text: 'We leverage the block.' }], { source: 't' });
  const v = buildCopyVerdict({ tracks: [track] });
  assert.equal(v.verdict, 'FAIL');
  assert.equal(v.exit, 1);
  assert.equal(v.byRule.leverage, 1);
});

test('copy: verdict COULD-NOT-MEASURE (exit 2) when no text was readable', () => {
  const v = buildCopyVerdict({ tracks: [], blocking: ['assets/voice_human/script.json: unreadable'] });
  assert.equal(v.verdict, 'COULD-NOT-MEASURE');
  assert.equal(v.exit, 2);
  const empty = buildCopyVerdict({ tracks: [] });
  assert.equal(empty.verdict, 'COULD-NOT-MEASURE', 'zero lines is not evidence of clean copy');
});

test('copy: verdict JSON shape is stable', () => {
  const track = checkTrack([{ key: 'a', text: 'Word is bond.' }], { source: 't' });
  const v = buildCopyVerdict({ tracks: [track] });
  assert.deepEqual(Object.keys(v).sort(), [
    'blocking', 'byRule', 'contract', 'counts', 'exit', 'notes', 'sources', 'verdict', 'violations', 'warnings'
  ]);
  assert.deepEqual(Object.keys(v.counts).sort(), ['linesMeasured', 'tracks', 'violations', 'warnings']);
  assert.equal(v.contract, 'humanize-v1');
});

test('copy: rule tables are non-empty, unique and word-bounded', () => {
  assert.ok(BANNED_PHRASES.length >= 20);
  assert.ok(MODERN_TOKENS.length >= 10);
  const ids = [...BANNED_PHRASES, ...MODERN_TOKENS].map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'rule ids must be unique');
  for (const r of BANNED_PHRASES) assert.match(r.pattern.source, /\\b/, `${r.id} must be word-bounded`);
});

test('copy: normalizeLine collapses whitespace and straightens curly apostrophes', () => {
  assert.equal(normalizeLine("  What\u2019s   the   word?  "), "What's the word?");
});
