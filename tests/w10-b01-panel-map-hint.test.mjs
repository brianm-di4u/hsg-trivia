// W10-B01 (W6-S2-05): #panel displays a concise, input-aware map-inspect and Close-up pan
// discovery hint beneath .tools without disturbing Turn-1 320x568 Roll/Trolley/COACH[0]/COACH[1]
// above-the-fold bounds, and hovering/tapping the locked Mountain Trail padlock activates its tooltip.
import path from 'node:path';
import { soloGame, phase, waitFor } from './helpers.mjs';

const H1 = { name: 'You', kind: 'human', level: 'medium', token: 0 };
const PROOF_DIR = process.env.W10_PROOF_DIR || '';
async function saveProof(t, name) {
  if (PROOF_DIR) await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

export const tests = [
  {
    name: 'W6-S2-05 panel_below_fold_map_inspect_cue: input-aware map hint sits below .tools, preserves Turn-1 320x568 fold, and padlock inspect works',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 320, height: 568 });
      else await page.setViewportSize({ width: 1280, height: 800 });
      const tag = mobile ? '320' : 'desktop';

      await t.game('act', 'ui', 'coach-replay');
      await soloGame(t, {
        seed: 751,
        target: 6,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, textScale: 1, theme: 'light' },
      });
      await phase(t, 'roll');
      await settle(page);
      await t.waitForStable(2000);

      // 1. Verify .map-hint text, flex placement beneath .tools, and zero horizontal overflow.
      const info = await page.evaluate(() => {
        const panel = document.querySelector('#panel');
        const tools = panel?.querySelector('.tools');
        const hint = panel?.querySelector('.map-hint');
        const roll = panel?.querySelector('[data-act="roll"]');
        const trolley = panel?.querySelector('[data-act="trolley-open"]');
        const coach = panel?.querySelector('.coach[data-tip="goal"]');
        return {
          text: hint?.innerText.replace(/\s+/g, ' ').trim() || '',
          toolsRect: tools?.getBoundingClientRect().toJSON() || null,
          hintRect: hint?.getBoundingClientRect().toJSON() || null,
          rollRect: roll?.getBoundingClientRect().toJSON() || null,
          trolleyRect: trolley?.getBoundingClientRect().toJSON() || null,
          coachRect: coach?.getBoundingClientRect().toJSON() || null,
          overflowDoc: document.documentElement.scrollWidth > innerWidth + 1,
          overflowPanel: panel ? panel.scrollWidth > panel.clientWidth + 1 : false,
        };
      });

      t.equal(info.overflowDoc, false, `${tag}: zero document horizontal overflow`);
      t.equal(info.overflowPanel, false, `${tag}: zero #panel horizontal overflow`);
      t.expect(!!info.hintRect && !!info.toolsRect, `${tag}: .map-hint and .tools both rendered`);
      t.expect(info.hintRect.top >= info.toolsRect.bottom - 1,
        `${tag}: .map-hint sits beneath .tools (hint.top=${info.hintRect?.top?.toFixed(1)} >= tools.bottom=${info.toolsRect?.bottom?.toFixed(1)})`);

      if (mobile) {
        t.expect(/\bTap\b/i.test(info.text) && /map space/i.test(info.text) && /inspect/i.test(info.text) && /Close-up/i.test(info.text) && /pan/i.test(info.text),
          `320 mobile .map-hint gives touch inspect + Close-up pan cue: ${info.text}`);
        // Turn-1 320x568 zero-scroll regression: Roll, Trolley, and COACH[0] wholly inside 568px.
        t.expect(info.rollRect && info.rollRect.top >= 0 && info.rollRect.bottom <= 568.5,
          `320 Turn-1 Roll inside 568px (bottom=${info.rollRect?.bottom?.toFixed(1)})`);
        t.expect(info.trolleyRect && info.trolleyRect.top >= 0 && info.trolleyRect.bottom <= 568.5,
          `320 Turn-1 Trolley inside 568px (bottom=${info.trolleyRect?.bottom?.toFixed(1)})`);
        t.expect(info.coachRect && info.coachRect.top >= 0 && info.coachRect.bottom <= 568.5,
          `320 Turn-1 COACH[0] inside 568px (bottom=${info.coachRect?.bottom?.toFixed(1)})`);
      } else {
        t.expect(/\bHover\b/i.test(info.text) && /map space/i.test(info.text) && /inspect/i.test(info.text) && /Close-up/i.test(info.text) && /pan/i.test(info.text),
          `desktop .map-hint gives mouse hover inspect + Close-up pan cue: ${info.text}`);
      }

      // Scroll .map-hint into view for visual proof, then reset scrollTop to 0.
      await page.evaluate(() => {
        document.querySelector('#panel .map-hint')?.scrollIntoView({ block: 'center' });
      });
      await settle(page);
      await saveProof(t, mobile ? 'w10b01-s205-panel-320' : 'w10b01-s205-panel-desktop');
      await page.evaluate(() => { const p = document.querySelector('#panel'); if (p) p.scrollTop = 0; });

      // 2. Follow the hint: inspect the locked Mountain Trail padlock (between N6 and N60) cleanly.
      if (mobile && (await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await waitFor(t, (s) => s.ui.camera === 'fit', 2000, 'mobile whole map for padlock inspect');
        await t.waitForStable(2000);
      }
      const gatePt = await page.evaluate(() => {
        const g = window.__game.act('geo');
        if (!g.trailGate) return null;
        const n6 = window.__game.act('screenOf', 6);
        const n60 = window.__game.act('screenOf', 60);
        return [(n6[0] + n60[0]) / 2, (n6[1] + n60[1]) / 2];
      });
      t.expect(!!gatePt, `${tag}: trailGate padlock coordinates resolved`);
      if (mobile) {
        await page.evaluate(([x, y]) => {
          const cv = document.getElementById('board');
          const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true };
          cv.dispatchEvent(new PointerEvent('pointerdown', init));
          cv.dispatchEvent(new PointerEvent('pointerup', init));
        }, gatePt);
      } else {
        await page.mouse.move(gatePt[0], gatePt[1]);
      }
      const stGate = await waitFor(t, (s) => s.ui.tip && (s.ui.tip.id === 6 || s.ui.tip.id === 60), 2000, `${tag} padlock inspect tip`);
      t.expect(/Trail locked/i.test(stGate.ui.tip.text), `${tag} padlock inspect shows locked trail tooltip: ${stGate.ui.tip.text}`);
      t.equal(stGate.trail.phase, 'roll', `${tag} padlock inspect does not mutate turn phase`);

      // 3. On mobile 320x568, roll 1 and verify Route 1 + COACH[1] still fit wholly inside 568px (CD-WF6-22/33).
      if (mobile) {
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await settle(page);
        const ch = await page.evaluate(() => {
          const d0 = document.querySelector('#panel .dest');
          const c1 = document.querySelector('#panel .coach[data-tip="move"]');
          return {
            dest0: d0?.getBoundingClientRect().toJSON() || null,
            coach1: c1?.getBoundingClientRect().toJSON() || null,
          };
        });
        t.expect(ch.dest0 && ch.dest0.top >= 0 && ch.dest0.bottom <= 568.5,
          `320 Turn-1 choose Route 1 inside 568px (bottom=${ch.dest0?.bottom?.toFixed(1)})`);
        t.expect(ch.coach1 && ch.coach1.top >= 0 && ch.coach1.bottom <= 568.5,
          `320 Turn-1 choose COACH[1] inside 568px (bottom=${ch.coach1?.bottom?.toFixed(1)})`);
      }
    },
  },
];
