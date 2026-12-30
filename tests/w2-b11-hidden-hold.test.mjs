// W2-B11 (W3-S5-06 / W4-S5-10 / W4-S4-14): zero hidden rAF rearming, synchronous retired-loop drain,
// parked 25 ms audio scheduler on hold/mute/interruption, and independent visibility/menu/host holds.
import { soloGame, phase, landOn, waitFor, H1 } from './helpers.mjs';

function instrumentLoops() {
  if (window.__b11Inst) return;
  const M = (window.__b11Inst = {
    rafActive: new Set(), rafCalls: 0,
    intervals25: new Set(),
    loopStarted: 0, loopStopped: 0, loopDisconnected: 0,
    sources: [],
    ctx: null,
  });
  const oRaf = window.requestAnimationFrame.bind(window);
  const oCaf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    const id = oRaf((ts) => { M.rafActive.delete(id); M.rafCalls++; cb(ts); });
    M.rafActive.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => { M.rafActive.delete(id); return oCaf(id); };

  const oSet = window.setInterval.bind(window);
  const oClr = window.clearInterval.bind(window);
  window.setInterval = (fn, ms, ...rest) => {
    const id = oSet(fn, ms, ...rest);
    if (ms === 25) M.intervals25.add(id);
    return id;
  };
  window.clearInterval = (id) => { M.intervals25.delete(id); return oClr(id); };

  const BaseAC = window.AudioContext || window.webkitAudioContext;
  if (BaseAC) {
    window.AudioContext = class extends BaseAC {
      constructor(...a) { super(...a); M.ctx = this; }
    };
  }
  const trackProto = (proto, isLoop) => {
    const oStart = proto.start, oStop = proto.stop, oDisc = proto.disconnect;
    proto.start = function (...args) {
      if (this.context === M.ctx) {
        const loop = isLoop(this);
        if (loop) { this.__b11Loop = true; M.loopStarted++; }
        const sched = /\bscheduleUntil\b/.test(new Error().stack || '');
        const rec = { loop, sched, stoppedNow: false, disconnected: false };
        this.__b11Rec = rec;
        M.sources.push(rec);
      }
      return oStart.apply(this, args);
    };
    proto.stop = function (...args) {
      if (this.__b11Loop && !this.__b11Stopped) { this.__b11Stopped = true; M.loopStopped++; }
      if (this.__b11Rec && args.length === 0) this.__b11Rec.stoppedNow = true;
      return oStop.apply(this, args);
    };
    proto.disconnect = function (...args) {
      if (this.__b11Loop && !this.__b11Disc) { this.__b11Disc = true; M.loopDisconnected++; }
      if (this.__b11Rec) this.__b11Rec.disconnected = true;
      return oDisc.apply(this, args);
    };
  };
  trackProto(AudioBufferSourceNode.prototype, (n) => !!n.loop);
  trackProto(OscillatorNode.prototype, (n) => n.frequency && n.frequency.value > 0 && n.frequency.value <= 2);
}

async function setHidden(t, hidden) {
  await t.page.evaluate((value) => {
    Object.defineProperties(document, {
      visibilityState: { configurable: true, value: value ? 'hidden' : 'visible' },
      hidden: { configurable: true, value },
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function unlockLiveAudio(t) {
  await t.page.mouse.click(2, 2);
  await t.page.waitForFunction(() => window.__b11Inst.ctx && window.__b11Inst.ctx.state === 'running', null, { timeout: 4000 });
}

const probe = (t) => t.page.evaluate(() => {
  const M = window.__b11Inst;
  const st = __game.getState();
  const au = __game.audioState();
  return {
    rafActive: M.rafActive.size,
    rafCalls: M.rafCalls,
    intervals25: M.intervals25.size,
    loopStarted: M.loopStarted,
    loopStopped: M.loopStopped,
    loopDisconnected: M.loopDisconnected,
    ctxState: M.ctx ? M.ctx.state : 'none',
    framePending: st.ui.framePending,
    frames: st.ui.frames,
    held: st.ui.held,
    phase: st.trail?.phase || null,
    node: st.trail?.players?.[0]?.node ?? null,
    timeLeft: st.question?.timeLeft ?? null,
    audio: au,
    settings: st.settings,
  };
});

export const tests = [
  {
    name: 'W3-S5-06 hidden tab stops rAF and scheduler cleanly across timed question and movement without time jump or double award',
    initScript: instrumentLoops,
    async run(t) {
      // Part A: Timed question hidden/restored twice
      await soloGame(t, { seed: 7, settings: { seenCoach: true, timer: 10, motion: 'full', sound: true, music: true, ambience: true } });
      await unlockLiveAudio(t);
      await t.game('setState', { trail: { players: [{ node: 4 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 5);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('setState', { question: { timeLeft: 6.5 } });
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });

      for (let cycle = 0; cycle < 2; cycle++) {
        await setHidden(t, true);
        await t.page.waitForFunction(() => window.__b11Inst.ctx.state === 'suspended', null, { timeout: 3000 });
        const snap1 = await probe(t);
        t.equal(snap1.framePending, false, `cycle ${cycle}: no pending rAF while hidden`);
        t.equal(snap1.rafActive, 0, `cycle ${cycle}: zero active rAF callbacks while hidden`);
        t.equal(snap1.intervals25, 0, `cycle ${cycle}: zero 25ms audio intervals while hidden`);
        t.equal(snap1.audio.retiring, 0, `cycle ${cycle}: all retired nodes drained on hide`);
        t.equal(snap1.audio.gains.master, 0, `cycle ${cycle}: master gain zeroed while hidden`);

        await t.page.waitForTimeout(160);
        const snap2 = await probe(t);
        t.equal(snap2.frames, snap1.frames, `cycle ${cycle}: frames do not advance while hidden`);
        t.equal(snap2.timeLeft, snap1.timeLeft, `cycle ${cycle}: question timer does not advance while hidden`);

        await setHidden(t, false);
        await t.page.waitForFunction(() => window.__b11Inst.ctx.state === 'running' && __game.audioState().scheduling === true, null, { timeout: 3000 });
        const after = await probe(t);
        t.equal(after.framePending, true, `cycle ${cycle}: one rAF loop resumed on show`);
        t.equal(after.rafActive, 1, `cycle ${cycle}: exactly one active rAF registered on show`);
        t.equal(after.intervals25, 1, `cycle ${cycle}: exactly one 25ms audio scheduler resumed on show`);
        t.expect(Math.abs(after.timeLeft - snap1.timeLeft) < 0.35, `cycle ${cycle}: no time jump on resume (${snap1.timeLeft} -> ${after.timeLeft})`);
      }

      // Part B: Movement hidden/restored + separate menu pause (preserving deliberate menu click feedback)
      await soloGame(t, { seed: 7, settings: { seenCoach: true, timer: 10, motion: 'full', sound: true, music: true, ambience: true } });
      await t.game('act', 'roll', 4);
      const target = (await t.state()).trail.dests[0];
      await t.game('act', 'choose', target);
      await t.waitFrames(2);

      // Menu pause freezes gameplay & parks scheduler while preserving deliberate menu click/page feedback
      await t.game('act', 'ui', 'menu');
      const paused = await probe(t);
      t.equal(paused.held, true, 'menu pause holds gameplay');
      t.equal(paused.intervals25, 0, 'menu pause parks 25ms scheduler');
      t.equal(paused.audio.retiring, 0, 'menu pause drains retired nodes');
      const playedBefore = (await t.state()).audio.played;
      await t.game('cue', 'click');
      t.expect((await t.state()).audio.played > playedBefore, 'deliberate menu click cue still sounds while paused and visible');

      // Hide and restore while paused keeps score parked until menu closes
      await setHidden(t, true);
      await t.page.waitForFunction(() => window.__b11Inst.ctx.state === 'suspended', null, { timeout: 3000 });
      await setHidden(t, false);
      await t.page.waitForTimeout(80);
      const stillPaused = await probe(t);
      t.equal(stillPaused.held, true, 'showing tab while paused keeps gameplay held');
      t.equal(stillPaused.audio.held, true, 'showing tab while paused keeps audio held');
      t.equal(stillPaused.intervals25, 0, 'showing tab while paused keeps scheduler parked');

      await t.game('act', 'ui', 'close-modal');
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });
      await t.game('act', 'finishAnim');
      const done = await probe(t);
      t.equal(done.node, target, 'movement settles cleanly at target once');
      t.equal(done.intervals25, 1, 'single scheduler active after menu dismissal');
    },
  },
  {
    name: 'W3-S5-06 district fade hide/show, master mute, single-layer disable, interrupted context, and independent hostHold',
    initScript: instrumentLoops,
    async run(t) {
      await soloGame(t, { seed: 7, settings: { seenCoach: true, motion: 'reduced', sound: true, music: true, ambience: true, volume: 0.45 } });
      await unlockLiveAudio(t);
      await t.page.waitForFunction(() => __game.audioState().scheduling === true && __game.audioState().ambience !== null, null, { timeout: 3000 });

      // Trigger a district ambience crossfade (row -> central at node 21) so an outgoing bed is actively fading in dead[]
      await t.game('setState', { trail: { players: [{ node: 21 }] } });
      await t.waitFrames(3);
      await t.game('act', 'ui', 'menu');
      for (let i = 0; i < 3; i++) {
        await setHidden(t, true);
        await t.page.waitForFunction(() => window.__b11Inst.ctx.state === 'suspended', null, { timeout: 3000 });
        const hid = await probe(t);
        t.equal(hid.intervals25, 0, `fade hide ${i}: scheduler parked`);
        t.equal(hid.audio.retiring, 0, `fade hide ${i}: outgoing fade drained synchronously`);
        t.equal(hid.audio.gains.master, 0, `fade hide ${i}: hidden output silent`);
        await setHidden(t, false);
        await t.page.waitForTimeout(40);
        const shown = await probe(t);
        t.equal(shown.intervals25, 0, `fade show ${i} while paused: scheduler stays parked`);
      }
      await t.game('act', 'ui', 'close-modal');
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });
      const afterFade = await probe(t);
      t.equal(afterFade.intervals25, 1, 'single scheduler active after repeated fade hide/show');
      t.expect(afterFade.loopStopped > 0 && afterFade.loopDisconnected > 0, 'retired looping beds stopped and disconnected');
      t.equal(afterFade.settings.volume, 0.45, 'volume preference preserved');

      // Master mute: parks scheduler and stays silent across hide/show without waking sound
      await t.game('setState', { settings: { sound: false } });
      const muted1 = await probe(t);
      t.equal(muted1.intervals25, 0, 'master mute parks scheduler');
      t.equal(muted1.audio.kitHeld, true, 'master mute holds kit');
      await setHidden(t, true);
      await setHidden(t, false);
      await t.page.waitForTimeout(60);
      const muted2 = await probe(t);
      t.equal(muted2.intervals25, 0, 'master mute keeps scheduler parked after hide/show');
      t.equal(muted2.settings.sound, false, 'master mute setting preserved');

      // Single layer disabled (music off, ambience on): release resumes ONLY ambience once
      await t.game('setState', { settings: { sound: true, music: false, ambience: true } });
      await t.page.waitForFunction(() => window.__b11Inst.ctx.state === 'running' && __game.audioState().scheduling === true, null, { timeout: 3000 });
      await t.game('act', 'ui', 'menu');
      await setHidden(t, true);
      await setHidden(t, false);
      await t.game('act', 'ui', 'close-modal');
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });
      const oneLayer = await probe(t);
      t.equal(oneLayer.intervals25, 1, 'single scheduler with music off + ambience on');
      t.equal(oneLayer.audio.music, null, 'disabled music layer stays off after release');
      t.expect(oneLayer.audio.ambience !== null, 'permitted ambience layer resumes after release');

      // Interrupted context while visible: immediately parks scheduler and drains loops; returns cleanly when running
      await t.page.evaluate(() => {
        const ctx = window.__b11Inst.ctx;
        const origResume = ctx.resume.bind(ctx);
        window.__b11RestoreCtx = () => {
          delete ctx.state;
          ctx.resume = origResume;
          ctx.dispatchEvent(new Event('statechange'));
        };
        ctx.resume = () => Promise.resolve();
        Object.defineProperty(ctx, 'state', { configurable: true, get: () => 'interrupted' });
        ctx.dispatchEvent(new Event('statechange'));
      });
      const interrupted = await probe(t);
      t.equal(interrupted.intervals25, 0, 'interrupted context parks 25ms scheduler');
      t.equal(interrupted.audio.kitHeld, true, 'interrupted context holds kit');
      t.equal(interrupted.audio.retiring, 0, 'interrupted context drains retired loops');
      await t.page.evaluate(() => window.__b11RestoreCtx());
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });
      const recovered = await probe(t);
      t.equal(recovered.intervals25, 1, 'single scheduler restored after context interruption clears');
      t.equal(recovered.audio.music, null, 'disabled music layer stays off after interruption recovery');
      t.expect(recovered.audio.ambience !== null, 'permitted ambience layer restored after interruption recovery');

      // Nested independent hostHold + menu + hidden: only final hostHold(false) releases when last
      await t.game('act', 'hostHold', true);
      await t.game('act', 'ui', 'menu');
      await setHidden(t, true);
      await setHidden(t, false);
      await t.game('act', 'ui', 'close-modal');
      const hostStillHeld = await probe(t);
      t.equal(hostStillHeld.held, true, 'closing menu and showing tab does not release active hostHold');
      t.equal(hostStillHeld.audio.holds.host, true, 'audio host hold stays active independently');
      t.equal(hostStillHeld.intervals25, 0, 'scheduler stays parked while hostHold is active');

      // Even deliberate menu cues are silenced behind hostHold
      const cuesBeforeHost = (await t.state()).audio.played;
      await t.game('cue', 'click');
      t.equal((await t.state()).audio.played, cuesBeforeHost, 'cues blocked while hostHold is active');

      await t.game('act', 'hostHold', false);
      await t.page.waitForFunction(() => __game.audioState().scheduling === true, null, { timeout: 3000 });
      const hostReleased = await probe(t);
      t.equal(hostReleased.held, false, 'releasing hostHold unpauses mounted game');
      t.equal(hostReleased.audio.holds.host, false, 'audio host hold cleared');
      t.equal(hostReleased.intervals25, 1, 'exactly one scheduler after hostHold release');
      t.equal([hostReleased.settings.sound, hostReleased.settings.music, hostReleased.settings.ambience, hostReleased.settings.volume], [true, false, true, 0.45], 'sound preferences preserved across nested hostHold');

      // Both layers disabled: scheduler parks itself once fades finish draining
      await t.game('setState', { settings: { music: false, ambience: false } });
      await t.page.waitForFunction(() => window.__b11Inst.intervals25.size === 0 && !__game.audioState().scheduling, null, { timeout: 3500 });
      const bothOff = await probe(t);
      t.equal(bothOff.intervals25, 0, 'scheduler auto-parks when both music and ambience are disabled');
    },
  },
  {
    name: 'W6-S6-03 interrupted_context_retires_live_cues_and_result_cadence: visible interrupted state cancels active resultCadence, stops/disconnects live cues with 0 stale tails, and resumes permitted layers cleanly',
    initScript: instrumentLoops,
    async run(t) {
      const ALL4 = ['Sports', 'Entertainment', 'Nature & Lakes', 'People'];
      await soloGame(t, {
        seed: 1077,
        target: 4,
        players: [H1],
        settings: { seenCoach: true, motion: 'reduced', sound: true, effects: true, music: true, ambience: true, timer: 0 },
      });
      await unlockLiveAudio(t);
      const s0 = await t.state();
      await t.game('setState', { trail: { phase: 'roll', players: [{ tickets: 6, node: 68, stamps: ALL4 }] } });
      await landOn(t, s0.board.tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.page.waitForFunction(() => __game.audioState().music === 'summit' && __game.audioState().ambience === 'mountain', null, { timeout: 4000 });
      await t.page.waitForTimeout(100);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');

      // Clear source log right before entering Win so we capture the tier-2 win fanfare liveCues cleanly.
      await t.page.evaluate(() => { window.__b11Inst.sources.length = 0; });
      await t.page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'win scene');
      const before = await probe(t);
      const winSourcesBefore = await t.page.evaluate(() => window.__b11Inst.sources.filter((s) => !s.sched));
      t.expect(!!before.audio.cadence && before.audio.cadence.scene === 'win' && before.audio.cadence.tier === 2,
        `tier-2 win cadence active before interruption: ${JSON.stringify(before.audio.cadence)}`);
      t.equal(before.audio.music, null, 'title waits during active win cadence');
      t.expect(winSourcesBefore.length >= 10, `active win tier-2 cue created live sources (${winSourcesBefore.length})`);
      const winBeforeInt = (await t.state()).audio.log.filter((c) => c.name === 'win').length;

      // Transition visible AudioContext to 'interrupted' and dispatch 'statechange'.
      await t.page.evaluate(() => {
        const ctx = window.__b11Inst.ctx;
        const origResume = ctx.resume.bind(ctx);
        window.__b11RestoreInt = () => {
          delete ctx.state;
          ctx.resume = origResume;
          ctx.dispatchEvent(new Event('statechange'));
        };
        ctx.resume = () => Promise.resolve();
        Object.defineProperty(ctx, 'state', { configurable: true, get: () => 'interrupted' });
        ctx.dispatchEvent(new Event('statechange'));
      });

      const during = await probe(t);
      const winSourcesAfter = await t.page.evaluate(() => window.__b11Inst.sources.filter((s) => !s.sched));
      t.equal(during.audio.cadence, null, 'interrupted state immediately clears activeResultCadence()');
      t.equal(during.audio.kitHeld, true, 'interrupted state holds kit');
      t.equal(during.intervals25, 0, 'interrupted state parks 25ms scheduler');
      t.equal(during.audio.retiring, 0, 'interrupted state drains retired loops');
      t.equal(during.audio.want.music, 'title', 'cancelResultCadence({ notify: true }) advances desired score to title');
      t.equal(during.audio.want.ambience, 'valley', 'cancelResultCadence({ notify: true }) advances desired ambience to valley');
      t.equal(during.audio.music, null, 'interrupted state does not start title while interrupted');
      const unstopped = winSourcesAfter.filter((s) => !s.stoppedNow || !s.disconnected);
      t.equal(unstopped.length, 0, `all ${winSourcesAfter.length} live win cue sources stopped and disconnected on interrupted (${unstopped.length} left active)`);

      // Restore AudioContext to 'running': title + valley resume cleanly with 0 stale win replay.
      await t.page.evaluate(() => window.__b11RestoreInt());
      await t.page.waitForFunction(
        () => __game.audioState().scheduling === true && __game.audioState().music === 'title' && __game.audioState().ambience === 'valley',
        null,
        { timeout: 4000 },
      );
      const recovered = await probe(t);
      t.equal(recovered.intervals25, 1, 'single scheduler active after win interruption recovery');
      t.equal(recovered.audio.cadence, null, 'cadence stays cleared after recovery');
      t.equal(recovered.audio.music, 'title', 'permitted title music resumes after recovery');
      t.equal(recovered.audio.ambience, 'valley', 'permitted valley ambience resumes after recovery');
      t.equal((await t.state()).audio.log.filter((c) => c.name === 'win').length, winBeforeInt, 'zero stale fanfare cues replayed on recovery');

      // Case B: sustained buffer + oscillator SFX during play with music off / ambience on.
      await soloGame(t, {
        seed: 1078,
        target: 4,
        players: [H1],
        settings: { seenCoach: true, motion: 'reduced', sound: true, effects: true, music: false, ambience: true, timer: 0 },
      });
      await t.page.waitForFunction(() => __game.audioState().scheduling === true && __game.audioState().ambience !== null, null, { timeout: 3000 });
      await t.page.waitForTimeout(100);
      await t.page.evaluate(() => { window.__b11Inst.sources.length = 0; });
      await t.game('cue', 'steam');
      await t.game('cue', 'win', { tier: 1 });
      const livePlay = await t.page.evaluate(() => window.__b11Inst.sources.filter((s) => !s.sched));
      t.expect(livePlay.length >= 6, `sustained steam+win cues started live sources (${livePlay.length})`);

      await t.page.evaluate(() => {
        const ctx = window.__b11Inst.ctx;
        const origResume = ctx.resume.bind(ctx);
        window.__b11RestoreInt2 = () => {
          delete ctx.state;
          ctx.resume = origResume;
          ctx.dispatchEvent(new Event('statechange'));
        };
        ctx.resume = () => Promise.resolve();
        Object.defineProperty(ctx, 'state', { configurable: true, get: () => 'interrupted' });
        ctx.dispatchEvent(new Event('statechange'));
      });
      const liveAfterInt = await t.page.evaluate(() => window.__b11Inst.sources.filter((s) => !s.sched));
      t.equal(liveAfterInt.filter((s) => !s.stoppedNow || !s.disconnected).length, 0, 'all sustained steam+win live sources stopped and disconnected on interrupted');

      await t.page.evaluate(() => window.__b11RestoreInt2());
      await t.page.waitForFunction(() => __game.audioState().scheduling === true && __game.audioState().ambience !== null, null, { timeout: 3000 });
      const rec2 = await probe(t);
      t.equal(rec2.audio.music, null, 'disabled music layer stays off after cue interruption recovery');
      t.expect(rec2.audio.ambience !== null, 'permitted ambience layer resumes after cue interruption recovery');
    },
  },
];
