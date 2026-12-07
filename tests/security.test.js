import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const sources = readdirSync('src').filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(`src/${f}`, 'utf8')]);
const forbidden = [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function\s*\(/, /setTimeout\s*\(\s*['"`]/];

test('no unsafe DOM or code-execution sinks in source', () => {
  for (const [file, text] of sources) {
    for (const re of forbidden) assert.ok(!re.test(text), `${file} matches ${re}`);
  }
});

test('page ships a strict Content-Security-Policy and no inline script', () => {
  const html = readFileSync('public/index.html', 'utf8');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /default-src 'none'/);
  assert.ok(!/unsafe-inline|unsafe-eval/.test(html));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(html), 'inline <script> found');
});

test('page has accessibility landmarks and a skip link', () => {
  const html = readFileSync('public/index.html', 'utf8');
  for (const needle of ['<html lang="en">', '<main', '<nav aria-label', 'class="skip"', 'role="status"', '<header', '<footer']) {
    assert.ok(html.includes(needle), `missing ${needle}`);
  }
});

test('the DOM helper refuses event-handler attributes passed as strings', async () => {
  globalThis.document = {
    createElement: () => ({ setAttribute() {}, addEventListener() {}, append() {} }),
    createTextNode: (t) => t,
  };
  globalThis.Node = class {};
  const { h } = await import('../src/dom.js');
  assert.throws(() => h('div', { onclick: 'alert(1)' }), /not allowed/);
  assert.throws(() => h('div', { style: 'x' }), /not allowed/);
  assert.doesNotThrow(() => h('div', { class: 'ok', 'aria-label': 'x' }, 'text'));
});
