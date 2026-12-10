'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const offline = fs.readFileSync(path.join(root, 'room-offline.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261210075919_fix_room_message_outbox_and_private_links.sql'), 'utf8');

assert.match(html, /m\.kind==='link'\|\|m\.kind==='file'/, 'room chat includes shared links and external file links');

const previewStyleStart = html.indexOf('.nb-room-file-actions [data-note-action="preview"]{');
const previewStyleEnd = html.indexOf('}', previewStyleStart);
const previewStyle = html.slice(previewStyleStart, previewStyleEnd + 1);
assert.notEqual(previewStyleStart, -1, 'shared-note Preview style exists');
assert.match(previewStyle, /background-color:var\(--primary\)!important;/,
  'shared-note Preview action has a visible primary background');
assert.match(previewStyle, /color:var\(--on-primary\)!important;/,
  'shared-note Preview action has readable text');

const replaceStyleStart = html.indexOf('.nb-room-file-actions [data-note-action="replace"]{');
const replaceStyleEnd = html.indexOf('}', replaceStyleStart);
const replaceStyle = html.slice(replaceStyleStart, replaceStyleEnd + 1);
assert.notEqual(replaceStyleStart, -1, 'shared-note Replace file style exists');
assert.match(replaceStyle, /background-color:var\(--secondary\)!important;/,
  'shared-note Replace file action has a visible secondary background');
assert.match(replaceStyle, /color:var\(--fg\)!important;/,
  'shared-note Replace file action has readable text');
assert.match(html, /function safeRoomMessageHref\(value\)/, 'shared-link renderer validates destination URLs');
assert.match(html, /url\.protocol==='https:'\|\|url\.protocol==='http:'/,
  'shared-link renderer only permits HTTP and HTTPS destinations');

const start = html.indexOf('function safeRoomMessageHref(value){');
const end = html.indexOf('\nfunction shareRoomLink(id)', start);
assert.notEqual(start, -1, 'safe room-link renderer exists');
assert.notEqual(end, -1, 'safe room-link renderer has a clear boundary');
const renderer = new Function('esc', 'location', 'URL',
  html.slice(start, end) + '\nreturn roomMessageHtml;'
)(value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]), { origin: 'https://nextbyte.example' }, URL);

const rendered = renderer({ kind: 'link', title: 'Course video', url: 'https://youtu.be/example', text: 'Course video' });
assert.match(rendered, /Course video/, 'shared link title is shown in the chat bubble');
assert.match(rendered, /href="https:\/\/youtu\.be\/example"/, 'shared link is clickable');
assert.doesNotMatch(renderer({ kind: 'link', title: 'Unsafe', url: 'javascript:alert(1)' }), /href=/,
  'unsafe URL schemes are not rendered as clickable links');

assert.match(offline, /client_mutation_id:item\.clientMutationId/,
  'queued messages use their idempotency key');
assert.match(offline, /Supabase did not confirm the room message/,
  'queued message is retained unless Supabase confirms it');
assert.match(offline, /console\.warn\('Room synchronization remains pending:',error\);continue;/,
  'a failed queue item does not block later independent messages');

assert.match(migration, /ADD COLUMN IF NOT EXISTS client_mutation_id uuid/,
  'migration adds the missing outbox idempotency column');
assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS study_room_messages_user_client_mutation_uidx/,
  'migration adds the unique key required by message upsert');
assert.match(migration, /'link',[\s\S]*'file'/,
  'private-room activity validation permits link and external file-link messages');

console.log('PASS shared links and file links render in chat');
console.log('PASS only safe HTTP(S) links are clickable');
console.log('PASS queued messages require Supabase confirmation');
console.log('PASS failed queue items do not block later messages');
console.log('PASS database migration supports idempotent room-message upserts');
