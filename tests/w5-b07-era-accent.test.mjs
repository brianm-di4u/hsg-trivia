// WF-7 Wave 5 Batch W5-B07 regression test for W6-S1-03:
// All six Era Express chapters carry their matching accessible Day/Night --era-accent
// onto the active .quiz-top left bar and .qcard/.mfoot border trim while preserving
// light/dark linen .qcard backgrounds (>= 4.5:1 text contrast), Quick 10 remains neutral,
// and dead ERA_TINT is removed from src/js/data.js and index.html.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W5_B07_PROOF_DIR || '';
const ERAS = ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern'];

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S1-03 era_express_active_card_accent_parity [node]: dead ERA_TINT export is removed from src/js/data.js and built index.html',
    node: true,
    async run(t) {
      const dataSrc = fs.readFileSync(path.join(REPO, 'src', 'js', 'data.js'), 'utf8');
      const builtHtml = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
      assert.ok(!/\bERA_TINT\b/.test(dataSrc), 'src/js/data.js must not export or mention dead ERA_TINT');
      assert.ok(!/\bERA_TINT\b/.test(builtHtml), 'built index.html must not contain dead ERA_TINT');
      t.log('Verified 0 occurrences of ERA_TINT in src/js/data.js and index.html');
    },
  },
  {
    name: 'W6-S1-03 era_express_active_card_accent_parity: all 6 Era Express chapters display matching accessible --era-accent on .quiz-top and .qcard trim in Day & Night while preserving linen contrast',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      for (const theme of ['light', 'dark']) {
        await t.game('setState', { settings: { theme, motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
        await t.game('scene', 'era');
        await page.waitForFunction((th) => window.__game.getState().scene === 'era' && window.__game.getState().ui.theme === th, theme);

        // Read the 6 chapter accent colors directly from the rendered .era-card selection buttons.
        const cardAccents = await page.evaluate(() => {
          const out = {};
          for (const el of document.querySelectorAll('.era-card[data-era]')) {
            out[el.dataset.era] = getComputedStyle(el).borderTopColor;
          }
          return out;
        });
        t.equal(Object.keys(cardAccents).length, 6, `${theme}: 6 era selection cards rendered`);
        t.equal(new Set(Object.values(cardAccents)).size, 6, `${theme}: 6 distinct era card accents`);

        const activeTopAccents = new Set();
        const activeCardAccents = new Set();

        for (const era of ERAS) {
          await t.game('scene', 'era');
          await page.waitForFunction(() => window.__game.getState().scene === 'era');
          await page.click(`.era-card[data-era="${era}"]`);
          await page.waitForFunction((e) => window.__game.getState().scene === 'quiz' && window.__game.getState().quiz?.era === e, era);

          const m = await page.evaluate(() => {
            const parseRgb = (s) => {
              const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s || '');
              return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0];
            };
            const lum = ([r, g, b]) => [r, g, b].map((v) => {
              v /= 255;
              return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
            }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
            const ratio = (a, b) => {
              const l1 = lum(a), l2 = lum(b);
              return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            };
            const hslL = ([r, g, b]) => {
              r /= 255; g /= 255; b /= 255;
              return ((Math.max(r, g, b) + Math.min(r, g, b)) / 2) * 100;
            };
            const wrap = document.querySelector('.quiz-wrap');
            const top = document.querySelector('.quiz-wrap .quiz-top');
            const title = document.querySelector('.quiz-wrap .qt-title');
            const card = document.querySelector('.quiz-wrap .qcard');
            const qtext = document.querySelector('.quiz-wrap .qtext');
            const foot = document.querySelector('.quiz-wrap > .mfoot');
            const topCs = getComputedStyle(top);
            const cardCs = getComputedStyle(card);
            const footCs = getComputedStyle(foot);
            const qtextCs = getComputedStyle(qtext);
            const titleCs = getComputedStyle(title);
            const cardBg = parseRgb(cardCs.backgroundColor);
            const topBg = parseRgb(topCs.backgroundColor);
            const accent = parseRgb(topCs.borderLeftColor);
            return {
              dataEra: wrap.dataset.era,
              topBorderLeftWidth: topCs.borderLeftWidth,
              topBorderLeftColor: topCs.borderLeftColor,
              topBorderTopColor: topCs.borderTopColor,
              cardBorderLeftColor: cardCs.borderLeftColor,
              cardBorderRightColor: cardCs.borderRightColor,
              cardBorderBottomColor: cardCs.borderBottomColor,
              cardBorderTopColor: cardCs.borderTopColor,
              cardHasArt: card.classList.contains('has-art'),
              footBorderLeftColor: footCs.borderLeftColor,
              footBorderBottomColor: footCs.borderBottomColor,
              cardBgL: hslL(cardBg),
              qtextContrast: ratio(parseRgb(qtextCs.color), cardBg),
              titleContrast: ratio(parseRgb(titleCs.color), topBg),
              accentVsTopBg: ratio(accent, topBg),
              accentVsCardBg: ratio(accent, cardBg),
            };
          });

          const expected = cardAccents[era];
          t.equal(m.dataEra, era, `${theme}/${era}: .quiz-wrap carries data-era="${era}"`);
          t.equal(m.topBorderLeftWidth, '7px', `${theme}/${era}: .quiz-top has 7px left accent bar`);
          t.equal(m.topBorderLeftColor, expected, `${theme}/${era}: .quiz-top left accent matches .era-card (${expected})`);
          t.equal(m.topBorderTopColor, expected, `${theme}/${era}: .quiz-top border matches .era-card (${expected})`);
          t.equal(m.cardBorderLeftColor, expected, `${theme}/${era}: .qcard left trim matches .era-card (${expected})`);
          t.equal(m.cardBorderRightColor, expected, `${theme}/${era}: .qcard right trim matches .era-card (${expected})`);
          t.equal(m.cardBorderBottomColor, expected, `${theme}/${era}: .qcard bottom trim matches .era-card (${expected})`);
          if (m.cardHasArt) {
            t.equal(m.cardBorderTopColor, expected, `${theme}/${era}: .qcard.has-art top trim matches .era-card (${expected})`);
          }
          t.equal(m.footBorderLeftColor, expected, `${theme}/${era}: .mfoot left trim matches .era-card (${expected})`);
          t.equal(m.footBorderBottomColor, expected, `${theme}/${era}: .mfoot bottom trim matches .era-card (${expected})`);
          t.expect(m.qtextContrast >= 4.5, `${theme}/${era}: .qtext contrast >= 4.5 (${m.qtextContrast.toFixed(2)})`);
          t.expect(m.titleContrast >= 4.5, `${theme}/${era}: .qt-title contrast >= 4.5 (${m.titleContrast.toFixed(2)})`);
          t.expect(m.accentVsTopBg >= 3 && m.accentVsCardBg >= 3,
            `${theme}/${era}: accent contrast >= 3 vs top (${m.accentVsTopBg.toFixed(2)}) & card (${m.accentVsCardBg.toFixed(2)})`);
          if (theme === 'light') {
            t.expect(m.cardBgL >= 90, `${theme}/${era}: preserves light linen .qcard background (L=${m.cardBgL.toFixed(1)})`);
          } else {
            t.expect(m.cardBgL <= 25, `${theme}/${era}: preserves dark linen .qcard background (L=${m.cardBgL.toFixed(1)})`);
          }
          activeTopAccents.add(m.topBorderLeftColor);
          activeCardAccents.add(m.cardBorderLeftColor);

          if ((era === 'midcentury' || era === 'frontier') && t.viewport === 'desktop') {
            await maybeShot(t, `w5b07-s103-${era}-${theme}`);
          }
          if (era === 'modern' && t.viewport === 'mobile') {
            await maybeShot(t, `w5b07-s103-${era}-${theme}`);
          }
        }

        t.equal(activeTopAccents.size, 6, `${theme}: all 6 active Era Express .quiz-top bars have distinct accents`);
        t.equal(activeCardAccents.size, 6, `${theme}: all 6 active Era Express .qcard trims have distinct accents`);

        // Quick 10 (data-era="any") keeps its neutral 2px .quiz-top border.
        await t.game('newGame', { mode: 'quick', seed: 703 });
        await page.waitForFunction(() => window.__game.getState().scene === 'quiz' && window.__game.getState().quiz?.kind === 'quick');
        const quick = await page.evaluate(() => ({
          dataEra: document.querySelector('.quiz-wrap')?.dataset.era,
          topLeftW: getComputedStyle(document.querySelector('.quiz-wrap .quiz-top')).borderLeftWidth,
        }));
        t.equal(quick.dataEra, 'any', `${theme}: Quick 10 uses data-era="any"`);
        t.equal(quick.topLeftW, '2px', `${theme}: Quick 10 keeps neutral 2px .quiz-top border`);
      }
    },
  },
];
