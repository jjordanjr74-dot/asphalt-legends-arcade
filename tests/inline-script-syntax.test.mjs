/**
 * Every inline <script> block in index.html must parse.
 *
 * Added 2026-12-23 because the unit gate never loads the page: a syntax error in an
 * inline block would ship green through `node --test` (which only reads the file as
 * text) and only surface as a dead canvas in a browser. The browser release gate
 * covers behaviour, but it needs puppeteer-core and a display; this is the cheap
 * always-on floor.
 *
 * Run: node --test tests/inline-script-syntax.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');

function inlineBlocks(source) {
  const blocks = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(source)) !== null) blocks.push(m[1]);
  return blocks;
}

test('every inline script in index.html parses as a classic script', () => {
  const blocks = inlineBlocks(html);
  assert.ok(blocks.length > 0, 'index.html must carry at least one inline script');
  blocks.forEach((code, i) => {
    assert.doesNotThrow(
      () => new vm.Script(code, { filename: `index.html:inline-script-${i + 1}` }),
      `inline script #${i + 1} does not parse`
    );
  });
});

test('the locator itself can fail (planted-defect proof)', () => {
  const broken = '<script>\nfunction ok() {}\nfunction bad( {\n</script>';
  assert.throws(() => new vm.Script(inlineBlocks(broken)[0], { filename: 'planted' }));
});
