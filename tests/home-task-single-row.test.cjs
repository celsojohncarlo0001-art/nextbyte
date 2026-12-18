'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (!/\bsrc\s*=/.test(match[1])) new Function(match[2]);
}
assert.ok(html.includes('class="nb-home-actions-row"'), 'Home quick actions use a dedicated row');
assert.ok(html.includes('class="nb-home-summary-row"'), 'Home time and task metrics use a dedicated row');
assert.ok(html.includes('class="nb-task-summary-row"'), 'Tasks deadline metrics use a dedicated row');
assert.ok(html.includes('Due this week'), 'middle Tasks metric clearly identifies the weekly due date range');
assert.ok(html.includes('id="nb-home-task-single-row-ui-v1"'), 'single-row styling layer exists');
assert.ok(html.includes('grid-template-columns:repeat(3,minmax(0,1fr))!important'), 'all three tiles remain on one row on mobile');
assert.ok(html.includes('@media(max-width:360px)'), 'narrow-phone spacing is tuned separately');
assert.match(sw, /const CACHE_VERSION = ['"]nextbyte-pwa-v61-home-task-single-row['"]/, 'PWA cache refresh is applied');
console.log('PASS inline scripts parse');
console.log('PASS Home quick actions remain in one row');
console.log('PASS Home summary metrics remain in one row');
console.log('PASS Tasks deadline metrics remain in one row');
console.log('PASS narrow mobile spacing and PWA cache refresh');
