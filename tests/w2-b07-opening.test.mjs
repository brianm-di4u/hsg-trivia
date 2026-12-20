// WF-7 Wave 2 Batch W2-B07 regression tests for W2-S4-01 (merged W2-S1-11, W2-S3-06, W5-S3-02, W5-S1-12, W5-S4-10, W6-S2-01, W6-S1-05, W6-S5-11):
// Opening action-first panel layout across 320..430 portrait, landscape, 820 tablet, 1280x720, and ultrawide (100% & 130% text),
// tips on & off: actor, goal, 3 tickets, full Roll, and 2-ticket trolley visible on entry; roll exposes face + complete first
// named legal destination without manual scrolling; reroll after scrolling resets panel scroll; Departure clears on Roll;
// short title retains the Hot Springs local hook & stamp goal; and Start vs landmark graph rules hold in painted & ?art=0 modes.
import fs from 'node:fs';
import path from 'node:path';
import { H1, H2, soloGame, phase, waitFor } from './helpers.mjs';

const PROOF_DIR = process.env.W2_B07_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

const inView = (r, pr, vh) => !!r && r.width > 0 && r.height > 0 && r.top >= pr.top - 1 && r.bottom <= Math.min(pr.bottom, vh) + 1;

async function measurePanel(t) {
  return t.page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      return el ? el.getBoundingClientRect().toJSON() : null;
    };
    const panel = document.querySelector('#panel');
    const stage = document.querySelector('#stage');
    const firstDest = document.querySelector('#panel .dest');
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollTop: panel?.scrollTop ?? -1,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      panelOverflowX: panel ? panel.scrollWidth > panel.clientWidth + 1 : false,
      panel: r('#panel'),
      stage: r('#stage'),
      turn: r('#panel .turn'),
      roll: r('#panel [data-act="roll"]'),
      trolley: r('#panel [data-act="trolley-open"]'),
      gauge: r('#panel .status.rolled'),
      firstDest: firstDest ? firstDest.getBoundingClientRect().toJSON() : null,
      firstDestNum: firstDest?.querySelector('.num')?.textContent?.trim() || '',
      firstDestName: firstDest?.querySelector('.dname')?.textContent?.trim() || '',
      firstDestHasIcon: !!firstDest?.querySelector('canvas.ico'),
      turnText: document.querySelector('#panel .turn')?.innerText.replace(/\s+/g, ' ').trim() || '',
      coach: r('#panel .coach'),
      objective: r('#panel .objective'),
      toastOn: !!document.querySelector('#toast.on'),
      toastText: document.querySelector('#toast')?.textContent || '',
    };
  });
}

export const tests = [
  {
    name: 'W2-S4-01 w2s4-opening & w5s1/w6s2/w6s5: fresh 3-activation flow exposes actor, goal, 3 tickets, Roll, trolley, then gauge + full first route before scroll across 320..430 portrait & desktop (tips on & off)',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const widths = t.viewport === 'mobile'
        ? [[320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932]]
        : [[1280, 720], [1280, 800]];

      for (const [w, h] of widths) {
        for (const seenCoach of [false, true]) {
          await t.page.setViewportSize({ width: w, height: h });
          await t.page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
          await t.page.reload({ waitUntil: 'load' });
          await waitFor(t, (s) => s.scene === 'title', 4000, 'fresh title');
          await t.game('setState', { settings: { motion: 'reduced', seenCoach, sound: false, timer: 0 } });
          await t.game('scene', 'title');
          await t.waitForStable(6000);

          // Short title retains local Hot Springs hook when hero image recedes (h <= 640).
          const titleCheck = await t.page.evaluate(() => {
            const eb = document.querySelector('.title-card .eyebrow');
            const tg = document.querySelector('.title-card .tag');
            return {
              eyebrowVis: !!eb && eb.getBoundingClientRect().height > 0,
              eyebrowText: eb?.textContent?.trim() || '',
              tagVis: !!tg && tg.getBoundingClientRect().height > 0,
              tagText: tg?.textContent?.trim() || '',
            };
          });
          t.expect(titleCheck.eyebrowVis && /Hot Springs/i.test(titleCheck.eyebrowText), `${w}x${h}: local Hot Springs hook remains visible on title`);
          if (h > 500) t.expect(titleCheck.tagVis && /stamp/i.test(titleCheck.tagText), `${w}x${h}: stamp goal summary remains visible on title`);

          // Three deliberate activations: Trail Game -> Start the trip -> Roll the steam gauge.
          const trailBtn = t.page.locator('#scene-title [data-act="goto"][data-arg="setup"]');
          await trailBtn.click();
          await waitFor(t, (s) => s.scene === 'setup', 3000, 'setup scene');
          await t.page.locator('#scene-setup [data-act="start-trail"]').click();
          await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 3000, 'opening roll');

          const mRoll = await measurePanel(t);
          t.equal(mRoll.scrollTop, 0, `${w}x${h} tips=${!seenCoach}: panel starts at scrollTop 0`);
          t.equal(mRoll.overflowX, false, `${w}x${h} tips=${!seenCoach}: no document horizontal overflow on entry`);
          t.equal(mRoll.panelOverflowX, false, `${w}x${h} tips=${!seenCoach}: no panel horizontal overflow on entry`);
          t.expect(/0\/6 stamps/.test(mRoll.turnText) && /3 tickets/.test(mRoll.turnText), `${w}x${h}: turn header shows goal & 3 tickets: ${mRoll.turnText}`);
          t.expect(inView(mRoll.turn, mRoll.panel, h), `${w}x${h} tips=${!seenCoach}: actor visible on entry`);
          t.expect(inView(mRoll.roll, mRoll.panel, h), `${w}x${h} tips=${!seenCoach}: full Roll visible on entry`);
          t.expect(inView(mRoll.trolley, mRoll.panel, h), `${w}x${h} tips=${!seenCoach}: 2-ticket trolley visible on entry before scrolling`);
          t.expect(mRoll.stage.height >= 140 && mRoll.stage.width >= 200, `${w}x${h}: map remains visible`);
          if (w === 320 && !seenCoach) await maybeShot(t, 'w2b07-opening-roll-320');
          if (w === 1280 && h === 800 && !seenCoach) await maybeShot(t, 'w2b07-opening-roll-desktop');

          // Activate Roll directly (no scroll helper!) while Departure is live -> Departure retires, first full route in view.
          await t.page.locator('#panel [data-act="roll"]').click();
          const stChoose = await phase(t, 'choose');
          t.expect(stChoose.trail.roll >= 1 && stChoose.trail.roll <= 6, `${w}x${h}: genuine 1-6 roll (${stChoose.trail.roll})`);
          t.expect(stChoose.trail.dests.length >= 2, `${w}x${h}: legal destinations offered`);
          const mChoose = await measurePanel(t);
          t.equal(mChoose.toastOn && /Departure/i.test(mChoose.toastText), false, `${w}x${h}: Departure retired on Roll`);
          t.equal(mChoose.scrollTop, 0, `${w}x${h}: panel anchored at top on choose`);
          t.expect(inView(mChoose.turn, mChoose.panel, h), `${w}x${h} tips=${!seenCoach}: actor visible at choose`);
          t.expect(inView(mChoose.gauge, mChoose.panel, h), `${w}x${h} tips=${!seenCoach}: gauge visible at choose`);
          t.expect(inView(mChoose.firstDest, mChoose.panel, h), `${w}x${h} tips=${!seenCoach}: complete first destination (${mChoose.firstDestName}) visible without scrolling`);
          t.expect(mChoose.firstDestNum === '1' && mChoose.firstDestName.length > 0 && mChoose.firstDestHasIcon, `${w}x${h}: first destination has number, mark, and name`);
          t.expect(await t.page.locator('#panel [data-act="reroll"]').count() === 1, `${w}x${h}: reroll remains reachable`);
          t.expect(await t.page.locator('#panel .log li').count() >= 1, `${w}x${h}: log remains reachable`);
          if (!seenCoach) {
            t.expect(await t.page.locator('#panel .coach [data-act="coach-skip"]').count() === 1, `${w}x${h}: coach skip remains reachable`);
          }
          if (w === 320 && !seenCoach) await maybeShot(t, 'w2b07-opening-choose-320');
          if (w === 1280 && h === 800 && !seenCoach) await maybeShot(t, 'w2b07-opening-choose-desktop');
        }
      }
    },
  },
  {
    name: 'W2-S4-01 w2s2-first-row & w5s3-first-route: controlled roll 3, reroll after scroll resets scrollTop, rotation, 820 tablet adaptive width, 130% text, and ultrawide',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const cases = t.viewport === 'mobile'
        ? [[320, 568, 1, '320-100'], [320, 568, 1.3, '320-130'], [844, 390, 1, 'landscape-100']]
        : [[820, 1180, 1, 'tablet-820'], [1920, 1080, 1.3, 'ultrawide-130']];

      for (const [w, h, textScale, tag] of cases) {
        await t.page.setViewportSize({ width: w, height: h });
        await soloGame(t, { seed: 51, target: 6, players: [H1, H2], settings: { motion: 'reduced', seenCoach: false, textScale, timer: 0, passScreen: false } });
        if (tag === 'tablet-820') {
          const pw = await t.page.evaluate(() => document.querySelector('#panel').getBoundingClientRect().width);
          t.expect(pw < 365, `tablet-820 adapts panel width below fixed 400px (got ${pw.toFixed(1)}px)`);
        }

        const mRoll = await measurePanel(t);
        t.expect(inView(mRoll.roll, mRoll.panel, h), `${tag}: Roll fits on entry`);
        t.equal(mRoll.overflowX, false, `${tag}: zero horizontal overflow on roll`);

        // Controlled roll 3 from Arlington Lawn: first complete numbered route visible before scroll.
        await t.game('act', 'roll', 3);
        const s3 = await phase(t, 'choose');
        t.equal(s3.trail.dests.length, 4, `${tag}: roll 3 from Start offers 4 legal stops`);
        const m3 = await measurePanel(t);
        t.equal(m3.scrollTop, 0, `${tag}: choose starts at scrollTop 0`);
        t.expect(inView(m3.turn, m3.panel, h), `${tag}: actor visible on roll 3`);
        t.expect(inView(m3.gauge, m3.panel, h), `${tag}: gauge visible on roll 3`);
        t.expect(inView(m3.firstDest, m3.panel, h), `${tag}: first complete destination visible on roll 3 without scroll`);
        if (tag === '320-130' || tag === 'landscape-100') await maybeShot(t, `w2b07-choose-${tag}`);

        // Scroll panel all the way down, then click Reroll -> panel re-anchors to scrollTop 0 showing new face & first choice.
        await t.page.evaluate(() => { const p = document.querySelector('#panel'); p.scrollTop = p.scrollHeight; });
        const scrolledBefore = await t.page.evaluate(() => document.querySelector('#panel').scrollTop);
        await t.page.locator('#panel [data-act="reroll"]').click();
        await phase(t, ['choose', 'stuck']);
        const mReroll = await measurePanel(t);
        t.equal(mReroll.scrollTop, 0, `${tag}: reroll after scrolling down (from ${scrolledBefore}px) resets panel scrollTop to 0`);
        if (mReroll.firstDest) t.expect(inView(mReroll.firstDest, mReroll.panel, h), `${tag}: reroll keeps first complete destination in view`);
      }

      // Rotation persistence on mobile: roll 3 in 320x568 -> rotate to 568x320 -> actor, gauge & first route stay in view.
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await soloGame(t, { seed: 53, target: 6, players: [H1, H2], settings: { motion: 'reduced', seenCoach: false, timer: 0 } });
        await t.game('act', 'roll', 3);
        await phase(t, 'choose');
        await t.page.setViewportSize({ width: 568, height: 320 });
        await t.waitForStable(6000);
        const mRot = await measurePanel(t);
        t.expect(inView(mRot.turn, mRot.panel, 320) && inView(mRot.firstDest, mRot.panel, 320), 'rotated 568x320 keeps actor and first complete route in view');
      }
    },
  },
  ...[true, false].map((art) => ({
    name: `W2-S4-01 w6s1-first-route & w5s4-first-name (${art ? 'painted' : 'art=0'}): Start distinct from 8 landmarks, rolls 1/3/5 graph parity, arrow sync, and ambiguous crowded tap cancels free`,
    url: art ? 'index.html' : 'index.html?art=0',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      if (t.viewport === 'mobile') await t.page.setViewportSize({ width: 320, height: 568 });
      else await t.page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, { seed: 55, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: false, timer: 0 } });
      const s0 = await t.state();
      const lmIds = Object.values(s0.board.landmarks);
      t.equal(lmIds.length, 8, `${art ? 'painted' : 'art=0'}: 8 distinct landmarks`);
      t.expect(!lmIds.includes(s0.board.start), `${art ? 'painted' : 'art=0'}: Start (0) is distinct from all 8 landmarks`);

      // Roll 1 reaches Arlington Hotel (21); arrow key updates selected row and map focus together.
      await t.game('act', 'roll', 1);
      const r1 = await phase(t, 'choose');
      t.expect(r1.trail.dests.includes(21), 'roll 1 from Start can land at Arlington Hotel (21)');
      await t.page.locator('#panel .dest').first().focus();
      await t.page.keyboard.press('ArrowDown');
      await waitFor(t, (s) => s.trail?.sel === 1, 2000, 'ArrowDown moves selection to second destination');
      const focusedKey = await t.page.evaluate(() => document.activeElement?.dataset?.key || '');
      t.equal(focusedKey, `dest${r1.trail.dests[1]}`, 'focused destination row and selected trail destination agree');

      // Ambiguous crowded board tap (two legal destinations within 44px) offers cancellable names with 0 spend and 0 movement.
      if (t.viewport === 'mobile') {
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
        await t.waitForStable(4000);
        const pts = [];
        for (const id of r1.trail.dests) {
          const [x, y] = await t.game('act', 'screenOf', id);
          pts.push({ id, x, y });
        }
        let pair = null;
        for (let i = 0; i < pts.length && !pair; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
            if (d < 44) { pair = [pts[i], pts[j]]; break; }
          }
        }
        t.expect(!!pair, 'roll 1 on fit 320x568 has a crowded pair within 44px');
        const midX = (pair[0].x + pair[1].x) / 2;
        const midY = (pair[0].y + pair[1].y) / 2;
        const ticketsBefore = (await t.state()).trail.players[0].tickets;
        await t.page.touchscreen.tap(midX, midY);
        await waitFor(t, (s) => s.ui?.modal === 'routes', 2500, 'crowded tap opens cancellable routes list');
        t.expect(await t.page.locator('#modal .route-option').count() >= 2, 'ambiguous tap lists multiple named options');
        await t.page.locator('#modal [data-act="close-modal"]').click();
        await waitFor(t, (s) => s.ui?.modal === null, 2500, 'cancel closes routes list');
        const afterCancel = await t.state();
        t.equal(afterCancel.trail.phase, 'choose', 'cancelling ambiguous tap stays in choose');
        t.equal(afterCancel.trail.players[0].node, 0, 'cancelling ambiguous tap causes zero movement');
        t.equal(afterCancel.trail.players[0].tickets, ticketsBefore, 'cancelling ambiguous tap spends zero tickets');
      }

      // Roll 3 cannot land on 21; roll 5 reaches Quapaw Baths (5).
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [] } });
      await t.game('act', 'roll', 3);
      const r3 = await phase(t, 'choose');
      t.expect(!r3.trail.dests.includes(21), 'roll 3 from Start cannot land at Arlington Hotel (21)');

      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [] } });
      await t.game('act', 'roll', 5);
      const r5 = await phase(t, 'choose');
      t.expect(r5.trail.dests.includes(5), 'roll 5 from Start can reach Quapaw Baths (5)');
      const m5 = await measurePanel(t);
      t.expect(inView(m5.firstDest, m5.panel, m5.vh), 'roll 5 first complete destination visible without scrolling');
    },
  })),
];
