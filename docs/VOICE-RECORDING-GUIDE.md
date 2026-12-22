# Voice Recording Guide — Asphalt Legends

Everything here is free, uses the phone you already have, and ends with the exact files the game plays. The studio is `tools/voice-studio.html`; the script is `assets/voice_human/script.json`; the game loads `assets/voice/<key>.mp3`.

Read this once before the first session. It saves a re-record.

---

## 1. What the game expects (the contract)

- **49 keys**, one recorded line each. The key is the filename: `welcome`, `box_hit`, `mode_skully`, `brooklyn_84`, and so on.
- **Runtime path:** `index.html` builds `'./assets/voice/' + name + '.mp3'` in `speakLine()` and maps game events to keys in `ANNOUNCER_CLIPS`. There is **no `.wav` fallback** — the final file must be `.mp3`.
- **Manifest:** `assets/voice/manifest.json` is a keyed object. Each entry carries `file`, `text`, `voice`, `model`, `bytes`. The game does not fetch it at runtime; `scripts/nostalgia_check.mjs` uses its keys to validate `audio_key` references, and it is the human-readable inventory.
- **Studio sidecars:** every take exports `<key>.json` with `{key, take, seconds, peak_dbfs, approved, recorded_at}`. The game does not read these. They are the paper trail for which take was approved and when.
- **Not every key is wired.** 28 of the 49 keys are referenced directly by `index.html`; the other 21 — including `welcome`, `victory`, `intro_block`, all four `*_84`/`*_79`/`*_88`/`*_86` year lines, and several mode intros — appear only in the `VOICE_KEYS` allowlist in `assets/nostalgia.js`. That allowlist is a promise that the recordings exist, not a playback call, and it is why `scripts/voice_gate.mjs` reports **zero orphaned keys** while the audit still measured 21 lines with no direct reference. Dynamic key construction can fire some of them; trace the key with a grep before you assume silence means a missing file. Record all 49 anyway: the script is written as a whole block.

---

## 2. The room: ten minutes, zero dollars

The best room is a **closet full of clothes**. Hanging fabric eats reflections better than foam you can buy. If the closet is too small to stand in, sit on a stool with the door open and the phone on a shelf between the coats.

Second best: a bedroom with carpet, curtains, and a bed. Worst: kitchen, bathroom, stairwell, garage — hard surfaces make the phone sound like a phone.

Before you hit record:

1. **Kill the noise you can control.** HVAC off, ceiling fan off, fridge hum is usually fine but a chest freezer in the next room is not. Phone on Do Not Disturb; a vibration on a table is a take ruined.
2. **Phone at six inches.** That is roughly a hand span, or the distance from your mouth to the knuckles of a fist held sideways. Closer gets boomy and plosive; farther gets roomy and thin. Keep the same distance for every take.
3. **Speak past the mic, not into it.** Aim the phone's bottom edge at your chin, not your lips. A 15–20° off-axis angle kills most pops without a pop filter.
4. **Do not hold the phone.** Stack of books, shelf, or a cheap stand. Hand noise travels through the case. If you must hold it, rest your elbow on the table.
5. **Record room tone once per session.** Thirty seconds of silence in the same room, in Voice Memos, before the first line. You will not upload it; it tells you whether the room has a hum you stopped hearing. If the tone is louder than a refrigerator, move.
6. **Do not stop the session for a plane.** A plane is 20–40 seconds. Let it pass, breathe, redo the line from the top. Same for a garbage truck or a motorcycle. Stopping to complain costs more time than the retake.
7. **Three takes per line, then move on.** Take one is the warm-up, take two is usually the keeper, take three is the safety. More than five and the line goes stale. The studio's retake button replaces the take and increments the take number.
8. **Warn the house.** "I'm recording for twenty minutes" prevents the worst take of the day: someone opening the door to ask what you're doing.

A duvet over the head is not a booth. It is hot, it rustles, and it sounds like a duvet.

---

## 3. Who reads what

The script is written as a block with four voices, not one narrator doing accents. Cast it that way.

| Speaker | Lines | Who | Why |
|---|---:|---|---|
| `ash` | 27 | You, or the most natural storyteller in the house | The block announcer. Warm, dry, already mid-conversation. Carries the mode intros and most callouts. |
| `hype` | 10 | The loudest, happiest person available | Reactions and pay-offs: combo, king, victory, homers, wins. Genuine delight, not a sports broadcast. |
| `oldhead` | 5 | **Grandfather, grandmother, or the oldest neighbor** | `intro_block` and the four year/block lines. The voice that was actually there. Slow, low, remembering out loud. |
| `kid` | 7 | **A kid, roughly 9–14** | The rival on the chalk line, the car interruption, the taunts. Playful and unbothered, never bratty. |

### The grandfather session (20 minutes)

- Sit him in the quietest chair, phone six inches away on a stack of books, text large on the screen. The teleprompter uses a serif at up to ~2.5rem; if he reads better from paper, print the five lines in 20pt and let him read ahead.
- Ask him to **tell** the memory, not perform it. The direction notes say "you were there" because he was. If he starts narrating like a documentary, one note: "Say it like you're telling me, not the microphone."
- Five lines is enough. Do not run him through all 49. Stop while he is still enjoying it.
- If he repeats a phrase or laughs at his own memory, keep that take. The script's `intro_block` is built for exactly that.

### The kids session (10 minutes, snacks negotiated)

- One kid at a time. A second kid in the room turns every take into a competition.
- Let them hear the playback. Kids self-correct faster when they hear themselves than when you give notes.
- The lines are taunts, but the target is the game, not a sibling. If a take sounds mean, ask for "smug, not mad."
- Ten minutes max. Record the seven `kid` lines, approve the good ones with them, then stop.
- Guardian consent is required before you record a minor. See §4.

### The hype session

- Stand up. The hype lines are reactions; sitting produces a flat read.
- One breath each. If the take is longer than the line needs, it is the wrong take.
- The test: would you say it out loud if your friend just hit the shot? If not, redo it.

---

## 4. Consent and credit (do this before the first take)

The studio never uploads anything; the audio stays in the browser until you download it. Consent is still required, because the files end up in a public repo and a public game.

**Ask, plainly, and cover these four points:**

1. **What it is:** a free browser street-game called Asphalt Legends, with the voice files stored in the project's `assets/voice/` folder.
2. **Where it can appear:** the game, the project repo, and promotional clips of the game. If the repo is public, say so.
3. **What they get:** credit by the name they choose, or no name. There is no payment. Do not imply one.
4. **How to withdraw:** name a person and a way to reach them. If they withdraw, delete their `<key>.mp3` files and their manifest entries and re-record with another voice; tell them that copies already downloaded, cached, or forked cannot be recalled.

A simple release note, kept in `docs/` or with the takes:

> I, ______________________, agree that recordings of my voice made on __________ may be used in the Asphalt Legends browser game, its repository, and promotional material for the game. I understand I will be credited as ______________________ and that I can withdraw by contacting ______________________, after which the recordings will be removed from the project. Parent/guardian (if under 18): ______________________

Keep the signed note or a recorded verbal "yes, you can use this, credit me as ___" with the session. For minors, the guardian signs or says it on the recording, and the kid agrees too.

**Credit block** for the project (add it wherever the game credits live, or in this guide's appendix):

```
Voice cast — Asphalt Legends
ash ...... [name]
hype ..... [name]
oldhead .. [name]
kid ...... [name]
Recorded [month/year] in [city]. Used with permission.
```

Do not use a real person's name as a character without their consent, and do not record strangers or impersonate a known voice.

This is a practical release note, not legal advice. If the project is commercial, the repo is public, or the recordings will be used in paid marketing, have the owner review the consent language before recording.

---

## 5. Running the studio

The microphone API requires a secure context. `file://` will not work.

```bash
cd /path/to/asphalt-legends-arcade
python -m http.server 8080
# open http://localhost:8080/tools/voice-studio.html
```

On a phone, use the computer's LAN address (`http://192.168.x.x:8080/...`) — that is **not** a secure context on iOS Safari, so the mic will be blocked. For phone recording, either use a tunnel with HTTPS or record on the phone through a browser that treats the address as secure (localhost via a local server app). The reliable path is HTTPS, or a laptop with a mic.

In the studio:

- **Load the script.** It fetches `assets/voice_human/script.json` automatically. If the fetch is blocked, drag the JSON file anywhere on the page, or use **Load JSON**. With no files at all, a built-in 6-line fallback keeps the page working.
- **Status chips.** `unrecorded` → `recorded` → `approved`. Approve only after listening twice, once on phone speakers and once on headphones if you have them.
- **Filters and search.** "To do" is the session list. Search by key or by a word in the line.
- **Teleprompter.** Big line, 3-2-1 countdown, record. It stops itself at **12 seconds** and trims the silence at both edges (60 ms of lead-in is kept so a soft first consonant is not clipped). Retake replaces the take; the take number increments.
- **Playback.** Play/pause and a scrubber. Listen for the ending first — most bad takes die on the last word.
- **Persistence.** Progress is stored per line in `localStorage`, so a phone session survives a reload. The compressed source of each take is stored when it fits; if storage is full, the progress record still saves and the studio tells you to download the audio. Clearing site data or using private mode wipes it.
- **iOS Safari.** Safari records to AAC in an `.mp4` container; the studio converts every take to WAV before saving. Keep the tab in the foreground while recording. Downloads land in Files → Downloads, and iOS may refuse to auto-download a whole bundle; approving and downloading line by line is normal there.
- **MP3.** No current browser exposes a MediaRecorder `audio/mpeg` encoder, so the studio exports **WAV only** and says so in the footer. Convert to MP3 for the game (§6). If a browser ever advertises `audio/mpeg`, the studio uses it and the MP3 button appears.

### What the processing does

In-page, WebAudio only, no upload:

1. High-pass filter at **80 Hz** (removes handling rumble and HVAC rumble below the voice).
2. Gentle compression: threshold −24 dB, ratio 3:1, 4 ms attack, 250 ms release.
- Normalize toward **−16 LUFS**, with a **−1.5 dBFS peak ceiling** so the file cannot clip (and so the MP3 conversion keeps headroom under the voice gate's `max_volume` check). If the peak ceiling is reached first, the take lands quieter than −16; that is correct behavior.
- 20 ms fade in and out (no clicks at the edges).
- Export **16-bit PCM WAV**, mono, at the device's sample rate (44.1 or 48 kHz).

**The loudness number is an approximation.** It uses a K-weighting-shaped filter pair (high shelf + high-pass) and a plain RMS over the whole take, not the gated, channel-weighted integrated loudness of ITU-R BS.1770. Expect a few decibels of error on speech, and do not use it as a broadcast compliance measurement. It is there to make 49 takes sit at a similar level. Trust your ears for the final call; the game mixes the voice over music and effects anyway.

---

## 6. Dropping the files into the game

Do this on the computer, not the phone.

### Step 0 — back up the current audio

```bash
cd /path/to/asphalt-legends-arcade
cp -r assets/voice assets/voice.backup-$(date +%Y%m%d)
```

### Step 1 — export from the studio

Record, approve, then **Download all**. You get, in your Downloads folder:

```
welcome.wav   welcome.json
box_hit.wav   box_hit.json
...
manifest.json
```

This bundle's `manifest.json` describes the WAV files, including a SHA-256 of each WAV. After the MP3 conversion those hashes no longer describe the game files; that is expected. `assets/voice/manifest.json` tracks the MP3 sizes, and `scripts/voice_gate.mjs` measures the MP3s directly.

Sequential downloads need a moment between files; Chrome may ask "Allow multiple downloads?" — allow it. On iOS, save each take individually.

### Step 2 — convert every WAV to the exact MP3 name

The game only plays `.mp3`. Any converter works; ffmpeg is the reliable one:

```bash
mkdir -p assets/voice
for f in "$HOME/Downloads/voice-takes"/*.wav; do
  key=$(basename "$f" .wav)
  ffmpeg -y -hide_banner -loglevel error \
    -i "$f" -ac 1 -ar 44100 -codec:a libmp3lame -b:a 128k \
    "assets/voice/$key.mp3"
done
```

Adjust the input folder to wherever the browser saved the WAVs. Check one file:

```bash
ffprobe -hide_banner -show_entries stream=codec_name,channels,sample_rate,bit_rate assets/voice/welcome.mp3
# Audio: mp3, 44100 Hz, mono, 128 kb/s
```

If ffmpeg is not installed: `winget install Gyan.FFmpeg` on Windows, `brew install ffmpeg` on macOS, or import the WAVs into Audacity and export as MP3, mono, 128 kbps, with the filename exactly `<key>.mp3`.

### Step 3 — update `assets/voice/manifest.json`

Every entry needs the real `bytes` count and the recorded text/speaker, or the inventory drifts from the files. From the repo root:

```bash
python - <<'PY'
import json, pathlib

root = pathlib.Path("assets/voice")
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
script = json.loads(pathlib.Path("assets/voice_human/script.json").read_text(encoding="utf-8"))
lines = {row["key"]: row for row in script}

changed = 0
for key, entry in manifest.items():
    mp3 = root / f"{key}.mp3"
    if not mp3.exists():
        continue
    entry["file"] = f"assets/voice/{key}.mp3"
    entry["bytes"] = mp3.stat().st_size
    if key in lines:
        entry["text"] = lines[key]["text"]
        entry["voice"] = lines[key]["speaker"]
        entry["model"] = "human"
    changed += 1

(root / "manifest.json").write_text(
    json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
    encoding="utf-8",
)
print(f"updated {changed} entries")
PY
```

This keeps the existing keyed shape. Do not rename keys; the filenames and the manifest keys are the contract.

### Step 4 — beat the service worker cache

`sw.js` caches every GET it sees, including MP3s, under `CACHE_NAME = 'asphalt-legends-v6-heritage'`. If you replace the files and the old voice still plays, the cache is serving the old audio. Either:

- bump the cache name in `sw.js` (`v6` → `v7`) and reload twice, or
- DevTools → Application → Storage → Clear site data, or
- test in a private window.

This is the single most common "the new take didn't work" cause.

### Step 5 — verify

```bash
node scripts/voice_gate.mjs          # every referenced key exists, decodes, makes sound, <13s, < -0.2 dB
node scripts/humanize_check.mjs      # the words still sound like 1979–88, not 2026 marketing
node scripts/nostalgia_check.mjs     # manifest keys / era data still consistent
node tests/gate.mjs                  # engine boots, no console errors, no 390px overflow
python -m http.server 8080           # then listen in a browser
```

`scripts/voice_gate.mjs --no-probe` is the fast key-set diff; the full run uses ffmpeg/ffprobe and is the one that measures loudness and clipping. `node scripts/run_all_gates.mjs --browser` runs the whole suite (unit tests, checkers, browser gate) in one command. See `docs/VOICE-BIBLE.md` for the performance intent and `docs/VOICE-QA.md` for what the two voice gates assert.

In the game, open each mode and trigger one callout per mode. The gates measure files, not performances; your ears are the performance test. Pay attention to the four block-year lines and `welcome`: they are among the 21 keys with no direct reference in `index.html`, so if they are silent, check the wiring before blaming the take.

### Step 6 — commit what belongs in the repo

Commit the `.mp3` files and `manifest.json`. Do **not** commit the raw `.wav` takes or the browser's `manifest.json` bundle unless you want the repo to carry the extra weight — keep those in a session folder or an external drive. If you keep the sidecars, put them under a single documented folder, not next to the game files.

### Rollback

```bash
rm -rf assets/voice
mv assets/voice.backup-YYYYMMDD assets/voice
```

---

## 7. Session checklist

- [ ] Closet or soft room, door closed, HVAC off, phone on Do Not Disturb.
- [ ] Phone on a stack of books, six inches away, slightly off-axis.
- [ ] 30 seconds of room tone recorded in Voice Memos.
- [ ] Script loaded in the studio; "To do" filter on.
- [ ] Three takes per line, approve only the one that wears well.
- [ ] Download all (or each take) before closing the tab.
- [ ] Consent notes signed, credit names collected.
- [ ] MP3s converted, manifest bytes updated, cache cleared, game listened to.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| "Can't reach the microphone" | Page served from `file://` or plain HTTP on a phone | Serve from `http://localhost` on the computer, or use HTTPS |
| Permission blocked on iPhone | Safari site settings | Address bar `aA` → Website Settings → Microphone → Allow; Settings → Safari → Microphone |
| Record button does nothing | Mic busy in another app / call | Close the other app, reload, try again |
| Take is silent or 0.1s | Muted mic, wrong input, click instead of speech | Check input in the OS, speak after GO, retake |
| MP3 button missing | Browser has no `audio/mpeg` MediaRecorder encoder | Expected; convert the WAV with ffmpeg |
| New voice not heard in game | Service worker cache, or key not wired | Bump `CACHE_NAME`, clear site data; check `ANNOUNCER_CLIPS` |
| Files named `welcome (1).wav` | Browser duplicate download naming | Rename to exactly `<key>.wav` before converting |
| Progress gone after reload | Private mode / storage cleared / quota | Download takes before closing; use a normal tab |
| Take sounds thin or roomy | Phone too far / hard room | Six inches, closet, retake |
| Take distorts | Peak ceiling should prevent it; source may be clipping at the mic | Move back an inch, lower your voice, retake |

---

## 9. Why the direction notes matter

Every line card has a **Director's notes** panel: what the line is for, how to read it, and the two failure modes — **overacting** and **reading it like a commercial**. The script's own note is shown underneath. Read the panel once before the countdown, then look only at the line while recording. The panel is there to stop the two takes you will otherwise make: the radio-announcer take and the toy-ad take.

The block does not need 49 perfect performances. It needs four people who sound like they live there.
