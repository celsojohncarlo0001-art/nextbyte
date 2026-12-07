'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  renderBrowserConfig,
  resolveSupabaseConfig
} = require('./generate-supabase-config.cjs');

const ROOT = path.resolve(__dirname, '..');
const STATIC_FILES = [
  'index.html',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'nextbyte-background.png',
  'nextbyte-dark-mode-background.png',
  'room-offline.js',
  'sw.js'
];

function outputDirectoryFromArgs(args) {
  const index = args.indexOf('--output-dir');
  if (index < 0) return path.join(ROOT, 'public');
  if (!args[index + 1] || args[index + 1].startsWith('--')) {
    throw new Error('--output-dir requires a directory path.');
  }
  const outputPath = path.resolve(args[index + 1]);
  if (outputPath === ROOT || ROOT.startsWith(outputPath + path.sep)) {
    throw new Error('Build output directory must not be the project root or one of its parent directories.');
  }
  return outputPath;
}

function buildStaticSite(args, env = process.env) {
  const config = resolveSupabaseConfig(env);
  const outputDirectory = outputDirectoryFromArgs(args);

  fs.mkdirSync(outputDirectory, { recursive: true });
  for (const relativePath of STATIC_FILES) {
    const sourcePath = path.join(ROOT, relativePath);
    if (!fs.statSync(sourcePath).isFile()) {
      throw new Error(`Required static website file is missing: ${relativePath}`);
    }
    fs.copyFileSync(sourcePath, path.join(outputDirectory, relativePath));
  }

  fs.writeFileSync(
    path.join(outputDirectory, 'supabase-config.js'),
    renderBrowserConfig(config),
    { encoding: 'utf8', mode: 0o644 }
  );
  return { outputDirectory, projectRef: config.projectRef, environment: config.environment };
}

function main() {
  try {
    const result = buildStaticSite(process.argv.slice(2));
    console.log(`Built NEXTBYTE static site for ${result.environment} (${result.projectRef}) into ${result.outputDirectory}.`);
  } catch (error) {
    console.error(`NEXTBYTE static build failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { STATIC_FILES, buildStaticSite };
