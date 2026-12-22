// WF-7 Wave 5 Batch W5-B03 — W6-S5-04 (CD-WF6-19):
// When an AI traveler beats one or more human players to the Mountain Tower Summit,
// the feedback card announces the AI finish with a neutral prompt and 'See results' CTA
// (never 'You conquered the Mountain Tower!' or 'Celebrate'), and proceeding to Win
// displays defeat copy, plays 'consolation' cue + consolation cadence (not tier-2 'win'),
// spawns 0 victory confetti, and fires 0 victory haptics; human Summit wins and all-AI
// spectator runs preserve tier-2 win fanfare, confetti, and victory haptics.
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const STAMPS = ['History', 'Entertainment', 'Sports', 'People'];

function spyVibrate() {
  window.__w5b03Vibes = [];
  navigator.vibrate = (p) => { window.__w5b03Vibes.push(p); return true; };
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

export const tests = [
  {
    name: 'W6-S5-04 ai_summit_victory_plays_consolation_for_defeated_human: AI beats human uses neutral copy, See results CTA, consolation cadence, 0 confetti/haptics; human & all-AI wins keep tier-2 win',
    viewports: ['desktop', 'mobile'],
    initScript: spyVibrate,
    async run(t) {
      await unlockAudio(t);

      // Case 1: 2-player (1 human, 1 AI) where AI reaches node 69 and answers its Summit question correctly.
      await soloGame(t, {
        seed: 71,
        target: 4,
        players: [H1, { name: 'The Professor', kind: 'ai', level: 'hard' }],
        settings: { motion: 'full', timer: 0, seenCoach: true, haptics: true, sound: true, effects: true, music: true, ambience: true },
      });
      await t.game('setState', {
        trail: {
          phase: 'roll',
          turn: 1,
          players: [
            { node: 0, stamps: STAMPS.slice(0, 2) },
            { node: 68, stamps: STAMPS.slice() },
          ],
        },
      });
      await t.game('act', 'stopAI');
      const tower = (await t.state()).board.tower;
      await landOn(t, tower);
      await phase(t, 'summit');
      await t.game('act', 'stopAI');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'stopAI');

      const promptText = await t.page.locator('#modal .purpose').innerText();
      t.expect(/The Professor wins if right/.test(promptText) && !/answer correctly to win/i.test(promptText),
        `AI Summit prompt uses neutral wording: "${promptText}"`);

      await t.page.waitForTimeout(100);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'stopAI');

      const aiFeedback = await t.page.evaluate(() => ({
        outcome: document.querySelector('#modal .outcome')?.innerText || '',
        cta: document.querySelector('#modal [data-act="proceed"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
        log: __game.getState().trail.log[0] || '',
      }));
      t.expect(/The Professor reached the Mountain Tower first!/.test(aiFeedback.outcome), `AI feedback outcome: "${aiFeedback.outcome}"`);
      t.expect(!/You conquered the Mountain Tower/i.test(aiFeedback.outcome), 'AI feedback never says You conquered');
      t.expect(/See results/i.test(aiFeedback.cta) && !/Celebrate/i.test(aiFeedback.cta), `AI feedback CTA is See results: "${aiFeedback.cta}"`);
      t.expect(/The Professor reached the Mountain Tower first!/.test(aiFeedback.log) && !/You conquered/i.test(aiFeedback.log), `AI log entry: "${aiFeedback.log}"`);

      await t.page.evaluate(() => { window.__w5b03Vibes.length = 0; });
      const playedBefore = (await t.state()).audio.played;
      await t.page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'AI win scene');

      const afterAi = await t.state();
      const auAi = await t.game('audioState');
      const winCopy = await t.page.locator('#scene-win .win-line').innerText();
      const aiDelta = afterAi.audio.played - playedBefore;
      const aiCues = aiDelta > 0 ? afterAi.audio.log.slice(-aiDelta) : [];
      const aiParticles = await t.game('act', 'particles');
      const aiVibes = await t.page.evaluate(() => window.__w5b03Vibes.slice());

      t.equal(winCopy, 'You were beaten to the summit. The mountain will wait.', 'Win screen shows defeat line');
      t.expect(aiCues.some((c) => c.name === 'consolation'), `AI defeat logs consolation cue: ${JSON.stringify(aiCues)}`);
      t.expect(!aiCues.some((c) => c.name === 'win'), `AI defeat never logs win fanfare: ${JSON.stringify(aiCues)}`);
      t.expect(!!auAi.cadence && auAi.cadence.scene === 'win' && auAi.cadence.kind === 'consolation' && auAi.cadence.tier === 0,
        `AI defeat sets consolation cadence: ${JSON.stringify(auAi.cadence)}`);
      t.equal(aiParticles.filter((p) => p.kind === 'confetti').length, 0, 'AI defeat spawns 0 victory confetti');
      t.equal(aiVibes.length, 0, `AI defeat fires 0 victory haptics: ${JSON.stringify(aiVibes)}`);

      // Case 2: Human Summit win preserves 'You conquered the Mountain Tower!', 'Celebrate', tier-2 win, confetti, and victory haptics.
      await soloGame(t, {
        seed: 73,
        target: 4,
        players: [H1, { name: 'The Professor', kind: 'ai', level: 'hard' }],
        settings: { motion: 'full', timer: 0, seenCoach: true, haptics: true, sound: true, effects: true, music: true, ambience: true },
      });
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 68, stamps: STAMPS.slice() }] } });
      await landOn(t, tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.page.waitForTimeout(100);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');

      const humFeedback = await t.page.evaluate(() => ({
        outcome: document.querySelector('#modal .outcome')?.innerText || '',
        cta: document.querySelector('#modal [data-act="proceed"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
      }));
      t.expect(/You conquered the Mountain Tower!/.test(humFeedback.outcome), `Human feedback outcome: "${humFeedback.outcome}"`);
      t.expect(/Celebrate/i.test(humFeedback.cta), `Human feedback CTA is Celebrate: "${humFeedback.cta}"`);

      await t.page.evaluate(() => { window.__w5b03Vibes.length = 0; });
      const humPlayedBefore = (await t.state()).audio.played;
      await t.page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'Human win scene');

      const afterHum = await t.state();
      const auHum = await t.game('audioState');
      const humDelta = afterHum.audio.played - humPlayedBefore;
      const humCues = humDelta > 0 ? afterHum.audio.log.slice(-humDelta) : [];
      const humParticles = await t.game('act', 'particles');
      const humVibes = await t.page.evaluate(() => window.__w5b03Vibes.slice());

      t.expect(humCues.some((c) => c.name === 'win' && c.tier === 2), `Human win logs tier-2 win cue: ${JSON.stringify(humCues)}`);
      t.expect(!!auHum.cadence && auHum.cadence.scene === 'win' && auHum.cadence.kind === 'win' && auHum.cadence.tier === 2,
        `Human win sets tier-2 win cadence: ${JSON.stringify(auHum.cadence)}`);
      t.expect(humParticles.filter((p) => p.kind === 'confetti').length > 0, 'Human win spawns victory confetti');
      // W6-S6-03: non-coarse-pointer desktops hide Vibration in Settings and emit 0 vibrate calls; mobile touch fires victory haptics.
      if (t.viewport === 'mobile') t.expect(humVibes.length >= 1, `Human win fires victory haptics: ${JSON.stringify(humVibes)}`);
      else t.equal(humVibes.length, 0, `Desktop human win emits 0 haptics (W6-S6-03): ${JSON.stringify(humVibes)}`);

      // Case 3: All-AI spectator run preserves tier-2 win ceremony.
      await soloGame(t, {
        seed: 75,
        target: 4,
        players: [{ name: 'The Professor', kind: 'ai', level: 'hard' }, { name: 'Tour Guide', kind: 'ai', level: 'medium' }],
        settings: { motion: 'full', timer: 0, seenCoach: true, haptics: true, sound: true, effects: true, music: true, ambience: true },
      });
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 68, stamps: STAMPS.slice() }] } });
      await t.game('act', 'stopAI');
      await landOn(t, tower);
      await phase(t, 'summit');
      await t.game('act', 'stopAI');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      await t.page.waitForTimeout(100);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      const specPlayedBefore = (await t.state()).audio.played;
      await t.page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'Spectator win scene');
      const afterSpec = await t.state();
      const auSpec = await t.game('audioState');
      const specDelta = afterSpec.audio.played - specPlayedBefore;
      const specCues = specDelta > 0 ? afterSpec.audio.log.slice(-specDelta) : [];
      t.expect(specCues.some((c) => c.name === 'win' && c.tier === 2), `All-AI spectator win preserves tier-2 win cue: ${JSON.stringify(specCues)}`);
      t.expect(!!auSpec.cadence && auSpec.cadence.kind === 'win' && auSpec.cadence.tier === 2, 'All-AI spectator win preserves tier-2 cadence');
    },
  },
];
