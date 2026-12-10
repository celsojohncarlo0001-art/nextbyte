'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const clientStart = html.indexOf('var dbClient=');
const migrationStart = html.indexOf('var SUPABASE_AUTH_STORAGE_KEY=');
const migrationEnd = html.indexOf('var dbClient=', migrationStart);

assert.notEqual(clientStart, -1, 'Supabase client initialization exists');
assert.notEqual(migrationStart, -1, 'session migration exists');
assert.ok(migrationStart < migrationEnd, 'old tab session is migrated before Supabase initializes');
assert.match(html, /createClient\(SUPABASE_URL,SUPABASE_ANON_KEY,\{auth:\{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:window\.localStorage\}\}\)/,
  'Supabase persists auth sessions in browser localStorage and refreshes tokens');
assert.match(html, /window\.sessionStorage\.getItem\(SUPABASE_AUTH_STORAGE_KEY\)/,
  'existing tab-only sessions are detected during upgrade');
assert.match(html, /window\.localStorage\.setItem\(SUPABASE_AUTH_STORAGE_KEY,_tabSession\)/,
  'existing tab-only sessions are migrated without overwriting a persistent session');
assert.match(html, /window\.sessionStorage\.removeItem\(SUPABASE_AUTH_STORAGE_KEY\)/,
  'the migrated temporary copy is removed');
assert.doesNotMatch(html, /localStorage\.removeItem\(legacyAuthKey\)/,
  'startup does not delete a previously persistent Supabase session');
assert.match(html, /function clearSupabaseSessionCache\(\)\{\s*try\{var authKey=supabaseAuthStorageKey\(\);if\(authKey\)window\.localStorage\.removeItem\(authKey\);/,
  'explicit local sign-out clears the persistent session');
assert.match(html, /var result=await dbClient\.auth\.getSession\(\);[\s\S]{0,900}loadAuthenticatedWorkspace\(result\.data\.session\.user\)/,
  'app startup restores the saved Supabase session and workspace');

console.log('PASS persistent Supabase auth uses localStorage');
console.log('PASS previous tab-only session migrates before client initialization');
console.log('PASS startup no longer deletes persistent auth tokens');
console.log('PASS explicit sign-out clears the persistent session');
console.log('PASS app bootstrap restores the saved session and workspace');
