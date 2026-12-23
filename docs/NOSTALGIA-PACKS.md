# Nostalgia packs + anachronism gate

Ship-state: four era-authentic neighborhood packs under `data/nostalgia/`, a gate
that refuses anachronisms, and a test suite that proves the gate can go red.

```sh
node scripts/nostalgia_check.mjs              # table + json verdict   (0 PASS / 1 FAIL / 2 COULD-NOT-MEASURE)
node scripts/nostalgia_check.mjs --selftest   # plants a 1988 item in '79 + a banned token → must FAIL
node scripts/nostalgia_check.mjs --json       # verdict line only
node --test tests/nostalgia.test.mjs          # 51 unit/integration tests
```

## What ships

| file                            | role                                                       |
| ------------------------------- | ---------------------------------------------------------- |
| `data/nostalgia/brooklyn_84.json` | pack, 1984, Brooklyn NY                                  |
| `data/nostalgia/chicago_79.json`  | pack, 1979, Chicago IL                                   |
| `data/nostalgia/crenshaw_88.json` | pack, 1988, Crenshaw / South Central LA                   |
| `data/nostalgia/pueblo_86.json`   | pack, 1986, Pueblo CO                                    |
| `data/nostalgia/README.md`        | data contract, fictional-marks statement, cultural notes  |
| `scripts/nostalgia_check.mjs`     | validator (pure functions + CLI)                          |
| `tests/nostalgia.test.mjs`        | node:test suite over the pure checks + CLI exit codes     |

Content counts as validated (all four packs pass with **0 errors, 0 warnings**):

| pack        | era  | billboards | outfits | cars | marbles | tops | slang | props | homes |
| ----------- | ---- | ---------- | ------- | ---- | ------- | ---- | ----- | ----- | ----- |
| brooklyn_84 | 1984 | 9          | 7       | 7    | 9       | 7    | 18    | 9     | 5     |
| chicago_79  | 1979 | 9          | 7       | 7    | 9       | 7    | 15    | 8     | 5     |
| crenshaw_88 | 1988 | 9          | 7       | 7    | 9       | 7    | 16    | 9     | 5     |
| pueblo_86   | 1986 | 9          | 7       | 7    | 9       | 7    | 16    | 8     | 5     |
| **total**   |      | **36**     | **28**  | **28** | **36** | **28** | **65** | **34** | **20** |

Contract minimums are 8 / 6 / 6 / 8 / 6 / 12 / 6 / 4, so every pack clears every
floor with margin.

## For the agent wiring this into the game

* Packs are plain JSON with no imports — load with
  `fetch('data/nostalgia/brooklyn_84.json')`, or inline at build time. Nothing in
  the game needs the validator at runtime.
* Key names are frozen by SCHEMA CONTRACT v1 (`pack`, `city`, `era`, `palette`,
  `billboards`, `outfits`, `cars`, `collectibles.marbles`, `collectibles.tops`,
  `slang`, `props`, `homes`). The gate fails on any extra or missing key
  (`KEY_UNEXPECTED` / `ITEM_KEY_UNEXPECTED` / `KEY_MISSING`), so a consumer can
  destructure without guards.
* **`cars[]` uses `year`, everything else uses `era`.** Slang carries no date.
* Ids are unique inside a pack *and* across all four packs (`bb_`, `of_`,
  `car_`, `mb_`, `tp_`, `sl_`, `pr_`, `hm_` prefixes), so a save file can store a
  bare id.
* `prop.placement` is one of `street | stoop | wall | roof`.
* `billboard` renders at `palette`-adjacent colors; `colors[]` is ordered
  (background first, then type/trim). `tilt_deg` is the only layout hint and is
  clamped to ±20.
* Slang lines carry `audio_key`: `""` means unvoiced, anything else is a key in
  `assets/voice/manifest.json` and will play through the existing voice bus.
  The gate fails an unknown key (`AUDIO_KEY_UNKNOWN`), so no line can ship silent
  by typo.

### Voiced slang lines (reuse existing audio — nothing new was recorded)

| slang id         | line                | audio_key        |
| ---------------- | ------------------- | ---------------- |
| `sl_bk_clean`    | "Clean money!"      | `box_hit`        |
| `sl_bk_sewer`    | "Sewer homer!"      | `sewer_homer`    |
| `sl_bk_king`     | "King of the Block."| `king_crowned`   |
| `sl_bk_sweep`    | "Sweep!"            | `jacks_sweep`    |
| `sl_ch_clean`    | "Clean money!"      | `box_hit`        |
| `sl_ch_sewer`    | "Sewer homer!"      | `sewer_homer`    |
| `sl_ch_king`     | "King of the Block."| `king_crowned`   |
| `sl_cr_clean`    | "Clean money!"      | `box_hit`        |
| `sl_cr_knockout` | "Knockout!"         | `marble_knockout`|
| `sl_cr_king`     | "King of the Block."| `king_crowned`   |
| `sl_pb_clean`    | "Clean money!"      | `box_hit`        |
| `sl_pb_homer`    | "Sewer homer!"      | `sewer_homer`    |
| `sl_pb_sweep`    | "Sweep!"            | `jacks_sweep`    |

13 of 65 slang lines are voiced from the existing 49-line library; the rest are
text-only (`audio_key: ""`) until somebody records them.

## What the gate enforces

1. `ERA_FUTURE` — every `era`/`year` must be `<= pack.era + 1`. A 1988 board,
   car or marble in a 1979 pack is a hard failure. The `+1` is the documented
   allowance for a model year bought just after the pack's summer.
2. `ITEM_ERA_MISSING` / `ERA_ID_MISMATCH` — no undated items, and the pack id's
   `_yy` suffix must equal `era` (catches a copy-paste pack).
3. `ID_DUPLICATE`, `ID_CROSS_PACK`, `ID_PREFIX` — ids unique within a pack and
   across packs, prefixed by category.
4. `COUNT_BELOW_MIN` — 8 billboards / 6 outfits / 6 cars / 8 marbles / 6 tops /
   12 slang / 6 props / 4 homes.
5. `COLOR_HEX`, `COLORS_EMPTY`, `PALETTE_KEY`, `PALETTE_HEX` — `#rgb`/`#rrggbb`
   only, every color-bearing item declares at least one color.
6. `BANNED_TOKEN` — modern vocabulary (`smartphone`, `cell phone`, `wifi`,
   `streaming`, `app`, `selfie`, `hybrid`, `electric car`, `ev`, `bitcoin`,
   `crypto`, `drone`, `tablet`, `laptop`, `internet`, `online`, `instagram`,
   `tiktok`, `meme`, `influencer`, `podcast`, `gender reveal`, `uber`, `tesla`,
   plus ~30 more), word-boundary matched against **every string in the pack** —
   billboard copy, outfit descriptions, slang, home details. `gravel` does not
   trip `ev`; `applied` does not trip `app`.
7. `PROFANITY` — profanity and slurs hard-fail anywhere. These are family packs.
8. `BRAND_REAL_MARK` — a billboard brand may not be a real trademark. Real
   vehicle makes/models are allowed only in `cars[]`, as factual model-year
   reference (excluded from the mark warning on purpose).
9. `OUTFIT_PARTS`, `OUTFIT_PART_MISSING`, `OUTFIT_PROVENANCE`,
   `PROP_PLACEMENT`, `TILT_RANGE`, `HOME_DETAIL_THIN`, `SLANG_MEANING_THIN`,
   `AUDIO_KEY_UNKNOWN` — per-category shape.
10. `KEY_UNEXPECTED` / `KEY_MISSING` / `ITEM_KEY_UNEXPECTED` — contract drift.

`COULD-NOT-MEASURE` (exit 2) is returned when the pack directory is missing or
empty, when a pack file is not valid JSON, or when
`assets/voice/manifest.json` is unreadable (without it, `audio_key` cannot be
checked — we say so rather than pretend).

## Selftest

`--selftest` runs the real packs as a baseline (must PASS) and then mutates
in-memory copies of `chicago_79`:

| plant                                                 | expected | must catch via   |
| ----------------------------------------------------- | -------- | ---------------- |
| 1988 billboard + 1988 car dropped into the 1979 pack   | FAIL     | `ERA_FUTURE`     |
| `smartphone` written into a slang line                | FAIL     | `BANNED_TOKEN`   |
| `nike` used as a billboard brand                      | FAIL     | `BRAND_REAL_MARK`|
| one billboard id duplicated                           | FAIL     | `ID_DUPLICATE`   |

The emitted verdict is `FAIL` and the process exits 1 **on purpose**: a gate that
cannot go red is not a gate. `selftest_ok: true` in the json means every plant
was caught and the baseline stayed green.

## Cultural care

Written with affection and specificity, not costume: double-dutch teams on
Eastern Parkway, the chess crate on the corner, the funeral-home fan in the pew,
Chicago stepping at the Sunday set and the Hawk coming off the lake, rib tips
with mild sauce, Crenshaw lowrider club show days and the paletero's bell, the
Bessemer mill gate seniority board and the August chile roast. Every outfit's
`culturally_from` names the real source of the look. No stereotypes, no dialect
mockery, no slurs — the language is dated, not caricatured.

## Honest limits

* **Era attribution is editorial, not sourced.** The gate enforces an upper
  bound (`<= era + 1`); it cannot prove a given slang word or sneaker was
  common in 1979. Where I was unsure of a date I picked a safer, older item
  (e.g. no 1985-onward Chicago house-music references in the '79 pack, no
  jibarito in Chicago — it postdates 1979).
* **No external fact-check** was run on individual facts (token fare, model
  years, parade history). Model years are within the documented production runs;
  civic references (Billiken Parade, the Hawk, South Works gate, Pueblo chile
  roast) are used as period-plausible local color.
* **Billboards are text-only data.** No art was produced; `colors[]` and
  `tilt_deg` are the only render hints, and the game's existing prop pipeline
  decides how a board is drawn.
* Only the four contracted packs exist. `REQUIRED_PACKS` in the validator names
  them, so adding a fifth pack means adding it there too.
