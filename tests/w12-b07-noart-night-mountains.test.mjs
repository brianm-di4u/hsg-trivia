// WF-7 Wave 12 Batch W12-B07 regression tests for W6-S4-04 (noart_night_mountain_labels_use_light_ink):
// On ?art=0 Night vector boards, 'North Mountain' and 'West Mountain' render in crisp light ink
// (matching 'CENTRAL AVENUE') with a subtle dark backing stroke and >= 4.5:1 foreground-to-ground
// contrast rather than dark #1B1824 ink inside a muddy pale-grey halo, while Day/Dusk/painted modes
// remain unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const PROOF_DIR = process.env.W12_B07_PROOF_DIR || '';

async function maybeShot(page, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

function parseRgb(str) {
  const m = String(str || '').match(/(\d+(?:\.\d+)?)/g);
  if (!m || m.length < 3) return null;
  return [Number(m[0]), Number(m[1]), Number(m[2])];
}

function relLum([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg, bg) {
  const l1 = relLum(fg), l2 = relLum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

async function installTextSpy(page) {
  await page.evaluate(() => {
    if (window.__mtnSpyInstalled) { window.__mtnDraws = []; return; }
    window.__mtnSpyInstalled = true;
    window.__mtnDraws = [];
    const origFill = CanvasRenderingContext2D.prototype.fillText;
    const origStroke = CanvasRenderingContext2D.prototype.strokeText;
    const want = (t) => t === 'North Mountain' || t === 'West Mountain' || /C\s*E\s*N\s*T\s*R\s*A\s*L/.test(t);
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (want(text)) window.__mtnDraws.push({ op: 'fill', text, fill: String(this.fillStyle), stroke: String(this.strokeStyle), lw: this.lineWidth });
      return origFill.call(this, text, x, y, ...rest);
    };
    CanvasRenderingContext2D.prototype.strokeText = function (text, x, y, ...rest) {
      if (want(text)) window.__mtnDraws.push({ op: 'stroke', text, fill: String(this.fillStyle), stroke: String(this.strokeStyle), lw: this.lineWidth });
      return origStroke.call(this, text, x, y, ...rest);
    };
  });
}

async function sampleLabelRegion(page, wx, wy, hw, hh, bgDy) {
  return page.evaluate(({ wx, wy, hw, hh, bgDy }) => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const dpr = cv.width / br.width;
    const g = window.__game.act('geo');
    const s = Math.min(br.width / g.w, br.height / g.h) * 0.985;
    const w2p = (x, y) => [
      Math.round(((x - g.w / 2) * s + br.width / 2) * dpr),
      Math.round(((y - g.h / 2) * s + br.height / 2) * dpr),
    ];
    const [x0, y0] = w2p(wx - hw, wy - hh);
    const [x1, y1] = w2p(wx + hw, wy + hh);
    const lx = Math.max(0, Math.min(x0, x1));
    const ly = Math.max(0, Math.min(y0, y1));
    const rw = Math.max(4, Math.min(cv.width - lx, Math.abs(x1 - x0)));
    const rh = Math.max(4, Math.min(cv.height - ly, Math.abs(y1 - y0)));
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(lx, ly, rw, rh).data;

    const [bx, by] = w2p(wx, wy + bgDy);
    const bd = ctx.getImageData(Math.max(0, bx - 6), Math.max(0, by - 2), 12, 5).data;
    let brSum = 0, bgSum = 0, bbSum = 0, bn = 0;
    for (let i = 0; i < bd.length; i += 4) {
      brSum += bd[i]; bgSum += bd[i + 1]; bbSum += bd[i + 2]; bn++;
    }
    const ground = [Math.round(brSum / bn), Math.round(bgSum / bn), Math.round(bbSum / bn)];
    const groundLum = 0.2126 * ground[0] + 0.7152 * ground[1] + 0.0722 * ground[2];

    const bright = [];
    for (let i = 0; i < d.length; i += 4) {
      const L = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      if (L >= 115) bright.push({ L, rgb: [d[i], d[i + 1], d[i + 2]] });
    }
    bright.sort((a, b) => b.L - a.L);
    const topSlice = bright.slice(0, Math.max(1, Math.min(24, Math.ceil(bright.length * 0.2))));
    const peakFg = topSlice.length
      ? [
        Math.round(topSlice.reduce((s, p) => s + p.rgb[0], 0) / topSlice.length),
        Math.round(topSlice.reduce((s, p) => s + p.rgb[1], 0) / topSlice.length),
        Math.round(topSlice.reduce((s, p) => s + p.rgb[2], 0) / topSlice.length),
      ]
      : ground;
    return { ground, groundLum: +groundLum.toFixed(1), peakFg, brightPx: bright.length };
  }, { wx, wy, hw, hh, bgDy });
}

export const tests = [
  {
    name: 'W6-S4-04 noart_night_mountain_labels_use_light_ink: ?art=0 Night renders North Mountain and West Mountain in crisp light ink matching CENTRAL AVENUE (>= 4.5:1) with subtle dark backing stroke while Day stays unchanged',
    url: 'index.html?art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await soloGame(t, {
        seed: 404,
        target: 4,
        players: [H1],
        settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 8000, 'noart day ready');
      if ((await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'fit', 3000, 'fit cam');
      }
      await t.waitFrames(3);

      // Install canvas text spy and switch to Night -> captures fresh ?art=0 Night drawPlates() calls.
      await installTextSpy(page);
      await t.game('setState', { settings: { theme: 'dark' } });
      await waitFor(t, (s) => s.ui.theme === 'dark', 4000, 'noart night theme');
      await t.waitFrames(4);

      const nightDraws = await page.evaluate(() => window.__mtnDraws.slice());
      const northFill = nightDraws.find((d) => d.op === 'fill' && d.text === 'North Mountain');
      const northStroke = nightDraws.find((d) => d.op === 'stroke' && d.text === 'North Mountain');
      const westFill = nightDraws.find((d) => d.op === 'fill' && d.text === 'West Mountain');
      const westStroke = nightDraws.find((d) => d.op === 'stroke' && d.text === 'West Mountain');
      const streetFill = nightDraws.find((d) => d.op === 'fill' && /C\s*E\s*N\s*T\s*R\s*A\s*L/.test(d.text));

      const north = await sampleLabelRegion(page, 122, 212, 58, 9, -18);
      const west = await sampleLabelRegion(page, 744, 792, 58, 9, 18);
      const crNorth = contrastRatio(north.peakFg, north.ground);
      const crWest = contrastRatio(west.peakFg, west.ground);
      t.log(`${t.viewport} ?art=0 Night styles=${JSON.stringify({ northFill, northStroke, westFill, westStroke, streetFill })} pixels=${JSON.stringify({ north: { ...north, cr: +crNorth.toFixed(2) }, west: { ...west, cr: +crWest.toFixed(2) } })}`);

      await maybeShot(page, `w12b07-s404-noart-night-${t.viewport}`);

      // 1. Mountain fill ink on ?art=0 Night matches CENTRAL AVENUE light parchment ink (NOT dark #1B1824).
      t.expect(!!northFill && !!westFill && !!streetFill, `${t.viewport}: captured fillText for North Mountain, West Mountain, and CENTRAL AVENUE`);
      t.equal(northFill.fill, streetFill.fill, `${t.viewport}: North Mountain fillStyle matches CENTRAL AVENUE light ink (${northFill.fill} === ${streetFill.fill})`);
      t.equal(westFill.fill, streetFill.fill, `${t.viewport}: West Mountain fillStyle matches CENTRAL AVENUE light ink (${westFill.fill} === ${streetFill.fill})`);
      const nfRgb = parseRgb(northFill.fill), wfRgb = parseRgb(westFill.fill);
      t.expect(nfRgb && relLum(nfRgb) >= 0.5, `${t.viewport}: North Mountain fill ink is light parchment (${northFill.fill})`);
      t.expect(wfRgb && relLum(wfRgb) >= 0.5, `${t.viewport}: West Mountain fill ink is light parchment (${westFill.fill})`);

      // 2. Subtle dark backing stroke replaces the muddy pale-grey halo.
      const nsRgb = parseRgb(northStroke?.stroke), wsRgb = parseRgb(westStroke?.stroke);
      t.expect(nsRgb && relLum(nsRgb) <= 0.05, `${t.viewport}: North Mountain uses dark backing stroke instead of pale halo (${northStroke?.stroke})`);
      t.expect(wsRgb && relLum(wsRgb) <= 0.05, `${t.viewport}: West Mountain uses dark backing stroke instead of pale halo (${westStroke?.stroke})`);

      // 3. Rendered canvas foreground achieves >= 4.5:1 contrast over dark slate ground.
      t.expect(north.brightPx >= (mobile ? 12 : 40), `${t.viewport}: North Mountain renders crisp light glyphs (${north.brightPx} px)`);
      t.expect(west.brightPx >= (mobile ? 12 : 40), `${t.viewport}: West Mountain renders crisp light glyphs (${west.brightPx} px)`);
      t.expect(crNorth >= 4.5, `${t.viewport}: North Mountain rendered contrast >= 4.5:1 (${crNorth.toFixed(2)}:1)`);
      t.expect(crWest >= 4.5, `${t.viewport}: West Mountain rendered contrast >= 4.5:1 (${crWest.toFixed(2)}:1)`);

      // 4. Switching back to ?art=0 Day preserves dark ink over warm parchment halo unchanged.
      await page.evaluate(() => { window.__mtnDraws = []; });
      await t.game('setState', { settings: { theme: 'light' } });
      await waitFor(t, (s) => s.ui.theme === 'light', 4000, 'noart day theme');
      await t.waitFrames(4);
      const dayDraws = await page.evaluate(() => window.__mtnDraws.slice());
      const dayNorthFill = dayDraws.find((d) => d.op === 'fill' && d.text === 'North Mountain');
      const dayNorthStroke = dayDraws.find((d) => d.op === 'stroke' && d.text === 'North Mountain');
      const dnfRgb = parseRgb(dayNorthFill?.fill), dnsRgb = parseRgb(dayNorthStroke?.stroke);
      t.expect(dnfRgb && relLum(dnfRgb) <= 0.08, `${t.viewport}: ?art=0 Day North Mountain keeps dark ink (${dayNorthFill?.fill})`);
      t.expect(dnsRgb && relLum(dnsRgb) >= 0.7, `${t.viewport}: ?art=0 Day North Mountain keeps light parchment halo (${dayNorthStroke?.stroke})`);
    },
  },
];
