# tests/gate.mjs — headless release gate

```
node tests/gate.mjs             # gate the real build   -> exit 0 PASS / 1 FAIL / 2 COULD-NOT-MEASURE
node tests/gate.mjs --selftest   # prove the gate can go red
```

Emits exactly one JSON line on stdout. Full per-check evidence (including each
measurement payload) is written to `tests/artifacts/last-verdict.json`.

## What it asserts

1. `console-clean` — zero `console.error` / zero `pageerror` from before navigation through boot.
2. `engine-active` + `canvas-3d` + `canvas-2d` — `window.__ASPHALT_3D_ACTIVE === true` and both
   `#skully3dCanvas` (falls back to `#skly3dCanvas`) and `#arcadeCanvas` present with non-zero
   backing-store and rendered size.
3. `tabs-present` + `mode-switching` — 5 `.mode-tab` buttons; real clicks drive
   `#hudModeName` to 5 distinct labels with `.active` following the click and no errors raised.
   Tabs are clicked in the order foursquare → stoopball → marbles → jacks → skully because
   skully is already active on load, so every click is a genuine change.
4. `no-h-overflow-390x844` — fresh page at 390x844: `documentElement.scrollWidth <= clientWidth + 1`,
   measured on load and after each of the 5 modes.
5. `screenshots` — one PNG per mode in `tests/artifacts/`, verified by size + PNG signature.

Exit 2 is reserved for "could not measure" (no chromium, no server, navigation failure); it is
never reported as FAIL.

## Notes

- Server: reuses whatever answers on `--port` (default 8099) if it serves this checkout's
  `index.html`; otherwise spawns its own on that port (or an ephemeral one).
- Chromium: newest `%LOCALAPPDATA%\ms-playwright\chromium-*\chrome-win64\chrome.exe`, overridable
  with `--chrome` or `GATE_CHROME`. Headless WebGL runs on SwiftShader.
- `--selftest` boots its own server, runs the real build (must PASS), then copies `index.html` to a
  temp file in the repo root with an injected `console.error` + `throw`, and requires exit 1 / FAIL
  with the injected error surfaced. The temp file is deleted and the original is verified
  byte-identical. It passes only if all four steps pass.
- Flags: `--url`, `--base`, `--port`, `--chrome`, `--artifacts`, `--timeout`, `--verbose`.
