// W10-B04 (W6-S3-01 / CD-WF6-39 / LEGACY-CD-WF0-10):
// Bounded resolved-prior-day dailyIds(date, depth = 3) guarantees 0 consecutive-day repeats across
// all 365 days in 2026 and all 3,652 days in 2026-2035 (including all 4 depth-1 chain-shift dates)
// while keeping all five pinned regression dates bit-for-bit identical and data/questions.json untouched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');

const PINNED = {
  '2026-11-16': ['hs-0004', 'hs-0429', 'hs-0472', 'hs-0078', 'hs-0309', 'hs-0203', 'hs-0113'],
  '2026-11-26': ['hs-0330', 'hs-0002', 'hs-0463', 'hs-0208', 'hs-0351', 'hs-0113', 'hs-0542'],
  '2026-12-12': ['hs-0427', 'hs-0394', 'hs-0503', 'hs-0130', 'hs-0087', 'hs-0231', 'hs-0302'],
  '2027-03-01': ['hs-0361', 'hs-0013', 'hs-0481', 'hs-0128', 'hs-0279', 'hs-0536', 'hs-0418'],
  '2027-08-08': ['hs-0320', 'hs-0003', 'hs-0120', 'hs-0385', 'hs-0446', 'hs-0533', 'hs-0221'],
};

const EXPECTED_RAMP = ['easy', 'easy', 'medium', 'medium', 'medium', 'hard', 'hard'];
const HELD_OUT = ['hs-0225', 'hs-0264', 'hs-0388', 'hs-0396', 'hs-0459', 'hs-0460', 'hs-0466'];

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
  node('W6-S3-01 daily_no_consecutive_day_repeats: 0 consecutive repeats across 2026-2035 (3,652 days), 7 distinct confirmed undated categories ramping eemmmhh, and 5 pinned dates exact', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');

    const r = inNode(`
      const Q = await imp('quiz.js');
      const D = await imp('data.js');
      const held = new Set(${JSON.stringify(HELD_OUT)});
      const ramp = ${JSON.stringify(EXPECTED_RAMP)};
      const pinned = {};
      for (const d of ${JSON.stringify(Object.keys(PINNED))}) pinned[d] = Q.dailyIds(d);

      const start = Date.UTC(2026, 0, 1), end = Date.UTC(2035, 11, 31);
      let days = 0, days2026 = 0, pairs2026 = 0, pairs10y = 0;
      const bad2026 = [], bad10y = [], invalidDays = [];
      let prevDate = null, prevIds = null;
      for (let ms = start; ms <= end; ms += 864e5) {
        const d = new Date(ms).toISOString().slice(0, 10);
        const ids = Q.dailyIds(d);
        days++;
        if (d.startsWith('2026-')) days2026++;
        const qs = ids.map((id) => D.getQ(id));
        const ok = ids.length === 7
          && new Set(ids).size === 7
          && qs.every((q, k) => q && q.confidence === 'confirmed' && !D.isDated(q) && !held.has(q.id) && q.difficulty === ramp[k])
          && new Set(qs.map((q) => q.category)).size === 7;
        if (!ok) invalidDays.push(d);
        if (prevIds) {
          pairs10y++;
          if (d.startsWith('2026-') && prevDate.startsWith('2026-')) pairs2026++;
          const shared = ids.filter((id) => prevIds.includes(id));
          if (shared.length) {
            bad10y.push({ prev: prevDate, cur: d, shared });
            if (d.startsWith('2026-') && prevDate.startsWith('2026-')) bad2026.push({ prev: prevDate, cur: d, shared });
          }
        }
        prevDate = d;
        prevIds = ids;
      }

      // Check the 4 CD-WF6-39 depth-1 chain-shift dates explicitly.
      const chainPairs = [
        ['2027-03-28', '2027-03-29'],
        ['2028-04-19', '2028-04-20'],
        ['2029-12-18', '2029-12-19'],
        ['2030-02-17', '2030-02-18'],
      ].map(([a, b]) => {
        const ia = Q.dailyIds(a), ib = Q.dailyIds(b);
        return { a, b, shared: ib.filter((id) => ia.includes(id)) };
      });

      const malformed = Q.dailyIds('not-a-date');
      console.log(JSON.stringify({ days, days2026, pairs2026, pairs10y, bad2026, bad10yCount: bad10y.length, bad10ySample: bad10y.slice(0, 5), invalidDays, pinned, chainPairs, malformedLen: malformed.length }));
    `);

    assert.equal(r.days, 3652, 'evaluated all 3,652 days across 2026-2035');
    assert.equal(r.days2026, 365, 'evaluated all 365 days in 2026');
    assert.equal(r.pairs2026, 364, 'checked all 364 adjacent pairs in 2026');
    assert.equal(r.pairs10y, 3651, 'checked all 3,651 adjacent pairs across 2026-2035');
    assert.deepEqual(r.invalidDays, [], 'every date yields 7 distinct confirmed undated categories with eemmmhh ramp');
    assert.deepEqual(r.bad2026, [], `0 consecutive-day repeats in 2026 (got ${JSON.stringify(r.bad2026.slice(0, 5))})`);
    assert.equal(r.bad10yCount, 0, `0 consecutive-day repeats across 2026-2035 (got ${r.bad10yCount}: ${JSON.stringify(r.bad10ySample)})`);
    for (const pair of r.chainPairs) {
      assert.deepEqual(pair.shared, [], `CD-WF6-39 chain pair ${pair.a}->${pair.b} has 0 shared IDs`);
    }
    assert.deepEqual(r.pinned, PINNED, 'all five pinned regression dates match baseline identically');
    assert.equal(r.malformedLen, 7, 'malformed date string degrades gracefully to 7 IDs');
  }),

  {
    name: 'W6-S3-01 live browser: Daily 2026-01-09 vs 2026-01-10 share 0 questions and pinned 2026-12-12 matches baseline',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true } });

      const startDaily = async (date) => {
        await t.game('newGame', { mode: 'daily', date });
        const st = await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.date === date, 4000, `daily ${date}`);
        return st.quiz.ids.slice();
      };

      const d09 = await startDaily('2026-01-09');
      const d10 = await startDaily('2026-01-10');
      const d12 = await startDaily('2026-12-12');

      t.equal(d09.length, 7, '2026-01-09 has 7 questions');
      t.equal(d10.length, 7, '2026-01-10 has 7 questions');
      t.equal(d10.filter((id) => d09.includes(id)), [], '2026-01-09 and 2026-01-10 share 0 questions (previously repeated hs-0072)');
      t.equal(d12, PINNED['2026-12-12'], '2026-12-12 pinned Daily board matches baseline identically');
    },
  },
];
