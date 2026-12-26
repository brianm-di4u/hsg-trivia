// WF-7 Wave 7 Batch W7-B04 regression tests for W6-S5-05:
// Mobile vibration fires only for active human turns (landmark stamp at thump onset
// and missed answers), emitting 0 vibrate calls on AI landmark stamps and AI misses
// while preserving AI visual slam/burst, slump, and audio cues; desktop stays at 0.
import { H1, soloGame, neighborOf, phase, waitFor } from './helpers.mjs';

function recordHapticsAndThump() {
  window.__w7b04Vibes = [];
  window.__w7b04Thumps = [];
  navigator.vibrate = (p) => {
    window.__w7b04Vibes.push({ p, at: performance.now() });
    return true;
  };
  document.addEventListener('animationstart', (e) => {
    if (e.animationName === 'thump' && e.target.matches && e.target.matches('.qcard.slammed')) {
      window.__w7b04Thumps.push(performance.now());
    }
  });
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

async function landPlayerOn(t, turn, to, playerPatch = {}) {
  const from = await neighborOf(t, to);
  const players = [{}, {}];
  players[turn] = { node: from, ...playerPatch };
  await t.game('setState', { trail: { phase: 'roll', turn, players } });
  await t.game('act', 'stopAI');
  await t.game('act', 'roll', 1);
  const s = await phase(t, 'choose');
  await t.game('act', 'stopAI');
  t.expect(s.trail.dests.includes(to), `turn ${turn} reaches node ${to} from ${from} with 1 (got ${s.trail.dests.join(',')})`);
  await t.game('act', 'choose', to);
  await t.game('act', 'finishAnim');
  return waitFor(t, (x) => x.trail.phase !== 'moving', 4000, 'move end');
}

export const tests = [
  {
    name: 'W6-S5-05 haptics_human_only_no_ai_buzz: AI stamp & miss emit 0 vibrate calls while human stamp (at thump) & human miss pulse 20ms on mobile (0 on desktop)',
    viewports: ['desktop', 'mobile'],
    initScript: recordHapticsAndThump,
    async run(t) {
      const page = t.page;
      const isCoarse = await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches);
      await unlockAudio(t);

      await soloGame(t, {
        seed: 705,
        target: 6,
        players: [H1, { name: 'Doc Vapor', kind: 'ai', level: 'medium' }],
        settings: { motion: 'full', haptics: true, seenCoach: true, sound: true, effects: true, music: false, ambience: false, timer: 0 },
      });

      const s0 = await t.state();
      const landmarkNode = s0.board.types.indexOf('landmark');
      const catNode = s0.board.types.indexOf('cat');
      const resetLog = () => page.evaluate(() => { window.__w7b04Vibes.length = 0; window.__w7b04Thumps.length = 0; });
      const readLog = () => page.evaluate(() => ({
        vibes: window.__w7b04Vibes.slice(),
        thumps: window.__w7b04Thumps.slice(),
        slammed: !!document.querySelector('#modal .qcard.slammed'),
      }));

      // 1. AI landmark stamp: visual slam + stamp SFX fire, 0 vibrate calls.
      await landPlayerOn(t, 1, landmarkNode, { stamps: [] });
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      await resetLog();
      const playedBeforeAiStamp = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      await page.waitForFunction(() => window.__w7b04Thumps.length >= 1, null, { timeout: 2500 });
      await page.waitForTimeout(150);

      const aiStampLog = await readLog();
      const afterAiStamp = await t.state();
      const aiStampCues = afterAiStamp.audio.log.slice(-(afterAiStamp.audio.played - playedBeforeAiStamp));
      t.expect(aiStampLog.slammed && aiStampLog.thumps.length >= 1, `AI landmark stamp keeps visual slam & thump (${JSON.stringify(aiStampLog)})`);
      t.expect(aiStampCues.some((c) => c.name === 'stamp'), `AI landmark stamp keeps stamp SFX (${JSON.stringify(aiStampCues)})`);
      t.equal(aiStampLog.vibes.length, 0, `AI landmark stamp emits 0 vibrate calls (${JSON.stringify(aiStampLog.vibes)})`);

      await t.game('act', 'continue');
      await phase(t, ['roll', 'landed']);
      await t.game('act', 'stopAI');

      // 2. AI wrong answer: wrong SFX fires, 0 vibrate calls.
      await landPlayerOn(t, 1, catNode);
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      await resetLog();
      const playedBeforeAiMiss = (await t.state()).audio.played;
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      await page.waitForTimeout(150);

      const aiMissLog = await readLog();
      const afterAiMiss = await t.state();
      const aiMissCues = afterAiMiss.audio.log.slice(-(afterAiMiss.audio.played - playedBeforeAiMiss));
      t.expect(aiMissCues.some((c) => c.name === 'wrong'), `AI wrong answer keeps wrong SFX (${JSON.stringify(aiMissCues)})`);
      t.equal(aiMissLog.vibes.length, 0, `AI wrong answer emits 0 vibrate calls (${JSON.stringify(aiMissLog.vibes)})`);

      await t.game('act', 'continue');
      await phase(t, ['roll', 'landed']);
      await t.game('act', 'stopAI');

      // 3. Human landmark stamp: stamp SFX fires, and mobile vibrates 1x (20 ms) synchronized with thump onset.
      await landPlayerOn(t, 0, landmarkNode, { stamps: [] });
      await phase(t, 'question');
      await resetLog();
      const playedBeforeHumStamp = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForFunction(() => window.__w7b04Thumps.length >= 1, null, { timeout: 2500 });
      await page.waitForTimeout(150);

      const humStampLog = await readLog();
      const afterHumStamp = await t.state();
      const humStampCues = afterHumStamp.audio.log.slice(-(afterHumStamp.audio.played - playedBeforeHumStamp));
      t.expect(humStampCues.some((c) => c.name === 'stamp'), `human landmark stamp fires stamp SFX (${JSON.stringify(humStampCues)})`);
      if (isCoarse) {
        t.equal(humStampLog.vibes.length, 1, `mobile human landmark stamp emits 1 vibrate call (${JSON.stringify(humStampLog.vibes)})`);
        t.equal(humStampLog.vibes[0].p, 20, `mobile human landmark stamp pulses 20 ms (${JSON.stringify(humStampLog.vibes[0])})`);
        t.expect(Math.abs(humStampLog.vibes[0].at - humStampLog.thumps[0]) <= 25,
          `mobile human stamp haptic aligns with thump onset (delta ${(humStampLog.vibes[0].at - humStampLog.thumps[0]).toFixed(1)} ms)`);
      } else {
        t.equal(humStampLog.vibes.length, 0, `desktop human landmark stamp emits 0 vibrate calls (${JSON.stringify(humStampLog.vibes)})`);
      }

      await t.game('act', 'continue');
      await phase(t, ['roll', 'landed']);

      // 4. Human wrong answer: wrong SFX fires, and mobile vibrates 1x (20 ms).
      await landPlayerOn(t, 0, catNode);
      await phase(t, 'question');
      await resetLog();
      const playedBeforeHumMiss = (await t.state()).audio.played;
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await page.waitForTimeout(150);

      const humMissLog = await readLog();
      const afterHumMiss = await t.state();
      const humMissCues = afterHumMiss.audio.log.slice(-(afterHumMiss.audio.played - playedBeforeHumMiss));
      t.expect(humMissCues.some((c) => c.name === 'wrong'), `human wrong answer fires wrong SFX (${JSON.stringify(humMissCues)})`);
      if (isCoarse) {
        t.equal(humMissLog.vibes.length, 1, `mobile human wrong answer emits 1 vibrate call (${JSON.stringify(humMissLog.vibes)})`);
        t.equal(humMissLog.vibes[0].p, 20, `mobile human wrong answer pulses 20 ms (${JSON.stringify(humMissLog.vibes[0])})`);
      } else {
        t.equal(humMissLog.vibes.length, 0, `desktop human wrong answer emits 0 vibrate calls (${JSON.stringify(humMissLog.vibes)})`);
      }
    },
  },
];
