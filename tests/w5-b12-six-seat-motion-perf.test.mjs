// WF-7 Wave 5 Batch W5-B12 regression & perf benchmark for W6-S6-04 (CD-WF3-15):
// Active six-seat downtown movement + camera follow-zoom + concurrent stamp/steam particle burst
// frame-pacing and main-thread CPU telemetry on both desktop (1280x800) and mobile (390x844).
import { soloGame, waitFor } from './helpers.mjs';

async function samplePacing(page, ms = 2500) {
  return page.evaluate((dur) => new Promise((res) => {
    const d = [];
    let last = 0;
    const start = performance.now();
    const tick = (now) => {
      if (last) d.push(now - last);
      last = now;
      if (now - start < dur) requestAnimationFrame(tick);
      else {
        d.sort((a, b) => a - b);
        const q = (f) => (d.length ? +d[Math.min(d.length - 1, Math.floor(d.length * f))].toFixed(1) : null);
        res({
          frames: d.length,
          fps: +(d.length * 1000 / (now - start)).toFixed(1),
          p50: q(0.5),
          p95: q(0.95),
          p99: q(0.99),
          max: d.length ? +d[d.length - 1].toFixed(1) : null,
          over20ms: d.filter((x) => x > 20).length,
          over33ms: d.filter((x) => x > 33.4).length,
          over50ms: d.filter((x) => x > 50).length,
        });
      }
    };
    requestAnimationFrame(tick);
  }), ms);
}

export const tests = [
  {
    name: 'W6-S6-04 six_seat_active_motion_frame_probe: 6 clustered downtown pawns + multi-hop walk + follow-zoom + stamp/steam burst pacing',
    async run(t) {
      const pageErrors = [];
      const onErr = (e) => pageErrors.push(e.message);
      t.page.on('pageerror', onErr);
      try {
        await soloGame(t, {
          seed: 104,
          target: 6,
          settings: { passScreen: false, aiSpeed: 'fast', timer: 0, motion: 'full', seenCoach: true },
          players: [
            { kind: 'human', name: 'Scout' },
            { kind: 'ai', level: 'medium' },
            { kind: 'ai', level: 'hard' },
            { kind: 'ai', level: 'easy' },
            { kind: 'ai', level: 'medium' },
            { kind: 'ai', level: 'hard' },
          ],
        });
        await waitFor(t, (s) => s.scene === 'game' && s.trail && s.trail.phase === 'roll' && s.art.pending === 0, 8000, '6-seat Trail ready');
        await t.game('act', 'stopAI');
        await t.game('setState', {
          trail: {
            turn: 0,
            phase: 'roll',
            pending: null,
            players: [{ node: 0 }, { node: 1 }, { node: 2 }, { node: 3 }, { node: 4 }, { node: 5 }],
          },
        });
        if ((await t.state()).ui.camera === 'follow') await t.game('act', 'ui', 'zoom');
        await t.waitFrames(3);

        // Start active 6-seat movement + follow-zoom + concurrent stamp/steam bursts throughout the measured window.
        await t.page.evaluate(() => {
          const geo = window.__game.act('geo');
          const bench = { active: true, cycles: 0, peakParticles: 0, sawMoving: false, sawFollowZoom: false, timer: 0 };
          const kick = () => {
            if (!bench.active) return;
            const st = window.__game.getState();
            if (!st.trail) return;
            if (st.ui.camera !== 'follow') window.__game.act('ui', 'zoom');
            if (st.ui.camera === 'follow') bench.sawFollowZoom = true;
            if (st.ui.motion.moving) bench.sawMoving = true;
            if (st.ui.motion.particles > bench.peakParticles) bench.peakParticles = st.ui.motion.particles;
            if (st.ui.motion.moving || st.trail.phase === 'moving') return;
            window.__game.act('stopAI');
            window.__game.setState({
              trail: {
                turn: 0,
                phase: 'roll',
                pending: null,
                players: [{ node: 0 }, { node: 1 }, { node: 2 }, { node: 3 }, { node: 4 }, { node: 5 }],
              },
              question: null,
            });
            window.__game.act('roll', 6);
            const s2 = window.__game.getState();
            const dests = (s2.trail && s2.trail.dests) || [];
            if (dests.length) {
              const pick = dests.slice().sort((a, b) => (b.path?.length || 0) - (a.path?.length || 0))[0];
              window.__game.act('choose', pick.node);
              const pt = geo.nodes[pick.node] || geo.nodes[5] || { x: 500, y: 400 };
              window.__game.act('burst', pt.x, pt.y, ['#0072B2', '#D9A23A', '#FBF6EA'], 26, 'spark');
              window.__game.act('burst', pt.x, pt.y, ['rgba(255,255,255,0.85)'], 14, 'puff');
              bench.cycles++;
              const s3 = window.__game.getState();
              if (s3.ui.motion.moving) bench.sawMoving = true;
              if (s3.ui.motion.particles > bench.peakParticles) bench.peakParticles = s3.ui.motion.particles;
            }
          };
          kick();
          bench.timer = setInterval(kick, 80);
          window.__stopSixSeatBench = () => {
            bench.active = false;
            clearInterval(bench.timer);
            window.__game.act('stopAI');
            window.__game.act('finishAnim');
            const out = { cycles: bench.cycles, peakParticles: bench.peakParticles, sawMoving: bench.sawMoving, sawFollowZoom: bench.sawFollowZoom };
            delete window.__stopSixSeatBench;
            return out;
          };
        });

        const cost = await t.frameCost(2500);
        const pacing = await samplePacing(t.page, 2500);
        const activity = await t.page.evaluate(() => (window.__stopSixSeatBench ? window.__stopSixSeatBench() : null));
        const st = await t.state();

        t.log(JSON.stringify({ viewport: t.viewport, pacing, mainThread: cost, activity, seats: st.trail.players.length }));
        t.equal(st.trail.players.length, 6, 'all 6 seats present during active movement benchmark');
        t.equal(activity.sawMoving, true, 'multi-hop pawn walk executed during measured window');
        t.equal(activity.sawFollowZoom, true, 'follow-zoom camera active during measured window');
        t.expect(activity.cycles >= 2, `repeated multi-hop cycles ran (${activity.cycles} >= 2)`);
        t.expect(activity.peakParticles >= 30 && activity.peakParticles <= st.ui.motion.particleCap,
          `concurrent stamp/steam particle burst active within cap (${activity.peakParticles} <= ${st.ui.motion.particleCap})`);
        t.expect(pacing.frames >= 60, `sampled full 2500 ms window (${pacing.frames} frames)`);
        t.expect(cost && Number.isFinite(cost.taskMs) && cost.taskMs > 0, `recorded exact mainThread.taskMs (${cost?.taskMs} ms)`);
        if (t.viewport === 'desktop') {
          t.expect(pacing.fps >= 50, `desktop active 6-seat FPS (${pacing.fps}) >= 50`);
          t.expect(pacing.p95 <= 16.8, `desktop active 6-seat p95 (${pacing.p95} ms) <= 16.8 ms`);
        } else {
          t.expect(pacing.fps >= 30, `mobile active 6-seat FPS (${pacing.fps}) >= 30`);
          t.expect(Number.isInteger(pacing.over20ms) && pacing.over20ms >= 0, `mobile reports exact >20 ms count (${pacing.over20ms})`);
        }
        t.equal(pageErrors, [], 'zero uncaught page errors');
      } finally {
        await t.page.evaluate(() => { if (window.__stopSixSeatBench) window.__stopSixSeatBench(); }).catch(() => {});
        t.page.off('pageerror', onErr);
      }
    },
  },
];
