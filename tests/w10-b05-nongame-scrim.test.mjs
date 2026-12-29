// WF-7 Wave 10 Batch W10-B05 regression tests for W6-S4-05 (non_game_backdrop_recedes_cleanly, CD-WF6-37):
// 1. body:not(.scene-game) #stage::after uses pure zero-blur CSS compositing (backdrop-filter: none)
//    with raised scrim opacity (0.78-0.85) / radial vignette and near-opaque .page-card backing (>= 0.99).
// 2. Exposed Day board margins flanking Title, Setup, Trail Record, and Win cards drop in lum_avg
//    by >= 25% vs the underlying un-scrimmed board canvas (with Dark margins cleanly receded too).
// 3. Live scene-game Day and Night boards apply ZERO non-game scrim (body.scene-game #stage::after
//    inactive, screen vs canvas luminance delta <= 1.0 lum, LEGACY-CD-WF2-02 / LEGACY-CD-WF6-02).
// 4. Software-Chromium (HS_GPU=0) full-motion Win confetti holds >= 59 fps with 0 frames > 33 ms (CD-WF6-37).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const STAMPS_6 = ['History', 'Sports', 'People', 'Food & Culture', 'Places & Landmarks', 'Entertainment'];

async function maybeShot(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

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
          max: d.length ? +d[d.length - 1].toFixed(1) : null,
          over33ms: d.filter((x) => x > 33.4).length,
        });
      }
    };
    requestAnimationFrame(tick);
  }), ms);
}

// Compare rendered viewport screenshot pixels against underlying #board canvas pixels on the exact
// same exposed margin strips flanking the active centered .page-card (or open board in scene-game).
async function measureMarginDimming(page, sceneSel) {
  const buf = await page.screenshot({ type: 'png' });
  const b64 = buf.toString('base64');
  return page.evaluate(async ({ b64, sceneSel }) => {
    const im = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = `data:image/png;base64,${b64}`;
    });
    const scv = document.createElement('canvas');
    scv.width = im.naturalWidth; scv.height = im.naturalHeight;
    const sctx = scv.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(im, 0, 0);

    const st = document.querySelector('#stage').getBoundingClientRect();
    const bcv = document.querySelector('#board');
    const bctx = bcv.getContext('2d', { willReadFrequently: true });
    const dpr = bcv.width / Math.max(1, st.width);

    const card = sceneSel ? document.querySelector(`${sceneSel} .page-card`) : null;
    const cr = card ? card.getBoundingClientRect() : null;
    const rects = cr
      ? [
          { x: Math.round(st.left + 16), y: Math.round(st.top + 24), w: Math.max(24, Math.floor(cr.left - st.left - 36)), h: Math.round(st.height - 48) },
          { x: Math.round(cr.right + 20), y: Math.round(st.top + 24), w: Math.max(24, Math.floor(st.right - cr.right - 36)), h: Math.round(st.height - 48) },
        ]
      : [
          { x: Math.round(st.left + 40), y: Math.round(st.top + 80), w: Math.round(st.width * 0.3), h: Math.round(st.height * 0.6) },
        ];

    const lumOf = (data) => {
      let s = 0, n = 0;
      for (let i = 0; i < data.length; i += 4) {
        s += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        n++;
      }
      return s / Math.max(1, n);
    };

    let rawSum = 0, scrSum = 0, areaSum = 0;
    for (const r of rects) {
      if (r.w <= 0 || r.h <= 0) continue;
      const scrD = sctx.getImageData(r.x, r.y, r.w, r.h).data;
      const bx = Math.max(0, Math.round((r.x - st.left) * dpr));
      const by = Math.max(0, Math.round((r.y - st.top) * dpr));
      const bw = Math.min(bcv.width - bx, Math.max(1, Math.round(r.w * dpr)));
      const bh = Math.min(bcv.height - by, Math.max(1, Math.round(r.h * dpr)));
      const rawD = bctx.getImageData(bx, by, bw, bh).data;
      const a = r.w * r.h;
      rawSum += lumOf(rawD) * a;
      scrSum += lumOf(scrD) * a;
      areaSum += a;
    }
    const rawLum = rawSum / Math.max(1, areaSum);
    const scrLum = scrSum / Math.max(1, areaSum);
    const dropPct = rawLum > 0 ? ((rawLum - scrLum) / rawLum) * 100 : 0;

    const afterCs = getComputedStyle(document.querySelector('#stage'), '::after');
    const cardCs = card ? getComputedStyle(card) : null;
    const parseAlpha = (s) => {
      const m = String(s || '').match(/rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/i);
      if (m) return +m[1];
      if (/^rgb\(/i.test(String(s || ''))) return 1;
      return null;
    };
    return {
      rawLum: +rawLum.toFixed(2),
      scrLum: +scrLum.toFixed(2),
      dropPct: +dropPct.toFixed(1),
      afterContent: afterCs.content,
      afterOpacity: parseFloat(afterCs.opacity) || 0,
      afterBg: afterCs.backgroundImage !== 'none' ? afterCs.backgroundImage : afterCs.backgroundColor,
      afterBlur: afterCs.backdropFilter || afterCs.webkitBackdropFilter || 'none',
      cardBgAlpha: cardCs ? parseAlpha(cardCs.backgroundColor) : null,
    };
  }, { b64, sceneSel });
}

export const tests = [
  {
    name: 'W6-S4-05 non_game_backdrop_recedes_cleanly: zero-blur raised scrim drops Day margins >= 25% across Title/Setup/Record/Win, keeps scene-game Day/Night unchanged, and holds >= 59 fps / 0 >33ms on Win confetti',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      const pageErrors = [];
      const onErr = (e) => pageErrors.push(e.message);
      page.on('pageerror', onErr);

      try {
        for (const theme of ['light', 'dark']) {
          await soloGame(t, {
            seed: 1055,
            target: 6,
            players: [H1, { name: 'Miss Promenade', kind: 'ai', level: 'medium' }],
            settings: { motion: 'reduced', sound: false, theme, timer: 0, seenCoach: true, passScreen: false },
          });
          await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, `${theme} game ready`);
          if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
          await t.waitFrames(4);

          // 1. Live scene-game Day/Night: ZERO non-game scrim (LEGACY-CD-WF2-02 / LEGACY-CD-WF6-02)
          const gameM = await measureMarginDimming(page, null);
          t.log(`${theme} scene-game: ${JSON.stringify(gameM)}`);
          t.equal(gameM.afterContent, 'none', `${theme} scene-game: #stage::after inactive`);
          t.expect(Math.abs(gameM.rawLum - gameM.scrLum) <= 1.0,
            `${theme} scene-game: live board luminance matches canvas within +-1.0 lum (raw=${gameM.rawLum}, scr=${gameM.scrLum})`);

          // 2. Non-game scenes: Title, Setup, Trail Record (records), and Win
          const scenes = [
            { id: 'title', sel: '#scene-title' },
            { id: 'setup', sel: '#scene-setup' },
            { id: 'record', sel: '#scene-record' },
          ];
          for (const sc of scenes) {
            await t.game('scene', sc.id);
            await waitFor(t, (s) => s.scene === sc.id && s.art.pending === 0, 5000, `${theme} ${sc.id}`);
            await t.waitFrames(4);
            const m = await measureMarginDimming(page, sc.sel);
            t.log(`${theme} ${sc.id}: ${JSON.stringify(m)}`);
            t.equal(m.afterBlur, 'none', `${theme} ${sc.id}: ZERO backdrop-filter blur on #stage::after (CD-WF6-37)`);
            t.expect(m.afterOpacity >= 0.78 && m.afterOpacity <= 0.85,
              `${theme} ${sc.id}: #stage::after opacity ${m.afterOpacity} in [0.78, 0.85]`);
            t.expect(m.cardBgAlpha !== null && m.cardBgAlpha >= 0.99,
              `${theme} ${sc.id}: .page-card backing near-opaque (alpha=${m.cardBgAlpha} >= 0.99)`);
            t.expect(m.dropPct >= 25.0,
              `${theme} ${sc.id}: exposed board margins drop >= 25% vs un-scrimmed board (drop=${m.dropPct}%, raw=${m.rawLum} -> scr=${m.scrLum})`);
            if (sc.id === 'title') await maybeShot(page, `w10b05-s405-title-desktop-${theme}`);
          }

          // 3. Win scene
          await t.game('setState', {
            lastRecord: { best: [{ kind: 'fastest', target: 6, rounds: 11, prev: null }], earned: ['first-stamp'] },
            trail: {
              phase: 'over',
              winner: 0,
              round: 11,
              players: [
                { kind: 'human', name: 'Ada', node: 69, stamps: STAMPS_6, tickets: 6, correct: 7, answered: 8 },
                { kind: 'ai', name: 'Miss Promenade', level: 'medium', node: 21, stamps: STAMPS_6.slice(0, 4), tickets: 4, correct: 5, answered: 7 },
              ],
              final: [{ name: 'Miss Promenade', event: 'lose', text: 'My congratulations at the Top! Save me a bench by the spring.' }],
            },
          });
          await t.game('scene', 'win');
          await waitFor(t, (s) => s.scene === 'win' && s.art.pending === 0, 5000, `${theme} win`);
          await t.waitFrames(4);
          const winM = await measureMarginDimming(page, '#scene-win');
          t.log(`${theme} win: ${JSON.stringify(winM)}`);
          t.equal(winM.afterBlur, 'none', `${theme} win: ZERO backdrop-filter blur on #stage::after (CD-WF6-37)`);
          t.expect(winM.afterOpacity >= 0.78 && winM.afterOpacity <= 0.85,
            `${theme} win: #stage::after opacity ${winM.afterOpacity} in [0.78, 0.85]`);
          t.expect(winM.cardBgAlpha !== null && winM.cardBgAlpha >= 0.99,
            `${theme} win: .page-card backing near-opaque (alpha=${winM.cardBgAlpha} >= 0.99)`);
          t.expect(winM.dropPct >= 25.0,
            `${theme} win: exposed board margins drop >= 25% vs un-scrimmed board (drop=${winM.dropPct}%, raw=${winM.rawLum} -> scr=${winM.scrLum})`);
          await maybeShot(page, `w10b05-s405-win-desktop-${theme}`);
        }

        // 4. CD-WF6-37: Software-Chromium (HS_GPU=0) full-motion Win confetti holds >= 59 fps & 0 frames > 33 ms
        await t.game('setState', { settings: { motion: 'full', theme: 'light' } });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win' && s.art.pending === 0, 5000, 'full-motion win');
        await t.waitFrames(8);
        const pacing = await samplePacing(page, 2500);
        t.log(`win confetti pacing (HS_GPU=0): ${JSON.stringify(pacing)}`);
        t.expect(pacing.frames >= 120, `sampled full 2500 ms Win confetti window (${pacing.frames} frames)`);
        t.expect(pacing.fps >= 59.0, `Win confetti FPS ${pacing.fps} >= 59.0 (CD-WF6-37)`);
        t.equal(pacing.over33ms, 0, `Win confetti 0 frames > 33 ms (got ${pacing.over33ms}, max=${pacing.max} ms)`);
        t.equal(pageErrors, [], 'zero uncaught page errors');
      } finally {
        page.off('pageerror', onErr);
      }
    },
  },
];
