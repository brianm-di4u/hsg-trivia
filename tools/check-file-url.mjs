// Opens the game straight from disk (file://), as a player double-clicking index.html would, across
// desktop (1x + hi-DPI 2x) and mobile viewports in Day, Dusk, and Night themes with 6 seats.
// Verifies every manifest WebP (37/37, including Night/Dusk and hi-DPI board WebPs and all 6 pawns)
// decodes cleanly over file:// with zero errors and zero external requests.
//
//   node tools/check-file-url.mjs [repoDir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const GAME = path.resolve(process.argv[2] || REPO);
const MANIFEST_PATH = path.join(GAME, 'assets', 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const MANIFEST_KEYS = Object.keys(manifest).sort();
const MOBILE_DEFERRED = new Set(['board-day', 'board-night']);
const MOBILE_KEYS = MANIFEST_KEYS.filter((k) => !MOBILE_DEFERRED.has(k));
const SIX_PLAYERS = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'].map((name) => ({ kind: 'human', name }));

const { chromium } = await import(pathToFileURL(path.join(REPO, 'shared', 'test-harness', 'node_modules', 'playwright', 'index.mjs')).href);
const url = pathToFileURL(path.join(GAME, 'index.html')).href;
const browser = await chromium.launch();

async function waitArtSettled(page) {
  await page.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0, null, { timeout: 15000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const checks = [
  {
    label: '1280×800@1x (Day/Dusk/Night + hi-res)',
    contextOpts: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    expectedKeys: MANIFEST_KEYS,
    async exercise(page) {
      await page.evaluate((players) => {
        window.__game.setState({ settings: { theme: 'dusk', sound: false, motion: 'reduced', seenCoach: true, timer: 0 } });
        window.__game.newGame({ mode: 'trail', players, target: 6, seed: 11 });
      }, SIX_PLAYERS);
      await waitArtSettled(page);
      await page.setViewportSize({ width: 1600, height: 1100 });
      await page.waitForFunction(() => {
        const s = window.__game.getState().art;
        const done = (k) => s.states[k] === 'ready' || s.states[k] === 'failed';
        return s.pending === 0 && done('board-day') && done('board-night');
      }, null, { timeout: 15000 });
      await page.evaluate(() => window.__game.setState({ settings: { theme: 'dark' } }));
      await waitArtSettled(page);
    },
  },
  {
    label: '1280×800@2x (hi-DPI Day/Dusk/Night)',
    contextOpts: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
    expectedKeys: MANIFEST_KEYS,
    async exercise(page) {
      await page.evaluate(() => window.__game.setState({ settings: { theme: 'dark', sound: false, motion: 'reduced', seenCoach: true, timer: 0 } }));
      await waitArtSettled(page);
      await page.evaluate((players) => {
        window.__game.setState({ settings: { theme: 'dusk' } });
        window.__game.newGame({ mode: 'trail', players, target: 6, seed: 13 });
      }, SIX_PLAYERS);
      await waitArtSettled(page);
      await page.evaluate(() => window.__game.setState({ settings: { theme: 'dark' } }));
      await waitArtSettled(page);
    },
  },
  {
    label: '390×844@2x (mobile Day/Dusk/Night)',
    contextOpts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    expectedKeys: MOBILE_KEYS,
    async exercise(page) {
      await page.evaluate((players) => {
        window.__game.setState({ settings: { theme: 'dusk', sound: false, motion: 'reduced', seenCoach: true, timer: 0 } });
        window.__game.newGame({ mode: 'trail', players, target: 6, seed: 17 });
      }, SIX_PLAYERS);
      await waitArtSettled(page);
      await page.evaluate(() => window.__game.setState({ settings: { theme: 'dark' } }));
      await waitArtSettled(page);
    },
  },
];

let bad = 0;
let totalFailed = 0;
let totalErrors = 0;
let totalExternal = 0;
const verified = new Set();

try {
  for (const ch of checks) {
    const context = await browser.newContext(ch.contextOpts);
    const page = await context.newPage();
    const errors = [];
    const external = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) external.push(r.url()); });
    try {
      await page.goto(url);
      await waitArtSettled(page);
      await ch.exercise(page);
      const art = await page.evaluate(() => window.__game.getState().art);
      const loadedSet = new Set(art.loaded);
      for (const k of art.loaded) if (Object.hasOwn(manifest, k)) verified.add(k);
      const missing = ch.expectedKeys.filter((k) => !loadedSet.has(k));
      const ok = art.failed.length === 0 && missing.length === 0 && errors.length === 0 && external.length === 0;
      if (!ok) bad++;
      totalFailed += art.failed.length;
      totalErrors += errors.length;
      totalExternal += external.length;
      console.log(`${ok ? 'PASS' : 'FAIL'} ${ch.label} file:// · ${art.loaded.length}/${ch.expectedKeys.length} images loaded · ${art.failed.length} failed · ${errors.length} errors · ${external.length} external requests`);
      if (!ok) {
        if (art.failed.length) console.error(`  failed: ${art.failed.join(', ')}`);
        if (missing.length) console.error(`  missing: ${missing.join(', ')}`);
        if (errors.length) console.error(`  errors: ${errors.join(' | ')}`);
        if (external.length) console.error(`  external: ${external.join(', ')}`);
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

const missingAll = MANIFEST_KEYS.filter((k) => !verified.has(k));
if (missingAll.length > 0) bad++;
const allOk = bad === 0;
console.log(`${allOk ? 'PASS' : 'FAIL'} file:// manifest coverage · ${verified.size}/${MANIFEST_KEYS.length} manifest WebPs verified · ${missingAll.length} missing · ${totalFailed} failed · ${totalErrors} errors · ${totalExternal} external requests`);
if (missingAll.length) console.error(`  unverified manifest keys: ${missingAll.join(', ')}`);
process.exit(allOk ? 0 : 1);
