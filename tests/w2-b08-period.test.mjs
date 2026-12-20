// WF-7 Wave 2 Batch W2-B08 — W2-S2-03 (absorbs W5-S2-04):
// Distinguish question period/dates (grouped in .qmeta) from the district illustration (.qbanner .qcap),
// keep district illustration styling independent of question era (no era CSS filters or .qera on .qbanner),
// retain date range when art is disabled (?art=0) and on phone docks, and keep trailhead vs Quapaw Baths
// location facts distinct with and without art while preserving exact bank/wording/credits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const BANK = JSON.parse(fs.readFileSync(REPO + '/data/questions.json', 'utf8')).questions;
const Q_1832 = BANK.find((q) => q.id === 'hs-0002');
const Q_BASEBALL = BANK.find((q) => q.id === 'hs-0456');

export const tests = [
  node('W2-S2-03 question bank stays untouched and art.css keeps district illustrations free of era CSS filters', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(REPO + '/data/questions.json')).digest('hex');
    assert.equal(hash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');
    const css = fs.readFileSync(REPO + '/src/styles/art.css', 'utf8');
    assert.ok(!/\.qbanner\[data-era=/.test(css), 'art.css must not apply era-dependent filters to .qbanner .qart');
  }),
  {
    name: 'W2-S2-03 1832 Reservation and modern baseball documentary separate question period from district illustration across banners, phone dock, and ?art=0, and keep trailhead vs Quapaw distinct',
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const setQ = async (q) => {
        const choices = [q.answer, ...q.wrong.slice(0, 3)];
        await t.game('setState', {
          question: {
            id: q.id, category: q.category, difficulty: q.difficulty, era: q.era,
            text: q.question, choices, correctIndex: 0, chosen: null, removed: [],
            explanation: q.explanation, source: q.source, confidence: q.confidence || null,
          },
        });
      };

      for (const art of [true, false]) {
        const url = page.url().split('?')[0] + (art ? '' : '?art=0');
        await page.goto(url);
        await page.waitForFunction(() => !!window.__game);
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        // 1. Solo quiz (banner visible on desktop & mobile when art=true, absent when art=false)
        await t.game('newGame', { mode: 'quick', seed: 297 });
        await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quiz ready');
        for (const [q, expectPeriod, expectPlace] of [
          [Q_1832, 'Frontier Springs 1804–1874', 'Illustration · Central Avenue'],
          [Q_BASEBALL, 'Modern Spa City 2000–2026', 'Illustration · The Ballfields'],
        ]) {
          await setQ(q);
          await t.waitFrames(3);
          const before = await page.evaluate(() => {
            const card = document.querySelector('#scene-quiz .qcard');
            const meta = card?.querySelector('.qmeta')?.innerText || '';
            const period = card?.querySelector('.qmeta .qperiod')?.innerText || '';
            const banner = card?.querySelector('.qbanner');
            const bannerEraEl = banner?.querySelector('.qera');
            const cap = banner?.querySelector('.qcap')?.innerText || '';
            const artFilter = banner?.querySelector('.qart') ? getComputedStyle(banner.querySelector('.qart')).filter : null;
            const dataEra = banner ? banner.getAttribute('data-era') : null;
            return { meta, period, hasBanner: !!banner, hasBannerEra: !!bannerEraEl, cap, artFilter, dataEra };
          });
          t.expect(before.meta.includes(expectPeriod), `art=${art} ${q.id} before answer: .qmeta carries question period "${expectPeriod}" (got "${before.meta}")`);
          t.expect(before.period.includes('Question period:') && before.period.includes(expectPeriod), `art=${art} ${q.id}: .qperiod attributes date unambiguously to question ("${before.period}")`);
          if (art) {
            t.equal(before.hasBanner, true, `${q.id}: banner present with art`);
            t.equal(before.hasBannerEra, false, `${q.id}: no .qera date badge printed on illustration banner`);
            t.equal(before.dataEra, null, `${q.id}: .qbanner has no data-era attribute`);
            t.equal(before.cap, expectPlace, `${q.id}: banner caption names only "${expectPlace}"`);
            t.expect(before.artFilter === 'none' || before.artFilter === '', `${q.id}: district art has no era CSS filter (got ${before.artFilter})`);
          } else {
            t.equal(before.hasBanner, false, `${q.id}: no banner with ?art=0 while date range remains in .qmeta`);
          }

          // Answer and confirm explanation + period + unchanged badge/source survive afterward
          await t.game('act', 'answer', 'correct');
          await t.waitFrames(3);
          const after = await page.evaluate(() => {
            const card = document.querySelector('#scene-quiz .qcard');
            return {
              meta: card?.querySelector('.qmeta')?.innerText || '',
              expl: card?.querySelector('.expl')?.innerText || '',
              src: card?.querySelector('.src')?.innerText || '',
              hasBannerEra: !!card?.querySelector('.qbanner .qera'),
            };
          });
          t.expect(after.meta.includes(expectPeriod), `art=${art} ${q.id} after answer: period remains in .qmeta`);
          t.expect(after.expl.includes(q.explanation.slice(0, 30)), `art=${art} ${q.id} after answer: exact explanation preserved`);
          t.expect(after.src.includes(q.source), `art=${art} ${q.id} after answer: exact source preserved`);
          t.equal(after.hasBannerEra, false, `art=${art} ${q.id} after answer: no .qera on banner`);
        }

        // 2. Trail docked question (including phone dock) + Trailhead (node 6) vs Quapaw Baths (node 5) location fact with & without art
        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
        await landOn(t, 5);
        await phase(t, 'question');
        await setQ(Q_BASEBALL);
        await t.waitFrames(3);
        const dock = await page.evaluate(() => {
          const card = document.querySelector('#modal .qcard');
          return {
            meta: card?.querySelector('.qmeta')?.innerText || '',
            hasBannerEra: !!card?.querySelector('.qbanner .qera'),
            cap: card?.querySelector('.qbanner .qcap')?.innerText || '',
          };
        });
        t.expect(dock.meta.includes('Modern Spa City 2000–2026'), `art=${art} dock: period remains visible in .qmeta ("${dock.meta}")`);
        t.equal(dock.hasBannerEra, false, `art=${art} dock: no .qera on banner`);

        // Return to roll at Trailhead (node 6, as after a Summit miss) and at Quapaw Baths (node 5)
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 6 }] }, question: null });
        await t.waitFrames(3);
        const atTrailhead = await page.evaluate(() => {
          const fig = document.querySelector('#panel .here');
          return { exists: !!fig, img: !!fig?.querySelector('img'), text: fig?.querySelector('figcaption')?.innerText || '' };
        });
        t.equal(atTrailhead.exists, true, `art=${art} trailhead 6: .here location card exists`);
        t.equal(atTrailhead.img, art, `art=${art} trailhead 6: image presence matches art setting`);
        t.expect(atTrailhead.text.includes('Grand Promenade trailhead') && atTrailhead.text.includes('Bathhouse Row') && !atTrailhead.text.includes('tile dome'),
          `art=${art} trailhead 6: names trailhead & district without Quapaw dome blurb (${JSON.stringify(atTrailhead)})`);

        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 5 }] }, question: null });
        await t.waitFrames(3);
        const atQuapaw = await page.evaluate(() => {
          const fig = document.querySelector('#panel .here');
          return { exists: !!fig, img: !!fig?.querySelector('img'), text: fig?.querySelector('figcaption')?.innerText || '' };
        });
        t.equal(atQuapaw.exists, true, `art=${art} Quapaw 5: .here location card exists`);
        t.expect(atQuapaw.text.includes('Quapaw Baths') && atQuapaw.text.includes('1922 · the widest front on the Row, under a tile dome'),
          `art=${art} Quapaw 5: keeps Quapaw Baths dome blurb on landmark (${JSON.stringify(atQuapaw)})`);
      }
    },
  },
];
