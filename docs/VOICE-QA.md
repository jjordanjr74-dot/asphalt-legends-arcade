# Voice + copy QA — Street Classics: Street Arcade

Two gates guard the announcer: one for the audio files, one for the words in them.

| Gate | Script | Question it answers |
|---|---|---|
| Voice | `scripts/voice_gate.mjs` | Does every key the game can ask for exist, decode, and actually make sound? |
| Copy | `scripts/humanize_check.mjs` | Do the spoken lines sound like 1979–88 street talk instead of 2026 marketing? |

Both follow the repo convention: human table on stdout, **one JSON verdict as the
last stdout line**, and the same three-state exit codes as `tests/gate.mjs`.

```
0  PASS                we measured, and it holds
1  FAIL                we measured, and it is broken
2  COULD-NOT-MEASURE   we could not obtain a measurement (no ffmpeg, no sources)
```

Exit 2 is never treated as success. A gate that cannot see is not a gate that passed.

---

## 1. `scripts/voice_gate.mjs`

```bash
node scripts/voice_gate.mjs               # full run: keys + probe every clip
node scripts/voice_gate.mjs --json        # verdict only
node scripts/voice_gate.mjs --no-probe    # key-set diff only, no ffmpeg, fast
node scripts/voice_gate.mjs --strict-human# promote "manifest lists it, file missing" to FAIL
node scripts/voice_gate.mjs --selftest    # prove the gate can go red
```

### What it proves

1. **Referenced keys are collected from every place a key can live.**
   - literal URLs: `assets/voice/<key>.mp3`, `assets/voice_human/<key>.mp3`
   - `new Audio('…')` call sites
   - `playVoice('…')` / `playClip('…')` key-only call sites
   - values (not event names) of the `ANNOUNCER_CLIPS` table in `index.html`
   - `audio_key` in `data/nostalgia/*.json` (empty string = "no clip", skipped)
   - the `VOICE_KEYS` allowlist in `assets/nostalgia.js` — the pack believes those
     recordings exist, so a stale entry there is a broken promise, not a warning
   - every key in `assets/voice/manifest.json` and `assets/voice_human/manifest.json`
     (manifest metadata — `engine`, `voices`, `count`, `generated_at` — is ignored)
2. **The diff is closed.** Any referenced key with no file on disk fails the gate.
   Keys on disk that nothing references are reported as *orphaned* (a warning —
   a recorded take that no event fires — not a failure).
3. **Every file is measured with ffprobe + ffmpeg**, not assumed healthy:
   - codec / sample rate / channels / bitrate / duration
   - integrated loudness (EBU R128, via `loudnorm print_format=json` → `input_i`)
   - mean and max sample volume via `volumedetect`
   - **fail** if duration < 1.0 s or > 13.0 s (an announcer line, not a drop or a lecture)
   - **fail** if `mean_volume < -45 dB` (digitally silent — exists, but nobody hears it)
   - **fail** if `max_volume > -0.2 dB` (clipped / hot)
   - **fail** if the file has no decodable audio stream at all
4. **The legacy TTS fingerprint is reported, not failed.** Mono, 24 000 Hz,
   128 kbps *exactly* is the old `gpt-4o-mini-tts` pipeline signature. It is a
   provenance marker (how the line was made), not a defect, so it lands in
   `warnings[]` with a count and a per-file flag — the gate never fails a build
   over the pipeline a file came from.

### What it cannot prove

- **Whether a human would call it natural.** Loudness and peak are physics;
  "that take sounds like a drive-thru speaker" is judgement. This gate cannot hear.
- **Accent authenticity.** Nothing here can tell Bed-Stuy from Burbank. Piper
  `en_US-*` voices are not native speakers of any of these four neighbourhoods.
- **Whether the line matches the event.** A correct file with the wrong sentence
  passes. Pair it with `scripts/humanize_check.mjs` and the manifest `text`.
- **Emotional delivery** — timing, breath, whether "Ooh" lands. That is a listening pass.
- **Mix balance against music/SFX** at runtime; only per-file levels are measured.

### Reading the output

```
referenced keys 49   available 49   missing 0   orphaned 0
files on disk 49   probed 49   errors 0   warnings 0
human pack 49/49 (100%) on disk, 49 declared   legacy-TTS marker 0/49 of the shipping files
legacy corpus audit: 49 files, 49 carry the mono-24k-128k TTS fingerprint, 0 do not
```

- `missing` must be 0 — that is the hard contract.
- `orphaned` are clips on disk that no event or allowlist names. Expected to be
  non-zero in a partial build (mode intros, `welcome`, `victory` … are drops, not
  dead weight); it reached 0 here once `assets/nostalgia.js`'s `VOICE_KEYS`
  allowlist was counted as a reference source.
- `legacy-TTS marker N/M of the shipping files` counts the files the game would
  actually play (human recording wins when both exist). It falls to 0 once the
  human pack is complete.
- `legacy corpus audit` is a separate ffprobe sweep of `assets/voice/` alone —
  it exists so the old pipeline stays visible even when every key has been
  re-recorded. It read **49 of 49 legacy clips as mono 24 000 Hz 128 kbps**.

### `--selftest` (the gate must be able to fail)

Builds a fixture root from the **real** `ANNOUNCER_CLIPS` table and `playClip`
player shape, then plants two faults one at a time and requires **FAIL (exit 1)**
for each, plus a **clean control that must PASS** (a gate that is always red
proves nothing):

1. a reference to `zzz_ghost_probe` with no file → must be reported in `missingKeys`
2. a synthesized 3 s `anullsrc` clip, referenced, 24 kHz mono → must be reported
   as `code: "silent"`

Both fixture roots are removed at the end (`sourceClean: true`).

### Running it next to the renderer

`assets/voice_human/render.py` writes clips one at a time. A gate run that lands
mid-write can ffprobe a half-written MP3 and report it as `unprobeable` (a FAIL).
Run the gate when the renderer is idle; if you see exactly one `unprobeable`
error on a key that is currently being produced, re-run before believing it.

---

## 2. `scripts/humanize_check.mjs`

```bash
node scripts/humanize_check.mjs             # gate the real copy
node scripts/humanize_check.mjs --json
node scripts/humanize_check.mjs --selftest  # 5 planted violations, must FAIL
```

Inputs, in priority order:

1. `assets/voice_human/script.json` (the human pack's ordered spoken script) — rhythm runs over its line order
2. else `assets/voice/manifest.json` texts (legacy fallback; the verdict names the source)
3. plus every `slang[].line` in `data/nostalgia/*.json` — these are a glossary, so no rhythm check

### Rules

| Class | Examples | Verdict effect |
|---|---|---|
| AI-speak (Wikipedia "signs of AI writing" + marketing tells) | leverage, elevate, unleash, seamless, vibrant, journey, testament, tapestry, delve, "the … landscape", "at the end of the day", "when it comes to", "look no further", "dive into", "let's dive in", "game-changer", "not just X but Y", "it's not just a X, it's Y", "in today's … world", "unlock potential", "push the boundaries", boasts, "stands as a", utmost, pivotal, bustling, nestled, meticulous, underscores, "in conclusion", "Overall," | **violation** |
| Anachronism | smartphone, wifi, app, streaming, selfie, podcast, crypto/bitcoin, EV/Tesla, drone, laptop, internet/online/website, email/texting, Instagram/TikTok/social media/viral, GPS, Uber/Lyft, VR/metaverse, startup, influencer, reboot/remaster | **violation** |
| Era contrast | a modern word used to name the thing that came *later* — "**Before smartphones**, the whole block was our stadium" | **warning** (`era-contrast`) |
| Exclamation chain | `!!` anywhere, two `!` inside one sentence, or 4+ in a line | **violation** |
| Em-dash pair | 2+ em dashes in one line | **violation** |
| Flat rhythm | 3+ consecutive lines opening on the same word, or 3+ consecutive lines with identical syllable counts | **violation** |

Deliberate exclusions, so the gate does not cry wolf:

- **A single `!` ending each sentence is announcer register, not AI-speak.** The
  legacy manifest has 35 such lines; flagging them would make the gate useless.
  Only *chains* fail. (The human `script.json` happens to use none at all.)
- **"Before X" framing is allowed** for modern tokens and reported as a warning:
  the whole point of a nostalgia pack is naming what is gone.
- **Syllable-count rhythm needs ≥ 3 syllables per line** — "Fresh. / Def. / Fly."
  is a legitimate staccato, not a metronome.
- Word-boundary matching everywhere: `app` must not fire on `happenin'`, `EV` must
  not fire on `every`.

### What it cannot prove

- **Whether a line is actually funny, warm, or true to the block.** It checks for
  tells, not talent. A line can pass clean and still be flat.
- **Era accuracy of *content*** — that a brand, price, or slang term really
  belongs to 1984. `scripts/nostalgia_check.mjs` owns that contract; this gate
  only owns tokens and rhetoric.
- **Register match to speaker** (`ash` vs `oldhead` vs `kid`) — no voice model here.
- **Syllables beyond a heuristic.** The counter is vowel-group based, ±1; it is
  tuned to catch a metronome, not to grade prosody.

### `--selftest`

Plants five violations in one ordered track and requires `FAIL` / exit 1:
banned phrase (`leverage`/`elevate`), modern token (`smartphone`/`app`),
exclamation chain (`Come on!!`), same-opening-word run (3× `Fresh`), and an
identical-syllable run (3× 8 syllables). It reports `planted 5, caught 5`.

---

## 3. Regenerating one line with Piper

The human pack is rendered by `assets/voice_human/render.py`. To redo **one**
clip with the same voice and processing chain the pack uses — here `box_hit` in
`ash`'s voice (`en_US-ryan-high`) — run this as a single line (bash/git-bash):

```bash
echo 'Clean money. Right in the box.' | "C:/Users/marti/AppData/Local/Programs/Python/Python312/Scripts/piper.exe" --model "C:/Users/marti/AppData/Local/hermes/cache/scratch/piper_voices/en_US-ryan-high.onnx" --length_scale 1.03 --noise_scale 0.667 --noise_w 0.85 --sentence_silence 0.12 --output_file "C:/Users/marti/AppData/Local/hermes/cache/scratch/box_hit.raw.wav" && ffmpeg -hide_banner -v error -y -i "C:/Users/marti/AppData/Local/hermes/cache/scratch/box_hit.raw.wav" -af "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.10,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse,highpass=f=75,acompressor=threshold=-20dB:ratio=3:attack=6:release=150,loudnorm=I=-16:TP=-1.7:LRA=7,alimiter=limit=0.82:level=disabled,aresample=44100" -ac 1 -ar 44100 "C:/Users/marti/AppData/Local/hermes/cache/scratch/box_hit.wav" && ffmpeg -hide_banner -v error -y -i "C:/Users/marti/AppData/Local/hermes/cache/scratch/box_hit.wav" -c:a libmp3lame -b:a 112k -ac 1 -ar 44100 assets/voice_human/box_hit.mp3
```

Verified output for the line above: `44100 Hz, 1 ch, 112 kbps, 2.07 s`.

Voice / prosody per speaker (from `render.py`):

| speaker | model | length_scale | noise_scale | noise_w | pitch |
|---|---|---|---|---|---|
| ash | `en_US-ryan-high.onnx` | 1.03 | 0.667 | 0.85 | 1.00 |
| hype | `en_US-amy-medium.onnx` | 0.92 | 0.700 | 0.85 | 1.00 |
| oldhead | `en_US-joe-medium.onnx` | 1.14 | 0.667 | 0.90 | 1.00 |
| kid | `en_US-amy-medium.onnx` | 0.95 | 0.720 | 0.85 | 1.15 (via `asetrate`+`atempo`) |

After any re-render, update that key's entry in `assets/voice_human/manifest.json`
(`duration_s`, `lufs`, `true_peak_dbtp`, `sha256`) and re-run both gates:

```bash
node scripts/voice_gate.mjs && node scripts/humanize_check.mjs
```

---

## 4. Tests

```bash
cd tests && node --test voice.test.mjs
```

60 `node:test` cases over the pure logic in both scripts — key extraction from
sample markup, the `VOICE_KEYS` allowlist, set diffing, duration/loudness/peak
decisions, the legacy-marker trio, verdict shape and three-state exits, banned
phrases, anachronisms, era-contrast routing, exclamation and em-dash tells,
opening-word and syllable-count rhythm. No shelling out: the gates measure, the
tests pin the decisions the gates make about what they measured.
