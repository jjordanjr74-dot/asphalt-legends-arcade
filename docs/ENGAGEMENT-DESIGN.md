# Street Classics — Engagement & Social Design (zero-cost layer)

Scope: a drop-in, no-backend engagement layer for the 5-in-1 street arcade.
Three modules (`assets/duel.js`, `assets/engagement.js`, `assets/sharecard.js`),
one local persistence namespace (`asphalt.v1.*`), no network calls, no accounts,
no real-money path added by this layer.

## 1. The loop

```
        ┌────────────────────────────  one 45-second run  ───────────────────────────┐
        │                                                                             │
   play a game  ──►  score / streak  ──►  run ends (score reset or mode switch)        │
        ▲                                        │                                    │
        │                                        ├─► Block Party progress (3 goals)     │
        │                                        ├─► Family League best-per-mode       │
        │                                        └─► personal best? ──► share nudge    │
        │                                                     │            (1/session, │
        │                                                     │             1/day)     │
        │                                                     ▼                       │
        │                                        ghost-duel link + 1200×630 card       │
        │                                                     │                       │
        │                                                     ▼                       │
        │                                        cousin opens link ──► same court,     │
        │                                                              score to beat    │
        └─────────────────────────────────────────────────────────────────────────────┘

   daily goal complete ──► claim (idempotent) ──► +1 stamp on a card that NEVER expires
```

Two loops, deliberately separated:

- **Solo loop (D1):** run → measured progress → honest next-goal line → claim.
- **Social loop (D7):** personal best → one share prompt → ghost link → the person
  you actually know plays the same court and answers back.

## 2. Reward cadence (exact)

| Trigger | Reward | Cap / guard |
|---|---|---|
| Any run | Coins via `systems.js` (1 coin / 100 pts, ×event multiplier) | `RUN_COIN_CAP` 1000 per run |
| Run ends | Block Party progress: 1 unit per scoring event, 1 unit per run | goals clamp at target |
| Daily card complete | +120 Street Cred, +1 stamp | claim once per UTC day, idempotent |
| 7 stamps | one chalk/cap cosmetic unlock | card never resets, stamps never decay |
| Personal best | one share prompt (card + duel link) | max 1/session **and** max 1/day |
| League | rank position only — no currency | max 6 handles, local only |
| LiveOps (existing) | ×2–×3 coin window | fixed 3-day window / 3-day cooldown from `systems.js` |

Deliberate omissions: no energy meter, no timer that expires a reward, no
"streak lost" state, no currency that can be bought.

## 3. Why each element should move retention

| Element | Metric | Mechanism | Benchmark |
|---|---|---|---|
| Bite-size 45s runs + instant restart | **D1** | Time-to-fun under a minute; no tutorial gate | Top casual titles run D1 40%+; median mobile D1 is ~22–30% |
| Daily Block Party card (deterministic per UTC date) | **D1 → D7** | One clear, small, completable objective per day; the same card everywhere (no server, no re-roll) | Royal Match holds ~16–17% D30 on exactly this shape of short daily objective |
| Stamp card that never expires | **D7** | Collection framing, not loss framing; absence costs nothing so a returning player is never punished into churn | Top casual D7 20%+ |
| Short calendar events (existing 3-day cadence) | **D7** | Matches the Monopoly GO pattern: energy refills + short calendar events + limited-time challenges | Monopoly GO's loop is the reference implementation |
| Ghost duel link + result card | **D7** | Social motivation is the strongest D7 driver (~24.5% vs other motivators); the link is addressed to one known person, not a feed | Social motivation ≈24.5% vs other motivators |
| Family league (6 local handles) | **D7 → D30** | Persistent, visible, low-stakes rivalry on one device; pass-and-play | Top casual D30 10%+ vs median 0.7–5.8% |
| 1990s-era art, copy and one-liners | **D1, D30** | Nostalgia is the acquisition hook and the reason to show someone else | 60% of consumers pay more for products that evoke a happy childhood memory (Kantar, 6,512 adults / 13 markets); the 1990s is the most nostalgic decade for millennials |

The honest read: none of this manufactures retention on its own. The retention
ceiling is set by whether the five games are fun for 45 seconds. This layer's job
is to make the *second* session and the *first share* frictionless.

## 4. No dark patterns (explicit)

This layer contains none of the following, by construction:

- **No pay-to-win.** Nothing purchasable affects score, rank, or goal completion.
  Street Cred and stamps are not for sale and buy nothing but cosmetics.
- **No forced loss streaks.** Progress and stamps never expire; missing a day
  starts fresh goals and keeps every stamp already earned.
- **No artificial timers that punish absence.** The only clock is the UTC date
  used to pick the day's goals. There is no "reward expires in 04:59".
- **No dark-pattern purchase prompts.** No interstitial after a loss, no
  pre-checked bundle, no "streak shield" upsell at the moment of failure, no
  countdown on a price.
- **No fake near-miss.** `nudge()` only reports a gap it actually measured, and
  only calls it a near miss inside 250 points. Outside that window it shows the
  real daily goal instead of inventing tension.
- **No nagging.** The share prompt is capped at once per session and once per
  UTC day, and only fires on a genuine personal best.
- **No dark social pressure.** The share text is an invitation with the score in
  it. No "your friend is beating you", no public ranking, no notification spam —
  there is no server to send one from.
- **No data leaving the device.** No analytics, no identifiers, no uploads.
  Telemetry stays in the existing bounded local ring buffer.

> Integration note: the current inline block in `index.html` (GOLD #13 taste
> test → $4.99 modal, Streak Shield upsell at the moment a streak breaks,
> "BODEGA MYSTERY DROP" granting bonus points) is the opposite of the above and
> should be removed when this layer is wired. It fakes rewards, sells relief at
> the point of frustration, and inflates score outside the game's own rules.

## 5. Untrusted links

`#d=<payload>` is treated as hostile input. Rejections carry a reason:
`not_a_string`, `empty`, `too_long`, `too_short`, `bad_encoding`, `bad_json`,
`bad_payload`, `bad_version`, `bad_mode`, `bad_path`. Numbers are clamped
(score ≤ 1e7, streak ≤ 999, timestamp ≤ 2100, coordinates 0–999 permille, path
3–8 points), modes are stripped to `[a-z0-9]` and whitelisted, and the payload
is hard-capped at 700 characters. Replay uses only the recorded uint32 seed, so
a link can never produce a different ghost on a different device, and the ghost's
score is capped at the score that was actually recorded.

## 6. Files and API

| File | Exposes |
|---|---|
| `assets/duel.js` | `AsphaltDuel.record(run)`, `.toUrl(run, base?)`, `.fromUrl(str)`, `.replay(run, onTick)`, `.payloadOf(run)` |
| `assets/engagement.js` | `AsphaltEngage` daily Block Party (`today`, `record`, `claim`, `nudge`, `pacer`, `addPlayer`, `rank`, `best`, `submit`, `ensureSelf`, `onChange`); pure API on `.pure` |
| `assets/sharecard.js` | `AsphaltShareCard.layout(spec)` (pure, testable), `.render(spec)` → `Blob`, `.download`, `.share`, `.fromRun` |

`assets/engagement.js` self-wires when a DOM is present: it mounts the daily
card into `.arcade-cabinet` before `.hud-bar`, the league into the leaderboard
section after `.board-grid`, wraps `window.updateHUD` to count scoring events,
samples up to 8 pointer points on `#arcadeCanvas`, and reuses the existing
`#asphaltEngagementModal` family for duel/share dialogs.

Tests: `node --test tests/engagement.test.mjs` (45 tests: URL round-trip, 14
hostile payload cases, replay determinism, daily-card determinism, claim
idempotency, league ties/ties-with-time/caps, pacer caps, card contract).
