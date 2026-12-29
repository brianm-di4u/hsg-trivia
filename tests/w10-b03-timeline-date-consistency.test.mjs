// W10-B03 (W6-P-N02 / CD-WF6-40 / LEGACY-CD-WF0-06 / LEGACY-CD-WF0-10 / LEGACY-CD-WF0-13):
// Exclude the three timeline-lite rows contradicting owner-audited questions (events/300 2012
// Superior Bathhouse Brewery vs hs-0102/hs-0584 2013; events/280 2005 Running of the Tubs vs
// hs-0379 2006; events/114 1911 Hale electric cave vs Decision 65 / hs-0612) strictly inside
// src/js/data.js isStandaloneTimelineEvent() while keeping >= 20 clean entries per non-ancient
// era and leaving data/questions.json, data/timeline-lite.json, and research/trivia-bank.json untouched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });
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

export const tests = [
  node('W6-P-N02 timeline_excludes_question_contradicting_dates: excludes events/300, events/280, and events/114 across isStandaloneTimelineEvent, 500 pickOrdering, and 500 pickPostcard draws while preserving >= 20 entries per non-ancient era and bank consistency', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');
    assert.equal(sha256('data/timeline-lite.json'), 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json untouched');
    assert.equal(sha256('research/trivia-bank.json'), 'de5d70a3036f0b13714c0ca9adffe3920b132cf27a250be32bb815fb84cfc357', 'research/trivia-bank.json untouched');

    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const badIdx = [114, 280, 300];
      const badRows = badIdx.map((i) => ({
        i,
        y: D.EVENTS[i].y,
        e: D.EVENTS[i].e,
        keptObj: D.isStandaloneTimelineEvent(D.EVENTS[i]),
        keptStr: D.isStandaloneTimelineEvent(D.EVENTS[i].e),
      }));
      const badKeys = new Set(badIdx.map((i) => D.EVENTS[i].y + '|' + D.EVENTS[i].e));

      // Audited question cross-check from data/questions.json
      const q102 = D.getQ('hs-0102');
      const q584 = D.getQ('hs-0584');
      const q379 = D.getQ('hs-0379');
      const q612 = D.getQ('hs-0612');
      const tubsYear = Number(q379.answer);
      const breweryYear = Number((q102.explanation.match(/\\b(20\\d{2})\\b/) || [])[1]);
      const breweryYear2 = Number((q584.explanation.match(/\\b(20\\d{2})\\b/) || [])[1]);

      const contradictions = [];
      const eraCounts = {};
      const eraUndated = {};
      for (const era of D.ERAS) { eraCounts[era.id] = 0; eraUndated[era.id] = 0; }
      for (let i = 0; i < D.EVENTS.length; i++) {
        const ev = D.EVENTS[i];
        if (!D.isStandaloneTimelineEvent(ev)) continue;
        eraCounts[ev.era]++;
        if (!D.hasOrderYear(ev)) eraUndated[ev.era]++;
        if (/Superior Bathhouse Brewery/i.test(ev.e) && ev.y !== breweryYear) {
          contradictions.push({ i, rule: 'superior-brewery', evY: ev.y, bankY: breweryYear, e: ev.e });
        }
        if (/First Running of the Tubs/i.test(ev.e) && ev.y !== tubsYear) {
          contradictions.push({ i, rule: 'running-of-the-tubs', evY: ev.y, bankY: tubsYear, e: ev.e });
        }
        if (/Hale.*(?:electric|hot)\\s+cave/i.test(ev.e)) {
          contradictions.push({ i, rule: 'hale-cave-closing-year', evY: ev.y, bankY: null, e: ev.e });
        }
      }

      // Preserve legitimate non-contradicting Superior, Hale, and Running of the Tubs rows.
      const keptValid = [88, 127, 238, 324, 329].map((i) => ({
        i,
        y: D.EVENTS[i].y,
        e: D.EVENTS[i].e,
        kept: D.isStandaloneTimelineEvent(D.EVENTS[i]),
      }));

      // 500 seeded pickOrdering draws + 100 fallback draws + 500 pickPostcard draws.
      const orderHits = [];
      const oRng = makeRng(303);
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

      const pcHits = [];
      const pcRng = makeRng(404);
      for (let i = 0; i < 500; i++) {
        const pc = D.pickPostcard(pcRng);
        if (badKeys.has(pc.y + '|' + pc.e)) pcHits.push({ draw: i, y: pc.y, e: pc.e });
      }

      console.log(JSON.stringify({
        totalEvents: D.EVENTS.length,
        breweryYear,
        breweryYear2,
        tubsYear,
        q612HasClosingYear: /\\b1911\\b/.test(q612.question + ' ' + q612.explanation),
        badRows,
        contradictions,
        keptValid,
        orderHits,
        pcHits,
        eraCounts,
        eraUndated,
      }));
    `);

    assert.equal(r.totalEvents, 348, 'all 348 timeline entries preserved in EVENTS');
    assert.equal(r.breweryYear, 2013, 'hs-0102 confirms Superior Bathhouse Brewery opened in 2013');
    assert.equal(r.breweryYear2, 2013, 'hs-0584 confirms Superior Bathhouse Brewery opened in 2013');
    assert.equal(r.tubsYear, 2006, 'hs-0379 confirms Running of the Tubs began in 2006');
    assert.equal(r.q612HasClosingYear, false, 'hs-0612 omits 1911 closing year per Decision 65');

    for (const row of r.badRows) {
      assert.equal(row.keptObj, false, `events/${row.i} (${row.y} ${row.e}) excluded as object`);
      assert.equal(row.keptStr, false, `events/${row.i} (${row.y} ${row.e}) excluded as string`);
    }
    assert.deepEqual(r.contradictions, [], '0 audited-date contradictions among live timeline entries: ' + JSON.stringify(r.contradictions));
    assert.deepEqual(r.orderHits, [], '0 contradicting rows in 500 pickOrdering + 100 fallback draws: ' + JSON.stringify(r.orderHits.slice(0, 5)));
    assert.deepEqual(r.pcHits, [], '0 contradicting rows in 500 pickPostcard draws: ' + JSON.stringify(r.pcHits.slice(0, 5)));
    for (const row of r.keptValid) {
      assert.equal(row.kept, true, `non-contradicting events/${row.i} (${row.y} ${row.e}) preserved`);
    }
    for (const era of ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern']) {
      assert.ok(r.eraCounts[era] >= 20, `${era} retains >= 20 clean entries (got ${r.eraCounts[era]})`);
      assert.ok(r.eraUndated[era] >= 20, `${era} retains >= 20 undated clean entries (got ${r.eraUndated[era]})`);
    }
  }),
];
