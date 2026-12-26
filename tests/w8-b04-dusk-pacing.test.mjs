// WF-7 Wave 8 Batch W8-B04 regression test for W6-S6-01 (dusk_sweep_single_settled_cache_rebuild):
// Verifies Day-to-dusk transitions ease view.duskA (ui.dusk) smoothly (CD-WF6-30), coalesce ensureCache()
// rebuilds to a single settled bake (not 7-9 stepped rebakes), defer rebakes while pawn motion is active,
// render a lightweight directional twilight/lantern pass during the glide without shadowBlur or a second
// large offscreen canvas (LEGACY-CD-WF3-02, LEGACY-CD-WF3-04), and eliminate 50-283 ms mid-transition stalls
// across desktop 1280x800@1x, desktop 1280x800@2x, and mobile 390x844@2x.
import fs from 'node:fs';
import path from 'node:path';

const CONFIGS = [
  { tag: 'desktop-1x', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  { tag: 'desktop-2x', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
  { tag: 'mobile-2x', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];

async function setupDuskTrail(page, baseUrl) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('hs-trivia-v1', JSON.stringify({
        v: 1,
        settings: { theme: 'dusk', motion: 'full', sound: false, seenCoach: true, timer: 0, passScreen: false },
      }));
    } catch {}
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__game && window.__game.getState().art.pending === 0, null, { timeout: 10000 });
  await page.evaluate(() => {
    window.__game.seed(42);
    window.__game.newGame({
      mode: 'trail',
      seed: 42,
      target: 4,
      players: [{ kind: 'human', name: 'Ada' }, { kind: 'ai', level: 'medium' }],
    });
  });
  await page.waitForFunction(() => {
    const s = window.__game.getState();
    return s.scene === 'game' && s.trail?.phase === 'roll' && s.art.pending === 0 && s.ui.cacheWidth > 0;
  }, null, { timeout: 12000 });
  await page.evaluate(() => window.__game.act('stopAI'));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
}

async function sampleBoardLum(page) {
  return page.evaluate(() => {
    const c = document.querySelector('#board');
    const k = document.createElement('canvas');
    k.width = 160;
    k.height = 100;
    const g = k.getContext('2d', { willReadFrequently: true });
    g.drawImage(c, 0, 0, 160, 100);
    const d = g.getImageData(0, 0, 160, 100).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    }
    return +(sum / (d.length / 4)).toFixed(2);
  });
}

export const tests = [
  {
    name: 'W6-S6-01 dusk_sweep_single_settled_cache_rebuild: 0->0.85 Dusk sweep coalesces ensureCache() across 1x/2x desktop and mobile with smooth easing and zero large-canvas or shadowBlur overhead',
    viewports: ['desktop'],
    async run(t) {
      const baseUrl = t.page.url().split('?')[0];
      const browser = t.page.context().browser();
      const summary = [];

      for (const cfg of CONFIGS) {
        const ctx = await browser.newContext({
          viewport: cfg.viewport,
          deviceScaleFactor: cfg.deviceScaleFactor,
          isMobile: !!cfg.isMobile,
          hasTouch: !!cfg.hasTouch,
        });
        const page = await ctx.newPage();
        const pageErrors = [];
        page.on('pageerror', (e) => pageErrors.push(e.message));
        try {
          await setupDuskTrail(page, baseUrl);
          if (cfg.tag.startsWith('desktop')) {
            await page.evaluate(() => {
              if (window.__game.getState().ui.camera !== 'fit') window.__game.act('ui', 'zoom');
            });
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          }

          const res = await page.evaluate(() => new Promise((resolve) => {
            const g = window.__game;
            const st0 = g.getState();
            const all4 = Object.keys(st0.board.landmarks).slice(0, 4);
            const tower = st0.board.tower;
            const startBuilds = st0.ui.cacheBuilds;
            const startWidth = st0.ui.cacheWidth;

            // Instrument large offscreen canvas creation and shadowBlur usage during the 4.0 s sweep.
            const createdCanvases = [];
            const origCreate = document.createElement.bind(document);
            document.createElement = function wrappedCreate(tag, opts) {
              const el = origCreate(tag, opts);
              if (String(tag).toLowerCase() === 'canvas') createdCanvases.push(el);
              return el;
            };
            const proto = CanvasRenderingContext2D.prototype;
            const sbDesc = Object.getOwnPropertyDescriptor(proto, 'shadowBlur');
            let shadowBlurPositive = 0;
            if (sbDesc && sbDesc.configurable && sbDesc.set) {
              Object.defineProperty(proto, 'shadowBlur', {
                configurable: true,
                get: sbDesc.get,
                set(v) {
                  if (Number(v) > 0) shadowBlurPositive++;
                  return sbDesc.set.call(this, v);
                },
              });
            }

            const allDeltas = [];
            const midDeltas = [];
            const midDuskSet = new Set();
            let midRebuildCount = 0;
            let prevBuilds = startBuilds;
            let last = 0;
            let start = 0;
            let kicked = false;

            const finish = () => {
              document.createElement = origCreate;
              if (sbDesc && sbDesc.configurable) Object.defineProperty(proto, 'shadowBlur', sbDesc);
              const finalSt = g.getState();
              const sortedAll = allDeltas.slice().sort((a, b) => a - b);
              const sortedMid = midDeltas.slice().sort((a, b) => a - b);
              const q = (arr, f) => (arr.length ? +arr[Math.min(arr.length - 1, Math.floor(arr.length * f))].toFixed(1) : null);
              const largeCanvases = createdCanvases.filter((c) => c.width >= 1000 || c.height >= 1000).length;
              resolve({
                startBuilds,
                endBuilds: finalSt.ui.cacheBuilds,
                cacheBuildsDelta: finalSt.ui.cacheBuilds - startBuilds,
                midRebuildCount,
                cacheWidth: finalSt.ui.cacheWidth,
                startWidth,
                finalDusk: +finalSt.ui.dusk.toFixed(4),
                midDuskDistinct: midDuskSet.size,
                frames: allDeltas.length,
                midFrames: midDeltas.length,
                p50: q(sortedAll, 0.5),
                p95: q(sortedAll, 0.95),
                max: sortedAll.length ? +sortedAll[sortedAll.length - 1].toFixed(1) : null,
                midP95: q(sortedMid, 0.95),
                midMax: sortedMid.length ? +sortedMid[sortedMid.length - 1].toFixed(1) : null,
                allOver33: allDeltas.filter((x) => x > 33.4).length,
                allOver50: allDeltas.filter((x) => x > 50).length,
                midOver33: midDeltas.filter((x) => x > 33.4).length,
                midOver50: midDeltas.filter((x) => x > 50).length,
                largeCanvases,
                shadowBlurPositive,
              });
            };

            const tick = (now) => {
              if (!kicked) {
                kicked = true;
                start = now;
                last = now;
                g.setState({
                  trail: {
                    phase: 'roll',
                    turn: 0,
                    players: [{ node: tower, stamps: all4, tickets: 6 }],
                  },
                });
                requestAnimationFrame(tick);
                return;
              }
              const dt = now - last;
              last = now;
              const st = g.getState();
              const dusk = st.ui.dusk;
              const builds = st.ui.cacheBuilds;
              allDeltas.push(dt);
              if (dusk > 0.01 && dusk < 0.84) {
                midDeltas.push(dt);
                midDuskSet.add(Math.round(dusk * 20) / 20);
                if (builds > prevBuilds) midRebuildCount += builds - prevBuilds;
              }
              prevBuilds = builds;
              if (now - start < 4000) requestAnimationFrame(tick);
              else finish();
            };
            requestAnimationFrame(tick);
          }));

          summary.push({ tag: cfg.tag, ...res });
          t.log(`${cfg.tag}: ${JSON.stringify(res)}`);

          t.expect(Math.abs(res.finalDusk - 0.85) < 0.002,
            `${cfg.tag}: ui.dusk settles cleanly at 0.85 (got ${res.finalDusk})`);
          t.expect(res.midDuskDistinct >= 5,
            `${cfg.tag}: ui.dusk eases smoothly across intermediate steps (got ${res.midDuskDistinct} distinct buckets)`);
          t.expect(res.cacheBuildsDelta >= 1 && res.cacheBuildsDelta <= 2,
            `${cfg.tag}: cache rebuilt at most 1-2 times across 0->0.85 transition (got ${res.cacheBuildsDelta}, mid=${res.midRebuildCount})`);
          t.equal(res.midRebuildCount, 0,
            `${cfg.tag}: zero mid-transition ensureCache() rebuilds while duskA glides (got ${res.midRebuildCount})`);
          t.equal(res.largeCanvases, 0,
            `${cfg.tag}: zero second large (>=1000px) offscreen canvas allocated during sweep (got ${res.largeCanvases})`);
          t.equal(res.shadowBlurPositive, 0,
            `${cfg.tag}: zero per-frame shadowBlur calls (got ${res.shadowBlurPositive})`);
          t.equal(res.midOver50, 0,
            `${cfg.tag}: zero mid-transition frames exceed 50 ms (got ${res.midOver50}, midMax=${res.midMax} ms)`);
          if (cfg.tag === 'desktop-2x') {
            t.expect(res.p95 !== null && res.p95 < 33.3,
              `${cfg.tag}: desktop 1280x800@2x p95 (${res.p95} ms) stays below 33.3 ms (max=${res.max} ms, midP95=${res.midP95} ms)`);
          }
          t.equal(pageErrors, [], `${cfg.tag}: zero uncaught page errors`);
        } finally {
          await page.close();
          await ctx.close();
        }
      }

      t.log('W6-S6-01 sweep summary: ' + JSON.stringify(summary));
    },
  },
  {
    name: 'W6-S6-01 dusk_glide_visual_and_pawn_motion_coalesce: lightweight twilight pass darkens mid-glide without rebake, bakes once on settle, and defers rebake while pawn moves',
    viewports: ['desktop'],
    async run(t) {
      const baseUrl = t.page.url().split('?')[0];
      const browser = t.page.context().browser();
      const shotDir = process.env.W8_B04_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      // 1. Mid-glide visual twilight progression & single settled rebake on desktop 2x and mobile 2x
      for (const cfg of [CONFIGS[1], CONFIGS[2]]) {
        const ctx = await browser.newContext({
          viewport: cfg.viewport,
          deviceScaleFactor: cfg.deviceScaleFactor,
          isMobile: !!cfg.isMobile,
          hasTouch: !!cfg.hasTouch,
        });
        const page = await ctx.newPage();
        try {
          await setupDuskTrail(page, baseUrl);
          if (cfg.tag === 'desktop-2x') {
            await page.evaluate(() => {
              if (window.__game.getState().ui.camera !== 'fit') window.__game.act('ui', 'zoom');
            });
            await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          }
          const st0 = await page.evaluate(() => window.__game.getState());
          const lumDay = await sampleBoardLum(page);
          const all4 = Object.keys(st0.board.landmarks).slice(0, 4);
          const tower = st0.board.tower;
          const startBuilds = st0.ui.cacheBuilds;

          await page.evaluate(({ tower, all4 }) => {
            window.__game.setState({
              trail: { phase: 'roll', turn: 0, players: [{ node: tower, stamps: all4, tickets: 6 }] },
            });
          }, { tower, all4 });

          // Wait until mid-glide (~0.45..0.72) and verify lightweight twilight overlay darkens board with 0 rebakes
          await page.waitForFunction(() => {
            const d = window.__game.getState().ui.dusk;
            return d >= 0.42 && d < 0.78;
          }, null, { timeout: 6000 });
          const midSt = await page.evaluate(() => window.__game.getState());
          const lumMid = await sampleBoardLum(page);
          if (shotDir) {
            await page.screenshot({ path: path.join(shotDir, `w8b04-s601-dusk-glide-${cfg.tag}.png`) });
          }

          t.equal(midSt.ui.cacheBuilds, startBuilds,
            `${cfg.tag}: mid-glide at dusk=${midSt.ui.dusk.toFixed(3)} performs 0 cache rebuilds (${startBuilds} -> ${midSt.ui.cacheBuilds})`);
          t.expect(lumMid < lumDay - 3,
            `${cfg.tag}: lightweight twilight glide visibly darkens board before rebake (day=${lumDay} -> mid=${lumMid})`);

          // Wait until settled at 0.85 and verify single settled bake + darker night composite
          await page.waitForFunction(() => Math.abs(window.__game.getState().ui.dusk - 0.85) < 0.002, null, { timeout: 8000 });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const endSt = await page.evaluate(() => window.__game.getState());
          const lumSettled = await sampleBoardLum(page);
          if (shotDir) {
            await page.screenshot({ path: path.join(shotDir, `w8b04-s601-dusk-settled-${cfg.tag}.png`) });
          }

          t.equal(endSt.ui.cacheBuilds, startBuilds + 1,
            `${cfg.tag}: settled 0.85 performs exactly 1 cache rebuild (${startBuilds} -> ${endSt.ui.cacheBuilds})`);
          t.expect(lumSettled < lumDay - 8,
            `${cfg.tag}: settled 0.85 composite is distinctly darker than Day (day=${lumDay} -> settled=${lumSettled})`);
          t.log(`${cfg.tag} visual: lumDay=${lumDay}, lumMid=${lumMid} (dusk=${midSt.ui.dusk.toFixed(3)}), lumSettled=${lumSettled}, builds=${startBuilds}->${endSt.ui.cacheBuilds}`);
        } finally {
          await page.close();
          await ctx.close();
        }
      }

      // 2. Pawn-motion coalescing: even when duskA reaches goal (0.1375, ~0.55 s) mid-hop, ensureCache() waits until pawn lands
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      try {
        await setupDuskTrail(page, baseUrl);
        const pawnRes = await page.evaluate(() => new Promise((resolve) => {
          const g = window.__game;
          const st0 = g.getState();
          const oneStamp = Object.keys(st0.board.landmarks).slice(0, 1);
          const startBuilds = st0.ui.cacheBuilds;

          g.act('roll', 6);
          const sRoll = g.getState();
          const dests = sRoll.trail.dests || [];
          const longest = dests.slice().sort((a, b) => (b.path?.length || 0) - (a.path?.length || 0))[0];
          // Give 1 stamp (goal=0.1375 -> targetStep=0.1, reaches goal in ~0.55 s) and start a multi-hop walk (~1.2-1.8 s)
          g.setState({ trail: { players: [{ stamps: oneStamp }] } });
          g.act('choose', longest.node);

          let sawMovingAtGoal = false;
          let buildsWhileMoving = startBuilds;
          const t0 = performance.now();
          const poll = () => {
            const s = g.getState();
            if (s.ui.motion.moving) {
              if (Math.abs(s.ui.dusk - 0.1375) <= 0.005) sawMovingAtGoal = true;
              if (s.ui.cacheBuilds > buildsWhileMoving) buildsWhileMoving = s.ui.cacheBuilds;
              if (performance.now() - t0 < 5000) requestAnimationFrame(poll);
              else resolve({ timedOut: true, startBuilds, buildsWhileMoving, sawMovingAtGoal });
              return;
            }
            // Wait 2 frames after landing so the settled bake runs
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const sEnd = g.getState();
              resolve({
                timedOut: false,
                startBuilds,
                buildsWhileMoving,
                endBuilds: sEnd.ui.cacheBuilds,
                sawMovingAtGoal,
                finalDusk: +sEnd.ui.dusk.toFixed(4),
              });
            }));
          };
          requestAnimationFrame(poll);
        }));
        t.log('pawn-motion coalesce: ' + JSON.stringify(pawnRes));
        t.equal(pawnRes.timedOut, false, 'multi-hop walk completed cleanly');
        t.equal(pawnRes.sawMovingAtGoal, true, 'duskA reached 0.1375 while pawn was still moving');
        t.equal(pawnRes.buildsWhileMoving, pawnRes.startBuilds,
          `zero cache rebuilds occurred while pawn motion was active (${pawnRes.startBuilds} -> ${pawnRes.buildsWhileMoving})`);
        t.equal(pawnRes.endBuilds, pawnRes.startBuilds + 1,
          `single settled cache rebuild fired right after pawn landed (${pawnRes.startBuilds} -> ${pawnRes.endBuilds})`);
      } finally {
        await page.close();
        await ctx.close();
      }
    },
  },
];
