// W4-B06 (W5-S2-18 / w5s2-night):
// Verify independent identity, warning/danger, reward/honor, selected, and focus color roles
// in Day and Night themes across Title, six Era Express chapters (including live theme switching
// without leaving the selected chapter), Feedback, Toast, Standings/Win, and Focus (color + grayscale).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const ALL4 = ['Sports', 'Entertainment', 'Nature & Lakes', 'People'];
const CYAN_RGB = 'rgb(79, 195, 255)';
const OLD_ALARM_RED = 'rgb(255, 90, 90)';

const SHOT_DIR = process.env.W4B06_SHOTS_DIR || '';

async function saveShot(page, name, grayscale = false) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  if (grayscale) await page.evaluate(() => { document.documentElement.style.filter = 'grayscale(1)'; });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
  if (grayscale) await page.evaluate(() => { document.documentElement.style.filter = ''; });
}

const CONTRAST_HELPERS = `
  const parseRgb = (c) => {
    const m = (c || '').match(/[\\d.]+/g);
    if (!m || m.length < 3) return [0, 0, 0, 1];
    return [Number(m[0]), Number(m[1]), Number(m[2]), m[3] !== undefined ? Number(m[3]) : 1];
  };
  const blend = (fg, bg) => {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  };
  const effectiveBg = (el) => {
    const stack = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = parseRgb(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) stack.push(c);
      if (c[3] >= 0.999) break;
    }
    let cur = [255, 255, 255, 1];
    for (let i = stack.length - 1; i >= 0; i--) cur = blend(stack[i], cur);
    return cur;
  };
  const lum = ([r, g, b]) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (c1, c2) => {
    const l1 = lum(c1), l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const hslL = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    return (Math.max(r, g, b) + Math.min(r, g, b)) / 2 * 100;
  };
  const rgbDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
`;

async function measureThemeRoles(page) {
  return page.evaluate((helpers) => {
    const fn = new Function(helpers + `
      const cs = getComputedStyle(document.body);
      const resolve = (v) => {
        const d = document.createElement('span');
        d.style.color = 'var(' + v + ')';
        document.body.appendChild(d);
        const out = getComputedStyle(d).color;
        d.remove();
        return out;
      };
      const names = ['--color-primary', '--color-accent', '--color-danger', '--color-success', '--color-reward', '--color-reward-trim', '--color-selected', '--focus-ink', '--focus-paper', '--control-edge'];
      const tokens = Object.fromEntries(names.map((n) => [n, resolve(n)]));
      const card = document.querySelector('.title-card');
      const cardBg = effectiveBg(card);
      const logo = document.querySelector('.logo');
      const logoSpan = document.querySelector('.logo span');
      const warn = document.querySelector('.save-warn');
      const primary = document.querySelector('.title-card .btn.primary');
      return {
        theme: document.body.dataset.theme || 'light',
        tokens,
        logoContrast: ratio(parseRgb(getComputedStyle(logo).color), cardBg),
        logoSpanColor: getComputedStyle(logoSpan).color,
        logoSpanContrast: ratio(parseRgb(getComputedStyle(logoSpan).color), cardBg),
        accentDangerDist: rgbDist(parseRgb(tokens['--color-accent']), parseRgb(tokens['--color-danger'])),
        accentRewardDist: rgbDist(parseRgb(tokens['--color-accent']), parseRgb(tokens['--color-reward'])),
        focusContrast: ratio(parseRgb(tokens['--focus-ink']), parseRgb(tokens['--focus-paper'])),
        controlEdgeContrast: ratio(parseRgb(tokens['--control-edge']), cardBg),
        primaryContrast: ratio(
          parseRgb(getComputedStyle(primary).color),
          parseRgb(getComputedStyle(primary).backgroundColor)[3] > 0.5
            ? parseRgb(getComputedStyle(primary).backgroundColor)
            : parseRgb(tokens['--color-primary'])
        ),
        warn: warn ? {
          textContrast: ratio(parseRgb(getComputedStyle(warn).color), effectiveBg(warn)),
          borderContrast: ratio(parseRgb(getComputedStyle(warn).borderLeftColor), effectiveBg(warn)),
          borderWidth: parseFloat(getComputedStyle(warn).borderLeftWidth),
          before: getComputedStyle(warn, '::before').content,
        } : null,
      };
    `);
    return fn();
  }, CONTRAST_HELPERS);
}

async function measureEras(page) {
  return page.evaluate((helpers) => {
    const fn = new Function(helpers + `
      const pageBg = effectiveBg(document.querySelector('.era-page'));
      return [...document.querySelectorAll('.era-card')].map((el) => {
        const cs = getComputedStyle(el);
        const bg = parseRgb(cs.backgroundColor);
        const ink = parseRgb(cs.color);
        const border = parseRgb(cs.borderTopColor);
        return {
          era: el.dataset.era,
          bg: cs.backgroundColor,
          ink: cs.color,
          border: cs.borderTopColor,
          lightness: hslL(bg),
          inkContrast: ratio(ink, bg),
          borderVsPage: ratio(border, pageBg),
          borderVsCard: ratio(border, bg),
          boxShadow: cs.boxShadow,
        };
      });
    `);
    return fn();
  }, CONTRAST_HELPERS);
}

export const tests = [
  {
    name: 'W5-S2-18 Day & Night separate identity, warning, reward, selected, and focus roles across Title, Eras, Feedback, Toast, and Standings',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const vp = t.viewport;
      const page = t.page;

      // Inject a benign visible storage warning banner via newer-save check simulation (or non-destructive save warning)
      // by blocking localStorage.setItem temporarily on Title so real .save-warn renders in both themes.
      for (const theme of ['light', 'dark']) {
        await t.game('setState', { settings: { theme, motion: 'reduced', sound: false, seenCoach: true, timer: 0 } });
        await t.game('scene', 'title');
        await waitFor(t, (s) => s.scene === 'title' && s.ui.theme === theme, 4000, `title ${theme}`);

        // Trigger real .save-warn by briefly failing storage on a harmless settings save, then restore
        await page.evaluate(() => {
          const orig = Storage.prototype.setItem;
          Storage.prototype.setItem = () => { throw new Error('denied'); };
          try { window.__game.setState({ settings: { seenCoach: true } }); } finally { Storage.prototype.setItem = orig; }
        });
        await page.waitForSelector('.title-card .save-warn', { timeout: 3000 });

        const info = await measureThemeRoles(page);
        t.expect(info.logoContrast >= 4.5, `${theme} title logo contrast >= 4.5 (${info.logoContrast.toFixed(2)})`);
        t.expect(info.logoSpanContrast >= 4.5, `${theme} title subtitle contrast >= 4.5 (${info.logoSpanContrast.toFixed(2)})`);
        t.expect(info.focusContrast >= 3, `${theme} focus pair contrast >= 3 (${info.focusContrast.toFixed(2)})`);
        t.expect(info.controlEdgeContrast >= 3, `${theme} control edge contrast >= 3 (${info.controlEdgeContrast.toFixed(2)})`);
        t.expect(info.primaryContrast >= 4.5, `${theme} primary button text contrast >= 4.5 (${info.primaryContrast.toFixed(2)})`);
        t.expect(info.warn && info.warn.textContrast >= 4.5, `${theme} save-warn text >= 4.5`);
        t.expect(info.warn && info.warn.borderContrast >= 3, `${theme} save-warn danger border >= 3`);
        t.expect(info.warn && info.warn.borderWidth >= 6, `${theme} save-warn thick left border`);
        t.expect(info.warn && info.warn.before.includes('⚠'), `${theme} save-warn pairs danger with ⚠ mark: ${info.warn?.before}`);

        if (theme === 'dark') {
          t.expect(info.logoSpanColor !== OLD_ALARM_RED, `Night title subtitle removes alarm red #FF5A5A: ${info.logoSpanColor}`);
          t.expect(info.logoSpanColor !== info.tokens['--color-danger'], 'Night title subtitle distinct from danger');
          t.expect(info.logoSpanColor !== info.tokens['--color-selected'], 'Night title subtitle distinct from selected cyan');
          t.expect(info.logoSpanColor !== info.tokens['--color-reward'], 'Night title subtitle distinct from reward brass');
          t.expect(info.accentDangerDist >= 120, `Night identity accent far from danger (${info.accentDangerDist.toFixed(1)})`);
          t.expect(info.tokens['--color-reward'] !== CYAN_RGB, `Night reward is brass, never cyan: ${info.tokens['--color-reward']}`);
          t.expect(info.tokens['--color-reward-trim'] !== CYAN_RGB, `Night reward trim avoids cyan: ${info.tokens['--color-reward-trim']}`);
        }

        // Verify keyboard focus on primary CTA preserves enamel bevel + two-tone focus ring
        await page.keyboard.press('Tab');
        const btn = page.locator('.title-card .btn.primary');
        await btn.focus();
        const fState = await btn.evaluate((b) => {
          const cs = getComputedStyle(b);
          return { vis: b.matches(':focus-visible'), outline: cs.outlineStyle, shadow: cs.boxShadow };
        });
        t.expect(fState.vis && fState.outline === 'solid' && fState.shadow.includes('0px 0px 0px 2px') && fState.shadow.includes('inset'),
          `${theme} title primary focus keeps two-tone ring + bevel`);

        await saveShot(page, `${vp}-title-${theme}`, false);
        await saveShot(page, `${vp}-title-${theme}-gray`, true);
      }

      // Restore healthy storage write
      await t.game('setState', { settings: { theme: 'light', motion: 'reduced', sound: false, seenCoach: true, timer: 0 } });

      // --- 2. Six Era Express Chapters + Live Theme Switch Without Leaving Selected Chapter ---
      await t.game('scene', 'era');
      await waitFor(t, (s) => s.scene === 'era', 4000, 'era picker');

      const dayEras = await measureEras(page);
      t.equal(dayEras.length, 6, 'Day has 6 era chapters');
      t.equal(new Set(dayEras.map((e) => e.border)).size, 6, 'Day 6 era trims are distinct');
      for (const e of dayEras) {
        t.expect(e.lightness >= 75, `Day ${e.era} uses light paper (L=${e.lightness.toFixed(1)})`);
        t.expect(e.inkContrast >= 7, `Day ${e.era} ink contrast >= 7 (${e.inkContrast.toFixed(2)})`);
        t.expect(e.borderVsPage >= 3 && e.borderVsCard >= 3, `Day ${e.era} trim >= 3 vs page (${e.borderVsPage.toFixed(2)}) & card (${e.borderVsCard.toFixed(2)})`);
      }

      // Focus an era card and verify focus ring + left stripe both survive
      await page.keyboard.press('Tab');
      const roarCard = page.locator('.era-card[data-era="roaring"]');
      await roarCard.focus();
      const eraFocus = await roarCard.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { vis: el.matches(':focus-visible'), outline: cs.outlineStyle, shadow: cs.boxShadow };
      });
      t.expect(eraFocus.vis && eraFocus.outline === 'solid' && eraFocus.shadow.includes('inset') && eraFocus.shadow.includes('0px 0px 0px 2px'),
        'Day era-card focus keeps left stripe and two-tone ring');
      await saveShot(page, `${vp}-eras-light`, false);

      // Switch to Dark via Settings -> Back and verify we stay on #scene-era with coherent dark Night papers
      await page.click('#btn-settings');
      await waitFor(t, (s) => s.scene === 'settings', 4000, 'settings from era');
      await page.click('[data-act="set"][data-arg="theme=dark"]');
      await page.click('#scene-settings [data-act="back"]');
      await waitFor(t, (s) => s.scene === 'era' && s.ui.theme === 'dark', 4000, 'returned to era in dark');

      const nightEras = await measureEras(page);
      t.equal(nightEras.length, 6, 'Night has 6 era chapters');
      t.equal(new Set(nightEras.map((e) => e.border)).size, 6, 'Night 6 era trims are distinct');
      const nightLs = nightEras.map((e) => e.lightness);
      t.expect(Math.max(...nightLs) <= 25 && (Math.max(...nightLs) - Math.min(...nightLs)) <= 8,
        `Night era cards use coherent dark paper band: ${nightLs.map((x) => x.toFixed(1)).join(', ')}`);
      for (const e of nightEras) {
        t.expect(e.inkContrast >= 4.5, `Night ${e.era} ink contrast >= 4.5 (${e.inkContrast.toFixed(2)})`);
        t.expect(e.borderVsPage >= 3 && e.borderVsCard >= 3, `Night ${e.era} trim >= 3 vs page (${e.borderVsPage.toFixed(2)}) & card (${e.borderVsCard.toFixed(2)})`);
      }
      await saveShot(page, `${vp}-eras-dark`, false);
      await saveShot(page, `${vp}-eras-dark-gray`, true);

      // Enter the selected Roaring chapter and switch Dark -> Light -> Dark without leaving the chapter!
      await page.click('.era-card[data-era="roaring"]');
      let st = await waitFor(t, (s) => s.scene === 'quiz' && s.quiz?.era === 'roaring', 4000, 'roaring chapter quiz');
      const q1Id = st.question.id;
      const darkCardL = await page.evaluate((helpers) => {
        return new Function(helpers + 'return hslL(effectiveBg(document.querySelector(".qcard")));')();
      }, CONTRAST_HELPERS);
      t.expect(darkCardL <= 25, `Selected chapter starts on dark paper (L=${darkCardL.toFixed(1)})`);

      await page.click('#btn-settings');
      await waitFor(t, (s) => s.scene === 'settings', 4000, 'settings from chapter quiz');
      await page.click('[data-act="set"][data-arg="theme=light"]');
      await page.click('#scene-settings [data-act="back"]');
      st = await waitFor(t, (s) => s.scene === 'quiz' && s.ui.theme === 'light', 4000, 'returned to chapter quiz in light');
      t.equal(st.quiz.era, 'roaring', 'stayed in selected Roaring chapter after Dark->Light switch');
      t.equal(st.question.id, q1Id, 'preserved exact chapter question across theme switch');
      const lightCardL = await page.evaluate((helpers) => {
        return new Function(helpers + 'return hslL(effectiveBg(document.querySelector(".qcard")));')();
      }, CONTRAST_HELPERS);
      t.expect(lightCardL >= 80, `Selected chapter updates to light paper (L=${lightCardL.toFixed(1)})`);

      // Switch back Light -> Dark without leaving chapter
      await page.click('#btn-settings');
      await page.click('[data-act="set"][data-arg="theme=dark"]');
      await page.click('#scene-settings [data-act="back"]');
      st = await waitFor(t, (s) => s.scene === 'quiz' && s.ui.theme === 'dark', 4000, 'returned to chapter quiz in dark');
      t.equal(st.quiz.era, 'roaring', 'stayed in Roaring chapter after Light->Dark switch');
      t.equal(st.question.id, q1Id, 'question still unchanged');

      // --- 3. Feedback (✔ success & ✘ danger), Toast (no cyan in Night), and Standings/Honor (no cyan in Night) ---
      for (const theme of ['light', 'dark']) {
        await page.evaluate(() => { localStorage.clear(); });
        // Right answer + achievement toast on Trail landmark
        await soloGame(t, { seed: 297, target: 4, players: [H1, { kind: 'ai', level: 'medium' }], settings: { theme, motion: 'reduced', sound: false, seenCoach: true, timer: 0 } });
        // Check destination selection vs landmark reward edge + qualified leader honor badge
        await t.game('setState', { trail: { players: [{ node: 0, stamps: ALL4, tickets: 5 }, { node: 0, stamps: ALL4.slice(0, 2), tickets: 3 }] } });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        const selCheck = await page.evaluate((helpers) => {
          const fn = new Function(helpers + `
            const sel = document.querySelector('.dest.sel');
            const bg = effectiveBg(sel);
            const lead = document.querySelector('.pname small.lead');
            const ahead = document.querySelector('.pl.ahead');
            return {
              selBorder: getComputedStyle(sel).borderTopColor,
              selContrast: ratio(parseRgb(getComputedStyle(sel).borderTopColor), bg),
              leadBorder: lead ? getComputedStyle(lead).borderTopColor : null,
              aheadShadow: ahead ? getComputedStyle(ahead).boxShadow : '',
            };
          `);
          return fn();
        }, CONTRAST_HELPERS);
        t.expect(selCheck.selContrast >= 3, `${theme} selected destination border >= 3 (${selCheck.selContrast.toFixed(2)})`);
        if (theme === 'dark') {
          t.expect(selCheck.leadBorder && selCheck.leadBorder !== CYAN_RGB, `Night lead honor badge avoids cyan: ${selCheck.leadBorder}`);
          t.expect(!selCheck.aheadShadow.includes(CYAN_RGB), `Night ahead honor stripe avoids cyan: ${selCheck.aheadShadow}`);
        }

        // Right answer on Bathhouse Row landmark -> .fb.ok + #toast achievement
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 0, stamps: [], tickets: 5 }, { node: 0, stamps: [], tickets: 3 }] } });
        await landOn(t, 5);
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await page.waitForFunction(() => document.querySelector('#toast.on .toast-i'), null, { timeout: 4000 });
        const okFb = await page.evaluate((helpers) => {
          const fn = new Function(helpers + `
            const fb = document.querySelector('.fb.ok');
            const v = fb.querySelector('.verdict');
            const rightAns = document.querySelector('.ans.right');
            const ti = document.querySelector('#toast .toast-i');
            return {
              verdictBefore: getComputedStyle(v, '::before').content,
              verdictContrast: ratio(parseRgb(getComputedStyle(v).color), effectiveBg(fb)),
              mark: rightAns.querySelector('.mark')?.textContent?.trim(),
              ansContrast: ratio(parseRgb(getComputedStyle(rightAns).color), effectiveBg(rightAns)),
              toastBorder: getComputedStyle(ti).borderTopColor,
              toastTextContrast: ratio(parseRgb(getComputedStyle(ti).color), effectiveBg(ti)),
            };
          `);
          return fn();
        }, CONTRAST_HELPERS);
        t.expect(okFb.verdictBefore.includes('✔') && okFb.mark === '✔', `${theme} success pairs verdict & row with ✔`);
        t.expect(okFb.verdictContrast >= 4.5 && okFb.ansContrast >= 4.5, `${theme} success contrast >= 4.5`);
        t.expect(okFb.toastTextContrast >= 4.5, `${theme} toast text contrast >= 4.5 (${okFb.toastTextContrast.toFixed(2)})`);
        if (theme === 'dark') t.expect(okFb.toastBorder !== CYAN_RGB, `Night toast avoids cyan: ${okFb.toastBorder}`);
        await saveShot(page, `${vp}-feedback-ok-${theme}`, false);

        // Wrong answer -> .fb.bad + ✘
        await t.game('act', 'continue');
        await t.game('act', 'stopAI');
        await t.game('setState', { trail: { phase: 'roll', turn: 0, roll: null, dests: [], rerolled: false } });
        await t.game('act', 'stopAI');
        await landOn(t, 15);
        await phase(t, 'question');
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        const badFb = await page.evaluate((helpers) => {
          const fn = new Function(helpers + `
            const fb = document.querySelector('.fb.bad');
            const v = fb.querySelector('.verdict');
            const wrongAns = document.querySelector('.ans.wrong');
            return {
              verdictBefore: getComputedStyle(v, '::before').content,
              verdictContrast: ratio(parseRgb(getComputedStyle(v).color), effectiveBg(fb)),
              borderContrast: ratio(parseRgb(getComputedStyle(fb).borderLeftColor), effectiveBg(fb)),
              mark: wrongAns.querySelector('.mark')?.textContent?.trim(),
            };
          `);
          return fn();
        }, CONTRAST_HELPERS);
        t.expect(badFb.verdictBefore.includes('✘') && badFb.mark === '✘', `${theme} miss pairs verdict & row with ✘`);
        t.expect(badFb.verdictContrast >= 4.5 && badFb.borderContrast >= 3, `${theme} miss contrast >= 4.5 / border >= 3`);

        // Standings & Win honor chrome (podium p1, standings table, cast li.win)
        await t.game('act', 'continue');
        await t.game('act', 'stopAI');
        const s0 = await t.state();
        await t.game('setState', {
          trail: {
            phase: 'summit',
            turn: 0,
            pending: { kind: 'summit', cat: ALL4[0] },
            players: [{ node: s0.board.tower, stamps: ALL4, tickets: 6 }, { node: 62, stamps: ALL4.slice(0, 2), tickets: 3 }],
          },
        });
        await t.game('act', 'stopAI');
        await t.game('act', 'continue');
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.scene === 'win', 4000, `win ${theme}`);

        const winMetrics = await page.evaluate((helpers) => {
          const fn = new Function(helpers + `
            const p1 = document.querySelector('.pod.p1');
            const winCast = document.querySelector('.cast li.win');
            const td = document.querySelector('.standings tbody td');
            return {
              p1Border: getComputedStyle(p1).borderTopColor,
              p1BorderContrast: ratio(parseRgb(getComputedStyle(p1).borderTopColor), effectiveBg(p1.parentElement)),
              castWinBorder: winCast ? getComputedStyle(winCast).borderLeftColor : null,
              castWinWidth: winCast ? parseFloat(getComputedStyle(winCast).borderLeftWidth) : 0,
              castWinContrast: winCast ? ratio(parseRgb(getComputedStyle(winCast).borderLeftColor), effectiveBg(winCast)) : 99,
              standingsContrast: ratio(parseRgb(getComputedStyle(td).color), effectiveBg(td)),
            };
          `);
          return fn();
        }, CONTRAST_HELPERS);
        t.expect(winMetrics.p1BorderContrast >= 3, `${theme} podium 1st brass edge >= 3 (${winMetrics.p1BorderContrast.toFixed(2)})`);
        t.expect(winMetrics.standingsContrast >= 4.5, `${theme} standings text >= 4.5 (${winMetrics.standingsContrast.toFixed(2)})`);
        if (winMetrics.castWinBorder) {
          t.expect(winMetrics.castWinWidth >= 6, `${theme} cast winner quote has 6px brass stripe`);
          t.expect(winMetrics.castWinContrast >= 3, `${theme} cast winner brass edge >= 3 (${winMetrics.castWinContrast.toFixed(2)})`);
        }
        if (theme === 'dark') {
          t.expect(winMetrics.p1Border !== CYAN_RGB, `Night podium 1st avoids cyan: ${winMetrics.p1Border}`);
          t.expect(winMetrics.castWinBorder !== CYAN_RGB, `Night cast winner avoids cyan: ${winMetrics.castWinBorder}`);
        }
        await saveShot(page, `${vp}-win-${theme}`, false);
        await saveShot(page, `${vp}-win-${theme}-gray`, true);
      }
    },
  },
];
