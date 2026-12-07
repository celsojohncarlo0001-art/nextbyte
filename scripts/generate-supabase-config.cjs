'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PRODUCTION_PROJECT_REF = 'ueapykfpzpslmchixtdl';

function fail(message) {
  throw new Error(message);
}

function validatePublicKey(key) {
  if (typeof key !== 'string' || !key || /\s/.test(key)) {
    fail('NEXTBYTE_SUPABASE_ANON_KEY must be a Supabase publishable/anon key.');
  }

  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return;

  const parts = key.split('.');
  if (parts.length === 3) {
    let payload;
    try {
      payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {}
    if (payload && payload.role === 'anon') return;
    if (payload && payload.role === 'service_role') {
      fail('NEXTBYTE_SUPABASE_ANON_KEY must not be a service-role or secret key.');
    }
  }

  fail('NEXTBYTE_SUPABASE_ANON_KEY must be a Supabase publishable/anon key.');
}

function validateProjectUrl(value, expectedProjectRef) {
  if (typeof value !== 'string' || value.trim() !== value) {
    fail('NEXTBYTE_SUPABASE_URL must be a valid Supabase project URL.');
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    fail('NEXTBYTE_SUPABASE_URL must be a valid Supabase project URL.');
  }

  if (url.username || url.password || url.search || url.hash) {
    fail('NEXTBYTE_SUPABASE_URL must not contain credentials, query parameters, or a fragment.');
  }

  if (expectedProjectRef === 'local') {
    const isLocalHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'http:' || !isLocalHost || url.port !== '54321' || !['', '/'].includes(url.pathname)) {
      fail('Local Supabase configuration must use http://localhost:54321 or http://127.0.0.1:54321.');
    }
    return url.origin;
  }

  if (
    url.protocol !== 'https:' ||
    url.hostname !== `${expectedProjectRef}.supabase.co` ||
    url.port ||
    !['', '/'].includes(url.pathname)
  ) {
    fail('NEXTBYTE_SUPABASE_URL does not match the expected Supabase project for this deployment.');
  }

  return url.origin;
}

function resolveSupabaseConfig(env) {
  const urlValue = env.NEXTBYTE_SUPABASE_URL;
  const anonKey = env.NEXTBYTE_SUPABASE_ANON_KEY;
  if (!urlValue) fail('Missing required environment variable NEXTBYTE_SUPABASE_URL.');
  if (!anonKey) fail('Missing required environment variable NEXTBYTE_SUPABASE_ANON_KEY.');

  const deployment = env.VERCEL_ENV || 'development';
  if (!['production', 'preview', 'development'].includes(deployment)) {
    fail('VERCEL_ENV must be production, preview, or development.');
  }

  let expectedProjectRef;
  if (deployment === 'production') {
    expectedProjectRef = PRODUCTION_PROJECT_REF;
    if (env.NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF && env.NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF !== expectedProjectRef) {
      fail('Production must use the configured production Supabase project.');
    }
  } else {
    expectedProjectRef = env.NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF;
    if (!expectedProjectRef) {
      fail('Missing required environment variable NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF for Preview/local builds.');
    }
    if (!/^[a-z0-9][a-z0-9-]{2,62}$/.test(expectedProjectRef)) {
      fail('NEXTBYTE_SUPABASE_EXPECTED_PROJECT_REF must be a valid Supabase project reference.');
    }
    if (expectedProjectRef === PRODUCTION_PROJECT_REF) {
      fail('Preview/local deployments must not use the production Supabase project.');
    }
    if (deployment === 'preview' && expectedProjectRef === 'local') {
      fail('Preview deployments must use a separate hosted staging Supabase project.');
    }
  }

  validatePublicKey(anonKey);
  const normalizedUrl = validateProjectUrl(urlValue, expectedProjectRef);
  const projectRef = expectedProjectRef;

  return {
    url: normalizedUrl,
    anonKey,
    environment: deployment,
    projectRef,
    expectedProjectRef,
    isStaging: deployment === 'preview' || (deployment === 'development' && projectRef !== 'local')
  };
}

function renderBrowserConfig(config) {
  return `/* Generated during the Vercel build. Do not edit or commit deployment credentials. */
window.NEXTBYTE_SUPABASE_CONFIG = Object.freeze(${JSON.stringify(config)});
window.NEXTBYTE_SUPABASE_CONFIG_ERROR = null;
`;
}

function outputPathFromArgs(args) {
  const index = args.indexOf('--output');
  if (index < 0) return path.resolve(__dirname, '..', 'supabase-config.js');
  if (!args[index + 1] || args[index + 1].startsWith('--')) fail('--output requires a file path.');
  return path.resolve(args[index + 1]);
}

function main() {
  try {
    const config = resolveSupabaseConfig(process.env);
    const outputPath = outputPathFromArgs(process.argv.slice(2));
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, renderBrowserConfig(config), { encoding: 'utf8', mode: 0o644 });
    console.log(`Generated Supabase browser config for ${config.environment} (${config.projectRef}).`);
  } catch (error) {
    console.error(`Supabase configuration build failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  PRODUCTION_PROJECT_REF,
  renderBrowserConfig,
  resolveSupabaseConfig
};
