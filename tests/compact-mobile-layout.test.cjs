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
assert.ok(html.includes('id="nb-mobile-compact-system-v1"'), 'compact mobile sizing layer exists');
assert.ok(html.includes('grid-template-columns:repeat(3,minmax(0,1fr))'), 'home actions and summary tiles use compact three-column grids');
assert.ok(html.includes('grid-column:auto; min-height:54px;'), 'Quick Lock-In remains beside Plan Day and Join Room');
assert.ok(html.includes('word-break:break-word'), 'long chat preview content wraps within the mobile frame');
assert.ok(html.includes('.nb-room-chat-messages>.msg{width:100%!important;max-width:100%!important;min-width:0!important;flex:0 1 auto!important;box-sizing:border-box!important}'), 'chat message rows cannot exceed the chat viewport');
assert.ok(html.includes('flex:1 1 0%!important;width:0!important;max-width:calc(100% - 39px)!important;'), 'chat text columns shrink beside the avatar');
assert.ok(html.includes('overflow-wrap:anywhere!important;word-break:break-word!important;white-space:normal!important;'), 'chat text and long tokens wrap within message bubbles');
assert.ok(html.includes('max-width:100%; min-width:0'), 'cards and controls are constrained to the phone frame');
assert.match(sw, /const CACHE_VERSION = ['"]nextbyte-pwa-v59-mobile-layout-refinement['"]/, 'PWA cache version is refreshed');
console.log('PASS inline scripts parse');
console.log('PASS compact three-action Home row');
console.log('PASS compact summary cards');
console.log('PASS chat and component overflow guards');
console.log('PASS PWA cache version');
