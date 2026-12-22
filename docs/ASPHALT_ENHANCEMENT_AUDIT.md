# Asphalt Legends — Enhancement Audit & Zero-Cost Roadmap

**Status: read-only audit. This document proposes no republishing.** The game is offline on the
default branch by owner decision (`d224269 Take the arcade offline: not ready`, `7f629c6 Neutralise
the service worker`). Nothing here is a request to flip that switch; it is a list of what must be
true *before* the owner might choose to.

| | |
|---|---|
| Repo | `D:/Hermes_Core/Workspace/games/asphalt-legends-arcade` |
| Branch | `restore/playable` |
| Baseline audited | `02844ef` (4,875-line `index.html`, 201,304 B) — working tree clean at audit start |
| Live default branch | `https://jjordanjr74-dot.github.io/asphalt-legends-arcade/` → 200, 779 B, `<title>In development</title>`, *"Nothing here is for sale."* |
| Source material | `C:/Users/marti/Downloads/Top Game Development Guide.txt` (1,765 lines, Gemini export) — treated as **unverified AI advice** |

> **Line-number caveat.** All `file:line` references are against commit `02844ef`. During the audit a
> parallel agent added an uncommitted `assets/systems.js` (29,734 B) plus 8 lines to `index.html`
> (wallet + daily HUD stats, `noteScore`/`endRun` hooks, `<script src="./assets/systems.js">`).
> That shifts later lines: **+2 after 1624, +4 after 2391, +6 after 3248, +8 after 4879.**
> Where that work is relevant it is called out as *in flight* rather than as a gap.

---

## 0. Method

Everything below was measured, not estimated. The checks that produced each number:

| Measurement | How |
|---|---|
| Payload bytes | `du -b`, `os.path.getsize` over `assets/**` |
| Image dimensions | JPEG SOF marker parse of each `.jpg` |
| Live security headers | `curl -sI https://jjordanjr74-dot.github.io/asphalt-legends-arcade/` |
| 390 px layout | Chromium via CDP, `Emulation.setDeviceMetricsOverride(390×844, dsf=3, mobile=true)` |
| Canvas / WebGL sizes | `getBoundingClientRect()` vs `canvas.width/height` |
| Tap targets, text sizes | `getComputedStyle` sweep over every visible `button,a,span,strong` |
| Contrast | WCAG 2.1 relative-luminance formula over the *computed* colour pairs |
| Dead audio | scan each of 49 basenames for a string-literal reference in `index.html` + engine |
| API reachability | local `http.server` + `urllib` request to `/api/leaderboard` |

---

## 1. Defect matrix

**Counts: 10 blockers, 14 major, 12 minor (36 findings), plus one in-flight note.**

### 1.1 Blockers — must be true before any public link exists

| # | file:line | What is wrong | Why it blocks | How to verify |
|---|---|---|---|---|
| **B-01** | `_headers:1-10` (deployed origin) | **No security header reaches the browser.** The live host sends **none** of `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, or `Permissions-Policy`. `_headers` is a Cloudflare Pages convention; the advertised URL is GitHub Pages, which does not read it. The only HSTS that arrives (`max-age=31556952`) is GitHub's, not the file's `max-age=31536000; includeSubDomains; preload`. | The entire security posture in the repo is decorative on the host that actually serves the game. The page allows inline script, so a missing CSP is a real XSS surface, not a checkbox. | `curl -sI https://jjordanjr74-dot.github.io/asphalt-legends-arcade/ \| grep -ic 'content-security-policy\|x-frame-options\|x-content-type-options'` → **0** |
| **B-02** | `_headers:2-4` | The file opens `/*` then a **second `/*`** inside it with a bare-text comment and `*/`. Cloudflare's parser expects a path rule then indented `Name: value` lines; an indented line with no colon is invalid, and the block's behaviour is parser-dependent. | Even after moving to Cloudflare Pages, the header block may be silently discarded. A header file that might not parse is worse than none, because it looks fixed. | `grep -n '/\*' _headers` → two matches, lines 1 and 2. Rewrite with `#` comments only (CF supports `#`), then confirm with `curl -I` against a `wrangler pages dev` preview |
| **B-03** | `index.html:4195`, `4202` | On submit the UI prints *"✓ Verified score (N pts) posted to the Block Board!"* — but the only network call is `fetch('/api/leaderboard')` into a `.catch(() => {})`. That route **does not exist**: 404 locally, and a static host returns 405/404 for POST. The row is written to `localStorage` only. | The word "verified" is a lie the product tells in its own success state. It also makes the local-only nature invisible, so real users believe a shared board exists. | `curl -X POST -o /dev/null -w '%{http_code}' http://127.0.0.1:8123/api/leaderboard` → **404**; `ls api/` → only `tools.json` |
| **B-04** | `index.html:1969-1985` | A section headed **"Live 5-in-1 Block Leaderboard"** with the badge **"Verified Asphalt Hall of Fame"** is populated with hard-coded fictional rows (`#1 PopPop_Tru … 1,450 pts`, `#2 Leo_Poojie`, `#3 BedStuy84_Ace`). It ships in the HTML, so it is what a first visitor sees. | Two absolute claims ("Live", "Verified") over static fixtures. This is the kind of thing that turns a charming nostalgia product into something a buyer distrusts on sight. | `curl -s https://…/index.html \| grep -c 'PopPop_Tru'` → 1 on the rendered page; no fetch populates `#leaderboardList` |
| **B-05** | `index.html:1911-1914`, `1925-1960` | A **player-facing revenue and valuation modeler**: DAU slider, conversion slider, and KPI tiles already filled with `$13,099/mo`, `$157,185/yr`, `+$42,440/yr saved vs 30% App Store tax`, and `Estimated 3.5x Gaming Asset Value: $550,148`. | These are projections rendered as product facts on the storefront, for a game that is currently offline. The $550,148 "asset value" figure is not a number any third party has agreed to. Publishing it invites exactly one kind of attention. | Open `#economics`; `document.getElementById('kpiValuation').textContent` → `$550,148`. Arithmetic is internally consistent (2,500 DAU × 3.5% × $4.99 × 30 = $13,098.75) — the problem is presentation, not maths |
| **B-06** | `index.html:1848-1895`, `4598-4614`, `4763-4764` | Three paid tiers ($1.99 / $4.99 / $9.99) point at live Stripe Payment Links, but there is **no entitlement layer**: `__activateProCapTasteTest()` sets `vipTrialShotsLeft = 3` and swaps `skinFill` for *anyone who clicks*, and nothing anywhere reads a receipt, token, or licence. A $4.99 buyer receives exactly what a free user gets by pressing "GOLD #13 CAP". | Taking money for an unlock the build cannot distinguish from a free click is the single most exposed surface here. Payment Links are genuinely serverless — but *fulfilment* is not. | `grep -c 'entitle\|payment_id\|payment_status\|purchase_id' index.html` → **0** (the 17 `receipt` hits are the *share-a-challenge* text box, not a payment artefact); clear `localStorage`, click `#btnVipTasteTest`, observe the paid cosmetic applied |
| **B-07** | `index.html:1628`; handlers `3353`, `3379` | The playfield is a `<canvas>` with **no `tabindex`**, and the document contains **zero** `keydown`/`keyup` listeners. Every input path is `pointerdown` / `pointermove` / `pointerup`. | Keyboard-only and switch-access users cannot play at all — not "degraded", *cannot start*. For a game whose entire premise is accessibility of a bygone street game to "kids and grandkids", this is the most self-contradicting defect in the build. | `grep -ci 'keydown\|tabindex' index.html` → **0**; press Tab repeatedly, focus never lands on the canvas |
| **B-08** | `index.html:1612-1617` | `<div class="mode-tabs" role="tablist">` contains five plain `<button>` children — **no `role="tab"`, no `aria-selected`, no `aria-controls`, no roving `tabindex`**. | Announced to assistive tech as a tab list with zero tabs, i.e. an empty container. The five game modes — the primary navigation of the product — are invisible as a set. | `grep -c 'role="tab"' index.html` → **0**; `document.querySelectorAll('[role=tablist]').length` → ≥1 while `[role=tab]` → 0 |
| **B-09** | `sw.js:2` | The precache list is `./`, `index.html`, `manifest.json`, `icon.svg`, `api/tools.json`, `arcade_3d_engine.js`. It **omits `assets/three.min.js`** — without which the cabinet does not render — and all 49 MP3s and all 6 JPEGs. `install` succeeds, then the first offline load has no engine. | The PWA's install prompt promises offline play. The one file that makes the game a game is not in the cache contract. | DevTools → Application → Service Workers → "Offline", reload: `#skully3dCanvas` is absent, page still paints HTML. `grep -c 'three.min' sw.js` → **0** |
| **B-10** | `index.html:4437`; open/close `4576-4597` | `role="dialog" aria-modal="true"` with **no accessible name** (no `aria-labelledby`/`aria-label`), **no focus move**, **no Escape handler**, **no focus trap**, and the background is never `aria-hidden`. `showModal()` only flips `display:flex`; `__closeAsphaltModal` only flips it back. | `aria-modal="true"` asserts a containment that does not exist — screen-reader users are told the rest of the page is inert while focus can still wander behind the overlay. | `document.getElementById('asphaltEngagementModal').getAttribute('aria-labelledby')` → `null`; open it, `document.activeElement` stays on `BODY`; `grep -c 'aria-hidden' index.html` → **0**; `grep -c "'Escape'" index.html` → **0** |

### 1.2 Major — should be fixed in the same pass

| # | file:line | What is wrong | Impact | How to verify |
|---|---|---|---|---|
| **M-01** | `assets/three.min.js:1`, loaded `index.html:4213` | 669,891 B UMD bundle that **logs a deprecation warning on every load** ("`build/three.min.js` deprecated with r150+, removed with r160") — an r150-era build, no ES modules, no tree-shaking. The scene uses roughly 30 classes. | ~54% of first-load bytes for a partially-used library, on a stack the upstream project has declared dead. Silent, permanent console noise. | Load page, read first console line; `head -c 200 assets/three.min.js` |
| **M-02** | `index.html:1655, 1715, 1731, 1747, 1763, 1779, 1795, 1835` | 6 distinct JPEGs totalling **2,050,558 B (2.05 MB)** at **1408×768 / 960×524**, rendered at **320–328 CSS px** (4.4× linear oversample). **Zero** `loading="lazy"`, **zero** `width`/`height` attributes. | Images are **69.7%** of the 3.09 MB first load, all fetched eagerly including the five catalog cards far below the fold, and the missing intrinsic dimensions guarantee layout shift. At 320 px, AVIF/WebP would need ~25–40 KB each. | `grep -c 'loading="lazy"' index.html` → 0; `grep -c '<img[^>]*width=' index.html` → 0; JPEG SOF parse gives the pixel sizes |
| **M-03** | `assets/voice/*.mp3`; claim at `index.html:2321` | **21 of 49 MP3s (2,201,472 B = 2.10 MB, 44.3% of audio) are never referenced.** The comment claims "49 human OpenAI gpt-4o-mini-tts MP3s"; the code (`2345`) builds one path from a literal clip id, and `ANNOUNCER_CLIPS` uses `mode_skully`, `mode_jacks`, … — so `skully_mode.mp3`, `jacks_mode.mp3`, `marbles_mode.mp3`, `stoopball_mode.mp3`, `foursquare_mode.mp3`, plus `welcome`, `victory`, `intro_block`, `box_hit`, `combo_fire`, `double_hit`, `king_crowned`, `rival_turn`, `car_on_block`, `hydrant_splash`, `sewer_homer`, `marble_knockout`, `brooklyn_84`, `chicago_79`, `crenshaw_88`, `pueblo_86` are dead. | Deploy weight, a misleading asset count in the copy, and a trap for the next editor who "fixes" the 49-clip claim by wiring the wrong files. | Script: for each `assets/voice/*.mp3` basename, search `index.html` + `assets/arcade_3d_engine.js` for `'name'`/`"name"`; 21 return no hit |
| **M-04** | `index.html:2345` | `new Audio('./assets/voice/' + name + '.mp3')` is constructed **at the moment of playback**, every time, and the previous clip is only `.pause()`d. No `<link rel=preload>`, no `AudioContext` decode, no reuse. | First use of every line = one network round trip + decode while the player is mid-flick; a 100 KB stall at the exact moment the announcer is supposed to add "juice". | Network panel filtered to `.mp3` while playing each mode: one request per *first* event, arriving after the visual event |
| **M-05** | `assets/arcade_3d_engine.js:39`, `46-47` | `const W = 720, H = 448; renderer.setSize(W, H, false); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));` — on the 390 px target the WebGL canvas is **1440×896 backing store displayed at 326×206 CSS px**: 1,290,240 buffer pixels for 67,156 visible, a **19.2×** overshoot. | ~19× the fragment/bandwidth work the display can show, plus `shadowMap: PCFSoftShadowMap` (`48-49`) at that resolution. This is the most likely cause of thermal throttling on mid-tier Android, and it is one line to fix. | `document.getElementById('skully3dCanvas')` → `{width:1440, height:896}` vs `getBoundingClientRect()` → `326×206` |
| **M-06** | `index.html:1113-1116` (measured) | On 390×844 the playfield is **318×198 CSS px** — about **7% of the viewport height** (198/844). The cabinet's own HUD, engagement strip, wallet boxes, and announcer take the rest. | The game is the smallest thing on the page that is a game. A precision flick that must land a bottlecap inside a 13-box chalk layout drawn at 0.44× scale is far below a comfortable thumb target. This is a retention problem disguised as a layout problem. | `getBoundingClientRect()` on `#arcadeCanvas` at 390×844 → `318×198` |
| **M-07** | `index.html:414`, `1100`, `1116` | Three competing rules set the same canvas height: `height:288px` (≤600 px), `height:260px !important` (≤680 px), and `aspect-ratio:720/448 !important; height:auto !important` (≤820 px). Which one wins depends on media-query order and `!important` count. | Any reordering of the stylesheet silently changes the mobile playfield. Nobody will notice until a player reports it. | `grep -n 'canvas#arcadeCanvas' index.html` → 4 rule blocks; resize 390→600→820 and watch which height applies |
| **M-08** | `index.html` (CSS, 25 nodes measured) | **25 text runs render below 12 px at 390 px**, minimum **10.88 px**: `Golden-Era Neighborhood…`, `🔥 HOT STREAK MULTIPLIER`, `🎁 BODEGA MYSTERY DROP`, `🏆 CAREER TIER 1 / 250`, `👥 2P PASS & PLAY`, `📲 DUEL`, `LIVE ON THE STREET`. | Sub-12 px uppercase-with-emoji labels at weight 800 look crisp on a mock and are unreadable on a 390 px phone in daylight. | Computed-style sweep: count elements with `fontSize < 12px` and non-empty text → 25 |
| **M-09** | `manifest.json:1-17` | The manifest still says **"3-in-1"** in both `name` and `description` while the product is 5-in-1; one icon only, `icon.svg` with `sizes:"any"`; no 192/512 PNG, no `"purpose":"maskable"`, no `scope`, no `id`, `start_url:"./index.html"`. The page also has **no `<meta name="theme-color">`** and **no `apple-touch-icon`**. | Install on Android is a coin flip on icon quality; on iOS the home-screen icon is a page screenshot. The manifest is the store listing, and it is advertising the previous game. | `curl -s …/manifest.json \| grep 3-in-1` → hit, live; `grep -c 'theme-color\|apple-touch-icon' index.html` → 0 |
| **M-10** | `api/tools.json:5,17,54,69,6`; `.well-known/mcp.json:5,6,34` | Both manifests advertise tools with **no endpoint**: `get_stoop_commentary` and `generate_custom_block` are defined as "via Vertex Gemini-4-Argon" (a paid model, no key, no server), `get_leaderboard`, `submit_score`. `mcp.json` still lists **3** games and a 3-mode enum; `tools.json` lists 5. Both point at `https://jjordanjr74-dot.github.io/asphalt-legends-arcade/`. | These files are machine-readable promises to agents and aggregators. Right now they promise a live AI backend, a writable leaderboard, and three games that no longer exist — on a URL that returns "In development". | `curl -s …/api/tools.json \| python -m json.tool`; attempt any advertised tool → no route, no server |
| **M-11** | `sw.js:11-19` | Fetch strategy is **network-first for every GET**, with `caches.put` on every response and **no size cap, no expiry, no origin filter**. Offline only works via the `.catch()` path; every online launch still pays an RTT for the 201 KB HTML. The cache grows to include every image and, eventually, 2.8 MB of audio. | The offline story is an accident of a fallback rather than a design, cache growth is unbounded, and "instant" relaunch is contradicted on a slow connection. | Application → Cache Storage after a full session: entry count grows with every distinct asset touched; Network panel shows HTML re-requested each navigation |
| **M-12** | whole page; `grep -c 'prefers-reduced-motion' index.html` → **0** | Continuous `requestAnimationFrame` animation (3D diorama, parallax, particles) and **auto-playing voice** with no reduced-motion or reduced-audio path. | For vestibular- or photosensitivity-sensitive users this is a hard stop, and it is four lines of CSS plus one `matchMedia` check. | `grep -ci 'prefers-reduced-motion' index.html` → 0; DevTools → Rendering → emulate `prefers-reduced-motion: reduce` → nothing changes |
| **M-12b** *(in flight — noted, not counted as a defect)* | `assets/systems.js` (uncommitted, 29,734 B) | A local wallet / streak / telemetry layer has appeared during the audit (`asphalt.v1` namespace, versioned, with migration and `tests/systems.test.mjs`). It is **not committed and not referenced by the audited HEAD**. | Good news for Phase 2 — but until it is committed and gated, it is not a property of the shipped artifact. Do not count it as done. | `git status --short` → `M index.html`, `?? assets/systems.js`, `?? tests/` |
| **M-13** | `design-tokens.dtcg.json:1-15+` | The "W3C DTCG design system token spec" is **not DTCG**: every token body is `{"": "color"}` — an empty-string key instead of `$value`/`$type`; the file even has a top-level `""` key. 15 empty keys, zero `$value`. | A design-system source of truth that no tool can consume, sitting next to a real (and inconsistent) `:root` in the HTML. Any future token pipeline starts by deleting this file. | `python -c "import json;d=json.load(open('design-tokens.dtcg.json'));print(d['color']['bg-paper'])"` → `{'': 'color'}`; `grep -c '\$value' …` → 0 |
| **M-14** | `index.html` (53 occurrences), `_headers:10` | **53 inline `onclick=` attributes** force `script-src 'unsafe-inline'`. Combined with the services bound to `window.*` (`__activateProCapTasteTest`, `__togglePassAndPlay`, `__openCoworkerDuelModal`), the XSS surface is the whole document. | The CSP can never be tightened to a real policy without a handler refactor — so the "strict security headers" comment at `_headers:3` describes an aspiration, not the build. | `grep -c 'onclick=' index.html` → 53 |

### 1.3 Minor — worth a line in the same PR

| # | file:line | What is wrong | Verify |
|---|---|---|---|
| **m-01** | `index.html:1663` → `1669` | Heading order skips a level: `<h1>` then `<h3>` (cabinet customiser) before the first `<h2>` at `1707`. Screen-reader users lose the outline. | Heading sweep: `H1, H3, H2, H3…` |
| **m-02** | `index.html:488-490` | `.postcard-tag` is `#FFFFFF` on `--accent-spaldeen #E04724` at **11.52 px / 900** = **4.12:1** — under AA 4.5 for text this size. | Contrast formula on the computed pair |
| **m-03** | `index.html:348` (`.hud-stat strong`), `#D9381E` applied at `1400`/`1461`; gold token at `index.html:29` | `#D9381E` on `#FEF3D1` at 13.12 px = **4.18:1** (below AA). Separately, `--accent-gold #D89614` is **2.29:1** against `--bg-paper` / `--accent-gold-bg` — currently used only for borders/fills, so it is a trap rather than a live failure, but it must never be used as a text colour. | Contrast formula; `grep -n 'color: *var(--accent-gold)' index.html` → 0 today |
| **m-04** | `index.html:2001` | `<form onsubmit="submitArcadeScore(event)">` has no `action`. If the handler throws or JS is blocked, the browser GETs the page and the typed handle is lost. | Inspect the form; disable JS and submit |
| **m-05** | `_headers:10` | CSP leftovers: `script-src … https://cdnjs.cloudflare.com` (never used — verified no cdnjs reference), `connect-src … https://buy.stripe.com` (checkout is a top-level navigation, not a `fetch`). Missing `object-src 'none'` and `form-action`. XFO and `frame-ancestors` are duplicated. | `grep -c cdnjs index.html` → 0; compare header value to actual origins |
| **m-06** | `index.html:1628`, `1620-1624` | The canvas carries `aria-label` but no `role="img"`/`role="application"` and no fallback content, so the label may be dropped. HUD score/streak updates are **not** announced — the only `aria-live` region is the announcer caption (`1638`). | Inspect canvas role in the a11y tree; play, watch that `#hudScore` changes are silent |
| **m-07** | `index.html:43`, `85` | `overflow-x: hidden` on `body` masks any real horizontal overflow instead of fixing it; `backdrop-filter: blur(10px)` on the sticky header (plus the modal's `blur(5px)`) is a known paint cost on low-end GPUs. | Toggle the property off and observe whether anything actually overflows |
| **m-08** | `index.html:1558-1560`, `285` | Header shortcuts expose only 3 of 5 games (`switchMode` for skully / foursquare / stoopball — no marbles, no jacks) **and** `.nav-game-shortcut { display:none }` below 720 px, i.e. they vanish on the only platform that matters. | Resize to 390 px: shortcuts gone; DOM still lists 3 modes |
| **m-09** | `index.html` (0 matches) | No skip link. A keyboard user tabs through the full banner + 6-item nav before reaching the cabinet. | `grep -ci 'skip-link\|skip to' index.html` → 0 |
| **m-10** | `index.html:1655` & `1795`; `1747` & `1835` | `hero_block_summer.jpg` and `game_stoopball.jpg` are each embedded twice. Cached, so no extra transfer, but duplicate decode + two alt texts describing the same image differently. | `grep -c hero_block_summer.jpg index.html` → 3 (incl. `og:image`) |
| **m-11** | `assets/voice/manifest.json` vs `api/tools.json:17` | Provenance drift: the voice manifest records `"model": "gpt-4o-mini-tts"` per clip, while `tools.json` advertises the same audio as "Vertex Gemini-4-Argon … optional Vertex TTS voice audio". Two different vendors claimed for one asset set. | Compare the two files |
| **m-12** | `index.html:47` (rule), `1580` + inline styles (violations) | **Touch targets pass only by accident.** Every visible control measures ≥ 44×44 px — because of a single global `button, [role="button"] { min-height:44px !important; min-width:44px !important }`. One control overrides it inline with `min-height:40px` (`#btnBeatToggle` at `1580`) and survives only because `!important` beats the inline style. Narrow that rule and it silently drops below 44. Separately, the *in-canvas* hit targets are under 44 px by construction: the 720-logical-px board is displayed at 318 CSS px (**0.44× scale**), so any drawn element must be ≥ 100 logical px wide to clear 44 CSS px — the bottlecap and the chalk boxes are visually far below that. | `document.querySelectorAll('button,[role="button"],input').forEach(e=>{const r=e.getBoundingClientRect(); if(r.width&&r.height&&(r.width<44||r.height<44)) console.log(e)});` → 0 failures today; then multiply any board-space radius at the Skully draw site by `318/720` |

### 1.4 What the numbers say (payload budget)

| Bucket | Bytes | Share of first load |
|---|---|---|
| `index.html` | 201,304 | 6.5% |
| `assets/three.min.js` | 669,891 | 21.7% |
| `assets/arcade_3d_engine.js` | 64,801 | 2.1% |
| 6 distinct JPEGs | 2,050,558 | **69.7%** |
| **First load, before any audio or fonts** | **3,090,554 (2.95 MiB)** | 100% |
| Voice reachable at runtime (28 referenced clips) | 2,770,176 | +2.64 MiB on demand |
| Voice never reachable (21 orphan clips) | 2,201,472 | 44.3% of all audio |
| Google Fonts (3 families, 3–7 weights) | not measured — third-party, uncacheable offline on first visit | — |

A 3.09 MB cold start for a five-game arcade is the single largest threat to the retention numbers
the guide itself sets as the bar (D1 ≥ 40%). Nothing else in this document is worth doing first.

---

## 2. Adopt / Reject — the guide against the actual constraints

Constraints that decided every row: **zero spend, no paid APIs, no GPU/cloud servers, static hosting
on Cloudflare Pages, mobile-first at 390 px, must stay offline-capable, single owner.**

### 2.1 Adopt (adapted)

| Guide idea (citation) | Verdict | Reason | Concrete action |
|---|---|---|---|
| **Metric gates: D1 ≥ 40%, D7 ≥ 15%** (§2 Phase 3; 90-day table, Days 81–90) | **Adopt as local thresholds** | The thresholds are the useful part; the telemetry vendor is not. They can be computed entirely on-device from an append-only event log. | The in-progress `assets/systems.js` already logs events under `asphalt.v1`; add `snapshot()` returning `{installs, d1Pct, d7Pct}` and surface it behind `?debug=1`. No network. |
| **FTUE completion > 85%** (90-day table, Days 31–50) | **Adopt** | "First scored shot" is the only onboarding metric that matters and it is measurable locally. | Log `first_shot` once per install; render `ftueRate` in the debug panel. |
| **Phased roadmap with exit gates** (§2 Phase 1–5; Day 1–90) | **Adopt the shape, reject the calendar** | Gated phases are correct; "Weeks 1–4 / Months 2–4" assumes a team. | Use §3 below: three phases, each with a script-checkable PASS condition and no dates. |
| **Dual-currency economy + "pinch point"** (§3; 30–60 min habit window) | **Adopt as single-player soft currency + cosmetic-only premium currency** | Both currencies can be local. What cannot be local is *authority* over a currency someone paid for. | Two currencies in `asphalt.v1` (🪙 street coins, 💎 caps); earn-only gems; sinks = cosmetics; tune the first unlock to land at 25–60 min of play. Never sell currency — sell a named cosmetic with a fixed price. |
| **Remote config / economy JSON** (§3 "Remote Config & Feature Flags") | **Adopt as a static versioned file** | A file on the same origin is remote config with zero infrastructure, and it works offline once cached. | `content/economy_v1.json` + `content/liveops_v1.json`, fetched once, validated against a hand-rolled schema, falling back to values embedded in `systems.js`. A malformed file must not brick the game. |
| **LiveOps cadence: daily / 3-day / weekend** (§3 "Event Cadence Loop") | **Adopt, deterministic from the date** | No server needed if the calendar is a pure function of the local date. | `eventForDay(yyyy-mm-dd)` → hash-selected modifier from a static table; 7-day window preview. Offline-correct by construction. |
| **Player segmentation** (§3) | **Adopt as local cohort flags only** | `new / returning / at-risk` is derivable from the local log and useful for choosing which cosmetic to *show*. | Derive cohort locally; use it for message choice, never for price. |
| **Telemetry event taxonomy** (§1 "Analytics & Telemetry") | **Adopt the event names, reject the SDKs** | GameAnalytics/Amplitude/Adjust are third-party origins: they break the offline promise and add a consent burden for a single-owner hobby product. | `session_start`, `mode_start`, `run_end`, `first_shot`, `daily_claim`, `store_view`. Local only, with an explicit "telemetry off" switch. |
| **D2C web shop / no 30% tax** (§4 D "Direct-to-Consumer") | **Adopt as rationale for Stripe Payment Links, reject the "web shop"** | Payment Links need no server. A shop *tied to a player identity* does. | Keep at most 3 static Payment Links; label each as a one-time cosmetic support purchase with a stated delivery mechanism (§3 Phase 3). |
| **"Instant playable / zero install"** (§4 D) | **Adopt — already true** | This is the one structural advantage over a Unity build and it should be the headline. | Lead the page with the playable canvas, not a 3 MB hero image. |
| **Asset bundles / CDN remote content** (§3 "Addressables") | **Adopt as same-origin versioned assets** | A CDN adds an origin; Pages already is one. | Version directories (`/assets/v3/…`), immutable cache headers, SW precache manifest generated at build time. |
| **CSP + OWASP header hygiene** (§ enterprise stack §3) | **Adopt, urgently** | Cheapest real security win in the repo, and currently entirely absent at the edge (B-01). | Valid `_headers` with `#` comments; deploy on Cloudflare Pages so the file is honoured; verify with `curl -sI`. |
| **Playwright CI on every PR** (§ enterprise §3 "Automated QA") | **Adopt** | Free on public repos, and it is the only way a single owner can hold the gates in §3. | `.github/workflows/gate.yml`: axe-core, link check, offline reload, keyboard path, payload budget. |
| **Design-system tokens** (§ enterprise §1) | **Adopt the principle, reject Next/Tailwind/shadcn** | The project is one HTML file by design; a JS framework would be a regression. Tokens still pay for themselves. | Fix `design-tokens.dtcg.json` to real DTCG (`$value`/`$type`), generate the `:root` block from it, assert no token is used as a text colour below 4.5:1. |
| **"Juice": hit-stop, shake, particles** (§1 UX; §2 Phase 1) | **Adopt** | Cheapest retention lever available and partially present (`playChord`, `flashMessage`). | Add 2-frame hit-stop + 3 px shake on target hit; keep it under `prefers-reduced-motion`. |
| **JSON-LD structured data** (§ enterprise §3 SEO) | **Adopt** | `VideoGame` + `AggregateRating`-free schema gets the playable into rich results at zero cost. | One `<script type="application/ld+json">` block with `VideoGame`, `numberOfPlayers`, `gamePlatform: "Web browser"`. |
| **Error tracking** (§ enterprise §3 Sentry) | **Adopt as a local ring buffer, reject SaaS** | A 30-line `window.onerror` buffer that the user can copy out of `?debug=1` covers a single-owner product. | `__asphalt.errors()` → last 20 errors with stack + UA. |
| **ComfyUI / IP-Adapter batch asset pipeline** (§B "AI-Assisted PBR") | **Adopt offline, reject runtime** | Batch generation is fine; batch generation *on a GPU server* is not. | One local, one-off pass to emit 320/640/960 AVIF+WebP for the 6 images. Check the outputs in; no pipeline in the repo. |

### 2.2 Reject

| Guide idea (citation) | Verdict | Reason | Consequence to document |
|---|---|---|---|
| **Unity (URP) / Unreal Engine 5** (§1, §2) | **Reject** | Would discard the only zero-cost, zero-install asset the project has. The guide's own "instant playable" argument cuts against it. | Stay on HTML5 + three.js; accept the ceiling in §4. |
| **Nakama / PlayFab backend, self-hosted via Docker** (§1, §2 Phase 4, §3) | **Reject** | A server is spend, ops, and an outage surface for one owner. | No server-authoritative economy, no anti-cheat, no cross-device sync. Say so in the UI. |
| **Cloud Run + Cloud SQL + Upstash Redis** (§ enterprise §2) | **Reject** | Paid, serverful, and pointless for a static arcade. | — |
| **Modal serverless GPU: ComfyUI batch, NPC inference** (§3, §B) | **Reject** | Explicitly excluded (no GPU spend). | Assets are generated once, offline, and committed. |
| **Stripe webhooks + server-side receipt validation** (§4 "Next.js + Stripe Webhook", §3 "Server-Side IAP Receipt Validation") | **Reject** | Requires a server to receive the webhook. This is the honest constraint that makes B-06 a blocker rather than a bug. | **You cannot verify payment without a server.** Therefore do not sell in-game unlocks. Sell a fixed, public cosmetic pack (honour system, stated as such) *or* nothing. |
| **Contextual-bandit personalised pricing** (§C) | **Reject** | Needs a backend, and price differentiation on a static page for a nostalgia product is a reputational own-goal. | One price per item, for everyone. |
| **ML-Agents RL balancing / DOTS ECS / 3D Gaussian Splatting / Unity Sentis** (§B, §C) | **Reject** | Unity-only or GPU-bound; none apply to a five-game canvas arcade. | — |
| **Paid UA: Meta/TikTok CPI < $1.50, 300 ad sets** (§2 Phase 2; 90-day Days 16–30) | **Reject (spend)** | Any CPI test is money. | Substitute at $0: three 20-second vertical clips, organic distribution, watch-through and share-rate as the hook signal. |
| **Whale tiers: $49.99 bulk packs, whale/minnow segmentation** (§3) | **Reject** | No audience to segment, no server to segment it with, and it contradicts the "pass it to your kids" positioning. | Price ceiling stays at $9.99, cosmetics only. |
| **ElevenLabs live TTS / Whisper STT / Inworld NPCs** (§1, §A) | **Reject** | Paid APIs. The build already ships 49 recorded clips; use 28 of them properly (M-03/M-04). | Announcer stays recorded; captions stay local. |
| **Next.js 15 + Drizzle + Postgres + Clerk + Resend** (§ enterprise §1–2) | **Reject** | A framework migration for a single-file game is negative value. | Keep one HTML file; split only the JS that is shared (`systems.js`). |
| **"On par with top-5 grossing titles" as a plan** (§ intro) | **Reject as a plan, keep as a ceiling** | The guide itself prices it: **100M+ and 50–300+ specialists over years** (§1 "Practical Reality Check"). | See §4. |

---

## 3. Roadmap — three gated phases

Each gate is a **PASS condition a script can evaluate**. No dates: a single owner ships when the gate
is green, not when a calendar says so. Every item is zero-cost.

### Phase 1 — Playable baseline

**Goal:** the thing that already exists becomes honest, fast, and operable by every input method.

Smallest implementation:
1. `_headers` rewritten with `#` comments, deployed where it is honoured (Cloudflare Pages free tier), verified by header echo — B-01, B-02.
2. Payload: `scripts/images.mjs` (sharp, local) emits 320/640/960 AVIF+WebP for the 6 JPEGs; `<picture>` + `loading="lazy"` + `width`/`height`; drop the 21 orphan MP3s — M-02, M-03.
3. `sw.js`: precache `three.min.js` + per-mode audio chunks + the 3 in-viewport images; cache-first for `/assets/*`, network-first only for HTML — B-09, M-11.
4. Engine: `setPixelRatio(min(dpr, 1.5))` and size the renderer from the canvas's CSS box, not the constant `720×448` — M-05.
5. `tabindex="0"` on `#arcadeCanvas` + a ~40-line `keydown` map (arrows aim, Space charges/fires, Enter = quick action) + visible focus ring — B-07.
6. `role="tab"` / `aria-selected` / `aria-controls` on the five mode buttons + arrow-key navigation — B-08. Modal: `aria-labelledby`, focus-in, trap, Escape, `aria-hidden` on the shell — B-10.
7. `prefers-reduced-motion` (kill diorama drift + shake) and a default-off announcer on first run — M-12.
8. Any text below 12 px gets a floor of 12 px at ≤600 px; the two sub-4.5:1 pairs get darkened — M-08, m-02, m-03.

**Exit gate — PASS iff all hold:**
- `G1.a` 390×844 emulation: `documentElement.scrollWidth ≤ 390` **and** `#arcadeCanvas` CSS height ≥ **40%** of viewport height (currently 198/844 = 23.5%).
- `G1.b` Cold load, cache disabled, 4× CPU throttle: transfer ≤ **1,200,000 B** (from 3,090,554) and LCP ≤ **2.5 s**.
- `G1.c` Offline: after one online visit, `context.setOffline(true)` + reload → `#skully3dCanvas` exists, a synthetic drag changes `#hudScore`.
- `G1.d` Keyboard: focus reaches `#arcadeCanvas` within **12** Tab presses, and Arrow/Space produce a score change.
- `G1.e` `axe-core`: **0** critical and **0** serious violations on the default view.
- `G1.f` 60-second scripted session: **0** `console.error`, **0** responses ≥ 400, **0** requests to a non-`self` origin.
- `G1.g` Every visible text node ≥ 12 px at 390 px; every text/background pair ≥ 4.5:1.

### Phase 2 — Retention loop

**Goal:** prove that someone comes back, using only on-device data.

Smallest implementation (much of this is already in the uncommitted `assets/systems.js` — commit it, gate it):
1. `content/liveops_v1.json`: a 7-day deterministic calendar (`eventForDay(dayKey)`), plus a daily street streak claim — no network, works offline.
2. Funnel events: `session_start → mode_start → first_shot → run_end → daily_claim`, append-only, capped at N entries.
3. `__asphalt.snapshot()` → `{installs, sessions, d1Pct, d7Pct, ftueRate, medianMinutesToFirstUnlock}` rendered in a `?debug=1` panel.
4. Cosmetic sinks (already scaffolded: `cosmeticCost`, `buyCosmetic`) tuned so the first unlock lands at **25–60 minutes** of play — the guide's "pinch" window, expressed as a local curve.
5. FTUE: one-screen, no text wall, first scored shot inside 20 seconds.

**Exit gate — PASS iff all hold:**
- `G2.a` `__asphalt.snapshot()` returns all six fields and `installs ≥ 30` distinct local installs from a private test group.
- `G2.b` **D1 ≥ 40%** and **D7 ≥ 15%** (the guide's thresholds, §2 Phase 3) computed from the local log with printed denominators — not estimated.
- `G2.c` `ftueRate ≥ 85%` (first scored shot / first session).
- `G2.d` `medianMinutesToFirstUnlock` ∈ [25, 60] across 10 scripted playthroughs.
- `G2.e` With the network disabled, the daily event and streak still resolve for a fabricated date, and the calendar matches a committed fixture (`tests/liveops.fixture.json`).
- `G2.f` Existing suite still green: `node tests/systems.test.mjs` → 0 failures.

### Phase 3 — Store-ready

**Goal:** the page stops claiming things it cannot prove, and the one commerce path it keeps is defensible.

Smallest implementation:
1. Remove or reframe B-03/B-04/B-05: the revenue modeler moves out of the product page entirely (it belongs in a private planning doc); the leaderboard becomes "Your block board (this device)" with the local rows only; the submit confirmation says "saved on this device".
2. Entitlement decision, documented in-repo: either (a) no paid unlocks at all and the Stripe links come down, or (b) a fixed public cosmetic pack sold as **support**, delivered by a stated mechanism with no receipt check — and the free "taste test" path removed so the two are distinguishable.
3. `manifest.json` rebuilt: name/description 5-in-1, 192 + 512 PNG, `maskable`, `scope`, `id`, `start_url:"/"`; `<meta name="theme-color">` + `apple-touch-icon` in the head — M-09.
4. `scripts/check-claims.mjs`: greps the built HTML for `verified`, `live`, `real-time`, `$` + digits and fails on any string without a source annotation.
5. `scripts/check-links.mjs`: every `href`/`src`/`fetch` target resolves 200 on the deployed origin.

**Exit gate — PASS iff all hold:**
- `G3.a` `curl -sI` on the deployed origin returns **non-empty** `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- `G3.b` Link checker: **0** 404/405 across all `href`, `src`, and `fetch` targets.
- `G3.c` Claims checker: **0** unannotated occurrences of `verified|lifetime|live .*leaderboard|real-time` outside an explicitly labelled demo block; **0** revenue/valuation figures on the public page.
- `G3.d` Entitlement test: with `localStorage` cleared, no paid cosmetic is obtainable without the licence step — asserted in Playwright.
- `G3.e` Lighthouse PWA: `installable == true`; icon set contains 192 and 512 maskable PNGs.
- `G3.f` Every displayed price has a tested checkout link **and** a documented refund/support path in `docs/`.

---

## 4. The honest ceiling

The guide's own reality check (§1, "Practical Reality Check") prices the thing the opening prompt
asked for: **"Top-5 grossing games typically cost 100M+ and take 50–300+ specialists years to build
and maintain."** Measure this project against that sentence:

| | Top-5 grossing mobile title (per the guide) | This build |
|---|---|---|
| Build cost | **$100,000,000+** | **$0** — one owner, one HTML file, free hosting |
| People | **50–300+ specialists** | **1** |
| Runtime infrastructure | Nakama/PlayFab, Cloud Run, Cloud SQL, GPU inference | **none** — static files |
| Content volume | seasonal art, live economy, events team | 5 mini-games, 6 images, 49 (28 used) voice clips |
| Monetisation | IAP + ads + battle passes, server-validated | 3 Stripe links, unverifiable fulfilment |
| Retention bar it is judged against | D1 ≥ 40%, D7 ≥ 15% | unmeasured today; 0 telemetry in the shipped build |

**What this can become:**
- A genuinely good five-minute browser arcade that loads in under a second and works on a bus with no signal — a category top-grossing titles *structurally cannot enter*, because their install flow is an app store.
- A credible craft/portfolio artifact and a durable organic-search asset (one page, one canonical URL, `VideoGame` JSON-LD).
- A small, honest D2C cosmetic product: at $4.99 and a 1–3% conversion of even a few thousand monthly players, the realistic ceiling is **tens to low hundreds of dollars per month** — not the $13,099/mo currently printed on the page (B-05). Zero-spend acquisition means the audience is the binding constraint, not the funnel.
- The guide's retention gates are reachable *as measurements*. Hitting D1 ≥ 40% on a five-minute arcade is plausible; hitting it while carrying a 3.09 MB cold start is not.

**What it cannot become, at any amount of polish:**
- A live-service title. Without a server there is no authoritative economy, no anti-cheat, no cross-device progression, no trustworthy leaderboard, and no verifiable purchase. Every "live" surface must therefore be either local-and-labelled or deleted.
- An App Store / Play Store title with IAP. That path needs a developer account (recurring spend), receipts, and store review.
- Anything resembling the guide's 50–300-person output: seasonal content pipelines, bandit-driven pricing, RL balancing, 3DGS environments. Those are functions of headcount and GPU spend, and both are fixed at zero here.
- A business whose revenue is a multiple of its build cost. The valuation tile is fiction; the honest model is a hobby product with a tip jar.

The correct ambition, stated plainly: **be the best five-minute street-game arcade on the open web,
honest about what it is, and cheap enough to keep alive forever.** That is a real, defensible niche.
"On par with Monopoly GO!" is not, and the guide says so itself on its own first page.

---

## Appendix A — Reproduce the measurements

```bash
# payload
du -b index.html assets/three.min.js assets/arcade_3d_engine.js assets/*.jpg
ls assets/voice/*.mp3 | wc -l            # 49

# dead audio (expect 21)
python - <<'PY'
import os,re
h=open('index.html',encoding='utf-8').read()+open('assets/arcade_3d_engine.js',encoding='utf-8').read()
for f in sorted(os.listdir('assets/voice')):
    if f.endswith('.mp3') and not re.search(r"['\"]"+re.escape(f[:-4])+r"['\"]", h): print('ORPHAN',f)
PY

# live headers (expect nothing)
curl -sI https://jjordanjr74-dot.github.io/asphalt-legends-arcade/ | grep -i 'security\|frame-options\|nosniff'

# a11y / semantics
grep -c 'role="tab"' index.html          # 0
grep -ci 'keydown\|tabindex' index.html  # 0
grep -ci 'prefers-reduced-motion' index.html  # 0
grep -c 'onclick=' index.html            # 53

# 390px probe (Playwright)
#   page.setViewportSize({width:390,height:844});
#   const r = await page.locator('#arcadeCanvas').boundingBox();   // 318 x 198
#   await page.locator('#skully3dCanvas').evaluate(c => [c.width, c.height]); // 1440 x 896
```

## Appendix B — Scope limits of this audit

- **Not tested:** real-device FPS/thermal behaviour (headless rAF is throttled, so no frame-rate claim
  is made here — measure with `chrome://inspect` on the target phone); iOS Safari specifics; audio
  playback behaviour under iOS autoplay policy; Stripe Payment Link fulfilment end-to-end.
- **Not changed:** this audit modified no tracked file. `docs/ASPHALT_ENHANCEMENT_AUDIT.md` is its only
  write. (`index.html`, `assets/systems.js` and `tests/` changed during the audit window from
  concurrent work, not from here.)
- **Not proposed:** republishing, re-enabling the service worker on the default branch, or taking the
  site out of its deliberate "In development" state. That remains the owner's call alone.
