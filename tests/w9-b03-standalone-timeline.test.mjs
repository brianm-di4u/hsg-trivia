// WF-7 Wave 9 Batch W9-B03 regression test for W6-S1-01 (LEGACY-CD-WF0-06, LEGACY-CD-WF0-10):
// isStandaloneTimelineEvent() filters dangling research-table stubs out of pickOrdering()
// (normal and maxTries=0 fallback) and pickPostcard(), keeps data/timeline-lite.json and
// data/questions.json untouched, preserves dated standalone postcards, and renders clean
// standalone events in the live Time Warp modal on seed 9 across desktop and mobile.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, phase } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W9_B03_PROOF_DIR || '';
const node = (name, run) => ({ name, node: true, run });

const STUB_PREFIX_RE = /^(?:Expedition |Hunter |Claims rejected|Population |Census:|Photo of |Larger Victorian bathhouses|Two minor skirmishes|Camp at |Six bathhouses|Rector |Story sells |Hammond sells |Court of Claims |Attorney general |Congress (?:voids|ends) )|(?:Rector|Belding) claim|land for Rector|no claimant/i;
const YEAR_GIVEAWAY_RE = /\b(?:1[5-9]\d{2}|20\d{2})s?\b|'\d{2}s\b|\b\d{4}[–-]\d{2,4}\b/i;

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

export const tests = [
  node('W6-S1-01 w6s1_standalone_timeline_draws: 1,000 pickOrdering + seeds 7,9,63,65,74 + fallback + 500 pickPostcard exclude all stubs while preserving dated postcards and untouched JSON', (t) => {
    const qHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    const tlHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'timeline-lite.json'))).digest('hex');
    assert.equal(qHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');
    assert.equal(tlHash, 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json untouched');

    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const STUB_RE = ${STUB_PREFIX_RE.toString()};
      const YEAR_RE = ${YEAR_GIVEAWAY_RE.toString()};
      const hasFn = typeof D.isStandaloneTimelineEvent === 'function';
      const eras = D.ERAS.map((e) => e.id).filter((id) => id !== 'ancient');
      const key = (ev) => ev.era + '|' + ev.y + '|' + ev.e + '|' + ev.s;
      const exactSet = new Set(TIMELINE.events.map(key));

      const orderStubs = [];
      const checkDeal = (evs, label) => {
        if (!Array.isArray(evs) || evs.length !== 3) throw new Error(label + ': expected 3 events');
        if (new Set(evs.map((e) => e.e)).size !== 3) throw new Error(label + ': duplicate event text');
        const ys = evs.map((e) => e.y).sort((a, b) => a - b);
        if (ys[1] - ys[0] < D.ORDER_MIN_GAP || ys[2] - ys[1] < D.ORDER_MIN_GAP) throw new Error(label + ': gap < 5');
        const ix = evs.map((e) => eras.indexOf(e.era));
        if (ix.some((k) => k < 0) || Math.max(...ix) - Math.min(...ix) > 1) throw new Error(label + ': invalid era pair');
        for (const ev of evs) {
          if (YEAR_RE.test(ev.e)) throw new Error(label + ': year giveaway ' + ev.e);
          if (!exactSet.has(key(ev))) throw new Error(label + ': altered entry ' + ev.e);
          if (STUB_RE.test(ev.e)) orderStubs.push({ label, e: ev.e });
        }
      };

      const namedSeeds = {};
      for (const s of [7, 9, 63, 65, 74]) {
        const deal = D.pickOrdering(makeRng(s), 3);
        checkDeal(deal, 'seed-' + s);
        namedSeeds[s] = deal.map((e) => ({ y: e.y, era: e.era, e: e.e }));
      }
      const sweepRng = makeRng(101);
      for (let i = 0; i < 1000; i++) checkDeal(D.pickOrdering(sweepRng, 3), 'sweep-' + i);
      for (let s = 1; s <= 100; s++) checkDeal(D.pickOrdering(makeRng(s), 3, { maxTries: 0 }), 'fb-' + s);

      // Verify every adjacent non-ancient era pair still returns 3 distinct spaced undated standalone events.
      const pairCounts = {};
      for (let i = 0; i < eras.length - 1; i++) {
        const sub = TIMELINE.events.filter((e) => e.era === eras[i] || e.era === eras[i + 1]);
        const deal = D.pickOrdering(makeRng(17 + i), 3, { maxTries: 0, events: sub });
        checkDeal(deal, 'pair-' + eras[i] + '-' + eras[i + 1]);
        pairCounts[eras[i] + '+' + eras[i + 1]] = hasFn ? sub.filter((e) => !D.hasOrderYear(e) && D.isStandaloneTimelineEvent(e)).length : -1;
      }

      // Custom fallback containing stub distractors + clean events must exclude stubs.
      const customEvents = [
        { y: 1804, era: 'frontier', e: 'Expedition reaches Fort Miro (Monroe, La.)', s: 'Src' },
        { y: 1848, era: 'frontier', e: 'Claims rejected again', s: 'Src' },
        { y: 1880, era: 'gilded-spa', e: 'Population 3,554', s: 'Src' },
        { y: 1880, era: 'gilded-spa', e: 'Larger Victorian bathhouses built', s: 'Src' },
        { y: 1819, era: 'frontier', e: 'Arkansas Territory created', s: 'Src' },
        { y: 1836, era: 'frontier', e: 'Arkansas statehood', s: 'Src' },
        { y: 1871, era: 'frontier', e: 'Mountain Valley Spring Co. begins bottling', s: 'Src' },
      ];
      const customFb = D.pickOrdering(makeRng(9), 3, { maxTries: 0, events: customEvents });
      const customStubs = customFb.filter((e) => STUB_RE.test(e.e)).map((e) => e.e);

      // 500 pickPostcard draws: 0 stubs, all exact TIMELINE rows, dated standalone milestones still appear.
      const pcRng = makeRng(25);
      const pcStubs = [];
      let datedPostcards = 0;
      for (let i = 0; i < 500; i++) {
        const pc = D.pickPostcard(pcRng);
        if (!exactSet.has(key(pc))) throw new Error('altered postcard: ' + pc.e);
        if (STUB_RE.test(pc.e)) pcStubs.push(pc.e);
        if (YEAR_RE.test(pc.e)) datedPostcards++;
      }

      console.log(JSON.stringify({
        hasFn,
        orderStubsCount: orderStubs.length,
        sampleOrderStubs: orderStubs.slice(0, 5),
        pcStubsCount: pcStubs.length,
        samplePcStubs: pcStubs.slice(0, 5),
        customStubs,
        datedPostcards,
        pairCounts,
        namedSeeds,
        totalEvents: D.EVENTS.length,
      }));
    `);

    assert.equal(r.hasFn, true, 'isStandaloneTimelineEvent exported from src/js/data.js');
    assert.equal(r.totalEvents, 348, 'EVENTS retains all 348 source entries unchanged');
    assert.equal(r.orderStubsCount, 0, '0 stub entries across 1,000+ pickOrdering draws and fallback: ' + JSON.stringify(r.sampleOrderStubs));
    assert.equal(r.pcStubsCount, 0, '0 stub entries across 500 pickPostcard draws: ' + JSON.stringify(r.samplePcStubs));
    assert.deepEqual(r.customStubs, [], 'custom fallback excludes stubs: ' + JSON.stringify(r.customStubs));
    assert.ok(r.datedPostcards > 0, `pickPostcard preserves dated standalone milestones (got ${r.datedPostcards}/500)`);
    for (const [pair, n] of Object.entries(r.pairCounts)) {
      assert.ok(n >= 20, `${pair} retains ample standalone undated events (${n})`);
    }
    t.log('seed 9 deal:', JSON.stringify(r.namedSeeds[9]));
    t.log('dated postcards in 500 draws:', r.datedPostcards, 'pairCounts:', JSON.stringify(r.pairCounts));
  }),

  {
    name: 'W6-S1-01 w6s1_standalone_timeline_draws browser: seed 9 Time Warp modal renders 3 standalone undated events cleanly on desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 9, target: 4, settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      const s0 = await t.state();
      const warpNode = s0.board.types.indexOf('warp');
      const nb = (await t.game('act', 'adj', warpNode)).find((n) => s0.board.types[n] !== 'trail' && s0.board.types[n] !== 'tower');
      await t.game('setState', { trail: { players: [{ node: nb, stamps: [] }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.seed(9);
      await t.game('act', 'choose', warpNode);
      await t.game('act', 'finishAnim');
      const s = await phase(t, 'order');

      const evs = s.trail.pending.events;
      t.equal(evs.length, 3, 'seed 9 deals 3 events');
      const domPrompts = await t.page.locator('#modal .ev .evt').allInnerTexts();
      t.equal(domPrompts.length, 3, '3 event buttons rendered');
      t.equal(await t.page.locator('#modal .ev .yr').count(), 0, 'no years shown before ordering');
      for (const text of domPrompts) {
        t.expect(!STUB_PREFIX_RE.test(text), 'no stub text in seed 9 modal: ' + text);
        t.expect(!YEAR_GIVEAWAY_RE.test(text), 'no year giveaway in seed 9 modal: ' + text);
      }
      const ys = evs.map((e) => e.y).sort((a, b) => a - b);
      t.expect(ys[1] - ys[0] >= 5 && ys[2] - ys[1] >= 5, 'dates >= 5 years apart: ' + ys.join(','));
      if (PROOF_DIR) {
        fs.mkdirSync(PROOF_DIR, { recursive: true });
        await t.waitFrames(3);
        await t.page.screenshot({ path: path.join(PROOF_DIR, `w9b03-s101-seed9-timewarp-${t.viewport}.png`) });
      }
    },
  },
];
