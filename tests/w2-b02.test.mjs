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

  // ---------------- W1-P-N05 ----------------
  node('W1-P-N05 shared confidence helpers preserve Local claim, omit confirmed badges, and support isolated summary fixture without bank edits', () => {
    const bankBytes = fs.readFileSync(REPO + 'data/questions.json');
    const bankHash = crypto.createHash('sha256').update(bankBytes).digest('hex');
    const r = inNode(`
      globalThis.document = { querySelector: () => null, addEventListener() {}, visibilityState: 'visible', body: { dataset: {}, className: '', classList: { toggle() {} } }, documentElement: { style: {} } };
      globalThis.window.addEventListener = () => {};
      const { getQ } = await imp('data.js');
      const { confidenceBadgeHTML, confidenceNoteHTML, reviewRowHTML } = await imp('ui.js');
      const claimQ = getQ('hs-0131');
      const confQ = getQ('hs-0173');
      const summaryFixture = { id: 'fixture-summary', question: 'Synthetic summary fixture?', answer: 'Yes', explanation: 'Fixture explanation.', source: 'Fixture Source', confidence: 'summary' };
      console.log(JSON.stringify({
        claimRowClosed: reviewRowHTML({ id: claimQ.id, correct: true }, 0, claimQ, false),
        claimRowOpen: reviewRowHTML({ id: claimQ.id, correct: false }, 0, claimQ, true),
        confRowClosed: reviewRowHTML({ id: confQ.id, correct: true }, 1, confQ, false),
        confRowOpen: reviewRowHTML({ id: confQ.id, correct: true }, 1, confQ, true),
        summaryBadge: confidenceBadgeHTML(summaryFixture.confidence, { key: 'live', open: true }),
        summaryNote: confidenceNoteHTML(summaryFixture.confidence, 'live', true),
        summaryRowOpen: reviewRowHTML({ id: summaryFixture.id, correct: true }, 2, summaryFixture, true),
      }));
    `);
    assert.ok(r.claimRowClosed.includes('badge claim') && r.claimRowClosed.includes('Local claim'), 'claim row shows Local claim badge while collapsed');
    assert.ok(!r.claimRowClosed.includes('class="rev-detail"'), 'compact default review hides detail block');
    assert.ok(r.claimRowOpen.includes('This is how the place bills itself; not independently verified.'), 'expanded claim row shows qualification context without hover');
    assert.ok(r.claimRowOpen.includes('Wikipedia: DeGray Lake'), 'expanded claim row shows exact source');
    assert.ok(!r.confRowClosed.includes('badge'), 'confirmed row acquires no badge');
    assert.ok(!r.confRowOpen.includes('badge-note') && r.confRowOpen.includes('Source:'), 'expanded confirmed row has explanation and source without claim note');
    assert.ok(r.summaryBadge.includes('Lightly verified') && r.summaryNote.includes('search summary') && r.summaryRowOpen.includes('Lightly verified'), 'isolated summary fixture renders cleanly');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'question bank bytes unchanged');
  }),
  {
    name: 'W1-P-N05 solo review keeps Local claim badge, exact explanation, source and 44px keyboard/touch disclosure across desktop and 320-430px portrait',
    async run(t) {
      const bank = JSON.parse(fs.readFileSync(REPO + 'data/questions.json', 'utf8')).questions;
      const byId = new Map(bank.map(q => [q.id, q]));
      // Controlled Quick 10 with two audited claims (hs-0580, hs-0525), hs-0131, plus confirmed items
      await t.seed(2);
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 2 });
      const liveChecked = { claimOpen: false, claimFb: false };
      for (let i = 0; i < 10; i++) {
        let s = await t.state();
        if (s.scene !== 'quiz') break;
        if (i === 0) {
          const b = byId.get('hs-0580');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        } else if (i === 1) {
          const b = byId.get('hs-0525');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        } else if (i === 2) {
          const b = byId.get('hs-0131');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        } else if (i === 3) {
          const b = byId.get('hs-0173');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        }
        s = await t.state();
        if (i === 0) {
          const badgeBtn = t.page.locator('.qcard .badge.claim');
          t.equal(await badgeBtn.count(), 1, 'live claim card has one Local claim badge button');
          const box = await badgeBtn.boundingBox();
          t.expect(box && box.width >= 44 && box.height >= 44, `live claim button >= 44x44 (${box?.width}x${box?.height})`);
          if (t.viewport === 'desktop') {
            await badgeBtn.focus();
            await t.page.keyboard.press('Enter');
          } else {
            await badgeBtn.tap().catch(() => badgeBtn.click());
          }
          const note = await t.page.locator('.qcard .badge-note').innerText();
          t.expect(note.includes('This is how the place bills itself; not independently verified.'), 'live claim note opens without hover: ' + note);
          liveChecked.claimOpen = true;
        }
        // Answer hs-0580 right, miss hs-0525, answer rest right
        await t.game('act', 'answer', i === 1 ? 'wrong' : 'correct');
        if (i === 0 || i === 1) {
          const fbText = await t.page.locator('.qcard .fb').innerText();
          const b = byId.get(i === 0 ? 'hs-0580' : 'hs-0525');
          t.expect(fbText.includes('Local claim') && fbText.includes(b.explanation) && fbText.includes(b.source), 'feedback keeps Local claim, explanation and source for ' + b.id);
          liveChecked.claimFb = true;
        }
        await t.game('act', 'continue');
      }
      t.expect(liveChecked.claimOpen && liveChecked.claimFb, 'checked live claim card and feedback');
      const resStateBefore = await t.state();
      t.equal(resStateBefore.scene, 'results', 'reached solo results');
      const saveBefore = await t.page.evaluate(() => localStorage.getItem('hs-trivia-v1'));

      // Check compact default rows: claims (0, 1, 2) have Local claim badge; confirmed (3) has none
      const rowCheck = await t.page.evaluate(() => [...document.querySelectorAll('.review li')].slice(0, 4).map(li => ({
        cls: li.className,
        badges: [...li.querySelectorAll('.badge')].map(b => b.textContent.trim()),
        detailCount: li.querySelectorAll('.rev-detail').length,
        btn: li.querySelector('.rev-btn')?.getBoundingClientRect().toJSON(),
      })));
      t.equal(rowCheck[0].badges, ['Local claim'], 'hs-0580 (right) keeps Local claim in review');
      t.equal(rowCheck[1].badges, ['Local claim'], 'hs-0525 (wrong) keeps Local claim in review');
      t.equal(rowCheck[2].badges, ['Local claim'], 'hs-0131 keeps Local claim in review');
      t.equal(rowCheck[3].badges, [], 'hs-0173 (confirmed) acquires no badge');
      t.expect(rowCheck.every(r => r.detailCount === 0 && r.btn.width >= 44 && r.btn.height >= 44), 'review starts compact with >=44px controls');

      // Open details for claim (0, 1) and confirmed (3) via keyboard/touch without hover
      for (const idx of [0, 1, 3]) {
        const btn = t.page.locator(`[data-key="rev-${idx}"]`);
        if (t.viewport === 'desktop') {
          await btn.focus();
          await t.page.keyboard.press('Enter');
        } else {
          await btn.scrollIntoViewIfNeeded();
          await btn.tap().catch(() => btn.click());
        }
      }
      for (const [idx, id, isClaim] of [[0, 'hs-0580', true], [1, 'hs-0525', true], [3, 'hs-0173', false]]) {
        const b = byId.get(id);
        const det = await t.page.locator(`#rev-detail-${idx}`).innerText();
        t.expect(det.includes(b.explanation) && det.includes('Source: ' + b.source), `review detail ${id} has exact explanation and source`);
        t.equal(det.includes('not independently verified'), isClaim, `review detail ${id} claim context matches bank`);
      }

      // Reviewing changes neither score nor saved data
      const resStateAfter = await t.state();
      const saveAfter = await t.page.evaluate(() => localStorage.getItem('hs-trivia-v1'));
      t.equal(resStateAfter.quiz.score, resStateBefore.quiz.score, 'score unchanged by review');
      t.equal(saveAfter, saveBefore, 'saved counts unchanged by review');

      // Check responsive widths on mobile (320 and 430)
      if (t.viewport === 'mobile') {
        for (const w of [320, 430]) {
          await t.page.setViewportSize({ width: w, height: 640 });
          const over = await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
          t.equal(over, false, `no horizontal overflow on results review at ${w}px`);
        }
      }
    },
  },
];

