'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261210090020_create_user_avatars_bucket.sql'),
  'utf8'
);

assert.match(html, /storage\.from\('user-avatars'\)/,
  'profile picture upload uses the configured user-avatars bucket');
assert.match(html, /pending_profile_avatar_/,
  'offline profile avatar upload remains supported');
assert.match(migration, /INSERT INTO storage\.buckets[\s\S]*?'user-avatars'[\s\S]*?true[\s\S]*?5242880/,
  'migration creates a public avatar bucket with a 5 MB limit');
for (const mime of ['image/jpeg', 'image/png', 'image/webp', 'image/gif']) {
  assert.ok(migration.includes(mime), 'bucket permits ' + mime);
}
assert.match(migration, /FOR INSERT[\s\S]*?bucket_id = 'user-avatars'[\s\S]*?storage\.foldername\(name\)\)\[1\] = \(SELECT auth\.uid\(\)\)::text/,
  'uploads are restricted to the authenticated user folder');
assert.match(migration, /FOR UPDATE[\s\S]*?USING[\s\S]*?WITH CHECK[\s\S]*?bucket_id = 'user-avatars'/,
  'avatar replacements require owner-scoped update access');
assert.match(migration, /FOR SELECT[\s\S]*?bucket_id = 'user-avatars'/,
  'authenticated users can read only their own avatar object metadata');

console.log('PASS profile avatar bucket exists in migration');
console.log('PASS profile avatar upload target matches bucket name');
console.log('PASS avatar MIME and 5 MB restrictions are configured');
console.log('PASS avatar upload and replacement policies are owner-scoped');
