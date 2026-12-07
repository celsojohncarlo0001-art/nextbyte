'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const {
  PRODUCTION_PROJECT_REF
} = require('../scripts/generate-supabase-config.cjs');

const root = path.join(__dirname, '..');
const generatorPath = path.join(root, 'scripts', 'generate-supabase-config.cjs');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const runtimeStart = html.indexOf('var PRODUCTION_SUPABASE_PROJECT_REF=');
const runtimeEnd = html.indexOf('\nvar AUTH_STATE_SUBSCRIPTION=null;', runtimeStart);
assert.notEqual(runtimeStart, -1, 'Supabase runtime initialization must exist in index.html');
assert.notEqual(runtimeEnd, -1, 'Supabase runtime initialization boundary must exist in index.html');
const runtimeSource = html.slice(runtimeStart, runtimeEnd);

const production = {
  VERCEL_ENV: 'production',
  NEXTBYTE_SUPABASE_URL: `https://${PRODUCTION_PROJECT_REF}.supabase.co`,
  NEXTBYTE_SUPABASE_ANON_KEY: 'sb_publishable_synthetic_production_key'
};
const stagingRef = 'stagingproject123456789';
const staging = {
  VERCEL_ENV: 'preview',
  NEXTBYTE_SUPABASE_URL: `https://${stagingRef}.supabase.co`,
  NEXTBYTE_SUPABASE_ANON_KEY: 'sb_publishable_synthetic_staging_key',
  NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF: stagingRef
};

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nextbyte-supabase-config-'));
let failed = false;
let completed = 0;

function runGenerator(env) {
  const outputPath = path.join(tempDir, `config-${completed}.js`);
  const result = spawnSync(process.execPath, [generatorPath, '--output', outputPath], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH || '', ...env }
  });
  return { ...result, outputPath };
}

function loadRuntime(configScript) {
  const indicator = { dataset: {}, hidden: true, textContent: '', title: '' };
  const clients = [];
  const window = {
    sessionStorage: {},
    supabase: {
      createClient(url, key, options) {
        clients.push({ url, key, options });
        return { auth: {} };
      }
    }
  };
  const context = {
    URL,
    atob: (value) => Buffer.from(value, 'base64').toString('binary'),
    document: { getElementById: () => indicator },
    window
  };
  vm.createContext(context);
  if (configScript) vm.runInContext(configScript, context, { filename: 'supabase-config.js' });
  vm.runInContext(runtimeSource, context, { filename: 'index.html(supabase runtime)' });
  return { context, indicator, clients };
}

function test(name, fn) {
  completed++;
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${name}`);
    console.error(error && error.stack ? error.stack : error);
    console.error('Exit code: 1');
  }
}

try {
  test('Production build uses only the production project', () => {
    const result = runGenerator(production);
    assert.equal(result.status, 0, result.stderr);
    const script = fs.readFileSync(result.outputPath, 'utf8');
    const { context, clients } = loadRuntime(script);
    assert.equal(clients.length, 1);
    assert.equal(context.SUPABASE_URL, production.NEXTBYTE_SUPABASE_URL);
    assert.equal(context.SUPABASE_CONFIG.projectRef, PRODUCTION_PROJECT_REF);
    assert.equal(context.SUPABASE_CONFIG.isStaging, false);
    assert.equal(context.SUPABASE_ANON_KEY, production.NEXTBYTE_SUPABASE_ANON_KEY);
  });

  test('Preview build uses staging and shows its indicator', () => {
    const result = runGenerator(staging);
    assert.equal(result.status, 0, result.stderr);
    const script = fs.readFileSync(result.outputPath, 'utf8');
    const { context, indicator, clients } = loadRuntime(script);
    assert.equal(clients.length, 1);
    assert.equal(context.SUPABASE_CONFIG.projectRef, stagingRef);
    assert.equal(context.SUPABASE_CONFIG.isStaging, true);
    assert.equal(indicator.hidden, false);
    assert.equal(indicator.textContent, 'STAGING');
    assert.equal(indicator.dataset.state, 'staging');
  });

  test('Missing configuration fails the build with variable names', () => {
    const result = runGenerator({ VERCEL_ENV: 'production' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NEXTBYTE_SUPABASE_URL/);
    assert.doesNotMatch(result.stderr, /synthetic/);
  });

  test('Missing public key fails the build', () => {
    const result = runGenerator({
      VERCEL_ENV: 'production',
      NEXTBYTE_SUPABASE_URL: production.NEXTBYTE_SUPABASE_URL
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NEXTBYTE_SUPABASE_ANON_KEY/);
  });

  test('Invalid project URLs fail the build', () => {
    const result = runGenerator({ ...production, NEXTBYTE_SUPABASE_URL: 'https://not-supabase.example' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not match the expected Supabase project/);
  });

  test('Preview cannot build against the production project', () => {
    const result = runGenerator({
      ...staging,
      NEXTBYTE_SUPABASE_URL: production.NEXTBYTE_SUPABASE_URL
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not match the expected Supabase project/);
  });

  test('Preview cannot select production as its expected project', () => {
    const result = runGenerator({
      ...staging,
      NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF: PRODUCTION_PROJECT_REF
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must not use the production Supabase project/);
  });

  test('Invalid browser config prevents Supabase client initialization', () => {
    const invalidConfig = {
      url: production.NEXTBYTE_SUPABASE_URL,
      anonKey: production.NEXTBYTE_SUPABASE_ANON_KEY,
      environment: 'preview',
      projectRef: PRODUCTION_PROJECT_REF,
      expectedProjectRef: PRODUCTION_PROJECT_REF,
      isStaging: false
    };
    const { context, indicator, clients } = loadRuntime(
      `window.NEXTBYTE_SUPABASE_CONFIG = Object.freeze(${JSON.stringify(invalidConfig)});`
    );
    assert.equal(clients.length, 0);
    assert.equal(context.dbClient, null);
    assert.equal(indicator.hidden, false);
    assert.equal(indicator.dataset.state, 'error');
    assert.match(indicator.textContent, /Authentication disabled/);
  });

  test('Missing browser config prevents Supabase client initialization', () => {
    const { context, indicator, clients } = loadRuntime(null);
    assert.equal(clients.length, 0);
    assert.equal(context.dbClient, null);
    assert.equal(indicator.hidden, false);
    assert.equal(indicator.dataset.state, 'error');
  });

  test('Local Supabase configuration is supported without production fallback', () => {
    const local = {
      VERCEL_ENV: 'development',
      NEXTBYTE_SUPABASE_URL: 'http://127.0.0.1:54321',
      NEXTBYTE_SUPABASE_ANON_KEY: 'sb_publishable_synthetic_local_key',
      NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF: 'local'
    };
    const result = runGenerator(local);
    assert.equal(result.status, 0, result.stderr);
    const { context, indicator, clients } = loadRuntime(fs.readFileSync(result.outputPath, 'utf8'));
    assert.equal(clients.length, 1);
    assert.equal(context.SUPABASE_URL, local.NEXTBYTE_SUPABASE_URL);
    assert.equal(context.SUPABASE_CONFIG.projectRef, 'local');
    assert.equal(context.SUPABASE_CONFIG.isStaging, false);
    assert.equal(indicator.textContent, 'LOCAL SUPABASE');
  });

  test('Service-role keys are rejected without echoing the supplied value', () => {
    const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
    const serviceKey = `header.${payload}.signature`;
    const result = runGenerator({ ...production, NEXTBYTE_SUPABASE_ANON_KEY: serviceKey });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must not be a service-role or secret key/);
    assert.doesNotMatch(result.stderr, new RegExp(serviceKey));
  });

  test('Checked-in browser config contains no project credentials', () => {
    const sourceConfig = fs.readFileSync(path.join(root, 'supabase-config.js'), 'utf8');
    assert.doesNotMatch(sourceConfig, /https:\/\/[a-z0-9-]+\.supabase\.co/);
    assert.doesNotMatch(sourceConfig, /sb_(?:publishable|secret)_[A-Za-z0-9_-]+/);
  });

  console.log(`Supabase configuration test groups: ${completed - Number(failed)} passed, ${Number(failed)} failed.`);
  console.log(`Final exit code: ${failed ? 1 : 0}`);
  if (failed) process.exitCode = 1;
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
