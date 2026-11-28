'use strict';

/*
 * Makes the APK downloadable from the deployed server.
 *
 * Render (and most PaaS hosts) only deploy this repository, so the APK must
 * live inside it. This script copies the Gradle output to
 * server/public/zeroagent.apk, which config.js prefers over the build folder.
 *
 *   node tools/prepare_apk.js
 *
 * Exits 0 without a copy when the APK is already committed, so a build step
 * never fails on a host that has no Android SDK (Render builds have none).
 */

const fs = require('fs');
const path = require('path');

const serverRoot = path.resolve(__dirname, '..');
const bundled = path.join(serverRoot, 'public', 'zeroagent.apk');
const gradleOutput = path.join(
  serverRoot,
  '..',
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'debug',
  'app-debug.apk',
);

function sizeOf(file) {
  const stat = fs.statSync(file);
  return `${(stat.size / 1024 / 1024).toFixed(2)} MB`;
}

if (fs.existsSync(bundled)) {
  console.log(`[prepare_apk] using bundled APK: public/zeroagent.apk (${sizeOf(bundled)})`);
  process.exit(0);
}

if (fs.existsSync(gradleOutput)) {
  fs.copyFileSync(gradleOutput, bundled);
  console.log(`[prepare_apk] copied Gradle output -> public/zeroagent.apk (${sizeOf(bundled)})`);
  process.exit(0);
}

console.warn('[prepare_apk] no APK found (public/zeroagent.apk or Gradle output).');
console.warn('[prepare_apk] run scripts/build-apk.bat on a machine with the Android SDK,');
console.warn('[prepare_apk] then commit server/public/zeroagent.apk so the live server can serve it.');
process.exit(0);
