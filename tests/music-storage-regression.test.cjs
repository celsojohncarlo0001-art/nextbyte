'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261210090954_create_user_music_bucket.sql'),
  'utf8'
);

assert.match(html, /var NB_MUSIC_BUCKET='user-music';/,
  'music client uses the user-music bucket');
assert.match(html, /var NB_MUSIC_MAX_BYTES=50\*1024\*1024;/,
  'music client upload limit is 50 MB');
assert.match(migration, /'user-music',[\s\S]*?false,[\s\S]*?52428800/,
  'music bucket is private and has a 50 MB limit');
for (const mime of ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/opus', 'audio/flac', 'application/octet-stream']) {
  assert.ok(migration.includes(mime), 'music bucket permits ' + mime);
}
for (const operation of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
  assert.match(migration, new RegExp('FOR ' + operation),
    'music storage has ' + operation + ' policy');
}
assert.match(migration, /bucket_id = 'user-music'[\s\S]*?storage\.foldername\(name\)\)\[1\] = \(SELECT auth\.uid\(\)\)::text/,
  'music storage policies restrict objects to the authenticated user folder');
assert.match(html, /if\(!Number\(file\.size\)\)\{skippedEmpty\.push\(file\.name\);continue;\}/,
  'empty picker results are detected before caching or uploading');
assert.match(html, /The selected or downloaded file contains no readable data\./,
  'empty file error is accurately worded');
assert.match(html, /Download them to this device before uploading\./,
  'empty cloud-placeholder files get actionable guidance');
assert.doesNotMatch(html, /Could not save music:[^\n]*Check the music bucket setup/,
  'music upload errors no longer blame bucket setup for every failure');

console.log('PASS private user-music bucket configuration');
console.log('PASS 50 MB audio MIME restrictions');
console.log('PASS owner-scoped read, upload, update, and delete policies');
console.log('PASS empty file picker results are handled before upload');
console.log('PASS music upload errors report the actual failure');
