/*
 * Ältere Fernseher (z.B. Hisense VIDAA U2–U4) haben alte Browser.
 * Dieser Test stellt sicher, dass der App-Code reines ES5 ist
 * (kein let/const, keine Pfeilfunktionen, keine Template-Strings …).
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const JS_DIR = path.join(__dirname, '..', 'app', 'js');

for (const file of fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js'))) {
  test(`app/js/${file} ist ES5`, () => {
    const code = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
    assert.doesNotThrow(() => acorn.parse(code, { ecmaVersion: 5, sourceType: 'script' }));
  });
}

test('app/js nutzt keine neueren Browser-Funktionen', () => {
  const banned = [
    /\.includes\(/, /\.startsWith\(/, /\.endsWith\(/, /\.find\(/, /\.findIndex\(/,
    /Object\.assign\(/, /Array\.from\(/, /\bfetch\(/, /\bPromise\b/, /\.padStart\(/, /\.repeat\(/
  ];
  for (const file of fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(JS_DIR, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const re of banned) {
      assert.ok(!re.test(code), `${file} verwendet ${re} (auf alten Fernsehern nicht verfügbar)`);
    }
  }
});

test('mitgelieferte hls.js-Version ist ES5', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'hls.min.js'), 'utf8');
  assert.doesNotThrow(() => acorn.parse(code, { ecmaVersion: 5, sourceType: 'script' }));
});
