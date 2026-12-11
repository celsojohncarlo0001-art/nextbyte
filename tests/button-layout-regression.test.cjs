'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

const tick = String.fromCharCode(96);
const marker = 'repairStyle.textContent = ' + tick;
const start = html.indexOf(marker);
assert.notEqual(start, -1, 'the shared responsive repair stylesheet exists');
const cssStart = start + marker.length;
const cssEnd = html.indexOf(tick + ';', cssStart);
assert.notEqual(cssEnd, -1, 'the shared responsive repair stylesheet is closed correctly');
const css = html.slice(cssStart, cssEnd);

const buttonRule = css.match(/\\.btn\\{[^}]+\\}/);
assert.ok(buttonRule, 'the shared button rule exists');
assert.match(buttonRule[0], /white-space:nowrap/, 'button labels stay on one line');
assert.match(buttonRule[0], /overflow-wrap:normal/, 'button words are not broken at arbitrary characters');
assert.match(buttonRule[0], /word-break:normal/, 'button words retain normal word boundaries');
assert.doesNotMatch(buttonRule[0], /overflow-wrap:anywhere|word-break:break-all/, 'the shared button rule cannot split the final character onto a new line');

const flexibleActions = css.match(/\\.nb-record-actions \\.btn\\{[^}]+\\}/);
assert.ok(flexibleActions, 'responsive record actions retain their own wrapping rule');
assert.match(flexibleActions[0], /white-space:normal/, 'long record-action labels may wrap within their flexible grid cell');
assert.match(flexibleActions[0], /overflow-wrap:anywhere/, 'long record-action labels remain contained');

assert.match(css, /\\.btn svg,\\.btn \\.icon\\{flex:0 0 auto;\\}/, 'button icons do not shrink unexpectedly');
assert.match(html, /nbJoinPublicRoom[\\s\\S]*?Join room/, 'the public-room join action remains implemented');
assert.match(sw, /nextbyte-pwa-v46-button-text-wrap/, 'the PWA app-shell cache is versioned for the repaired button stylesheet');
console.log('PASS shared button labels do not split words');
console.log('PASS flexible record actions retain intentional responsive wrapping');
console.log('PASS button icons retain their size');
console.log('PASS public room join action remains present');
console.log('PASS PWA cache version is bumped for installed clients');
