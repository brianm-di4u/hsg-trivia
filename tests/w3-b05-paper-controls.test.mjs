// WF-7 Wave 3 Batch W3-B05 — W4-S5-02 (absorbs W4-S4-07):
// Consistent paper tap / page turn across accepted navigation, setup, modal, record,
// and solo quiz transitions; click sits near soft turn level and below ask; Q1 ask and
// navigation clicks are never killed synchronously on scene entry; zero cues on redraw,
// disabled input, duplicate requests, AI entrances, or Effects/Sound off.
import { H1, soloGame, waitFor, phase } from './helpers.mjs';

const median = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function unlockByDevice(t) {
  if (t.viewport === 'mobile') {
    await t.page.locator('#scene-title h1').tap({ force: true }).catch(() => t.page.mouse.click(5, 5));
  } else {
    await t.page.keyboard.press('Tab');
    await t.page.mouse.click(5, 5);
  }
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

async function mark(t) {
  await t.page.waitForTimeout(95);
  return (await t.state()).audio.played;
}

async function since(t, m) {
  const s = await t.state();
  const k = Math.min(s.audio.played - m, s.audio.log.length);
  return k > 0 ? s.audio.log.slice(-k).map((c) => c.name) : [];
}

export const tests = [
  {
    name: 'W4-S5-02 w4s5-paper: click sits near turn level and below ask, every accepted control sounds once without sync kill, redraw & Effects-off stay silent',
    async run(t) {
      // 1. Compare six click peaks against the buried 0.023-0.0363 baseline, turn, and ask.
      if (t.viewport === 'desktop') {
        const clicks = [], clicksFull = [], turns = [], asks = [];
        for (let i = 0; i < 6; i++) {
          clicks.push((await t.game('audioRender', 'cue:click', 1, false, 0.7)).peak);
          clicksFull.push((await t.game('audioRender', 'cue:click', 1, false, 1.0)).peak);
        }
        for (let i = 0; i < 5; i++) {
          turns.push((await t.game('audioRender', 'cue:turn', 1, false, 0.7)).peak);
          asks.push((await t.game('audioRender', 'cue:ask', 1, false, 0.7)).peak);
        }
        const medClick = median(clicks), medTurn = median(turns), medAsk = median(asks);
        const maxFull = Math.max(...clicksFull);
        t.log(`click default peaks (6): ${clicks.map((x) => x.toFixed(4)).join(', ')} (median ${medClick.toFixed(4)} vs turn ${medTurn.toFixed(4)} vs ask ${medAsk.toFixed(4)}, full max ${maxFull.toFixed(4)})`);
        t.expect(medClick >= 0.07 && medClick <= 0.16, `click median ${medClick.toFixed(4)} lifted near soft turn level (was 0.023-0.0363)`);
        t.expect(medClick < medAsk * 0.7, `click (${medClick.toFixed(4)}) stays cleanly below ask (${medAsk.toFixed(4)})`);
        t.expect(new Set(clicks).size >= 4, `click repeats vary organically (${new Set(clicks).size}/6 distinct)`);
        t.expect(maxFull < 0.95, `click full-volume max ${maxFull.toFixed(4)} < 0.95`);
      }

      // 2. Unlock audio on fresh profile and spy on synchronous oscillator kill at t=0.
      await unlockByDevice(t);
      await t.game('setState', { settings: { sound: true, effects: true, music: false, ambience: false, motion: 'reduced', timer: 0, seenCoach: true } });
      await t.page.evaluate(() => {
        if (OscillatorNode.prototype.__w3b05PaperPatched) return;
        OscillatorNode.prototype.__w3b05PaperPatched = true;
        window.__w3b05Killed = [];
        const origStart = OscillatorNode.prototype.start;
        const origStop = OscillatorNode.prototype.stop;
        OscillatorNode.prototype.start = function (when = 0) {
          this.__w3b05Start = when || this.context.currentTime;
          return origStart.apply(this, arguments);
        };
        OscillatorNode.prototype.stop = function (when = 0) {
          if (this.__w3b05Start !== undefined && arguments.length === 0) {
            window.__w3b05Killed.push({ dt: this.context.currentTime - this.__w3b05Start });
          }
          return origStop.apply(this, arguments);
        };
      });

      // Enter Setup -> 1 click, NOT killed at t=0.
      let m = await mark(t);
      await t.page.evaluate(() => { window.__w3b05Killed.length = 0; });
      await t.page.locator('#scene-title [data-act="goto"][data-arg="setup"]').click();
      await waitFor(t, (s) => s.scene === 'setup', 3000, 'setup scene');
      t.equal(await since(t, m), ['click'], 'entering setup emits one paper click');
      t.equal(await t.page.evaluate(() => window.__w3b05Killed.length), 0, 'setup navigation click is not killed at t=0');

      // Change seats: add seat, change seat kind, remove seat -> 1 click each.
      m = await mark(t);
      await t.page.locator('#scene-setup [data-act="seat-add"]').click();
      t.equal(await since(t, m), ['click'], 'seat-add emits one paper click');

      m = await mark(t);
      await t.page.locator('#scene-setup [data-seatkind="1"]').selectOption('ai:hard');
      t.equal(await since(t, m), ['click'], 'seat kind change emits one paper click');

      m = await mark(t);
      await t.page.locator('#scene-setup [data-act="seat-remove"]').last().click();
      t.equal(await since(t, m), ['click'], 'seat-remove emits one paper click');

      // Start Trail -> 1 click.
      m = await mark(t);
      await t.page.locator('#scene-setup [data-act="start-trail"]').click();
      await waitFor(t, (s) => s.scene === 'game', 3000, 'game scene');
      t.equal(await since(t, m), ['click'], 'starting Trail emits one paper click');

      // Open & close Passport -> page + page; duplicate open stays silent.
      m = await mark(t);
      await t.page.locator('#panel [data-act="passport"]').click();
      t.equal(await since(t, m), ['page'], 'Passport open emits one page turn');
      m = await mark(t);
      await t.game('act', 'ui', 'passport');
      t.equal(await since(t, m), [], 'duplicate Passport open stays silent');
      m = await mark(t);
      await t.page.locator('#modal [data-act="close-modal"]').click();
      t.equal(await since(t, m), ['page'], 'Passport close emits one page turn');

      // Open & close Menu -> page + click.
      m = await mark(t);
      await t.page.locator('#btn-home').click();
      t.equal(await since(t, m), ['page'], 'Menu open emits one page turn');
      m = await mark(t);
      await t.page.locator('#modal [data-act="close-modal"]').click();
      t.equal(await since(t, m), ['click'], 'Menu close emits one paper click');

      // Change volume in Settings -> click, NEVER coin; pure repaint -> 0 cues.
      m = await mark(t);
      await t.page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings');
      t.equal(await since(t, m), ['click'], 'Settings button emits one click');
      m = await mark(t);
      await t.page.locator('[data-setting="volume"]').evaluate((el) => {
        el.value = '55';
        el.dispatchEvent(new Event('change', { bubbles: true }));
      });
      const volCues = await since(t, m);
      t.equal(volCues, ['click'], 'volume adjustment emits one paper click and never coin');

      // Pure repaint / resize -> zero cues.
      m = await mark(t);
      await t.game('setState', { settings: { volume: 0.55 } });
      await t.page.evaluate(() => window.dispatchEvent(new Event('resize')));
      t.equal(await since(t, m), [], 'pure repaint/resize emits zero cues');

      // Return to Title and start Quick 10: Q1 ask is NOT killed at t=0, Q2 emits one ask.
      await t.page.locator('#scene-settings [data-act="back"]').click();
      await t.page.locator('#btn-home').click();
      await t.page.locator('#modal [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'title');

      m = await mark(t);
      await t.page.evaluate(() => { window.__w3b05Killed.length = 0; });
      await t.page.locator('#scene-title [data-act="quick"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 3000, 'quick Q1');
      t.equal(await since(t, m), ['ask'], 'Quick Q1 emits one ask cue without doubling click');
      t.equal(await t.page.evaluate(() => window.__w3b05Killed.length), 0, 'Quick Q1 ask is not killed synchronously on scene entry');

      await t.game('act', 'answer', 'correct');
      m = await mark(t);
      await t.page.locator('#scene-quiz [data-act="quiz-next"]').click();
      t.equal(await since(t, m), ['ask'], 'advancing to Quick Q2 emits one ask cue');

      // Repeat with Effects OFF: zero cues, solo question visible immediately without waiting for audio.
      await t.game('setState', { settings: { effects: false } });
      m = await mark(t);
      await t.game('act', 'answer', 'correct');
      await t.page.locator('#scene-quiz [data-act="quiz-next"]').click();
      const q3 = await t.state();
      t.equal(await since(t, m), [], 'Effects off emits zero cues on answer and advance');
      t.expect(q3.question && q3.question.text.length > 5 && (await t.page.locator('#scene-quiz .qtext').innerText()).includes(q3.question.text),
        'solo question is visible immediately with Effects off');
    },
  },

  {
    name: 'W4-S5-02 w4s4-paper-navigation: all 6 Era chapters, Daily, Play Trail Game save guard, Record Trail-only/All-modes switch, AI & muted silence',
    async run(t) {
      await unlockByDevice(t);
      // Save an active Trail trip first so Play Trail Game exercises the guarded setup confirmation.
      await soloGame(t, { seed: 9, target: 4, settings: { sound: true, effects: true, music: false, ambience: false, motion: 'reduced', timer: 0, seenCoach: true } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.page.locator('#btn-home').click();
      await t.page.locator('#modal [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'title with saved trip');

      // Keyboard '?' shares the same paper navigation path as #btn-help.
      let m = await mark(t);
      await t.page.keyboard.press('?');
      await waitFor(t, (s) => s.scene === 'help', 3000, 'help via ?');
      t.equal(await since(t, m), ['click'], '? key emits one paper click');
      m = await mark(t);
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.scene === 'title', 3000, 'back to title via Esc');
      t.equal(await since(t, m), ['click'], 'Esc from help emits one paper click');

      // All 6 Era chapters emit one opening ask motif each.
      const eras = ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern'];
      for (const era of eras) {
        m = await mark(t);
        await t.page.locator('#scene-title [data-act="goto"][data-arg="era"]').click();
        await waitFor(t, (s) => s.scene === 'era', 3000, 'era picker');
        t.equal(await since(t, m), ['click'], `Era picker open (${era}) emits click`);
        m = await mark(t);
        await t.page.locator(`#scene-era [data-act="era-start"][data-arg="${era}"]`).click();
        await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.era === era, 3000, `era ${era} started`);
        t.equal(await since(t, m), ['ask'], `Era ${era} Q1 emits one ask`);
        await t.page.locator('#scene-quiz [data-act="quiz-quit"]').click();
        await waitFor(t, (s) => s.scene === 'title', 3000, 'left era Q1');
      }

      // Daily Challenge Q1 emits one ask; quitting Daily Q1 opens confirmation with click (guards counted attempt).
      m = await mark(t);
      await t.page.locator('#scene-title [data-act="daily"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.kind === 'daily', 3000, 'daily started');
      t.equal(await since(t, m), ['ask'], 'Daily Q1 emits one ask');
      m = await mark(t);
      await t.page.locator('#scene-quiz [data-act="quiz-quit"]').click();
      await t.page.locator('#modal [data-act="confirm-yes"]').waitFor();
      t.equal(await since(t, m), ['click'], 'Daily Q1 quit confirmation emits click');
      m = await mark(t);
      await t.page.locator('#modal [data-act="confirm-yes"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'confirmed daily quit');
      t.equal(await since(t, m), ['click'], 'confirm-yes emits click');

      // Finish Quick 10 -> Play Trail Game -> guarded setup protects saved trip!
      await t.game('newGame', { mode: 'quick', seed: 31 });
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      await waitFor(t, (s) => s.scene === 'results', 3000, 'quick results');
      m = await mark(t);
      await t.page.locator('#scene-results [data-act="goto"][data-arg="setup"]').click();
      await waitFor(t, (s) => s.scene === 'setup', 3000, 'setup from Play Trail Game');
      t.equal(await since(t, m), ['click'], 'Play Trail Game emits one click');
      m = await mark(t);
      await t.page.locator('#scene-setup [data-act="start-trail"]').click();
      await t.page.locator('#modal [data-act="confirm-no"]').waitFor();
      t.equal(await since(t, m), ['click'], 'Start trip over saved trip opens guarded confirmation with click');
      m = await mark(t);
      await t.page.locator('#modal [data-act="confirm-no"]').click();
      t.equal(await since(t, m), ['click'], 'canceling overwrite emits click and keeps saved trip intact');
      await t.page.locator('#scene-setup [data-act="goto"][data-arg="results"]').click();
      await waitFor(t, (s) => s.scene === 'results', 3000, 'back to results');
      await t.page.locator('#scene-results [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'back to title');

      // Trail Record: starts on Trail only, switching to All modes emits 1 click, duplicate click stays silent, view-only change.
      m = await mark(t);
      await t.page.locator('#scene-title [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 3000, 'record scene');
      t.equal(await since(t, m), ['click'], 'Record open emits one click');
      t.equal(await t.page.locator('[data-key="accuracy-trail"]').getAttribute('aria-pressed'), 'true', 'Accuracy starts on Trail only');
      m = await mark(t);
      await t.page.locator('[data-key="accuracy-all"]').click();
      t.equal(await since(t, m), ['click'], 'switching Accuracy to All modes emits one click');
      t.equal(await t.page.locator('[data-key="accuracy-all"]').getAttribute('aria-pressed'), 'true', 'Accuracy switched to All modes');
      m = await mark(t);
      await t.page.locator('[data-key="accuracy-all"]').click();
      t.equal(await since(t, m), [], 'redundant click on already-active All modes stays silent');

      // AI question entrance emits zero ask cues.
      await t.game('newGame', { mode: 'trail', players: [{ kind: 'ai', level: 'medium' }, H1], target: 4, seed: 5 });
      await t.game('act', 'stopAI');
      await t.game('setState', { trail: { phase: 'roll', players: [{ node: 0 }, { node: 0 }] } });
      await t.game('act', 'roll', 1);
      m = await mark(t);
      const aiDest = (await t.state()).trail.dests[0];
      await t.game('act', 'choose', aiDest);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      const aiCues = await since(t, m);
      t.equal(aiCues.filter((n) => n === 'ask').length, 0, 'AI question entrance emits zero ask cues: ' + aiCues);

      // Muted parity: navigation and solo quiz preserve focus, mode, and question identity with zero cues.
      await t.game('setState', { settings: { sound: false } });
      await t.game('scene', 'title');
      m = await mark(t);
      await t.page.locator('#scene-title [data-act="quick"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 3000, 'muted quick');
      const mutedSt = await t.state();
      t.equal(await since(t, m), [], 'muted solo launch emits zero cues');
      t.equal(mutedSt.mode, 'quick', 'muted mode preserved');
      t.expect(!!mutedSt.question?.id, 'muted question identity preserved: ' + mutedSt.question?.id);
    },
  },

  {
    name: 'W4-S5-02 / W4-P-N03 detour-to-quiz: starting Quick 10 from paused Settings or Help detour clears detour pause before Q1 ask and never kills ask at t=0',
    async run(t) {
      await unlockByDevice(t);
      await t.page.evaluate(() => {
        if (OscillatorNode.prototype.__w3b05PaperPatched) return;
        OscillatorNode.prototype.__w3b05PaperPatched = true;
        window.__w3b05Killed = [];
        const origStart = OscillatorNode.prototype.start;
        const origStop = OscillatorNode.prototype.stop;
        OscillatorNode.prototype.start = function (when = 0) {
          this.__w3b05Start = when || this.context.currentTime;
          return origStart.apply(this, arguments);
        };
        OscillatorNode.prototype.stop = function (when = 0) {
          if (this.__w3b05Start !== undefined && arguments.length === 0) {
            window.__w3b05Killed.push({ dt: this.context.currentTime - this.__w3b05Start });
          }
          return origStop.apply(this, arguments);
        };
      });

      for (const [detourScene, seed] of [['settings', 19], ['help', 23]]) {
        await soloGame(t, { seed: 42, target: 4, settings: { sound: true, effects: true, music: false, ambience: false, motion: 'reduced', timer: 0, seenCoach: true } });
        await t.game('scene', detourScene);
        await waitFor(t, (s) => s.scene === detourScene, 3000, `${detourScene} detour`);
        const heldSt = await t.state();
        const heldAudio = await t.game('audioState');
        t.equal(heldSt.ui.held, true, `Trail -> direct scene('${detourScene}') holds gameplay (W4-P-N03)`);
        t.equal(heldAudio.holds.paused, true, `Trail -> direct scene('${detourScene}') pauses audio`);

        const m = await mark(t);
        await t.page.evaluate(() => { window.__w3b05Killed.length = 0; });
        await t.game('newGame', { mode: 'quick', seed });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 3000, `quick Q1 from ${detourScene}`);
        const q1St = await t.state();
        const q1Audio = await t.game('audioState');
        t.equal(q1St.ui.held, false, `Quick Q1 from ${detourScene} clears gameplay hold`);
        t.equal(q1Audio.holds.paused, false, `Quick Q1 from ${detourScene} clears audio pause`);
        t.equal(await since(t, m), ['ask'], `Quick Q1 from ${detourScene} detour emits one live ask cue`);
        t.equal(await t.page.evaluate(() => window.__w3b05Killed.length), 0, `Quick Q1 ask from ${detourScene} is not killed at t=0`);
        const focusInQuiz = await t.page.evaluate(() => {
          const ae = document.activeElement;
          return !!ae && !!ae.closest('#scene-quiz') && (ae.matches('.ans') || ae.matches('.qcard'));
        });
        t.equal(focusInQuiz, true, `Quick Q1 from ${detourScene} focuses quiz answer or card`);
      }
    },
  },
];
