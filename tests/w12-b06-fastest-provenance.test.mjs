// WF-7 Wave 12 Batch W12-B06 (W6-S3-02 / record_fastest_win_provenance):
// Persist optional stats.fastestMeta[target] ({ difficulty, table, timer }) alongside numeric stats.fastest[target],
// display concise trip context on #scene-win and #scene-record, and preserve legacy saves & settleJournal() 8-stamp unlocks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyIntent, cleanRecord, freshRecord, settleJournal, JOURNAL_BEFORE, JOURNAL_KEYS } from '../src/js/record.js';
import { createSaveStore } from '../src/js/save.js';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const ALL = ['Sports', 'Entertainment', 'Nature & Lakes', 'People', 'History', 'Places & Landmarks', 'Food & Culture', 'Legends & Oddities'];
const PROOF_DIR = process.env.W12_B06_PROOF_DIR || '';
const saved = (t) => t.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);

async function saveShot(t, name, scrollSel = null) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  if (scrollSel) {
    await t.page.evaluate((sel) => { document.querySelector(sel)?.scrollIntoView({ block: 'center', behavior: 'instant' }); }, scrollSel);
  }
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`), fullPage: false });
}

export const tests = [
  {
    name: 'W6-S3-02 node: cleanRecord/applyIntent/save persist stats.fastestMeta, reject damaged metadata, and preserve legacy saves + settleJournal()',
    node: true,
    async run() {
      const d = freshRecord();
      const r1 = applyIntent(d, {
        kind: 'trail', won: true, target: 6, rounds: 18,
        difficulty: 'adaptive', table: 'medium', timer: '30',
        levels: ['medium'], cats: {}, streak: 2, today: '2026-12-31',
      });
      assert.equal(d.stats.fastest[6], 18, 'numeric fastest[6] preserved');
      assert.deepEqual(d.stats.fastestMeta[6], { difficulty: 'adaptive', table: 'medium', timer: '30' },
        'fastestMeta[6] persisted on first fastest win');
      assert.deepEqual(r1.best.find((b) => b.kind === 'fastest')?.meta, { difficulty: 'adaptive', table: 'medium', timer: '30' },
        'best event carries meta for Win screen');

      // Slower win must not overwrite fastest or fastestMeta
      const rSlow = applyIntent(d, {
        kind: 'trail', won: true, target: 6, rounds: 24,
        difficulty: 'relaxed', table: 'easy', timer: 'off',
        levels: ['easy'], cats: {}, streak: 0, today: '2026-12-31',
      });
      assert.equal(d.stats.fastest[6], 18);
      assert.deepEqual(d.stats.fastestMeta[6], { difficulty: 'adaptive', table: 'medium', timer: '30' });
      assert.equal(rSlow.best.some((b) => b.kind === 'fastest'), false);

      // Faster win updates both fastest and fastestMeta (including multi-seat tables and mixed timer)
      applyIntent(d, {
        kind: 'trail', won: true, target: 6, rounds: 14,
        difficulty: 'expert', table: 'human-hard', timer: 'mixed',
        levels: ['hard'], cats: {}, streak: 0, today: '2026-12-31',
      });
      assert.equal(d.stats.fastest[6], 14);
      assert.deepEqual(d.stats.fastestMeta[6], { difficulty: 'expert', table: 'human-hard', timer: 'mixed' });

      // Faster win from a legacy caller without provenance clears stale fastestMeta[target]
      applyIntent(d, {
        kind: 'trail', won: true, target: 6, rounds: 10,
        levels: ['hard'], cats: {}, streak: 0, today: '2026-12-31',
      });
      assert.equal(d.stats.fastest[6], 10);
      assert.equal(d.stats.fastestMeta?.[6], undefined, 'stale metadata cleared when replaced by provenance-free fastest win');

      // cleanRecord sanitizes valid/damaged fastestMeta and keeps empty/legacy saves clean
      assert.deepEqual(cleanRecord(null), freshRecord(), 'null cleans to freshRecord with no spurious fastestMeta');
      const cleaned = cleanRecord({
        stats: {
          fastest: { 4: 11, 6: 19 },
          fastestMeta: {
            4: { difficulty: 'relaxed', table: 'solo', timer: 'off' },
            6: { difficulty: 'bogus', table: 'medium', timer: '30' },
            8: { difficulty: 'adaptive', table: 'hard', timer: '20' }, // orphan: no fastest[8]
            5: { difficulty: 'adaptive', table: 'medium', timer: '30' }, // invalid target
          },
        },
      });
      assert.deepEqual(cleaned.stats.fastest, { 4: 11, 6: 19 });
      assert.deepEqual(cleaned.stats.fastestMeta, { 4: { difficulty: 'relaxed', table: 'solo', timer: 'off' } },
        'keeps valid target with fastest entry and drops damaged/orphan entries');

      // Legacy save with only numeric fastest (no fastestMeta) preserves numeric rounds and settleJournal() 8-stamp unlock
      const legacy = cleanRecord({ stats: { fastest: { 6: 21, 8: 34 } } });
      assert.equal(legacy.stats.fastest[6], 21);
      assert.equal(legacy.stats.fastest[8], 34);
      assert.equal(legacy.stats.fastestMeta, undefined);
      assert.equal(settleJournal(legacy, '2026-12-31'), true, 'legacy numeric fastest[8] still unlocks 8-stamp journal');
      for (const k of JOURNAL_KEYS) assert.equal(legacy.journal[k], JOURNAL_BEFORE);
      assert.equal(legacy.ach['journal-full'], '2026-12-31');

      // Save store round-trip
      let raw = null;
      const storage = () => ({ getItem: () => raw, setItem: (k, v) => { if (!k.endsWith('.bad')) raw = v; } });
      const s1 = createSaveStore({ storage });
      s1.load();
      s1.reserveTrail();
      s1.commitTrail({ trail: { target: 6, round: 17, players: [{ id: 0, kind: 'human', name: 'Ada', node: 69, stamps: ALL.slice(0, 6), tickets: 5, skill: 0.5, correct: 6, answered: 6, streak: 3, catStats: {} }], turn: 0, phase: 'question', log: [], dests: [], pending: null, winner: null }, asked: [], rng: 1 });
      const fin = s1.commitTrail({
        trail: null, asked: [], rng: 1,
        finish: { kind: 'trail', won: true, target: 6, rounds: 17, difficulty: 'adaptive', table: 'medium', timer: '30', levels: ['medium'], cats: {}, streak: 3 },
      });
      assert.equal(fin.ok, true, 'terminal commitTrail succeeds');
      const s2 = createSaveStore({ storage });
      s2.load();
      assert.equal(s2.data.stats.fastest[6], 17);
      assert.deepEqual(s2.data.stats.fastestMeta[6], { difficulty: 'adaptive', table: 'medium', timer: '30' });
    },
  },
  {
    name: 'W6-S3-02 browser: fresh 6-stamp Weekend win persists & renders provenance on Win + Trail Record; legacy numeric-only save renders cleanly with 8-stamp journal unlock',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      await t.page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // 1. Fresh 6-stamp Weekend win: Human vs AI Medium, Adaptive, 30 s timer
      await soloGame(t, {
        players: [H1, { kind: 'ai', level: 'medium' }],
        target: 6,
        qdiff: 'adaptive',
        seed: 297,
        settings: { timer: 30, motion: 'reduced', seenCoach: true, sound: false, theme: 'light' },
      });
      const s0 = await t.state();
      await t.game('setState', { trail: { round: 9, players: [{ stamps: ALL.slice(0, 6), tickets: 7 }] } });
      await moveTo(t, s0.board.tower - 1, 1, s0.board.tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.scene === 'win', 4000, 'win scene');

      const sv = await saved(t);
      t.equal(sv.stats.fastest['6'], 9, 'fresh win persists numeric stats.fastest["6"] = 9');
      t.equal(JSON.stringify(sv.stats.fastestMeta?.['6']), JSON.stringify({ difficulty: 'adaptive', table: 'medium', timer: '30' }),
        'fresh win persists stats.fastestMeta["6"] = { difficulty: adaptive, table: medium, timer: 30 }');

      const winSummary = await t.page.evaluate(() => {
        const el = document.querySelector('#scene-win .win-record');
        const card = document.querySelector('#scene-win .win-card');
        return {
          text: el?.innerText || '',
          overflowX: card ? card.scrollWidth > card.clientWidth + 1 : false,
        };
      });
      t.expect(winSummary.text.includes('9 rounds'), 'Win summary includes round count: ' + winSummary.text);
      t.expect(winSummary.text.includes('vs Medium') && winSummary.text.includes('Adaptive') && winSummary.text.includes('30 s timer'),
        'Win summary includes trip context (vs Medium, Adaptive, 30 s timer): ' + winSummary.text);
      t.equal(winSummary.overflowX, false, 'Win card has zero horizontal overflow');
      await saveShot(t, 'w12b06-s302-win-fresh', '#scene-win .win-record');

      // Open Trail Record from Win screen and inspect Fastest wins row
      await t.page.locator('#scene-win [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (x) => x.scene === 'record', 3000, 'record scene');

      const readFastestRow = (label) => t.page.evaluate((lbl) => {
        const card = document.querySelector('#scene-record .record-card');
        const li = [...document.querySelectorAll('#scene-record .rec-list li')].find((el) => (el.textContent || '').includes(lbl));
        return {
          rowText: li?.innerText.replace(/\s+/g, ' ').trim() || '',
          overflowX: card ? card.scrollWidth > card.clientWidth + 1 : false,
          journalHeading: document.querySelector('#rec-journal')?.innerText.replace(/\s+/g, ' ').trim() || '',
        };
      }, label);

      const recFresh = await readFastestRow('Weekend');
      t.expect(recFresh.rowText.includes('9 rounds'), 'Trail Record Weekend row shows 9 rounds: ' + recFresh.rowText);
      t.expect(recFresh.rowText.includes('vs Medium') && recFresh.rowText.includes('Adaptive') && recFresh.rowText.includes('30 s timer'),
        'Trail Record Weekend row shows provenance: ' + recFresh.rowText);
      t.equal(recFresh.overflowX, false, 'Trail Record has zero horizontal overflow');
      await saveShot(t, 'w12b06-s302-record-fresh', '#scene-record .rec-list');

      // Check narrow 320x568 phone viewport has zero overflow with provenance rendered
      if (mobile) {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.waitFrames(3);
        const rec320 = await readFastestRow('Weekend');
        t.equal(rec320.overflowX, false, 'Trail Record 320x568 has zero horizontal overflow with provenance');
        await t.page.setViewportSize({ width: 390, height: 844 });
      }

      // Survives page reload
      await t.reload();
      await t.game('scene', 'record');
      const recReload = await readFastestRow('Weekend');
      t.expect(recReload.rowText.includes('9 rounds') && recReload.rowText.includes('vs Medium') && recReload.rowText.includes('Adaptive') && recReload.rowText.includes('30 s timer'),
        'Provenance survives reload: ' + recReload.rowText);

      // 2. Legacy save with numeric stats.fastest only (no fastestMeta) + 8-stamp settleJournal() check
      await t.page.evaluate((k) => {
        const legacySave = {
          v: 1,
          settings: { sound: false, timer: 30, motion: 'reduced', seenCoach: true, theme: 'light' },
          best: { quick: 0, era: {} },
          daily: { last: null, streak: 0, results: {} },
          trail: null,
          stats: {
            games: 4, wins: 2,
            byLevel: { easy: [0, 0], medium: [1, 2], hard: [1, 2] },
            cat: {}, bestStreak: 5, stamps: 14, summits: 2,
            fastest: { 6: 21, 8: 34 },
            stars: { '6:medium': true },
          },
          ach: { 'first-summit': '2026-11-12' },
          profile: { title: null, cover: null },
          journal: {},
        };
        localStorage.setItem(k, JSON.stringify(legacySave));
      }, KEY);
      await t.reload();
      await t.game('scene', 'record');
      await t.waitFrames(3);

      const legacyWeekend = await readFastestRow('Weekend');
      const legacyGrand = await readFastestRow('Grand Tour');
      t.expect(legacyWeekend.rowText.includes('21 rounds') && !/undefined|null|NaN|\(\)/.test(legacyWeekend.rowText),
        'Legacy Weekend row renders numeric rounds cleanly without provenance: ' + legacyWeekend.rowText);
      t.expect(legacyGrand.rowText.includes('34 rounds') && !/undefined|null|NaN|\(\)/.test(legacyGrand.rowText),
        'Legacy Grand Tour row renders numeric rounds cleanly: ' + legacyGrand.rowText);
      t.expect(legacyWeekend.journalHeading.toLowerCase().includes('8 of 8 pages'),
        'Legacy numeric fastest[8] preserves settleJournal() 8-stamp unlock: ' + legacyWeekend.journalHeading);
      t.equal(legacyWeekend.overflowX, false, 'Legacy Trail Record has zero horizontal overflow');
      await saveShot(t, 'w12b06-s302-record-legacy', '#scene-record .rec-list');
    },
  },
];
