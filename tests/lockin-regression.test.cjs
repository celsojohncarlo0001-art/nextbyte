'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const serviceWorker = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const cacheVersion = serviceWorker.match(/const CACHE_VERSION = ['"]nextbyte-pwa-v(\\d+)-[a-z0-9-]+['"];/);
assert.ok(cacheVersion, 'service worker defines a versioned NEXTBYTE app-shell cache');
assert.ok(Number(cacheVersion[1]) >= 53,
  'service worker cache version includes the current Notes rich-editor refresh and later app-shell updates');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
let enhancement = null;

scripts.forEach((match, index) => {
  if (!/\bsrc\s*=/.test(match[1])) {
    new vm.Script(match[2], { filename: 'index.html:inline-script-' + (index + 1) });
  }
  if (/id=["']nextbyte-lockin-enhancements["']/.test(match[1])) enhancement = match[2];
});

assert.ok(enhancement, 'Lock-In enhancement script is present');
const helperEnd = enhancement.indexOf('(function(){');
assert.ok(helperEnd > 0, 'Pure timer helpers are defined before app integration');
const helperContext = { window: {} };
vm.runInNewContext(enhancement.slice(0, helperEnd), helperContext);

const remaining = helperContext.window.nbLockRemainingSeconds;
const validDuration = helperContext.window.nbLockDurationValid;

assert.equal(remaining({ running: true, endsAt: 10500, left: 99 }, 1000), 10,
  'running timer uses the absolute end timestamp and rounds up');
assert.equal(remaining({ running: true, endsAt: 10500, left: 99 }, 1500), 9,
  'remaining time decreases based on elapsed wall-clock time');
assert.equal(remaining({ running: false, endsAt: 10500, left: 42 }, 9000), 42,
  'paused timer retains its stored remaining time');
assert.equal(remaining({ running: true, endsAt: 500, left: 99 }, 1000), 0,
  'expired timer never reports negative time');
assert.equal(validDuration(5), true);
assert.equal(validDuration(240), true);
assert.equal(validDuration(4), false);
assert.equal(validDuration(241), false);
assert.equal(validDuration('not-a-number'), false);

assert.ok(html.includes("localStorage.setItem(userKey(),JSON.stringify(data))"),
  'active focus state is persisted in account-scoped local storage');
assert.ok(html.includes("S.focus.activeSession=(data.phase==='running'||data.phase==='break'||data.phase==='setup')?data:null"),
  'active focus state is included in the existing synchronized workspace state');
assert.ok(html.includes('window.nbLockStartBreak') && html.includes('window.nbLockStartNextFocus'),
  'optional break and next-focus actions are implemented');
assert.ok(html.includes('CURRENT FOCUS GOAL'),
  'the selected focus objective remains visible during an active session');
assert.ok(html.includes('window.nbLockToggleFullscreen') && html.includes('navigator.wakeLock.request'),
  'fullscreen and screen wake lock are optional browser integrations');
assert.ok(html.includes('Notification.requestPermission()'),
  'notification permission is requested only from the explicit user action');
assert.ok(html.includes('Focus statistics') && html.includes('DAILY ACTIVITY'),
  'Study Hub includes a focus statistics summary');
assert.ok(html.includes('RECENT SESSIONS') && html.includes('Most productive period') && html.includes('Completion rate'),
  'focus dashboard includes recent history, productive period, and completion rate');
assert.ok(html.includes('Your focus timer will continue while you use another screen'),
  'leaving an active session shows a reminder without trapping the user');
assert.ok(html.includes('A minimal focus view; you can always leave'),
  'Strict presentation explains that users can always leave');
assert.ok(!html.includes("Strict Mode is on — pause or finish your session first"),
  'active focus mode does not trap users by blocking navigation');

console.log('PASS all inline scripts parse');
console.log('PASS timestamp-based countdown remains accurate across background time');
console.log('PASS paused and expired timer calculations');
console.log('PASS custom duration validation');
console.log('PASS account-scoped and workspace active-session persistence');
console.log('PASS optional break cycle, fullscreen, wake lock, and notifications');
console.log('PASS focus statistics UI');
console.log('PASS Lock-In remains user-exitable');
