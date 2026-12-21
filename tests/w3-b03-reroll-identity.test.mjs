// WF-7 Wave 3 Batch W3-B03 — W4-P-N02 (absorbs W4-S2-08, W5-S4-03, W6-S5-05):
// A replacement roll must retire any stale miss nudge and superseded gauge audio,
// give every accepted roll its own needle identity (including equal faces and trip boundaries),
// preserve mid-swing needle continuity across selection/focus updates, align needle duration
// to (n + 2) * 80 ms, keep Full 250/150 ms ring staging and Reduced static receipts.
import { H1, H2, waitFor, phase, soloGame } from './helpers.mjs';

const CAPTURE_DIR = process.env.W3_B03_CAPTURE_DIR || '';

async function maybeShot(t, name) {
  if (!CAPTURE_DIR) return;
  await t.page.screenshot({ path: `${CAPTURE_DIR}/${name}-${t.viewport}.png` });
}

// Install observers before play: CSS needle animationstarts/ends, vibrate calls,
// and live AudioContext OscillatorNode start/stop/disconnect traces.
async function installProbes(page) {
  await page.evaluate(() => {
    if (window.__w3b03) {
      window.__w3b03.reset();
      return;
    }
    const probe = {
      animStarts: [],
      animEnds: [],
      vibrations: [],
      oscs: [],
      reset() {
        this.animStarts.length = 0;
        this.animEnds.length = 0;
        this.vibrations.length = 0;
        this.oscs.length = 0;
      },
    };
    document.addEventListener('animationstart', (e) => {
      if (e.animationName !== 'needle') return;
      const svg = e.target?.closest?.('svg.gauge');
      probe.animStarts.push({
        t: performance.now(),
        rollKey: svg?.dataset.rollKey || null,
        roll: svg?.dataset.roll ? Number(svg.dataset.roll) : null,
        dur: svg ? getComputedStyle(svg).getPropertyValue('--dur').trim() : '',
      });
    }, true);
    document.addEventListener('animationend', (e) => {
      if (e.animationName !== 'needle') return;
      const svg = e.target?.closest?.('svg.gauge');
      probe.animEnds.push({
        t: performance.now(),
        rollKey: svg?.dataset.rollKey || null,
      });
    }, true);
    try {
      navigator.vibrate = (pattern) => {
        probe.vibrations.push({ t: performance.now(), pattern });
        return true;
      };
    } catch (e) { /* readonly in some environments */ }
    if (!OscillatorNode.prototype.__w3b03Patched) {
      OscillatorNode.prototype.__w3b03Patched = true;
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
            type: this.type,
            disconnected: false,
            canceledBeforeStart: false,
          };
          this.__w3b03Rec = rec;
          probe.oscs.push(rec);
        }
        return origStart.apply(this, arguments);
      };
      OscillatorNode.prototype.stop = function (when = 0) {
        const rec = this.__w3b03Rec;
        if (rec) {
          const stopAt = when || this.context.currentTime;
          rec.stopAt = stopAt;
          if (stopAt <= rec.startAt + 0.002) rec.canceledBeforeStart = true;
        }
        return origStop.apply(this, arguments);
      };
      OscillatorNode.prototype.disconnect = function () {
        const rec = this.__w3b03Rec;
        if (rec) rec.disconnected = true;
        return origDisc.apply(this, arguments);
      };
    }
    window.__w3b03 = probe;
  });
}

async function unlockAudioGesture(t) {
  await t.page.mouse.click(5, 5);
  await waitFor(t, (s) => s.audio.state === 'running', 10000, 'audio context running');
}

async function findMissedBoardSpot(t, dests) {
  const box = await t.page.locator('#board').boundingBox();
  const s = await t.state();
  const at = async (id) => t.game('act', 'screenOf', id);
  const inBoard = ([x, y]) => x > box.x + 28 && x < box.x + box.width - 28 && y > box.y + 28 && y < box.y + box.height - 28;
  const destPts = await Promise.all(dests.map(at));
  for (let id = 0; id < s.board.nodes; id++) {
    if (dests.includes(id)) continue;
    const p = await at(id);
    if (!inBoard(p)) continue;
    if (destPts.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 72)) return { id, p };
  }
  return null;
}

async function nextPaint(t) {
  const before = (await t.state()).ui.draws;
  return waitFor(t, (x) => x.ui.draws > before, 4000, 'next painted board frame');
}

export const tests = [
  // ---------------- Check 1: w4p-reroll-nudge ----------------
  {
    name: 'W4-P-N02 w4p-reroll-nudge: paid reroll with seed 56 (1->3) retires stale miss nudge on first frame in Full and Reduced, preserves 0.25/0.15s ring staging, and scopes Warp/traveler nudges',
    async run(t) {
      for (const motion of ['full', 'reduced']) {
        await soloGame(t, { seed: 56, settings: { seenCoach: true, motion, sound: false } });
        await installProbes(t.page);
        let s = await t.state();
        t.equal(s.ui.rng, 56, `${motion}: rng starts at 56 before roll`);
        t.equal(s.trail.players[0].tickets, 3, `${motion}: opening has 3 tickets`);
        t.equal(s.ui.reduced, motion === 'reduced', `${motion}: resolved motion preference`);

        // Roll 1 (first draw from seed 56 = 1).
        await t.page.locator('#panel [data-act="roll"]').click();
        s = await phase(t, 'choose');
        t.equal(s.trail.roll, 1, `${motion}: seed 56 first roll is 1`);
        const roll1Dests = s.trail.dests.slice();
        if (s.ui.camera === 'follow') {
          await t.page.locator('#btn-zoom').click();
          await waitFor(t, (x) => x.ui.camera === 'fit', 3000, 'whole map');
        }
        await waitFor(t, (x) => x.ui.rings === 1, 4000, `${motion}: roll 1 rings settled`);

        // Miss all offered targets and verify a valid roll-1 nudge.
        const miss1 = await findMissedBoardSpot(t, roll1Dests);
        t.expect(!!miss1, `${motion}: found missed spot for roll 1`);
        await t.page.mouse.click(miss1.p[0], miss1.p[1]);
        s = await waitFor(t, (x) => x.ui.nudge !== null, 3000, `${motion}: roll 1 miss nudge`);
        const oldNudge = s.ui.nudge;
        t.expect(roll1Dests.includes(oldNudge), `${motion}: initial nudge ${oldNudge} belongs to roll 1 [${roll1Dests}]`);
        if (motion === 'full') await maybeShot(t, 'w3b03-nudge-before');
        if (motion === 'reduced') await maybeShot(t, 'w3b03-nudge-before-reduced');

        // Reroll while the nudge is still visible (< 0.8 s) and inspect the very first refreshed frame!
        const snap = await t.page.evaluate(() => {
          const btn = document.querySelector('#panel [data-act="reroll"]');
          const drawsBefore = window.__game.getState().ui.draws;
          btn.click();
          const immediate = window.__game.getState();
          return new Promise((resolve) => {
            const poll = () => {
              const cur = window.__game.getState();
              if (cur.ui.draws > drawsBefore && cur.ui.ringFirst !== null) {
                resolve({ immediate, firstFrame: cur });
              } else {
                requestAnimationFrame(poll);
              }
            };
            requestAnimationFrame(poll);
          });
        });

        t.equal(snap.immediate.trail.roll, 3, `${motion}: seed 56 reroll draw is 3`);
        t.equal(snap.immediate.trail.rerolled, true, `${motion}: rerolled flag set`);
        t.equal(snap.immediate.trail.players[0].tickets, 2, `${motion}: exactly 1 ticket spent (3->2)`);
        t.equal(snap.immediate.ui.nudge, null, `${motion}: old nudge cleared synchronously on reroll`);
        t.equal(snap.firstFrame.ui.nudge, null, `${motion}: old nudge absent on first refreshed frame`);
        const roll3Dests = snap.firstFrame.trail.dests.slice();
        t.expect(!roll3Dests.includes(oldNudge), `${motion}: roll 1 and roll 3 lists are disjoint (old ${oldNudge} not in [${roll3Dests}])`);

        if (motion === 'full') {
          t.equal(snap.firstFrame.ui.ringFirst, 0, 'Full: reroll keeps 0.25 s ring delay (ringFirst === 0)');
          const curve = await t.page.evaluate(() => [0, 0.2, 0.25, 0.325, 0.4].map((age) => window.__game.destAlpha(age)));
          t.equal(curve[0], 0, 'Full: alpha 0 at 0s');
          t.equal(curve[1], 0, 'Full: alpha 0 at 0.2s');
          t.equal(curve[2], 0, 'Full: alpha 0 at 0.25s');
          t.expect(Math.abs(curve[3] - 0.5) < 1e-9, 'Full: alpha 0.5 at 0.325s');
          t.equal(curve[4], 1, 'Full: alpha 1 at 0.4s');
          await maybeShot(t, 'w3b03-reroll-first-frame');
          await waitFor(t, (x) => x.ui.rings === 1, 4000, 'Full: roll 3 rings settled');
          await maybeShot(t, 'w3b03-reroll-settled');
        } else {
          t.equal(snap.firstFrame.ui.ringFirst, 1, 'Reduced: reroll shows still rings immediately (ringFirst === 1)');
          t.equal(snap.firstFrame.ui.rings, 1, 'Reduced: rings fully visible at first frame');
          await maybeShot(t, 'w3b03-reroll-reduced');
        }

        // Repeat a true miss on the new roll-3 list: every suggested stop belongs to roll 3.
        const miss2 = await findMissedBoardSpot(t, roll3Dests);
        t.expect(!!miss2, `${motion}: found missed spot for roll 3`);
        await t.page.mouse.click(miss2.p[0], miss2.p[1]);
        s = await waitFor(t, (x) => x.ui.nudge !== null, 3000, `${motion}: roll 3 miss nudge`);
        t.expect(roll3Dests.includes(s.ui.nudge), `${motion}: new nudge ${s.ui.nudge} belongs to current roll 3 [${roll3Dests}]`);

        // List remains immediately usable.
        await t.page.locator('#panel .dest').first().click();
        await t.game('act', 'finishAnim');
        s = await waitFor(t, (x) => x.trail.phase !== 'choose' && x.trail.phase !== 'moving', 4000, `${motion}: chosen destination resolved`);
        t.equal(s.trail.players[0].node, roll3Dests[0], `${motion}: moved to chosen roll-3 destination`);
        t.equal(s.ui.nudge, null, `${motion}: nudge cleared when leaving choose`);
      }

      // Also verify Warp-option replacement and traveler change cancel an active miss nudge.
      await soloGame(t, { seed: 56, players: [H1, H2], settings: { seenCoach: true, motion: 'full', sound: false } });
      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: [5, 11] } } });
      let s = await waitFor(t, (x) => x.trail.phase === 'warp', 3000, 'warp phase');
      if (s.ui.camera === 'follow') { await t.page.locator('#btn-zoom').click(); await waitFor(t, (x) => x.ui.camera === 'fit', 3000, 'fit'); }
      const missW = await findMissedBoardSpot(t, [5, 11]);
      t.expect(!!missW, 'found missed spot during warp');
      await t.page.mouse.click(missW.p[0], missW.p[1]);
      s = await waitFor(t, (x) => x.ui.nudge !== null, 3000, 'warp miss nudge');
      t.expect([5, 11].includes(s.ui.nudge), 'warp nudge belongs to [5, 11]');
      // Replace Warp options -> stale nudge must clear on the next frame.
      await t.game('setState', { trail: { phase: 'warp', pending: { kind: 'warp', options: [25, 32] } } });
      s = await nextPaint(t);
      t.equal(s.ui.nudge, null, 'replaced Warp options immediately cancel stale nudge');

      // Traveler change during choose cancels an active miss nudge.
      await soloGame(t, { seed: 56, players: [H1, H2], settings: { seenCoach: true, motion: 'full', sound: false } });
      await t.game('act', 'roll', 1);
      s = await phase(t, 'choose');
      if (s.ui.camera === 'follow') { await t.page.locator('#btn-zoom').click(); await waitFor(t, (x) => x.ui.camera === 'fit', 3000, 'fit'); }
      const missT = await findMissedBoardSpot(t, s.trail.dests);
      await t.page.mouse.click(missT.p[0], missT.p[1]);
      s = await waitFor(t, (x) => x.ui.nudge !== null, 3000, 'turn 0 nudge');
      await t.game('setState', { trail: { turn: 1 } });
      s = await nextPaint(t);
      t.equal(s.ui.nudge, null, 'changed traveler immediately cancels stale nudge');
    },
  },

  // ---------------- Check 2: w4s2-equal-reroll ----------------
  {
    name: 'W4-P-N02 w4s2-equal-reroll: equal-face reroll (1->1) gets one fresh spin in Full, static receipt in Reduced, zero extra spins on focus/Passport, and resets across trips',
    async run(t) {
      await unlockAudioGesture(t);
      for (const cfg of [
        { label: 'Full-unmuted', motion: 'full', sound: true },
        { label: 'Full-muted', motion: 'full', sound: false },
        { label: 'Reduced-unmuted', motion: 'reduced', sound: true },
      ]) {
        await soloGame(t, { seed: 7, settings: { seenCoach: true, motion: cfg.motion, sound: cfg.sound, effects: true } });
        await installProbes(t.page);
        const gaugeLogBefore = (await t.state()).audio.log.filter((x) => x.name === 'gauge').length;

        // First roll (seed 7 -> 1).
        await t.page.locator('#panel [data-act="roll"]').click();
        let s = await phase(t, 'choose');
        t.equal(s.trail.roll, 1, `${cfg.label}: first roll is 1`);
        const firstRollKey = await t.page.locator('#panel svg.gauge').getAttribute('data-roll-key');
        if (cfg.motion === 'full') {
          await t.page.waitForFunction(() => window.__w3b03.animStarts.length >= 1, null, { timeout: 2500 });
          await t.page.waitForFunction(() => window.__w3b03.animEnds.length >= 1, null, { timeout: 2500 });
        } else {
          await nextPaint(t);
        }

        // Paid reroll (seed 7 second draw -> 1 again!).
        await t.page.locator('#panel [data-act="reroll"]').click();
        s = await phase(t, 'choose');
        t.equal(s.trail.roll, 1, `${cfg.label}: equal-face reroll is 1`);
        t.equal(s.trail.rerolled, true, `${cfg.label}: rerolled is true`);
        t.equal(s.trail.players[0].tickets, 2, `${cfg.label}: exactly 1 ticket debit`);
        t.equal(s.trail.phase, 'choose', `${cfg.label}: no forced move`);
        const secondRollKey = await t.page.locator('#panel svg.gauge').getAttribute('data-roll-key');
        t.expect(secondRollKey && secondRollKey !== firstRollKey, `${cfg.label}: distinct rollKey (${firstRollKey} -> ${secondRollKey})`);
        const statusText = await t.page.locator('#panel .status.rolled').textContent();
        t.expect(/re-rolled/i.test(statusText), `${cfg.label}: static refreshed receipt names re-rolled ("${statusText.trim()}")`);

        if (cfg.motion === 'full') {
          await t.page.waitForFunction(() => window.__w3b03.animStarts.length >= 2, null, { timeout: 2500 });
          await t.page.waitForFunction(() => window.__w3b03.animEnds.length >= 2, null, { timeout: 2500 });
        } else {
          await nextPaint(t);
        }

        const beforeNav = await t.page.evaluate(() => ({
          starts: window.__w3b03.animStarts.length,
          vibes: window.__w3b03.vibrations.length,
        }));
        t.equal(beforeNav.starts, cfg.motion === 'full' ? 2 : 0, `${cfg.label}: exact spin starts (${cfg.motion === 'full' ? 2 : 0})`);
        t.equal(beforeNav.vibes, 0, `${cfg.label}: zero roll vibration`);

        // Navigate alternatives and inspect Passport -> ZERO extra spins, ZERO extra debits, ZERO extra gauge audio.
        await t.page.keyboard.press('ArrowRight');
        await nextPaint(t);
        await t.page.keyboard.press('ArrowLeft');
        await nextPaint(t);
        await t.page.locator('#panel [data-act="passport"]').click();
        await waitFor(t, (x) => x.ui.modal === 'passport', 3000, `${cfg.label}: passport open`);
        await t.page.locator('#modal [data-act="close-modal"]').click();
        await waitFor(t, (x) => x.ui.modal === null, 3000, `${cfg.label}: passport closed`);
        await nextPaint(t);

        const afterNav = await t.page.evaluate(() => ({
          starts: window.__w3b03.animStarts.length,
          vibes: window.__w3b03.vibrations.length,
          hasSpin: document.querySelector('#panel svg.gauge')?.classList.contains('spin') || false,
        }));
        t.equal(afterNav.starts, beforeNav.starts, `${cfg.label}: no extra spin on focus change or Passport`);
        t.equal(afterNav.hasSpin, false, `${cfg.label}: settled gauge has no dangling .spin class`);
        t.equal(afterNav.vibes, 0, `${cfg.label}: still zero roll vibration`);
        s = await t.state();
        t.equal(s.trail.players[0].tickets, 2, `${cfg.label}: still 1 debit`);
        const gaugeLogDelta = s.audio.log.filter((x) => x.name === 'gauge').length - gaugeLogBefore;
        t.equal(gaugeLogDelta, cfg.sound ? 2 : 0, `${cfg.label}: exact gauge cue count (${cfg.sound ? 2 : 0})`);

        // Immediate selection works.
        const targetDest = s.trail.dests[0];
        await t.page.locator('#panel .dest').first().click();
        await t.game('act', 'finishAnim');
        s = await waitFor(t, (x) => x.trail.phase !== 'choose' && x.trail.phase !== 'moving', 4000, `${cfg.label}: immediate selection commits`);
        t.equal(s.trail.players[0].node, targetDest, `${cfg.label}: landed on chosen stop`);
      }

      // Trip replacement resets gauge identity even when the next trip also opens with roll 1.
      await soloGame(t, { seed: 7, settings: { seenCoach: true, motion: 'full', sound: false } });
      await installProbes(t.page);
      await t.page.locator('#panel [data-act="roll"]').click();
      await phase(t, 'choose');
      await t.page.waitForFunction(() => window.__w3b03.animStarts.length === 1, null, { timeout: 2500 });
      await soloGame(t, { seed: 7, settings: { seenCoach: true, motion: 'full', sound: false } });
      await t.page.locator('#panel [data-act="roll"]').click();
      await phase(t, 'choose');
      await t.page.waitForFunction(() => window.__w3b03.animStarts.length === 2, null, { timeout: 2500 });
      const startsAfterNewTrip = await t.page.evaluate(() => window.__w3b03.animStarts.length);
      t.equal(startsAfterNewTrip, 2, 'new trip opening with identical face 1 triggers a fresh spin');
    },
  },

  // ---------------- Check 3: w5s4-same-face ----------------
  {
    name: 'W4-P-N02 w5s4-same-face: persistent needle survives selection mid-swing without restart or truncation, reroll 6->1 and 1->1 acknowledge on next paint and allow prompt choose',
    async run(t) {
      await unlockAudioGesture(t);
      for (const motion of ['full', 'reduced']) {
        for (const [label, seed, firstFace, secondFace] of [
          ['6->1', 44, 6, 1],
          ['1->1', 7, 1, 1],
        ]) {
          await soloGame(t, { seed, settings: { seenCoach: true, motion, sound: true, effects: true } });
          await installProbes(t.page);

          // Roll and measure next-drawable-frame acknowledgment.
          const ack = await t.page.evaluate(() => {
            const t0 = performance.now();
            document.querySelector('#panel [data-act="roll"]').click();
            const syncRoll = document.querySelector('#panel .die')?.textContent;
            const syncDests = document.querySelectorAll('#panel .dest').length;
            return new Promise((resolve) => {
              requestAnimationFrame((rafTs) => {
                const svg = document.querySelector('#panel svg.gauge');
                const needle = svg?.querySelector('.g-needle');
                const anims = needle ? needle.getAnimations() : [];
                window.__w3b03_liveGauge = svg;
                resolve({
                  syncRoll,
                  syncDests,
                  paintDeltaMs: performance.now() - t0,
                  rafTs,
                  dur: svg ? getComputedStyle(svg).getPropertyValue('--dur').trim() : '',
                  animCount: anims.length,
                  playState: anims[0]?.playState || null,
                });
              });
            });
          });
          t.equal(Number(ack.syncRoll), firstFace, `${motion} ${label}: face ${firstFace} acknowledged immediately`);
          t.expect(ack.syncDests > 0, `${motion} ${label}: destination list rendered immediately`);
          t.equal(ack.dur, `${(firstFace + 2) * 80}ms`, `${motion} ${label}: needle duration matches (${firstFace}+2)*80ms`);
          if (motion === 'full') {
            t.equal(ack.animCount, 1, `${motion} ${label}: one running needle animation on first paint`);
            t.equal(ack.playState, 'running', `${motion} ${label}: needle running mid-travel`);
          } else {
            t.equal(ack.animCount, 0, `${motion} ${label}: zero needle animation in Reduced`);
          }

          // Change selection WHILE the needle is mid-travel! Must neither restart nor truncate!
          const midCheck = await t.page.evaluate(() => {
            const startsBefore = window.__w3b03.animStarts.length;
            const endsBefore = window.__w3b03.animEnds.length;
            const svgBefore = window.__w3b03_liveGauge;
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
            const svgAfter = document.querySelector('#panel svg.gauge');
            const needle = svgAfter?.querySelector('.g-needle');
            const anims = needle ? needle.getAnimations() : [];
            return {
              sameNode: svgAfter === svgBefore,
              startsBefore,
              startsAfter: window.__w3b03.animStarts.length,
              endsBefore,
              endsAfter: window.__w3b03.animEnds.length,
              sel: window.__game.getState().trail.sel,
              playState: anims[0]?.playState || null,
            };
          });
          t.equal(midCheck.sameNode, true, `${motion} ${label}: gauge SVG element preserved across ArrowRight selection`);
          t.equal(midCheck.startsAfter, midCheck.startsBefore, `${motion} ${label}: selection did not restart needle`);
          if (motion === 'full' && firstFace === 6) {
            t.equal(midCheck.endsAfter, midCheck.endsBefore, `${motion} ${label}: selection did not truncate 640ms needle`);
            t.equal(midCheck.playState, 'running', `${motion} ${label}: needle still running after ArrowRight`);
          }

          // Reroll via pointer click -> new identity, 1 fee, immediate acknowledgment, then choose promptly!
          const rerollCheck = await t.page.evaluate(() => {
            const svgBefore = document.querySelector('#panel svg.gauge');
            const t0 = performance.now();
            document.querySelector('#panel [data-act="reroll"]').click();
            const svgAfter = document.querySelector('#panel svg.gauge');
            return new Promise((resolve) => {
              requestAnimationFrame(() => {
                const needle = svgAfter?.querySelector('.g-needle');
                const st = window.__game.getState();
                resolve({
                  replacedNode: svgAfter !== svgBefore,
                  paintMs: performance.now() - t0,
                  roll: st.trail.roll,
                  tickets: st.trail.players[0].tickets,
                  dur: svgAfter ? getComputedStyle(svgAfter).getPropertyValue('--dur').trim() : '',
                  transform: needle ? getComputedStyle(needle).transform : '',
                  animCount: needle ? needle.getAnimations().length : 0,
                  ringFirst: st.ui.ringFirst,
                  dests: st.trail.dests,
                  vibes: window.__w3b03.vibrations.length,
                });
              });
            });
          });
          t.equal(rerollCheck.replacedNode, true, `${motion} ${label}: reroll mounts fresh gauge element`);
          t.equal(rerollCheck.roll, secondFace, `${motion} ${label}: reroll face is ${secondFace}`);
          t.equal(rerollCheck.tickets, 2, `${motion} ${label}: one fee deducted`);
          t.equal(rerollCheck.dur, `${(secondFace + 2) * 80}ms`, `${motion} ${label}: replacement needle dur is ${(secondFace + 2) * 80}ms`);
          t.equal(rerollCheck.vibes, 0, `${motion} ${label}: zero roll vibration`);
          if (motion === 'full') {
            t.equal(rerollCheck.animCount, 1, `${motion} ${label}: replacement roll owns 1 running swing`);
          } else {
            t.equal(rerollCheck.animCount, 0, `${motion} ${label}: Reduced has 0 animations`);
            t.expect(rerollCheck.transform && rerollCheck.transform !== 'none', `${motion} ${label}: Reduced shows static rotated needle (${rerollCheck.transform})`);
          }

          // Prompt immediate choice right after reroll (no forced wait even while rings are still delayed in Full!).
          const firstDest = rerollCheck.dests[0];
          await t.page.locator('#panel .dest').first().click();
          await t.game('act', 'finishAnim');
          const afterChoose = await waitFor(t, (x) => x.trail.phase !== 'choose' && x.trail.phase !== 'moving', 4000, `${motion} ${label}: prompt choose committed`);
          t.equal(afterChoose.trail.players[0].node, firstDest, `${motion} ${label}: prompt destination committed immediately`);
        }
      }
    },
  },

  // ---------------- Check 4: w6s5-reroll (Audio supersession + timing + nudge + focus) ----------------
  {
    name: 'W4-P-N02 w6s5-reroll: pointer reroll during 6->1 and 1->1 cancels obsolete future audio & nudge, emits three 80ms ticks settling at 240ms, rejects second reroll, no repeat on focus',
    async run(t) {
      await unlockAudioGesture(t);
      for (const motion of ['full', 'reduced']) {
        for (const [label, seed, firstFace] of [
          ['6->1', 44, 6],
          ['1->1', 7, 1],
        ]) {
          await soloGame(t, { seed, settings: { seenCoach: true, motion, sound: true, effects: true, music: false, ambience: false } });
          await installProbes(t.page);
          // Switch to Whole map before roll so miss tap is guaranteed clean.
          let s = await t.state();
          if (s.ui.camera === 'follow') {
            await t.page.locator('#btn-zoom').click();
            await waitFor(t, (x) => x.ui.camera === 'fit', 3000, 'whole map');
          }
          // Wait past 80ms gap before starting test sequence so roll 1 always sounds cleanly.
          await t.page.waitForTimeout(100);
          const logBefore = (await t.state()).audio.log.filter((x) => x.name === 'gauge').length;
          await t.page.evaluate(() => window.__w3b03.reset());

          // First roll (6 or 1).
          await t.page.locator('#panel [data-act="roll"]').click();
          s = await phase(t, 'choose');
          t.equal(s.trail.roll, firstFace, `${motion} ${label}: first roll is ${firstFace}`);

          // Snapshot roll-1 oscillators before reroll.
          const oscsAfterFirst = await t.page.evaluate(() => window.__w3b03.oscs.length);
          const expectedFirstOscs = (firstFace + 2) + 3; // (n+2) ticks + pair(2) settle triangle + 1 bell partial
          t.equal(oscsAfterFirst, expectedFirstOscs, `${motion} ${label}: roll ${firstFace} scheduled ${expectedFirstOscs} oscillators`);

          // Miss a stop on the board immediately (while first sequence is still active for 6->1!).
          const miss = await findMissedBoardSpot(t, s.trail.dests);
          t.expect(!!miss, `${motion} ${label}: found miss spot`);
          await t.page.mouse.click(miss.p[0], miss.p[1]);
          s = await waitFor(t, (x) => x.ui.nudge !== null, 3000, `${motion} ${label}: miss nudge active`);

          // Buy pointer reroll DURING the first sequence (within 80ms gap for fast clicks, or mid-sequence for 6->1!),
          // then immediately attempt a second reroll.
          const result = await t.page.evaluate(() => {
            const firstCount = window.__w3b03.oscs.length;
            document.querySelector('#panel [data-act="reroll"]').click();
            const secondAttempt = window.__game.act('reroll');
            const st = window.__game.getState();
            const firstOscs = window.__w3b03.oscs.slice(0, firstCount);
            const secondOscs = window.__w3b03.oscs.slice(firstCount);
            return {
              secondAttempt,
              roll: st.trail.roll,
              tickets: st.trail.players[0].tickets,
              nudge: st.ui.nudge,
              firstOscs,
              secondOscs,
              gaugeLogs: st.audio.log.filter((x) => x.name === 'gauge'),
            };
          });

          t.equal(result.roll, 1, `${motion} ${label}: replacement face is 1`);
          t.equal(result.tickets, 2, `${motion} ${label}: single fare charged`);
          t.equal(result.secondAttempt, false, `${motion} ${label}: second reroll rejected`);
          t.equal(result.nudge, null, `${motion} ${label}: old nudge cleared immediately`);
          t.equal(result.gaugeLogs.length - logBefore, 2, `${motion} ${label}: both rolls logged gauge cue (replacement not throttled by 80ms gap)`);
          t.equal(result.gaugeLogs[result.gaugeLogs.length - 1].n, 1, `${motion} ${label}: last gauge log carries n=1`);

          // Verify ALL unstarted future oscillators from roll 1 (especially 6's 0.64 s settle!) were canceled!
          if (firstFace === 6) {
            const rerollCtxTime = result.secondOscs.find((o) => o.type === 'triangle')?.ctxNow ?? 0;
            const unstartedOld = result.firstOscs.filter((o) => o.startAt > rerollCtxTime + 0.002);
            t.expect(unstartedOld.length >= 3, `${motion} ${label}: roll 6 had future scheduled notes (${unstartedOld.length})`);
            t.expect(
              unstartedOld.every((o) => o.canceledBeforeStart && o.disconnected),
              `${motion} ${label}: every future roll-6 note (including 640ms settle) was stopped and disconnected`
            );
          }

          // Verify replacement 1 gives 3 ticks at 80ms spacing (0, 80, 160ms) and settles at 240ms!
          // Note: reroll also fires sfx('debit') (2 triangle oscs) right before sfx('gauge', { n: 1 }) (3 tick oscs + 3 settle oscs = 6 oscs).
          const gaugeOscs = result.secondOscs.slice(-6);
          t.equal(gaugeOscs.length, 6, `${motion} ${label}: replacement 1 scheduled 3 ticks + 3 settle oscillators`);
          const tBase = gaugeOscs[0].startAt;
          const relTimes = gaugeOscs.map((o) => Math.round((o.startAt - tBase) * 1000));
          t.equal(relTimes[0], 0, `${motion} ${label}: tick 1 at 0ms`);
          t.equal(relTimes[1], 80, `${motion} ${label}: tick 2 at 80ms`);
          t.equal(relTimes[2], 160, `${motion} ${label}: tick 3 at 160ms`);
          t.equal(relTimes[3], 240, `${motion} ${label}: settle tone 1 at 240ms`);
          t.equal(relTimes[4], 240, `${motion} ${label}: settle tone 2 at 240ms`);
          t.equal(relTimes[5], 240, `${motion} ${label}: settle bell partial at 240ms`);

          // Check ring staging on first drawn frame after reroll.
          const firstDrawn = await waitFor(t, (x) => x.ui.ringFirst !== null, 3000, `${motion} ${label}: first frame rings`);
          t.equal(firstDrawn.ui.nudge, null, `${motion} ${label}: no old nudge on first frame`);
          t.equal(firstDrawn.ui.ringFirst, motion === 'full' ? 0 : 1, `${motion} ${label}: ringFirst is ${motion === 'full' ? 0 : 1}`);
          if (motion === 'full') {
            await waitFor(t, (x) => x.ui.rings === 1, 4000, `${motion} ${label}: rings settled`);
          }

          // Change list focus -> zero repeat needle spin and zero extra gauge audio!
          const beforeFocus = await t.page.evaluate(() => ({
            starts: window.__w3b03.animStarts.length,
            logs: window.__game.getState().audio.log.filter((x) => x.name === 'gauge').length,
          }));
          await t.page.keyboard.press('ArrowRight');
          await nextPaint(t);
          const afterFocus = await t.page.evaluate(() => ({
            starts: window.__w3b03.animStarts.length,
            logs: window.__game.getState().audio.log.filter((x) => x.name === 'gauge').length,
          }));
          t.equal(afterFocus.starts, beforeFocus.starts, `${motion} ${label}: no repeat spin on focus`);
          t.equal(afterFocus.logs, beforeFocus.logs, `${motion} ${label}: no repeat gauge cue on focus`);
        }
      }
    },
  },
];
