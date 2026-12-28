// WF-7 Wave 9 Batch W9-B02 regression tests for W6-S6-02 (LEGACY-CD-WF0-01):
// Truncated/malformed root save JSON sets store.saveQuarantined = true without duplicate
// quarantine writes on settleJournal(), shows a visible role="status" .save-warn banner on
// Title while preserving hs-trivia-v1.bad, clears the banner on the next valid write(),
// and leaves v2 newer saves and their .bad keys completely untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSaveStore } from '../src/js/save.js';
import { waitFor } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const BAD_KEY = KEY + '.bad';
const TRUNCATED = '{"v":1,"trail":{';
const SHOT_DIR = process.env.W9_B02_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function tapOrClick(t, loc) {
  if (t.viewport === 'mobile') {
    await loc.scrollIntoViewIfNeeded();
    await loc.tap();
  } else {
    await loc.click();
  }
}

function makeTrackedMemory(raw, initBad = null) {
  const m = new Map();
  if (raw !== undefined) m.set(KEY, raw);
  if (initBad !== null) m.set(BAD_KEY, initBad);
  const writes = [];
  return {
    m,
    writes,
    badWrites: () => writes.filter((k) => k === BAD_KEY).length,
    storage: () => ({
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { writes.push(k); m.set(k, String(v)); },
    }),
  };
}

export const tests = [
  {
    name: 'W6-S6-02 Node store: unreadable root JSON flags saveQuarantined once across load+settleJournal, clears on write(), and leaves v2 untouched',
    node: true,
    run() {
      for (const bad of [TRUNCATED, 'garbage', '[]', '{"v":0}', '{"v":1,"settings":"bad"}']) {
        const mem = makeTrackedMemory(bad);
        const store = createSaveStore({ storage: mem.storage });
        assert.equal(store.saveQuarantined, false, 'starts false before load');
        assert.equal(store.load().ok, true, `load succeeds for ${bad}`);
        assert.equal(store.saveQuarantined, true, `saveQuarantined true after load for ${bad}`);
        assert.equal(store.newer, false, 'not marked newer');
        assert.equal(store.trailDiscarded, false, 'not marked trailDiscarded');
        assert.equal(mem.m.get(BAD_KEY), bad, 'corrupt raw preserved under .bad');
        assert.equal(mem.badWrites(), 1, 'quarantined exactly once on load');

        // settleJournal() immediately after load must NOT perform a duplicate quarantine write.
        assert.equal(store.settleJournal('2026-12-28').ok, true);
        assert.equal(store.saveQuarantined, true, 'saveQuarantined stays true across settleJournal');
        assert.equal(mem.badWrites(), 1, 'no duplicate .bad write during settleJournal');

        // Next successful write clears saveQuarantined and writes valid v1 JSON while keeping .bad backup.
        assert.equal(store.updateSettings({ sound: false }).ok, true);
        assert.equal(store.saveQuarantined, false, 'saveQuarantined clears after valid write');
        assert.equal(JSON.parse(mem.m.get(KEY)).v, 1, 'live key replaced with valid v1');
        assert.equal(mem.m.get(BAD_KEY), bad, '.bad backup remains intact');
      }

      // Healthy v1 save & empty storage stay unflagged with zero .bad writes.
      for (const okRaw of [undefined, JSON.stringify({ v: 1, settings: { sound: true } })]) {
        const mem = makeTrackedMemory(okRaw);
        const store = createSaveStore({ storage: mem.storage });
        assert.equal(store.load().ok, true);
        assert.equal(store.saveQuarantined, false);
        assert.equal(mem.badWrites(), 0);
      }

      // Newer v2 save + existing .bad sentinel stay completely untouched (LEGACY-CD-WF0-01).
      const newerRaw = ' {"v":2,"future":{"ok":1}} ';
      const memV2 = makeTrackedMemory(newerRaw, 'keep-v2-bad');
      const storeV2 = createSaveStore({ storage: memV2.storage });
      assert.equal(storeV2.load().ok, true);
      assert.equal(storeV2.settleJournal('2026-12-28').ok, true);
      assert.equal(storeV2.newer, true);
      assert.equal(storeV2.saveQuarantined, false, 'v2 save never sets saveQuarantined');
      assert.equal(memV2.badWrites(), 0, 'v2 save never writes .bad');
      assert.equal(memV2.m.get(KEY), newerRaw, 'v2 main key byte-identical');
      assert.equal(memV2.m.get(BAD_KEY), 'keep-v2-bad', 'v2 .bad key byte-identical');
    },
  },
  {
    name: 'W6-S6-02 corrupt_root_save_shows_status_notice: reload after truncated JSON quarantines to .bad, displays role=status .save-warn on Title, clears after new Trail save, and preserves v2 saves',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(String(e)));

      // 1. Seed truncated root JSON and reload.
      await page.evaluate(([k, bk, raw]) => {
        localStorage.clear();
        localStorage.setItem(k, raw);
        localStorage.removeItem(bk);
      }, [KEY, BAD_KEY, TRUNCATED]);
      await t.reload();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'Title after truncated JSON reload');

      const stAfterReload = await t.state();
      t.equal(stAfterReload.ui.crash, false, 'no crash dialog on truncated root JSON');
      t.equal(pageErrors.length, 0, 'zero page errors on truncated root JSON');
      t.equal(await page.evaluate((bk) => localStorage.getItem(bk), BAD_KEY), TRUNCATED, 'raw truncated JSON preserved in hs-trivia-v1.bad');

      const warn = page.locator('#scene-title .save-warn[role="status"]');
      t.equal(await warn.count(), 1, 'Title renders one role="status" .save-warn banner');
      await warn.waitFor({ state: 'visible', timeout: 3000 });
      const warnText = await warn.innerText();
      t.expect(/saved data/i.test(warnText) && /set aside/i.test(warnText), `Title banner states unreadable saved data was set aside (${warnText})`);
      t.expect(!/newer version/i.test(warnText), `Title banner does not say newer version (${warnText})`);

      await maybeShot(page, `w9b02-s602-corrupt-title-${t.viewport}`);

      // 2. Start a fresh Trail Game (writes valid v1 save) and return to Title -> banner clears!
      await tapOrClick(t, page.locator('#scene-title [data-act="goto"][data-arg="setup"]'));
      await waitFor(t, (s) => s.scene === 'setup', 3000, 'opened Setup');
      await tapOrClick(t, page.locator('#scene-setup [data-act="start-trail"]'));
      await waitFor(t, (s) => s.scene === 'game' && !!s.trail, 4000, 'started fresh Trail Game');

      const savedNow = await page.evaluate(([k, bk]) => ({
        live: JSON.parse(localStorage.getItem(k) || 'null'),
        bad: localStorage.getItem(bk),
      }), [KEY, BAD_KEY]);
      t.equal(savedNow.live?.v, 1, 'fresh Trail Game wrote valid v1 save');
      t.expect(!!savedNow.live?.trail, 'fresh Trail Game persisted trail');
      t.equal(savedNow.bad, TRUNCATED, '.bad backup stays preserved after new valid write');

      // Return to Title via Pause Menu -> Save & quit to title.
      await tapOrClick(t, page.locator('#btn-home'));
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'Pause menu open');
      await tapOrClick(t, page.locator('#modal [data-act="goto"][data-arg="title"]'));
      await waitFor(t, (s) => s.scene === 'title', 3000, 'returned to Title');

      t.equal(await page.locator('#scene-title .save-warn').count(), 0, 'quarantine banner clears once a valid save is written');
      t.equal(await page.locator('#scene-title [data-act="continue-trail"]').isVisible(), true, 'Continue your trip is offered for the new trip');

      // 3. Verify v2 newer-save behavior stays unchanged (LEGACY-CD-WF0-01).
      const NEWER = ' {"v":2,"future":{"ok":1}} ';
      const SENTINEL = 'sentinel-bad-v2';
      await page.evaluate(([k, bk, raw, bak]) => {
        localStorage.clear();
        localStorage.setItem(k, raw);
        localStorage.setItem(bk, bak);
      }, [KEY, BAD_KEY, NEWER, SENTINEL]);
      await t.reload();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'Title after v2 reload');
      const v2Warns = await page.locator('#scene-title .save-warn').allInnerTexts();
      t.equal(v2Warns.length, 1, `v2 save shows only the newer-version notice (got ${JSON.stringify(v2Warns)})`);
      t.expect(/newer version/i.test(v2Warns[0]), `v2 notice mentions newer version (${v2Warns[0]})`);
      t.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), NEWER, 'v2 save byte-identical');
      t.equal(await page.evaluate((bk) => localStorage.getItem(bk), BAD_KEY), SENTINEL, 'v2 .bad sentinel byte-identical');
    },
  },
];
