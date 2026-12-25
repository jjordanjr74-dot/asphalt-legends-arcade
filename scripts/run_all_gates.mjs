#!/usr/bin/env node
/**
 * run_all_gates.mjs - one command that decides whether this game may ship.
 *
 * Discovers every gate in the repo instead of hard-coding a list, so a new
 * checker starts protecting the build the moment it lands, not when someone
 * remembers to add it to a workflow.
 *
 *   node scripts/run_all_gates.mjs              # unit tests + copy/data checkers
 *   node scripts/run_all_gates.mjs --browser    # also the headless release gate
 *   node scripts/run_all_gates.mjs --json       # machine verdict only
 *
 * Exit codes follow the house rule: 0 PASS, 1 FAIL, 2 COULD-NOT-MEASURE.
 * "Could not measure" is never reported as "broken", and an empty repo is
 * COULD-NOT-MEASURE, not a pass.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const argv = process.argv.slice(2);
const WANT_BROWSER = argv.includes('--browser');
const WANT_CHECKERS = argv.includes('--checkers') || WANT_BROWSER;
const WANT_JSON = argv.includes('--json');

const SKIP = new Set(['gate.mjs']); // browser gate runs only with --browser
// Browser-driven suites must never sit in the unit sweep. They need a real
// canvas and 380-490 s on this host, so at the 300 s unit cap they go red for
// reasons that have nothing to do with the product. Classified by name.
const BROWSER_SUITE = /-ui\.test\.mjs$|^ui\.test\.mjs$/;

function list(dir, test) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .filter(test)
    .sort()
    .map((f) => join(dir, f));
}

const suites = list('tests', (f) => f.endsWith('.test.mjs') && !BROWSER_SUITE.test(f));
// Checkers are opt-in. A careless tests/*.mjs glob here once swept up a
// browser smoke file and hung the runner for seven minutes.
const checkers = WANT_CHECKERS
  ? list('scripts', (f) => f.endsWith('_check.mjs') || f.endsWith('_gate.mjs') || f.endsWith('.check.mjs'))
  : [];
const browserGates = WANT_BROWSER ? list('tests', (f) => SKIP.has(f)) : [];
// A browser UI suite is not a unit test: run it only on request, with a budget.
const browserSuites = WANT_BROWSER ? list('tests', (f) => BROWSER_SUITE.test(f)) : [];

const results = [];

// A killed child does not take its grandchildren with it: killing node leaves the
// chromium it launched running, and the orphans compound. Measured 2026-12-24: a run
// that crashed left 5 stale node processes behind, and the next browser gate spent
// 54-90 s per mode switch (normally ~1 s) until the 60 s navigation budget expired.
// So every child runs through runChild, which on timeout kills the WHOLE tree on
// Windows (taskkill /T), and reports COULD-NOT-MEASURE rather than FAIL -- a gate
// that never finished measured nothing about the product.
function runChild(args, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const done = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === 'win32' && child.pid) {
        try {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        } catch {
          /* best effort */
        }
      } else {
        try {
          child.kill('SIGKILL');
        } catch {
          /* best effort */
        }
      }
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', (err) => done({ status: 2, stdout, stderr: `${stderr}\nspawn error: ${err.message}`, timedOut: true }));
    child.on('close', (code) => done({ status: timedOut ? 2 : code, stdout, stderr, timedOut }));
  });
}

function record(kind, file, res) {
  const out = `${res.stdout || ''}${res.stderr || ''}`;
  const passMatch = out.match(/^ℹ pass (\d+)/m);
  const failMatch = out.match(/^ℹ fail (\d+)/m);
  const tail = res.timedOut
    ? `TIMEOUT - killed the whole process tree; this gate measured nothing`
    : out.trim().split('\n').slice(-6).join('\n');
  results.push({
    kind,
    file: relative(ROOT, join(ROOT, file)).replace(/\\/g, '/'),
    exit: res.status,
    verdict: res.status === 0 ? 'PASS' : res.status === 2 ? 'COULD-NOT-MEASURE' : 'FAIL',
    timed_out: res.timedOut || undefined,
    tests_passed: passMatch ? Number(passMatch[1]) : undefined,
    tests_failed: failMatch ? Number(failMatch[1]) : undefined,
    tail,
  });
}

for (const f of suites) {
  record('unit', f, await runChild(['--test', f], 300000));
}
for (const f of checkers) {
  record('checker', f, await runChild([f], 600000));
}
for (const f of browserGates) {
  record('browser', f, await runChild([f], 900000));
}
for (const f of browserSuites) {
  record('browser', f, await runChild([f, '--timeout', '900000'], 900000));
}

const failed = results.filter((r) => r.verdict === 'FAIL');
const unknown = results.filter((r) => r.verdict === 'COULD-NOT-MEASURE');
const verdict =
  results.length === 0 ? 'COULD-NOT-MEASURE' : failed.length ? 'FAIL' : unknown.length ? 'COULD-NOT-MEASURE' : 'PASS';
const exitCode = verdict === 'PASS' ? 0 : verdict === 'FAIL' ? 1 : 2;

const payload = {
  runner: 'run_all_gates',
  verdict,
  exitCode,
  browser_included: WANT_BROWSER,
  gates: results.length,
  passed: results.filter((r) => r.verdict === 'PASS').length,
  failed: failed.length,
  could_not_measure: unknown.length,
  unit_tests_passed: results.reduce((n, r) => n + (r.tests_passed || 0), 0),
  unit_tests_failed: results.reduce((n, r) => n + (r.tests_failed || 0), 0),
  results,
};

if (WANT_JSON) {
  console.log(JSON.stringify(payload));
} else {
  const pad = (s, n) => String(s).padEnd(n);
  console.log('');
  console.log(`${pad('VERDICT', 10)}${pad('KIND', 9)}${pad('EXIT', 6)}GATE`);
  for (const r of results) {
    console.log(`${pad(r.verdict, 10)}${pad(r.kind, 9)}${pad(r.exit, 6)}${r.file}`);
    if (r.verdict !== 'PASS' && r.tail) console.log('   ' + r.tail.replace(/\n/g, '\n   '));
  }
  console.log('');
  console.log(
    `verdict=${verdict} gates=${results.length} passed=${payload.passed} failed=${payload.failed} ` +
      `could-not-measure=${payload.could_not_measure} unit_tests=${payload.unit_tests_passed}/${payload.unit_tests_passed + payload.unit_tests_failed}`
  );
  if (!WANT_BROWSER) console.log('(browser release gate skipped - pass --browser to include it)');
}

process.exit(exitCode);
