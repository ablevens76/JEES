'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SAMPLES = require('../jees_playground/js/samples.js');

const ROOT = path.resolve(__dirname, '..');
const JS_DIR = path.join(ROOT, 'jees_playground', 'js');

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Static security, offline-readiness & sample parity checks', () => {
  it('contains zero unsafe DOM sinks, eval, new Function, or network fetch() calls in playground JS', () => {
    const forbidden = [
      { re: /\.innerHTML\s*=/, name: 'innerHTML assignment' },
      { re: /\.outerHTML\s*=/, name: 'outerHTML assignment' },
      { re: /insertAdjacentHTML/, name: 'insertAdjacentHTML' },
      { re: /document\.write\s*\(/, name: 'document.write' },
      { re: /\beval\s*\(/, name: 'eval()' },
      { re: /new\s+Function\s*\(/, name: 'new Function()' },
      { re: /\bfetch\s*\(/, name: 'fetch()' }
    ];

    const files = fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js'));
    assert.ok(files.length >= 6);
    for (const file of files) {
      const src = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
      for (const rule of forbidden) {
        assert.ok(!rule.re.test(src), `Forbidden pattern (${rule.name}) found in jees_playground/js/${file}`);
      }
    }
  });

  it('keeps jees_playground/index.html free of inline script bodies and inline event handlers', () => {
    const html = readText('jees_playground/index.html');
    assert.ok(!/\son[a-z]+\s*=/i.test(html), 'No inline event handlers allowed');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'No inline <script> blocks allowed (CSP script-src self)');
  });

  it('keeps embedded JS samples byte-identical (line-normalized) to sample/ fixture files', () => {
    const csvDisk = readText('jees_playground/sample/results.csv').replace(/\r\n/g, '\n').trim();
    assert.equal(SAMPLES.RESULTS_CSV.trim(), csvDisk);

    const kvDisk = JSON.parse(readText('jees_playground/sample/kv_summary.json'));
    assert.deepEqual(SAMPLES.KV_SUMMARY_JSON, kvDisk);

    const fensDisk = readText('jees_playground/sample/fens.txt').replace(/\r\n/g, '\n').trim();
    assert.equal(SAMPLES.FENS_SAMPLE.trim(), fensDisk);
  });

  it('verifies every HTML ID referenced via $() in app.js exists in jees_playground/index.html', () => {
    const html = readText('jees_playground/index.html');
    const app = readText('jees_playground/js/app.js');
    const idRefs = new Set();
    const re = /\$\(\s*'#([a-zA-Z0-9_-]+)'\s*\)/g;
    let m;
    while ((m = re.exec(app)) !== null) {
      idRefs.add(m[1]);
    }
    assert.ok(idRefs.size > 20);
    for (const id of idRefs) {
      assert.ok(html.includes(`id="${id}"`), `Missing id="${id}" in jees_playground/index.html`);
    }
  });

  it('uses classic script tags (not type="module") so file:// works without CORS', () => {
    const html = readText('jees_playground/index.html');
    assert.ok(!/type\s*=\s*["']module["']/i.test(html), 'Avoid type="module" so file:// double-click works');
  });
});
