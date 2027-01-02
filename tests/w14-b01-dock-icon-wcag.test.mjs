// WF-7 Wave 14 Batch W14-B01 regression tests:
// 1. W6-S4-03 (mobile-390x844-dock-icon-and-lifeline-fit, CD-WF6-56):
//    On >680px portrait phones (390x844, 412x915), #modal.dock .qcard .qhead .ico renders 26x26px
//    (matching desktop and solo Quick 10) instead of legacy 40px !important, keeping Ask the bellhop
//    50/50 completely unclipped above the visible .qcard bottom edge on 4-row Park Avenue (node 53)
//    questions without scrolling, while preserving 20x20px on <=680px mobile (320x568) and hidden-in-DOM .qbanner.
// 2. W6-P-N01 (trail-record-locked-rows-meet-wcag-aa, CD-WF6-55, CD-WF2-14):
//    Locked Trail Record Passport Journal pages (.jpage.lock) and Achievements (.ach-list li.lock)
//    render at opacity: 1 with effective WCAG 2.1 contrast >= 4.5:1 in both Day and Night themes,
//    staying visually distinct from unlocked .got rows via dashed borders and non-filled surface.
// 3. W6-P-N02 (all-six-passport-covers-meet-wcag-aa, CD-WF6-55):
//    All 6 Passport covers (cream, copper, indigo, crimson, emerald, gilt) bind .pp-cover h2 and
//    .pp-sub to var(--cv-ink) and achieve WCAG 2.1 contrast >= 4.5:1 against both --cv-from and
//    --cv-to stops on desktop (1280x800) and compact mobile (320x568 <= 640px height).
import fs from 'node:fs';
import path from 'node:path';
import { ACHIEVEMENTS, COVERS } from '../src/js/record.js';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W14_B01_SHOT_DIR || '';
const ALL_ACH = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, '2026-11-10']));

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const CONTRAST_HELPERS_SRC = `
function parseColor(str) {
  if (!str) return null;
  const hex = str.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const m = str.match(/rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i);
  if (!m) return null;
  return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
}
function blend(fg, bg) {
  const a = fg[3];
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
    1,
  ];
}
function relLum(rgb) {
  const ch = rgb.slice(0, 3).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrastRatio(c1, c2) {
  const l1 = relLum(c1), l2 = relLum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function effectiveBg(el) {
  const chain = [];
  for (let cur = el; cur; cur = cur.parentElement) chain.push(cur);
  chain.reverse();
  let bg = [255, 255, 255, 1];
  for (const node of chain) {
    const cs = getComputedStyle(node);
    const c = parseColor(cs.backgroundColor);
    if (c && c[3] > 0) bg = blend(c, bg);
  }
  return bg;
}
function effectiveOpacity(el) {
  let op = 1;
  for (let cur = el; cur; cur = cur.parentElement) op *= parseFloat(getComputedStyle(cur).opacity);
  return op;
}
`;

export const tests = [
  {
    name: 'W6-S4-03 mobile-390x844-dock-icon-and-lifeline-fit: >680px portrait phone dock renders 26x26px icon and unclipped 50/50 button on 4-row Park Avenue question (preserving 20px on 320x568 and 26px on desktop/solo)',
    viewports: ['mobile', 'desktop'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';

      const inspect = () => page.evaluate(() => {
        const dock = document.querySelector('#modal.dock') || document.querySelector('#scene-quiz .quiz-wrap');
        const sheet = dock?.querySelector('.sheet') || dock;
        const card = dock?.querySelector('.qcard');
        const ico = card?.querySelector('.qhead .ico');
        const banner = card?.querySelector('.qbanner');
        const answers = card?.querySelector('.answers');
        const life = card?.querySelector('[data-act="lifeline"]');
        const r = (el) => el?.getBoundingClientRect().toJSON() || null;
        const afterCS = sheet ? getComputedStyle(sheet, '::after') : null;
        const cueActive = !!afterCS && afterCS.content !== 'none' && afterCS.content !== '""' && (parseFloat(afterCS.height) || 0) > 0;
        const ansRects = [0, 1, 2, 3].map((i) => r(card?.querySelector(`[data-key="ans${i}"]`)));
        const singleCol = ansRects.every(Boolean) && ansRects[0].top < ansRects[1].top && ansRects[1].top < ansRects[2].top && ansRects[2].top < ansRects[3].top;
        return {
          vw: innerWidth,
          vh: innerHeight,
          hasArt: !!card?.classList.contains('has-art'),
          hasBanner: !!banner,
          bannerDisplay: banner ? getComputedStyle(banner).display : '',
          icoRect: r(ico),
          cardRect: r(card),
          lifeRect: r(life),
          scrollTop: card?.scrollTop ?? -1,
          overflowY: card ? card.scrollHeight - card.clientHeight : 0,
          hasMore: !!card?.classList.contains('has-more'),
          cueActive,
          pairs: !!answers?.classList.contains('pairs'),
          singleCol,
          ansRects,
        };
      });

      if (!mobile) {
        await page.setViewportSize({ width: 1280, height: 800 });
        await soloGame(t, {
          seed: 7,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme: 'light' },
        });
        const s = await t.state();
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 3 }] } });
        await landOn(t, s.board.landmarks['People']);
        await phase(t, 'question');
        await settle(page);
        const d = await inspect();
        t.log('desktop 1280x800 Park Ave: ' + JSON.stringify({ icoW: d.icoRect?.width, icoH: d.icoRect?.height, bannerDisplay: d.bannerDisplay }));
        t.expect(d.icoRect && Math.abs(d.icoRect.width - 26) <= 0.5 && Math.abs(d.icoRect.height - 26) <= 0.5,
          `desktop 1280x800: .qhead .ico measures 26x26px (got ${d.icoRect?.width}x${d.icoRect?.height})`);
        t.equal(d.bannerDisplay, 'block', 'desktop 1280x800: .qbanner stays display: block');
        return;
      }

      // 1. Primary 390x844 portrait phone (Day & Night) on Park Avenue landmark (node 53, 4-row single-column question)
      await page.setViewportSize({ width: 390, height: 844 });
      for (const theme of ['dark', 'light']) {
        await soloGame(t, {
          seed: 7,
          target: 6,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme },
        });
        const s0 = await t.state();
        t.equal(s0.board.landmarks['People'], 53, `${theme} 390x844: Park Avenue landmark is node 53`);
        await t.game('setState', { asked: [], trail: { players: [{ tickets: 3 }] } });
        await landOn(t, 53);
        await phase(t, 'question');
        await settle(page);

        const m = await inspect();
        t.log(`390x844 ${theme} Park Ave (node 53): ` + JSON.stringify({
          hasArt: m.hasArt,
          bannerDisplay: m.bannerDisplay,
          icoW: m.icoRect?.width,
          icoH: m.icoRect?.height,
          singleCol: m.singleCol,
          pairs: m.pairs,
          lifeTop: m.lifeRect?.top,
          lifeBot: m.lifeRect?.bottom,
          lifeH: m.lifeRect?.height,
          cardBot: m.cardRect?.bottom,
          overflowY: m.overflowY,
          hasMore: m.hasMore,
          cueActive: m.cueActive,
        }));

        t.equal(m.hasArt, true, `${theme} 390x844: landmark question has .has-art`);
        t.equal(m.hasBanner, true, `${theme} 390x844: .qbanner remains attached in DOM`);
        t.equal(m.bannerDisplay, 'none', `${theme} 390x844: .qbanner stays hidden via CSS`);
        t.equal(m.singleCol, true, `${theme} 390x844: 4-row single-column answer layout`);
        t.expect(m.icoRect && Math.abs(m.icoRect.width - 26) <= 0.5 && Math.abs(m.icoRect.height - 26) <= 0.5,
          `${theme} 390x844: .qhead .ico measures 26x26px (got ${m.icoRect?.width}x${m.icoRect?.height})`);
        t.equal(m.scrollTop, 0, `${theme} 390x844: measured at scrollTop === 0`);
        t.expect(m.lifeRect && m.lifeRect.height >= 44, `${theme} 390x844: lifeline button >= 44px tall (${m.lifeRect?.height})`);
        const visBottom = Math.min(m.vh, m.cardRect?.bottom ?? m.vh);
        t.expect(m.lifeRect && m.lifeRect.bottom <= visBottom + 0.5,
          `${theme} 390x844: entire lifeline sits unclipped above visible .qcard bottom (${m.lifeRect?.bottom?.toFixed(1)} <= ${visBottom.toFixed(1)})`);
        if (m.cueActive) {
          t.expect(m.lifeRect.bottom <= m.cardRect.bottom + 0.5,
            `${theme} 390x844: lifeline sits cleanly above More below bar (${m.lifeRect?.bottom?.toFixed(1)} <= ${m.cardRect?.bottom?.toFixed(1)})`);
        }

        await saveShot(page, `w14b01-390x844-park-ave-${theme}`);
      }

      // 2. Second >680px portrait phone viewport (412x915) confirms uniform 26x26px icon
      await page.setViewportSize({ width: 412, height: 915 });
      await settle(page);
      const m412 = await inspect();
      t.expect(m412.icoRect && Math.abs(m412.icoRect.width - 26) <= 0.5 && Math.abs(m412.icoRect.height - 26) <= 0.5,
        `412x915: .qhead .ico measures 26x26px (got ${m412.icoRect?.width}x${m412.icoRect?.height})`);

      // 3. Control: <=680px compact mobile (320x568) preserves 20x20px icon (feel.css:523)
      await page.setViewportSize({ width: 320, height: 568 });
      await settle(page);
      const m320 = await inspect();
      t.log('320x568 Park Ave control: ' + JSON.stringify({ icoW: m320.icoRect?.width, icoH: m320.icoRect?.height, bannerDisplay: m320.bannerDisplay }));
      t.expect(m320.icoRect && Math.abs(m320.icoRect.width - 20) <= 0.5 && Math.abs(m320.icoRect.height - 20) <= 0.5,
        `320x568: compact <=680px rule preserves 20x20px icon (got ${m320.icoRect?.width}x${m320.icoRect?.height})`);
      t.equal(m320.bannerDisplay, 'none', '320x568: .qbanner stays hidden via CSS');
      await saveShot(page, 'w14b01-320x568-park-ave-control');

      // 4. Control: 390x844 solo Quick 10 keeps 26x26px icon and visible .qbanner
      await page.setViewportSize({ width: 390, height: 844 });
      await t.game('newGame', { mode: 'quick', seed: 91 });
      await waitFor(t, (s) => s.scene === 'quiz', 3000, 'quick quiz');
      await settle(page);
      const soloM = await inspect();
      t.expect(soloM.icoRect && Math.abs(soloM.icoRect.width - 26) <= 0.5 && Math.abs(soloM.icoRect.height - 26) <= 0.5,
        `390x844 solo Quick 10: .qhead .ico measures 26x26px (got ${soloM.icoRect?.width}x${soloM.icoRect?.height})`);
      t.equal(soloM.bannerDisplay, 'block', '390x844 solo Quick 10: .qbanner stays display: block');
    },
  },
  {
    name: 'W6-P-N01 trail-record-locked-rows-meet-wcag-aa: locked Passport Journal pages and Achievements have opacity 1, dashed borders, and >= 4.5:1 WCAG contrast in Day and Night',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      for (const theme of ['light', 'dark']) {
        await page.evaluate(() => localStorage.removeItem('hs-trivia-v1'));
        await t.reload();
        await t.game('setState', { settings: { motion: 'reduced', seenCoach: true, sound: false, theme } });
        await t.game('scene', 'record');
        await waitFor(t, (s) => s.scene === 'record', 3000, `${theme} record scene`);
        await settle(page);

        const res = await page.evaluate((helpersSrc) => {
          const fn = new Function(`${helpersSrc}; return { parseColor, blend, contrastRatio, effectiveBg, effectiveOpacity };`)();
          const measureEl = (el) => {
            const cs = getComputedStyle(el);
            const fg = fn.parseColor(cs.color);
            const bg = fn.effectiveBg(el);
            const op = fn.effectiveOpacity(el);
            const effFg = fn.blend([fg[0], fg[1], fg[2], fg[3] * op], bg);
            return {
              opacity: +op.toFixed(4),
              contrast: +fn.contrastRatio(effFg, bg).toFixed(2),
            };
          };
          const jLock = [...document.querySelectorAll('#scene-record .jpage.lock')];
          const aLock = [...document.querySelectorAll('#scene-record .ach-list li.lock')];
          const jRows = jLock.map((li) => ({
            liOpacity: +parseFloat(getComputedStyle(li).opacity).toFixed(4),
            borderStyle: getComputedStyle(li).borderTopStyle,
            bgAlpha: fn.parseColor(getComputedStyle(li).backgroundColor)?.[3] ?? 0,
            strong: measureEl(li.querySelector('strong')),
            small: measureEl(li.querySelector('small')),
          }));
          const aRows = aLock.map((li) => ({
            liOpacity: +parseFloat(getComputedStyle(li).opacity).toFixed(4),
            borderStyle: getComputedStyle(li).borderTopStyle,
            bgAlpha: fn.parseColor(getComputedStyle(li).backgroundColor)?.[3] ?? 0,
            strong: measureEl(li.querySelector('strong')),
            small: measureEl(li.querySelector('small')),
          }));
          return {
            jCount: jRows.length,
            aCount: aRows.length,
            jMinStrong: Math.min(...jRows.map((r) => r.strong.contrast)),
            jMinSmall: Math.min(...jRows.map((r) => r.small.contrast)),
            jMaxOpDiff: Math.max(...jRows.map((r) => Math.abs(r.liOpacity - 1))),
            jAllDashed: jRows.every((r) => r.borderStyle === 'dashed'),
            jAllUnfilled: jRows.every((r) => r.bgAlpha === 0),
            aMinStrong: Math.min(...aRows.map((r) => r.strong.contrast)),
            aMinSmall: Math.min(...aRows.map((r) => r.small.contrast)),
            aMaxOpDiff: Math.max(...aRows.map((r) => Math.abs(r.liOpacity - 1))),
            aAllDashed: aRows.every((r) => r.borderStyle === 'dashed'),
            aAllUnfilled: aRows.every((r) => r.bgAlpha === 0),
          };
        }, CONTRAST_HELPERS_SRC);

        t.log(`${t.viewport} ${theme} Trail Record locked rows: ` + JSON.stringify(res));
        t.equal(res.jCount, 8, `${theme}: all 8 journal pages locked on fresh profile`);
        t.equal(res.aCount, ACHIEVEMENTS.length, `${theme}: all ${ACHIEVEMENTS.length} achievements locked on fresh profile`);
        t.equal(res.jMaxOpDiff, 0, `${theme}: every .jpage.lock computes opacity 1`);
        t.equal(res.aMaxOpDiff, 0, `${theme}: every .ach-list li.lock computes opacity 1`);
        t.equal(res.jAllDashed, true, `${theme}: every .jpage.lock has dashed border`);
        t.equal(res.aAllDashed, true, `${theme}: every .ach-list li.lock has dashed border`);
        t.equal(res.jAllUnfilled, true, `${theme}: every .jpage.lock has non-filled surface`);
        t.equal(res.aAllUnfilled, true, `${theme}: every .ach-list li.lock has non-filled surface`);
        t.expect(res.jMinStrong >= 4.5, `${theme}: .jpage.lock strong contrast >= 4.5:1 (got ${res.jMinStrong})`);
        t.expect(res.jMinSmall >= 4.5, `${theme}: .jpage.lock small contrast >= 4.5:1 (got ${res.jMinSmall})`);
        t.expect(res.aMinStrong >= 4.5, `${theme}: .ach-list li.lock strong contrast >= 4.5:1 (got ${res.aMinStrong})`);
        t.expect(res.aMinSmall >= 4.5, `${theme}: .ach-list li.lock small contrast >= 4.5:1 (got ${res.aMinSmall})`);

        if (!mobile) {
          await page.locator('#rec-journal').scrollIntoViewIfNeeded();
          await settle(page);
          await saveShot(page, `w14b01-record-locked-${theme}`);
          await page.locator('#rec-ach').scrollIntoViewIfNeeded();
          await settle(page);
          await saveShot(page, `w14b01-record-ach-${theme}`);
        }
      }

      // Visual distinction check against unlocked .got rows (1 unlocked journal + 1 unlocked achievement)
      const partialSave = {
        v: 1,
        best: { quick: 0, era: {} },
        daily: {},
        settings: { motion: 'reduced', seenCoach: true, sound: false, theme: 'light' },
        stats: { games: 1, wins: 0, byLevel: { easy: [0, 0], medium: [0, 0], hard: [0, 0] }, cat: {}, bestStreak: 1, stamps: 1, summits: 0, fastest: {}, stars: {} },
        ach: { 'first-stamp': '2026-11-10' },
        journal: { row: '2026-11-10' },
        profile: { title: null, cover: null },
      };
      await page.evaluate((sv) => localStorage.setItem('hs-trivia-v1', JSON.stringify(sv)), partialSave);
      await t.reload();
      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 3000, 'partial record scene');
      await settle(page);
      const dist = await page.evaluate(() => {
        const gJ = document.querySelector('#scene-record .jpage.got');
        const lJ = document.querySelector('#scene-record .jpage.lock');
        const gA = document.querySelector('#scene-record .ach-list li.got');
        const lA = document.querySelector('#scene-record .ach-list li.lock');
        const info = (el) => {
          const cs = getComputedStyle(el);
          return { borderStyle: cs.borderTopStyle, borderColor: cs.borderTopColor, bg: cs.backgroundColor };
        };
        return { gJ: info(gJ), lJ: info(lJ), gA: info(gA), lA: info(lA) };
      });
      t.equal(dist.gJ.borderStyle, 'solid', 'unlocked .jpage.got uses solid border');
      t.equal(dist.lJ.borderStyle, 'dashed', 'locked .jpage.lock uses dashed border');
      t.expect(dist.gJ.bg !== dist.lJ.bg && dist.gJ.borderColor !== dist.lJ.borderColor, 'unlocked .jpage.got distinct in fill and border color from .jpage.lock');
      t.equal(dist.gA.borderStyle, 'solid', 'unlocked .ach-list li.got uses solid border');
      t.equal(dist.lA.borderStyle, 'dashed', 'locked .ach-list li.lock uses dashed border');
      t.expect(dist.gA.bg !== dist.lA.bg && dist.gA.borderColor !== dist.lA.borderColor, 'unlocked .ach-list li.got distinct in fill and border color from .ach-list li.lock');
    },
  },
  {
    name: 'W6-P-N02 all-six-passport-covers-meet-wcag-aa: all 6 Passport covers bind .pp-cover h2 and .pp-sub to --cv-ink and achieve >= 4.5:1 across both gradient stops on desktop and compact mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      // Compact mobile (320x568 <= 640px height) tests compact .pp-cover h2 (1.08rem) + .pp-sub (0.7rem)
      await page.setViewportSize(mobile ? { width: 320, height: 568 } : { width: 1280, height: 800 });

      const baseSave = {
        v: 1,
        best: { quick: 0, era: {} },
        daily: {},
        settings: { motion: 'reduced', seenCoach: true, sound: false, theme: 'light', passScreen: false, aiSpeed: 'fast', timer: 0 },
        stats: { games: 10, wins: 10, byLevel: { easy: [4, 4], medium: [3, 3], hard: [3, 3] }, cat: {}, bestStreak: 10, stamps: 40, summits: 10, fastest: { 4: 10, 6: 14, 8: 20 }, stars: {} },
        ach: ALL_ACH,
        journal: {},
        profile: { title: 'old-hand', cover: 'cream' },
      };
      await page.evaluate((sv) => localStorage.setItem('hs-trivia-v1', JSON.stringify(sv)), baseSave);
      await t.reload();
      await soloGame(t, { seed: 11, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, theme: 'light' } });

      for (const cover of COVERS) {
        await page.evaluate((id) => {
          const raw = JSON.parse(localStorage.getItem('hs-trivia-v1'));
          raw.profile.cover = id;
          localStorage.setItem('hs-trivia-v1', JSON.stringify(raw));
        }, cover.id);
        await t.reload();
        await soloGame(t, { seed: 11, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, theme: 'light' } });
        await t.game('act', 'ui', 'passport');
        await waitFor(t, (s) => s.ui.modal === 'passport', 3000, `${cover.id} passport open`);
        await settle(page);

        const m = await page.evaluate(({ helpersSrc, expected }) => {
          const fn = new Function(`${helpersSrc}; return { parseColor, contrastRatio };`)();
          const cov = document.querySelector('#modal .passport .pp-cover');
          const h2 = cov?.querySelector('h2');
          const sub = cov?.querySelector('.pp-sub');
          const fromStr = cov?.style.getPropertyValue('--cv-from').trim() || '';
          const toStr = cov?.style.getPropertyValue('--cv-to').trim() || '';
          const inkStr = cov?.style.getPropertyValue('--cv-ink').trim() || '';
          const fromRgb = fn.parseColor(fromStr);
          const toRgb = fn.parseColor(toStr);
          const inkRgb = fn.parseColor(inkStr);
          const h2Rgb = fn.parseColor(getComputedStyle(h2).color);
          const subRgb = fn.parseColor(getComputedStyle(sub).color);
          const sameRgb = (a, b) => a && b && Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1 && Math.abs(a[2] - b[2]) <= 1;
          return {
            fromStr,
            toStr,
            inkStr,
            h2Color: getComputedStyle(h2).color,
            subColor: getComputedStyle(sub).color,
            h2FontSize: getComputedStyle(h2).fontSize,
            subFontSize: getComputedStyle(sub).fontSize,
            h2MatchesInk: sameRgb(h2Rgb, inkRgb),
            subMatchesInk: sameRgb(subRgb, inkRgb),
            h2FromCR: +(fn.contrastRatio(h2Rgb, fromRgb)).toFixed(2),
            h2ToCR: +(fn.contrastRatio(h2Rgb, toRgb)).toFixed(2),
            subFromCR: +(fn.contrastRatio(subRgb, fromRgb)).toFixed(2),
            subToCR: +(fn.contrastRatio(subRgb, toRgb)).toFixed(2),
            matchesExport: fromStr === expected.from && toStr === expected.to && inkStr === expected.ink,
          };
        }, { helpersSrc: CONTRAST_HELPERS_SRC, expected: cover });

        t.log(`${t.viewport} cover=${cover.id}: ` + JSON.stringify(m));
        t.equal(m.matchesExport, true, `${cover.id}: rendered CSS vars match COVERS export`);
        t.equal(m.h2MatchesInk, true, `${cover.id}: .pp-cover h2 uses --cv-ink (${m.h2Color} vs ${m.inkStr})`);
        t.equal(m.subMatchesInk, true, `${cover.id}: .pp-sub uses --cv-ink (${m.subColor} vs ${m.inkStr})`);
        t.expect(m.h2FromCR >= 4.5, `${cover.id}: .pp-cover h2 vs --cv-from >= 4.5:1 (got ${m.h2FromCR})`);
        t.expect(m.h2ToCR >= 4.5, `${cover.id}: .pp-cover h2 vs --cv-to >= 4.5:1 (got ${m.h2ToCR})`);
        t.expect(m.subFromCR >= 4.5, `${cover.id}: .pp-sub vs --cv-from >= 4.5:1 (got ${m.subFromCR})`);
        t.expect(m.subToCR >= 4.5, `${cover.id}: .pp-sub vs --cv-to >= 4.5:1 (got ${m.subToCR})`);

        if (cover.id === 'gilt' || cover.id === 'copper' || cover.id === 'emerald') {
          await saveShot(page, `w14b01-passport-${cover.id}-${t.viewport}`);
        }
      }
    },
  },
];
