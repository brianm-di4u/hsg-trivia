// WF-7 Wave 7 Batch W7-B01 regression test for W6-P-N02 (CD-WF1-08):
// Settings timer changes (including 20 -> 10 -> 20 reversion) made during an AI turn persist
// timerMixed === true across Back + reload, pagehide/reload directly from Settings, and Save & quit,
// keeping resumed trail.timer === 'mixed' and finishSnapshot.dimensions.timer === 'mixed'.
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

const stored = (t) => t.page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || 'null'));

async function advanceToAiTurn(t, seed) {
  await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 40; });
  await soloGame(t, {
    seed, target: 4,
    players: [H1, { kind: 'ai', level: 'medium' }],
    settings: { timer: 20, aiSpeed: 'normal', motion: 'reduced', sound: false, seenCoach: true, passScreen: false },
  });
  let s = await t.state();
  t.equal(s.trail.turn, 0, 'starts on human turn');
  t.equal(s.trail.timerStart, 20, 'starts with timerStart 20');
  t.equal(s.trail.timerMixed, false, 'starts unmixed');

  await t.game('act', 'roll', 1);
  await phase(t, 'choose');
  const catDest = (await t.state()).trail.dests.find((id) => s.board.types[id] === 'cat');
  await t.game('act', 'choose', catDest);
  await t.game('act', 'finishAnim');
  await phase(t, 'question');
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  await t.game('act', 'continue');

  s = await waitFor(t, (x) => x.trail?.turn === 1 && x.trail.phase === 'roll', 4000, 'AI Medium turn started');
  t.equal(s.trail.players[s.trail.turn].kind, 'ai', 'active traveler is AI');
  return s;
}

async function winAsHumanAtSummit(t) {
  await t.game('act', 'stopAI');
  const s0 = await t.state();
  const cats = Object.keys(s0.board.landmarks).slice(0, s0.trail.target);
  await t.game('setState', {
    trail: {
      phase: 'summit', turn: 0,
      pending: { kind: 'summit', cat: cats[0] },
      players: [{ node: s0.board.tower, stamps: cats }, {}],
    },
  });
  await t.game('act', 'continue');
  await phase(t, 'question');
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  return waitFor(t, (x) => x.scene === 'win', 4000, 'human win scene');
}

export const tests = [
  {
    name: 'W6-P-N02 w6p_n02_ai_turn_timer_mixed_persists: AI-turn Settings 20->10->20 persists timerMixed across Back+reload, direct Settings reload, and finishSnapshot',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      try {
        // --- 1. Primary flow: AI turn -> Settings -> 20 -> 10 -> 20 -> Back -> reload -> Continue -> human win ---
        await advanceToAiTurn(t, 71);
        const beforeBack = await stored(t);
        t.equal(beforeBack.trail.timerMixed, false, 'saved snapshot starts unmixed on AI turn');

        await t.page.click('#btn-settings');
        await waitFor(t, (x) => x.scene === 'settings', 3000, 'Settings opened during AI turn');
        await t.page.click('[data-act="set"][data-arg="timer=10"]');
        await t.page.click('[data-act="set"][data-arg="timer=20"]');
        await t.page.click('#scene-settings [data-act="back"]');
        await waitFor(t, (x) => x.scene === 'game', 3000, 'returned from Settings to AI turn');

        const afterBack = await stored(t);
        t.equal(afterBack.trail.timerMixed, true, 'Back from Settings during AI turn persisted timerMixed=true');
        t.equal(afterBack.settings.timer, 20, 'reverted timer setting persisted as 20');

        await t.page.reload();
        await t.page.waitForFunction(() => !!window.__game);
        await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 40; });
        await t.game('act', 'ui', 'continue-trail');
        const resumed = await waitFor(t, (x) => x.scene === 'game' && !!x.trail, 4000, 'resumed trip after AI-turn reload');
        t.equal(resumed.trail.timerMixed, true, 'resumed trip keeps timerMixed === true');
        t.equal(resumed.trail.timer, 'mixed', 'resumed trip reports timer === "mixed"');
        t.equal(resumed.settings.timer, 20, 'resumed settings still show reverted 20 s');

        const win = await winAsHumanAtSummit(t);
        t.equal(win.trail.finishSnapshot?.dimensions?.timer, 'mixed', 'finishSnapshot emits dimensions.timer === "mixed"');
        t.equal(win.trail.finishSnapshot?.dimensions?.table, 'medium', 'finishSnapshot keeps medium opponent table');

        // --- 2. Direct pagehide/reload from Settings during AI turn (without clicking Back) ---
        await advanceToAiTurn(t, 72);
        await t.page.click('#btn-settings');
        await waitFor(t, (x) => x.scene === 'settings', 3000, 'Settings opened for direct pagehide');
        await t.page.click('[data-act="set"][data-arg="timer=10"]');
        await t.page.click('[data-act="set"][data-arg="timer=20"]');
        await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        const afterHide = await stored(t);
        t.equal(afterHide.trail.timerMixed, true, 'pagehide while in Settings during AI turn persisted timerMixed=true');

        await t.page.reload();
        await t.page.waitForFunction(() => !!window.__game);
        await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 40; });
        await t.game('act', 'ui', 'continue-trail');
        const resumedHide = await waitFor(t, (x) => x.scene === 'game' && !!x.trail, 4000, 'resumed after pagehide');
        t.equal(resumedHide.trail.timerMixed, true, 'pagehide-resumed trip keeps timerMixed === true');
        t.equal(resumedHide.trail.timer, 'mixed', 'pagehide-resumed trip reports timer === "mixed"');

        // --- 3. Control: opening Settings on AI turn without changing timer keeps pure 20 s ---
        await advanceToAiTurn(t, 73);
        await t.page.click('#btn-settings');
        await waitFor(t, (x) => x.scene === 'settings', 3000, 'Settings opened for unchanged control');
        await t.page.click('#scene-settings [data-act="back"]');
        await waitFor(t, (x) => x.scene === 'game', 3000, 'returned from unchanged Settings');
        await t.page.reload();
        await t.page.waitForFunction(() => !!window.__game);
        await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 40; });
        await t.game('act', 'ui', 'continue-trail');
        const ctrl = await waitFor(t, (x) => x.scene === 'game' && !!x.trail, 4000, 'resumed unchanged control');
        t.equal(ctrl.trail.timerMixed, false, 'unchanged AI-turn Settings detour keeps timerMixed === false');
        t.equal(ctrl.trail.timer, '20', 'unchanged AI-turn Settings detour keeps pure 20 s timer');
        await t.game('act', 'stopAI');
      } finally {
        await t.page.evaluate(() => { window.__TEST_BEAT_STRETCH = 1; }).catch(() => {});
      }
    },
  },
];
