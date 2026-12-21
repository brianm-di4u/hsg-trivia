// WF-7 Wave 4 Batch W4-B02 — W3-S3-04 (w3s3-summit-cab):
// Regression suite verifying that the Mountain Tower Summit reveal (.summit .mbanner),
// sidebar card (.here), and Win banner (.win-art) frame the observation deck, upper railing,
// visitors, enclosed cab, and supporting steel lattice together across 1280x800 desktop and
// 320/390/430 px portrait viewports, with and without pending achievements/urgent notices,
// full and reduced motion, 100% and 130% text, optional single redraw, and hard Summit win gate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { soloGame, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });
const ALL4 = ['Places & Landmarks', 'History', 'Sports', 'People'];

// Measured source feature bands in assets/land-tower.webp (1200 x 500):
// open observation deck visitors + upper railing: y = 26..56
// enclosed octagonal observation cab + soffit:    y = 56..115
// supporting steel lattice X-bracing:             y = 115..345
const TOWER_RAIL_TOP_Y = 26;
const TOWER_LATTICE_MIN_Y = 180;

function parseObjPos(str, boxW, boxH) {
  const parts = String(str || '50% 50%').trim().split(/\s+/);
  const parseOne = (tok, dim) => {
    if (tok.endsWith('%')) return parseFloat(tok) / 100;
    if (tok.endsWith('px')) return dim > 0 ? parseFloat(tok) / dim : 0.5;
    if (tok === 'top' || tok === 'left') return 0;
    if (tok === 'bottom' || tok === 'right') return 1;
    return 0.5;
  };
  return [parseOne(parts[0] || '50%', boxW), parseOne(parts[1] || '50%', boxH)];
}

function coverCropY(boxW, boxH, natW, natH, objPos) {
  const [, posY] = parseObjPos(objPos, boxW, boxH);
  const scale = Math.max(boxW / natW, boxH / natH);
  const rendH = natH * scale;
  const offY = (rendH - boxH) * posY;
  return {
    sy0: offY / scale,
    sy1: (offY + boxH) / scale,
    scale,
  };
}

async function waitImgReady(page, selector) {
  await page.waitForSelector(selector, { timeout: 6000 });
  await page.waitForFunction((sel) => {
    const im = document.querySelector(sel);
    return !!im && im.complete && im.naturalWidth > 0;
  }, selector, { timeout: 6000 });
}

async function measureTowerImg(page, selector) {
  await waitImgReady(page, selector);
  const raw = await page.evaluate((sel) => {
    const im = document.querySelector(sel);
    const r = im.getBoundingClientRect();
    const cs = getComputedStyle(im);
    return { w: r.width, h: r.height, natW: im.naturalWidth, natH: im.naturalHeight, objFit: cs.objectFit, objPos: cs.objectPosition };
  }, selector);
  return { ...raw, crop: coverCropY(raw.w, raw.h, raw.natW, raw.natH, raw.objPos) };
}

async function earnPendingAchievement(t) {
  const page = t.page;
  await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 4, stamps: [], tickets: 6 }] } });
  await t.game('act', 'roll', 1);
  await waitFor(t, (s) => s.trail.phase === 'choose', 4000, 'choose landmark 5');
  await t.game('act', 'choose', 5);
  await t.game('act', 'finishAnim');
  await waitFor(t, (s) => s.trail.phase === 'question', 4000, 'landmark 5 question');
  await t.game('act', 'answer', 'correct');
  await waitFor(t, (s) => s.trail.phase === 'feedback', 4000, 'landmark 5 feedback');
  await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 4000 });
  await t.game('act', 'continue');
  await waitFor(t, (s) => s.trail.phase === 'roll', 4000, 'roll after stamp');
}

async function arriveAtSummit(t) {
  await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL4, tickets: 6 }] } });
  await waitFor(t, (s) => s.trail.players[0].node === 68 && s.trail.phase === 'roll', 4000, 'at node 68');
  await t.game('act', 'roll', 1);
  await waitFor(t, (s) => s.trail.phase === 'choose', 4000, 'choose 69');
  await t.game('act', 'choose', 69);
  await t.game('act', 'finishAnim');
  await waitFor(t, (s) => s.trail.phase === 'summit', 4000, 'summit intro');
  await t.waitIdle(8000);
}

async function measureSummitIntro(page, { expectArt = true } = {}) {
  if (expectArt) await waitImgReady(page, '.summit .mbanner img[data-art="land-tower"]');
  const data = await page.evaluate(({ expectArt }) => {
    const modal = document.querySelector('#modal');
    const summit = modal.querySelector('.summit');
    const vc = modal.querySelector('.vane-copy');
    const banner = modal.querySelector('.mbanner');
    const im = banner ? banner.querySelector('img[data-art="land-tower"]') : null;
    const toast = document.querySelector('#toast');
    const tcs = getComputedStyle(toast);
    const toastVis = toast.classList.contains('on') && tcs.visibility !== 'hidden' && parseFloat(tcs.opacity) > 0.01;
    const tr = toast.getBoundingClientRect();
    const sr = summit.getBoundingClientRect();
    const vcr = vc.getBoundingClientRect();
    const hit = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
    const btn = (sel) => {
      const el = modal.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        text: el.innerText.trim(),
        w: r.width, h: r.height,
        inView: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5,
      };
    };
    let bannerInfo = null;
    if (banner && im) {
      const br = banner.getBoundingClientRect();
      const ir = im.getBoundingClientRect();
      const cs = getComputedStyle(im);
      const visPx = Math.max(0, Math.min(br.bottom, vcr.bottom) - Math.max(br.top, vcr.top));
      bannerInfo = {
        w: br.width, h: br.height, visPx,
        fullyInVaneCopy: br.top >= vcr.top - 0.5 && br.bottom <= vcr.bottom + 0.5,
        imgW: ir.width, imgH: ir.height, natW: im.naturalWidth, natH: im.naturalHeight,
        objFit: cs.objectFit, objPos: cs.objectPosition,
        toastHitsBanner: toastVis && hit(tr, br),
      };
    }
    return {
      hasBanner: !!banner,
      vane: modal.querySelector('.vane strong')?.textContent?.trim() || '',
      toastOn: toast.classList.contains('on'),
      toastVis,
      toastKind: toast.dataset.kind || '',
      toastBottom: tr.bottom,
      summitTop: sr.top,
      toastHitsSummit: toastVis && hit(tr, sr),
      redraw: btn('[data-act="summit-redraw"]'),
      proceed: btn('[data-act="proceed"]'),
      bannerInfo,
      expectArt,
    };
  }, { expectArt });
  if (data.bannerInfo) {
    data.bannerInfo.crop = coverCropY(
      data.bannerInfo.imgW,
      data.bannerInfo.imgH,
      data.bannerInfo.natW,
      data.bannerInfo.natH,
      data.bannerInfo.objPos,
    );
  }
  return data;
}

function assertTowerCrop(t, crop, natW, natH, objFit, label) {
  t.equal(natW, 1200, `${label}: naturalWidth is 1200`);
  t.equal(natH, 500, `${label}: naturalHeight is 500`);
  t.equal(objFit, 'cover', `${label}: object-fit is cover`);
  t.expect(
    crop.sy0 <= TOWER_RAIL_TOP_Y,
    `${label}: crop top y=${crop.sy0.toFixed(1)} <= ${TOWER_RAIL_TOP_Y} preserves upper railing & visitors`,
  );
  t.expect(
    crop.sy1 >= TOWER_LATTICE_MIN_Y,
    `${label}: crop bottom y=${crop.sy1.toFixed(1)} >= ${TOWER_LATTICE_MIN_Y} preserves enclosed cab & supporting lattice`,
  );
}

function assertSummitButtons(t, m, { expectRedraw, label }) {
  if (expectRedraw) {
    t.expect(!!m.redraw, `${label}: optional redraw button present before spin`);
    t.expect(m.redraw.w >= 44 && m.redraw.h >= 44, `${label}: redraw >= 44x44 (${m.redraw.w.toFixed(1)}x${m.redraw.h.toFixed(1)})`);
    t.equal(m.redraw.inView, true, `${label}: redraw button reachable in viewport`);
  } else {
    t.equal(m.redraw, null, `${label}: redraw button removed after single spin`);
  }
  t.expect(!!m.proceed, `${label}: proceed button present`);
  t.expect(m.proceed.w >= 44 && m.proceed.h >= 44, `${label}: proceed >= 44x44 (${m.proceed.w.toFixed(1)}x${m.proceed.h.toFixed(1)})`);
  t.equal(m.proceed.inView, true, `${label}: proceed button reachable in viewport`);
}

export const tests = [
  node('W3-S3-04 source guard: Tower focal anchor in art.css and Summit toast protection in ui.js & feel.css', () => {
    const artCss = fs.readFileSync(REPO + '/src/styles/art.css', 'utf8');
    const feelCss = fs.readFileSync(REPO + '/src/styles/feel.css', 'utf8');
    const uiJs = fs.readFileSync(REPO + '/src/js/ui.js', 'utf8');
    const m = artCss.match(/:is\(\.mbanner,\s*\.win-art,\s*\.here\)\s+img\[src\$="land-tower\.webp"\],\s*:is\(\.mbanner,\s*\.win-art,\s*\.here\)\s+img\[data-art="land-tower"\]\s*\{\s*object-position:\s*50%\s+(\d+(?:\.\d+)?)%;\s*\}/);
    assert.ok(m, 'art.css anchors .mbanner, .win-art, and .here land-tower images near the top deck');
    const pct = Number(m[1]);
    assert.ok(pct >= 0 && pct <= 10, `land-tower focal Y (${pct}%) keeps top railing and cab inside 96px banner`);
    assert.match(uiJs, /function toastProtected\(\)[\s\S]*?'summit'/, 'ui.js toastProtected() defers achievements during summit');
    assert.match(feelCss, /body:has\(#modal:not\(\[hidden\]\)\s+\.summit\)\s+#toast:has\(\.toast-k\)/, 'feel.css hides achievement toast over Summit modal');
    assert.match(feelCss, /#modal:not\(\.dock\):not\(\.blocking\)\s*\{\s*top:\s*calc\(var\(--top\)\s*\+\s*var\(--toast-h,\s*0px\)\);/, 'feel.css reserves --toast-h above centered Summit modal for urgent notices');
  }),

  {
    name: 'W3-S3-04 w3s3-summit-cab: Tower observation deck, railing, cab & lattice framing across desktop/portrait, achievements, notices, 130% text, reduced motion, redraw & win gate',
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      const baseUrl = page.url().split('?')[0];

      const cases = phone
        ? [
          { id: '320-100-full-ach', w: 320, h: 568, textScale: 1, motion: 'full', ach: true, backNotice: false, redraw: true },
          { id: '320-130-reduced-ach-back', w: 320, h: 568, textScale: 1.3, motion: 'reduced', ach: true, backNotice: true, redraw: false },
          { id: '390-100-full-ach', w: 390, h: 844, textScale: 1, motion: 'full', ach: true, backNotice: false, redraw: true },
          { id: '390-130-reduced', w: 390, h: 844, textScale: 1.3, motion: 'reduced', ach: false, backNotice: false, redraw: false },
          { id: '430-100-full', w: 430, h: 932, textScale: 1, motion: 'full', ach: false, backNotice: false, redraw: true },
          { id: '430-130-reduced-ach', w: 430, h: 932, textScale: 1.3, motion: 'reduced', ach: true, backNotice: false, redraw: true },
        ]
        : [
          { id: '1280-100-full', w: 1280, h: 800, textScale: 1, motion: 'full', ach: false, backNotice: false, redraw: true },
          { id: '1280-130-reduced-ach', w: 1280, h: 800, textScale: 1.3, motion: 'reduced', ach: true, backNotice: false, redraw: true },
          { id: '1280-100-no-redraw', w: 1280, h: 800, textScale: 1, motion: 'reduced', ach: false, backNotice: false, redraw: false },
        ];

      for (const cfg of cases) {
        if (cfg.ach) {
          await page.evaluate(() => localStorage.clear());
          await page.goto(baseUrl);
          await page.waitForFunction(() => !!window.__game);
        }
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await soloGame(t, {
          players: [H1],
          target: 4,
          seed: 297,
          settings: { timer: 0, motion: cfg.motion, textScale: cfg.textScale, theme: 'light', sound: false, seenCoach: true },
        });

        if (cfg.ach) await earnPendingAchievement(t);

        // On desktop, also inspect sidebar .here Tower crop while standing on mountain node 68
        if (!phone && cfg.id === '1280-100-full') {
          await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL4, tickets: 6 }] } });
          await waitFor(t, (s) => s.trail.players[0].node === 68, 4000, 'node 68 for .here');
          const hereImg = await measureTowerImg(page, '.here img[data-art="land-tower"]');
          assertTowerCrop(t, hereImg.crop, hereImg.natW, hereImg.natH, hereImg.objFit, `${cfg.id} .here`);
        }

        await arriveAtSummit(t);

        // Verify arrival alone never marks a winner
        const stAtSummit = await t.state();
        t.equal(stAtSummit.scene, 'game', `${cfg.id}: arrival stays in game scene`);
        t.equal(stAtSummit.trail.winner, null, `${cfg.id}: arrival alone never marks winner`);

        // Before redraw: verify crop, full visibility, pending achievement deferral, and button bounds
        const before = await measureSummitIntro(page, { expectArt: true });
        t.equal(before.toastVis, false, `${cfg.id}: pending achievement deferred off Summit intro`);
        t.equal(before.toastHitsSummit, false, `${cfg.id}: no toast overlaps Summit intro`);
        t.equal(before.bannerInfo.fullyInVaneCopy, true, `${cfg.id}: banner fully visible in .vane-copy before redraw`);
        assertTowerCrop(t, before.bannerInfo.crop, before.bannerInfo.natW, before.bannerInfo.natH, before.bannerInfo.objFit, `${cfg.id} before-redraw .mbanner`);
        assertSummitButtons(t, before, { expectRedraw: true, label: `${cfg.id} before-redraw` });

        // Urgent Android Back notice test on tightest 320x568 130% text layout with longest category
        if (cfg.backNotice) {
          await t.game('setState', { trail: { pending: { kind: 'summit', cat: 'Places & Landmarks', redrawn: false } } });
          await t.game('backGuard', { android: true, arm: true });
          await page.evaluate(() => history.back());
          await page.waitForFunction(() => /again to leave/.test(document.querySelector('#toast.on')?.textContent || ''), null, { timeout: 3000 });
          await t.waitFrames(2);
          const withBack = await measureSummitIntro(page, { expectArt: true });
          t.equal(withBack.toastVis, true, `${cfg.id}: urgent Back notice displays in reserved rail`);
          t.equal(withBack.toastHitsSummit, false, `${cfg.id}: Back notice clears Summit sheet (toast.bottom=${withBack.toastBottom.toFixed(1)} summit.top=${withBack.summitTop.toFixed(1)})`);
          t.equal(withBack.bannerInfo.toastHitsBanner, false, `${cfg.id}: Back notice clears Tower banner`);
          assertSummitButtons(t, withBack, { expectRedraw: true, label: `${cfg.id} with-back-notice` });
          // Under simultaneous 130% text + Android padding + temporary 2-line Back notice, scrolling .vane-copy exposes the full uncovered Tower banner.
          await page.evaluate(() => { const vc = document.querySelector('.vane-copy'); vc.scrollTop = vc.scrollHeight; });
          await t.waitFrames(1);
          const withBackScrolled = await measureSummitIntro(page, { expectArt: true });
          t.equal(withBackScrolled.bannerInfo.fullyInVaneCopy, true, `${cfg.id}: Tower banner fully visible in .vane-copy under Back notice`);
          t.equal(withBackScrolled.bannerInfo.toastHitsBanner, false, `${cfg.id}: scrolled Tower banner stays clear of Back notice`);
          assertTowerCrop(t, withBackScrolled.bannerInfo.crop, withBackScrolled.bannerInfo.natW, withBackScrolled.bannerInfo.natH, withBackScrolled.bannerInfo.objFit, `${cfg.id} with-back-notice .mbanner`);
          await t.game('backGuard', { android: false });
        }

        let expectedCat = (await t.state()).trail.pending.cat;
        if (cfg.redraw) {
          await page.locator('[data-act="summit-redraw"]').click();
          await page.waitForFunction(() => !document.querySelector('[data-act="summit-redraw"]'), null, { timeout: 4000 });
          await t.waitFrames(2);
          const after = await measureSummitIntro(page, { expectArt: true });
          t.expect(after.vane !== before.vane, `${cfg.id}: redraw changes vane category (${before.vane} -> ${after.vane})`);
          t.equal(after.toastVis, false, `${cfg.id}: achievement stays deferred after redraw`);
          t.equal(after.bannerInfo.fullyInVaneCopy, true, `${cfg.id}: banner fully visible in .vane-copy after redraw`);
          assertTowerCrop(t, after.bannerInfo.crop, after.bannerInfo.natW, after.bannerInfo.natH, after.bannerInfo.objFit, `${cfg.id} after-redraw .mbanner`);
          assertSummitButtons(t, after, { expectRedraw: false, label: `${cfg.id} after-redraw` });
          expectedCat = (await t.state()).trail.pending.cat;
        }

        // Proceed to hard Summit question, verify hard + category + not yet won, then answer right -> Win .win-art
        await page.locator('[data-act="proceed"]').click();
        await waitFor(t, (s) => s.trail.phase === 'question', 4000, 'summit question');
        const stQ = await t.state();
        t.equal(stQ.question.difficulty, 'hard', `${cfg.id}: Summit asks a hard question`);
        t.equal(stQ.question.category, expectedCat, `${cfg.id}: Summit question matches vane category`);
        t.equal(stQ.trail.winner, null, `${cfg.id}: winner still null before answering hard Summit question`);

        if (cfg.id === '1280-100-full' || cfg.id === '320-100-full-ach' || cfg.id === '390-100-full-ach' || cfg.id === '430-100-full') {
          await t.game('act', 'answer', 'correct');
          await waitFor(t, (s) => s.trail.phase === 'feedback', 4000, 'summit win feedback');
          await t.game('act', 'continue');
          await waitFor(t, (s) => s.scene === 'win', 6000, 'win scene');
          const winImg = await measureTowerImg(page, '.win-art img[data-art="land-tower"]');
          assertTowerCrop(t, winImg.crop, winImg.natW, winImg.natH, winImg.objFit, `${cfg.id} .win-art`);
        }
      }

      // Also verify ?art=0 (art disabled) degrades cleanly with both >= 44x44 Summit choices reachable
      await page.goto(baseUrl + '?art=0');
      await page.waitForFunction(() => !!window.__game);
      await page.setViewportSize(phone ? { width: 320, height: 568 } : { width: 1280, height: 800 });
      await soloGame(t, {
        players: [H1],
        target: 4,
        seed: 297,
        settings: { timer: 0, motion: 'reduced', textScale: 1.3, theme: 'light', sound: false, seenCoach: true },
      });
      await arriveAtSummit(t);
      const noArt = await measureSummitIntro(page, { expectArt: false });
      t.equal(noArt.hasBanner, false, 'art=0 omits .mbanner cleanly');
      assertSummitButtons(t, noArt, { expectRedraw: true, label: 'art=0' });

      // Restore base URL without ?art=0 for subsequent harness tests
      await page.goto(baseUrl);
      await page.waitForFunction(() => !!window.__game);
    },
  },
];
