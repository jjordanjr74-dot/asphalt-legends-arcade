# Asphalt Legends — Strategy 2026

**Nostalgia as a system, a 90-second loop, three multiplayer tiers, and arithmetic that survives a bank statement.**

Status: strategy document. Read-only with respect to code — nothing here changes the build. Every figure carries a source tag (`[S1]`…`[S18]`, ledger in Appendix A); every figure that is my own estimate is marked *(assumption)* and collected in Appendix B. No figure is quoted from memory.

Evidence base: the shipped tree (index.html — 202,191 B, 4,883 lines; `assets/systems.js` — 865 lines; `assets/arcade_3d_engine.js` — 1,525 lines; `scripts/nostalgia_check.mjs` — 1,116 lines; `assets/duel.js` — 15,271 B; 49 voice MP3s totalling 4.9 MB), the release gate `tests/gate.mjs` and its last recorded verdict, and the prior audit `docs/ASPHALT_ENHANCEMENT_AUDIT.md` [S11]–[S18]. The `scripts/` and `data/` trees were still being edited by another process while this was written; every measurement below carries a timestamp where that matters.

---

## Bottom line

- The build's only defensible differentiator is not the three.js diorama. It is that the 1979–1988 street can be **fact-checked** — and the repo already contains the gate that checks it (`scripts/nostalgia_check.mjs`: PASS, 0 errors, 4 packs, 65 slang lines). No release pipeline runs it. Wiring it is the product.
- The loop already exists in code (streak table, 3-day event window, cosmetic sink, 49 recorded callouts). Three shipped mechanics actively break it: load-time streak payout, a score-changing "mystery drop", and a $1.99 streak save sold at the exact moment of loss.
- Real-time multiplayer is not a money problem. A hibernating WebSocket Durable Object costs **13 requests per 90-second 4-player match**, which is ~100,000 matches/month inside the free tier [S8], and ~$6/month at 100,000 DAU.
- The money is a distribution problem. At 10,000 DAU this model grosses **$3,750/month** — and $3,750/month is not a business, it is a reason to keep the domain.
- The page currently claims $13,099/month at 2,500 DAU [S13]. The same inputs with a defensible conversion rate give **$624/month**. That is a 21× overstatement sitting in production HTML.

---

## 1. Thesis: nostalgia as a system, not a skin

### 1.1 The commercial case is a purchase-intent case, not a vibe

Kantar surveyed 6,512 adults across 13 markets: **60% would pay more** for a product that brings back a good memory, **68% are more likely to purchase** if it reminds them of childhood, and **71% are more confident buying** familiar past brands [S7]. Those are three different mechanisms — willingness to pay, purchase intent, and risk reduction — and all three are strongest in exactly the cohort that owns a credit card and remembers a sidewalk.

Kantar also pins the cohort: **Gen X's most-nostalgic decade is the 1980s; millennials' is the 1990s** [S7]. That single line explains both the build's current ceiling and its cheapest growth lever (§1.6).

### 1.2 Why "skin" loses

A skin is a palette swap: brownstones in sepia, a font with a slab serif, a boombox in the corner. It survives contact with a critic for about four seconds, because the critic is the one person who was there. The failure mode is always the same and always small: a 1990s word in a 1979 mouth, a car that didn't exist yet, a storefront that never stood on that corner, a leaderboard that says "Verified" over three invented names.

A **system** is different in kind: it is a constraint that can *fail*, in public, on a specific line of copy. That is what makes it defensible. Anyone can buy a sepia LUT. Almost nobody will build the table of what existed in 1979 and wire it to a test that blocks a deploy.

### 1.3 What the repo actually has today (the de facto gate)

Four layers exist. Together they are stronger than any indie build I have seen — and only one of them (the release gate) is invoked by anything.

1. **Era content packs.** `data/nostalgia/{brooklyn_84,chicago_79,crenshaw_88,pueblo_86}.json` — 16–17 KB each, eight categories per pack: billboards, outfits, cars, marbles, tops, slang, props, homes. Cross-packs totals measured this session: **36 billboards, 28 outfits, 28 cars, 36 marbles, 28 tops, 65 slang entries, 34 props, 20 homes** [S17]. Every item carries an `id` and an `era`; slang entries carry `line` + `meaning` (e.g. `sl_cr_kickin` — "We're just kickin' it." in Crenshaw '88).

2. **The nostalgia gate.** `scripts/nostalgia_check.mjs` (1,116 lines, "SCHEMA CONTRACT v1"). It enforces: the four required packs present; per-category minimums (8 billboards, 6 outfits, 6 cars, 8 marbles, 6 tops, **12 slang**, 6 props, 4 homes); id prefixes and cross-pack id uniqueness; an `ERA_FUTURE` rule that rejects any item dated after its pack's year; a **banned modern-token list** (~30 tokens: *smartphone, wifi, streaming, app, selfie, crypto, drone, laptop, internet, instagram, tiktok, meme, influencer, podcast, uber, tesla*) and a **real-trademark** rule that blocks a real brand posing as a period storefront; plus a `--selftest` that plants four faults (anachronism, banned token, real mark, duplicate id) and requires each to turn the gate red. Measured at 2026-12-22T09:30Z: **verdict PASS, 0 errors**, selftest `selftest_ok: true` [S17].

3. **Block binding table.** `HOODS` at `index.html:2108–2165` binds each block to a year, a palette triple, exactly two period vehicles with model-year comments, and one storefront sign: Brooklyn '84 (`'79 Monte Carlo`, `CHECKER CAB`, `SAL'S BODEGA & ICES`), Chicago '79 (`'77 Fleetwood`, `'79 Oldsmobile 98`, `SOUL RECORDS & GRILL`), Crenshaw '88 (`'64 Impala`, `'85 Cutlass`, `CRENSHAW DONUTS & TACOS`), Pueblo '86 (`'78 Cheyenne`, `'82 El Camino`, `BESSEMER CHILE & SODA`). Cars are 0–9 years old at each block's date, which is what a working-class street actually looked like.

The engine also models period objects rather than filtering photographs: black/white Checker beltline stripes, woodgrain Brougham trim (`assets/arcade_3d_engine.js:1079–1136`), and an attached sidewalk stoop (`:992`) [S16].

4. **The release gate.** `tests/gate.mjs` runs **9 checks** (engine active, both canvases, zero console errors, 5 tabs, mode switching, 5 screenshots, no 390 px overflow, no post-load errors) and carries a self-test that proves the gate *can go red*: last recorded run 2026-12-22T04:40:23Z, verdict PASS, 0 failures, self-test injecting a runtime error into a copy and observing FAIL [S14].

### 1.4 The gap, measured

Two gaps, both measured, and neither is about writing more checks.

**Gap 1 — the gate is not wired to anything.** `grep -c nostalgia tests/gate.mjs tests/README-gate.md` returns **0** and **0**. The nostalgia gate is untracked — `git status --short` shows `?? scripts/` and `?? data/` alongside `?? assets/duel.js`. So: it runs on the author's machine, it is not in CI, and a regression in a pack cannot block a deploy. A gate that nothing invokes is a document, not a gate. (These files were still being edited while this report was written — re-run `node scripts/nostalgia_check.mjs` before quoting the verdict.)

**Gap 2 — it validates the data, not the shipped surface.** The gate can prove that 65 slang lines are period-true. It cannot see that `index.html:1969–1990` prints **"Verified"** and **"Live"** over three hard-coded names, that the page sells a 2× score multiplier, or that the era's own voice is muted: **21 of 49 recorded clips are never referenced** by `index.html` or the engine — including all four block-year callouts `brooklyn_84`, `chicago_79`, `crenshaw_88`, `pueblo_86`, plus `welcome`, `victory`, `intro_block` and `sewer_homer` [S15; orphan scan re-run this session, 21/49]. The era voice exists as **2.10 MB of dead weight** while the copy claims the character of the block.

That is the whole strategic situation in one sentence: **the authenticity system is built, and the release process cannot see it.**

### 1.5 The test of authenticity — four checks, each of which a script can run

| # | Check | Rule | Fails on |
|---|---|---|---|
| **A1** | `era-year-lock` | Every named object, technology, price and product carries `introduced ≤ block year`. Data table: Spaldeen 1949, Checker Marathon cab (body to 1982), Monte Carlo 1979, Cutlass 1985, Impala 1964, El Camino 1982, 8-track 1965–1982, cassette Walkman 1979, NYC fire-hydrant opening (period) *(assumption: years are standard product-history facts, to be cited per row)* | A `'85 Cutlass` on the Brooklyn '84 block; a "boombox" on Chicago '79 if the model postdates it |
| **A2** | `era-prop-provenance` | Every prop, car and billboard in the era packs maps to a `source` (photo, catalogue, or municipal record) — the field does not exist yet, and the minimum counts (6 props, 8 billboards) are quantity gates, not citations | An unlisted prop — e.g. a hydrant modelled from memory |
| **A3** | `era-slang-lint` | Each voice line carries `attested` (earliest documented use) and the line fails if `attested > block year`. Banned for all four blocks: *deadass, no cap, rizz, sus, yeet, lowkey, glow up, flex.* Allowed and period-correct: *word, ill, fresh, def, buggin', son, money (as in "clean money")* | `deadass` anywhere; `flex` in 1979 (1990s) |
| **A4** | `era-place-honesty` | Every proper noun is either (a) **real and cited** — Bed-Stuy, Bronzeville, Crenshaw, Bessemer — or (b) **explicitly marked fictional** in data (`"fictional": true` on `Sal's Bodega & Ices`). No third category | A plausible-sounding invented street presented as real |

**Status today:** A1 is half-built — `ERA_FUTURE` and `ITEM_ERA_MISSING` are implemented; in the intermediate state I caught at 02:28, 65 of 67 errors were this rule firing on the 65 slang lines before their `era` fields were filled in. A2 has no `source` field anywhere in the packs, so "34 props" is a count, not a citation. A3's banned-token rule is implemented, but nothing compares a slang line's first attested use to its block year — a 1990s word that isn't on the 30-token list still passes. A4's trademark rule is implemented; place-names and the page's own claims are unchecked.

A4 is the same rule that the current leaderboard breaks in a different register: `index.html:1969–1990` heads a section **"Verified Asphalt Hall of Fame"** over rows `PopPop_Tru 1,450`, `Leo_Poojie 1,120`, `BedStuy84_Ace 980` that are hard-coded in the HTML [S11, B-04]. For a nostalgia product, "verified" and "live" are the two words that must never be decorative — the entire purchase is a claim about the past being real.

### 1.6 What to add, in priority order

1. **Wire the gate that exists** — call `scripts/nostalgia_check.mjs` from `scripts/gate.mjs`/CI, commit `data/` and `scripts/`, and copy its `--selftest` pattern. Then add the three missing rules: per-item `source` (A2), `attested` year per slang line (A3), and a claims check over the built HTML (A4). This is a day of work, not a quarter.
2. **Wire the 21 orphaned clips**, starting with the four block-year lines and `welcome`. This is the highest ratio of atmosphere-per-byte available: the files are already paid for.
3. **One 1990s block.** Four blocks at '79–'88 target Gen X childhood [S7]. Millennials — the larger cohort — are nostalgic for the 1990s [S7]. A single "Flatbush '94" or "Jersey '93" block, built to the same four checks, is the only content expansion that adds a *new audience* rather than more of the same one.

---

## 2. The loop

### 2.1 The loop as shipped, and as it should run

Line references below are to `assets/systems.js` [S12] and `index.html` [S13].

| When | Mechanic (source) | Dopamine mechanism | Measured by |
|---|---|---|---|
| **0–20 s** | Canvas-first, no gate. Skully is the default mode; one flick is the whole tutorial. Target: first scored shot ≤ 20 s [S11, G2.c] | **Immediate competence** — the first success is a physical one (a cap moving) | `first_shot` event, `ftueRate` |
| **20–90 s** | Chalk boxes 1→13, +250 per box (`index.html:3561`); announcer calls each hit; remaining-boxes counter is always visible | **Goal gradient** — the finish line is on screen and shrinking | boxes hit / boxes remaining |
| **90 s–8 min** | Five-mode carousel; each mode seeds a personal target on first run; the "All-City Pentathlon" card names the 5-of-5 completion | **Completion drive** — a defined, finite set | modes played / 5 |
| **Day 2** | Streak day 2 = +50 coins (`assets/systems.js:26`); the 3-day LiveOps window is open with a ×2 or ×3 multiplier (`systems.js:44–53, 163–187`) | **Variable ratio** — which event, and how big, is not knowable until you open it | `streak_claim`, `event_seen` |
| **Day 7** | +650 coins and +3 gems, the top streak tier (`systems.js:32`); cumulative 1,625 coins + 6 gems across 7 days; first cosmetic (600 coins) is affordable | **Endowment + social proof** — you own something, and the duel link lets you show it | day-7 claim rate, duel sends |
| **Day 30** | Era-pack completion: 5 modes × 4 blocks = 20 boards; career tiers; the local board | **Collection completion + status** | boards cleared / 20 |

The arithmetic is coherent: a perfect Skully clear is **3,250 points → 32 coins** (13 boxes × 250, at 1 coin per 100 points capped at 1,000 per run, `systems.js:55–56, 247–257`). The cheapest cosmetic is 600 coins (`systems.js:37`), so the first unlock is **≈18.8 perfect clears**, or ~60 average runs at 1,000 points *(assumption: 30 s per run)* — a **25–60 minute** pinch point, which is exactly the window the audit already set as `G2.d` [S11].

### 2.2 Three things in the code that break the loop

1. **The streak pays before you play.** `bootDom()` calls `app.claimStreak()` at load (`systems.js:757–766`). Day 1 pays 25 coins for opening a tab. The reward is decoupled from the action, so it teaches "opening pays", not "playing pays". Move the claim behind `first_shot`.
2. **The mystery drop pays score.** Every 5 hits, `+500` points and a free shield (`index.html:4778–4789`). A variable-ratio reward should change *what you look like*, never *what you scored* — the moment it pays points, it is a slot machine with a leaderboard attached.
3. **The streak is sold at the moment of loss.** When a 3+ streak dies, a modal offers a $1.99 "Streak Shield Pass" (`index.html:4807–4829`). That is loss aversion converted directly into a checkout — and because the shield restores a streak multiplier, it is also pay-to-win in a cosmetic-only build.

### 2.3 The five mechanisms, used deliberately

- **Variable ratio** — the event slate (4 events, 3-day window, 6-day cycle, deterministic from 2026-01-01, `systems.js:44–53`) and a *free, cosmetic-only* drop. Ratio schedules are the strongest simple reinforcement known; they do not require money to be ethical.
- **Near-miss** — the duel target ("BEAT 850 PTS", `index.html:4639`), box 13, and an explicit "1 box from a clean clear" line. Near-miss is the cheapest retention tool that costs nothing and lies to no one, provided the miss is real.
- **Completion drive** — 5 modes, 13 boxes, 20 boards, 250 career tiers. Finite, visible, countable.
- **Social proof** — the duel link and the local board. Social motivation is the strongest single D7 driver measured at **~24.5%** [S6], which is why §3.2 matters more than any cosmetic.
- **Loss aversion, ethically** — the streak counter stays visible and the break is announced, but repair is **earned, never bought**: one shield per 7-day streak, no purchase path.

### 2.4 What not to do (each currently shipped or one commit away)

| Don't | Why | Evidence |
|---|---|---|
| Sell streak repair at the moment of loss | Converts a game into a toll booth at the exact emotional low point; and it restores a score multiplier | `index.html:4807–4829` |
| Sell a 2× score multiplier after a free trial | Trial-then-paywall on *power*; the trial teaches the player that the game is better when paid | `index.html:4740–4776` |
| Pay score from a random drop | Blurs reward with gambling; makes the leaderboard meaningless | `index.html:4778–4789` |
| Print "Verified" / "Live" over fixtures | Kills the trust the nostalgia premium is priced on [S7] | `index.html:1969–1990` |
| Publish a revenue model on the product page | Reads as a pitch deck wearing a game's clothes | `index.html:1915–1964` |
| Gate a 90-second arcade with energy | The session is shorter than the ad you'd show to refill it | not shipped — keep it that way |
| Run ads as the primary model | A 35–55 nostalgia audience is the least ad-tolerant cohort and the most likely to pay once for quality *(assumption)* | — |

---

## 3. Multiplayer: three tiers, one of which is free forever

### 3.1 Tier 1 — pass-and-play (shipped)

Couch versus ships: "2-Player Pass & Play" mode (commit `c0476f9`, surfaced at `index.html` and flagged in the audit's legibility sweep [S11, M-08]). It costs nothing, needs no network, and is the correct default for a nostalgic adult playing with a kid on the same device. It is also the only tier that is honest with zero infrastructure.

### 3.2 Tier 2 — async ghost / challenge links (two implementations, neither wired to the other)

Production generates and parses duel links in the query string:

- **Generated** at `index.html:4639`: `?duel=1&challenger=<handle>&mode=<mode>&hood=<block>&score=<n>&streak=<n>`
- **Parsed** at `index.html:4687–4728`, with sanitisation on every field (handle stripped to `[a-zA-Z0-9_ -]`, 22 chars; mode and block allow-listed; score `parseInt`).

The score in that URL is a number a person can type. Nothing distinguishes a run from a boast.

A better implementation already exists on disk and is inert: `assets/duel.js` (15,271 B) records a run as a versioned payload carried in the **URL fragment** (`#d=<base64url>`, 700-byte cap), with a 24-tick input timeline, an FNV-1a `hash32` over mode/score/streak/timestamp, a `replay(run, onTick)` walker, and hard clamps (`MAX_SCORE 10,000,000`, `MAX_T 60000`, coordinates as permille of the play area). It is referenced **zero** times by `index.html` [S18]. The shipped link is forgeable while the tamper-evident one sits in the tree unused.

The fix is three small edits and one paragraph of honesty:

1. `<script src="assets/duel.js">`, and generate share links from its payload instead of the query string.
2. On open, re-run `replay()` and compare `hash32`; a hand-edited score fails and the UI says "this run could not be re-played", never "verified".
3. Label it a **friendly challenge**. The hash is computed in the client, so anyone can patch the JS. This is *tamper-evident, not tamper-proof*; only a server is tamper-proof, and that is §3.3.

Cost: zero. Payload: under 700 bytes. Ships in Phase 3; the real-time flag waits on it.

### 3.3 Tier 3 — real-time rooms (Cloudflare Durable Objects, free tier)

**Stated plainly: real-time is a Phase-5 item behind a flag (`?rt=1`), default off, and it stays off until Tier 2 has 30 days of duel-link data.** The free tier is generous enough that cost is not the reason to defer it; the reason is that async links deliver the social driver (24.5% of D7 [S6]) for 1/100th the complexity and none of the anti-cheat exposure.

#### Protocol sketch

```
POST /room        {mode, hood, seed}        -> {roomId, token, wsUrl}
WS  -> join       {roomId, token, handle}   -> joined {seat, players[4], t0, seed}
C->S input        {seq, aimX, aimY, power, tMs}
S->C broadcast    {seat, seq, aimX, aimY, power, tMs}      // inputs only, never positions
C->S result       {seat, score, rh}
S->C match        {winner, scores[], rh[]}                  // then close
```

Authority model: the DO validates ordering and seat identity; it does **not** simulate physics. Clients run a fixed 60 Hz deterministic sim with the shared `seed` and apply inputs at frame `round(tMs × 60/1000)`. This is what keeps the cost at "relay", not "server tick".

#### Message budget per 90-second, 4-player match

| Item | Count | Billed? |
|---|---|---|
| Client→server input messages (24 per player: aim/power per shot) | 96 | **96 ÷ 20 = 4.8 → 5 requests** [S8 footnote 2: incoming WS messages billed at 20:1] |
| HTTP/RPC: create room, 3 joins, 4 leaves, 1 result write | 8 | **8 requests** |
| Server→client broadcasts (96 × 3 peers) | 288 | **$0** — outgoing WS messages are not charged [S8] |
| Row writes (1 match row + 3 player rows) | 4 | Free tier 100,000 rows written/day [S8] |
| Duration (24 events × 4 players × ~4 ms, 128 MB) | 0.048 GB-s | Free tier 13,000 GB-s/day, hibernation API [S8] |
| **Total billed requests per match** | | **13** |

#### What the free tier actually supports

| Constraint | Free allowance [S8] | Per match | Matches/day | DAU equivalent @15% adoption × 1.5 matches *(assumption)* |
|---|---|---|---|---|
| Requests | 100,000/day | 13 | **7,692** | **~34,000** |
| Rows written | 100,000/day | 4 | 25,000 | ~111,000 |
| Duration | 13,000 GB-s/day | 0.048 GB-s | 270,833 | >1 M |
| SQL storage | 5 GB total | ~2 KB | — | ~2.5 M matches stored |

Requests bind first. At 1,000 DAU the game uses 225 matches/day — **2.9%** of the daily request budget.

#### What breaks the free tier (in order of likelihood)

1. **Chat and emotes.** Each message is billed at 20:1; a 4-player room exchanging 1 message/player/second for 90 s adds 360 messages → +18 requests/match (+138%). Rate-limit to 1 message per 5 s, or ship canned emotes only.
2. **Client-authoritative 10 Hz state sync.** Sending positions instead of inputs at 10 Hz = 3,600 messages/match → 180 billed requests → **530 matches/day**. That single design choice costs 14× the budget.
3. **Server-driven ticks via alarms.** Every `setAlarm()` is a billed row write *and* wakes the object; a 5 Hz server tick is 450 alarms/match. Never run the game loop on the DO.
4. **Spectators and tournaments.** Each spectator join is a request; a bracket of 64 players × 8 matches is fine, but a public "watch live" surface is not.

#### Exact numbers at which a paid plan is required

- **Requests > 1,000,000/month** — crossed at ~11,400 DAU (0.225 matches/DAU × 13 × 30). Then: $5/month Workers Paid base + **$0.15 per million** requests [S8].
- **Duration > 400,000 GB-s/month** — crossed above ~1.2 M DAU with hibernation in use [S8]; $12.50 per million GB-s beyond.
- **Rows written > 50,000,000/month** — crossed above ~1.8 M DAU [S8].
- At **100,000 DAU**: 8.78 M requests → $1.17; 32,400 GB-s (0.032 M) → $0; 2.7 M rows → $0; plus $5 base = **$6.17/month total** [S8].

Real-time multiplayer, at every scale this product can plausibly reach, costs less than a coffee per month. Budget is not the constraint; design discipline is.

---

## 4. Monetisation

### 4.1 What ships today, and why it has to go

| SKU | Price | Problem |
|---|---|---|
| Streak Shield Pass | $1.99 | Sold at the moment a streak dies (`index.html:4807–4829`); restores a score multiplier → pay-to-win + loss-aversion toll |
| Founders Locker | $4.99 | Includes "2X POWER" and 5 streak shields (`index.html:4758–4770`) → power for money |
| All-Access Family VIP | $9.99 | Undefined entitlements; same power problem |
| Revenue modeler | — | Publishes $13,099/mo at 2,500 DAU (`index.html:1915–1964`) |

The modeler's arithmetic is internally consistent and externally indefensible: 2,500 DAU × **3.5% daily** payer conversion × $4.99 × 30 = $13,098.75 [S13]. A 3.5% *daily* rate compounds to a **65.7% monthly** buyer rate — i.e. two out of three players buying every month. Top casual titles run low single-digit *monthly* conversion *(assumption: 1–3%, consistent with the audit's own 1–3% band [S11]).*

### 4.2 The corrected model: cosmetic-only, four products, one price each

| Product | Price | Contents | Why it exists |
|---|---|---|---|
| **Era Pack** (×4) | $2.99 | One block's cosmetic layer: chalk set, cap skins, court finish, prop unlock (boombox/8-track/crate), 3 announcer lines | The nostalgia purchase is *specific*: people buy the block they grew up on |
| **All-City Bundle** | $9.99 | All four era packs + one exclusive cap | 17% saving vs $11.96 for four packs; the "I want all of it" buyer |
| **Family Pass** | $14.99/yr | 6 local profiles, all packs, no upsell modals, duel history | Captures the parent-and-kid use case that pass-and-play already serves |
| **Tip jar** | $2.99 | Nothing. A thank-you screen and a wall of names | Monetises goodwill without inventing a fake benefit |

Hard rules, each testable:

- No cosmetic may change score, timing, aim, or RNG. Assert `scoreDelta === 0` for every owned cosmetic in `tests/systems.test.mjs` (the suite already asserts the cost table has no real-money field, `tests/systems.test.mjs:229`).
- No loot boxes for money. The free "Bodega Mystery Drop" may exist only if it is unpurchasable and cosmetic-only.
- No ads as the primary model. Restated as a rule, not a preference: a 35–55 buyer [S7] tolerates roughly one interrupt per session, and an interstitial on a five-minute arcade is a churn engine *(assumption)*.

### 4.3 Web D2C vs store fee — the arithmetic

Stripe US card pricing is **2.9% + $0.30** per successful charge [S9]. Apple's commission is **30%, or 15%** for the Small Business Program [S10].

| Price point | Stripe fee | Effective rate | Net per sale | Store fee (30%) | Net via store |
|---|---|---|---|---|---|
| $2.99 | $0.387 | **12.9%** | $2.60 | $0.90 | $2.09 |
| $4.99 | $0.445 | 8.9% | $4.55 | $1.50 | $3.49 |
| $9.99 | $0.590 | 5.9% | $9.40 | $3.00 | $6.99 |
| $14.99 | $0.735 | 4.9% | $14.26 | $4.50 | $10.49 |
| Blended @ $7.50 ARPPU | $0.518 | **6.9%** | $6.98 | $2.25 | $5.25 |

Small-ticket pricing is punished by the fixed $0.30: at $2.99 the effective rate is 12.9%, which is why the era pack should be *bundled* into $9.99 for anyone buying two. The web path keeps 93.1% at a $7.50 blend versus 70% through a store — a **23-point margin advantage**, and at 100,000 DAU that is **+$8,662/month** on identical gross.

### 4.4 Worked table — 1k / 10k / 100k DAU

Assumptions stated once: **MAU = 5 × DAU** (DAU/MAU 0.20, consistent with D30 in the 15–17% band [S4]); **monthly payer conversion 1.0%**; **ARPPU $7.50**; Stripe blend 6.9%; store 30%; ARPDAU derived. All four are assumptions, not market facts.

| DAU | MAU | Payers/mo | Gross/mo | Stripe fees | **Net (web)** | Net (store) | ARPDAU | Infra (DO) |
|---|---|---|---|---|---|---|---|---|
| 1,000 | 5,000 | 50 | $375 | $26 | **$349** | $263 | $0.0125 | $0 (2.9% of free budget) |
| 10,000 | 50,000 | 500 | $3,750 | $259 | **$3,491** | $2,625 | $0.0125 | $5.00 (877k req/mo, just under 1 M) |
| 100,000 | 500,000 | 5,000 | $37,500 | $2,588 | **$34,912** | $26,250 | $0.0125 | $6.17 (8.78 M req/mo) |

Sensitivity at 10,000 DAU, gross/month:

| Conversion ↓ / ARPPU → | $4.99 | $7.50 | $9.99 |
|---|---|---|---|
| 0.5% | $1,248 | $1,875 | $2,498 |
| 1.0% | $2,495 | **$3,750** | $4,995 |
| 2.0% | $4,990 | $7,500 | $9,990 |

**What the numbers say.** At the top of this table — 100,000 DAU, which a zero-budget static build is unlikely to reach *(assumption)* — the product grosses $37,500/month, or 0.024% of what Whiteout Survival bills in a month [S1]. At 10,000 DAU it grosses $3,750/month, which is a good month for a hobby and a bad quarter for a company. Infrastructure is 0.13% of revenue at that scale; the binding constraint is **attention**, not cost.

**The honesty test for any projection:** divide monthly gross by (DAU × 30) and compare. This model is **$0.0125 ARPDAU** at every scale. Monopoly GO's ~$200 M/month [S2] implies roughly **$0.67 ARPDAU at 10 M DAU** *(assumption: 10 M DAU)* — 54× this model, and Monopoly GO is the best-performing casual game of the decade. Any plan that assumes $1+ ARPDAU for a five-game browser arcade is fiction.

---

## 5. The honest ceiling

### 5.1 The comparison, stated without flattery

| | Whiteout Survival / Royal Match class [S1] | This build |
|---|---|---|
| Annual revenue | **$1.9 B** (~$158.3 M/month) | $0 → $37.5 k/month at 100 k DAU |
| Monthly revenue ratio | 1× | **1 / 4,222** |
| Headcount | **50–300 specialists** | **1** |
| Build + UA | 8-figure UA, multi-year content pipeline | **$0** acquisition, one HTML file |
| Infrastructure | authoritative servers, live economy, anti-cheat | static files + optional $6/month DO |
| Retention bar | D1 40%+, D7 20%+, D30 10%+ [S3] | unmeasured today; gate targets D1 40% / D7 15% [S11] |
| Content | seasonal art, events team, live ops | 5 modes, 4 blocks, 6 images, 49 clips (28 wired) |

The gap is not craft. It is that a $1.9 B title is a **live service with a marketing budget**, and both of those are functions of headcount and capital. Neither is purchasable with polish.

### 5.2 What a solo, zero-budget, static WebGL build can actually be

1. **The best five-minute street arcade on the open web.** Sub-second load, no install, works on a bus with no signal — a category app-store titles *structurally cannot enter*, because their front door is a 100 MB install.
2. **A verifiable nostalgia artifact.** The four checks in §1.5 are a claim no competitor will make, because making it is work and breaking it is public.
3. **A durable organic-search asset.** One canonical URL, `VideoGame` JSON-LD, a page that answers "what was skully" better than Wikipedia does.
4. **A small, honest D2C product.** Realistic organic ceiling: **5,000–25,000 DAU** *(assumption)* → **$1,875–$9,375/month** gross at the §4.4 conversion assumptions. That covers art, hosting, and the next block; it does not replace a salary.

### 5.3 What it cannot be, at any level of polish

- A live-service title. Without an authoritative server there is no economy integrity, no anti-cheat, no cross-device progression, and no trustworthy global board. Every "live" surface must be local-and-labelled or deleted.
- A store IAP product. That path needs a developer account, receipt validation, and review — all recurring costs and all outside a static build.
- A retention story measured against Royal Match's 16–17% D30 [S4]. The median mobile game sits at **0.7–5.8%** D30 and **4–8%** D7 [S3], and top-25 casual D7 has already fallen to **~14.9%** (Dec 2025) [S5]. A five-game arcade beating the median is plausible; beating the top quartile without a content pipeline is not.

The correct ambition, in one sentence: **be the most fact-checkable street-game arcade on the web, honest about what it is, cheap enough to run forever.**

---

## 6. Ninety-day plan, gated

Six phases. Each gate is a PASS condition a script can evaluate — no dates inside a phase, only order. Days are nominal; a phase ends when its gate is green.

### P0 — Days 1–10: make what exists real

Ship the systems layer that is currently uncommitted [S11, M-12b] and wire the HUD it already renders.

- **G0.a** `git status --short` is empty; `assets/systems.js`, `assets/duel.js`, `scripts/nostalgia_check.mjs` and `data/nostalgia/*.json` are all tracked.
- **G0.b** `node tests/systems.test.mjs` → **40/40 pass, 0 fail** (suite size verified: 40 `test(` blocks).
- **G0.c** `node tests/gate.mjs` → `verdict: "PASS"`, `checks.length === 9`, `failures.length === 0`.
- **G0.d** Three reloads in one browser profile: `localStorage['asphalt.v1.state']` exists and `streak_claim` events for the day === **1** (no double-award, `systems.js:111–153`).

### P1 — Days 11–25: the authenticity gate

- **G1.a** `node scripts/nostalgia_check.mjs` exits 0 with `"verdict": "PASS"`, and `--selftest` reports `selftest_ok: true` for all four planted faults (`ERA_FUTURE`, `BANNED_TOKEN`, `BRAND_REAL_MARK`, `ID_DUPLICATE`).
- **G1.b** The gate is **wired**: `grep -c nostalgia tests/gate.mjs` ≥ 1, and a pack with one planted anachronism makes `node tests/gate.mjs` exit 1 end-to-end.
- **G1.c** Provenance and attestation: every prop/billboard/car row carries a non-empty `source`, and every slang line carries an integer `attested ≤ pack era` (0 rows missing, asserted in `--json`).
- **G1.d** Orphan-audio scan returns **0** (`python` scan from [S11] Appendix A over `assets/voice/*.mp3`; 21 at the time of writing).
- **G1.e** `grep -c 'PopPop_Tru' index.html` → **0**; the board renders only rows from device storage and is titled "Your block board (this device)".
- **G1.f** Claims checker: 0 unannotated `verified|lifetime|real-time|live .*leaderboard`; **0** `$`-figures on the public page (`grep -E '[0-9],[0-9]{3}/mo'` → 0). The modeler is deleted, not hidden.

### P2 — Days 26–45: prove the loop

- **G2.a** `__asphalt.snapshot()` returns `{installs, sessions, d1Pct, d7Pct, ftueRate, medianMinutesToFirstUnlock}` with printed denominators.
- **G2.b** On ≥30 distinct installs from a private group: **D1 ≥ 40%**, **D7 ≥ 15%**.
- **G2.c** `ftueRate ≥ 85%` and `medianMinutesToFirstUnlock ∈ [25, 60]` across 10 scripted playthroughs.
- **G2.d** Streak claim is gated on `first_shot`: with a fresh profile, `streak_claim` count is **0** until a score is recorded, then **1**.
- **G2.e** No cosmetic changes score: for each of the 5 items, `endRun()` with and without ownership yields identical `coins` and `points` (asserted in the suite).

### P3 — Days 46–60: async duel v2

- **G3.a** `grep -c 'assets/duel.js' index.html` ≥ 1; 1,000 generated fragment links (`#d=…`) round-trip through `replay()`; 50 malformed links produce 0 throws and 0 script injection.
- **G3.b** Tamper evidence: a legitimately recorded run re-simulates to the same `hash32`; a hand-edited score fails and the UI renders "this run could not be re-played" — the word "verified" appears nowhere in the flow.
- **G3.c** ≥20% of day-7 retained players send or receive at least one duel link *(assumption: target; instrument only)*.

### P4 — Days 61–75: monetisation rewrite

- **G4.a** `grep -ciE 'streak shield|2x power|vip trial' index.html` → **0**; four SKUs exist at $2.99 / $9.99 / $14.99-yr / $2.99.
- **G4.b** Every displayed price has a checkout link that returns HTTP 200 from a clean session, and `docs/REFUNDS.md` states the refund path.
- **G4.c** Entitlement test in Playwright: with `localStorage` cleared and no licence step, **no** paid cosmetic is obtainable.
- **G4.d** Accessibility/security regression: `curl -sI` on the deployed origin returns non-empty CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.

### P5 — Days 76–90: real-time, behind a flag

- **G5.a** `?rt=1` only: 2 rooms × 4 players × 90 s complete; `?rt=0` (default) makes **0** WebSocket connections (`performance.getEntriesByType('resource')` → 0 `wss:`).
- **G5.b** p95 input→broadcast ≤ **150 ms** on a 4G profile; 0 desyncs over 20 matches (final scores identical on all four clients).
- **G5.c** Measured cost ≤ **13 billed requests/match** in Cloudflare analytics (±2), i.e. ≥ **50%** free-tier headroom at current DAU.
- **G5.d** Chat is emote-only or rate-limited to 1/5 s, verified by a scripted flood that never exceeds the per-match request budget.

---

## Appendix A — Source ledger

| Tag | Source | Used for |
|---|---|---|
| **S1** | AppMagic 2025 top-grossing mobile chart (as supplied in the brief): Honor of Kings ~$2.4 B, Last War ~$2.2 B, Roblox ~$2 B, Whiteout Survival ~$1.9 B, Royal Match ~$1.9 B | §5 revenue comparison |
| **S2** | Monopoly GO figures: lifetime IAP >$6 B, ~$200 M/month, 300 M+ downloads (as supplied) | §4 ARPDAU sanity check |
| **S3** | GameAnalytics mobile retention benchmarks: median D1 ~22–30%, D7 ~4–8%, D30 ~0.7–5.8%; top casual D1 40%+, D7 20%+, D30 10%+ (as supplied) | §5 retention bar |
| **S4** | Royal Match D30 ~16–17% (as supplied) | §4 MAU/DAU assumption; §5 ceiling |
| **S5** | Top-25 casual D7 ~14.9%, Dec 2025 (as supplied) | §5 |
| **S6** | Social motivation = strongest D7 driver, ~24.5% (as supplied) | §2.3, §3.3 |
| **S7** | Kantar, *Connecting with Nostalgic Consumers* — 6,512 adults, 13 markets: 60% would pay more for a product that brings back a good memory; 68% more likely to purchase if it reminds them of childhood; 71% more confident buying familiar past brands; millennials' decade = 1990s, Gen X = 1980s | §1.1, §1.6, §4.2 |
| **S8** | Cloudflare Durable Objects pricing — free plan: 100,000 requests/day, 13,000 GB-s/day, 5 M rows read/day, 100,000 rows written/day, 5 GB SQL storage; incoming WS messages billed at 20:1; outgoing WS messages free; paid: 1 M req/month + $0.15/M, 400,000 GB-s/month + $12.50/M, $5 base. https://developers.cloudflare.com/durable-objects/platform/pricing/ | §3.3 entire budget |
| **S9** | Stripe pricing: 2.9% + $0.30 per successful card charge. https://stripe.com/pricing | §4.3 |
| **S10** | Apple Developer Program: 30% commission, 15% under the Small Business Program. https://developer.apple.com/programs/whats-included/ | §4.3 |
| **S11** | `docs/ASPHALT_ENHANCEMENT_AUDIT.md` (repo): B-04 fixture leaderboard, M-03 21 orphaned MP3s, M-12b uncommitted systems layer, G1/G2/G3 gate definitions, Appendix A reproduce scripts | §1.3–1.5, §2.1, §4.1, §6 |
| **S12** | `assets/systems.js` (865 lines): streak table lines 25–33, cosmetics 36–42, event calendar 44–53, `streakClaim` 111–153, `eventWindow` 163–187, `runReward` 247–257, load-time claim 757–766 | §2, §4, §6 |
| **S13** | `index.html` (202,191 B): HOODS 2108–2165, modeler 1915–1964, fixture board 1969–1990, duel generation 4639, duel parsing 4687–4728, mystery drop 4778–4789, streak-sale modal 4807–4829 | §1–§4 |
| **S14** | `tests/gate.mjs` + `tests/artifacts/last-verdict.json`: 9 checks, verdict PASS, 2026-12-22T04:40:23Z; self-test proves red on injected error | §1.3, §6 |
| **S15** | `assets/voice/manifest.json`: 49 clips with `text`, `voice`, `bytes`; 21 unreferenced (verified by re-running the orphan scan: `box_hit, brooklyn_84, car_on_block, chicago_79, combo_fire, crenshaw_88, double_hit, foursquare_mode, hydrant_splash, intro_block, jacks_mode, king_crowned, marble_knockout, marbles_mode, pueblo_86, rival_turn, sewer_homer, skully_mode, stoopball_mode, victory, welcome`) | §1.4, §1.6 |
| **S16** | `assets/arcade_3d_engine.js` (1,525 lines): era beltline/stripe 1079–1136, stoop geometry 992, cruiser construction 1242–1244 | §1.3 |
| **S17** | `scripts/nostalgia_check.mjs` (1,116 lines, contract v1) + `data/nostalgia/*.json` (4 packs, 16–17 KB each). Constants: 4 required packs; minimums 8/6/6/8/6/12/6/4; ~30 banned modern tokens; `ERA_FUTURE`, `ITEM_ERA_MISSING`, `BANNED_TOKEN`, `BRAND_REAL_MARK`, `ID_DUPLICATE`. Measured 2026-12-22T09:30Z: PASS, 0 errors, totals 36/28/28/36/28/65/34/20; selftest 4/4 caught. Untracked in git at time of writing. | §1.3–1.6, §6 |
| **S18** | `assets/duel.js` (15,271 B): fragment payload `#d=<base64url>`, `VERSION 1`, `MAX_PAYLOAD 700`, `MAX_SCORE 10,000,000`, `MAX_T 60000`, `TICKS 24`, FNV-1a `hash32`, `replay()`; referenced 0 times by `index.html` | §3.2, §6 |

## Appendix B — Unverified assumptions register

Every figure below is my estimate, not a sourced fact. Each should be replaced with a measurement as soon as the instrumentation in P2 exists.

1. **MAU = 5 × DAU** (DAU/MAU 0.20), inferred from a D30 in the 15–17% band [S4], not measured here.
2. **Monthly payer conversion 1.0%** (sensitivity shown at 0.5% and 2.0%). The audit's own band is 1–3% [S11]; 1% is the conservative end.
3. **ARPPU $7.50**, from a guessed mix of $2.99 / $9.99 / $14.99-yr SKUs. No basket data exists.
4. **30 seconds per run**, used to convert 60 runs into the 25–60 minute unlock window.
5. **15% of DAU play live multiplayer, 1.5 matches each** (0.225 matches/DAU), used for every free-tier DAU equivalent.
6. **24 input events per player per 90-second match** (~12 shots × aim + power). A faster game mode raises this linearly.
7. **4 ms DO handler time per input event**, used for the 0.048 GB-s/match duration figure.
8. **~2 KB per stored match record**, used for the 5 GB storage ceiling.
9. **Organic ceiling of 5,000–25,000 DAU** with zero paid acquisition.
10. **Monopoly GO at 10 M DAU**, used only to derive the $0.67 ARPDAU comparison in §4.4.
11. **Product-history years in §1.5 A1** (Spaldeen 1949, Checker body to 1982, etc.) are standard references but are not individually cited here — each row needs a source before the check ships.
12. **Ad tolerance and eCPM** for a 35–55 nostalgia audience are asserted, not measured; the recommendation against ads does not depend on the number.
