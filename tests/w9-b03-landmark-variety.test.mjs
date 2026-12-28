// WF-7 Wave 9 Batch W9-B03 regression test for W6-S1-02 (CD-WF6-32, CD-WF3-16, LEGACY-CD-WF6-04, LEGACY-CD-WF0-10):
// Removes dead PLACE_RES.hollow without stretching non-Hollow lore across districts,
// retains deterministic local priority when localN >= 3 (Bathhouse Row, Lakes, Bridge, Ballfields),
// blends tiny 1-2 card local slices (Oaklawn Easy, Park Easy/Medium, Central Medium/Hard) with
// their same-category, same-difficulty pool to eliminate 100% single-card trapping while keeping
// strong local preference, and leaves data/questions.json byte-identical.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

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
  node('W6-S1-02 w6s1_landmark_tiny_slice_no_single_card_trap: 200 fresh draws break 1-2 card repeat traps with strong local bias, clean dead hollow regex, and keep 100% in-category + Row exhaustion', (t) => {
    const bankHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');

    const r = inNode(`
      const { BANK, PLACE_RES, isAbout, pickQuestion } = await imp('data.js');
      const { DISTRICTS } = await imp('board.js');
      const { makeRng } = await imp('util.js');

      const sweep = (opts, n = 200) => {
        const ids = [], cats = new Set(), diffs = new Set();
        let localHits = 0;
        for (let seed = 1; seed <= n; seed++) {
          const asked = [];
          const q = pickQuestion(makeRng(seed), asked, opts);
          ids.push(q.id);
          cats.add(q.category);
          diffs.add(q.difficulty);
          if (isAbout(q, opts.place)) localHits++;
        }
        return {
          n,
          unique: new Set(ids).size,
          unique20: new Set(ids.slice(0, 20)).size,
          localHits,
          localRate: +(localHits / n).toFixed(3),
          cats: [...cats],
          diffs: [...diffs],
        };
      };

      const res = {
        hasDeadHollowRegex: Object.prototype.hasOwnProperty.call(PLACE_RES, 'hollow'),
        hollowMatches: BANK.filter((q) => isAbout(q, 'hollow')).length,
        centralEasy: sweep({ category: 'History', place: 'central', difficulty: 'easy' }, 200),
        centralMed: sweep({ category: 'History', place: 'central', difficulty: 'medium' }, 200),
        centralHard: sweep({ category: 'History', place: 'central', difficulty: 'hard' }, 200),
        parkEasy: sweep({ category: 'People', place: 'park', difficulty: 'easy' }, 200),
        parkMed: sweep({ category: 'People', place: 'park', difficulty: 'medium' }, 200),
        parkHard: sweep({ category: 'People', place: 'park', difficulty: 'hard' }, 200),
        oaklawnEasy: sweep({ category: 'Entertainment', place: 'oaklawn', difficulty: 'easy' }, 200),
        oaklawnMed: sweep({ category: 'Entertainment', place: 'oaklawn', difficulty: 'medium' }, 200),
        rowMed: sweep({ category: 'Places & Landmarks', place: 'row', difficulty: 'medium' }, 200),
        hollowEasy: sweep({ category: 'Legends & Oddities', place: 'hollow', difficulty: 'easy' }, 200),
        hollowMed: sweep({ category: 'Legends & Oddities', place: 'hollow', difficulty: 'medium' }, 200),
      };

      // Bathhouse Row Medium single-session exhaustion: all local Medium matches first, then remaining Medium in-category.
      const rowMedAbout = BANK.filter((q) => q.category === 'Places & Landmarks' && q.difficulty === 'medium' && isAbout(q, 'row')).length;
      const rowMedTotal = BANK.filter((q) => q.category === 'Places & Landmarks' && q.difficulty === 'medium').length;
      const rowSeq = [];
      const asked = [];
      const rng = makeRng(42);
      for (let i = 0; i < rowMedTotal; i++) {
        const q = pickQuestion(rng, asked, { category: 'Places & Landmarks', place: 'row', difficulty: 'medium' });
        rowSeq.push({ id: q.id, cat: q.category, diff: q.difficulty, about: isAbout(q, 'row') });
      }
      res.rowExhaustion = {
        aboutCount: rowMedAbout,
        total: rowMedTotal,
        allLocalFirst: rowSeq.slice(0, rowMedAbout).every((q) => q.about && q.diff === 'medium' && q.cat === 'Places & Landmarks'),
        restGeneric: rowSeq.slice(rowMedAbout).every((q) => !q.about && q.diff === 'medium' && q.cat === 'Places & Landmarks'),
      };

      // Cross-category invariant across all 8 districts x 3 difficulties x 25 seeds.
      let crossCat = 0;
      for (const d of DISTRICTS) {
        for (const diff of ['easy', 'medium', 'hard']) {
          for (let seed = 1; seed <= 25; seed++) {
            const q = pickQuestion(makeRng(seed), [], { category: d.cat, place: d.key, difficulty: diff });
            if (q.category !== d.cat) crossCat++;
          }
        }
      }
      res.crossCat = crossCat;
      console.log(JSON.stringify(res));
    `);

    assert.equal(r.hasDeadHollowRegex, false, 'dead PLACE_RES.hollow removed cleanly');
    assert.equal(r.hollowMatches, 0, 'zero non-Hollow lore misattributed to Happy Hollow (CD-WF3-16)');
    assert.equal(r.crossCat, 0, '100% of draws across all 8 districts stay strictly in-category (LEGACY-CD-WF6-04)');

    // Full-pool variety preserved on Central Easy & Park Hard (CD-WF6-32)
    assert.ok(r.centralEasy.unique20 >= 8, `Central Easy >= 8 unique in 20 draws (got ${r.centralEasy.unique20})`);
    assert.deepEqual(r.centralEasy.cats, ['History']);
    assert.deepEqual(r.centralEasy.diffs, ['easy']);
    assert.ok(r.parkHard.unique20 >= 8, `Park Hard >= 8 unique in 20 draws (got ${r.parkHard.unique20})`);
    assert.deepEqual(r.parkHard.cats, ['People']);
    assert.deepEqual(r.parkHard.diffs, ['hard']);

    // Tiny 1-2 card slices no longer pin 100% of fresh visits while retaining strong local bias
    for (const [label, row, cat, diff, baseRate] of [
      ['Oaklawn Easy', r.oaklawnEasy, 'Entertainment', 'easy', 1 / 29],
      ['Park Easy', r.parkEasy, 'People', 'easy', 1 / 29],
      ['Park Medium', r.parkMed, 'People', 'medium', 1 / 21],
      ['Central Medium', r.centralMed, 'History', 'medium', 2 / 26],
      ['Central Hard', r.centralHard, 'History', 'hard', 1 / 26],
      ['Oaklawn Medium', r.oaklawnMed, 'Entertainment', 'medium', 2 / 30],
    ]) {
      assert.deepEqual(row.cats, [cat], `${label} stays in ${cat}`);
      assert.deepEqual(row.diffs, [diff], `${label} stays at ${diff}`);
      assert.ok(row.localRate < 0.85, `${label} is not trapped on 1-2 cards (localRate=${row.localRate}, unique=${row.unique})`);
      assert.ok(row.localRate >= baseRate * 3 && row.localRate >= 0.25,
        `${label} retains strong local bias >= 3x baseline (localRate=${row.localRate}, baseline=${baseRate.toFixed(3)})`);
      assert.ok(row.unique >= 12, `${label} draws broad variety across 200 seeds (unique=${row.unique})`);
    }

    // Bathhouse Row Medium keeps 100% local priority & full single-session exhaustion
    assert.equal(r.rowMed.localRate, 1, 'Bathhouse Row Medium keeps 100% local priority (localN >= 3)');
    assert.equal(r.rowExhaustion.allLocalFirst, true, 'Bathhouse Row Medium draws all 12 local matches first');
    assert.equal(r.rowExhaustion.restGeneric, true, 'Bathhouse Row Medium draws remaining Medium in-category afterward');

    // Happy Hollow retains full-pool Legends & Oddities variety
    assert.deepEqual(r.hollowEasy.cats, ['Legends & Oddities']);
    assert.ok(r.hollowEasy.unique20 >= 8, `Happy Hollow Easy variety >= 8 in 20 draws (got ${r.hollowEasy.unique20})`);

    t.log('tiny-slice rates:', JSON.stringify({
      oaklawnEasy: { localRate: r.oaklawnEasy.localRate, unique: r.oaklawnEasy.unique },
      parkEasy: { localRate: r.parkEasy.localRate, unique: r.parkEasy.unique },
      centralMed: { localRate: r.centralMed.localRate, unique: r.centralMed.unique },
      rowMed: { localRate: r.rowMed.localRate, unique: r.rowMed.unique },
    }));
  }),
];
