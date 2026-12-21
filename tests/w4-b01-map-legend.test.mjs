// WF-7 Wave 4 Batch W4-B01 — W2-P-N06 (w2p-map-legend):
// Complete map legend & credits strip and accessible #btn-zoom reserve nonintersecting space at fit
// across desktop, portrait, and landscape (with safe areas and Android edge guards) on both painted
// and fallback (?art=0) boards, without clipping or colliding with the compass, playable stops, or
// visible keyboard focus ring.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });
const GEO_JSON = JSON.parse(fs.readFileSync(REPO + '/data/board-geo.json', 'utf8'));
const COMPASS = GEO_JSON.slots.compass;

const hitRect = (a, b, pad = 0) => a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad;

async function measureFitLayout(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(({ compass }) => {
    const st = document.querySelector('#stage').getBoundingClientRect();
    const btn = document.querySelector('#btn-zoom');
    const zr = btn.getBoundingClientRect();
    const cs = getComputedStyle(btn);
    const geo = window.__game.act('geo');
    const cp = (geo.plates || []).find((p) => p.key === 'credits');
    const vw = document.documentElement.clientWidth || window.innerWidth || st.width;
    const android = document.documentElement.classList.contains('android');
    const edge = android ? 32 : 0;
    const gl = Math.max(0, edge - st.left);
    const gr = Math.max(0, edge - (vw - st.right));
    const s = Math.min((st.width - gl - gr) / geo.w, st.height / geo.h) * 0.985;
    const midX = st.left + st.width / 2 + (gl - gr) / 2;
    const midY = st.top + st.height / 2;
    const proj = (wx, wy) => [midX + (wx - geo.w / 2) * s, midY + (wy - geo.h / 2) * s];
    const [cl, ct] = proj(cp.x - cp.w / 2, cp.y - cp.h / 2);
    const [cr, cb] = proj(cp.x + cp.w / 2, cp.y + cp.h / 2);
    const [compl, compt] = proj(compass[0] - 28, compass[1] - 28);
    const [compr, compb] = proj(compass[0] + 28, compass[1] + 28);
    const credHitsNode = [];
    const zoomHitsNode = [];
    for (let i = 0; i < geo.nodes.length; i++) {
      const n = geo.nodes[i];
      const nl = n.x - n.r, nr = n.x + n.r, nt = n.y - n.r * geo.squash, nb = n.y + n.r * geo.squash;
      if (nl < cp.x + cp.w / 2 && nr > cp.x - cp.w / 2 && nt < cp.y + cp.h / 2 && nb > cp.y - cp.h / 2) credHitsNode.push(i);
      const [snl, snt] = proj(nl, nt);
      const [snr, snb] = proj(nr, nb);
      if (snl < zr.right + 4 && snr > zr.left - 4 && snt < zr.bottom + 4 && snb > zr.top - 4) zoomHitsNode.push(i);
    }
    return {
      vw,
      android,
      stage: { l: st.left, r: st.right, t: st.top, b: st.bottom, w: st.width, h: st.height },
      zoom: {
        l: zr.left, r: zr.right, t: zr.top, b: zr.bottom, w: zr.width, h: zr.height,
        text: btn.textContent.trim(),
        focused: document.activeElement === btn,
        focusVisible: btn.matches(':focus-visible'),
        outlineStyle: cs.outlineStyle,
        outlineWidth: parseFloat(cs.outlineWidth) || 0,
        outlineOffset: parseFloat(cs.outlineOffset) || 0,
        boxShadow: cs.boxShadow,
      },
      credBoard: { x: cp.x, y: cp.y, w: cp.w, h: cp.h, l: cp.x - cp.w / 2, r: cp.x + cp.w / 2, t: cp.y - cp.h / 2, b: cp.y + cp.h / 2 },
      credScreen: { l: cl, r: cr, t: ct, b: cb },
      compScreen: { l: compl, r: compr, t: compt, b: compb },
      credHitsNode,
      zoomHitsNode,
      boardW: geo.w,
      boardH: geo.h,
    };
  }, { compass: COMPASS });
}

function assertFitClear(t, m, label, { checkFocus = false } = {}) {
  t.expect(m.credBoard.w > 300 && m.credBoard.h >= 20, `${label}: full credits strip dimensions recorded (${m.credBoard.w.toFixed(1)}x${m.credBoard.h.toFixed(1)})`);
  t.expect(
    m.credBoard.l >= 4 && m.credBoard.r <= m.boardW - 4 && m.credBoard.t >= 4 && m.credBoard.b <= m.boardH - 4,
    `${label}: credits strip stays inside board bounds (${m.credBoard.l.toFixed(1)}..${m.credBoard.r.toFixed(1)}, ${m.credBoard.t.toFixed(1)}..${m.credBoard.b.toFixed(1)})`,
  );
  t.expect(
    m.credScreen.l >= m.stage.l - 0.5 && m.credScreen.r <= m.stage.r + 0.5 && m.credScreen.t >= m.stage.t - 0.5 && m.credScreen.b <= m.stage.b + 0.5,
    `${label}: projected credits strip stays inside #stage without clipping`,
  );
  t.expect(!hitRect(m.credScreen, m.zoom, 4), `${label}: credits strip clears #btn-zoom and focus ring`);
  t.expect(!hitRect(m.credScreen, m.compScreen, 0), `${label}: credits strip clears compass`);
  t.equal(m.credHitsNode.length, 0, `${label}: credits strip clears all 70 stops (${m.credHitsNode.join(',')})`);
  t.expect(!hitRect(m.zoom, m.compScreen, 4), `${label}: #btn-zoom clears compass`);
  t.equal(m.zoomHitsNode.length, 0, `${label}: #btn-zoom clears all 70 stops at fit (${m.zoomHitsNode.join(',')})`);
  t.expect(m.zoom.w >= 44 && m.zoom.h >= 44, `${label}: #btn-zoom meets 44x44 minimum (${m.zoom.w.toFixed(1)}x${m.zoom.h.toFixed(1)})`);
  t.expect(
    m.zoom.l >= m.stage.l + 4 - 0.5 && m.zoom.r <= m.stage.r - 4 + 0.5 && m.zoom.t >= m.stage.t + 4 - 0.5 && m.zoom.b <= m.stage.b - 4 + 0.5,
    `${label}: #btn-zoom leaves >= 4px inside #stage for unclipped focus ring`,
  );
  if (m.android) {
    t.expect(m.zoom.l >= 31.5 && m.vw - m.zoom.r >= 31.5, `${label}: #btn-zoom clears 32px Android Back strips (l=${m.zoom.l.toFixed(1)}, r=${(m.vw - m.zoom.r).toFixed(1)})`);
  }
  if (checkFocus) {
    t.equal(m.zoom.focused, true, `${label}: #btn-zoom holds keyboard focus`);
    t.equal(m.zoom.focusVisible, true, `${label}: #btn-zoom matches :focus-visible`);
    t.expect(m.zoom.outlineStyle !== 'none' && m.zoom.outlineWidth >= 2, `${label}: visible focus outline (${m.zoom.outlineStyle} ${m.zoom.outlineWidth}px)`);
    t.expect(m.zoom.boxShadow && m.zoom.boxShadow !== 'none', `${label}: focus halo box-shadow present`);
  }
}

export const tests = [
  node('W2-P-N06 CSS and drawPlates reserve nonintersecting space without forbidden bottom-left offset', () => {
    const mainCss = fs.readFileSync(REPO + '/src/styles/main.css', 'utf8');
    const feelCss = fs.readFileSync(REPO + '/src/styles/feel.css', 'utf8');
    const renderJs = fs.readFileSync(REPO + '/src/js/render.js', 'utf8');
    assert.ok(!/bottom:\s*8px;\s*left:\s*84px/i.test(mainCss + feelCss), 'forbids CD-WF6-05 desktop bottom-left 84px offset');
    assert.match(mainCss, /#board-tools\s*\{[^}]*right:\s*8px;[^}]*top:\s*8px;/, 'desktop #board-tools sits in upper-right clear corner');
    assert.match(mainCss, /#board-tools\s+\.btn\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/, '#board-tools .btn enforces 44x44 minimum');
    assert.ok(!/#board-tools\s*\{[^}]*bottom:\s*6px;[^}]*left:\s*6px;/.test(feelCss), 'mobile feel.css does not force #board-tools onto bottom-left compass/stops');
    assert.match(feelCss, /#board-tools\s*\{[^}]*top:\s*6px;[^}]*right:\s*6px;/, 'mobile #board-tools reserves upper-right corner');
    assert.match(renderJs, /function fitZoomBoardRect\(/, 'render.js projects #btn-zoom into fitted board space');
    assert.match(renderJs, /const zoomClear = zb \?/, 'drawPlates scores credits clearance against #btn-zoom');
    assert.equal(GEO_JSON.nodes.length, 70, 'all 70 board nodes preserved');
  }),

  {
    name: 'W2-P-N06 w2p-map-legend: painted and fallback boards keep complete legend, compass, stops, and zoom control clear across viewports, safe areas, zoom toggle, resize, and keyboard focus',
    reducedMotion: true,
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const cases = phone ? [
        { tag: 'portrait-320x568', w: 320, h: 568, insets: {} },
        { tag: 'portrait-390x844-safe', w: 390, h: 844, insets: { sat: '47px', sab: '34px' } },
        { tag: 'portrait-390x844-android', w: 390, h: 844, insets: { sat: '28px', sab: '24px' }, android: true },
        { tag: 'landscape-844x390-safe', w: 844, h: 390, insets: { sab: '21px', sal: '47px', sar: '47px' } },
        { tag: 'landscape-667x375-safe', w: 667, h: 375, insets: { sab: '21px', sal: '44px', sar: '44px' } },
        { tag: 'landscape-667x375-android-130', w: 667, h: 375, insets: { sab: '24px' }, android: true, textScale: 1.3 },
      ] : [
        { tag: 'desktop-1280x800', w: 1280, h: 800, insets: {} },
        { tag: 'desktop-1024x768', w: 1024, h: 768, insets: {} },
        { tag: 'desktop-761x800', w: 761, h: 800, insets: {} },
        { tag: 'desktop-1280x800-130', w: 1280, h: 800, insets: {}, textScale: 1.3 },
      ];

      for (const art of [true, false]) {
        const url = page.url().split('?')[0] + (art ? '' : '?art=0');
        await page.goto(url);
        await page.waitForFunction(() => !!window.__game);
        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true, textScale: 1 } });
        await t.waitIdle(10000);

        for (const c of cases) {
          await page.setViewportSize({ width: c.w, height: c.h });
          await page.evaluate(({ insets, android, textScale }) => {
            const root = document.documentElement.style;
            for (const k of ['sat', 'sab', 'sal', 'sar']) root.setProperty('--' + k, insets[k] || '0px');
            window.__game.backGuard({ android: !!android });
            window.__game.setState({ settings: { textScale: textScale || 1 } });
          }, c);
          if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
          await t.waitFrames(2);
          await page.waitForTimeout(260); // let post-inset ResizeObserver + render.js settleMs (150ms) finish before checking zoom toggle
          await t.waitForStable(8000);

          const mFit = await measureFitLayout(page);
          assertFitClear(t, mFit, `art=${art} ${c.tag} fit`);

          // Toggle zoom control and return to fit without unnecessary board cache rebuilds
          const builds0 = (await t.state()).ui.cacheBuilds;
          await page.locator('#btn-zoom').click();
          await waitFor(t, (s) => s.ui.camera === 'follow', 4000, `${c.tag} follow`);
          t.equal(await page.locator('#btn-zoom').innerText(), 'Whole map', `art=${art} ${c.tag}: zoomed label is Whole map`);
          await page.locator('#btn-zoom').click();
          await waitFor(t, (s) => s.ui.camera === 'fit', 4000, `${c.tag} return fit`);
          await t.waitForStable(8000);
          t.equal(await page.locator('#btn-zoom').innerText(), 'Close-up', `art=${art} ${c.tag}: fit label restored to Close-up`);
          t.equal((await t.state()).ui.cacheBuilds, builds0, `art=${art} ${c.tag}: toggling zoom causes 0 spurious board cache rebuilds`);

          const mAfter = await measureFitLayout(page);
          assertFitClear(t, mAfter, `art=${art} ${c.tag} post-toggle`);

          if (c.tag === 'desktop-1280x800' || c.tag === 'portrait-390x844-safe' || c.tag === 'landscape-667x375-safe') {
            await t.shot(`w4b01-${art ? 'art' : 'noart'}-${c.tag}`);
          }
        }

        // Repeat with keyboard focus on #btn-zoom (resize -> Tab/focus -> Enter toggle -> return to fit)
        await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 800 });
        await page.evaluate(() => {
          const root = document.documentElement.style;
          for (const k of ['sat', 'sab', 'sal', 'sar']) root.setProperty('--' + k, '0px');
          window.__game.backGuard({ android: false });
          window.__game.setState({ settings: { textScale: 1 } });
        });
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await page.waitForTimeout(220);
        await t.waitForStable(8000);
        // Move keyboard focus directly via real Tab cycle into #btn-zoom (first focusable inside #stage)
        await page.keyboard.press('Tab');
        let focusedZoom = await page.evaluate(() => document.activeElement?.id === 'btn-zoom');
        for (let i = 0; i < 12 && !focusedZoom; i++) {
          await page.keyboard.press('Tab');
          focusedZoom = await page.evaluate(() => document.activeElement?.id === 'btn-zoom');
        }
        t.equal(focusedZoom, true, `art=${art} ${phone ? 'mobile' : 'desktop'}: #btn-zoom reachable via keyboard Tab`);
        const mKey = await measureFitLayout(page);
        assertFitClear(t, mKey, `art=${art} ${phone ? 'mobile' : 'desktop'} keyboard-focus`, { checkFocus: true });
        await t.shot(`w4b01-${art ? 'art' : 'noart'}-${phone ? 'mobile' : 'desktop'}-focus`);

        await page.waitForTimeout(300);
        await page.keyboard.press('Enter');
        await waitFor(t, (s) => s.ui.camera === 'follow', 4000, 'keyboard Enter -> follow');
        await page.waitForTimeout(300); // respect main.js 250ms anti-double-confirm keyGuardMs
        await page.keyboard.press('Enter');
        await waitFor(t, (s) => s.ui.camera === 'fit', 4000, 'keyboard Enter -> fit');
        await t.waitForStable(8000);
        const mKeyReturn = await measureFitLayout(page);
        assertFitClear(t, mKeyReturn, `art=${art} ${phone ? 'mobile' : 'desktop'} keyboard-return`, { checkFocus: true });

        // Dynamic drawPlates reservation guard: even if #board-tools were placed in the bottom-right corner,
        // drawPlates detects the fitted zoom rect (on resize/measureZoom) and repositions/fits the credits strip
        // without intersecting #btn-zoom, the compass, or any playable stop.
        if (!phone) {
          await page.evaluate(() => {
            const bt = document.querySelector('#board-tools');
            bt.style.top = 'auto'; bt.style.bottom = '8px'; bt.style.right = '8px';
          });
          await page.setViewportSize({ width: 1278, height: 800 });
          await page.waitForTimeout(220);
          await t.waitForStable(8000);
          const mDyn = await measureFitLayout(page);
          t.expect(!hitRect(mDyn.credScreen, mDyn.zoom, 0), `art=${art}: drawPlates dynamically shifts credits clear of a bottom-right #btn-zoom`);
          t.expect(!hitRect(mDyn.credScreen, mDyn.compScreen, 0), `art=${art}: dynamically shifted credits still clear compass`);
          t.equal(mDyn.credHitsNode.length, 0, `art=${art}: dynamically shifted credits clear all 70 stops (${mDyn.credHitsNode.join(',')})`);
          await page.evaluate(() => {
            const bt = document.querySelector('#board-tools');
            bt.style.top = ''; bt.style.bottom = ''; bt.style.right = '';
          });
          await page.setViewportSize({ width: 1280, height: 800 });
          await page.waitForTimeout(220);
          await t.waitForStable(8000);
        }
      }
    },
  },
];
