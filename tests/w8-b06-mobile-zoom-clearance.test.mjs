// WF-7 Wave 8 Batch W8-B06 regression test for W6-S4-06 (mobile_closeup_zoom_pill_compact_clearance):
// On portrait mobile (390x844 Day/Night and 320x568 Day) in Follow (Close-up) mode:
// 1. #btn-zoom keeps >= 44px touch height, exact 'Whole map' / 'Close-up' labels, compact width <= 92px,
//    and a translucent frosted surface (backdrop-filter blur + alpha < 0.94) with >= 4.5:1 text contrast
//    against worst-case backgrounds and the actual canvas pixels behind the control.
// 2. Follow framing biases downtown/summit camera center slightly upward in world space so Bathhouse Row
//    and Mountain Tower district scroll plates clear #btn-zoom rather than sitting under it.
// 3. Zero #toast overlap and 0px #stage / #btn-zoom reflow when toast dismisses (CD-WF6-26).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B06_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B06_SHOT_PREFIX || 'after';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

const hitRect = (a, b, pad = 0) =>
  a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad;

const overlapArea = (a, b) => {
  const w = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l));
  const h = Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  return w * h;
};

function parseRgba(str) {
  const s = String(str || '');
  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] == null ? 1 : Number(m[4]) };
  const c = s.match(/color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/i);
  if (c) return { r: Number(c[1]) * 255, g: Number(c[2]) * 255, b: Number(c[3]) * 255, a: c[4] == null ? 1 : Number(c[4]) };
  return null;
}

function relLum(r, g, b) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg, bg) {
  const l1 = relLum(fg.r, fg.g, fg.b);
  const l2 = relLum(bg.r, bg.g, bg.b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function blendOver(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  };
}

async function measureScene(page) {
  return page.evaluate(() => {
    const stage = document.querySelector('#stage').getBoundingClientRect();
    const btn = document.querySelector('#btn-zoom');
    const br = btn.getBoundingClientRect();
    const toast = document.querySelector('#toast');
    const tr = toast.getBoundingClientRect();
    const cs = getComputedStyle(btn);
    const geo = window.__game.act('geo');
    const zoomLocal = {
      l: br.left - stage.left,
      t: br.top - stage.top,
      r: br.right - stage.left,
      b: br.bottom - stage.top,
      w: br.width,
      h: br.height,
    };

    // Sample average canvas color directly behind #btn-zoom
    const c = document.querySelector('#board');
    const dpr = c.width / Math.max(1, stage.width);
    const ctx = c.getContext('2d');
    const x0 = Math.max(0, Math.floor(zoomLocal.l * dpr));
    const y0 = Math.max(0, Math.floor(zoomLocal.t * dpr));
    const x1 = Math.min(c.width, Math.ceil(zoomLocal.r * dpr));
    const y1 = Math.min(c.height, Math.ceil(zoomLocal.b * dpr));
    const img = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let i = 0; i < img.length; i += 4) {
      sr += img[i]; sg += img[i + 1]; sb += img[i + 2]; n++;
    }
    const underAvg = { r: sr / Math.max(1, n), g: sg / Math.max(1, n), b: sb / Math.max(1, n) };

    const plates = (geo.plateRects || []).map((p) => ({
      key: p.key,
      text: p.text,
      l: p.l, t: p.t, r: p.r, b: p.b,
    }));
    return {
      stage: { l: stage.left, t: stage.top, r: stage.right, b: stage.bottom, w: stage.width, h: stage.height },
      zoomScreen: { l: br.left, t: br.top, r: br.right, b: br.bottom, w: br.width, h: br.height },
      zoomLocal,
      toastOn: toast.classList.contains('on'),
      toastScreen: { l: tr.left, t: tr.top, r: tr.right, b: tr.bottom, w: tr.width, h: tr.height },
      text: btn.textContent.trim(),
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      opacity: parseFloat(cs.opacity) || 0,
      backdropFilter: cs.backdropFilter || cs.webkitBackdropFilter || 'none',
      plates,
      underAvg,
    };
  });
}

async function moveToNodeAndSettle(t, nodeId) {
  await t.game('setState', {
    trail: {
      phase: 'roll',
      roll: null,
      dests: [],
      players: [{ node: nodeId, stamps: ['Bathhouse Row', 'Central Avenue', 'Oaklawn', 'The Lakes', 'The Ballfields', 'Happy Hollow'] }],
    },
  });
  await t.waitFrames(4);
}

export const tests = [
  {
    name: 'W6-S4-06 mobile_closeup_zoom_pill_compact_clearance: portrait Follow-mode Whole map pill stays >=44px tall, <=92px wide, frosted >=4.5:1 contrast, zero toast shift, and clears Bathhouse Row & Mountain Tower scroll plates',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const baseUrl = page.url().split('?')[0];
      const configs = [
        { tag: '390x844-light', w: 390, h: 844, theme: 'light', rowNodes: [0, 4, 5, 15, 16], towerNodes: [63, 64, 69], shootRow: 15, shootTower: 69 },
        { tag: '390x844-dark', w: 390, h: 844, theme: 'dark', rowNodes: [0, 5, 15, 16], towerNodes: [63, 69], shootRow: 15, shootTower: null },
        { tag: '320x568-light', w: 320, h: 568, theme: 'light', rowNodes: [0, 4, 5, 6], towerNodes: [69], shootRow: 5, shootTower: null },
      ];

      const failures = [];
      const check = (cond, msg) => { if (!cond) failures.push(msg); };

      for (let i = 0; i < configs.length; i++) {
        const cfg = configs[i];
        if (i > 0) {
          await page.goto(baseUrl);
          await page.waitForFunction(() => !!window.__game, null, { timeout: 5000 });
        }
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await soloGame(t, {
          seed: 406,
          target: 6,
          players: [H1],
          settings: { timer: 0, motion: 'reduced', theme: cfg.theme, sound: false, seenCoach: true, textScale: 1 },
        });
        await phase(t, 'roll');
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Departure'), null, { timeout: 3000 });
        if ((await t.state()).ui.camera !== 'follow') {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === 'follow', 2000, `${cfg.tag}: follow cam`);
        }
        await t.waitFrames(4);

        // 1. Measure pill & toast lane clearance while Departure toast is visible
        const mToastOn = await measureScene(page);
        check(mToastOn.text === 'Whole map', `${cfg.tag}: exact Follow-mode label 'Whole map' (got '${mToastOn.text}')`);
        check(mToastOn.zoomScreen.h >= 44, `${cfg.tag}: #btn-zoom height >= 44px (got ${mToastOn.zoomScreen.h.toFixed(1)}px)`);
        check(mToastOn.zoomScreen.w <= 92, `${cfg.tag}: #btn-zoom compact width <= 92px (got ${mToastOn.zoomScreen.w.toFixed(1)}px)`);
        check(!hitRect(mToastOn.toastScreen, mToastOn.zoomScreen), `${cfg.tag}: #toast clears #btn-zoom`);
        check(!hitRect(mToastOn.toastScreen, mToastOn.stage), `${cfg.tag}: #toast clears #stage`);

        // Verify translucent frosted styling and >= 4.5:1 contrast over canvas & worst-case extremes
        const fg = parseRgba(mToastOn.color);
        const bg = parseRgba(mToastOn.backgroundColor);
        check(!!fg && !!bg, `${cfg.tag}: parsed computed color/bg (${mToastOn.color} on ${mToastOn.backgroundColor})`);
        if (fg && bg) {
          check(bg.a < 0.94 && bg.a >= 0.72, `${cfg.tag}: frosted translucent background alpha in [0.72, 0.94) (got ${bg.a.toFixed(3)})`);
          check(mToastOn.opacity >= 0.99, `${cfg.tag}: full-opacity crisp label text (got opacity=${mToastOn.opacity})`);
          check(String(mToastOn.backdropFilter).includes('blur('), `${cfg.tag}: frosted backdrop-filter blur active (got ${mToastOn.backdropFilter})`);

          const crUnder = contrastRatio(fg, blendOver(bg, mToastOn.underAvg));
          const crBlack = contrastRatio(fg, blendOver(bg, { r: 0, g: 0, b: 0 }));
          const crWhite = contrastRatio(fg, blendOver(bg, { r: 255, g: 255, b: 255 }));
          const crWorst = Math.min(crUnder, crBlack, crWhite);
          t.log(`${cfg.tag} pill`, JSON.stringify({
            w: +mToastOn.zoomScreen.w.toFixed(1),
            h: +mToastOn.zoomScreen.h.toFixed(1),
            bgAlpha: +bg.a.toFixed(3),
            opacity: mToastOn.opacity,
            backdropFilter: mToastOn.backdropFilter,
            crUnder: +crUnder.toFixed(2),
            crWorst: +crWorst.toFixed(2),
          }));
          check(crWorst >= 4.5, `${cfg.tag}: #btn-zoom text contrast >= 4.5:1 even over extreme backgrounds (worst=${crWorst.toFixed(2)}, actual=${crUnder.toFixed(2)})`);
        }

        // Dismiss toast by rolling and verify 0px shift on #stage and #btn-zoom
        await page.locator('[data-act="roll"]').click();
        await phase(t, ['choose', 'stuck']);
        await page.waitForFunction(() => !document.querySelector('#toast')?.classList.contains('on'), null, { timeout: 2000 });
        const mToastOff = await measureScene(page);
        check(Math.abs(mToastOn.stage.t - mToastOff.stage.t) <= 0.5, `${cfg.tag}: 0px #stage.top shift on toast dismiss`);
        check(Math.abs(mToastOn.zoomScreen.t - mToastOff.zoomScreen.t) <= 0.5, `${cfg.tag}: 0px #btn-zoom.top shift on toast dismiss`);

        // Toggle to Fit mode -> verify exact 'Close-up' label, >=44px tall, <=92px wide, then return to Follow
        await page.locator('#btn-zoom').click();
        await waitFor(t, (s) => s.ui.camera === 'fit', 2000, `${cfg.tag}: fit cam`);
        await t.waitFrames(3);
        const mFit = await measureScene(page);
        check(mFit.text === 'Close-up', `${cfg.tag}: exact Fit-mode label 'Close-up' (got '${mFit.text}')`);
        check(mFit.zoomScreen.h >= 44 && mFit.zoomScreen.w <= 92, `${cfg.tag}: Fit-mode #btn-zoom ${mFit.zoomScreen.w.toFixed(1)}x${mFit.zoomScreen.h.toFixed(1)}px stays >=44px tall & <=92px wide`);
        await page.locator('#btn-zoom').click();
        await waitFor(t, (s) => s.ui.camera === 'follow', 2000, `${cfg.tag}: back to follow cam`);

        // 2. Bathhouse Row scroll plate clearance across downtown Follow positions
        for (const nid of cfg.rowNodes) {
          await moveToNodeAndSettle(t, nid);
          const m = await measureScene(page);
          const rowPlate = m.plates.find((p) => p.text === 'Bathhouse Row');
          check(!!rowPlate, `${cfg.tag} N${nid}: Bathhouse Row plate present in geo.plateRects`);
          const area = rowPlate ? overlapArea(rowPlate, m.zoomLocal) : -1;
          t.log(`${cfg.tag} row N${nid}`, JSON.stringify({
            zoom: { l: +m.zoomLocal.l.toFixed(1), t: +m.zoomLocal.t.toFixed(1), r: +m.zoomLocal.r.toFixed(1), b: +m.zoomLocal.b.toFixed(1) },
            rowPlate: rowPlate && { l: +rowPlate.l.toFixed(1), t: +rowPlate.t.toFixed(1), r: +rowPlate.r.toFixed(1), b: +rowPlate.b.toFixed(1) },
            overlapPx2: +area.toFixed(1),
          }));
          if (nid === cfg.shootRow) await saveShot(page, `s406-row-${cfg.tag}`);
          check(area === 0, `${cfg.tag} N${nid}: Bathhouse Row scroll plate clears #btn-zoom (overlap=${area.toFixed(1)} px^2)`);
        }

        // 3. Mountain Tower scroll plate clearance near summit/spur Follow positions
        for (const nid of cfg.towerNodes) {
          await moveToNodeAndSettle(t, nid);
          const m = await measureScene(page);
          const towerPlate = m.plates.find((p) => p.text && p.text.includes('Mountain Tower'));
          check(!!towerPlate, `${cfg.tag} N${nid}: Mountain Tower plate present in geo.plateRects`);
          const area = towerPlate ? overlapArea(towerPlate, m.zoomLocal) : -1;
          t.log(`${cfg.tag} tower N${nid}`, JSON.stringify({
            zoom: { l: +m.zoomLocal.l.toFixed(1), t: +m.zoomLocal.t.toFixed(1), r: +m.zoomLocal.r.toFixed(1), b: +m.zoomLocal.b.toFixed(1) },
            towerPlate: towerPlate && { l: +towerPlate.l.toFixed(1), t: +towerPlate.t.toFixed(1), r: +towerPlate.r.toFixed(1), b: +towerPlate.b.toFixed(1) },
            overlapPx2: +area.toFixed(1),
          }));
          if (nid === cfg.shootTower) await saveShot(page, `s406-tower-${cfg.tag}`);
          check(area === 0, `${cfg.tag} N${nid}: Mountain Tower scroll plate clears #btn-zoom (overlap=${area.toFixed(1)} px^2)`);
        }
      }

      t.expect(failures.length === 0, `W6-S4-06 violations (${failures.length}):\n  - ${failures.join('\n  - ')}`);
    },
  },
];
