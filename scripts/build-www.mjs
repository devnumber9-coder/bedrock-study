// Copies the web app into www/ for the Android build (Capacitor).
// The Android app carries every file inside it, so it needs no website and no service worker.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const FILES = ['index.html', 'privacy.html', 'engine.js', 'pack.json', 'pack-core1.json', 'campaigns.json', 'manifest.webmanifest'];
const DIRS = ['fonts', 'icons'];

rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of FILES) cpSync(f, 'www/' + f);
for (const d of DIRS) cpSync(d, 'www/' + d, { recursive: true });

// The service worker only matters on the website. Inside the app every file is already on the phone.
const SW = /<script>if \('serviceWorker' in navigator[^<]*<\/script>\n?/;
let html = readFileSync('www/index.html', 'utf8');
if (!SW.test(html)) throw new Error('service worker line not found in index.html; update scripts/build-www.mjs');
html = html.replace(SW, '');
writeFileSync('www/index.html', html);
console.log('www/ ready');
