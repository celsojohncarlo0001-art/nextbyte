'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { STATIC_FILES, buildStaticSite } = require('../scripts/build-static-site.cjs');
const { PRODUCTION_PROJECT_REF } = require('../scripts/generate-supabase-config.cjs');

const root = path.join(__dirname, '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nextbyte-static-build-'));
const outputDirectory = path.join(tempRoot, 'public');
const syntheticKey = 'sb_publishable_synthetic_build_test_key';
const env = {
  VERCEL_ENV: 'production',
  NEXTBYTE_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
  NEXTBYTE_SUPABASE_ANON_KEY: syntheticKey
};

try {
  const result = buildStaticSite(['--output-dir', outputDirectory], env);
  assert.equal(result.outputDirectory, outputDirectory);
  assert.equal(result.projectRef, PRODUCTION_PROJECT_REF);
  assert.equal(result.environment, 'production');
  assert.ok(fs.statSync(outputDirectory).isDirectory(), 'configured output directory exists');

  for (const file of STATIC_FILES) {
    assert.ok(fs.statSync(path.join(outputDirectory, file)).isFile(), `${file} is included in output`);
  }

  const generatedConfig = fs.readFileSync(path.join(outputDirectory, 'supabase-config.js'), 'utf8');
  assert.match(generatedConfig, new RegExp(PRODUCTION_PROJECT_REF));
  assert.match(generatedConfig, new RegExp(syntheticKey));
  assert.doesNotMatch(generatedConfig, /service_role|sb_secret_/);
  assert.equal(fs.existsSync(path.join(outputDirectory, 'api', 'link-preview.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'api', 'link-preview.js')), true, 'Vercel API function remains at project root');

  const html = fs.readFileSync(path.join(outputDirectory, 'index.html'), 'utf8');
  for (const localAsset of [
    './manifest.webmanifest',
    './icon-192.png',
    './icon-512.png',
    './supabase-config.js',
    './room-offline.js',
    './sw.js',
    './nextbyte-background.png',
    './nextbyte-dark-mode-background.png'
  ]) {
    assert.ok(fs.existsSync(path.join(outputDirectory, localAsset.slice(2))), `${localAsset} exists beside index.html`);
    assert.ok(html.includes(localAsset), `${localAsset} is referenced from index.html`);
  }

  const vercelConfig = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.equal(vercelConfig.outputDirectory, 'public');
  assert.equal(vercelConfig.buildCommand, 'node scripts/build-static-site.cjs');
  console.log('PASS production output directory contains the complete static app and generated Supabase config');
  console.log('PASS root /api/link-preview function source remains available to Vercel');
  console.log('Final exit code: 0');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
