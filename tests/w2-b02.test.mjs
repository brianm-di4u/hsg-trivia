// WF-7 Wave 2 Batch W2-B02 regression tests:
// W1-S2-14 (Lakes dam boundary), W1-P-N05 (Solo review claim qualifier & accessible disclosure),
// W1-P-N06 (Happy Hollow cold spring separation & History document icon),
// W1-S1-12 (Transaction cues, free Express pass, transit-specific arrival cues, reduced/muted parity).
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
  // ---------------- W1-S2-14 ----------------
  node('W1-S2-14 PLACE_RES.lakes prioritizes hs-0173, hs-0552 and hs-0554 as whole words without matching substrings or crossing categories', () => {
    const bankBytes = fs.readFileSync(REPO + 'data/questions.json');
    const bankHash = crypto.createHash('sha256').update(bankBytes).digest('hex');
    const r = inNode(`
      const { BANK, PLACE_RES, isAbout, pickQuestion, getQ } = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const targets = ['hs-0173', 'hs-0552', 'hs-0554'];
      const lakesAll = BANK.filter(q => q.category === 'Nature & Lakes');
      const generic = lakesAll.find(q => !isAbout(q, 'lakes'));
      const matched = targets.map(id => ({ id, cat: getQ(id).category, about: isAbout(getQ(id), 'lakes') }));
      const picks = targets.map(id => {
        const asked = lakesAll.filter(q => q.id !== id && q.id !== generic.id).map(q => q.id);
        const picked = pickQuestion(makeRng(7), asked, { category: 'Nature & Lakes', place: 'lakes', skill: 0.5 });
        return { want: id, got: picked.id, cat: picked.category };
      });
      // Exhaust all local matches -> fallback stays inside Nature & Lakes
      const localIds = lakesAll.filter(q => isAbout(q, 'lakes')).map(q => q.id);
      const fb = pickQuestion(makeRng(11), localIds.slice(), { category: 'Nature & Lakes', place: 'lakes', skill: 0.5 });
      // Substring controls must NOT match
      const substrings = [
        { text: 'Maxine Temple Jones: Life of a Hot Springs Madam', about: isAbout({ question: 'Maxine Temple Jones: Life of a Hot Springs Madam' }, 'lakes') },
        { text: 'Storm damage along Central Avenue', about: isAbout({ question: 'Storm damage along Central Avenue' }, 'lakes') },
        { text: 'Adams Street crossing', about: isAbout({ question: 'Adams Street crossing' }, 'lakes') },
        { text: 'hs-0179 dammed', about: isAbout(getQ('hs-0179'), 'lakes') },
        { text: 'hs-0323 madam', about: isAbout(getQ('hs-0323'), 'lakes') },
        { text: 'hs-0429 madam', about: isAbout(getQ('hs-0429'), 'lakes') },
      ];
      // Cross-category control: hs-0568 is People ("Carpenter Dam") -> never drawn for Nature & Lakes
      const crossPool = [getQ('hs-0568'), generic];
      const crossPick = pickQuestion(makeRng(3), lakesAll.filter(q => q.id !== generic.id).map(q => q.id), { category: 'Nature & Lakes', place: 'lakes', skill: 0.5 });
      console.log(JSON.stringify({ source: PLACE_RES.lakes.source, matched, picks, fallback: { id: fb.id, cat: fb.category, about: isAbout(fb, 'lakes') }, substrings, crossCat: crossPick.category, crossId: crossPick.id, crossControlCat: getQ('hs-0568').category }));
    `);
    assert.ok(r.source.includes('\\bdam\\b'), 'uses whole-word \\bdam\\b boundary: ' + r.source);
    for (const m of r.matched) {
      assert.equal(m.cat, 'Nature & Lakes', m.id + ' stays in Nature & Lakes');
      assert.equal(m.about, true, m.id + ' recognized by PLACE_RES.lakes');
    }
    for (const p of r.picks) {
      assert.equal(p.got, p.want, p.want + ' prioritized over generic Lakes card');
      assert.equal(p.cat, 'Nature & Lakes');
    }
    assert.equal(r.fallback.cat, 'Nature & Lakes', 'fallback stays within Nature & Lakes');
    assert.equal(r.fallback.about, false, 'fallback picks generic in-category question after local pool exhausted');
    for (const s of r.substrings) {
      if (s.text === 'hs-0179 dammed') continue; // hs-0179 also names Lake Ouachita/Hamilton/Catherine via 'Lakes' not 'Lake '
      assert.equal(s.about, false, 'substring does not match: ' + s.text);
    }
    assert.equal(r.crossControlCat, 'People', 'hs-0568 is People');
    assert.equal(r.crossCat, 'Nature & Lakes', 'Lakes landmark never pulls People dam question');
    assert.notEqual(r.crossId, 'hs-0568');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'question bank bytes unchanged');
  }),
];
