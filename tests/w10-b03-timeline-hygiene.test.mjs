// W10-B03 (W6-S1-02 / CD-WF6-40 / LEGACY-CD-WF0-06 / LEGACY-CD-WF0-10):
// 1. pickOrdering() excludes multi-year duplicate event strings across 500 seeded draws,
//    maxTries=0 fallback, and custom pools while preserving 3 valid cards >= 5 years apart.
// 2. isStandaloneTimelineEvent() excludes raw MM-DD date tags, 2+-semicolon multi-fact dumps,
//    and shorthand stat ranges (>\s*\d, ~\d+[–-]\d+) while preserving legitimate single-value
//    approximations (~573-ft), keeping >= 20 clean entries per non-ancient era, and leaving
//    data/questions.json, data/timeline-lite.json, and research/trivia-bank.json untouched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, phase } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const node = (name, run) => ({ name, node: true, run });

const MMDD_RE = /\b\d{2}-\d{2}\b/;
const SEMI2_RE = /;.*;/;
const STAT_RANGE_RE = />\s*\d|~\d+[–-]\d+/;
const DUP_STRINGS = [
  'Hot Springs Bathers win the Cotton States League title',
  'Lake Hamilton wins a state football title',
];

const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

export const tests = [
  node('W6-S1-02 time_warp_no_duplicate_year_strings: 500 seeded pickOrdering draws + fallback exclude multi-year duplicate strings and enforce >= 5-year spacing', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');
    assert.equal(sha256('data/timeline-lite.json'), 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json untouched');
    assert.equal(sha256('research/trivia-bank.json'), 'de5d70a3036f0b13714c0ca9adffe3920b132cf27a250be32bb815fb84cfc357', 'research/trivia-bank.json untouched');

    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const eras = D.ERAS.map((e) => e.id).filter((id) => id !== 'ancient');
      const yearsByText = new Map();
      for (const ev of D.EVENTS) {
        if (!yearsByText.has(ev.e)) yearsByText.set(ev.e, new Set());
        yearsByText.get(ev.e).add(ev.y);
      }
      const multiYearHits = [];
      const checkDeal = (evs, label) => {
        if (!Array.isArray(evs) || evs.length !== 3) throw new Error(label + ': expected 3 cards');
        const ys = evs.map((e) => e.y).sort((a, b) => a - b);
        if (ys[1] - ys[0] < D.ORDER_MIN_GAP || ys[2] - ys[1] < D.ORDER_MIN_GAP) throw new Error(label + ': gap < 5');
        const ix = evs.map((e) => eras.indexOf(e.era));
        if (ix.some((k) => k < 0) || Math.max(...ix) - Math.min(...ix) > 1) throw new Error(label + ': non-adjacent era');
        for (const ev of evs) {
          const yrs = yearsByText.get(ev.e);
          if (!yrs || yrs.size !== 1) multiYearHits.push({ label, e: ev.e, years: yrs ? [...yrs] : [] });
        }
      };

      const rng = makeRng(2026);
      for (let i = 0; i < 500; i++) checkDeal(D.pickOrdering(rng, 3), 'draw-' + i);
      for (let s = 1; s <= 100; s++) checkDeal(D.pickOrdering(makeRng(s), 3, { maxTries: 0 }), 'fb-' + s);

      // Synthetic custom event pool with a repeated multi-year string must also exclude it.
      const customPool = [
        { y: 1941, era: 'roaring', e: 'Shared annual club title', s: 'Src' },
        { y: 1950, era: 'midcentury', e: 'Shared annual club title', s: 'Src' },
        { y: 1922, era: 'roaring', e: 'Unique event alpha', s: 'Src' },
        { y: 1930, era: 'roaring', e: 'Unique event beta', s: 'Src' },
        { y: 1946, era: 'midcentury', e: 'Unique event gamma', s: 'Src' },
      ];
      const customHits = [];
      for (let s = 1; s <= 30; s++) {
        const deal = D.pickOrdering(makeRng(s), 3, { events: customPool });
        if (deal.some((e) => e.e === 'Shared annual club title')) customHits.push(s);
      }

      console.log(JSON.stringify({
        drawsChecked: 500,
        fallbackChecked: 100,
        multiYearHits,
        customHits,
      }));
    `);

    assert.equal(r.drawsChecked, 500);
    assert.deepEqual(r.multiYearHits, [], '0 multi-year duplicate strings dealt across 500 draws + 100 fallbacks: ' + JSON.stringify(r.multiYearHits.slice(0, 5)));
    assert.deepEqual(r.customHits, [], 'custom pool excludes multi-year duplicate strings: ' + JSON.stringify(r.customHits));
    for (const bad of DUP_STRINGS) {
      assert.equal(r.multiYearHits.some((h) => h.e === bad), false, `excluded duplicate-year text: ${bad}`);
    }
  }),

  node('W6-S1-02 postcard_and_warp_no_raw_shorthand: isStandaloneTimelineEvent excludes MM-DD tags, 2+ semicolons, and shorthand stat ranges while keeping ~573-ft and >= 20 entries per non-ancient era', () => {
    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const MMDD = ${MMDD_RE.toString()};
      const SEMI2 = ${SEMI2_RE.toString()};
      const STAT = ${STAT_RANGE_RE.toString()};

      const leaks = [];
      const eraCounts = {};
      const eraUndatedCounts = {};
      for (const era of D.ERAS) {
        eraCounts[era.id] = 0;
        eraUndatedCounts[era.id] = 0;
      }
      for (let i = 0; i < D.EVENTS.length; i++) {
        const ev = D.EVENTS[i];
        if (!D.isStandaloneTimelineEvent(ev)) continue;
        eraCounts[ev.era]++;
        if (!D.hasOrderYear(ev)) eraUndatedCounts[ev.era]++;
        if (MMDD.test(ev.e) || SEMI2.test(ev.e) || STAT.test(ev.e)) {
          leaks.push({ i, y: ev.y, era: ev.era, e: ev.e });
        }
      }

      const ruthIdx = D.EVENTS.findIndex((ev) => /~573-ft/.test(ev.e));
      const ruthKept = ruthIdx >= 0 && D.isStandaloneTimelineEvent(D.EVENTS[ruthIdx]);
      const sampleExcluded = [64, 119, 135, 221, 226, 304, 316].map((i) => ({
        i,
        kept: D.isStandaloneTimelineEvent(D.EVENTS[i]),
        keptStr: D.isStandaloneTimelineEvent(D.EVENTS[i].e),
      }));

      const pcRng = makeRng(77);
      const pcLeaks = [];
      for (let i = 0; i < 500; i++) {
        const pc = D.pickPostcard(pcRng);
        if (MMDD.test(pc.e) || SEMI2.test(pc.e) || STAT.test(pc.e)) pcLeaks.push(pc.e);
      }

      console.log(JSON.stringify({ leaks, pcLeaks, ruthIdx, ruthKept, sampleExcluded, eraCounts, eraUndatedCounts }));
    `);

    assert.deepEqual(r.leaks, [], '0 standalone events contain raw MM-DD, 2+ semicolons, or shorthand stat ranges: ' + JSON.stringify(r.leaks.slice(0, 6)));
    assert.deepEqual(r.pcLeaks, [], '0 of 500 pickPostcard draws contain raw shorthand: ' + JSON.stringify(r.pcLeaks.slice(0, 5)));
    assert.equal(r.ruthKept, true, `legitimate single-value approximation ~573-ft (events/${r.ruthIdx}) preserved`);
    for (const row of r.sampleExcluded) {
      assert.equal(row.kept, false, `events/${row.i} excluded as object`);
      assert.equal(row.keptStr, false, `events/${row.i} excluded as string`);
    }
    for (const era of ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern']) {
      assert.ok(r.eraCounts[era] >= 20, `${era} retains >= 20 clean entries (got ${r.eraCounts[era]})`);
      assert.ok(r.eraUndatedCounts[era] >= 20, `${era} retains >= 20 undated clean entries (got ${r.eraUndatedCounts[era]})`);
    }
  }),

  {
    name: 'W6-S1-02 browser postcard proof: Postcard modal renders clean souvenir copy free of raw MM-DD/semicolon dumps/shorthand ranges on desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      await t.page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
      await soloGame(t, { seed: 42, target: 4, settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, theme: 'light' } });
      const s0 = await t.state();
      const pcNode = s0.board.types.indexOf('postcard');
      const nb = (await t.game('act', 'adj', pcNode)).find((n) => s0.board.types[n] !== 'trail' && s0.board.types[n] !== 'tower');

      for (const seed of [11, 27, 42]) {
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: nb }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await t.seed(seed);
        await t.game('act', 'choose', pcNode);
        await t.game('act', 'finishAnim');
        await phase(t, 'postcard');

        const card = await t.page.evaluate(() => {
          const sheet = document.querySelector('#modal .sheet');
          return {
            text: document.querySelector('#modal .pc-text')?.textContent?.trim() || '',
            year: document.querySelector('#modal .pc-year')?.textContent?.trim() || '',
            src: document.querySelector('#modal .postcard .src')?.textContent?.trim() || '',
            overflowX: sheet ? sheet.scrollWidth > sheet.clientWidth + 1 : false,
          };
        });
        t.expect(card.text.length > 0, `seed ${seed} postcard text rendered`);
        t.expect(!MMDD_RE.test(card.text), `seed ${seed} postcard free of MM-DD: ${card.text}`);
        t.expect(!SEMI2_RE.test(card.text), `seed ${seed} postcard free of 2+ semicolons: ${card.text}`);
        t.expect(!STAT_RANGE_RE.test(card.text), `seed ${seed} postcard free of shorthand range: ${card.text}`);
        t.equal(card.overflowX, false, `seed ${seed} postcard zero horizontal overflow`);
        if (seed === 42) await saveProof(t, `w10b03-s102-postcard-${t.viewport}`);

        await t.game('act', 'continue');
        await phase(t, 'roll');
      }
    },
  },

  node('W12-B03 (W6-S1-02 / CD-WF6-40 / CD-WF6-46) timeline_excludes_iso_ym_and_statewide_shot_clock: excludes events/328, events/331, and events/335 across isStandaloneTimelineEvent, 500 pickPostcard, and 500 pickOrdering draws while keeping events/130 (~573-ft), modern >= 60 undated, and untouched JSON', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');
    assert.equal(sha256('data/timeline-lite.json'), 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json untouched');
    assert.equal(sha256('research/trivia-bank.json'), 'de5d70a3036f0b13714c0ca9adffe3920b132cf27a250be32bb815fb84cfc357', 'research/trivia-bank.json untouched');

    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const badIdx = [328, 331, 335];
      const badRows = badIdx.map((i) => ({
        i,
        y: D.EVENTS[i].y,
        era: D.EVENTS[i].era,
        e: D.EVENTS[i].e,
        keptObj: D.isStandaloneTimelineEvent(D.EVENTS[i]),
        keptStr: D.isStandaloneTimelineEvent(D.EVENTS[i].e),
      }));
      const badKeys = new Set(badIdx.map((i) => D.EVENTS[i].y + '|' + D.EVENTS[i].e));

      const keptRows = [130, 179, 214].map((i) => ({
        i,
        y: D.EVENTS[i].y,
        e: D.EVENTS[i].e,
        keptObj: D.isStandaloneTimelineEvent(D.EVENTS[i]),
      }));

      const synthRejected = [
        'Committee votes on parcel sale (withdrew 2022-07)',
        'State board revises charter (updated 2024-03)',
        'Arkansas Activities Association changes postseason seeding',
        'High school shot clock rule adopted statewide',
      ].map((e) => ({ e, kept: D.isStandaloneTimelineEvent(e) }));

      const eraCounts = {};
      const eraUndated = {};
      for (const era of D.ERAS) { eraCounts[era.id] = 0; eraUndated[era.id] = 0; }
      for (const ev of D.EVENTS) {
        if (!D.isStandaloneTimelineEvent(ev)) continue;
        eraCounts[ev.era]++;
        if (!D.hasOrderYear(ev)) eraUndated[ev.era]++;
      }

      const pcHits = [];
      const pcRng = makeRng(1203);
      for (let i = 0; i < 500; i++) {
        const pc = D.pickPostcard(pcRng);
        if (badKeys.has(pc.y + '|' + pc.e)) pcHits.push({ draw: i, y: pc.y, e: pc.e });
      }

      const orderHits = [];
      const oRng = makeRng(1204);
      for (let i = 0; i < 500; i++) {
        for (const ev of D.pickOrdering(oRng, 3)) {
          if (badKeys.has(ev.y + '|' + ev.e)) orderHits.push({ draw: i, y: ev.y, e: ev.e });
        }
      }
      for (let s = 1; s <= 100; s++) {
        for (const ev of D.pickOrdering(makeRng(s), 3, { maxTries: 0 })) {
          if (badKeys.has(ev.y + '|' + ev.e)) orderHits.push({ fb: s, y: ev.y, e: ev.e });
        }
      }

      console.log(JSON.stringify({
        totalEvents: D.EVENTS.length,
        badRows,
        keptRows,
        synthRejected,
        eraCounts,
        eraUndated,
        pcHits,
        orderHits,
      }));
    `);

    assert.equal(r.totalEvents, 348, 'all 348 timeline entries preserved in EVENTS');
    for (const row of r.badRows) {
      assert.equal(row.keptObj, false, `events/${row.i} (${row.e}) excluded as object`);
      assert.equal(row.keptStr, false, `events/${row.i} (${row.e}) excluded as string`);
    }
    for (const row of r.keptRows) {
      assert.equal(row.keptObj, true, `legitimate events/${row.i} (${row.e}) preserved`);
    }
    for (const s of r.synthRejected) {
      assert.equal(s.kept, false, `synthetic out-of-voice entry excluded: ${s.e}`);
    }
    assert.deepEqual(r.pcHits, [], '0 hits for events/328, 331, 335 across 500 pickPostcard draws: ' + JSON.stringify(r.pcHits.slice(0, 5)));
    assert.deepEqual(r.orderHits, [], '0 hits for events/328, 331, 335 across 500 pickOrdering + 100 fallback draws: ' + JSON.stringify(r.orderHits.slice(0, 5)));
    for (const era of ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern']) {
      assert.ok(r.eraCounts[era] >= 20, `${era} retains >= 20 clean entries (got ${r.eraCounts[era]})`);
      assert.ok(r.eraUndated[era] >= 20, `${era} retains >= 20 clean undated entries (got ${r.eraUndated[era]})`);
    }
    assert.ok(r.eraUndated.modern >= 60, `modern retains >= 60 clean undated entries (got ${r.eraUndated.modern})`);
  }),
];
