# The Voice Bible — Asphalt Legends: Street Arcade

How the announcer sounds, who says what, and how to replace any line without touching the game.

**Honest note first.** Everything in `assets/voice_human/` right now is machine speech. Piper is a
placeholder, not the finish line. The final takes are supposed to come from real people: the
owner's family, recorded in the in-repo studio at `tools/voice-studio.html`. The pack exists so the
game stops sounding like a call-center IVR today, and so the real recordings have somewhere to land
tomorrow with the same 49 filenames.

---

## 1. Casting sheet

Four characters. Nobody is a "voiceover artist" reading a script; everybody is a person on the block
who happens to be loud enough to be heard over traffic.

| Speaker | Piper model | Lines | Who they are | Why them |
|---|---|---|---|---|
| `ash` — the block announcer | `en_US-ryan-high` (length_scale 1.03) | 27 | A man in his mid-30s sitting on a folding chair, calling the game for the kids because nobody else will. Warm, dry, a little tired. | He is the spine of the pack: every rules line, every box call, every hood intro. He should sound like he has said "don't leave it short" four hundred times and still means it. |
| `hype` — the hype woman | `en_US-amy-medium` (length_scale 0.92) | 10 | Mid-20s, hands on hips, talks over the game, laughs at her own calls. | She owns the big moments: combo, king, homers, victory. If Ash calls the play, she reacts to it. |
| `oldhead` — the narrator | `en_US-joe-medium` (length_scale 1.14) | 5 | An older man who was actually there. Slow, gravelly, unhurried. | Only the history beats: `intro_block`, `brooklyn_84`, `chicago_79`, `crenshaw_88`, `pueblo_86`. He is the memory of the block, not the referee. |
| `kid` — the rival | `en_US-amy-medium`, pitch +15 % (length_scale 0.95) | 7 | A 12-year-old who owns the chalk line and knows it. | Trash talk, fouls, and the "Car!" call. Kids are the ones who actually policed these games; the adult announcer should never be the one gloating. |

Line counts: 27 + 10 + 5 + 7 = 49, matching the key list exactly.

**Pitch-shift note.** There is no kid model in Piper, so the kid is the hype woman's voice resampled
up 15 % (`asetrate`, then `atempo` back to length, so formants rise but pace survives). It reads as
a kid on a phone speaker, which is roughly how a kid sounds from across the street.

**Where each character speaks**

- `ash` — `welcome`, all ten mode intros (`mode_*`, `skully_mode` … `jacks_mode`), box calls
  (`box_hit`, `double_hit`, `stoop_single/double/triple`), rules beats (`skully_hit`,
  `skully_killer`, `skully_skull`, `marbles_knock`, `marble_knockout`, `jacks_sweep`,
  `hydrant_splash`), hood select (`hood_brooklyn/chicago/la/pueblo`).
- `hype` — `combo_fire`, `king_crowned`, `fs_king`, `fs_ace`, `sewer_homer`, `stoop_homer`,
  `victory`, `skully_win`, `marbles_clear`, `jacks_win`.
- `oldhead` — `intro_block`, `brooklyn_84`, `chicago_79`, `crenshaw_88`, `pueblo_86`.
- `kid` — `car_on_block`, `rival_turn`, `skully_bump`, `fs_out`, `marbles_miss`, `jacks_fumble`,
  `stoop_out`.

---

## 2. Delivery rules

**Pace.** Event calls are 2 to 4 seconds; rules lines 5 to 9. Target 2.6 to 3.2 words per second for
Ash, 3.4 to 3.8 for the hype voice, 2.2 to 2.5 for the old head, 3.3 for the kid. If a line runs
past 11 seconds it is a script problem, not a speed problem — cut words.

**Breath and punctuation.** Periods are full stops, not commas. Commas are half-beats only. Never
let a sentence end on a rise unless it is a real question (none of these are). One breath per line
maximum; if the read needs two, the line is too long.

**No radio voice.** No smile-through-the-words, no up-talk, no "and now, the moment you've been
waiting for". The announcer is not selling anything. Flat is allowed. Bored is allowed, especially
on rules lines that have been said a hundred times.

**No written-prose rhythm.** No triads, no em dashes, no colon-then-list. Two details and a verdict
beats three balanced clauses. Read `brooklyn_84` as an example: two images, then the sentence that
lands ("Every kid out till the lights come on").

**Imperfections are the point.** `stoop_triple` stutters on "three, three bags" on purpose.
`car_on_block` interrupts itself mid-word when the car actually comes. Do not clean these up in the
final human takes; they are the difference between a person and a prompt.

**Contractions always.** "Chalk's", "ain't", "you're", "ball's". A contraction-free read is the
single biggest tell that a line was written, not said.

**Banned words** (checked in the script): elevate, unleash, experience, immersive, legendary,
iconic, journey, epic, vibrant. Also banned: exclamation marks stacked on a line, and any sentence
that could appear on a poster.

---

## 3. Period slang by city and year

Slang is load-bearing here. It is also the easiest thing to get wrong, so keep it to what a kid or a
parent would actually say in that neighborhood in that year.

**Brooklyn, 1984.** *skully* (the game, also *skelly*), *wax cap / bottlecap*, *keepsie* (you keep
what you knock out), *Johnny pump* (fire hydrant), *Spaldeen* (the pink ball), *clean money* (a shot
that lands dead in the box), *mad* as an intensifier, *buggin'*, *off the wall*, *son*, *ay*.
Avoid: *deadass* (later), *son* as an insult, anything from drill vocabulary.

**Chicago, 1979.** *four square* under the *L*, *the set* (your block), *joint*, *you dig*, *gym
shoes* (never sneakers), *pop* (never soda), *let it through* (traffic call), *shorty* for a kid.
Avoid: *Chi-town* tourist talk, *goes hard*, anything post-1990.

**Crenshaw, 1988.** *the ave*, *low and slow*, *glassies* (marbles), *kick it*, *homie*,
*drop top*, *Daytons* (the wire wheels). Avoid: gang nomenclature entirely — this is a block game,
not a set. Keep it to cars, palms, and concrete.

**Pueblo, 1986.** *Bessemer* (the mill side), *the whistle*, *green chile*, *swamp cooler*,
*órale*, *que no*, *ese* between friends only. The mill shift structures the day, so time references
are shift references.

**Pronunciation for the human takes.** BESS-mer (not beh-SEE-mer). SPAL-deen. Crenshaw, flat.
PWEB-lo, two syllables. Bed-Stuy, three, no pause. Spaldeen and skully are the two words that
out a fake, so rehearse them.

---

## 4. Technical contract

- 49 files, filenames identical to the keys in `assets/voice/` (the game swaps the base path and
  needs no code change).
- 44.1 kHz mono mp3, 112 kbps CBR.
- Loudness: -16 LUFS integrated, true peak at or under -1.5 dBTP. Measured post-encode, so what the
  manifest reports is what ships.
- Leading silence trimmed to ~100 ms, trailing to ~120 ms. No dead air at the head, no clipped tail.
- Light VO chain: 75 Hz high-pass, 3:1 compression above -20 dB, 5 ms attack / 80 ms release
  limiter. Enough to sit over engine noise without pumping.
- `assets/voice_human/manifest.json` carries `generated_at`, `engine`, `voices`, `count` plus one
  entry per key: `{file, speaker, voice_model, text, duration_s, lufs, true_peak_dbtp, sha256}`.
  The four metadata fields sit beside the 49 clip keys, so any consumer should filter on entries
  that have a `file` field.

---

## 5. Regenerating one line

The renderer is in the pack, so a single line can be redone without a network call and without
touching anything else:

```bash
python assets/voice_human/render.py --only box_hit
```

It rewrites `box_hit.mp3` and refreshes that entry in `manifest.json` (add `--no-manifest` to leave
the manifest alone). To redo several at once:

```bash
python assets/voice_human/render.py --only stoop_triple skully_skull fs_out
```

Whole pack, in script order:

```bash
python assets/voice_human/render.py
```

Under the hood, one line is:

```bash
echo "Clean money. Right in the box." | \
  "C:/Users/marti/AppData/Local/Programs/Python/Python312/Scripts/piper.exe" \
  --model "C:/Users/marti/AppData/Local/hermes/cache/scratch/piper_voices/en_US-ryan-high.onnx" \
  --output_file /tmp/box_hit.raw.wav \
  --length_scale 1.03 --noise_scale 0.667 --noise_w 0.85 --sentence_silence 0.12

ffmpeg -y -i /tmp/box_hit.raw.wav -af "\
silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.10,areverse,\
silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse,\
aresample=44100" -ac 1 -ar 44100 /tmp/box_hit.clean.wav

# then the gain is iterated until ebur128 reports -16 LUFS and peak <= -1.5 dBTP:
ffmpeg -y -i /tmp/box_hit.clean.wav -af "\
highpass=f=75,acompressor=threshold=-20dB:ratio=3:attack=6:release=150,\
volume=<gain>dB,alimiter=limit=0.82:attack=5:release=80:level=disabled,aresample=44100" \
  -ac 1 -ar 44100 /tmp/box_hit.norm.wav

ffmpeg -y -i /tmp/box_hit.norm.wav -c:a libmp3lame -b:a 112k -ac 1 -ar 44100 box_hit.mp3
```

The script text lives in `assets/voice_human/script.json` (`{key, speaker, text, neighborhood, era,
direction_note}`). Edit the text there first; the renderer reads only that file. Never hand-edit
`manifest.json`, it is generated.

---

## 6. Replacing Piper with the real family

1. Open `tools/voice-studio.html`, pick the key you are replacing, and read the line from
   `script.json` (the direction note is on screen for a reason).
2. Record with the phone or mic 6 to 10 inches away, in a room with soft furniture, no fan, no
   fridge hum. One take, then one backup take.
3. Export 44.1 kHz mono, then run it through the same chain (high-pass, compression, limiter,
   -16 LUFS, -1.5 dBTP) so it matches the rest of the pack. Do not normalize by ear.
4. Save as `assets/voice_human/<key>.mp3`, overwriting the Piper take, then re-run the manifest pass
   (or update that key's `speaker` and `sha256` by hand).
5. Regenerate nothing else. Same filename means the game picks it up with zero code changes.

Keep the energy from the machine takes where it works: the dry rules reads, the stutter on
`stoop_triple`, the interruption in `car_on_block`. Those were written to be performed, not recited.
