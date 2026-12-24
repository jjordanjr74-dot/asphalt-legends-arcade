#!/usr/bin/env node
/**
 * publish_gate.check.mjs — puts the owner-approval publish gate under the release runner.
 *
 * scripts/publish_gate.py is the lock, but `run_all_gates.mjs` only discovers *.mjs, so
 * the lock was never actually part of "green". This wrapper makes it a gate like any
 * other: its `selftest` must prove the gate can refuse (including a branch carrying the
 * approval name) and the live repo must currently be un-approved.
 *
 * Exit: 0 clean, 1 drift/failure, 2 could-not-measure.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.dirname(HERE);
const PY = process.env.PYTHON || 'python';
const SCRIPT = path.join(HERE, 'publish_gate.py');

const run = (args) =>
  spawnSync(PY, [SCRIPT, ...args], { cwd: REPO, encoding: 'utf8' });

const selftest = run(['selftest']);
const tail = (r) => `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-3).join(' | ');
if (selftest.status !== 0) {
  console.log(`publish_gate selftest FAILED: ${tail(selftest)}`);
  process.exit(selftest.status === null ? 2 : 1);
}
console.log(`publish_gate selftest: ${tail(selftest)}`);

// The live state is expected to be REFUSED while no owner tag exists. Refusal here is
// not a failure of the suite — it is the gate working. A pass would mean the repo is
// already cleared for publish, which must be reported loudly.
const live = run(['check', '--rev', 'HEAD']);
if (live.status === 0) {
  console.log('publish_gate live: HEAD IS APPROVED FOR PUBLISH (owner tag present)');
  process.exit(0);
}
if (live.status === 1) {
  console.log('publish_gate live: refused, as expected without an owner tag');
  process.exit(0);
}
console.log(`publish_gate live: COULD-NOT-MEASURE: ${tail(live)}`);
process.exit(2);
