# Commerce TODO — Street Classics

**Status: commerce is switched OFF on this branch.** The game is not published
(branch `main` still serves the old placeholder), so nothing in this repo may
advertise or link a checkout. This file is the restore record: the exact tiers,
prices and Payment Link URLs that were removed, and the preconditions for putting
them back.

## 1. What was removed, and from where

| File | Removed |
|---|---|
| `.well-known/mcp.json` | `offers[0..2]` (three tiers), `get_leaderboard`, `submit_score` |
| `api/tools.json` | `offers[0..2]` (three tiers, same URLs), `get_leaderboard`, `submit_score` |

Both files now carry `commerce.status = "disabled"` with a pointer back to this
file, so a machine reading them is told plainly that there is nothing to buy
instead of finding an empty list.

`get_leaderboard` and `submit_score` were removed because there is no leaderboard
service: the page writes scores to `localStorage` and its single
`fetch('/api/leaderboard')` has no route behind it (a static host answers 404).
Advertising those tools promised agents a writable board that does not exist.
Restore them only together with a real endpoint.

## 2. The exact tiers to restore

There are exactly **three** Stripe Payment Links. Stripe Payment Links are
serverless URLs, so they are preserved verbatim: re-attach them, do not recreate
them.

| Price USD | Tier title (as shipped) | Stripe Payment Link |
|---|---|---|
| 1.99 | Competitive Tournament & Streak Shield Pass | `https://buy.stripe.com/dRm5kwchtcL91L6c0N08g1u` |
| 4.99 | Founders Bottlecap, Pink Spaldeen & Neon Chalk Bundle | `https://buy.stripe.com/5kQ6oA81d26v4XiaWJ08g1v` |
| 9.99 | All-Access Street Kings VIP Club Pass | `https://buy.stripe.com/7sYcMY95hh1p75q6Gt08g1w` |

The 4.99 tier had two wordings in the two manifests; both are recorded:

- `.well-known/mcp.json`: "Founders Bottlecap, Pink Spaldeen & Neon Chalk Bundle"
- `api/tools.json`: "Founders Bottlecap, Pink Spaldeen, Aggie Marbles & Chrome Jacks Locker"

The 4.99 link id is identical in both (`5kQ6oA81d26v4XiaWJ08g1v`); only the label
drifted.

### Authority for the URLs

This table is a convenience copy. The authoritative source is git history:

```
git show 7dab194:.well-known/mcp.json | grep -o 'https://buy.stripe.com/[A-Za-z0-9]*'
git show 7dab194:index.html           | grep -o 'https://buy.stripe.com/[A-Za-z0-9]*' | sort -u
```

If this file and that command ever disagree, the command wins.

## 3. Where the links still are, and why that is not a leak

`index.html` still contains the three Payment Links, because the page has to be
able to open a checkout later. They are not reachable by a click: all eight
`buy.stripe.com` anchors now render as parent-gate buttons whose real URL lives in
a `data-checkout` attribute and is opened only after the guardian confirmation
step (see §4). No visible tier copy promises an instant purchase before that gate.

## 4. Preconditions before any tier comes back

1. **An entitlement layer exists.** The build cannot tell a buyer from a free
   click: the paid cosmetic is applied to anyone who presses the button, and
   nothing reads a receipt, token or licence. A restored link without receipt
   verification takes money for nothing. This is the hard blocker (audit B-06).
2. **The parent gate stays in front of it.** `terms.html`, `privacy.html` and
   `refund.html` exist, and the guardian confirmation step in `index.html` remains
   between the button and the Stripe URL.
3. **The product is published and honest.** The default branch serves the real
   game, and the storefront does not claim a "Live"/"Verified" leaderboard it does
   not have (audit B-03, B-04).
4. **Prices are stated once.** When the tiers return, keep price + tier name in one
   place that the page and both manifests read from; the 4.99 tier has already
   drifted between two wordings.

## 5. Also still missing — not commerce

`api/tools.json` still advertises `get_stoop_commentary` and
`generate_custom_block` as "via Vertex Gemini-4-Argon". Both need a paid model,
and there is no server, key or route behind them, so an agent that calls either
gets nothing. They were left in place here because removing them is an API-surface
decision rather than a commerce one — but they are the same class of defect and
belong on the same list (audit M-10).
