# Nostalgia packs — data contract v1

Four era-authentic neighborhood packs for the street minigames:

| pack          | city                         | era  |
| ------------- | ---------------------------- | ---- |
| `brooklyn_84` | Brooklyn, New York           | 1984 |
| `chicago_79`  | Chicago, Illinois            | 1979 |
| `crenshaw_88` | Crenshaw / South Central, LA | 1988 |
| `pueblo_86`   | Pueblo, Colorado             | 1986 |

Each file is a single JSON object matching **SCHEMA CONTRACT v1**. Key names are
fixed — game code reads them directly. Do not rename, do not nest differently.

```
pack, city, era
palette      { asphalt, sky, accent }          all #hex
billboards[] { id bb_*, text, brand, era, colors[], tilt_deg }
outfits[]    { id of_*, name, desc, era, parts{top,bottom,shoes,accessory}, culturally_from }
cars[]       { id car_*, name, year, make, model, colors[], fact }     ← year, not era
collectibles { marbles[] { id mb_*, name, style, era }
               tops[]    { id tp_*, name, material, era } }
slang[]      { id sl_*, line, meaning, audio_key }                     ← "" when unvoiced
props[]      { id pr_*, name, era, placement: street|stoop|wall|roof }
homes[]      { id hm_*, style, era, detail }
```

`slang[].audio_key` is either `""` or a key that exists in
`assets/voice/manifest.json`. The gate fails on an unknown key, so a line can
never point at audio that was never recorded.

## Brand marks are fictional

**Every brand, station call sign, ballroom, savings bank, tire shop and
restaurant in these packs is invented.** They are period-styled inventions meant
to *evoke* the era — a cola, a malt liquor, a sneaker, a cassette deck, a
laundromat — not real companies, and nothing here implies endorsement,
sponsorship or affiliation with any existing business. Real vehicle makes and
models appear only in `cars[]`, as factual model-year reference to the cars
people actually drove; no manufacturer is presented as a sponsor.

## The authenticity rules the gate enforces

1. **No anachronisms.** Every item's `era` (or `year`, for cars) must be
   `<= pack.era + 1`. A 1988 board cannot hang in a 1979 pack. The `+1` allows
   for a car or a style bought new in the model year just after the pack's
   summer.
2. **Ids are unique** inside a pack and across all four packs, so a save file
   can reference one id without ambiguity.
3. **Colors are `#hex`** (3 or 6 digits) and every item that shows color declares
   at least one.
4. **No modern vocabulary.** Banned tokens include `smartphone`, `cell phone`,
   `wifi`, `streaming`, `app`, `selfie`, `hybrid`, `electric car`, `EV`,
   `bitcoin`, `crypto`, `drone`, `tablet`, `laptop`, `internet`, `online`,
   `instagram`, `tiktok`, `meme`, `influencer`, `podcast`, `gender reveal`,
   `uber`, `tesla` and about twenty more. Matched on word boundaries.
5. **No profanity, no slurs** anywhere in a pack. These are family packs.
6. **No real trademark as a billboard brand.** Use the fictional marks.
7. **Structure.** Counts, id prefixes (`bb_`, `of_`, `car_`, `mb_`, `tp_`,
   `sl_`, `pr_`, `hm_`), prop placements, outfit part slots, and slang
   `audio_key` resolution against the voice manifest.

## Cultural care

These are working-class Black and Latino neighborhood packs. They are written
with affection and specificity — block parties and double dutch, guys on the
corner playing chess, the ice-cream truck, Dominican and Puerto Rican block
sound, Chicago stepping, West Coast lowrider culture, the Pueblo mill shift
change. Specificity is the point: `culturally_from` on every outfit names the
real source of the look. No stereotypes, no minstrel imagery, no slurs, and no
fake dialect — the language is dated, not mocked.

## Running the gate

```sh
node scripts/nostalgia_check.mjs              # table + json verdict, exit 0/1/2
node scripts/nostalgia_check.mjs --selftest   # plants anachronisms, must go red
node --test tests/nostalgia.test.mjs          # unit tests over the pure checks
```

Exit codes: `0` PASS, `1` FAIL, `2` COULD-NOT-MEASURE (no packs, unreadable
JSON, missing voice manifest).
