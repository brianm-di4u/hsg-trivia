// WF-7 Wave 14 Batch W14-B03 regression tests:
// - W6-P-N03 (CD-WF6-59): padPress() gates Trail Game asking on Game.cur()?.kind === 'human'
//   so Gamepad B opens the Pause Menu during AI questions instead of skipping the AI beat,
//   while human A/B/X/Y answering and revealGuardAt stay intact.
// - W6-S6-03 (CD-WF6-54, CD-WF6-59): AI jury and summit skip confirmations emit exactly one
//   'click' cue (and zero 'ask' cues) across click, unfocused Space/Enter, and unfocused Gamepad A.
// - W6-S6-02 (CD-WF6-54): Help/Settings detours (including Settings <-> Help hops) preserve
//   manual Trail camera zoom mode and #btn-zoom label on return across desktop and mobile,
//   while fresh Trail Game launches still initialize viewport defaults.
// - W6-S5-05: SPOT.drip, SPOT.bell, and SPOT.trolley ramp oscillator gain from 0.0001 over
//   2-3 ms before exponential decay, with clean 30 s offline renders on 'row', 'oaklawn', 'central'.
import assert from 'node:assert/strict';
import { makeAudioKit } from '../src/js/audiokit.js';
import { SCENES } from '../src/js/music.js';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const AI_MED = { name: 'Clara', kind: 'ai', level: 'medium' };
const ALL4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

function fakePad() {
  window.__pad = {};
  window.__padPolls = 0;
  navigator.getGamepads = () => {
    window.__padPolls++;
    return [{ connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: !!window.__pad[i] })) }];
  };
}

async function padTap(t, btn) {
  return t.page.evaluate((b) => new Promise((resolve) => {
    const waitPolls = (n, done) => {
      const target = window.__padPolls + n;
      const step = () => (window.__padPolls >= target ? done() : requestAnimationFrame(step));
      requestAnimationFrame(step);
    };
    window.__pad[b] = true;
    waitPolls(1, () => {
      const afterDown = window.__game.getState();
      window.__pad[b] = false;
      waitPolls(1, () => resolve(afterDown));
    });
  }), btn);
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');
}

async function tapOrClick(t, loc) {
  if (t.viewport === 'mobile') {
    await loc.scrollIntoViewIfNeeded();
    await loc.tap();
  } else {
    await loc.click();
  }
}

function decodeWavStats(b64) {
  const buf = Buffer.from(b64, 'base64');
  const channels = buf.readUInt16LE(22);
  const dataLen = buf.readUInt32LE(40);
  const frames = Math.floor(dataLen / (2 * channels));
  let clipped = 0, peak = 0;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const raw = buf.readInt16LE(44 + (i * channels + ch) * 2);
      const a = Math.abs(raw);
      if (a >= 32767) clipped++;
      if (a / 32768 > peak) peak = a / 32768;
    }
  }
  return { clipped, peak };
}

function makeMockAudioContext() {
  const oscEnvelopes = [];
  const makeParam = (init = 0) => {
    const events = [];
    return {
      value: init,
      events,
      setValueAtTime(v, t) { events.push({ op: 'set', v, t }); },
      linearRampToValueAtTime(v, t) { events.push({ op: 'lin', v, t }); },
      exponentialRampToValueAtTime(v, t) { events.push({ op: 'exp', v, t }); },
      setTargetAtTime(v, t, tc) { events.push({ op: 'target', v, t, tc }); },
      cancelScheduledValues(t) { events.push({ op: 'cancel', t }); },
    };
  };
  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    createGain() {
      return { kind: 'gain', gain: makeParam(1), connect() {}, disconnect() {} };
    },
    createStereoPanner() {
      return { kind: 'pan', pan: makeParam(0), connect() {}, disconnect() {} };
    },
    createBiquadFilter() {
      return { kind: 'filter', type: 'lowpass', frequency: makeParam(1000), Q: makeParam(0.7), connect() {}, disconnect() {} };
    },
    createBuffer(ch, len) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    },
    createBufferSource() {
      return { kind: 'buf', buffer: null, loop: false, connect() {}, start() {}, stop() {}, disconnect() {} };
    },
    createOscillator() {
      const osc = {
        kind: 'osc',
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null,
        stoppedAt: null,
        target: null,
        connect(dst) { this.target = dst; },
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
        disconnect() {},
      };
      oscEnvelopes.push(osc);
      return osc;
    },
  };
  const out = ctx.createGain();
  return { ctx, out, oscEnvelopes };
}

export const tests = [
  {
    name: 'W6-P-N03 gamepad-b-opens-menu-during-ai-question: Gamepad B opens Pause Menu during AI questions without skipping while human A/B/X/Y answering and revealGuardAt stay intact',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      await soloGame(t, {
        seed: 1403,
        target: 4,
        players: [H1, AI_MED],
        settings: { motion: 'reduced', seenCoach: true, timer: 0, sound: false, passScreen: false },
      });

      // Place AI (seat 1) in phase 'jury', then proceed into an active AI 'question' (chosen === null) with AI paused.
      await t.game('setState', {
        trail: { turn: 1, phase: 'jury', pending: { kind: 'jury' }, roll: null, dests: [] },
      });
      await t.game('act', 'stopAI');
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');
      const aiQ = await phase(t, 'question');
      t.equal(aiQ.trail.players[aiQ.trail.turn].kind, 'ai', 'active traveler is AI');
      t.equal(aiQ.question.chosen, null, 'AI question is unanswered');
      t.equal(aiQ.ui.menu, false, 'Pause Menu starts closed');

      // Press Gamepad B (button 1) during AI question -> must open Pause Menu, NOT skip the AI question.
      const afterB = await padTap(t, 1);
      t.equal(afterB.ui.menu, true, 'Gamepad B opens Pause Menu during AI question');
      t.equal(afterB.trail.phase, 'question', 'Gamepad B does not skip AI question beat');
      t.equal(afterB.question.chosen, null, 'Gamepad B does not answer AI question');

      // Close Pause Menu with Gamepad B -> returns cleanly to the same AI question.
      const afterClose = await padTap(t, 1);
      t.equal(afterClose.ui.menu, false, 'second Gamepad B closes Pause Menu');
      t.equal(afterClose.trail.phase, 'question', 'AI question remains active after closing Pause Menu');
      t.equal(afterClose.question.chosen, null, 'AI question still unanswered after closing Pause Menu');

      // Now verify human-turn question keeps A/B/X/Y answering and revealGuardAt intact.
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 600; });
      await t.game('setState', {
        trail: { turn: 0, phase: 'jury', pending: { kind: 'jury' }, roll: null, dests: [] },
      });
      await t.game('act', 'continue');
      const humQ = await phase(t, 'question');
      t.equal(humQ.trail.players[humQ.trail.turn].kind, 'human', 'active traveler is human');
      t.equal(humQ.question.chosen, null, 'human question starts unanswered');
      t.expect(humQ.ui.revealGuard > 0, `revealGuardAt active right after human question opens (${humQ.ui.revealGuard} ms)`);

      // Immediate Gamepad A within revealGuardAt must be ignored.
      const guardedA = await padTap(t, 0);
      t.equal(guardedA.trail.phase, 'question', 'human Gamepad A within revealGuardAt stays on question');
      t.equal(guardedA.question.chosen, null, 'human Gamepad A within revealGuardAt does not answer');

      // Restore normal guard window, wait for revealGuard to clear, then Gamepad B answers choice B (index 1).
      await t.page.evaluate(() => { window.__TEST_KEY_GUARD_MS = 250; });
      await waitFor(t, (s) => s.ui.revealGuard === 0 && s.ui.keyGuard === 0, 3000, 'revealGuard clears');
      const answeredB = await padTap(t, 1);
      t.equal(answeredB.ui.menu, false, 'Gamepad B during human question answers instead of opening Pause Menu');
      t.equal(answeredB.trail.phase, 'feedback', 'Gamepad B commits answer and transitions to feedback');
      t.equal(answeredB.question.chosen, 1, 'Gamepad B selects choice B (index 1)');
    },
  },
  {
    name: 'W6-S6-03 ai_jury_summit_skip_audio_parity: AI jury and summit skips emit exactly one click (and zero ask) across click, unfocused Space, unfocused Enter, and unfocused Gamepad A',
    viewports: ['desktop'],
    initScript: fakePad,
    async run(t) {
      await unlockAudio(t);
      await soloGame(t, {
        seed: 1404,
        target: 4,
        players: [H1, AI_MED],
        settings: { sound: true, effects: true, music: false, ambience: false, motion: 'reduced', seenCoach: true, timer: 0, passScreen: false, aiSpeed: 'leisurely' },
      });

      const setupAiPhase = async (ph) => {
        // Trigger a real AI beat timer by setting phase to 'roll' or letting Game.proceed/setState arm the AI beat,
        // wait: setState() does not start an AI timer, so we test with an actual AI beat via stopAI -> proceed for click,
        // and for Space/Enter/Gamepad A we keep the AI beat paused (or armed) — after the fix, isConfirm routes via go('proceed') directly.
        await t.game('setState', {
          trail: {
            turn: 1,
            phase: ph,
            roll: null,
            dests: [],
            pending: ph === 'jury' ? { kind: 'jury' } : { kind: 'summit', cat: 'History', redraws: 0 },
            players: [
              { node: 0, stamps: [], tickets: 4 },
              { node: ph === 'jury' ? 24 : 69, stamps: ph === 'summit' ? ALL4.slice() : [], tickets: 4 },
            ],
          },
          question: null,
        });
        await t.game('act', 'stopAI');
        await phase(t, ph);
        await t.page.waitForSelector('#modal [data-act="proceed"]', { timeout: 3000 });
        await waitFor(t, (s) => s.ui.keyGuard === 0, 3000, `${ph} keyGuard clear`);
        await t.page.waitForTimeout(100); // clear audio DEFAULT_GAP (80 ms)
      };

      const diffAudio = (before, after) => {
        const delta = Math.max(0, after.audio.played - before.audio.played);
        if (!delta) return [];
        return after.audio.log.slice(-Math.min(delta, after.audio.log.length)).map((c) => c.name);
      };

      for (const ph of ['jury', 'summit']) {
        // (a) Click [data-act="proceed"]
        await setupAiPhase(ph);
        let b0 = await t.state();
        await t.page.locator('#modal [data-act="proceed"]').click();
        await t.game('act', 'stopAI');
        let a0 = await phase(t, 'question', 1500);
        let names = diffAudio(b0, a0);
        t.equal(names.filter((n) => n === 'click').length, 1, `AI ${ph} click logs exactly 1 click (got ${JSON.stringify(names)})`);
        t.equal(names.filter((n) => n === 'ask').length, 0, `AI ${ph} click does not emit ask`);

        // (b) Unfocused Space
        await setupAiPhase(ph);
        await t.page.evaluate(() => document.activeElement?.blur?.());
        b0 = await t.state();
        await t.page.keyboard.press('Space');
        await t.game('act', 'stopAI');
        a0 = await phase(t, 'question', 1500);
        names = diffAudio(b0, a0);
        t.equal(names.filter((n) => n === 'click').length, 1, `AI ${ph} unfocused Space logs exactly 1 click (got ${JSON.stringify(names)})`);
        t.equal(names.filter((n) => n === 'ask').length, 0, `AI ${ph} unfocused Space does not emit ask`);

        // (c) Unfocused Enter
        await setupAiPhase(ph);
        await t.page.evaluate(() => document.activeElement?.blur?.());
        b0 = await t.state();
        await t.page.keyboard.press('Enter');
        await t.game('act', 'stopAI');
        a0 = await phase(t, 'question', 1500);
        names = diffAudio(b0, a0);
        t.equal(names.filter((n) => n === 'click').length, 1, `AI ${ph} unfocused Enter logs exactly 1 click (got ${JSON.stringify(names)})`);
        t.equal(names.filter((n) => n === 'ask').length, 0, `AI ${ph} unfocused Enter does not emit ask`);

        // (d) Unfocused Gamepad A (button 0)
        await setupAiPhase(ph);
        await t.page.evaluate(() => document.activeElement?.blur?.());
        b0 = await t.state();
        await padTap(t, 0);
        await t.game('act', 'stopAI');
        a0 = await phase(t, 'question', 1500);
        names = diffAudio(b0, a0);
        t.equal(names.filter((n) => n === 'click').length, 1, `AI ${ph} unfocused Gamepad A logs exactly 1 click (got ${JSON.stringify(names)})`);
        t.equal(names.filter((n) => n === 'ask').length, 0, `AI ${ph} unfocused Gamepad A does not emit ask`);
      }

      // Negative control: human 'jury' proceed still emits 'ask' and NOT a double 'click'.
      await t.game('setState', {
        trail: { turn: 0, phase: 'jury', roll: null, dests: [], pending: { kind: 'jury' } },
        question: null,
      });
      await phase(t, 'jury');
      await t.page.waitForTimeout(100);
      const bHum = await t.state();
      await t.page.locator('#modal [data-act="proceed"]').click();
      const aHum = await phase(t, 'question');
      const humNames = diffAudio(bHum, aHum);
      t.equal(humNames.filter((n) => n === 'ask').length, 1, `human jury proceed still emits 1 ask (got ${JSON.stringify(humNames)})`);
      t.equal(humNames.filter((n) => n === 'click').length, 0, `human jury proceed does not add extra click`);
    },
  },
  {
    name: 'W6-S6-02 preserve_camera_zoom_across_detours: Help/Settings detours (single and Settings<->Help) preserve manual camera zoom & #btn-zoom label on desktop and mobile while fresh newGame resets to viewport default',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const viewports = t.viewport === 'desktop'
        ? [{ label: '1280x800', width: 1280, height: 800, defCam: 'fit', altCam: 'follow', defBtn: 'Close-up', altBtn: 'Whole map' }]
        : [
            { label: '390x844', width: 390, height: 844, defCam: 'follow', altCam: 'fit', defBtn: 'Whole map', altBtn: 'Close-up' },
            { label: '320x568', width: 320, height: 568, defCam: 'follow', altCam: 'fit', defBtn: 'Whole map', altBtn: 'Close-up' },
          ];

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await soloGame(t, {
          seed: 1405,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 },
        });

        const s0 = await t.state();
        t.equal(s0.ui.camera, vp.defCam, `${vp.label}: fresh Trail Game starts in ${vp.defCam}`);
        t.equal((await page.locator('#btn-zoom').textContent()).trim(), vp.defBtn, `${vp.label}: initial #btn-zoom label is "${vp.defBtn}"`);

        // Toggle camera zoom to the non-default mode (Z on desktop, tap #btn-zoom on mobile).
        if (t.viewport === 'desktop') await page.keyboard.press('z');
        else await tapOrClick(t, page.locator('#btn-zoom'));
        await waitFor(t, (s) => s.ui.camera === vp.altCam, 2000, `${vp.label} toggled to ${vp.altCam}`);
        t.equal((await page.locator('#btn-zoom').textContent()).trim(), vp.altBtn, `${vp.label}: toggled #btn-zoom label is "${vp.altBtn}"`);

        // 1. Settings -> Help -> Back double detour
        await tapOrClick(t, page.locator('#btn-settings'));
        await waitFor(t, (s) => s.scene === 'settings', 3000, `${vp.label} opened Settings`);
        await tapOrClick(t, page.locator('#btn-help'));
        await waitFor(t, (s) => s.scene === 'help', 3000, `${vp.label} hopped Settings -> Help`);
        await tapOrClick(t, page.locator('#scene-help [data-act="back"]'));
        const afterDouble = await waitFor(t, (s) => s.scene === 'game', 3000, `${vp.label} returned Help -> game`);
        t.equal(afterDouble.ui.camera, vp.altCam, `${vp.label}: Settings -> Help -> Back preserves ui.camera="${vp.altCam}"`);
        t.equal((await page.locator('#btn-zoom').textContent()).trim(), vp.altBtn, `${vp.label}: Settings -> Help -> Back preserves #btn-zoom="${vp.altBtn}"`);

        // 2. Single Help -> Back (Escape on desktop, Back button on mobile)
        await tapOrClick(t, page.locator('#btn-help'));
        await waitFor(t, (s) => s.scene === 'help', 3000, `${vp.label} opened Help`);
        if (t.viewport === 'desktop') await page.keyboard.press('Escape');
        else await tapOrClick(t, page.locator('#scene-help [data-act="back"]'));
        const afterHelp = await waitFor(t, (s) => s.scene === 'game', 3000, `${vp.label} returned from Help`);
        t.equal(afterHelp.ui.camera, vp.altCam, `${vp.label}: Help -> Back preserves ui.camera="${vp.altCam}"`);
        t.equal((await page.locator('#btn-zoom').textContent()).trim(), vp.altBtn, `${vp.label}: Help -> Back preserves #btn-zoom="${vp.altBtn}"`);

        // 3. Single Settings -> Back (Done)
        await tapOrClick(t, page.locator('#btn-settings'));
        await waitFor(t, (s) => s.scene === 'settings', 3000, `${vp.label} opened Settings again`);
        await tapOrClick(t, page.locator('#scene-settings [data-act="back"]'));
        const afterSettings = await waitFor(t, (s) => s.scene === 'game', 3000, `${vp.label} returned from Settings`);
        t.equal(afterSettings.ui.camera, vp.altCam, `${vp.label}: Settings -> Back preserves ui.camera="${vp.altCam}"`);
        t.equal((await page.locator('#btn-zoom').textContent()).trim(), vp.altBtn, `${vp.label}: Settings -> Back preserves #btn-zoom="${vp.altBtn}"`);

        // 4. Fresh Trail Game launch still resets to viewport default (detour snapshot never leaks).
        await soloGame(t, {
          seed: 1406,
          target: 4,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 },
        });
        const fresh = await t.state();
        t.equal(fresh.ui.camera, vp.defCam, `${vp.label}: fresh newGame() resets ui.camera to viewport default "${vp.defCam}"`);
        t.equal((await page.locator('#btn-zoom').textContent()).trim(), vp.defBtn, `${vp.label}: fresh newGame() resets #btn-zoom to "${vp.defBtn}"`);
      }
    },
  },
  {
    name: 'W6-S5-05 [node] ambient-spot-cues-use-anti-click-attack: SPOT.drip, SPOT.bell, and SPOT.trolley ramp gain from 0.0001 over 2-3 ms before exponential decay',
    node: true,
    async run(t) {
      const checks = [
        { scene: 'row', spot: 'drip' },
        { scene: 'oaklawn', spot: 'bell' },
        { scene: 'central', spot: 'trolley' },
      ];
      for (const { scene, spot } of checks) {
        const { ctx, out, oscEnvelopes } = makeMockAudioContext();
        const kit = makeAudioKit(ctx, out, { seed: 11, music: 0.25, ambience: 0.35 });
        kit.amb.play(SCENES[scene], { fade: 0.02, at: 0 });
        kit.scheduleUntil(60);
        const counts = kit.amb.info().spots;
        assert.ok((counts[spot] || 0) >= 1, `${scene} must schedule at least one ${spot} spot (got ${JSON.stringify(counts)})`);

        // Filter to one-shot spot oscillators (continuous bed LFOs never call stop()).
        const spotOscs = oscEnvelopes.filter((o) => o.stoppedAt !== null && o.target && o.target.kind === 'gain');
        assert.ok(spotOscs.length >= 1, `${scene}: expected >= 1 spot oscillator (got ${spotOscs.length})`);
        for (const osc of spotOscs) {
          const ev = osc.target.gain.events;
          assert.ok(ev.length >= 3, `${scene}/${spot}: expected >= 3 envelope events (set, lin, exp), got ${JSON.stringify(ev)}`);
          assert.equal(ev[0].op, 'set', `${scene}/${spot}: onset starts with setValueAtTime`);
          assert.equal(ev[0].v, 0.0001, `${scene}/${spot}: onset anchored at 0.0001 (got ${ev[0].v})`);
          assert.equal(ev[1].op, 'lin', `${scene}/${spot}: attack uses linearRampToValueAtTime (got ${JSON.stringify(ev)})`);
          const atkMs = (ev[1].t - ev[0].t) * 1000;
          assert.ok(atkMs >= 2.0 - 1e-6 && atkMs <= 3.0 + 1e-6, `${scene}/${spot}: attack ramp is 2-3 ms (got ${atkMs.toFixed(3)} ms)`);
          assert.ok(ev[1].v > 0.0001, `${scene}/${spot}: peak gain > 0.0001 (got ${ev[1].v})`);
          assert.equal(ev[2].op, 'exp', `${scene}/${spot}: decay uses exponentialRampToValueAtTime`);
          assert.equal(ev[2].v, 0.0001, `${scene}/${spot}: decays to 0.0001`);
          assert.ok(ev[2].t > ev[1].t, `${scene}/${spot}: decay finishes after attack`);
        }
        t.log(`${scene} (${spot}): verified ${counts[spot]} spots / ${spotOscs.length} oscillator envelopes with 2-3 ms anti-click attack`);
      }
    },
  },
  {
    name: 'W6-S5-05 ambient-spot-cues-use-anti-click-attack: 30 s offline WebAudio renders on row, oaklawn, and central have zero clips, zero silent seconds, and steady ambient peak',
    viewports: ['desktop'],
    async run(t) {
      const render = (name, secs, wav, vol) =>
        t.page.evaluate(([n, s, w, v]) => window.__game.audioRender(n, s, w, v, {}), [name, secs, wav, vol]);

      for (const [scene, spot] of [['row', 'drip'], ['oaklawn', 'bell'], ['central', 'trolley']]) {
        const rDef = await render(scene, 30, true, 0.7);
        const rFull = await render(scene, 30, true, 1.0);
        const wavDef = decodeWavStats(rDef.wav);
        const wavFull = decodeWavStats(rFull.wav);
        const spotCount = rDef.built?.spots?.[spot] || 0;
        const silentSecs = (rDef.secs || []).filter((x) => x <= 0).length;

        t.log(`${scene} (${spot}=${spotCount}): defPeak=${rDef.peak} defRms=${rDef.rms} clips=${wavDef.clipped} silentSecs=${silentSecs} | fullPeak=${rFull.peak} fullClips=${wavFull.clipped}`);
        t.expect(spotCount >= 1, `${scene}: 30 s render schedules >= 1 ${spot} spot (got ${spotCount})`);
        t.equal(wavDef.clipped, 0, `${scene}: 0 clipped samples at default volume`);
        t.equal(wavFull.clipped, 0, `${scene}: 0 clipped samples at full volume`);
        t.equal(silentSecs, 0, `${scene}: 0 silent seconds in 30 s render`);
        t.expect(rDef.peak >= 0.015 && rDef.peak <= 0.06, `${scene}: default ambient peak stays in expected band (got ${rDef.peak})`);
        t.expect(rFull.peak < 0.95, `${scene}: full-volume ambient peak stays < 0.95 (got ${rFull.peak})`);
      }
    },
  },
];
