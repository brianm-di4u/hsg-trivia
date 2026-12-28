// WF-7 Wave 7 Batch W7-B01 regression test for W6-S3-04 (LEGACY-CD-WF0-10, LEGACY-CD-WF6-04):
// pickQuestion() enforces requested difficulty before falling back away from thin PLACE_RES matches
// (Central Avenue Easy History, Park Avenue Hard People), prioritizes PLACE_RES within each difficulty
// tier (Bathhouse Row Medium), never crosses categories, and leaves data/questions.json untouched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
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
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S3-04 landmark_pick_respects_requested_difficulty_tier: Central Easy, Park Hard, and Row Medium honor requested difficulty inside category', () => {
    const bankHash = crypto.createHash('sha256').update(fs.readFileSync(REPO + 'data/questions.json')).digest('hex');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json untouched');

    const r = inNode(`
      const { BANK, isAbout, pickQuestion } = await imp('data.js');
      const { makeRng } = await imp('util.js');

      const drawFresh = (opts, n = 20) => {
        const out = [];
        for (let seed = 1; seed <= n; seed++) {
          const asked = [];
          const q = pickQuestion(makeRng(seed), asked, opts);
          out.push({ id: q.id, category: q.category, difficulty: q.difficulty, about: isAbout(q, opts.place) });
        }
        return out;
      };

      const centralEasy = drawFresh({ category: 'History', place: 'central', difficulty: 'easy' }, 20);
      const parkHard = drawFresh({ category: 'People', place: 'park', difficulty: 'hard' }, 20);
      const rowMed = drawFresh({ category: 'Places & Landmarks', place: 'row', difficulty: 'medium' }, 20);
      const centralMed = drawFresh({ category: 'History', place: 'central', difficulty: 'medium' }, 200);
      const parkEasy = drawFresh({ category: 'People', place: 'park', difficulty: 'easy' }, 200);

      // Single-session exhaustion for Bathhouse Row Medium: all Medium PLACE_RES matches come first, then remaining Medium in-category.
      const rowMedAboutCount = BANK.filter((q) => q.category === 'Places & Landmarks' && q.difficulty === 'medium' && isAbout(q, 'row')).length;
      const rowMedTotal = BANK.filter((q) => q.category === 'Places & Landmarks' && q.difficulty === 'medium').length;
      const rowSeq = [];
      const asked = [];
      const rng = makeRng(42);
      for (let i = 0; i < rowMedTotal; i++) {
        const q = pickQuestion(rng, asked, { category: 'Places & Landmarks', place: 'row', difficulty: 'medium' });
        rowSeq.push({ id: q.id, category: q.category, difficulty: q.difficulty, about: isAbout(q, 'row') });
      }

      console.log(JSON.stringify({ centralEasy, parkHard, rowMed, centralMed, parkEasy, rowMedAboutCount, rowMedTotal, rowSeq }));
    `);

    // 1. Central Avenue Easy -> all 20 draws are Easy History (never forced to Medium/Hard or another category)
    assert.equal(r.centralEasy.length, 20, '20 Central Avenue Easy draws');
    assert.ok(r.centralEasy.every((q) => q.category === 'History' && q.difficulty === 'easy'),
      'Central Avenue Easy always returns Easy History: ' + JSON.stringify(r.centralEasy.slice(0, 5)));
    assert.ok(new Set(r.centralEasy.map((q) => q.id)).size >= 8,
      'Central Avenue Easy draws across full Easy History pool (not trapped on 2-3 cards)');

    // 2. Park Avenue Hard -> all 20 draws are Hard People (never degraded to Easy/Medium or another category)
    assert.equal(r.parkHard.length, 20, '20 Park Avenue Hard draws');
    assert.ok(r.parkHard.every((q) => q.category === 'People' && q.difficulty === 'hard'),
      'Park Avenue Hard always returns Hard People: ' + JSON.stringify(r.parkHard.slice(0, 5)));
    assert.ok(new Set(r.parkHard.map((q) => q.id)).size >= 8,
      'Park Avenue Hard draws across full Hard People pool');

    // 3. Bathhouse Row Medium -> all 20 fresh draws are Medium Places & Landmarks AND PLACE_RES matches
    assert.equal(r.rowMed.length, 20, '20 Bathhouse Row Medium draws');
    assert.ok(r.rowMed.every((q) => q.category === 'Places & Landmarks' && q.difficulty === 'medium' && q.about === true),
      'Bathhouse Row Medium prioritizes PLACE_RES matches at Medium difficulty: ' + JSON.stringify(r.rowMed.slice(0, 5)));

    // 4. Thin 1-2 card local slices (Central Medium, Park Easy) retain strong local preference without 100% single/two-card trapping (W6-S1-02 / CD-WF6-32)
    assert.ok(r.centralMed.every((q) => q.category === 'History' && q.difficulty === 'medium'),
      'Central Avenue Medium stays strictly inside Medium History');
    const centralMedLocal = r.centralMed.filter((q) => q.about).length / r.centralMed.length;
    assert.ok(centralMedLocal >= 0.25 && centralMedLocal < 0.85 && new Set(r.centralMed.map((q) => q.id)).size >= 12,
      `Central Avenue Medium prefers local matches without 2-card trapping (localRate=${centralMedLocal.toFixed(3)})`);
    assert.ok(r.parkEasy.every((q) => q.category === 'People' && q.difficulty === 'easy'),
      'Park Avenue Easy stays strictly inside Easy People');
    const parkEasyLocal = r.parkEasy.filter((q) => q.about).length / r.parkEasy.length;
    assert.ok(parkEasyLocal >= 0.25 && parkEasyLocal < 0.85 && new Set(r.parkEasy.map((q) => q.id)).size >= 12,
      `Park Avenue Easy prefers local matches without 1-card trapping (localRate=${parkEasyLocal.toFixed(3)})`);

    // 5. Exhaustion order within a session: all Medium PLACE_RES matches first, then remaining Medium in-category before degrading tier
    assert.ok(r.rowMedAboutCount > 0 && r.rowMedTotal > r.rowMedAboutCount, 'Bathhouse Row has both local and general Medium questions');
    assert.ok(r.rowSeq.slice(0, r.rowMedAboutCount).every((q) => q.about && q.difficulty === 'medium' && q.category === 'Places & Landmarks'),
      'all local Medium Row matches drawn first');
    assert.ok(r.rowSeq.slice(r.rowMedAboutCount).every((q) => !q.about && q.difficulty === 'medium' && q.category === 'Places & Landmarks'),
      'remaining in-category Medium questions drawn before degrading difficulty');
  }),
];
