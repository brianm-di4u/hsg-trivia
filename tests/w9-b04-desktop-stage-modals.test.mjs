// WF-7 Wave 9 Batch W9-B04 regression tests for W6-S1-04 (CD-WF6-33):
// 1. Turn-1 desktop #panel (1280x800, 1024x800, seenCoach: false, 2 players):
//    .pname small.co ('same space') stays on a single line (height <= 1.6 * lineHeight),
//    <p class="objective"> stays mounted and visible (CD-WF6-33), all buttons >= 44 px,
//    and .here recovers Turn-1 visibility without crowding to a ~27 px sliver.
// 2. Centered non-docked Trail modals (Passport, Summit) on desktop/tablet (1280x800,
//    1024x800, 1019x800, 960x800, 768x800) keep full-width scrim over #panel while centering
//    .sheet over #stage (sheet.right <= panel.left), and collapse .passport .stamps to 1 column
//    whenever stage width < 620 px (and 1024x800 for readable columns).
// 3. Urgent #toast stays stage-aligned (toast.right <= panel.left) during centered modals.
// 4. drawBubble() paints zero AI speech bubble pixels on #board while a centered modal
//    covers #stage, while still painting normally when #stage is uncovered.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W9_B04_SHOT_DIR || '';
const ALL4 = ['History', 'Sports', 'People', 'Food & Culture'];

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectModalOverStage(page) {
  return page.evaluate(() => {
    const modal = document.querySelector('#modal');
    const sheet = modal?.querySelector('.sheet');
    const stage = document.querySelector('#stage');
    const panel = document.querySelector('#panel');
    const stamps = modal?.querySelector('.passport .stamps');
    const mr = modal.getBoundingClientRect();
    const sr = sheet.getBoundingClientRect();
    const stR = stage.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const cols = stamps ? getComputedStyle(stamps).gridTemplateColumns.trim().split(/\s+/).length : null;
    const stampTextMinW = stamps ? Math.min(...[...stamps.querySelectorAll('.stamp > div')].map((d) => d.getBoundingClientRect().width)) : null;
    return {
      vw: innerWidth,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      stageW: +stR.width.toFixed(1),
      stageCx: +((stR.left + stR.right) / 2).toFixed(1),
      panelLeft: +pr.left.toFixed(1),
      modalLeft: +mr.left.toFixed(1),
      modalRight: +mr.right.toFixed(1),
      sheetLeft: +sr.left.toFixed(1),
      sheetRight: +sr.right.toFixed(1),
      sheetCx: +((sr.left + sr.right) / 2).toFixed(1),
      cols,
      stampTextMinW: stampTextMinW == null ? null : +stampTextMinW.toFixed(1),
    };
  });
}

export const tests = [
  {
    name: 'W6-S1-04 w6s1_desktop_modal_stage_centered_and_same_space_nowrap: Turn-1 nowrap + objective + .here room, stage-centered Passport/Summit with <620px 1-col fallback, stage-aligned #toast, and drawBubble() suppression',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;

      // --- 1. Turn-1 #panel metrics on 1280x800 and 1024x800 with seenCoach: false (2 players) ---
      for (const [w, h, shot] of [[1280, 800, 'w9b04-s104-turn1-1280'], [1024, 800, '']]) {
        await page.setViewportSize({ width: w, height: h });
        await soloGame(t, {
          seed: 104,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', sound: false, theme: 'light', timer: 0, seenCoach: false },
        });
        await phase(t, 'roll');
        await waitFor(t, (s) => s.art.pending === 0, 5000, `${w} art settled`);
        await settle(page);

        const t1 = await page.evaluate(() => {
          const panel = document.querySelector('#panel');
          const pr = panel.getBoundingClientRect();
          const co = panel.querySelector('.pname small.co');
          const coR = co.getBoundingClientRect();
          const coCS = getComputedStyle(co);
          const coLH = parseFloat(coCS.lineHeight) || parseFloat(coCS.fontSize) * 1.2;
          const obj = panel.querySelector('p.objective');
          const objR = obj?.getBoundingClientRect();
          const here = panel.querySelector('.here');
          const hereR = here?.getBoundingClientRect();
          const hereVisH = hereR ? Math.max(0, Math.min(hereR.bottom, pr.bottom) - Math.max(hereR.top, pr.top)) : 0;
          const minBtnH = Math.min(...[...panel.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height));
          return {
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
            coText: co.textContent.trim(),
            coWhiteSpace: coCS.whiteSpace,
            coH: +coR.height.toFixed(1),
            coLH: +coLH.toFixed(1),
            objVisible: !!obj && objR.width > 0 && objR.height > 0 && getComputedStyle(obj).visibility !== 'hidden',
            objText: obj?.textContent?.trim() || '',
            hereVisH: +hereVisH.toFixed(1),
            minBtnH: +minBtnH.toFixed(1),
          };
        });
        t.log(`Turn-1 ${w}x${h}: ` + JSON.stringify(t1));
        t.equal(t1.overflowX, false, `Turn-1 ${w}: zero horizontal overflow`);
        t.equal(t1.coWhiteSpace, 'nowrap', `Turn-1 ${w}: .pname small.co has white-space: nowrap`);
        t.expect(t1.coH <= 1.6 * t1.coLH, `Turn-1 ${w}: 'same space' stays on 1 line (h=${t1.coH} <= 1.6*${t1.coLH})`);
        t.equal(t1.objVisible, true, `Turn-1 ${w}: <p class="objective"> stays mounted and visible (CD-WF6-33)`);
        t.expect(t1.minBtnH >= 44, `Turn-1 ${w}: every #panel button >= 44px (min=${t1.minBtnH})`);
        if (w === 1280) {
          t.expect(t1.hereVisH >= 90, `Turn-1 1280x800: .here recovers clear visibility (${t1.hereVisH}px >= 90px)`);
          await maybeShot(page, shot);
        }
      }

      // --- 2. Centered Passport across 1280, 1024, 1019 (<620 stage), 960, 768 ---
      await page.setViewportSize({ width: 1280, height: 800 });
      await t.game('setState', { settings: { seenCoach: true } });
      await page.locator('#panel [data-act="passport"]').click();
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open');

      for (const [w, h, expectCols, shot] of [
        [1280, 800, 2, 'w9b04-s104-passport-1280'],
        [1024, 800, 1, 'w9b04-s104-passport-1024'],
        [1019, 800, 1, ''],
        [960, 800, 1, 'w9b04-s104-passport-960'],
        [768, 800, 1, ''],
      ]) {
        await page.setViewportSize({ width: w, height: h });
        await settle(page);
        const m = await inspectModalOverStage(page);
        t.log(`Passport ${w}x${h}: ` + JSON.stringify(m));
        t.equal(m.overflowX, false, `Passport ${w}: zero horizontal overflow`);
        t.expect(m.modalLeft <= 1 && m.modalRight >= w - 1, `Passport ${w}: scrim still spans full viewport over #panel`);
        t.expect(m.sheetRight <= m.panelLeft + 0.5, `Passport ${w}: .sheet clears #panel (sheetRight=${m.sheetRight} <= panelLeft=${m.panelLeft})`);
        t.expect(Math.abs(m.sheetCx - m.stageCx) <= 2, `Passport ${w}: .sheet centered over #stage (sheetCx=${m.sheetCx}, stageCx=${m.stageCx})`);
        t.equal(m.cols, expectCols, `Passport ${w} (stageW=${m.stageW}): .stamps uses ${expectCols} column(s)`);
        t.expect(m.stampTextMinW >= 180, `Passport ${w}: stamp text column stays legible (${m.stampTextMinW}px >= 180px)`);
        if (shot) await maybeShot(page, shot);
      }

      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');

      // --- 3. Centered Summit modal across 1280x800 & 1024x800 + stage-aligned #toast ---
      const s0 = await t.state();
      await t.game('setState', {
        trail: {
          phase: 'summit',
          turn: 0,
          pending: { kind: 'summit', cat: ALL4[0] },
          players: [{ node: s0.board.tower, stamps: ALL4, tickets: 6 }, { node: 21 }],
        },
      });
      await phase(t, 'summit');
      for (const [w, h, shot] of [[1280, 800, 'w9b04-s104-summit-1280'], [1024, 800, '']]) {
        await page.setViewportSize({ width: w, height: h });
        await settle(page);
        const sm = await inspectModalOverStage(page);
        t.log(`Summit ${w}x${h}: ` + JSON.stringify(sm));
        t.expect(sm.modalLeft <= 1 && sm.modalRight >= w - 1, `Summit ${w}: scrim still spans full viewport`);
        t.expect(sm.sheetRight <= sm.panelLeft + 0.5, `Summit ${w}: .sheet clears #panel (${sm.sheetRight} <= ${sm.panelLeft})`);
        t.expect(Math.abs(sm.sheetCx - sm.stageCx) <= 2, `Summit ${w}: .sheet centered over #stage`);
        if (shot) await maybeShot(page, shot);
      }

      // Stage-aligned #toast during centered Summit modal at 1280x800
      await page.setViewportSize({ width: 1280, height: 800 });
      await settle(page);
      await page.waitForTimeout(750);
      await t.game('backGuard', { android: true, arm: true });
      await page.evaluate(() => history.back());
      await page.waitForFunction(() => /again to leave/.test(document.querySelector('#toast.on')?.textContent || ''), null, { timeout: 3000 });
      await settle(page);
      const toastInfo = await page.evaluate(() => {
        const tr = document.querySelector('#toast').getBoundingClientRect();
        const st = document.querySelector('#stage').getBoundingClientRect();
        const pr = document.querySelector('#panel').getBoundingClientRect();
        const eg = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--edge-guard')) || 0;
        return {
          toastLeft: +tr.left.toFixed(1),
          toastRight: +tr.right.toFixed(1),
          toastCx: +((tr.left + tr.right) / 2).toFixed(1),
          stageLaneCx: +((st.left + eg + st.right) / 2).toFixed(1),
          panelLeft: +pr.left.toFixed(1),
        };
      });
      t.log('1280x800 Summit #toast: ' + JSON.stringify(toastInfo));
      t.expect(toastInfo.toastRight <= toastInfo.panelLeft + 0.5,
        `1280x800 Summit #toast stays over #stage (toastRight=${toastInfo.toastRight} <= panelLeft=${toastInfo.panelLeft})`);
      t.expect(Math.abs(toastInfo.toastCx - toastInfo.stageLaneCx) <= 2,
        `1280x800 Summit #toast centered over #stage lane (toastCx=${toastInfo.toastCx}, stageLaneCx=${toastInfo.stageLaneCx})`);
      await t.game('backGuard', { android: false });

      // --- 5. AI speech bubble drawBubble() paints when #stage uncovered, suppressed when Passport covers #stage ---
      await page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, {
        seed: 204,
        target: 4,
        players: [{ kind: 'ai', name: 'Miss Promenade', level: 'medium' }, H1],
        settings: { motion: 'reduced', sound: false, theme: 'light', timer: 0, seenCoach: true },
      });
      await t.game('act', 'stopAI');
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      const fb = await phase(t, 'feedback');
      t.expect(!!fb.ui.bubble, `AI quip bubble active on feedback: ${fb.ui.bubble}`);
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');
      await phase(t, 'roll');
      await t.waitFrames(2);

      // Snapshot #board pixels WITH bubble visible on uncovered #stage, then WITH Passport covering #stage,
      // then wait past BUBBLE_S (3.6s) for a clean no-bubble #board baseline in the exact same frame state.
      await page.evaluate(() => {
        const c = document.querySelector('#board');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        window.__bSnapUncovered = new Uint8Array(d);
      });
      await page.locator('#panel [data-act="passport"]').click();
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport over active bubble');
      await t.waitFrames(3);
      const stillAlive = (await t.state()).ui.bubble;
      t.expect(!!stillAlive, `bubble still live while Passport open (${stillAlive})`);
      await page.evaluate(() => {
        const c = document.querySelector('#board');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        window.__bSnapPassport = new Uint8Array(d);
      });
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed after bubble snap');
      await page.waitForTimeout(4000);
      await t.waitFrames(2);
      t.equal((await t.state()).ui.bubble, null, 'bubble expired cleanly for baseline comparison');

      const diff = await page.evaluate(() => {
        const c = document.querySelector('#board');
        const clean = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const countDiff = (a, b) => {
          let n = 0;
          for (let i = 0; i < a.length; i += 4) {
            if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 12) n++;
          }
          return n;
        };
        return {
          uncoveredVsClean: countDiff(window.__bSnapUncovered, clean),
          passportVsClean: countDiff(window.__bSnapPassport, clean),
        };
      });
      t.log('Canvas bubble pixel diffs: ' + JSON.stringify(diff));
      t.expect(diff.uncoveredVsClean > 300, `AI speech bubble painted when #stage uncovered (diff=${diff.uncoveredVsClean} px)`);
      t.equal(diff.passportVsClean, 0, `drawBubble() paints 0 pixels behind centered Passport modal (diff=${diff.passportVsClean} px)`);
    },
  },
];
