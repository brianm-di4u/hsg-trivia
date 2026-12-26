// WF-7 Wave 8 Batch W8-B04 regression test for W6-S6-03 (render_anims_loop_guards_stale_splice):
// Exercises concurrent view.anims mutations inside frame()'s animation loop (done() canceling a queued
// sibling and registering a fresh animation, update(k) self-canceling and registering a fresh animation,
// setReduced(true) mid-tick, and real moveAlong onHop -> slump same-actor superseding) to verify
// canceled animations never run update/done and newly queued animations are never evicted by splice(-1, 1).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));

function runInNode(code) {
  const harness = `
    import fs from 'node:fs';
    import { pathToFileURL } from 'node:url';
    globalThis.window = { devicePixelRatio: 1, innerWidth: 1000, innerHeight: 800 };
    for (const [k, f] of [['QUESTIONS', 'questions'], ['TIMELINE', 'timeline-lite'], ['BOARD_GEO', 'board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const noop = () => {};
    const makeCtx = () => ({
      save: noop, restore: noop, setTransform: noop, transform: noop, clearRect: noop,
      scale: noop, translate: noop, rotate: noop, beginPath: noop, closePath: noop,
      moveTo: noop, lineTo: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
      arc: noop, arcTo: noop, ellipse: noop, rect: noop, clip: noop, fill: noop, stroke: noop,
      fillRect: noop, strokeRect: noop, drawImage: noop, fillText: noop, strokeText: noop,
      setLineDash: noop,
      measureText: (s) => ({ width: String(s || '').length * 8 }),
      createPattern: () => ({}),
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      isPointInPath: () => false,
    });
    const makeCanvas = (w = 800, h = 600) => ({
      width: w, height: h, style: {},
      getContext: () => makeCtx(),
    });
    globalThis.document = {
      hidden: false,
      activeElement: null,
      documentElement: { clientWidth: 1000, clientHeight: 800 },
      createElement: () => makeCanvas(),
      querySelector: () => null,
      fonts: { load: () => Promise.resolve() },
    };
    const R = await import(pathToFileURL(process.cwd() + '/src/js/render.js').href);
    R.view.canvas = makeCanvas(800, 600);
    R.view.ctx = R.view.canvas.getContext('2d');
    R.view.w = 800; R.view.h = 600; R.view.dpr = 1;
    R.view.backdrop = true; R.view.reduced = false; R.view.lost = false;
    R.view.fontsReady = true;
    const st = { scene: 'title', mode: null, trail: null };
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', harness + code], {
    cwd: REPO,
    encoding: 'utf8',
    timeout: 30000,
  });
  if (r.status !== 0) {
    throw new Error('node render.js harness failed: ' + (r.stderr || r.stdout).slice(0, 1200));
  }
  const lines = r.stdout.trim().split(/\r?\n/);
  return JSON.parse(lines[lines.length - 1]);
}

export const tests = [
  {
    name: 'W6-S6-03 [node] render_anims_loop_guards_stale_splice: canceling sibling animation inside done() skips canceled callbacks and preserves newly queued a3',
    node: true,
    run(t) {
      const res = runInNode(`
        const log = [];
        let a2Updates = 0, a2Dones = 0, a3Updates = 0, a3Dones = 0, a3LastK = 0;
        R.resetTokens();
        R.animate(100, (k) => { log.push('a1:u:' + k); }, () => {
          log.push('a1:done');
          R.finishAnims();
          R.animate(200, (k) => { a3Updates++; a3LastK = k; log.push('a3:u:' + k); }, () => { a3Dones++; log.push('a3:done'); }, 9);
        }, 1);
        R.animate(100, () => { a2Updates++; log.push('a2:u'); }, () => { a2Dones++; log.push('a2:done'); }, 2);

        // Single step past both a1 (100 ms) and a2 (100 ms) durations
        R.frame(0.15, st);
        const midLen = R.view.anims.length;
        const midOwner = R.view.anims[0]?.owner ?? null;

        // Subsequent frames drive a3 to completion
        R.frame(0.10, st);
        const afterPartialLen = R.view.anims.length;
        R.frame(0.15, st);
        const finalLen = R.view.anims.length;

        console.log(JSON.stringify({ a2Updates, a2Dones, midLen, midOwner, afterPartialLen, finalLen, a3Updates, a3Dones, a3LastK, log }));
      `);
      t.log('sibling cancel via finishAnims: ' + JSON.stringify(res));
      assert.equal(res.a2Updates, 0, 'canceled a2.update() must not fire after a1.done() clears view.anims');
      assert.equal(res.a2Dones, 0, 'canceled a2.done() must not fire after a1.done() clears view.anims');
      assert.equal(res.midLen, 1, 'newly queued a3 must remain in view.anims (not evicted by splice(-1, 1))');
      assert.equal(res.midOwner, 9, 'surviving animation must be a3 (owner 9)');
      assert.equal(res.afterPartialLen, 1, 'a3 remains live mid-duration after 100 ms');
      assert.equal(res.finalLen, 0, 'a3 is cleanly removed once finished');
      assert.equal(res.a3Dones, 1, 'a3.done() fires once on completion');
      assert.equal(res.a3LastK, 1, 'a3 reaches k === 1 cleanly');
    },
  },
  {
    name: 'W6-S6-03 [node] self-cancellation inside update(k) at k>=1 does not evict newly queued animation or fire stale done()',
    node: true,
    run(t) {
      const res = runInNode(`
        let a1Dones = 0, a3Dones = 0, a3Updates = 0;
        R.resetTokens();
        R.animate(100, (k) => {
          if (k >= 1) {
            R.resetTokens();
            R.animate(150, () => { a3Updates++; }, () => { a3Dones++; }, 7);
          }
        }, () => { a1Dones++; }, 1);

        R.frame(0.15, st);
        const midLen = R.view.anims.length;
        const midOwner = R.view.anims[0]?.owner ?? null;
        R.frame(0.20, st);
        console.log(JSON.stringify({ a1Dones, midLen, midOwner, a3Updates, a3Dones, endLen: R.view.anims.length }));
      `);
      t.log('self-cancel inside update: ' + JSON.stringify(res));
      assert.equal(res.a1Dones, 0, 'canceled a1.done() must not execute when a1 was removed inside update(k)');
      assert.equal(res.midLen, 1, 'a3 queued inside update(k) must survive without splice(-1, 1) eviction');
      assert.equal(res.midOwner, 7, 'surviving animation must be a3 (owner 7)');
      assert.equal(res.a3Updates, 1, 'a3 updates on the next frame');
      assert.equal(res.a3Dones, 1, 'a3 completes cleanly on the next frame');
      assert.equal(res.endLen, 0, 'view.anims empties after a3 completes');
    },
  },
  {
    name: 'W6-S6-03 [node] setReduced(true) inside a1.done() suppresses queued sibling a2 and moveAlong onHop->slump retains slump animation',
    node: true,
    run(t) {
      const res = runInNode(`
        // Part A: setReduced(true) mid-tick
        let a2Updates = 0, a2Dones = 0;
        R.resetTokens();
        R.setReduced(false);
        R.animate(100, () => {}, () => { R.setReduced(true); }, 1);
        R.animate(100, () => { a2Updates++; }, () => { a2Dones++; }, 2);
        R.frame(0.15, st);
        const afterReducedLen = R.view.anims.length;

        // Part B: real moveAlong -> contact -> onHop -> slump(p) same-actor re-entrancy
        R.setReduced(false);
        R.resetTokens();
        const player = { id: 0, node: 0 };
        let hopCount = 0, moveDoneCount = 0;
        R.moveAlong(player, [0, 1], () => { moveDoneCount++; }, {
          onHop: () => { hopCount++; R.slump(player); },
        });
        // Single 400 ms step finishes the single-hop walk (dur <= 320 ms), invoking contact -> onHop -> slump(player)
        R.frame(0.4, st);
        const slumpAnimLen = R.view.anims.length;
        const slumpOwnerMid = R.view.tok[0]?.owner ?? null;
        // Advance 500 ms so the 420 ms slump animation finishes cleanly
        R.frame(0.5, st);
        const slumpAnimEndLen = R.view.anims.length;
        const slumpOwnerEnd = R.view.tok[0]?.owner ?? null;

        console.log(JSON.stringify({
          a2Updates, a2Dones, afterReducedLen,
          hopCount, moveDoneCount, slumpAnimLen, slumpOwnerMid, slumpAnimEndLen, slumpOwnerEnd,
        }));
      `);
      t.log('setReduced + moveAlong->slump: ' + JSON.stringify(res));
      assert.equal(res.a2Updates, 0, 'a2.update() skipped after setReduced(true) cleared view.anims');
      assert.equal(res.a2Dones, 0, 'a2.done() skipped after setReduced(true) cleared view.anims');
      assert.equal(res.afterReducedLen, 0, 'view.anims stays empty after setReduced(true)');
      assert.equal(res.hopCount, 1, 'moveAlong onHop fired once on contact');
      assert.equal(res.moveDoneCount, 0, 'superseded hop done() did not fire after slump canceled actor anims');
      assert.equal(res.slumpAnimLen, 1, 'slump animation queued inside onHop survives (not evicted by splice(-1, 1))');
      assert.equal(res.slumpOwnerMid, 'slump', 'token pose owner remains slump while slump animation runs');
      assert.equal(res.slumpAnimEndLen, 0, 'slump animation finishes cleanly on subsequent frame');
      assert.equal(res.slumpOwnerEnd, null, 'token pose owner clears cleanly when slump finishes');
    },
  },
];
