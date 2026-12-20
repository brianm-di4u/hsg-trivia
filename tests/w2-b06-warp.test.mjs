// WF-7 Wave 2 Batch W2-B06 regression tests for W1-S5-06 (merged W1-S2-13, W1-S4-10, W6-S3-09):
// Time Warp pickOrdering excludes year-bearing event descriptions across normal and fallback paths,
// keeps three distinct events from one or adjacent non-ancient eras at least 5 years apart,
// leaves TIMELINE and pickPostcard untouched, and reveals exact original years and sources on review.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const TIMELINE_DATA = JSON.parse(fs.readFileSync(REPO + 'data/timeline-lite.json', 'utf8'));
const YEAR_GIVEAWAY_RE = /\b(?:1[5-9]\d{2}|20\d{2})s?\b|'\d{2}s\b|\b\d{4}[–-]\d{2,4}\b/i;

const node = (name, run) => ({ name, node: true, run });

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W1-S5-06 pickOrdering excludes year giveaways across seed 25, 5000-draw sweep, and forced fallback while leaving TIMELINE & postcards intact', (t) => {
    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const YEAR_RE = /\\b(?:1[5-9]\\d{2}|20\\d{2})s?\\b|'\\d{2}s\\b|\\b\\d{4}[–-]\\d{2,4}\\b/i;
      const order = D.ERAS.map((e) => e.id).filter((id) => id !== 'ancient');
      const key = (ev) => ev.era + '|' + ev.y + '|' + ev.e + '|' + ev.s;
      const exactSet = new Set(TIMELINE.events.map(key));

      function checkDeal(evs, label) {
        if (!Array.isArray(evs) || evs.length !== 3) throw new Error(label + ': expected 3 events');
        const texts = new Set(evs.map((e) => e.e));
        if (texts.size !== 3) throw new Error(label + ': duplicate text');
        const ys = evs.map((e) => e.y).sort((a, b) => a - b);
        if (ys[1] - ys[0] < D.ORDER_MIN_GAP || ys[2] - ys[1] < D.ORDER_MIN_GAP) {
          throw new Error(label + ': gap < ' + D.ORDER_MIN_GAP + ' (' + ys.join(',') + ')');
        }
        const ix = evs.map((e) => order.indexOf(e.era));
        if (ix.some((k) => k < 0)) throw new Error(label + ': ancient or unknown era');
        if (Math.max(...ix) - Math.min(...ix) > 1) throw new Error(label + ': non-adjacent eras ' + evs.map((e) => e.era).join(','));
        for (const ev of evs) {
          if (YEAR_RE.test(ev.e)) throw new Error(label + ': year giveaway in prompt: ' + ev.e);
          if (!exactSet.has(key(ev))) throw new Error(label + ': altered timeline entry: ' + ev.e);
        }
      }

      // Seed 25 direct draw
      const seed25 = D.pickOrdering(makeRng(25));
      checkDeal(seed25, 'seed25');

      // Seed 13 (another pre-fix offender) + 1..200 individual seeds
      for (let s = 1; s <= 200; s++) checkDeal(D.pickOrdering(makeRng(s)), 'seed-' + s);

      // 5000 sequential draws from seed 7
      const sweepRng = makeRng(7);
      for (let i = 0; i < 5000; i++) checkDeal(D.pickOrdering(sweepRng), 'sweep-' + i);

      // Forced fallback path (maxTries: 0) across 100 seeds
      const fbDeals = [];
      for (let s = 1; s <= 100; s++) {
        const evs = D.pickOrdering(makeRng(s), 3, { maxTries: 0 });
        checkDeal(evs, 'fallback-seed-' + s);
        if (s === 25) fbDeals.push(evs);
      }

      // Forced fallback with a rigged RNG that always picks index 0 in normal loop on a tricky custom pool
      // containing year-bearing distractors and <5yr clusters so normal tries fail and fallback must succeed cleanly.
      const customEvents = [
        { y: 1939, era: 'roaring', e: 'Hale Bathhouse facade converted to Mission style (1939–40)', s: 'Src A' },
        { y: 1933, era: 'roaring', e: 'Ray Doan Baseball School begins (to 1938)', s: 'Src B' },
        { y: 1922, era: 'roaring', e: 'Event Alpha', s: 'Src C' },
        { y: 1923, era: 'roaring', e: 'Event Beta', s: 'Src D' },
        { y: 1924, era: 'roaring', e: 'Event Gamma', s: 'Src E' },
        { y: 1930, era: 'roaring', e: 'Event Delta', s: 'Src F' },
        { y: 1940, era: 'roaring', e: 'Event Epsilon', s: 'Src G' },
      ];
      const customFb = D.pickOrdering(makeRng(25), 3, { maxTries: 0, events: customEvents });
      if (customFb.length !== 3) throw new Error('custom fallback count ' + customFb.length);
      for (const ev of customFb) if (YEAR_RE.test(ev.e)) throw new Error('custom fallback leaked year: ' + ev.e);
      const cys = customFb.map((e) => e.y).sort((a, b) => a - b);
      if (cys[1] - cys[0] < 5 || cys[2] - cys[1] < 5) throw new Error('custom fallback bad gap: ' + cys.join(','));

      // Postcards still draw from the full unaltered TIMELINE (including Hale Bathhouse 1939-40)
      const pcRng = makeRng(25);
      let sawDatedPostcard = false;
      for (let i = 0; i < 600; i++) {
        const pc = D.pickPostcard(pcRng);
        if (YEAR_RE.test(pc.e)) { sawDatedPostcard = true; break; }
      }
      const haleStillPresent = D.EVENTS.some((ev) => /1939–40/.test(ev.e));

      console.log(JSON.stringify({
        seed25: seed25.map((e) => ({ y: e.y, era: e.era, e: e.e, s: e.s })),
        fallback25: fbDeals[0].map((e) => ({ y: e.y, era: e.era, e: e.e, s: e.s })),
        customFb: customFb.map((e) => ({ y: e.y, e: e.e })),
        sawDatedPostcard,
        haleStillPresent,
        eventCount: D.EVENTS.length,
      }));
    `);
    assert.equal(r.eventCount, TIMELINE_DATA.events.length, 'TIMELINE.events length unchanged');
    assert.equal(r.haleStillPresent, true, 'dated event retained in TIMELINE for postcards');
    assert.equal(r.sawDatedPostcard, true, 'pickPostcard still draws from full TIMELINE');
    assert.equal(r.seed25.length, 3, 'seed 25 returned 3 events');
    assert.equal(r.fallback25.length, 3, 'fallback seed 25 returned 3 events');
    t.log('seed 25 deal:', JSON.stringify(r.seed25));
    t.log('fallback seed 25 deal:', JSON.stringify(r.fallback25));
  }),

  {
    name: 'W1-S5-06 seed 25 UI hides years before ordering, reveals exact sourced sequence on miss and hit, and opens landmark warp',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 25, target: 8, settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      const s0 = await t.state();
      const warpNode = s0.board.types.indexOf('warp');
      const nb = (await t.game('act', 'adj', warpNode)).find((n) => s0.board.types[n] !== 'trail' && s0.board.types[n] !== 'tower');
      const allCats = Object.keys(s0.board.landmarks);
      const sevenStamps = allCats.slice(0, 7);
      const missingCat = allCats[7];
      const missingNode = s0.board.landmarks[missingCat];

      // Position beside warp, hold 7 stamps, and re-seed 25 right before landing so pickOrdering receives seed 25
      await t.game('setState', { trail: { players: [{ node: nb, stamps: sevenStamps }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.seed(25);
      await t.game('act', 'choose', warpNode);
      await t.game('act', 'finishAnim');
      let s = await phase(t, 'order');

      const evs = s.trail.pending.events;
      t.equal(evs.length, 3, 'three events dealt');
      const domPrompts = await t.page.locator('#modal .ev .evt').allInnerTexts();
      t.equal(domPrompts.length, 3, 'three prompt buttons rendered');
      t.equal(new Set(domPrompts).size, 3, 'three distinct visible prompts');
      t.equal(await t.page.locator('#modal .ev .yr').count(), 0, 'no year element shown before ordering');
      for (const text of domPrompts) {
        t.expect(!YEAR_GIVEAWAY_RE.test(text), 'no year giveaway in prompt: ' + text);
      }
      const ys = evs.map((e) => e.y).sort((a, b) => a - b);
      t.expect(ys[1] - ys[0] >= 5 && ys[2] - ys[1] >= 5, 'dates separated by >= 5 years: ' + ys.join(', '));
      await t.shot('w2b06-warp-order');

      // First test an INCORRECT order
      const asc = [0, 1, 2].sort((a, b) => evs[a].y - evs[b].y);
      await t.game('act', 'order', [asc[2], asc[0], asc[1]]);
      s = await phase(t, 'orderResult');
      t.equal(s.trail.pending.ok, false, 'wrong order rejected');
      const wrongKey = await t.page.locator('#modal .order-key li').allInnerTexts();
      t.equal(wrongKey.length, 3, 'wrong order reveals all three key lines');
      for (let i = 0; i < 3; i++) {
        const ev = evs[asc[i]];
        const exact = TIMELINE_DATA.events.find((x) => x.y === ev.y && x.e === ev.e && x.s === ev.s);
        t.expect(!!exact, 'revealed event matches unaltered TIMELINE: ' + ev.e);
        t.expect(wrongKey[i].includes(String(ev.y)) && wrongKey[i].includes(ev.e) && wrongKey[i].includes(ev.s),
          `wrong key row ${i} has exact year, text and source: ${wrongKey[i]}`);
      }
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // Now land again with seed 25 and complete the CORRECT order
      await t.game('setState', { trail: { players: [{ node: nb, stamps: sevenStamps }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.seed(25);
      await t.game('act', 'choose', warpNode);
      await t.game('act', 'finishAnim');
      s = await phase(t, 'order');
      const evs2 = s.trail.pending.events;
      for (const ev of evs2) t.expect(!YEAR_GIVEAWAY_RE.test(ev.e), 'second seed 25 deal also year-free: ' + ev.e);
      await t.game('act', 'orderCorrect');
      s = await phase(t, 'orderResult');
      t.equal(s.trail.pending.ok, true, 'correct order accepted');
      const rightAsc = [0, 1, 2].sort((a, b) => evs2[a].y - evs2[b].y);
      const rightKey = await t.page.locator('#modal .order-key li').allInnerTexts();
      for (let i = 0; i < 3; i++) {
        const ev = evs2[rightAsc[i]];
        t.expect(rightKey[i].includes(String(ev.y)) && rightKey[i].includes(ev.e) && rightKey[i].includes(ev.s),
          `right key row ${i} has exact year, text and source: ${rightKey[i]}`);
      }
      await t.shot('w2b06-warp-result');
      await t.game('act', 'continue');
      s = await phase(t, 'warp');
      t.equal(s.trail.pending.options, [missingNode], 'only missing landmark offered');
      await t.page.locator('#modal [data-act="warp"]').first().click();
      await t.game('act', 'finishAnim');
      s = await phase(t, 'question');
      t.equal(s.trail.players[0].node, missingNode, 'warped to missing landmark');
      t.equal(s.question.purpose, 'warpLandmark', 'opened landmark question');
      t.equal(s.question.category, missingCat, 'question matches missing landmark category');
    },
  },
];
