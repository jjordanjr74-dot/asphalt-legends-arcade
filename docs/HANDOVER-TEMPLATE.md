# HANDOVER SHEET — <build name> @ <commit sha> — <date>

Filled in by whoever finished the work. It exists to stop anyone (including an AI) claiming a build is
ready. Two rules make it honest:

1. Every line of the brief gets a status. There is no "mostly done".
2. The last line is always there and always says the truth: **Not yet played by a person.**

## What was asked (one line per requirement, in the owner's own words)

| # | Requirement (verbatim) | Status | Evidence |
|---|------------------------|--------|----------|
| 1 | | BUILT / MISSING / BROKEN / NOT ASSESSED | command + output, or the screenshot path |
| 2 | | | |

Status meanings, fixed:
- **BUILT** — observed working in a real run, with the command and its output quoted here.
- **MISSING** — not implemented. Say what is left, in one line.
- **BROKEN** — implemented but observed failing. Quote the failure, not a summary of it.
- **NOT ASSESSED** — could not be checked on this machine (no display/GPU/profile/etc). Never rounded up to BUILT.

## What the gates said (paste, do not paraphrase)

```
node scripts/run_all_gates.mjs --checkers
<verdict line>

node --test tests/*.test.mjs
<pass/fail counts>

node tests/<ui>.test.mjs --timeout 900000
<per-check lines + final verdict + exit code>
```

## What was measured about the player experience

- Journey tested: `<before state>` -> `<input>` -> `<after state>`, restarted in the same tab, repeated.
- One press counts once: `yes/no` + how it was measured.
- Viewports exercised: `1280x720`, `1024x600`, `390x844`, `844x390`.
- Anything that only a person can judge is listed here as unknown, not guessed:

| Question only a human can answer | Status |
|---|---|
| Is it fun in the first 60 seconds? | NOT ASSESSED |
| Is the difficulty curve right for the age band? | NOT ASSESSED |
| Does the audio sit under the voice without fighting it? | NOT ASSESSED |

## Known gaps, stated plainly

- <gap> — <what it costs if shipped>
- <gap>

## Verdict

- Gates: `PASS / FAIL / COULD-NOT-MEASURE` — <one line>
- Live-eligible: **NO** unless the owner's `live-approved` tag exists on this exact commit
  (`python scripts/publish_gate.py check --rev HEAD`).
- **Not yet played by a person.**
