// WF-7 Wave 2 Batch W2-B12 — W3-S4-03 (absorbs W4-S1-04):
// Precompute cumulative arc-length tables once per static ambient path (Central Avenue open rail
// and Oaklawn closed oval), clamp open avenue endpoints without wrapping to start, reverse smoothly
// at both ends, wrap the horse oval cleanly across its lap boundary, and perform zero repeat segment
// table constructions or Math.hypot loops during steady animated draws.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = { devicePixelRatio: 1 };
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W3-S4-03 cached pathTable eliminates alongLoop, clamps open avenue at exact L, wraps horse oval smoothly, and does zero Math.hypot calls during steady sampling', () => {
    const src = fs.readFileSync(REPO + '/src/js/render.js', 'utf8');
    assert.ok(!/function alongLoop\b/.test(src), 'legacy per-frame alongLoop helper removed from render.js');

    const r = inNode(`
      const { pathStats, railPoint, streetcarPose, horsePose } = await imp('render.js');
      const amb = globalThis.BOARD_GEO.ambient;
      const statsBefore = pathStats();

      // Instrument Math.hypot during 200 steady pose samples of both streetcar and horse.
      let hypotCalls = 0;
      const origHypot = Math.hypot;
      Math.hypot = (...args) => { hypotCalls++; return origHypot(...args); };

      const Lc = statsBefore.centralL;
      const Lt = statsBefore.trackL;
      const gap = 52 * (15 / 180);
      const run = Lc - gap;
      const tEnd = run / 7;      // exact phase = 1.0 (far turnaround)
      const tStart = 2 * run / 7; // exact phase = 2.0 -> 0.0 (start turnaround)

      const p0 = railPoint(0);
      const pEnd = railPoint(Lc);
      const pOver = railPoint(Lc + 25);
      const pUnder = railPoint(-10);

      const eps = 0.02;
      const carBeforeEnd = streetcarPose(tEnd - eps);
      const carAtEnd = streetcarPose(tEnd);
      const carAfterEnd = streetcarPose(tEnd + eps);

      const carBeforeStart = streetcarPose(tStart - eps);
      const carAtStart = streetcarPose(tStart);
      const carAfterStart = streetcarPose(tStart + eps);

      // Horse full lap & wrap around exact L.
      const tLap = Lt / 26;
      const horse0 = horsePose(0);
      const horseBeforeLap = horsePose(tLap - 0.005);
      const horseAtLap = horsePose(tLap);
      const horseAfterLap = horsePose(tLap + 0.005);

      for (let i = 0; i < 100; i++) {
        streetcarPose(i * 0.37);
        horsePose(i * 0.11);
      }

      Math.hypot = origHypot;
      const statsAfter = pathStats();

      console.log(JSON.stringify({
        statsBefore, statsAfter, hypotCalls,
        centralFirst: amb.central[0], centralLast: amb.central[amb.central.length - 1],
        trackFirst: amb.track[0], trackLast: amb.track[amb.track.length - 1],
        p0, pEnd, pOver, pUnder,
        carBeforeEnd, carAtEnd, carAfterEnd,
        carBeforeStart, carAtStart, carAfterStart,
        horse0, horseBeforeLap, horseAtLap, horseAfterLap,
      }));
    `);

    assert.equal(r.statsBefore.builds, 2, 'exactly 2 cached path tables built once at startup (central + track)');
    assert.equal(r.statsAfter.builds, 2, '0 repeat path table constructions during 200 steady samples');
    assert.equal(r.hypotCalls, 0, '0 Math.hypot calls during steady streetcar & horse sampling');

    // Open avenue clamping at exact 0 and exact L (never wraps to start!).
    assert.ok(Math.hypot(r.p0.x - r.centralFirst[0], (r.p0.y - 3) - r.centralFirst[1]) < 1e-6, 'railPoint(0) hits exact start');
    assert.ok(Math.hypot(r.pEnd.x - r.centralLast[0], (r.pEnd.y - 3) - r.centralLast[1]) < 1e-6, 'railPoint(L) hits exact far endpoint (no wrap to start)');
    assert.ok(Math.hypot(r.pOver.x - r.pEnd.x, r.pOver.y - r.pEnd.y) < 1e-6, 'railPoint(L + 25) clamps to exact L');
    assert.ok(Math.hypot(r.pUnder.x - r.p0.x, r.pUnder.y - r.p0.y) < 1e-6, 'railPoint(-10) clamps to exact 0');

    // Exact turnaround continuity at far endpoint (phase 1.0): outer wheel reaches L and reverses smoothly.
    const mid = (c) => [(c.rear.x + c.front.x) / 2, (c.rear.y + c.front.y) / 2];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    assert.equal(r.carBeforeEnd.forward, true, 'heading forward just before far turnaround');
    assert.equal(r.carAtEnd.forward, false, 'flips to return at exact far turnaround');
    assert.equal(r.carAfterEnd.forward, false, 'heading back just after far turnaround');
    assert.ok(Math.hypot(r.carAtEnd.rear.x - r.pEnd.x, r.carAtEnd.rear.y - r.pEnd.y) < 1e-6, 'outer wheel touches exact avenue endpoint L at turnaround');
    assert.ok(dist(mid(r.carBeforeEnd), mid(r.carAtEnd)) < 0.05, 'no jump entering far turnaround');
    assert.ok(dist(mid(r.carAtEnd), mid(r.carAfterEnd)) < 0.05, 'no jump leaving far turnaround');

    // Exact turnaround continuity at start endpoint (phase 2.0 -> 0.0).
    assert.equal(r.carBeforeStart.forward, false, 'returning just before start turnaround');
    assert.equal(r.carAtStart.forward, true, 'flips forward at start turnaround');
    assert.equal(r.carAfterStart.forward, true, 'heading forward just after start turnaround');
    assert.ok(Math.hypot(r.carAtStart.rear.x - r.p0.x, r.carAtStart.rear.y - r.p0.y) < 1e-6, 'outer wheel touches exact start 0 at turnaround');
    assert.ok(dist(mid(r.carBeforeStart), mid(r.carAtStart)) < 0.05, 'no jump entering start turnaround');
    assert.ok(dist(mid(r.carAtStart), mid(r.carAfterStart)) < 0.05, 'no jump leaving start turnaround');

    // Horse closed-loop wrap across exact L.
    assert.ok(Math.hypot(r.horse0.x - r.horseAtLap.x, r.horse0.y - r.horseAtLap.y) < 1e-6, 'horse exact lap wraps seamlessly to start');
    assert.ok(Math.hypot(r.horseBeforeLap.x - r.horseAtLap.x, r.horseBeforeLap.y - r.horseAtLap.y) < 0.3, 'horse smooth before lap wrap');
    assert.ok(Math.hypot(r.horseAtLap.x - r.horseAfterLap.x, r.horseAtLap.y - r.horseAfterLap.y) < 0.3, 'horse smooth after lap wrap');
  }),

  {
    name: 'W3-S4-03 w3s4-path-turnaround & w4s1-avenue-reversal: live browser steady draws keep pathBuilds constant across Day/Dusk/Night, pan, and Reduced motion',
    async run(t) {
      const page = t.page;
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'full', theme: 'light', sound: false, seenCoach: true } });
      await waitFor(t, (s) => s.art.pending === 0, 8000, 'trail art ready');

      const amb0 = await t.game('act', 'ambient');
      const geo = await t.game('act', 'geo');
      t.equal(geo.hasTrack, true, 'fixed rails active under trackless streetcar');
      t.equal(amb0.paths.builds, 2, 'exactly 2 path tables built (central + track)');

      // Verify zero pathBuilds growth across 30+ real animated draws in Day, Dusk, and Night.
      const stStart = await t.state();
      for (const theme of ['light', 'dusk', 'dark']) {
        await t.game('setState', { settings: { theme }, trail: theme === 'dusk' ? { players: [{ stamps: ['Places & Landmarks', 'Food & Culture'] }] } : undefined });
        await waitFor(t, (s) => s.art.pending === 0, 8000, `${theme} art settled`);
        await t.waitFrames(18);
      }
      const stEnd = await t.state();
      t.expect(stEnd.ui.draws > stStart.ui.draws + 10, `animated board advanced draws (${stStart.ui.draws} -> ${stEnd.ui.draws})`);
      t.equal(stEnd.ui.pathBuilds, 2, 'pathBuilds stayed strictly at 2 across Day, Dusk, and Night animated draws');

      // Deterministic exact-endpoint & horse-lap trace via browser hooks.
      const L = amb0.paths.centralL;
      const gap = 52 * (15 / 180);
      const tEnd = (L - gap) / 7;
      const before = await t.game('act', 'streetcar', tEnd - 0.02);
      const exact = await t.game('act', 'streetcar', tEnd);
      const after = await t.game('act', 'streetcar', tEnd + 0.02);
      const endPt = await t.game('act', 'railPoint', L);
      t.equal(before.forward, true, 'live streetcar forward before turnaround');
      t.equal(exact.forward, false, 'live streetcar reverses at exact turnaround');
      t.equal(after.forward, false, 'live streetcar returns after turnaround');
      t.expect(Math.hypot(exact.rear.x - endPt.x, exact.rear.y - endPt.y) < 1e-5, 'live streetcar outer wheel meets exact rail endpoint L');

      const tLap = amb0.paths.trackL / 26;
      const h0 = await t.game('act', 'horse', 0);
      const hL = await t.game('act', 'horse', tLap);
      t.expect(Math.hypot(h0.x - hL.x, h0.y - hL.y) < 1e-5, 'live horse wraps smoothly across exact track lap');

      // Reduced motion leaves zero automatic drift on streetcar & horse.
      await t.game('setState', { settings: { motion: 'reduced', theme: 'light' } });
      await t.waitFrames(4);
      const rCar1 = await t.game('act', 'streetcar');
      const rHorse1 = await t.game('act', 'horse');
      await t.waitFrames(10);
      const rCar2 = await t.game('act', 'streetcar');
      const rHorse2 = await t.game('act', 'horse');
      t.equal(rCar1.s, rCar2.s, 'Reduced motion leaves streetcar stationary (no drift)');
      t.equal(rHorse1.s, rHorse2.s, 'Reduced motion leaves horse stationary (no drift)');
      t.equal((await t.state()).ui.pathBuilds, 2, 'pathBuilds remains 2 after Reduced check');
    },
  },
];
