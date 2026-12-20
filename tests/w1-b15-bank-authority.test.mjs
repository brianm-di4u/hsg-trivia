// W1-B15 (W1-P-N04 / W6-S6-05 / W6-S1-16): open-question bank authority, choice/removal/purpose
// validation, seat/stamp/target/winner resume integrity, and newer-save/backup protection.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSaveStore, validTrail, validOpenQuestion, restoreDecision } from '../src/js/save.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUESTIONS_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/questions.json'), 'utf8'));
const TIMELINE_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/timeline-lite.json'), 'utf8'));
const BOARD_GEO_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/board-geo.json'), 'utf8'));
const BANK = QUESTIONS_JSON.questions;
const BY_ID = new Map(BANK.map((q) => [q.id, q]));
const Q_0036 = BY_ID.get('hs-0036'); // History, medium, confirmed
const Q_0069 = BY_ID.get('hs-0069'); // Places & Landmarks, easy, confirmed
const Q_0525 = BY_ID.get('hs-0525'); // History, hard, claim
const RETIRED_ID = 'hs-0136';

const KEY = 'hs-trivia-v1';
const BAD_KEY = KEY + '.bad';
const VALID_4 = ['Places & Landmarks', 'History', 'Sports', 'People'];
const UNRELATED = {
  settings: { sound: false, timer: 20, motion: 'reduced', seenCoach: true },
  best: { quick: 1850, era: { frontier: 1400 } },
  stats: { games: 3, wins: 1, byLevel: { easy: [0, 0], medium: [1, 3], hard: [0, 0] }, cat: { History: [5, 7] }, bestStreak: 4, stamps: 4, summits: 1, fastest: { 4: 18 }, stars: { '4:medium': true } },
};

async function loadRules() {
  globalThis.QUESTIONS = QUESTIONS_JSON;
  globalThis.TIMELINE = TIMELINE_JSON;
  globalThis.BOARD_GEO = BOARD_GEO_JSON;
  const game = await import('../src/js/game.js');
  return {
    ECON: game.ECON,
    rollOptions: game.rollOptions,
    lifelineCost: game.lifelineCost,
    wagerCap: game.wagerCap,
    getQ: (id) => BY_ID.get(id),
  };
}

function makePlayer(overrides = {}) {
  return {
    id: 0, name: 'Ada', kind: 'human', level: 'medium',
    shape: 'circle', color: '#D7263D', node: 19, stamps: [],
    tickets: 5, rerolls: 0, skill: 0.35, skip: false,
    correct: 0, answered: 0, catStats: {}, streak: 0,
    ...overrides,
  };
}

function makeTrail(overrides = {}) {
  return {
    target: 4, qdiff: 'adaptive', round: 2, turn: 0, phase: 'roll',
    roll: null, rerolled: false, dests: [], sel: 0,
    players: [makePlayer()],
    pending: null, log: ['A new trip begins.'], winner: null, lastTurnAt: 1,
    ...overrides,
  };
}

function makeSave(trail, extra = {}) {
  return {
    v: 1,
    settings: { ...UNRELATED.settings },
    best: JSON.parse(JSON.stringify(UNRELATED.best)),
    daily: { last: null, streak: 0, results: {} },
    stats: JSON.parse(JSON.stringify(UNRELATED.stats)),
    ach: { 'first-stamp': '2026-12-01' },
    profile: { title: null, cover: null },
    journal: { row: '2026-12-01' },
    trail,
    asked: [],
    rng: 297,
    trailGeneration: 'gen-w1-b15-1',
    ...extra,
  };
}

function makeQuestionFixture(bankQ, overrides = {}) {
  const choices = [bankQ.wrong[0], bankQ.answer, bankQ.wrong[1], bankQ.wrong[2]];
  return {
    id: bankQ.id,
    category: bankQ.category,
    difficulty: bankQ.difficulty,
    era: bankQ.era,
    text: bankQ.question,
    choices,
    correctIndex: 1,
    chosen: null,
    correct: null,
    removed: [],
    timeLeft: 19.2,
    timeMax: 30,
    purpose: 'district',
    explanation: bankQ.explanation,
    source: bankQ.source,
    sourceUrl: bankQ.sourceUrl,
    confidence: bankQ.confidence,
    ...overrides,
  };
}

function memStorage(initial = null, initialBad = null) {
  const map = new Map();
  if (initial !== null) map.set(KEY, typeof initial === 'string' ? initial : JSON.stringify(initial));
  if (initialBad !== null) map.set(BAD_KEY, initialBad);
  return {
    map,
    storage: () => ({
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
    }),
  };
}

async function seedAndReload(t, payload, badValue = null) {
  await t.page.evaluate(([k, bk, v, bv]) => {
    localStorage.clear();
    if (v !== null) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    if (bv !== null) localStorage.setItem(bk, bv);
  }, [KEY, BAD_KEY, payload, badValue]);
  await t.page.reload({ waitUntil: 'load' });
  await t.page.waitForFunction(() => Boolean(window.__game && document.querySelector('#scene-title')));
}

async function pressControl(t, sel) {
  const loc = t.page.locator(sel).first();
  await loc.waitFor({ state: 'visible', timeout: 5000 });
  if (t.viewport === 'mobile') {
    await loc.scrollIntoViewIfNeeded();
    await loc.tap();
  } else {
    await loc.click();
  }
}

async function answerChoice(t, index) {
  if (t.viewport === 'desktop') {
    await t.page.waitForFunction(() => window.__game.getState().ui.keyGuard === 0, null, { timeout: 3000 });
    await t.page.keyboard.press('abcd'[index]);
  } else {
    await pressControl(t, `#modal [data-act="answer"][data-arg="${index}"]`);
  }
}

export const tests = [
  {
    name: 'W1-P-N04 Node: bank reconstruction, removals, targets, winner/over, Summit eligibility, standalone wagerCap',
    node: true,
    async run() {
      const RULES = await loadRules();
      assert.ok(Q_0036 && Q_0069 && Q_0525, 'reference bank questions exist');
      assert.equal(BY_ID.has(RETIRED_ID), false, 'retired ID is absent from bank');

      // 1. Target validation: only 4, 6, 8 are valid saved targets
      for (const good of [4, 6, 8]) {
        assert.equal(validTrail(makeTrail({ target: good })), true, `target ${good} accepted`);
      }
      for (const bad of [0, 1, 2, 3, 5, 7, 9, '4']) {
        assert.equal(validTrail(makeTrail({ target: bad })), false, `forged target ${bad} rejected`);
      }

      // 2. Forged winner validation: non-null winner on non-over phase or ineligible winner on over rejected
      assert.equal(validTrail(makeTrail({ phase: 'roll', winner: 0 })), false, 'forged winner on roll rejected');
      assert.equal(validTrail(makeTrail({ phase: 'question', winner: 0 })), false, 'forged winner on question rejected');
      assert.equal(validTrail(makeTrail({ phase: 'over', winner: 0, players: [makePlayer({ stamps: VALID_4.slice(0, 3) })] })), false, 'ineligible winner on over rejected');
      assert.equal(validTrail(makeTrail({ phase: 'over', winner: 0, players: [makePlayer({ stamps: VALID_4 })] })), true, 'eligible winner on over remains structurally recognized');

      // 3. Duplicate/non-index seat IDs and repeated/unknown stamps rejected
      assert.equal(validTrail(makeTrail({ players: [makePlayer({ id: 0 }), makePlayer({ id: 0, node: 5 })] })), false, 'duplicate seat ID rejected');
      assert.equal(validTrail(makeTrail({ players: [makePlayer({ id: 0 }), makePlayer({ id: 2, node: 5 })] })), false, 'non-index seat ID rejected');
      assert.equal(validTrail(makeTrail({ players: [makePlayer({ stamps: ['History', 'History'] })] })), false, 'repeated stamp rejected');
      assert.equal(validTrail(makeTrail({ players: [makePlayer({ stamps: ['Places'] })] })), false, 'unknown category stamp rejected');

      // 4. validOpenQuestion: wrong-only distinct removals
      const q36 = makeQuestionFixture(Q_0036);
      assert.equal(validOpenQuestion(q36), true, 'clean open question valid');
      assert.equal(validOpenQuestion({ ...q36, removed: [0, 2] }), true, 'two distinct wrong removals valid');
      for (const badRemoved of [[1, 2], [0, 1], [0, 0], [2], [0, 2, 3], [0, 4], ['0', '2']]) {
        assert.equal(validOpenQuestion({ ...q36, removed: badRemoved }), false, `malformed removed ${JSON.stringify(badRemoved)} rejected`);
      }

      // 5. restoreDecision: stale hs-0036 fields rebuilt from bank; forged pending cleared
      const tStale36 = makeTrail({
        phase: 'question',
        pending: { kind: 'summit', cat: 'History' },
        players: [makePlayer({ node: 19 })],
        question: makeQuestionFixture(Q_0036, {
          text: 'Obsolete stale wording?',
          explanation: 'Wrong outdated explanation.',
          source: 'Fake Pamphlet',
          sourceUrl: 'https://invalid.example/',
          confidence: 'claim',
          difficulty: 'hard',
          era: 'ancient',
        }),
      });
      const r36 = restoreDecision(tStale36, RULES);
      assert.ok(r36 && r36.question, 'stale hs-0036 restores cleanly');
      assert.equal(r36.question.text, Q_0036.question);
      assert.equal(r36.question.explanation, Q_0036.explanation);
      assert.equal(r36.question.source, Q_0036.source);
      assert.equal(r36.question.sourceUrl, Q_0036.sourceUrl);
      assert.equal(r36.question.confidence, 'confirmed');
      assert.equal(r36.question.difficulty, Q_0036.difficulty);
      assert.equal(r36.question.era, Q_0036.era);
      assert.equal(tStale36.pending, null, 'forged summit pending cleared on district restore');

      // 6. restoreDecision: hs-0525 claim rebuilt with spent hint, order, and time preserved
      const tClaim = makeTrail({
        phase: 'question',
        players: [makePlayer({ node: 15, tickets: 3 })],
        question: makeQuestionFixture(Q_0525, {
          text: 'Old peak question?',
          explanation: 'Old peak explanation.',
          source: 'Old source',
          confidence: 'confirmed',
          removed: [0, 2],
          timeLeft: 18.5,
          timeMax: 30,
        }),
      });
      const r525 = restoreDecision(tClaim, RULES);
      assert.ok(r525 && r525.question, 'hs-0525 restores cleanly');
      assert.equal(r525.question.confidence, 'claim', 'Local claim restored from bank');
      assert.equal(r525.question.explanation, Q_0525.explanation);
      assert.equal(r525.question.source, Q_0525.source);
      assert.deepEqual(r525.question.choices, [Q_0525.wrong[0], Q_0525.answer, Q_0525.wrong[1], Q_0525.wrong[2]]);
      assert.deepEqual(r525.question.removed, [0, 2]);
      assert.equal(r525.question.timeLeft, 18.5);
      assert.equal(r525.question.timeMax, 30);

      // 7. restoreDecision: retired ID & removed correct answer return null
      assert.equal(restoreDecision(makeTrail({ phase: 'question', question: makeQuestionFixture(Q_0036, { id: RETIRED_ID }) }), RULES), null, 'retired ID returns null');
      assert.equal(restoreDecision(makeTrail({ phase: 'question', question: makeQuestionFixture(Q_0069, { removed: [1, 0], purpose: 'landmark' }), players: [makePlayer({ node: 5 })] }), RULES), null, 'removed right answer returns null');

      // 8. restoreDecision: Summit eligibility enforced directly (stampCount >= target & hard difficulty & tower node)
      const tSummitIneligible = makeTrail({
        phase: 'question',
        target: 4,
        pending: { kind: 'summit', cat: 'History', redraws: 0 },
        players: [makePlayer({ node: 69, stamps: VALID_4.slice(0, 3) })],
        question: makeQuestionFixture(Q_0525, { purpose: 'summit' }),
      });
      assert.equal(restoreDecision(tSummitIneligible, RULES), null, 'Summit question with < target stamps rejected by restoreDecision');
      const tSummitVaneIneligible = makeTrail({
        phase: 'summit',
        target: 4,
        pending: { kind: 'summit', cat: 'History', redraws: 0 },
        players: [makePlayer({ node: 69, stamps: VALID_4.slice(0, 3) })],
      });
      assert.equal(restoreDecision(tSummitVaneIneligible, RULES), null, 'Summit vane phase with < target stamps rejected by restoreDecision');
      const tSummitEasy = makeTrail({
        phase: 'question',
        target: 4,
        pending: { kind: 'summit', cat: 'Places & Landmarks', redraws: 0 },
        players: [makePlayer({ node: 69, stamps: VALID_4 })],
        question: makeQuestionFixture(Q_0069, { purpose: 'summit' }),
      });
      assert.equal(restoreDecision(tSummitEasy, RULES), null, 'non-hard Summit question rejected');
      const tSummitValid = makeTrail({
        phase: 'question',
        target: 4,
        pending: { kind: 'summit', cat: 'History', redraws: 0 },
        players: [makePlayer({ node: 69, stamps: VALID_4 })],
        question: makeQuestionFixture(Q_0525, { purpose: 'summit' }),
      });
      const rSummit = restoreDecision(tSummitValid, RULES);
      assert.ok(rSummit && rSummit.question && rSummit.question.purpose === 'summit', 'eligible hard Summit question restores');

      // 9. restoreDecision: standalone wagerCap works without global G.state.trail (Grand Tour all-in = 12)
      const tWager = makeTrail({
        target: 8,
        phase: 'question',
        pending: { kind: 'wager', wager: 12 },
        players: [makePlayer({ node: 23, tickets: 10 })],
        question: makeQuestionFixture(Q_0036, { purpose: 'wager', wager: 12, removed: [0, 2] }),
      });
      const rWager = restoreDecision(tWager, RULES);
      assert.ok(rWager && rWager.question && rWager.question.wager === 12, 'standalone wagerCap supports Grand Tour all-in');

      // 10. Newer-version v2 save + .bad untouched by store.load/updateSettings
      const v2Raw = JSON.stringify({ v: 2, future: { keep: 'exact' } });
      const { map, storage } = memStorage(v2Raw, 'existing-backup-sentinel');
      const store = createSaveStore({ storage });
      store.load();
      assert.equal(store.newer, true);
      store.updateSettings({ sound: false });
      assert.equal(map.get(KEY), v2Raw, 'v2 save byte-identical');
      assert.equal(map.get(BAD_KEY), 'existing-backup-sentinel', 'existing .bad byte-identical');
    },
  },
  {
    name: 'trail-resume-bank-authority & w6s1-continued-authority: stale hs-0036, claim hs-0525 with hint/order/time, malformed removed, retired ID, newer v2',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- Part A: hs-0036 stale text/source/explanation/false-claim badge ---
      const q36 = makeQuestionFixture(Q_0036, {
        text: 'OBSOLETE QUESTION TEXT SHOULD NEVER SHOW',
        explanation: 'OBSOLETE EXPLANATION SHOULD NEVER SHOW',
        source: 'FAKE SOURCE',
        confidence: 'claim', // bank is 'confirmed'
        timeLeft: 22,
        timeMax: 30,
      });
      await seedAndReload(t, makeSave(makeTrail({ phase: 'question', players: [makePlayer({ node: 19, tickets: 5 })], question: q36 })));
      await pressControl(t, '[data-act="continue-trail"]');
      await t.page.locator('#modal .qcard').waitFor({ state: 'visible', timeout: 5000 });

      let st = await t.state();
      assert.equal(st.question.text, Q_0036.question, 'hs-0036 state text rebuilt from bank');
      assert.equal(st.question.confidence, 'confirmed', 'false claim badge stripped');
      assert.equal(await t.page.locator('#modal .qtext').innerText(), Q_0036.question, 'DOM shows exact bank text');
      assert.equal(await t.page.locator('#modal .badge.claim').count(), 0, 'no false Local claim badge on confirmed hs-0036');
      assert.equal(await t.page.locator('#modal .ans:enabled').count(), 4, 'all 4 choices enabled');

      await answerChoice(t, 1); // correct answer ('The Southern Club')
      await t.page.locator('#modal .fb').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await t.page.locator('#modal .expl').innerText(), Q_0036.explanation, 'DOM feedback shows exact bank explanation');
      assert.equal(await t.page.locator('#modal .src').innerText(), `Source: ${Q_0036.source}`, 'DOM feedback shows exact bank source with no false badge');

      // --- Part B: hs-0525 (w6s1-continued-authority) with spent hint, order, time, stale explanation/source/confidence ---
      const order525 = [Q_0525.wrong[0], Q_0525.answer, Q_0525.wrong[1], Q_0525.wrong[2]];
      const q525 = makeQuestionFixture(Q_0525, {
        text: 'STALE PEAK WORDING',
        explanation: 'STALE PEAK EXPLANATION',
        source: 'STALE PAMPHLET',
        confidence: 'confirmed', // bank is 'claim'!
        choices: order525,
        correctIndex: 1,
        removed: [0, 2], // spent 50/50 hint
        timeLeft: 19.2,
        timeMax: 30,
      });
      await seedAndReload(t, makeSave(makeTrail({ round: 2, phase: 'question', players: [makePlayer({ node: 15, tickets: 3 })], question: q525 })));
      await pressControl(t, '[data-act="continue-trail"]');
      await t.page.locator('#modal .qcard').waitFor({ state: 'visible', timeout: 5000 });

      st = await t.state();
      assert.equal(st.question.id, 'hs-0525');
      assert.equal(st.question.confidence, 'claim', 'Local claim restored from bank');
      assert.deepEqual(st.question.choices, order525, 'choice order preserved');
      assert.deepEqual(st.question.removed, [0, 2], 'wrong-only removals preserved');
      assert.equal(st.trail.players[0].tickets, 3, 'spent hint balance preserved without second charge');
      assert.ok(st.question.timeLeft > 0 && st.question.timeLeft <= 19.2, 'remaining time preserved: ' + st.question.timeLeft);

      const badge = t.page.locator('#modal .qhead .badge.claim');
      assert.equal(await badge.count(), 1, 'Local claim badge rendered on open card');
      assert.equal(await badge.innerText(), 'Local claim');
      assert.ok((await badge.getAttribute('title') || '').includes('not independently verified'), 'accessible claim title preserved');
      assert.equal(await t.page.locator('#modal .qtext').innerText(), Q_0525.question);
      const renderedChoices = await t.page.locator('#modal .ans .atext').allInnerTexts();
      assert.deepEqual(renderedChoices, order525, 'DOM choice order matches saved order');
      assert.equal(await t.page.locator('#modal .ans:enabled').count(), 2, 'only 2 unremoved choices enabled');
      assert.equal(await t.page.locator('#modal [data-act="answer"][data-arg="1"]').isEnabled(), true, 'right answer stays selectable');
      assert.equal(await t.page.locator('#modal [data-act="lifeline"]').isDisabled(), true, 'hint button disabled; no second charge');
      await t.shot('w1-b15-hs0525-open', { wait: false });

      await answerChoice(t, 1); // answer '1946'
      await t.page.locator('#modal .fb').waitFor({ state: 'visible', timeout: 5000 });
      const fbBadge = t.page.locator('#modal .fb .badge.claim');
      assert.equal(await fbBadge.count(), 1, 'Local claim badge rendered on feedback');
      assert.equal(await fbBadge.innerText(), 'Local claim');
      assert.equal(await t.page.locator('#modal .fb .expl').innerText(), Q_0525.explanation, 'complete bank explanation rendered');
      assert.equal(await t.page.locator('#modal .fb .src').innerText(), `Local claim Source: ${Q_0525.source}`, 'exact bank source + Local claim rendered');
      await t.shot('w1-b15-hs0525-feedback', { wait: false });

      // Reload and compare stored progress (round advanced, hard district +3 tickets => 6, no stale card)
      await t.page.reload({ waitUntil: 'load' });
      await t.page.waitForFunction(() => Boolean(window.__game && document.querySelector('#scene-title')));
      const storedAfter = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
      assert.equal(storedAfter.trail.round, 3, 'round advanced after answering');
      assert.equal(storedAfter.trail.phase, 'roll', 'next turn starts at roll');
      assert.equal(storedAfter.trail.question, undefined, 'answered question cleared');
      assert.equal(storedAfter.trail.players[0].tickets, 6, '3 + 3 hard district tickets = 6');
      assert.equal(storedAfter.trail.players[0].answered, 1);
      assert.equal(storedAfter.trail.players[0].correct, 1);

      // --- Part C: malformed removed pair ([correctIndex, 0]) and retired ID recover within trip ---
      for (const [label, qPatch] of [
        ['malformed-removed', { removed: [1, 0] }],
        ['retired-id', { id: RETIRED_ID }],
      ]) {
        const qBad = makeQuestionFixture(Q_0036, qPatch);
        await seedAndReload(t, makeSave(makeTrail({ round: 2, phase: 'question', players: [makePlayer({ node: 19, tickets: 3, stamps: ['History'] })], question: qBad })));
        await pressControl(t, '[data-act="continue-trail"]');
        await t.page.waitForFunction(() => window.__game.getState().scene === 'game');
        st = await t.state();
        assert.equal(st.trail.phase, 'roll', `${label} recovers to roll within trip`);
        assert.equal(st.question, null, `${label} drops invalid open card`);
        assert.equal(st.trail.round, 2, `${label} keeps trip round`);
        assert.equal(st.trail.players[0].tickets, 3, `${label} adds no free award and no new charge`);
        assert.deepEqual(st.trail.players[0].stamps, ['History'], `${label} keeps prior stamps`);
        assert.ok((await t.page.locator('#toast').innerText()).includes('no longer available'), `${label} shows recovery notice`);
      }

      // --- Part D: newer-version v2 save + .bad backup untouched with notice ---
      const v2Raw = JSON.stringify({ v: 2, future: { keep: 'untouched' } });
      const badSentinel = 'keep-backup-byte-for-byte';
      await seedAndReload(t, v2Raw, badSentinel);
      assert.equal(await t.page.locator('[data-act="continue-trail"]').count(), 0, 'no Continue on v2 save');
      assert.ok((await t.page.locator('#scene-title .save-warn').innerText()).includes('newer version'), 'newer-version notice shown');
      await pressControl(t, '#btn-sound');
      const rawAfter = await t.page.evaluate(([k, bk]) => [localStorage.getItem(k), localStorage.getItem(bk)], [KEY, BAD_KEY]);
      assert.equal(rawAfter[0], v2Raw, 'v2 bytes untouched');
      assert.equal(rawAfter[1], badSentinel, 'backup .bad bytes untouched');
    },
  },
  {
    name: 'w6s6-resume-integrity & w6s3-bank-restore: hs-0069 altered/removed-answer, retired ID, impossible Summit, forged winner, legal turn completion',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // 1. hs-0069 on landmark node 5 with altered source, text, explanation -> exact bank restored & stamp earned
      const q69Valid = makeQuestionFixture(Q_0069, {
        text: 'ALTERED LANDMARK QUESTION',
        source: 'ALTERED SOURCE',
        explanation: 'ALTERED EXPLANATION',
        purpose: 'landmark',
      });
      await seedAndReload(t, makeSave(makeTrail({ phase: 'question', players: [makePlayer({ node: 5, tickets: 4 })], question: q69Valid })));
      await pressControl(t, '[data-act="continue-trail"]');
      await t.page.locator('#modal .qcard').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await t.page.locator('#modal .qtext').innerText(), Q_0069.question, 'hs-0069 text restored from bank');
      await t.shot('w1-b15-hs0069-restored', { wait: false });
      await answerChoice(t, 1); // 'Cream'
      await t.page.locator('#modal .fb').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await t.page.locator('#modal .fb .expl').innerText(), Q_0069.explanation, 'hs-0069 explanation restored');
      assert.equal(await t.page.locator('#modal .fb .src').innerText(), `Source: ${Q_0069.source}`, 'hs-0069 source restored');
      const stAfter69 = await t.state();
      assert.deepEqual(stAfter69.trail.players[0].stamps, ['Places & Landmarks'], 'earned Quapaw Baths stamp once');
      assert.equal(stAfter69.trail.players[0].tickets, 6, '4 + 2 landmark pay');
      const savedAfter69 = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
      assert.equal(savedAfter69.stats.stamps, UNRELATED.stats.stamps + 1, 'Record stamp count incremented by 1');

      // 2. hs-0069 with removed correct answer -> recovers to roll, legal turn completes cleanly
      const q69RemovedRight = makeQuestionFixture(Q_0069, {
        text: 'ALTERED TEXT',
        source: 'ALTERED SOURCE',
        removed: [1, 0], // removes correctIndex 1!
        purpose: 'landmark',
      });
      await seedAndReload(t, makeSave(makeTrail({ phase: 'question', players: [makePlayer({ node: 5, tickets: 4 })], question: q69RemovedRight })));
      await pressControl(t, '[data-act="continue-trail"]');
      await t.page.waitForFunction(() => window.__game.getState().scene === 'game');
      assert.equal((await t.state()).trail.phase, 'roll', 'removed right answer recovers to roll');
      assert.deepEqual((await t.state()).trail.players[0].stamps, [], 'no unearned stamp');
      await t.shot('w1-b15-recovered-roll', { wait: false });
      await pressControl(t, '[data-act="roll"]');
      await t.page.waitForFunction(() => ['choose', 'stuck'].includes(window.__game.getState().trail.phase));

      // 3. Impossible Summit purposes: non-Tower node & easy card on Tower -> recover to roll, no win or runId
      for (const [label, trail] of [
        ['forged-summit-off-tower', makeTrail({ phase: 'question', players: [makePlayer({ node: 5, stamps: VALID_4 })], pending: { kind: 'summit', cat: 'History' }, question: makeQuestionFixture(Q_0525, { purpose: 'summit' }) })],
        ['forged-summit-easy-card', makeTrail({ phase: 'question', players: [makePlayer({ node: 69, stamps: VALID_4 })], pending: { kind: 'summit', cat: 'Places & Landmarks' }, question: makeQuestionFixture(Q_0069, { purpose: 'summit' }) })],
      ]) {
        await seedAndReload(t, makeSave(trail));
        await pressControl(t, '[data-act="continue-trail"]');
        await t.page.waitForFunction(() => window.__game.getState().scene === 'game');
        const st = await t.state();
        assert.equal(st.trail.phase, 'roll', `${label} recovers to roll`);
        assert.equal(st.trail.winner, null, `${label} confers no winner`);
        assert.equal(st.trail.runId, undefined, `${label} confers no share runId`);
      }

      // 4. Ineligible Summit at Tower (< target stamps) & forged winner/over rejected & quarantined with unrelated progress intact
      for (const [label, trail] of [
        ['summit-ineligible-stamps', makeTrail({ phase: 'question', players: [makePlayer({ node: 69, stamps: VALID_4.slice(0, 3) })], pending: { kind: 'summit', cat: 'History' }, question: makeQuestionFixture(Q_0525, { purpose: 'summit' }) })],
        ['forged-winner-roll', makeTrail({ phase: 'roll', winner: 0, players: [makePlayer({ node: 6, stamps: VALID_4 })] })],
        ['substituted-over-winner', makeTrail({ phase: 'over', winner: 0, players: [makePlayer({ node: 69, stamps: VALID_4 })] })],
      ]) {
        const baseValid = makeSave(makeTrail({ phase: 'roll', players: [makePlayer({ node: 0 })] }));
        await seedAndReload(t, baseValid);
        const badRaw = JSON.stringify(makeSave(trail));
        await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [KEY, badRaw]);
        await pressControl(t, '[data-act="continue-trail"]');
        await t.page.waitForFunction(() => window.__game.getState().scene === 'title');
        const st = await t.state();
        assert.equal(st.scene, 'title', `${label} stays on Title`);
        assert.equal(st.trail, null, `${label} not adopted`);
        const [savedNow, badNow] = await t.page.evaluate(([k, bk]) => [JSON.parse(localStorage.getItem(k)), localStorage.getItem(bk)], [KEY, BAD_KEY]);
        assert.equal(badNow, badRaw, `${label} quarantined to .bad`);
        assert.equal(savedNow.best.quick, UNRELATED.best.quick, `${label} preserves best.quick`);
        assert.equal(savedNow.stats.wins, UNRELATED.stats.wins, `${label} preserves stats.wins`);
        assert.equal(savedNow.settings.timer, UNRELATED.settings.timer, `${label} preserves settings`);
      }
    },
  },
  {
    name: 'w6c-identity-integrity: valid 4-stamp control vs repeated/unknown stamps, forged target/purpose/winner, duplicate/non-index seats',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // 1. Valid 2-seat 4-stamp trip: Continue -> 2 distinct poses -> Mountain gate opens -> valid Tower win gets runId
      const validTwoSeat = makeSave(makeTrail({
        target: 4,
        phase: 'roll',
        players: [
          makePlayer({ id: 0, name: 'Ada', node: 6, stamps: VALID_4, tickets: 6 }),
          makePlayer({ id: 1, name: 'Doc Vapor', kind: 'ai', level: 'easy', shape: 'square', color: '#1D5BD6', node: 21, stamps: ['History'], tickets: 4 }),
        ],
      }));
      await seedAndReload(t, validTwoSeat);
      await pressControl(t, '[data-act="continue-trail"]');
      await t.page.waitForFunction(() => window.__game.getState().scene === 'game');
      await t.game('act', 'roll', 1);
      let st = await t.state();
      assert.equal(Object.keys(st.ui.motion.poses).length, 2, 'exactly 2 distinct actor poses drawn');
      assert.ok(st.trail.dests.includes(60), 'valid 4-stamp traveler opens Mountain gate (node 60)');

      // Advance to Tower and verify legitimate win grants runId and increments wins once
      await t.game('setState', { trail: { phase: 'roll', players: [{ node: 68, stamps: VALID_4, tickets: 6 }] } });
      await t.game('act', 'roll', 1);
      await t.game('act', 'choose', 69);
      await t.page.waitForFunction(() => window.__game.getState().trail?.phase === 'summit');
      await t.game('act', 'continue');
      await t.page.waitForFunction(() => window.__game.getState().trail?.phase === 'question');
      await t.game('act', 'answer', 'correct');
      st = await t.state();
      assert.equal(st.trail.winner, 0, 'legitimate Summit answer wins');
      assert.equal(typeof st.trail.runId, 'string', 'legitimate win receives shareable runId');
      assert.ok(st.trail.runId.length > 0);
      const savedWin = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
      assert.equal(savedWin.stats.wins, UNRELATED.stats.wins + 1, 'wins incremented once');

      // 2. Damaged variants on load: rejected & quarantined with notice; unrelated records preserved
      const damagedCases = [
        ['repeated-stamps', makeTrail({ players: [makePlayer({ node: 6, stamps: ['History', 'History', 'History', 'History'] })] })],
        ['unknown-category', makeTrail({ players: [makePlayer({ node: 6, stamps: ['History', 'Sports', 'People', 'Places'] })] })],
        ['forged-target-1', makeTrail({ target: 1, players: [makePlayer({ node: 6, stamps: ['History'] })] })],
        ['duplicate-seat-ids', makeTrail({ players: [makePlayer({ id: 0, node: 6 }), makePlayer({ id: 0, node: 21, shape: 'square', color: '#1D5BD6' })] })],
        ['non-index-seat-ids', makeTrail({ players: [makePlayer({ id: 0, node: 6 }), makePlayer({ id: 2, node: 21, shape: 'square', color: '#1D5BD6' })] })],
        ['forged-winner', makeTrail({ phase: 'roll', winner: 0, players: [makePlayer({ node: 6, stamps: VALID_4 })] })],
      ];
      for (const [label, badTrail] of damagedCases) {
        const raw = JSON.stringify(makeSave(badTrail));
        await seedAndReload(t, raw);
        assert.equal(await t.page.locator('[data-act="continue-trail"]').count(), 0, `${label}: no Continue offered`);
        assert.ok((await t.page.locator('#scene-title .save-warn').innerText()).includes('could not be read'), `${label}: visible set-aside notice`);
        const [liveNow, badNow] = await t.page.evaluate(([k, bk]) => [JSON.parse(localStorage.getItem(k)), localStorage.getItem(bk)], [KEY, BAD_KEY]);
        assert.equal(badNow, raw, `${label}: raw JSON preserved in .bad`);
        assert.equal(liveNow.best.quick, UNRELATED.best.quick, `${label}: unrelated best preserved`);
        assert.equal(liveNow.stats.wins, UNRELATED.stats.wins, `${label}: unrelated stats preserved`);
        assert.equal(liveNow.settings.timer, UNRELATED.settings.timer, `${label}: unrelated settings preserved`);
      }

      // 3. In-memory last-defense check: forged non-standard target (2) or non-Tower win never gets a shareable runId
      await seedAndReload(t, null);
      await t.game('newGame', { mode: 'trail', target: 2, players: [{ name: 'Ada', kind: 'human' }], seed: 297 });
      await t.game('setState', { settings: { motion: 'reduced', seenCoach: true }, trail: { players: [{ node: 68, stamps: VALID_4.slice(0, 2), tickets: 6 }] } });
      await t.game('act', 'roll', 1);
      await t.game('act', 'choose', 69);
      await t.page.waitForFunction(() => window.__game.getState().trail?.phase === 'summit');
      await t.game('act', 'continue');
      await t.page.waitForFunction(() => window.__game.getState().trail?.phase === 'question');
      await t.game('act', 'answer', 'correct');
      st = await t.state();
      assert.equal(st.trail.runId, undefined, 'non-standard target=2 win never receives a shareable runId');
    },
  },
];
