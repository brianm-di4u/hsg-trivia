// W2-B11 (W3-S1-08): scene-demand art loading, single-settlement decode/failure state machine,
// per-image DOM/canvas vector & text fallbacks without broken images, focus loss, or terrain cache rebuilds.
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

function brokenImgs(page) {
  return page.evaluate(() => [...document.querySelectorAll('img')]
    .filter((im) => !im.complete || im.naturalWidth === 0)
    .map((im) => ({ src: im.getAttribute('src'), cls: im.className })));
}

export const tests = [
  {
    name: 'W3-S1-08 cold Title defers Trail-only art under 1.75 MB and each scene loads on demand',
    async run(t) {
      const reqs = [];
      const onReq = (r) => {
        const u = r.url();
        if (u.includes('/assets/')) reqs.push(u.split('/assets/')[1]);
      };
      t.page.on('request', onReq);
      try {
        // Fresh cold reload on Title (also verify saved dusk keeps Title on Day low board alone)
        await t.page.evaluate(() => {
          localStorage.setItem('hs-trivia-v1', JSON.stringify({ v: 1, settings: { theme: 'dusk', seenCoach: true } }));
        });
        reqs.length = 0;
        await t.reload();
        await waitFor(t, (s) => s.art.pending === 0, 8000, 'title art settled');
        await t.waitFrames(4);

        const titleAssets = [...new Set(reqs)].sort();
        t.equal(titleAssets, ['board-day-lo.webp', 'land-row.webp'], 'Title requests only Day low board + Row hero (even with saved dusk)');
        t.equal(reqs.length, 2, 'each Title asset requested exactly once');

        const weight = await t.page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0];
          const res = performance.getEntriesByType('resource').map((r) => r.decodedBodySize || r.transferSize || 0);
          const hero = document.querySelector('.title-art img');
          return {
            totalBytes: (nav?.decodedBodySize || 0) + res.reduce((a, b) => a + b, 0),
            heroOk: !!(hero && hero.complete && hero.naturalWidth > 0),
          };
        });
        t.expect(weight.totalBytes <= 1750000, `cold Title total bytes (${weight.totalBytes}) <= 1,750,000`);
        t.expect(weight.heroOk, 'Title hero image visible and decoded');
        t.equal(await brokenImgs(t.page), [], 'no broken images on Title');

        // Record with 0 opened journal pages requests no extra district banners
        reqs.length = 0;
        await t.game('scene', 'record');
        await waitFor(t, (s) => s.art.pending === 0, 4000, 'record art settled');
        t.equal(reqs, [], 'Record with 0 opened pages requests 0 extra banners');

        // Solo Quick quiz requests only its visible question banner (not tokens/stamps/doodles)
        reqs.length = 0;
        await t.game('newGame', { mode: 'quick', seed: 11 });
        await waitFor(t, (s) => s.art.pending === 0, 5000, 'quiz art settled');
        t.expect(reqs.every((f) => /^land-/.test(f)), 'Quick quiz requests only visible land banner(s): ' + JSON.stringify(reqs));
        t.equal(await brokenImgs(t.page), [], 'no broken images on Quick quiz');

        // Entering Trail immediately requests Trail pieces, stamps, banners, doodles, and dusk night board
        reqs.length = 0;
        await t.game('newGame', { mode: 'trail', seed: 7, players: [H1] });
        await waitFor(t, (s) => s.art.pending === 0, 8000, 'trail art settled');
        for (const k of ['token-circle.webp', 'stamp-row.webp', 'doodle-streetcar.webp', 'board-night-lo.webp', 'pawn-circle.webp']) {
          t.expect(reqs.includes(k), `Trail immediately requests ${k}`);
        }
        t.equal(await brokenImgs(t.page), [], 'no broken images in Trail');
      } finally {
        t.page.off('request', onReq);
      }
    },
  },
  {
    name: 'W3-S1-08 delayed token updates next drawable frame without terrain cache rebuild across normal and reduced motion',
    async run(t) {
      for (const motion of ['reduced', 'full']) {
        let releaseToken = null;
        let tokenReqs = 0;
        const routeHandler = async (route) => {
          tokenReqs++;
          await new Promise((r) => { releaseToken = r; });
          await route.continue();
        };
        await t.page.route('**/assets/token-circle.webp', routeHandler);
        try {
          await t.reload();
          await t.game('setState', { settings: { motion, seenCoach: true, theme: 'light' } });
          await t.game('newGame', { mode: 'trail', seed: 7, players: [H1] });
          // Wait until every other Trail asset (including board-day and doodle-streetcar) has settled, leaving ONLY token-circle pending.
          await t.page.waitForFunction(() => {
            const a = __game.getState().art;
            return a.pending === 1 && a.states['token-circle'] === 'pending' && a.states['board-day-lo'] === 'ready';
          }, null, { timeout: 8000 });
          await t.waitFrames(6);

          const before = await t.state();
          t.equal(before.art.states['token-circle'], 'pending', `${motion}: token-circle is pending`);
          t.expect(before.ui.focus !== null, `${motion}: controls remain usable while token pending`);
          const buildsBefore = before.ui.cacheBuilds;
          const revBefore = before.ui.motion.rev;

          releaseToken();
          await waitFor(t, (s) => s.art.states['token-circle'] === 'ready' && s.art.pending === 0, 6000, `${motion}: token-circle ready`);
          await t.waitFrames(2);

          const after = await t.state();
          t.equal(tokenReqs, 1, `${motion}: delayed token requested once`);
          t.equal(after.art.states['token-circle'], 'ready', `${motion}: token-circle ready`);
          t.expect(after.ui.motion.rev > revBefore, `${motion}: late token arrival dirties board`);
          t.expect(after.ui.motion.paintedRev >= after.ui.motion.rev, `${motion}: late token painted by next drawable frame`);
          t.equal(after.ui.cacheBuilds, buildsBefore, `${motion}: late token does not rebuild terrain cache`);
          await t.waitForStable(4000);
          t.expect(await t.game('isIdle'), `${motion}: game reaches idle after late token settles`);
        } finally {
          await t.page.unroute('**/assets/token-circle.webp', routeHandler);
        }
      }
    },
  },
  {
    name: 'W3-S1-08 failed panel pawn, stamp, and banner settle once to vector/text fallback without losing focus or turn',
    allowConsoleErrors: true,
    async run(t) {
      const pageErrors = [];
      const onErr = (e) => pageErrors.push(e.message);
      t.page.on('pageerror', onErr);
      const counts = { 'pawn-circle': 0, 'stamp-row': 0, 'land-row': 0 };
      const failKey = (key) => async (route) => { counts[key]++; await route.abort('failed'); };
      const rPawn = failKey('pawn-circle');
      const rStamp = failKey('stamp-row');
      const rBanner = failKey('land-row');
      await t.page.route('**/assets/pawn-circle.webp', rPawn);
      await t.page.route('**/assets/stamp-row.webp', rStamp);
      await t.page.route('**/assets/land-row.webp', rBanner);
      try {
        await t.reload();
        await waitFor(t, (s) => s.art.pending === 0, 8000, 'title settled with failed land-row');
        t.equal(counts['land-row'], 1, 'failed land-row requested once on Title');
        t.equal(await brokenImgs(t.page), [], 'no broken image on Title when land-row fails');

        // Visit Setup: pawn-circle falls back to vector canvas.tok, pawn-square loads as img.tok.pawn
        await t.game('scene', 'setup');
        await waitFor(t, (s) => s.art.pending === 0, 6000, 'setup art settled');
        await t.page.focus('#seat-name-0');
        await t.waitFrames(2);
        const setupInfo = await t.page.evaluate(() => ({
          seat0Canvas: document.querySelectorAll('#scene-setup .seat')[0]?.querySelector('canvas.tok')?.dataset.shape || null,
          seat1Img: !!document.querySelectorAll('#scene-setup .seat')[1]?.querySelector('img.tok.pawn'),
          activeId: document.activeElement?.id || null,
        }));
        t.equal(setupInfo.seat0Canvas, 'circle', 'Setup seat 0 uses vector circle fallback when pawn-circle fails');
        t.equal(setupInfo.seat1Img, true, 'Setup seat 1 keeps healthy pawn-square image');
        t.equal(setupInfo.activeId, 'seat-name-0', 'Setup focus preserved');
        t.equal(await brokenImgs(t.page), [], 'no broken images in Setup');

        // Start Trail, move to Bathhouse Row landmark (node 5), answer correctly for stamp-row + feedback
        await soloGame(t, { seed: 7, settings: { motion: 'reduced', seenCoach: true, theme: 'light' }, players: [H1, { kind: 'human', name: 'Bo' }] });
        await waitFor(t, (s) => s.art.pending === 0, 8000, 'trail art settled');
        await t.waitForStable(4000);
        const buildsBefore = (await t.state()).ui.cacheBuilds;

        // Verify panel turn header uses vector fallback for Ada (circle) and healthy img for Bo (square), and .here keeps place text
        const panelInfo = await t.page.evaluate(() => ({
          turnCanvas: document.querySelector('#panel .turn canvas.tok')?.dataset.shape || null,
          roster0Canvas: document.querySelectorAll('#panel .players .pl')[0]?.querySelector('canvas.tok')?.dataset.shape || null,
          roster1Img: !!document.querySelectorAll('#panel .players .pl')[1]?.querySelector('img.tok.pawn'),
          hereNoArt: document.querySelector('#panel .here')?.classList.contains('no-art'),
          hereText: document.querySelector('#panel .here figcaption strong')?.textContent || '',
        }));
        t.equal(panelInfo.turnCanvas, 'circle', 'Play turn header falls back to vector circle');
        t.equal(panelInfo.roster0Canvas, 'circle', 'Roster seat 0 falls back to vector circle');
        t.equal(panelInfo.roster1Img, true, 'Roster seat 1 keeps healthy pawn-square image');
        t.equal(panelInfo.hereNoArt, true, 'here-card marks no-art when land-row fails');
        t.expect(panelInfo.hereText.includes('Arlington Lawn'), 'here-card retains named place');

        // Move to node 5 (Quapaw Bathhouse landmark, Places & Landmarks -> district row) and answer correctly
        await t.game('setState', { trail: { players: [{ node: 4 }, { node: 0 }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await t.game('act', 'choose', 5);
        await t.game('act', 'finishAnim');
        const qState = await phase(t, 'question');
        await t.game('act', 'answer', qState.question.correctIndex);
        await phase(t, 'feedback');
        await waitFor(t, (s) => s.art.pending === 0, 4000, 'feedback settled');

        const fbInfo = await t.page.evaluate(() => ({
          slamCanvas: document.querySelector('.slam canvas.stampc')?.dataset.d || null,
          slamImg: !!document.querySelector('.slam img.stampimg'),
          hasExpl: (document.querySelector('.fb .expl')?.textContent || '').trim().length > 5,
          hasSrc: (document.querySelector('.fb .src')?.textContent || '').includes('Source:'),
          hasBannerImg: !!document.querySelector('.qbanner img'),
        }));
        t.equal(fbInfo.slamCanvas, 'row', 'failed stamp-row renders vector canvas.stampc in feedback slam');
        t.equal(fbInfo.slamImg, false, 'no broken stampimg in feedback slam');
        t.expect(fbInfo.hasExpl && fbInfo.hasSrc, 'feedback retains exact lesson and source when banner fails');
        t.equal(await brokenImgs(t.page), [], 'no broken images on feedback card');

        // Continue and open Passport: stamp-row is vector canvas.stampc while other stamps stay healthy img.stampimg
        await t.game('act', 'continue');
        await phase(t, 'roll');
        await t.game('act', 'ui', 'passport');
        await waitFor(t, (s) => s.ui.modal === 'passport' && s.art.pending === 0, 4000, 'passport open');
        await t.waitForStable(4000);
        const ppInfo = await t.page.evaluate(() => ({
          rowCanvas: !!document.querySelector('#modal .stamps canvas.stampc[data-d="row"]'),
          healthyImgs: [...document.querySelectorAll('#modal .stamps img.stampimg')].filter((i) => i.complete && i.naturalWidth > 0).length,
          focusKey: document.activeElement?.dataset.key || null,
        }));
        t.equal(ppInfo.rowCanvas, true, 'Passport uses vector fallback for failed stamp-row');
        t.equal(ppInfo.healthyImgs, 7, 'Passport keeps the other 7 healthy stamp images');
        t.equal(ppInfo.focusKey, 'close-modal:', 'Passport focus remains on Close');
        t.equal(await brokenImgs(t.page), [], 'no broken images in Passport');

        const finalState = await t.state();
        t.equal(counts, { 'pawn-circle': 1, 'stamp-row': 1, 'land-row': 1 }, 'each failed key requested once with zero retries');
        t.equal(finalState.art.states['pawn-circle'], 'failed', 'pawn-circle state is failed');
        t.equal(finalState.art.states['stamp-row'], 'failed', 'stamp-row state is failed');
        t.equal(finalState.art.states['land-row'], 'failed', 'land-row state is failed');
        t.equal(finalState.ui.cacheBuilds, buildsBefore, 'no unrelated terrain cache rebuild from DOM image failures');
        t.expect(await t.waitForStable(2000), 'game reaches idle cleanly after failures');
        t.equal(pageErrors, [], 'zero uncaught page errors');
      } finally {
        t.page.off('pageerror', onErr);
        await t.page.unroute('**/assets/pawn-circle.webp', rPawn);
        await t.page.unroute('**/assets/stamp-row.webp', rStamp);
        await t.page.unroute('**/assets/land-row.webp', rBanner);
      }
    },
  },
  {
    name: 'W3-S1-08 rejected decode settles as failed (never ready) and keeps matching fallback',
    async run(t) {
      await t.page.addInitScript(() => {
        const orig = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = function () {
          if (/pawn-diamond\.webp|token-diamond\.webp/.test(this.src || '')) {
            return Promise.reject(new DOMException('corrupt test decode', 'EncodingError'));
          }
          return orig ? orig.call(this) : Promise.resolve();
        };
      });
      await t.reload();
      await soloGame(t, {
        seed: 7,
        settings: { motion: 'reduced', seenCoach: true, passScreen: false },
        players: [
          { kind: 'human', name: 'Ada' },
          { kind: 'human', name: 'Bo' },
          { kind: 'human', name: 'Cy' },
          { kind: 'human', name: 'Di' },
        ],
      });
      const s = await waitFor(t, (x) => x.art.pending === 0, 8000, 'art settled with decode rejections');
      t.equal(s.art.states['pawn-diamond'], 'failed', 'decode rejection marks pawn-diamond failed');
      t.equal(s.art.states['token-diamond'], 'failed', 'decode rejection marks token-diamond failed');
      t.expect(!s.art.loaded.includes('pawn-diamond') && !s.art.loaded.includes('token-diamond'), 'rejected decodes excluded from loaded');
      t.expect(s.art.failed.includes('pawn-diamond') && s.art.failed.includes('token-diamond'), 'rejected decodes recorded in failed');
      const seat3 = await t.page.evaluate(() => ({
        canvasShape: document.querySelectorAll('#panel .players .pl')[3]?.querySelector('canvas.tok')?.dataset.shape || null,
        broken: [...document.querySelectorAll('img')].filter((i) => !i.complete || i.naturalWidth === 0).length,
      }));
      t.equal(seat3.canvasShape, 'diamond', 'seat 3 renders vector diamond fallback after decode rejection');
      t.equal(seat3.broken, 0, 'zero broken images after decode rejection');
      await t.waitForStable(4000);
      t.expect(await t.game('isIdle'), 'isIdle true after decode rejection');
    },
  },
  {
    name: 'W6-S6-04 assets_fail_notifies_once_and_skips_post_fail_decode [node]: fail() detaches listeners, skips post-fail decode(), and notifies onLoad strictly once across load, mid-decode, and error races',
    node: true,
    async run() {
      const [{ default: assert }, { spawnSync }, { fileURLToPath }] = await Promise.all([
        import('node:assert/strict'),
        import('node:child_process'),
        import('node:url'),
      ]);
      const repo = fileURLToPath(new URL('..', import.meta.url));
      const script = `
        import { pathToFileURL } from 'node:url';
        globalThis.ASSET_MANIFEST = { 'token-circle': 1, 'stamp-row': 1, 'pawn-circle': 1 };
        const imgs = [];
        class FakeImage {
          constructor() {
            this.listeners = { load: new Set(), error: new Set() };
            this.naturalWidth = 0; this.naturalHeight = 0;
            this.complete = false; this.src = '';
            this.decodeCalls = 0; this.decodeDeferred = null;
            imgs.push(this);
          }
          getAttribute(k) { return k === 'src' ? this.src : null; }
          addEventListener(type, fn) { (this.listeners[type] ||= new Set()).add(fn); }
          removeEventListener(type, fn) { this.listeners[type]?.delete(fn); }
          dispatch(type) {
            for (const fn of [...(this.listeners[type] || [])]) {
              this.listeners[type].delete(fn);
              fn();
            }
          }
          decode() {
            this.decodeCalls++;
            if (this.holdDecode) return new Promise((res, rej) => { this.decodeDeferred = { res, rej }; });
            return Promise.resolve();
          }
        }
        globalThis.Image = FakeImage;
        const Assets = await import(pathToFileURL(process.cwd() + '/src/js/assets.js').href);
        const events = [];
        Assets.onLoad((n, ok) => events.push([n, ok]));

        // Case A: fail() while pending, then delayed load + error arrive
        const pA = Assets.load('token-circle');
        const imA = imgs[imgs.length - 1];
        const pendingBeforeA = Assets.ART.pending;
        Assets.fail('token-circle');
        imA.naturalWidth = 64; imA.naturalHeight = 64; imA.complete = true;
        imA.dispatch('load');
        imA.dispatch('error');
        await new Promise((r) => setTimeout(r, 10));
        const resA = await Promise.race([pA, new Promise((r) => setTimeout(() => r('STUCK'), 40))]);
        const caseA = {
          pendingBefore: pendingBeforeA,
          pendingAfter: Assets.ART.pending,
          state: Assets.status('token-circle'),
          decodeCalls: imA.decodeCalls,
          remainingLoadListeners: imA.listeners.load.size,
          remainingErrorListeners: imA.listeners.error.size,
          events: events.filter(([n]) => n === 'token-circle'),
          resolved: resA,
        };

        // Case B: load starts decode(), fail() fires mid-decode, then decode() resolves late
        const pB = Assets.load('stamp-row');
        const imB = imgs[imgs.length - 1];
        imB.holdDecode = true; imB.naturalWidth = 64; imB.naturalHeight = 64; imB.complete = true;
        imB.dispatch('load');
        Assets.fail('stamp-row');
        imB.decodeDeferred.res();
        await new Promise((r) => setTimeout(r, 10));
        const resB = await Promise.race([pB, new Promise((r) => setTimeout(() => r('STUCK'), 40))]);
        const caseB = {
          pendingAfter: Assets.ART.pending,
          state: Assets.status('stamp-row'),
          events: events.filter(([n]) => n === 'stamp-row'),
          resolved: resB,
        };

        // Case C: observe() + capture-phase fail() before target-phase error
        const imC = new FakeImage(); imC.src = 'assets/pawn-circle.webp';
        const pC = Assets.observe(imC, 'pawn-circle');
        Assets.fail('pawn-circle');
        imC.dispatch('error');
        await new Promise((r) => setTimeout(r, 10));
        const resC = await Promise.race([pC, new Promise((r) => setTimeout(() => r('STUCK'), 40))]);
        const caseC = {
          pendingAfter: Assets.ART.pending,
          state: Assets.status('pawn-circle'),
          decodeCalls: imC.decodeCalls,
          events: events.filter(([n]) => n === 'pawn-circle'),
          resolved: resC,
        };
        console.log(JSON.stringify({ caseA, caseB, caseC }));
      `;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: repo, encoding: 'utf8', timeout: 30000 });
      assert.equal(r.status, 0, 'assets unit script exited 0: ' + r.stderr);
      const { caseA, caseB, caseC } = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());

      assert.equal(caseA.pendingBefore, 1, 'Case A: pending was 1 while in-flight');
      assert.equal(caseA.pendingAfter, 0, 'Case A: pending is 0 after fail + late load');
      assert.equal(caseA.state, 'failed', 'Case A: state stays failed');
      assert.equal(caseA.decodeCalls, 0, 'Case A: im.decode() never called after fail()');
      assert.equal(caseA.remainingLoadListeners, 0, 'Case A: load listener detached');
      assert.equal(caseA.remainingErrorListeners, 0, 'Case A: error listener detached');
      assert.deepEqual(caseA.events, [['token-circle', false]], 'Case A: onLoad listener notified strictly once');
      assert.equal(caseA.resolved, null, 'Case A: load() promise resolves to null instead of hanging');

      assert.equal(caseB.pendingAfter, 0, 'Case B: pending stays 0 after mid-decode fail + late resolve');
      assert.equal(caseB.state, 'failed', 'Case B: state stays failed');
      assert.deepEqual(caseB.events, [['stamp-row', false]], 'Case B: onLoad listener notified strictly once');
      assert.equal(caseB.resolved, null, 'Case B: promise resolves cleanly to null');

      assert.equal(caseC.pendingAfter, 0, 'Case C: pending stays 0 after capture fail + error');
      assert.equal(caseC.state, 'failed', 'Case C: state stays failed');
      assert.equal(caseC.decodeCalls, 0, 'Case C: decode never called');
      assert.deepEqual(caseC.events, [['pawn-circle', false]], 'Case C: onLoad listener notified strictly once');
      assert.equal(caseC.resolved, null, 'Case C: observe() promise resolves cleanly to null');
    },
  },
  {
    name: 'W6-S6-04 assets_fail_notifies_once_and_skips_post_fail_decode [browser]: failing an in-flight intercepted WebP skips post-fail decode() and keeps failed state',
    async run(t) {
      let releaseToken = null;
      const routeHandler = async (route) => {
        await new Promise((r) => { releaseToken = r; });
        await route.continue();
      };
      await t.page.addInitScript(() => {
        window.__w10DecodeCalls = [];
        const orig = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = function () {
          window.__w10DecodeCalls.push(this.src || '');
          return orig ? orig.call(this) : Promise.resolve();
        };
      });
      await t.page.route('**/assets/token-circle.webp', routeHandler);
      try {
        await t.reload();
        await t.game('setState', { settings: { motion: 'reduced', seenCoach: true, theme: 'light' } });
        await t.game('newGame', { mode: 'trail', seed: 7, players: [H1] });
        await t.page.waitForFunction(() => {
          const a = __game.getState().art;
          return a.pending === 1 && a.states['token-circle'] === 'pending' && a.states['board-day-lo'] === 'ready';
        }, null, { timeout: 8000 });

        // Trigger Assets.fail('token-circle') via the real DOM error capture listener while token-circle is pending
        await t.page.evaluate(() => {
          const probe = document.createElement('img');
          probe.dataset.art = 'token-circle';
          document.body.appendChild(probe);
          probe.dispatchEvent(new Event('error'));
        });
        const afterFail = await t.state();
        t.equal(afterFail.art.pending, 0, 'ART.pending drops to 0 immediately on fail');
        t.equal(afterFail.art.states['token-circle'], 'failed', 'token-circle marked failed');

        // Release the intercepted response and let the browser finish loading the image
        const respDone = t.page.waitForResponse((r) => r.url().includes('/assets/token-circle.webp'), { timeout: 6000 });
        releaseToken();
        await respDone;
        await t.waitFrames(8);

        const final = await t.page.evaluate(() => ({
          art: window.__game.getState().art,
          idle: window.__game.isIdle(),
          decodes: window.__w10DecodeCalls.filter((u) => u.includes('token-circle.webp')),
        }));
        t.equal(final.decodes.length, 0, `im.decode() never called for failed token-circle.webp (got ${final.decodes.length})`);
        t.equal(final.art.pending, 0, 'ART.pending remains 0 after delayed load');
        t.equal(final.art.states['token-circle'], 'failed', 'token-circle remains failed');
        t.equal(final.art.loaded.includes('token-circle'), false, 'token-circle never promoted to loaded');
        t.equal(final.idle, true, 'isIdle remains true');
      } finally {
        releaseToken?.();
        await t.page.unroute('**/assets/token-circle.webp', routeHandler);
      }
    },
  },
];
