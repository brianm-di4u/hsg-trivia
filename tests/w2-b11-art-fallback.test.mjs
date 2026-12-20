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
];
