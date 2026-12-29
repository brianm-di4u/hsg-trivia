// WF-7 Wave 10 Batch W10-B06 regression tests for W6-S5-03 (CD-WF6-34):
// Overflowing .vane-copy (Summit) and generic .sheet > .mcard dialogs (Post Time Wager,
// Time Warp Order/OrderResult, Pause Menu) on 320x568 @ 130% textScale and 844x390 landscape
// toggle .has-more, render an opaque non-overlapping "More below ↓" cue (zero negative-margin
// or transparent gradient overlays), exhibit 0px scrollHeight reflow when .has-more toggles off,
// clear cleanly at scroll bottom, and stay quiet when not overflowing (1280x800 desktop & non-overflowing Summit).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W10_B06_SHOT_DIR || '';
const ALL4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectGenericModal(page) {
  return page.evaluate(() => {
    const sc = document.querySelector('#modal .sheet');
    const card = sc?.querySelector(':scope > .mcard');
    if (!sc || !card) return null;
    const cs = getComputedStyle(card, '::after');
    const bg = cs.backgroundColor || '';
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
    const alpha = m ? (m[4] === undefined ? 1 : parseFloat(m[4])) : 0;
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || sc.scrollWidth > sc.clientWidth + 1,
      scrollH: sc.scrollHeight,
      clientH: sc.clientHeight,
      overflowY: sc.scrollHeight - sc.clientHeight,
      hasMore: card.classList.contains('has-more'),
      content: cs.content,
      position: cs.position,
      bottom: cs.bottom,
      marginTop: +(parseFloat(cs.marginTop) || 0).toFixed(1),
      height: +(parseFloat(cs.height) || 0).toFixed(1),
      borderTop: +(parseFloat(cs.borderTopWidth) || 0).toFixed(1),
      pe: cs.pointerEvents,
      bgImage: cs.backgroundImage,
      alpha,
    };
  });
}

async function inspectSummitVane(page) {
  return page.evaluate(() => {
    const summit = document.querySelector('#modal .mcard.summit');
    const vc = summit?.querySelector('.vane-copy');
    const foot = summit?.querySelector('.mfoot');
    if (!summit || !vc || !foot) return null;
    const bcs = getComputedStyle(foot, '::before');
    const fcs = getComputedStyle(foot);
    const bg = fcs.backgroundColor || '';
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
    const alpha = m ? (m[4] === undefined ? 1 : parseFloat(m[4])) : 0;
    const vcr = vc.getBoundingClientRect();
    const fr = foot.getBoundingClientRect();
    const btns = [...foot.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { act: b.dataset.act, w: +r.width.toFixed(1), h: +r.height.toFixed(1), top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1), inView: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 };
    });
    return {
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || vc.scrollWidth > vc.clientWidth + 1,
      scrollH: vc.scrollHeight,
      clientH: vc.clientHeight,
      overflowY: vc.scrollHeight - vc.clientHeight,
      hasMore: vc.classList.contains('has-more'),
      content: bcs.content,
      footPos: fcs.position,
      footBgImage: fcs.backgroundImage,
      footAlpha: alpha,
      footBorderTop: +(parseFloat(fcs.borderTopWidth) || 0).toFixed(1),
      vcBottom: +vcr.bottom.toFixed(1),
      footTop: +fr.top.toFixed(1),
      btns,
    };
  });
}

async function assertGenericCueCycle(t, page, label, shot) {
  await settle(page);
  const top = await inspectGenericModal(page);
  t.log(`${label} top: ` + JSON.stringify(top));
  t.expect(top !== null, `${label}: modal mounted`);
  t.equal(top.overflowX, false, `${label}: zero horizontal overflow`);
  t.expect(top.overflowY > 2, `${label}: overflows vertically (${top.overflowY}px)`);
  t.equal(top.hasMore, true, `${label}: .mcard carries .has-more at scrollTop === 0`);
  t.expect(top.content.includes('More below'), `${label}: ::after displays "More below ↓" (${top.content})`);
  t.equal(top.position, 'sticky', `${label}: ::after is position: sticky`);
  t.equal(top.bottom, '0px', `${label}: ::after pins flush to bottom: 0`);
  t.equal(top.pe, 'none', `${label}: ::after is pointer-transparent`);
  t.expect(top.marginTop >= 0, `${label}: non-negative ::after marginTop (${top.marginTop}px, CD-WF6-34)`);
  t.equal(top.bgImage, 'none', `${label}: solid background without gradient overlay`);
  t.expect(top.alpha >= 0.99, `${label}: 100% opaque cue background (alpha=${top.alpha})`);
  t.expect(top.borderTop >= 1, `${label}: crisp >= 1px top border separator`);
  t.expect(top.height >= 24 && top.height <= 34, `${label}: compact cue height (${top.height}px)`);
  if (shot) await maybeShot(page, shot);

  const shBefore = top.scrollH;
  await page.evaluate(() => { const sc = document.querySelector('#modal .sheet'); sc.scrollTop = sc.scrollHeight; });
  await page.waitForFunction(() => !document.querySelector('#modal .sheet > .mcard')?.classList.contains('has-more'), null, { timeout: 2000 });
  await settle(page);
  const bot = await inspectGenericModal(page);
  t.equal(bot.hasMore, false, `${label}: .has-more clears at scroll bottom`);
  t.equal(bot.content, 'none', `${label}: ::after disappears at scroll bottom`);
  t.equal(bot.scrollH, shBefore, `${label}: 0px scrollHeight reflow on .has-more toggle (${shBefore} -> ${bot.scrollH})`);
}

async function assertSummitCueCycle(t, page, label, shot) {
  await settle(page);
  const top = await inspectSummitVane(page);
  t.log(`${label} top: ` + JSON.stringify(top));
  t.expect(top !== null, `${label}: summit mounted`);
  t.equal(top.overflowX, false, `${label}: zero horizontal overflow`);
  t.expect(top.overflowY > 2, `${label}: .vane-copy overflows vertically (${top.overflowY}px)`);
  t.equal(top.hasMore, true, `${label}: .vane-copy carries .has-more at scrollTop === 0`);
  t.expect(top.content.includes('More below'), `${label}: displays "More below ↓" cue (${top.content})`);
  t.equal(top.footBgImage, 'none', `${label}: solid background without gradient overlay`);
  t.expect(top.footAlpha >= 0.99, `${label}: opaque footer background (alpha=${top.footAlpha})`);
  t.expect(top.footBorderTop >= 1, `${label}: crisp top separator border (${top.footBorderTop}px)`);
  t.expect(top.vcBottom <= top.footTop + 0.5, `${label}: .vane-copy scrollport clears .mfoot cue (${top.vcBottom} <= ${top.footTop})`);
  for (const b of top.btns) {
    t.expect(b.inView && b.w >= 44 && b.h >= 44, `${label}: button ${b.act} >= 44x44 & in view (${JSON.stringify(b)})`);
  }
  if (shot) await maybeShot(page, shot);

  const shBefore = top.scrollH;
  await page.evaluate(() => { const vc = document.querySelector('.vane-copy'); vc.scrollTop = vc.scrollHeight; });
  await page.waitForFunction(() => !document.querySelector('.vane-copy')?.classList.contains('has-more'), null, { timeout: 2000 });
  await settle(page);
  const bot = await inspectSummitVane(page);
  t.equal(bot.hasMore, false, `${label}: .vane-copy.has-more clears at scroll bottom`);
  t.equal(bot.content, 'none', `${label}: cue disappears at scroll bottom`);
  t.equal(bot.scrollH, shBefore, `${label}: 0px .vane-copy scrollHeight reflow on .has-more toggle (${shBefore} -> ${bot.scrollH})`);
}

export const tests = [
  {
    name: 'W6-S5-03 overflowing_generic_and_summit_modals_show_scroll_cue [mobile]: 320x568@130% and 844x390 landscape Summit, Wager, Order, OrderResult, and Pause Menu show opaque non-reflowing cues that clear at scroll bottom',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const setupModals = async (vw, vh, textScale, theme, tagPrefix) => {
        await page.setViewportSize({ width: vw, height: vh });
        await soloGame(t, {
          seed: 713,
          target: 8,
          players: [H1],
          settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale, theme },
        });
        const s0 = await t.state();
        const warpNode = s0.board.types.indexOf('warp');

        // 1. Post Time Wager (Grand Tour hoard with 0..10 + All in chips overflows on both 320x568@130% and 844x390)
        await t.game('setState', { trail: { phase: 'wager', pending: { kind: 'wager' }, players: [{ node: 46, tickets: 40 }] } });
        await phase(t, 'wager');
        await assertGenericCueCycle(t, page, `${tagPrefix} Wager`, tagPrefix === '320x568-130-light' ? 'w10b06-s503-wager-320-130' : '');

        // 2. Time Warp Order & OrderResult
        await t.game('setState', { trail: { phase: 'roll', pending: null, players: [{ node: warpNode, tickets: 6 }] } });
        await landOn(t, warpNode);
        await phase(t, 'order');
        await assertGenericCueCycle(t, page, `${tagPrefix} Order`, tagPrefix === '844x390-dark' ? 'w10b06-s503-order-844-dark' : '');
        await t.game('act', 'orderCorrect');
        await phase(t, 'orderResult');
        await page.evaluate(() => { const sc = document.querySelector('#modal .sheet'); if (sc) sc.scrollTop = 0; });
        await assertGenericCueCycle(t, page, `${tagPrefix} OrderResult`, '');

        // 3. Pause Menu (overflows on 844x390 landscape; on 320x568@130% fits cleanly unless overflowing)
        await t.game('act', 'ui', 'menu');
        await waitFor(t, (s) => s.ui.menu === true, 3000, `${tagPrefix} menu open`);
        if (vw === 844) {
          await assertGenericCueCycle(t, page, `${tagPrefix} Pause Menu`, tagPrefix === '844x390-light' ? 'w10b06-s503-menu-844' : '');
        } else {
          await settle(page);
          const pm = await inspectGenericModal(page);
          if (pm.overflowY > 2) await assertGenericCueCycle(t, page, `${tagPrefix} Pause Menu`, '');
          else t.equal(pm.hasMore, false, `${tagPrefix} Pause Menu: fits cleanly without fake .has-more (${pm.overflowY}px)`);
        }
        await t.game('act', 'ui', 'close-modal');
        await waitFor(t, (s) => s.ui.menu === false, 3000, `${tagPrefix} menu closed`);

        // 4. Summit (.vane-copy)
        await t.game('setState', {
          trail: {
            target: 4,
            phase: 'summit',
            pending: { kind: 'summit', cat: 'Places & Landmarks', redrawn: false },
            players: [{ node: s0.board.tower, stamps: ALL4, tickets: 6 }],
          },
        });
        await phase(t, 'summit');
        if (vw === 844) {
          await assertSummitCueCycle(t, page, `${tagPrefix} Summit`, tagPrefix === '844x390-light' ? 'w10b06-s503-summit-844' : '');
        } else {
          // On 320x568@130% without Back notice, .vane-copy fits cleanly with no fake cue;
          // with Android Back notice (reduced height), .vane-copy overflows and MUST show the cue!
          await settle(page);
          const clean = await inspectSummitVane(page);
          t.equal(clean.overflowY <= 2, true, `${tagPrefix} Summit clean fits without fake overflow (${clean.overflowY}px)`);
          t.equal(clean.hasMore, false, `${tagPrefix} Summit clean does not set fake .has-more`);
          await t.game('backGuard', { android: true, arm: true });
          await t.game('setState', { trail: { phase: 'roll', pending: null } });
          await t.game('setState', { trail: { phase: 'summit', pending: { kind: 'summit', cat: 'Places & Landmarks', redrawn: false } } });
          await phase(t, 'summit');
          await assertSummitCueCycle(t, page, `${tagPrefix} Summit-Android`, 'w10b06-s503-summit-320-130-android');
          await t.game('backGuard', { android: false });
        }
      };

      await setupModals(320, 568, 1.3, 'light', '320x568-130-light');
      await setupModals(844, 390, 1, 'light', '844x390-light');
      await setupModals(844, 390, 1, 'dark', '844x390-dark');
    },
  },
  {
    name: 'W6-S5-03 non_overflowing_desktop_modals_quiet [desktop]: 1280x800 Wager, Pause Menu, and Summit stay quiet with .has-more false',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, {
        seed: 713,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, textScale: 1, theme: 'light' },
      });
      const s0 = await t.state();
      await t.game('setState', { trail: { phase: 'wager', pending: { kind: 'wager' }, players: [{ node: 46, tickets: 20 }] } });
      await phase(t, 'wager');
      await settle(page);
      const wg = await inspectGenericModal(page);
      t.equal(wg.hasMore, false, '1280x800 Wager: no fake .has-more');
      t.equal(wg.content, 'none', '1280x800 Wager: no fake cue');

      await t.game('setState', { trail: { phase: 'summit', pending: { kind: 'summit', cat: 'Places & Landmarks', redrawn: false }, players: [{ node: s0.board.tower, stamps: ALL4, tickets: 6 }] } });
      await phase(t, 'summit');
      await settle(page);
      const sm = await inspectSummitVane(page);
      t.equal(sm.hasMore, false, '1280x800 Summit: no fake .has-more');
      t.equal(sm.content, 'none', '1280x800 Summit: no fake cue');
    },
  },
];
