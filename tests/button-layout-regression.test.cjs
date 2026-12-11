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
const cssLines = css.split(/\r?\n/).map(line => line.trim());

const buttonRule = cssLines.find(line => line.startsWith('.btn{'));
assert.ok(buttonRule, 'the shared button rule exists');
assert.ok(buttonRule.includes('white-space:nowrap'), 'button labels stay on one line');
assert.ok(buttonRule.includes('overflow-wrap:normal'), 'button words are not broken at arbitrary characters');
assert.ok(buttonRule.includes('word-break:normal'), 'button words retain normal word boundaries');
assert.ok(!buttonRule.includes('overflow-wrap:anywhere') && !buttonRule.includes('word-break:break-all'), 'the shared button rule cannot split the final character onto a new line');

const flexibleActions = cssLines.find(line => line.startsWith('.nb-record-actions .btn{'));
assert.ok(flexibleActions, 'responsive record actions retain their own wrapping rule');
assert.ok(flexibleActions.includes('white-space:normal'), 'long record-action labels may wrap within their flexible grid cell');
assert.ok(flexibleActions.includes('overflow-wrap:anywhere'), 'long record-action labels remain contained');

assert.ok(css.includes('.btn svg,.btn .icon{flex:0 0 auto;}'), 'button icons do not shrink unexpectedly');
assert.ok(html.includes('nbJoinPublicRoom') && html.includes('Join room'), 'the public-room join action remains implemented');

const roomFilePickerButtons = html.match(/onclick="nbChooseRoomFile\\(/g) || [];
assert.equal(roomFilePickerButtons.length, 4, 'all room file upload buttons open the shared file picker');
assert.ok(!html.includes('onclick="nbUploadRoomFile('), 'room file buttons do not try uploading before a file is selected');
assert.ok(html.includes('window.nbChooseRoomFile = function (roomId) {'), 'the room file picker and retry handler exists');
assert.ok(html.includes("roomInput.addEventListener('change'") && html.includes('window.nbUploadRoomFile(roomId);'), 'choosing a valid file starts the upload');

assert.ok(sw.includes('nextbyte-pwa-v46-button-text-wrap'), 'the PWA app-shell cache is versioned for the repaired button stylesheet');
console.log('PASS shared button labels do not split words');
console.log('PASS flexible record actions retain intentional responsive wrapping');
console.log('PASS button icons retain their size');
console.log('PASS public room join action remains present');
console.log('PASS room file buttons open the picker and upload after selection');
console.log('PASS PWA cache version is bumped for installed clients');
