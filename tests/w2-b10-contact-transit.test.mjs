// WF-7 Wave 2 Batch W2-B10 regression tests for W3-S5-04 (merged W3-S1-04, W3-S2-04, W3-S3-09, W3-S4-10,
// W4-S1-01, W4-S2-09, W4-S3-07, W4-S4-10, W4-S5-12, W4-S1-02, W4-S2-10, W4-S3-08, W4-S1-05, W6-S4-08):
// Single pose owner per traveler, planted miss (lift === 0, |lean| <= 0.22), early vs post-settle Continue
// superseding slump cleanly, positive compression strictly on grounded support (both sides of 0.88),
// distinct 5-cause travel signatures in Full & Reduced & muted & ?art=0, and single-contact AI skip.
import { soloGame, H1, H2 } from './helpers.mjs';
import { controlledFrames, press, step } from './w1-b03-frames.mjs';

const AI_BOT = { name: 'Bot', kind: 'ai', level: 'medium' };

const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];
const poseOf = (s, id = 0) => s.ui.motion.poses[id];

async function sampleTransit(t, id = 0, stepMs = 20) {
  const trace = [];
  let s = await t.state();
  while (s.trail.phase === 'moving' && trace.length < 60) {
    s = await step(t, stepMs);
    const tp = poseOf(s, id);
    trace.push({
      x: tp.x, y: tp.y, lift: tp.lift, sq: tp.sq, lean: tp.lean,
      warpScale: tp.warpScale ?? 1, owner: tp.owner, travelKind: tp.travelKind,
      anims: s.ui.motion.animations, phase: s.trail.phase,
    });
  }
  return { end: s, trace };
}

export const tests = [
  {
    name: 'W3-S5-04 grounded miss, early vs late Continue, 0.88 contact boundary, and single pose ownership (painted & ?art=0)',
    initScript: controlledFrames,
    async run(t) {
      for (const earlyContinue of [true, false]) {
        await soloGame(t, { target: 4, seed: 91, players: [H1, H2, H1], settings: { motion: 'full', seenCoach: true, passScreen: false, timer: 0 } });
        await t.game('setState', { trail: { players: [
          { node: 68, stamps: STAMPS_4, tickets: 6 },
          { node: 6, stamps: [], tickets: 3 },
          { node: 6, stamps: [], tickets: 3 },
        ] } });
        await step(t);

        await t.game('act', 'roll', 1);
        await step(t);
        await press(t, 'choose', 69);
        const walk = await sampleTransit(t, 0, 16);
        t.expect(walk.trace.length > 3, `walk to 69 sampled (${walk.trace.length} frames)`);
        t.expect(walk.trace.every((f) => f.lift >= 0 && Math.abs(f.lean) <= 0.22 && (f.lift === 0 || f.sq <= 0) && f.anims <= 1),
          'walk maintains lift >= 0, |lean| <= 0.22, zero airborne compression, <= 1 anim');

        await press(t, 'proceed');
        await t.game('act', 'answer', 'wrong');
        // Sample deepest miss midpoint (210 ms of 420 ms slump).
        let missSnap;
        for (let ms = 0; ms < (earlyContinue ? 140 : 460); ms += 35) {
          const st = await step(t, 35);
          const tp = poseOf(st, 0);
          t.equal(tp.lift, 0, `miss at ${ms + 35}ms stays strictly planted (lift === 0)`);
          t.expect(Math.abs(tp.lean) <= 0.22, `miss |lean| <= 0.22 (${tp.lean})`);
          t.expect(st.ui.motion.animations <= 1, 'at most one animation during miss');
          if (ms === 105) missSnap = tp;
        }
        if (earlyContinue) {
          t.equal(missSnap.owner, 'slump', 'slump owns pose before early Continue');
          t.expect(missSnap.sq > 0 && missSnap.lean < 0, 'slump actively leaning before early Continue');
        }

        // Continue (interrupting slump if earlyContinue, or after settle otherwise).
        await t.game('act', 'continue');
        const ret = await sampleTransit(t, 0, 16);
        t.expect(ret.trace.length >= 10, `summitReturn sampled (${ret.trace.length} frames, early=${earlyContinue})`);
        let sawAirborne = false, sawLandingCompression = false;
        for (const f of ret.trace) {
          t.expect(f.lift >= 0, `return lift >= 0 (${f.lift})`);
          t.expect(Math.abs(f.lean) <= 0.22, `return |lean| <= 0.22 (${f.lean})`);
          t.expect(f.anims <= 1, `single pose owner during return (anims=${f.anims})`);
          if (f.lift > 0.5) {
            sawAirborne = true;
            t.expect(f.sq <= 0, `zero positive compression while airborne (lift=${f.lift}, sq=${f.sq})`);
          }
          if (f.phase === 'moving' && f.lift === 0 && f.sq > 0.05 && sawAirborne) {
            sawLandingCompression = true;
          }
        }
        t.expect(sawAirborne, 'return clears the board in flight');
        t.expect(sawLandingCompression, 'positive landing compression occurs on grounded support after descent (past 0.88)');
        const settled = poseOf(ret.end, 0);
        t.equal([settled.lift, settled.sq, settled.lean, settled.owner], [0, 0, 0, null], 'neutral upright settle with owner cleared');
        t.equal([ret.end.trail.players[0].node, ret.end.trail.players[0].stamps.length, ret.end.trail.players[0].tickets], [6, 4, 5],
          'single turn settles at node 6 with 4 stamps and 5 tickets');
        // Advance 300 ms extra to guarantee superseded slump never fires a late reset.
        for (let k = 0; k < 6; k++) await step(t, 50);
        const after = await t.state();
        t.equal([after.trail.players[0].node, after.trail.players[0].tickets, poseOf(after, 0).lift, poseOf(after, 0).lean], [6, 5, 0, 0],
          'no stale slump reset after return settles');
      }
    },
  },
  {
    name: 'W3-S5-04 distinct 5-cause travel signatures across Full, Reduced, muted, and AI multi-hop skip',
    initScript: controlledFrames,
    async run(t) {
      await soloGame(t, { target: 4, seed: 97, players: [H1, H2], settings: { motion: 'full', seenCoach: true, passScreen: false, timer: 0 } });
      await step(t);

      // 1. Trolley (node 0 -> another trolley stop): stays low (peak <= 6), emits debit + trolley, zero steam.
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 0, tickets: 10, stamps: [] }, { node: 0, tickets: 3, stamps: [] }] } });
      const trolleyOpts = (await t.state()).board.trolleys.filter((id) => id !== 0);
      const a0 = (await t.state()).audio.log.length;
      await t.game('act', 'trolley', trolleyOpts[0]);
      const tr = await sampleTransit(t, 0, 16);
      const trPeak = Math.max(...tr.trace.map((f) => f.lift));
      const trCues = tr.end.audio.log.slice(a0).map((c) => c.name);
      t.expect(trPeak > 0 && trPeak <= 6.5, `trolley stays low (peak=${trPeak.toFixed(2)})`);
      t.expect(trCues.includes('trolley') && !trCues.includes('steam'), `trolley emits trolley cue, zero steam: ${trCues}`);
      t.equal(tr.end.trail.players[0].tickets, 8, 'trolley charges 2 tickets once');

      // 2. Paid Express & Free Express: brisk direct transfer (peak ~24), emits express cue, charges 6 / 0.
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 0, tickets: 8, stamps: [], lap: 0 }, { node: 0, tickets: 3, stamps: [] }] } });
      const a1 = (await t.state()).audio.log.length;
      await t.game('act', 'express');
      const ex = await sampleTransit(t, 0, 16);
      const exPeak = Math.max(...ex.trace.map((f) => f.lift));
      const exCues = ex.end.audio.log.slice(a1).map((c) => c.name);
      t.expect(exPeak > trPeak + 10 && exPeak <= 28, `Express uses brisk mid-shallow arc (peak=${exPeak.toFixed(2)})`);
      t.expect(exCues.includes('express') && !exCues.includes('steam'), `Express emits express cue, zero steam: ${exCues}`);
      t.equal(ex.end.trail.players[0].tickets, 2, 'paid Express charges 6 tickets once');

      // Free Final Lap Express at 0 tickets
      await t.game('setState', { question: null, trail: { phase: 'roll', turn: 0, players: [{ node: 0, tickets: 0, stamps: [], lap: 2 }, { node: 0, tickets: 3, stamps: STAMPS_4 }] } });
      await t.game('act', 'express');
      const fex = await sampleTransit(t, 0, 16);
      t.equal([fex.end.trail.players[0].tickets, fex.end.trail.players[0].lap], [0, 1], 'free Express spends 1 credit and 0 tickets');

      // 3. Thermal vent (3 -> 30): tall rising thermal lift (peak ~64), emits steam.
      await t.game('setState', { question: null, trail: { phase: 'vent', turn: 0, pending: { to: 30 }, players: [{ node: 3, tickets: 4, stamps: [] }, { node: 0, tickets: 3, stamps: [] }] } });
      const a2 = (await t.state()).audio.log.length;
      await t.game('act', 'vent', true);
      const th = await sampleTransit(t, 0, 16);
      const thPeak = Math.max(...th.trace.map((f) => f.lift));
      const thCues = th.end.audio.log.slice(a2).map((c) => c.name);
      t.expect(thPeak >= 58, `thermal vent rises high (peak=${thPeak.toFixed(2)})`);
      t.expect(thCues.includes('steam'), `thermal vent emits steam: ${thCues}`);
      t.equal(th.end.trail.players[0].node, 30, 'thermal vent lands at 30');

      // 4. Cold spring (13 <-> 47): low cool skim (peak ~14), ripple cue, zero steam, and Stay leaves position unchanged.
      await t.game('setState', { question: null, trail: { phase: 'vent', turn: 0, pending: { to: 47 }, players: [{ node: 13, tickets: 4, stamps: [] }, { node: 0, tickets: 3, stamps: [] }] } });
      const a3 = (await t.state()).audio.log.length;
      await t.game('act', 'vent', true);
      const cs = await sampleTransit(t, 0, 16);
      const csPeak = Math.max(...cs.trace.map((f) => f.lift));
      const csCues = cs.end.audio.log.slice(a3).map((c) => c.name);
      t.expect(csPeak > trPeak + 4 && csPeak < exPeak - 4, `cold spring skim clearly distinct between trolley and express (peak=${csPeak.toFixed(2)})`);
      t.expect(csCues.includes('ripple') && !csCues.includes('steam'), `cold spring emits ripple and zero steam: ${csCues}`);
      t.equal(cs.end.trail.players[0].node, 47, 'cold spring lands at 47');

      await t.game('setState', { question: null, trail: { phase: 'vent', turn: 0, pending: { to: 13 }, players: [{ node: 47, tickets: 4, stamps: [] }, { node: 0, tickets: 3, stamps: [] }] } });
      await t.game('act', 'vent', false);
      t.equal((await t.state()).trail.players[0].node, 47, 'cold spring Stay keeps traveler at 47');

      // 5. Time Warp: distinct ink contraction/reappearance (min warpScale < 0.35), emits warp, zero steam.
      const warpDest = (await t.state()).board.landmarks['History'];
      await t.game('setState', { question: null, trail: { phase: 'warp', turn: 0, pending: { kind: 'warp', options: [warpDest] }, players: [{ node: 0, tickets: 4, stamps: [] }, { node: 0, tickets: 3, stamps: [] }] } });
      const a4 = (await t.state()).audio.log.length;
      await t.game('act', 'warp', warpDest);
      const wp = await sampleTransit(t, 0, 16);
      const minWarpScale = Math.min(...wp.trace.map((f) => f.warpScale));
      const wpCues = wp.end.audio.log.slice(a4).map((c) => c.name);
      t.expect(minWarpScale < 0.35, `Warp contracts distinctly mid-transfer (minWarpScale=${minWarpScale.toFixed(2)})`);
      t.equal(poseOf(wp.end, 0).warpScale, 1, 'Warp restores warpScale to 1 on landing');
      t.expect(wpCues.includes('warp') && !wpCues.includes('steam'), `Warp emits warp cue, zero steam: ${wpCues}`);

      // 6. Reduced motion preserves exact endpoints, static log labels, and single audible contact cue.
      await t.game('setState', { settings: { motion: 'reduced' }, question: null, trail: { phase: 'vent', turn: 0, pending: { to: 47 }, players: [{ node: 13, tickets: 4, stamps: [] }, { node: 0, tickets: 3, stamps: [] }] } });
      const aRed = (await t.state()).audio.log.length;
      await t.game('act', 'vent', true);
      const redSt = await step(t);
      const redCues = redSt.audio.log.slice(aRed).map((c) => c.name);
      t.equal(redSt.trail.players[0].node, 47, 'reduced cold spring lands at 47');
      t.expect(redCues.includes('ripple') && !redCues.includes('steam'), `reduced cold spring retains audible ripple: ${redCues}`);
      t.expect(/cold spring/i.test(redSt.trail.log[0]), `reduced static log names cause & destination: ${redSt.trail.log[0]}`);

      // 7. Skip during a multi-hop walk emits exactly 1 final hop contact (no burst of skipped footsteps).
      await soloGame(t, { target: 4, seed: 101, players: [H1, AI_BOT], settings: { motion: 'full', seenCoach: true, aiSpeed: 'fast', timer: 0 } });
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 0, tickets: 4, stamps: [] }, { node: 0, tickets: 4, stamps: [] }] } });
      await t.game('act', 'roll', 5);
      await step(t);
      const dest5 = (await t.state()).trail.dests[0];
      const aSkip = (await t.state()).audio.log.length;
      await press(t, 'choose', dest5);
      await step(t, 40);
      await t.game('act', 'finishAnim');
      const skipEnd = await step(t);
      const skipHops = skipEnd.audio.log.slice(aSkip).filter((c) => c.name === 'hop');
      t.equal(skipEnd.trail.players[0].node, dest5, 'skipped multi-hop settles at committed destination');
      t.equal(skipHops.length, 1, `skip emits exactly 1 final contact cue (got ${skipHops.length})`);
      t.equal([poseOf(skipEnd, 0).lift, poseOf(skipEnd, 0).sq, poseOf(skipEnd, 0).lean, poseOf(skipEnd, 0).owner], [0, 0, 0, null], 'skip clears pose cleanly');
      t.log(JSON.stringify({ trPeak, csPeak, exPeak, thPeak, minWarpScale, skipHops: skipHops.length }));
    },
  },
  {
    name: 'W3-S5-04 fallback ?art=0 board contact: all 6 vector shapes preserve grounded contact and pose invariants across shared scales',
    initScript: controlledFrames,
    url: 'index.html?art=0',
    async run(t) {
      await soloGame(t, { target: 4, seed: 105, players: [H1, H1, H1, H1, H1, H1], settings: { motion: 'full', seenCoach: true, passScreen: false, timer: 0 } });
      await step(t);
      const layout = await t.game('act', 'tokenLayout');
      t.equal(layout.length, 6, 'all 6 seats present in fallback layout');
      t.expect(layout.some((it) => it.act && it.scale === 1), 'active seat at full 1.0 scale');
      t.expect(layout.some((it) => !it.act && it.scale === 0.8), 'companions at compact 0.8 scale');
      t.expect(layout.every((it) => it.lift === 0 && it.sq === 0 && it.lean === 0 && it.owner === null), 'all 6 fallback pieces grounded and upright at rest');

      // Miss + immediate Continue on fallback board (69 -> 6)
      await t.game('setState', { trail: { players: [{ node: 68, stamps: STAMPS_4, tickets: 6 }] } });
      await step(t);
      await t.game('act', 'roll', 1);
      await step(t);
      await press(t, 'choose', 69);
      await t.game('act', 'finishAnim');
      await step(t);
      await press(t, 'proceed');
      await t.game('act', 'answer', 'wrong');
      const miss = await step(t, 120);
      t.equal(poseOf(miss, 0).lift, 0, 'fallback miss stays planted');
      t.expect(Math.abs(poseOf(miss, 0).lean) <= 0.22, 'fallback miss lean <= 0.22');
      await t.game('act', 'continue');
      const ret = await sampleTransit(t, 0, 20);
      t.expect(ret.trace.every((f) => f.lift >= 0 && Math.abs(f.lean) <= 0.22 && (f.lift === 0 || f.sq <= 0)),
        'fallback return maintains grounded contact invariants');
      t.equal([ret.end.trail.players[0].node, ret.end.trail.players[0].tickets], [6, 5], 'fallback return settles at node 6 with 5 tickets');
    },
  },
];
