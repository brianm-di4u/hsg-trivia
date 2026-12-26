// WF-7 Wave 8 Batch W8-B02 regression tests for W6-S1-02 (merged W6-S2-03, W6-S4-05, W6-S5-04, CD-WF6-28, CD-WF6-26, CD-WF6-22):
// Covers all 5 acceptance checks:
// - mobile_notice_lane_unclipped
// - mobile_departure_toast_untruncated
// - mobile_achievement_toast_reward_readable
// - mobile_notice_lane_no_midword_truncation
// - mobile_320_toast_goal_and_unlock_unclipped
// Verifies fixed non-reflowing two-line mobile notice lane (--toast-lane: 44px <= 540px) keeps
// Departure goal and Achievement Title/Cover unlocks 100% unclipped (scrollWidth <= clientWidth)
// across 320x568 and 390x844 at 100% and 130% textScale (Day & Night), preserves locked DOM strings
// and .toast-k in DOM, keeps #stage.height >= 180px with 0 px #stage/#btn-zoom reflow, and keeps COACH[1] <= 568px.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W8_B02_SHOT_DIR || '';
const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settleLayout(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectToastLane(page) {
  return page.evaluate(() => {
    const toast = document.querySelector('#toast');
    const inner = toast?.querySelector('.toast-i');
    const stage = document.querySelector('#stage');
    const zoom = document.querySelector('#btn-zoom');
    const topbar = document.querySelector('#topbar');
    const panel = document.querySelector('#panel');
    const kEl = inner?.querySelector('.toast-k') || null;
    const strongEl = inner?.querySelector('strong') || null;
    const spans = [...(inner?.querySelectorAll('span') || [])].map((s) => ({
      cls: s.className,
      text: s.textContent,
      scrollW: Math.ceil(s.scrollWidth),
      clientW: Math.ceil(s.clientWidth),
      overflowPx: Math.max(0, s.scrollWidth - s.clientWidth),
      rect: s.getBoundingClientRect().toJSON(),
    }));
    const bodySpan = inner?.querySelector(':scope > span:not(.toast-k)') || null;
    const unlockEl = inner?.querySelector('.toast-unlock') || null;
    const tr = toast.getBoundingClientRect().toJSON();
    const sr = stage.getBoundingClientRect().toJSON();
    const zr = zoom.getBoundingClientRect().toJSON();
    const tbr = topbar.getBoundingClientRect().toJSON();
    const pr = panel.getBoundingClientRect().toJSON();
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      toastOn: toast.classList.contains('on'),
      toastLane: getComputedStyle(document.body).getPropertyValue('--toast-lane').trim(),
      toastH: getComputedStyle(document.body).getPropertyValue('--toast-h').trim(),
      textContent: toast.textContent,
      innerText: toast.innerText,
      hasToastK: !!kEl,
      toastKText: kEl?.textContent || '',
      strong: strongEl ? {
        text: strongEl.textContent,
        scrollW: Math.ceil(strongEl.scrollWidth),
        clientW: Math.ceil(strongEl.clientWidth),
        overflowPx: Math.max(0, strongEl.scrollWidth - strongEl.clientWidth),
        rect: strongEl.getBoundingClientRect().toJSON(),
      } : null,
      bodySpan: bodySpan ? {
        text: bodySpan.textContent,
        scrollW: Math.ceil(bodySpan.scrollWidth),
        clientW: Math.ceil(bodySpan.clientWidth),
        overflowPx: Math.max(0, bodySpan.scrollWidth - bodySpan.clientWidth),
        rect: bodySpan.getBoundingClientRect().toJSON(),
      } : null,
      unlock: unlockEl ? {
        text: unlockEl.textContent,
        scrollW: Math.ceil(unlockEl.scrollWidth),
        clientW: Math.ceil(unlockEl.clientWidth),
        overflowPx: Math.max(0, unlockEl.scrollWidth - unlockEl.clientWidth),
        rect: unlockEl.getBoundingClientRect().toJSON(),
      } : null,
      spans,
      toastRect: tr,
      innerRect: inner?.getBoundingClientRect().toJSON() || null,
      stageRect: sr,
      zoomRect: zr,
      topbarRect: tbr,
      panelRect: pr,
    };
  });
}

function assertLaneClearAndZeroShift(t, m, ref, label) {
  t.equal(m.overflowX, false, `${label}: zero horizontal page overflow`);
  t.equal(m.toastH, '0px', `${label}: --toast-h stays 0px on Trail Game`);
  t.expect(m.stageRect.height >= 180, `${label}: #stage.height >= 180px (got ${m.stageRect.height.toFixed(1)})`);
  t.expect(!hitRect(m.toastRect, m.stageRect) && m.toastRect.bottom <= m.stageRect.top + 0.5,
    `${label}: #toast stays strictly above #stage (toast.bottom=${m.toastRect.bottom.toFixed(1)} <= stage.top=${m.stageRect.top.toFixed(1)})`);
  t.expect(!hitRect(m.toastRect, m.topbarRect) && m.toastRect.top >= m.topbarRect.bottom - 0.5,
    `${label}: #toast stays strictly below #topbar (toast.top=${m.toastRect.top.toFixed(1)} >= topbar.bottom=${m.topbarRect.bottom.toFixed(1)})`);
  t.expect(!hitRect(m.toastRect, m.panelRect), `${label}: #toast clears #panel`);
  if (ref) {
    t.expect(Math.abs(m.stageRect.top - ref.stageRect.top) <= 0.5 && Math.abs(m.stageRect.height - ref.stageRect.height) <= 0.5,
      `${label}: 0 px #stage reflow (${ref.stageRect.top}->${m.stageRect.top}, ${ref.stageRect.height}->${m.stageRect.height})`);
    t.expect(Math.abs(m.zoomRect.top - ref.zoomRect.top) <= 0.5,
      `${label}: 0 px #btn-zoom shift (${ref.zoomRect.top}->${m.zoomRect.top})`);
  }
}

export const tests = [
  {
    name: 'W6-S1-02 mobile_notice_lane_unclipped, mobile_departure_toast_untruncated, mobile_achievement_toast_reward_readable & mobile_320_toast_goal_and_unlock_unclipped: 320x568 (100% & 130%) and 390x844 render Departure goal and Achievement Title/Cover unlocks unclipped with 0 px stage reflow and #stage >= 180px',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const baseUrl = page.url().split('?')[0];
      const configs = [
        { tag: '320-100-light', w: 320, h: 568, textScale: 1, theme: 'light', shot: true },
        { tag: '320-130-dark', w: 320, h: 568, textScale: 1.3, theme: 'dark', shot: true },
        { tag: '390-100-light', w: 390, h: 844, textScale: 1, theme: 'light', shot: true },
        { tag: '390-130-light', w: 390, h: 844, textScale: 1.3, theme: 'light', shot: false },
      ];

      for (let i = 0; i < configs.length; i++) {
        const cfg = configs[i];
        if (i > 0) {
          await page.goto(baseUrl);
          await page.waitForFunction(() => !!window.__game, null, { timeout: 5000 });
        }
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });

        await soloGame(t, {
          players: [H1],
          target: 6,
          seed: 612,
          settings: { timer: 0, motion: 'reduced', theme: cfg.theme, textScale: cfg.textScale, seenCoach: false, sound: false },
        });
        await phase(t, 'roll');
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Departure'), null, { timeout: 4000 });
        await settleLayout(page);

        // 1. Departure banner measurements
        const dep = await inspectToastLane(page);
        t.log(`${cfg.tag} departure: ` + JSON.stringify({
          lane: dep.toastLane,
          stageH: dep.stageRect.height,
          toastBot: dep.toastRect.bottom,
          stageTop: dep.stageRect.top,
          strongOver: dep.strong?.overflowPx,
          bodyOver: dep.bodySpan?.overflowPx,
          spanOvers: dep.spans.map((s) => [s.cls, s.overflowPx]),
        }));
        assertLaneClearAndZeroShift(t, dep, null, `${cfg.tag} departure`);
        t.equal(dep.hasToastK, true, `${cfg.tag} departure: .toast-k stays in DOM`);
        t.equal(dep.toastKText, 'Departure', `${cfg.tag} departure: .toast-k holds 'Departure'`);
        t.expect(dep.textContent.includes('Departure')
          && dep.textContent.includes('All aboard at Arlington Lawn')
          && dep.textContent.includes('Collect 6 stamps, then climb the Mountain Tower.'),
          `${cfg.tag} departure: preserves locked DOM strings (${dep.textContent})`);
        t.expect(dep.strong && dep.strong.overflowPx <= 1,
          `${cfg.tag} departure: strong unclipped (overflow=${dep.strong?.overflowPx}px, w=${dep.strong?.scrollW}/${dep.strong?.clientW})`);
        t.expect(dep.bodySpan && dep.bodySpan.overflowPx <= 1,
          `${cfg.tag} departure: goal span unclipped (overflow=${dep.bodySpan?.overflowPx}px, w=${dep.bodySpan?.scrollW}/${dep.bodySpan?.clientW})`);
        for (const sp of dep.spans) {
          t.expect(sp.overflowPx <= 1, `${cfg.tag} departure: span.${sp.cls || 'plain'} scrollWidth <= clientWidth + 1 (${sp.scrollW}/${sp.clientW})`);
        }
        if (cfg.shot) await saveShot(page, `w8b02-s102-${cfg.tag}-departure`);

        // Roll -> verify Departure exits with 0 px #stage/#btn-zoom shift AND COACH[1] <= 568px on 320-100!
        await page.locator('#panel [data-act="roll"]').tap();
        await phase(t, ['choose', 'stuck']);
        await page.waitForFunction(() => !document.querySelector('#toast')?.classList.contains('on'), null, { timeout: 3000 });
        await settleLayout(page);
        const afterRoll = await inspectToastLane(page);
        t.expect(Math.abs(afterRoll.stageRect.top - dep.stageRect.top) <= 0.5
          && Math.abs(afterRoll.stageRect.height - dep.stageRect.height) <= 0.5,
          `${cfg.tag} departure exit: 0 px #stage reflow`);
        t.expect(Math.abs(afterRoll.zoomRect.top - dep.zoomRect.top) <= 0.5,
          `${cfg.tag} departure exit: 0 px #btn-zoom shift`);
        if (cfg.tag === '320-100-light') {
          const coach = await page.evaluate(() => document.querySelector('#panel .coach')?.getBoundingClientRect().toJSON() || null);
          t.expect(coach && coach.bottom <= 568, `320-100 choose: COACH[1] remains <= 568px (CD-WF6-22, bottom=${coach?.bottom?.toFixed(1)})`);
        }

        // 2. Earn first district stamp naturally -> triggers 'Ink on the Passport' ('Title: Stamp Collector')
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [] } });
        await phase(t, 'roll');
        const beforeAch = await inspectToastLane(page);
        const s0 = await t.state();
        await landOn(t, s0.board.landmarks['Places & Landmarks']);
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'), null, { timeout: 5000 });
        await settleLayout(page);

        const ach = await inspectToastLane(page);
        t.log(`${cfg.tag} first-stamp ach: ` + JSON.stringify({
          lane: ach.toastLane,
          stageH: ach.stageRect.height,
          toastBot: ach.toastRect.bottom,
          stageTop: ach.stageRect.top,
          strongOver: ach.strong?.overflowPx,
          bodyOver: ach.bodySpan?.overflowPx,
          unlockOver: ach.unlock?.overflowPx,
          spanOvers: ach.spans.map((s) => [s.cls, s.overflowPx]),
        }));
        assertLaneClearAndZeroShift(t, ach, beforeAch, `${cfg.tag} first-stamp achievement`);
        t.equal(ach.hasToastK, true, `${cfg.tag} achievement: .toast-k stays in DOM`);
        t.equal(ach.toastKText, 'Achievement', `${cfg.tag} achievement: .toast-k holds 'Achievement'`);
        t.expect(ach.textContent.includes('Ink on the Passport')
          && ach.textContent.includes('Win your first district stamp.')
          && ach.textContent.includes('Title: Stamp Collector'),
          `${cfg.tag} achievement: preserves locked DOM strings (${ach.textContent})`);
        t.expect(ach.innerText.includes('Ink on the Passport')
          && ach.innerText.includes('Win your first district stamp.')
          && ach.innerText.includes('Title: Stamp Collector'),
          `${cfg.tag} achievement: innerText preserves achievement title, description, and unlock`);
        t.expect(ach.strong && ach.strong.overflowPx <= 1,
          `${cfg.tag} achievement: strong unclipped (${ach.strong?.scrollW}/${ach.strong?.clientW})`);
        t.expect(ach.bodySpan && ach.bodySpan.overflowPx <= 1,
          `${cfg.tag} achievement: body span unclipped (${ach.bodySpan?.scrollW}/${ach.bodySpan?.clientW})`);
        for (const sp of ach.spans) {
          t.expect(sp.overflowPx <= 1, `${cfg.tag} achievement: span.${sp.cls || 'plain'} scrollWidth <= clientWidth + 1 (${sp.scrollW}/${sp.clientW})`);
        }
        if (cfg.shot) await saveShot(page, `w8b02-s102-${cfg.tag}-achievement`);

        // 3. Also test multi-reward unlock ('Top of the Mountain': Title: Summit Seeker · Cover: Copper) on 320 & 390!
        await t.game('act', 'continue');
        await phase(t, 'roll');
        await t.game('act', 'toastAchievements', ['first-summit'], { delayMs: 0 });
        await page.waitForFunction(() => document.querySelector('#toast.on')?.textContent?.includes('Top of the Mountain'), null, { timeout: 6000 });
        await settleLayout(page);
        const sumAch = await inspectToastLane(page);
        assertLaneClearAndZeroShift(t, sumAch, beforeAch, `${cfg.tag} first-summit achievement`);
        t.expect(sumAch.textContent.includes('Title: Summit Seeker · Cover: Copper'),
          `${cfg.tag} first-summit: preserves Title & Cover unlock string`);
        t.expect(sumAch.strong && sumAch.strong.overflowPx <= 1 && sumAch.bodySpan && sumAch.bodySpan.overflowPx <= 1,
          `${cfg.tag} first-summit: Title: Summit Seeker · Cover: Copper renders unclipped (strong=${sumAch.strong?.overflowPx}, body=${sumAch.bodySpan?.overflowPx})`);
      }
    },
  },
];
