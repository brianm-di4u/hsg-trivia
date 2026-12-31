// WF-7 Wave 13 Batch W13-B01 regression tests for W6-S4-01 (mobile_dock_qbanner_hidden, CD-WF6-49):
// On mobile Trail (<= 760px: 320x568 and 390x844), #modal.dock .qcard .qbanner computes to display: none
// while staying attached in the DOM (keeping .qart attached for dark-mode filter and reveal policy),
// preventing cropped roofline strips and spurious "More below ↓" bars on short 4-choice cards.
// Control checks: desktop Trail (> 760px: 1280x800) and mobile/desktop solo Quick 10 (.quiz-wrap)
// keep .qbanner display: block at full >= 112px height, while compact 863x256 landscape keeps both hidden.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W13_B01_SHOT_DIR || '';
const ALL4 = ['History', 'Sports', 'People', 'Places & Landmarks'];
const NIGHT_FILTER = 'brightness(0.84) contrast(1.04) saturate(0.92)';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectBanner(page, rootSel) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const sheet = root?.querySelector('.sheet');
    const card = root?.querySelector('.qcard');
    const banner = card?.querySelector('.qbanner');
    const art = banner?.querySelector('.qart');
    const afterCS = sheet ? getComputedStyle(sheet, '::after') : null;
    const afterContent = afterCS?.content || 'none';
    const cueActive = afterContent !== 'none' && afterContent !== '""' && (parseFloat(afterCS?.height) || 0) > 0;
    const bannerCS = banner ? getComputedStyle(banner) : null;
    const artCS = art ? getComputedStyle(art) : null;
    const cardRect = card?.getBoundingClientRect().toJSON() || null;
    const bannerRect = banner?.getBoundingClientRect().toJSON() || null;
    const ansRects = [0, 1, 2, 3].map((i) => card?.querySelector(`[data-key="ans${i}"]`)?.getBoundingClientRect().toJSON() || null);
    return {
      vw: innerWidth,
      vh: innerHeight,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      hasCard: !!card,
      hasArtClass: !!card?.classList.contains('has-art'),
      hasBanner: !!banner,
      hasArtImg: !!art,
      artKey: art?.dataset?.art || '',
      artLoaded: !!art && art.complete && art.naturalWidth > 0,
      artFilter: artCS?.filter || '',
      bannerDisplay: bannerCS?.display || '',
      bannerRect,
      cardRect,
      scrollHeight: card?.scrollHeight ?? 0,
      clientHeight: card?.clientHeight ?? 0,
      overflowY: card ? card.scrollHeight - card.clientHeight : 0,
      hasMore: !!card?.classList.contains('has-more'),
      cueActive,
      afterContent,
      ansRects,
    };
  }, rootSel);
}

export const tests = [
  {
    name: 'W6-S4-01 mobile_dock_qbanner_hidden [mobile]: 320x568 & 390x844 Trail Landmark/Summit hide #modal.dock .qbanner via CSS (attached in DOM, 0px height, no spurious More below) while Quick 10 keeps >=112px banner and 863x256 hides both',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;

      for (const [w, h, tag] of [[320, 568, '320x568'], [390, 844, '390x844']]) {
        await page.setViewportSize({ width: w, height: h });

        for (const theme of ['light', 'dark']) {
          // 1. Trail Game Landmark question (Quapaw Baths node 5, short 4-choice card)
          await soloGame(t, {
            seed: 297,
            target: 4,
            players: [H1],
            settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 30, textScale: 1, theme },
          });
          await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, `${tag} ${theme} trail ready`);
          await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
          await moveTo(t, 4, 1, 5);
          await phase(t, 'question');
          await settle(page);

          const trailM = await inspectBanner(page, '#modal.dock');
          t.log(`${tag} ${theme} trail landmark: ` + JSON.stringify({
            bannerDisplay: trailM.bannerDisplay,
            bannerH: trailM.bannerRect?.height,
            hasArtImg: trailM.hasArtImg,
            artFilter: trailM.artFilter,
            overflowY: trailM.overflowY,
            hasMore: trailM.hasMore,
            cueActive: trailM.cueActive,
          }));
          t.equal(trailM.overflowX, false, `${tag} ${theme} trail: zero horizontal overflow`);
          t.equal(trailM.hasBanner, true, `${tag} ${theme} trail: .qbanner stays attached in DOM (CD-WF6-49)`);
          t.equal(trailM.hasArtImg, true, `${tag} ${theme} trail: .qart stays attached in DOM (CD-WF6-49)`);
          t.equal(trailM.bannerDisplay, 'none', `${tag} ${theme} trail: #modal.dock .qcard .qbanner computes to display: none`);
          t.equal(trailM.bannerRect?.height, 0, `${tag} ${theme} trail: hidden .qbanner occupies 0px height`);
          t.equal(trailM.hasMore, false, `${tag} ${theme} trail: short 4-choice card does not set spurious .has-more (overflowY=${trailM.overflowY})`);
          t.equal(trailM.cueActive, false, `${tag} ${theme} trail: no spurious More below bar (${trailM.afterContent})`);
          t.expect(trailM.overflowY <= 1, `${tag} ${theme} trail: scrollHeight <= clientHeight + 1 (overflowY=${trailM.overflowY})`);
          if (theme === 'dark') {
            t.equal(trailM.artFilter, NIGHT_FILTER, `${tag} dark trail: attached .qart preserves twilight filter`);
          }
          if (theme === 'light') await saveShot(page, `w13b01-${tag}-trail-landmark`);

          // Answered feedback on mobile Trail keeps .qbanner hidden via CSS & attached in DOM
          await t.game('act', 'answer', 'correct');
          await phase(t, 'feedback');
          await settle(page);
          const fbM = await inspectBanner(page, '#modal.dock');
          t.equal(fbM.hasBanner, true, `${tag} ${theme} trail feedback: .qbanner stays attached`);
          t.equal(fbM.bannerDisplay, 'none', `${tag} ${theme} trail feedback: .qbanner stays display: none`);

          // 2. Trail Game Summit question (node 69, matches 16-summit.png scenario)
          if (theme === 'light') {
            await t.game('act', 'continue');
            await phase(t, 'roll');
            const s0 = await t.state();
            await t.game('setState', { trail: { target: 4, players: [{ stamps: ALL4, tickets: 6 }] } });
            await moveTo(t, s0.board.tower - 1, 1, s0.board.tower);
            await phase(t, 'summit');
            await t.game('act', 'continue');
            await phase(t, 'question');
            await settle(page);

            const sumM = await inspectBanner(page, '#modal.dock');
            t.log(`${tag} summit question: ` + JSON.stringify({
              bannerDisplay: sumM.bannerDisplay,
              bannerH: sumM.bannerRect?.height,
              hasArtImg: sumM.hasArtImg,
              overflowY: sumM.overflowY,
              hasMore: sumM.hasMore,
              cueActive: sumM.cueActive,
            }));
            t.equal(sumM.hasBanner, true, `${tag} summit: .qbanner stays attached in DOM`);
            t.equal(sumM.bannerDisplay, 'none', `${tag} summit: #modal.dock .qcard .qbanner computes to display: none`);
            t.equal(sumM.bannerRect?.height, 0, `${tag} summit: hidden .qbanner occupies 0px height`);
            await saveShot(page, `w13b01-${tag}-trail-summit`);
          }

          // 3. Control: Mobile solo Quick 10 (.quiz-wrap) preserves full >= 112px .qbanner!
          if (theme === 'light') {
            await t.game('newGame', { mode: 'quick', seed: 243 });
            await waitFor(t, (s) => s.scene === 'quiz' && !!s.question && s.art.pending === 0, 8000, `${tag} quick ready`);
            await settle(page);
            const qM = await inspectBanner(page, '#scene-quiz');
            t.log(`${tag} quick 10: ` + JSON.stringify({
              bannerDisplay: qM.bannerDisplay,
              bannerH: qM.bannerRect?.height,
              artLoaded: qM.artLoaded,
              artKey: qM.artKey,
            }));
            t.equal(qM.overflowX, false, `${tag} quick 10: zero horizontal overflow`);
            t.equal(qM.hasBanner, true, `${tag} quick 10: .qbanner present`);
            t.equal(qM.bannerDisplay, 'block', `${tag} quick 10: .quiz-wrap .qcard .qbanner stays display: block`);
            t.expect(qM.bannerRect && qM.bannerRect.height >= 111.5,
              `${tag} quick 10: .qbanner renders at full >= 112px height (got ${qM.bannerRect?.height?.toFixed(1)})`);
            t.equal(qM.artLoaded, true, `${tag} quick 10: .qart image decoded cleanly`);
            await saveShot(page, `w13b01-${tag}-quick10`);
          }
        }
      }

      // 4. Control: Compact landscape 863x256 keeps both Trail and Quick 10 banners hidden (feel.css:682 / w11-b02).
      await page.setViewportSize({ width: 863, height: 256 });
      await soloGame(t, {
        seed: 297,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 30, textScale: 1, theme: 'light' },
      });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await settle(page);
      const landTrail = await inspectBanner(page, '#modal.dock');
      t.equal(landTrail.hasBanner, true, '863x256 trail: .qbanner stays attached');
      t.equal(landTrail.bannerDisplay, 'none', '863x256 trail: compact landscape keeps .qbanner display: none');
      await saveShot(page, 'w13b01-863x256-trail-landmark');

      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, '863x256 quick');
      await settle(page);
      const landQuick = await inspectBanner(page, '#scene-quiz');
      t.equal(landQuick.hasBanner, true, '863x256 quick: .qbanner stays attached');
      t.equal(landQuick.bannerDisplay, 'none', '863x256 quick: compact landscape keeps .qbanner display: none');
      await saveShot(page, 'w13b01-863x256-quick10');
    },
  },
  {
    name: 'W6-S4-01 mobile_dock_qbanner_hidden [desktop]: 1280x800 Trail Landmark/Summit and Quick 10 keep .qbanner display: block at >= 112px height',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });

      // 1. Desktop Trail Landmark question
      await soloGame(t, {
        seed: 297,
        target: 4,
        players: [H1],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 30, textScale: 1, theme: 'light' },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0, 8000, 'desktop trail ready');
      await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await settle(page);

      const deskTrail = await inspectBanner(page, '#modal.dock');
      t.log('1280x800 trail landmark: ' + JSON.stringify({
        bannerDisplay: deskTrail.bannerDisplay,
        bannerH: deskTrail.bannerRect?.height,
        artLoaded: deskTrail.artLoaded,
      }));
      t.equal(deskTrail.overflowX, false, '1280x800 trail: zero horizontal overflow');
      t.equal(deskTrail.bannerDisplay, 'block', '1280x800 trail: #modal.dock .qcard .qbanner stays display: block');
      t.expect(deskTrail.bannerRect && deskTrail.bannerRect.height >= 111.5,
        `1280x800 trail: .qbanner renders at full >= 112px height (got ${deskTrail.bannerRect?.height?.toFixed(1)})`);
      t.equal(deskTrail.artLoaded, true, '1280x800 trail: .qart decoded cleanly');
      await saveShot(page, 'w13b01-1280x800-trail-landmark');

      // 2. Desktop Trail Summit question
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');
      const s0 = await t.state();
      await t.game('setState', { trail: { target: 4, players: [{ stamps: ALL4, tickets: 6 }] } });
      await moveTo(t, s0.board.tower - 1, 1, s0.board.tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await settle(page);

      const deskSum = await inspectBanner(page, '#modal.dock');
      t.equal(deskSum.bannerDisplay, 'block', '1280x800 summit: #modal.dock .qcard .qbanner stays display: block');
      t.expect(deskSum.bannerRect && deskSum.bannerRect.height >= 111.5,
        `1280x800 summit: .qbanner renders at full >= 112px height (got ${deskSum.bannerRect?.height?.toFixed(1)})`);
      await saveShot(page, 'w13b01-1280x800-trail-summit');

      // 3. Desktop Quick 10
      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question && s.art.pending === 0, 8000, 'desktop quick ready');
      await settle(page);
      const deskQuick = await inspectBanner(page, '#scene-quiz');
      t.equal(deskQuick.bannerDisplay, 'block', '1280x800 quick 10: .quiz-wrap .qcard .qbanner stays display: block');
      t.expect(deskQuick.bannerRect && deskQuick.bannerRect.height >= 111.5,
        `1280x800 quick 10: .qbanner renders at full >= 112px height (got ${deskQuick.bannerRect?.height?.toFixed(1)})`);
      t.equal(deskQuick.artLoaded, true, '1280x800 quick 10: .qart decoded cleanly');
      await saveShot(page, 'w13b01-1280x800-quick10');
    },
  },
];
