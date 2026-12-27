// WF-7 Wave 8 Batch W8-B08 tests for W6-S1-07 (title_scores_use_pts_formatting):
// All five numeric score displays — Title Daily button, Title footer, live Quiz .qt-score,
// Trail Record Best Quick 10, and Daily shareText — format scores >= 1,000 consistently with
// en-US thousands separators via pts() / toLocaleString('en-US'), while preserving '—' for 0/none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const TODAY = '2026-12-27';
const FRESH_DAILY = '2026-12-26';
const SHOT_DIR = process.env.W8_B08_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B08_SHOT_PREFIX || 'w8b08-s107';

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}-${t.viewport}.png`) });
}

export const tests = [
  {
    name: 'W6-S1-07 shareText [node]: Daily shareText formats scores >= 1,000 with en-US commas while keeping date and circle row intact',
    node: true,
    async run() {
      const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
      globalThis.QUESTIONS = JSON.parse(fs.readFileSync(path.join(root, 'data/questions.json'), 'utf8'));
      globalThis.TIMELINE = JSON.parse(fs.readFileSync(path.join(root, 'data/timeline-lite.json'), 'utf8'));
      globalThis.GEO = JSON.parse(fs.readFileSync(path.join(root, 'data/board-geo.json'), 'utf8'));
      const { shareText } = await import('../src/js/quiz.js');
      const mk = (score, right = 6) => ({
        date: TODAY,
        total: 7,
        score,
        results: Array.from({ length: 7 }, (_, i) => ({ correct: i < right })),
      });
      assert.equal(
        shareText(mk(1250, 6)),
        `Valley of Vapors Trivia Trail — Daily ${TODAY}\n●●●●●●○  6/7 · 1,250 pts`,
        '1,250 formatted with comma in shareText',
      );
      assert.equal(
        shareText(mk(2420, 7)),
        `Valley of Vapors Trivia Trail — Daily ${TODAY}\n●●●●●●●  7/7 · 2,420 pts`,
        '2,420 formatted with comma in shareText',
      );
      assert.equal(
        shareText(mk(950, 5)),
        `Valley of Vapors Trivia Trail — Daily ${TODAY}\n●●●●●○○  5/7 · 950 pts`,
        'scores under 1,000 stay uncommaed',
      );
      assert.equal(
        shareText(mk(0, 0)),
        `Valley of Vapors Trivia Trail — Daily ${TODAY}\n○○○○○○○  0/7 · 0 pts`,
        'zero score formats cleanly as 0 pts',
      );
    },
  },
  {
    name: 'W6-S1-07 title_scores_use_pts_formatting: Title, live Quiz, Trail Record, and Daily #share all format scores >= 1,000 consistently via pts()',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.page.setViewportSize(t.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // 1. Seed best.quick = 1900 and today's daily result score = 1250 on Title screen.
      const todayIso = await t.page.evaluate(() => {
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      });
      const seeded = {
        v: 1,
        settings: { motion: 'reduced', sound: false, timer: 0, seenCoach: true },
        best: { quick: 1900, era: { roaring: 1450 } },
        daily: {
          last: todayIso,
          streak: 2,
          results: { [todayIso]: { score: 1250, right: 6, marks: '1111110' } },
          started: { [todayIso]: true },
        },
        trail: null,
      };
      await t.page.evaluate(([k, sv]) => { localStorage.setItem(k, JSON.stringify(sv)); }, [SAVE_KEY, seeded]);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => !!window.__game?.getState, null, { timeout: 6000 });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title scene');
      await t.waitForStable(4000);

      const titleUI = await t.page.evaluate(() => ({
        quick: (document.querySelector('#scene-title [data-act="quick"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        daily: (document.querySelector('#scene-title [data-act="daily"]')?.textContent || '').replace(/\s+/g, ' ').trim(),
        foot: (document.querySelector('#scene-title .foot')?.textContent || '').replace(/\s+/g, ' ').trim(),
      }));
      await maybeShot(t, 'title');

      t.expect(titleUI.quick.includes('best 1,900'), `Quick 10 button shows 'best 1,900': ${titleUI.quick}`);
      t.expect(titleUI.daily.includes('1,250 pts') && !titleUI.daily.includes('1250 pts'),
        `Daily Challenge button shows '1,250 pts': ${titleUI.daily}`);
      t.expect(titleUI.foot.includes('Best Quick 10: 1,900') && !titleUI.foot.includes('Best Quick 10: 1900'),
        `Title footer shows 'Best Quick 10: 1,900': ${titleUI.foot}`);

      // 2. Trail Record Other modes -> Best Quick 10 shows '1,900'.
      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene');
      await t.waitForStable(4000);
      const recBestQuick = await t.page.evaluate(() => {
        const li = [...document.querySelectorAll('#scene-record .rec-list li')].find((el) => /Best Quick 10/.test(el.textContent || ''));
        if (li) li.scrollIntoView({ block: 'center' });
        return (li?.querySelector('strong')?.textContent || '').trim();
      });
      t.equal(recBestQuick, '1,900', `Trail Record Best Quick 10 shows '1,900' (got ${recBestQuick})`);
      await maybeShot(t, 'record');

      // 3. Live Quiz header .qt-score formats running score >= 1,000 with comma.
      await t.game('newGame', { mode: 'quick', seed: 807 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick start');
      for (let i = 0; i < 7; i++) {
        await t.page.evaluate(() => {
          window.__game.setState({ question: { difficulty: 'medium' } });
          window.__game.act('answer', 'correct');
        });
        if (i < 6) await t.game('act', 'continue');
      }
      await t.waitForStable(4000);
      const qtScore = (await t.page.locator('.qt-score').innerText()).replace(/\s+/g, ' ').trim();
      t.equal(qtScore, '1,350 pts · streak 7', `Live quiz header formats 1,350 pts with comma (got ${qtScore})`);
      await maybeShot(t, 'quiz');

      // 4. Counted Daily Challenge #share textarea formats score >= 1,000 with comma.
      await t.game('newGame', { mode: 'daily', date: FRESH_DAILY });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'fresh daily start');
      for (let i = 0; i < 7; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      const dailyDone = await waitFor(t, (s) => s.scene === 'results', 4000, 'daily results');
      t.expect(dailyDone.quiz.score >= 1000, `7/7 Daily score >= 1,000 (got ${dailyDone.quiz.score})`);
      const wantFmt = dailyDone.quiz.score.toLocaleString('en-US');
      const shareVal = await t.page.locator('#share').inputValue();
      t.expect(shareVal.includes(`· ${wantFmt} pts`) && !shareVal.includes(`· ${dailyDone.quiz.score} pts`),
        `Daily #share formats score with comma (${wantFmt} pts): ${shareVal}`);

      // 5. Zero/unset best.quick still renders em-dash '—' on Title footer and Trail Record.
      await t.page.evaluate((k) => { localStorage.removeItem(k); }, SAVE_KEY);
      await t.page.reload({ waitUntil: 'domcontentloaded' });
      await t.page.waitForFunction(() => !!window.__game?.getState, null, { timeout: 6000 });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'fresh title');
      const emptyFoot = (await t.page.locator('#scene-title .foot').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(emptyFoot.includes('Best Quick 10: —'), `Empty save Title footer preserves em-dash: ${emptyFoot}`);
      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'fresh record');
      const emptyRec = await t.page.evaluate(() => {
        const li = [...document.querySelectorAll('#scene-record .rec-list li')].find((el) => /Best Quick 10/.test(el.textContent || ''));
        return (li?.querySelector('strong')?.textContent || '').trim();
      });
      t.equal(emptyRec, '—', 'Empty save Trail Record Best Quick 10 preserves em-dash');
    },
  },
];
