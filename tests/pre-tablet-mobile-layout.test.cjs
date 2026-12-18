'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

// Validate every inline script after the historical layout file is restored.
for (const match of html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script>/gi)) {
  if (!/\\bsrc\\s*=/.test(match[1])) new Function(match[2]);
}

// The restored baseline predates all tablet-era and later override layers.
for (const styleId of [
  'nextbyte-tablet-optimization-v1',
  'nextbyte-tablet-layout-actual-overrides-v2',
  'nextbyte-chat-content-sizing-v2',
  'nextbyte-chat-preview-fit-v3',
  'nextbyte-mobile-layout-refinement-v1',
  'nb-mobile-compact-system-v1'
]) {
  assert.ok(!html.includes('id="' + styleId + '"'), styleId + ' must remain absent from the restored layout');
}
assert.ok(html.includes('/* ---------- CHAT ---------- */'), 'original shared chat layout remains present');
assert.match(sw, /const CACHE_VERSION = ['"]nextbyte-pwa-v60-pre-tablet-mobile-baseline['"]/, 'installed PWAs receive the restored app shell');
console.log('PASS inline scripts parse');
console.log('PASS pre-tablet mobile layout is restored');
console.log('PASS tablet-era and later layout override layers are absent');
console.log('PASS PWA shell cache is refreshed');
