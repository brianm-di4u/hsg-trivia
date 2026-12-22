// WF-7 Wave 3 Batch W3-B04 — W4-S4-03 (absorbs W4-S1-12, W4-S2-17, W4-S3-12, W4-S5-07, W6-S5-03):
// Unified post-verdict answer award timeline: verdict leads at t=0, stamp aligns to visual
// thump contact (~302.5 ms in Full) or short static acknowledgment (240 ms, 0 vibe in Reduced),
// earnings coin, Final Lap bell, streak chime, and achievement banner each have distinct starts,
// held landmarks never restamp, early Continue cancels pending future flourishes without losing
// credit or delaying input, Passport defers waiting achievements, and live-order + busy renders
// stay < 0.95 at full volume with zero clipped samples.
import { soloGame, landOn, phase, waitFor, H1, H2 } from './helpers.mjs';

const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

function clippedCount(b64) {
  const b = Buffer.from(b64, 'base64');
  let clips = 0;
  for (let off = 44; off + 3 < b.length; off += 4) {
    if (Math.abs(b.readInt16LE(off)) >= 32767 || Math.abs(b.readInt16LE(off + 2)) >= 32767) clips++;
  }
  return clips;
}

async function unlockAudio(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 8000, 'audio running');
}

async function installTimelineProbe(page) {
  await page.evaluate(() => {
    if (window.__w3b04Stamp) {
      window.__w3b04Stamp.reset();
      return;
    }
    const probe = {
      thumps: [],
      vibes: [],
      oscs: [],
      reset() {
        this.thumps.length = 0;
        this.vibes.length = 0;
        this.oscs.length = 0;
      },
    };
    document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'thump' && e.target.matches('.qcard.slammed')) {
        probe.thumps.push({ t: performance.now() });
      }
    }, true);
    try {
      navigator.vibrate = (p) => { probe.vibes.push({ p, t: performance.now() }); return true; };
    } catch (e) { /* readonly */ }
    if (!OscillatorNode.prototype.__w3b04StampPatched) {
      OscillatorNode.prototype.__w3b04StampPatched = true;
      const origStart = OscillatorNode.prototype.start;
      const origStop = OscillatorNode.prototype.stop;
      const origDisc = OscillatorNode.prototype.disconnect;
      OscillatorNode.prototype.start = function (when = 0) {
        if (this.context && typeof this.context.startRendering !== 'function') {
          const rec = {
            ctxNow: this.context.currentTime,
            startAt: when || this.context.currentTime,
            stopAt: null,
            freq: this.frequency.value,
            disconnected: false,
            canceledBeforeStart: false,
          };
          this.__w3b04Rec = rec;
          probe.oscs.push(rec);
        }
        return origStart.apply(this, arguments);
      };
      OscillatorNode.prototype.stop = function (when = 0) {
        const rec = this.__w3b04Rec;
        if (rec) {
          const stopAt = when || this.context.currentTime;
          rec.stopAt = stopAt;
          if (stopAt <= rec.startAt + 0.002) rec.canceledBeforeStart = true;
        }
        return origStop.apply(this, arguments);
      };
      OscillatorNode.prototype.disconnect = function () {
        const rec = this.__w3b04Rec;
        if (rec) rec.disconnected = true;
        return origDisc.apply(this, arguments);
      };
    }
    window.__w3b04Stamp = probe;
  });
}

export const tests = [
  {
    name: 'W4-S4-03 w4s4-stamp-impact & w6s5-press: staged verdict -> stamp -> coin -> bell -> streak -> achievement across Full, Reduced, Muted, held repeat, and early Continue + Passport',
    async run(t) {
      const page = t.page;
      await installTimelineProbe(page);
      await unlockAudio(t);

      // ---- 1. Qualifying Final Lap stamp on streak 3 (Full motion) + layout clearance ----
      await soloGame(t, {
        players: [H1, H2],
        target: 4,
        seed: 297,
        settings: { timer: 0, motion: 'full', sound: true, effects: true, music: false, ambience: false, haptics: true, seenCoach: true, passScreen: false },
      });
      await t.game('setState', {
        trail: { players: [{ node: 4, tickets: 5, streak: 2, stamps: ['History', 'Sports', 'People'] }] },
      });
      await landOn(t, 5); // Quapaw Baths (Places & Landmarks) -> 4th stamp = Final Lap + streak 3!
      await phase(t, 'question');
      await page.evaluate(() => { window.__w3b04Stamp.reset(); window.__ansAt = performance.now(); });
      const played0 = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');

      // Immediately after answer(): verdict led at t=0, stamp has NOT fired yet in Full!
      const immediate = await page.evaluate(() => ({
        vibes: window.__w3b04Stamp.vibes.length,
        thumps: window.__w3b04Stamp.thumps.length,
        toastOn: document.querySelector('#toast').classList.contains('on'),
      }));
      t.equal(immediate.vibes, 0, 'Full: stamp haptic waits for visual contact');
      t.equal(immediate.toastOn, false, 'Full: achievement banner waits for answer ceremony beats');

      // Wait for visual thump contact (~302.5 ms)
      await page.waitForFunction(() => window.__w3b04Stamp.thumps.length >= 1, null, { timeout: 3000 });
      await page.waitForTimeout(40);
      const afterThump = await page.evaluate(() => ({
        ansAt: window.__ansAt,
        thumpAt: window.__w3b04Stamp.thumps[0].t,
        vibes: window.__w3b04Stamp.vibes.slice(),
      }));
      // W6-S6-03: stamp haptic aligns with thump on coarse-pointer mobile; non-coarse desktop emits 0 vibrate calls.
      if (t.viewport === 'mobile') {
        t.equal(afterThump.vibes.length, 1, 'Full: exactly one stamp haptic on contact');
        t.expect(Math.abs(afterThump.vibes[0].t - afterThump.thumpAt) <= 20,
          `Full: stamp haptic aligned with thump within 1 frame (${(afterThump.vibes[0].t - afterThump.thumpAt).toFixed(1)} ms)`);
      } else {
        t.equal(afterThump.vibes.length, 0, 'Desktop emits 0 stamp haptic calls (W6-S6-03)');
      }
      t.expect(afterThump.thumpAt - afterThump.ansAt >= 240,
        `Full: contact occurs near 302.5 ms (${(afterThump.thumpAt - afterThump.ansAt).toFixed(1)} ms)`);

      // Verify exact strictly increasing staged offsets: correct (0) < stamp (~0.3025) < coin (0.52) < bell (0.72) < streak (0.96)
      const stFull = await t.state();
      const cuesFull = stFull.audio.log.slice(-Math.min(stFull.audio.played - played0, stFull.audio.log.length));
      const cCorrect = cuesFull.find((c) => c.name === 'correct');
      const cStamp = cuesFull.find((c) => c.name === 'stamp');
      const cCoin = cuesFull.find((c) => c.name === 'coin');
      const cBell = cuesFull.find((c) => c.name === 'bell');
      const cStreak = cuesFull.find((c) => c.name === 'streak');
      t.expect(!!cCorrect && !!cStamp && !!cCoin && !!cBell && !!cStreak,
        'Full qualifying streak-3 emitted correct, stamp, coin, bell, streak: ' + JSON.stringify(cuesFull.map((c) => [c.name, c.at ?? 0])));
      t.expect((cCorrect.at || 0) === 0, 'verdict leads at t=0');
      t.expect(cCoin.at > 0.45 && cBell.at > cCoin.at + 0.15 && cStreak.at > cBell.at + 0.15,
        `distinct non-overlapping post-stamp schedule: coin=${cCoin.at} bell=${cBell.at} streak=${cStreak.at}`);
      t.equal(stFull.trail.lapBell, true, 'Final Lap bell counted once');
      t.equal(stFull.trail.players[0].tickets, 7, 'Quapaw paid +2 tickets once');
      t.equal(stFull.trail.players[0].stamps.length, 4, 'earned 4th stamp once');

      // Layout check: district, +2, check visible; seal & toast clear text and Continue
      const layout = await page.evaluate(() => {
        const card = document.querySelector('.qcard');
        const fb = card.querySelector('.fb');
        const slam = card.querySelector('.slam').getBoundingClientRect();
        const verdict = fb.querySelector('.verdict');
        const cont = document.querySelector('#modal .mfoot button').getBoundingClientRect();
        const texts = [...fb.querySelectorAll('.verdict, .lap, .expl, .src')].map((el) => el.getBoundingClientRect().toJSON());
        return {
          verdictText: verdict.innerText,
          hasCheck: !!card.querySelector('.ans.right .mark'),
          slam: slam.toJSON(),
          cont: cont.toJSON(),
          texts,
        };
      });
      t.expect(layout.verdictText.includes('Quapaw Baths') && layout.verdictText.includes('+2'), 'verdict shows district stamp & +2: ' + layout.verdictText);
      t.equal(layout.hasCheck, true, 'right answer carries non-color check mark');
      t.expect(!hitRect(layout.slam, layout.cont), 'seal clears Continue');
      for (const r of layout.texts) t.expect(!hitRect(layout.slam, r), 'seal clears feedback text');
      await t.shot('w3b04-qualifying-stamp');

      // Wait for deferred achievement banner ("Ink on the Passport") AFTER ceremony beats
      await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 3000 });
      const achTime = await page.evaluate(() => performance.now() - window.__ansAt);
      t.expect(achTime >= 850, `achievement waited past stamp/coin/bell/streak (${achTime.toFixed(0)} ms)`);
      const stAfterAch = await t.state();
      const achCount = stAfterAch.audio.log.slice(-Math.min(stAfterAch.audio.played - played0, stAfterAch.audio.log.length)).filter((c) => c.name === 'achieve').length;
      t.equal(achCount, 1, 'achievement chime sounded once on display');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // ---- 2. Held duplicate landmark: NO .slam, NO stamp cue/haptic, coin at 0.34, streak-5 at 0.56 ----
      await t.game('setState', { trail: { turn: 0, players: [{ node: 4, streak: 4 }] } });
      await landOn(t, 5); // already holds Places & Landmarks
      await phase(t, 'question');
      await page.evaluate(() => { window.__w3b04Stamp.reset(); });
      const playedDup = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForTimeout(360);
      const dupSt = await t.state();
      const dupCues = dupSt.audio.log.slice(-Math.min(dupSt.audio.played - playedDup, dupSt.audio.log.length));
      const dupDom = await page.evaluate(() => ({ slam: document.querySelectorAll('.slam').length, burst: document.querySelectorAll('.ans.burst').length, vibes: window.__w3b04Stamp.vibes.length }));
      t.equal(dupDom.slam, 0, 'held landmark emits no .slam');
      t.equal(dupDom.burst, 1, 'held landmark retains ordinary .ans.burst');
      t.equal(dupDom.vibes, 0, 'held landmark emits zero stamp haptic');
      t.equal(dupCues.filter((c) => c.name === 'stamp').length, 0, 'held landmark emits zero stamp audio');
      const dupCoin = dupCues.find((c) => c.name === 'coin');
      const dupStreak = dupCues.find((c) => c.name === 'streak');
      t.expect(dupCoin && dupCoin.at === 0.34 && dupStreak && dupStreak.n === 5 && dupStreak.at > dupCoin.at + 0.15,
        `held landmark separates coin (${dupCoin?.at}) and streak-5 (${dupStreak?.at})`);
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // ---- 3. Reduced motion: static seal, zero vibe, post-verdict stamp at 0.24 < coin 0.44 < bell 0.62 < streak 0.86 ----
      await soloGame(t, {
        players: [H1, H2],
        target: 4,
        seed: 297,
        settings: { timer: 0, motion: 'reduced', sound: true, effects: true, music: false, ambience: false, haptics: true, seenCoach: true, passScreen: false },
      });
      await t.game('setState', {
        trail: { players: [{ node: 4, tickets: 5, streak: 4, stamps: ['History', 'Sports', 'People'] }] },
      });
      await landOn(t, 5);
      await phase(t, 'question');
      await page.evaluate(() => { window.__w3b04Stamp.reset(); });
      const playedRed = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const redSt = await t.state();
      const redCues = redSt.audio.log.slice(-Math.min(redSt.audio.played - playedRed, redSt.audio.log.length));
      const rStamp = redCues.find((c) => c.name === 'stamp');
      const rCoin = redCues.find((c) => c.name === 'coin');
      const rBell = redCues.find((c) => c.name === 'bell');
      const rStreak = redCues.find((c) => c.name === 'streak');
      t.expect(rStamp && rStamp.at === 0.24, `Reduced: stamp acknowledges after verdict at 0.24s (got ${rStamp?.at})`);
      t.expect(rCoin && rCoin.at > rStamp.at + 0.15 && rBell && rBell.at > rCoin.at + 0.15 && rStreak && rStreak.at > rBell.at + 0.15,
        `Reduced: strictly separated beats stamp=${rStamp?.at} coin=${rCoin?.at} bell=${rBell?.at} streak=${rStreak?.at}`);
      t.equal(await page.evaluate(() => window.__w3b04Stamp.vibes.length), 0, 'Reduced: zero vibration');
      t.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.slam .stampimg')).animationName), 'none', 'Reduced: static seal');

      // ---- 4. Early Continue immediately cancels unstarted future flourishes & Passport defers waiting achievement ----
      await page.evaluate(() => { localStorage.clear(); });
      await page.reload();
      await page.waitForFunction(() => !!window.__game);
      await installTimelineProbe(page);
      await unlockAudio(t);
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 297,
        settings: { timer: 0, motion: 'full', sound: true, effects: true, music: false, ambience: false, haptics: true, seenCoach: true },
      });
      await t.game('setState', { trail: { players: [{ node: 4, tickets: 5, streak: 2 }] } });
      await landOn(t, 5); // first stamp -> queues 'first-stamp' achievement with delay!
      await phase(t, 'question');
      await page.evaluate(() => { window.__w3b04Stamp.reset(); });
      const playedEarly = (await t.state()).audio.played;
      const earlyResult = await page.evaluate(() => {
        window.__game.act('answer', 'correct');
        const beforeCount = window.__w3b04Stamp.oscs.length;
        window.__game.act('continue'); // immediate Continue!
        const st = window.__game.getState();
        const futureOscs = window.__w3b04Stamp.oscs.slice(0, beforeCount).filter((o) => o.startAt > o.ctxNow + 0.05);
        return {
          phase: st.trail.phase,
          tickets: st.trail.players[0].tickets,
          stamps: st.trail.players[0].stamps,
          futureCount: futureOscs.length,
          allCanceled: futureOscs.every((o) => o.canceledBeforeStart && o.disconnected),
          toastOn: document.querySelector('#toast').classList.contains('on'),
        };
      });
      t.equal(earlyResult.phase, 'roll', 'early Continue is immediate');
      t.equal(earlyResult.tickets, 7, 'early Continue preserves +2 tickets once');
      t.equal(earlyResult.stamps, ['Places & Landmarks'], 'early Continue preserves stamp once');
      t.expect(earlyResult.futureCount >= 4 && earlyResult.allCanceled,
        `early Continue canceled all ${earlyResult.futureCount} unstarted future coin/streak oscillators`);
      t.equal(earlyResult.toastOn, false, 'achievement has not flashed prematurely during immediate Continue');

      // Open Passport while achievement waits -> stays hidden & silent until Passport closes!
      await t.game('act', 'ui', 'passport');
      await page.waitForTimeout(1050); // past readyAt delay (~960 ms)
      const whilePassport = await page.evaluate(() => ({
        toastOn: document.querySelector('#toast').classList.contains('on'),
        vibes: window.__w3b04Stamp.vibes.length,
        achLogs: window.__game.getState().audio.log.filter((c) => c.name === 'achieve').length,
      }));
      const earlySt = await t.state();
      const earlyNewCues = earlySt.audio.log.slice(-Math.min(earlySt.audio.played - playedEarly, earlySt.audio.log.length));
      t.equal(whilePassport.toastOn, false, 'achievement stays deferred while Passport is open');
      t.equal(whilePassport.vibes, 0, 'early Continue canceled late stamp vibration');
      t.equal(earlyNewCues.filter((c) => c.name === 'stamp').length, 0, 'early Continue canceled late Full-motion stamp cue');
      t.equal(earlyNewCues.filter((c) => c.name === 'achieve').length, 0, 'achieve chime deferred while Passport is open');

      // Close Passport -> waiting achievement appears ONCE with ONE chime!
      await t.game('act', 'ui', 'close-modal');
      await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 3000 });
      const afterCloseSt = await t.state();
      const afterCloseCues = afterCloseSt.audio.log.slice(-Math.min(afterCloseSt.audio.played - playedEarly, afterCloseSt.audio.log.length));
      t.equal(afterCloseCues.filter((c) => c.name === 'achieve').length, 1, 'deferred achievement chimes once after Passport closes');

      // ---- 5. Muted run: zero audio cues, identical visible receipt & credit ----
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 297,
        settings: { timer: 0, motion: 'full', sound: false, seenCoach: true },
      });
      await landOn(t, 5);
      await phase(t, 'question');
      const playedMute = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForTimeout(380);
      const muteSt = await t.state();
      t.equal(muteSt.audio.played, playedMute, 'muted answer plays zero audio cues');
      t.equal(muteSt.trail.players[0].stamps, ['Places & Landmarks'], 'muted answer keeps stamp credit');
      t.equal(muteSt.trail.players[0].tickets, 5, 'muted answer keeps +2 ticket credit');
      t.equal(await page.locator('.qcard.slammed .slam').count(), 1, 'muted answer keeps visible seal receipt');
    },
  },
  {
    name: 'W4-S4-03 offline live-order (live-stamp, live-stamp-reduced) and stress (busy, final-lap) renders stay < 0.95 with 0 clipped samples at default and full volume',
    viewports: ['desktop'],
    async run(t) {
      for (const key of ['live-stamp', 'live-stamp-reduced', 'busy', 'final-lap']) {
        for (const vol of [0.7, 1.0]) {
          const r = await t.game('audioRender', key, 9, true, vol);
          const clips = clippedCount(r.wav);
          t.log(`${key} vol=${vol}: peak=${r.peak} rms=${r.rms} clips=${clips}`);
          t.expect(r.peak > 0.15 && r.peak < 0.95, `${key} vol=${vol}: peak ${r.peak} < 0.95`);
          t.equal(clips, 0, `${key} vol=${vol}: zero clipped samples`);
          if (key === 'live-stamp') {
            t.equal(r.built.timeline, { correct: 5, stamp: 5.3025, coin: 5.52, bell: 5.72, streak: 5.96 }, 'live-stamp matches staged Full timeline');
          }
          if (key === 'live-stamp-reduced') {
            t.equal(r.built.timeline, { correct: 5, stamp: 5.24, coin: 5.44, bell: 5.62, streak: 5.86 }, 'live-stamp-reduced matches staged Reduced timeline');
          }
        }
      }
    },
  },
];
