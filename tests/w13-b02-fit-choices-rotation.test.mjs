// WF-7 Wave 13 Batch W13-B02 regression tests for W6-S5-01 (merged W6-S4-02, CD-WF2-11, CD-WF6-49):
// 1. w6_s5_01_post_rotation_pairs_restore & portrait_rotation_restores_choice_pairs:
//    Quick 10 (and Trail dock) at 320x568, textScale 1.3, cutouts {top:28,bottom:24,left:0,right:0}
//    on hs-0369 (short 4-digit years) renders in 2-col .pairs with ans3 well above sticky quiz-quit.
//    After rotating 320x568 -> 844x390 ({left:42,right:42}) -> 320x568 with portrait insets settling
//    after window.resize (both immediately after setViewportSize and asynchronously 60ms later),
//    .answers deterministically restores .pairs (width <= 125px, matching pre-rotation geometry)
//    with zero Choice D overlap against sticky quiz-quit and accurate .has-more scroll-cue state.
// 2. w6_s5_01_settings_textscale_refit:
//    Opening Settings from an unanswered Quick 10 or Trail question, toggling Text size 100% -> 130%
//    -> 100% via Done (and live mid-question textScale change via setState/applySettings) re-evaluates
//    fitChoices() without a window resize or question change, preventing .atext overflow at 130% and
//    restoring 2-col .pairs at 100%.
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W13_B02_SHOT_DIR || '';
const bank = JSON.parse(readFileSync(new URL('../data/questions.json', import.meta.url))).questions;
const Q_YEARS = bank.find((q) => q.id === 'hs-0369'); // ["2004", "1964", "1987", "2014"]
const Q_BOUNDARY = bank.find((q) => q.id === 'hs-0084'); // ["Sculpin", "Bass", "Trout", "Catfish"] (244px Quick 10: 100% pairs, 130% 1-col; 256px Trail: 130% pairs)
const Q_TRAIL_BOUNDARY = bank.find((q) => q.id === 'hs-0008'); // ["The Quapaw", "The Caddo", "The Osage", "The Cherokee"] (256px Trail: 100% pairs, 130% 1-col)

const entry = (b, extra = {}) => ({
  id: b.id, text: b.question, category: b.category,
  choices: [b.wrong[0], b.answer, ...b.wrong.slice(1)],
  correctIndex: 1, explanation: b.explanation, source: b.source,
  confidence: b.confidence, era: b.era, difficulty: b.difficulty,
  chosen: null, removed: [],
  ...extra,
});

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function applyCutout(page, { top = 0, bottom = 0, left = 0, right = 0 }) {
  await page.evaluate(({ top, bottom, left, right }) => {
    const s = document.documentElement.style;
    s.setProperty('--sat', `${top}px`);
    s.setProperty('--sab', `${bottom}px`);
    s.setProperty('--sal', `${left}px`);
    s.setProperty('--sar', `${right}px`);
  }, { top, bottom, left, right });
}

async function settle(page, frames = 3) {
  await page.evaluate((n) => new Promise((resolve) => {
    const step = (k) => (k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
    step(n);
  }), frames);
}

async function readCard(page, rootSel) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const card = root?.querySelector('.qcard');
    const answers = card?.querySelector('.answers');
    const quit = root?.querySelector('[data-key="quiz-quit:"]');
    const foot = root?.querySelector('.mfoot');
    const r = (el) => el?.getBoundingClientRect().toJSON() || null;
    const ans = [0, 1, 2, 3].map((i) => {
      const btn = card?.querySelector(`[data-key="ans${i}"]`);
      const txt = btn?.querySelector('.atext');
      const cs = txt ? getComputedStyle(txt) : null;
      return {
        i,
        rect: r(btn),
        textSw: txt?.scrollWidth ?? 0,
        textCw: txt?.clientWidth ?? 0,
        textH: txt?.clientHeight ?? 0,
        lineH: cs ? parseFloat(cs.lineHeight) || 0 : 0,
      };
    });
    const overflowY = card ? card.scrollHeight - card.clientHeight : 0;
    return {
      vw: innerWidth,
      vh: innerHeight,
      fontSize: getComputedStyle(document.documentElement).fontSize,
      sal: getComputedStyle(document.documentElement).getPropertyValue('--sal').trim(),
      sar: getComputedStyle(document.documentElement).getPropertyValue('--sar').trim(),
      overflowX: document.documentElement.scrollWidth > innerWidth + 1 || (card ? card.scrollWidth > card.clientWidth + 1 : false),
      scrollTop: card?.scrollTop ?? -1,
      overflowY,
      hasMore: !!card?.classList.contains('has-more'),
      shouldHaveMore: !!(card && card.clientHeight > 0 && card.scrollHeight - card.clientHeight - card.scrollTop > 2),
      pairs: !!answers?.classList.contains('pairs'),
      answersW: answers?.clientWidth ?? 0,
      card: r(card),
      foot: r(foot),
      quit: r(quit),
      ans,
    };
  }, rootSel);
}

const PORTRAIT_INSETS = { top: 28, bottom: 24, left: 0, right: 0 };
const LANDSCAPE_INSETS = { top: 0, bottom: 12, left: 42, right: 42 };

export const tests = [
  {
    name: 'W6-S5-01 w6_s5_01_post_rotation_pairs_restore & portrait_rotation_restores_choice_pairs: 320x568 1.3x restores .pairs after landscape-to-portrait rotation and async safe-area inset settlement with zero Choice D occlusion',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('backGuard', { android: true });
      await applyCutout(page, PORTRAIT_INSETS);
      await t.game('setState', {
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1.3, theme: 'light', seenCoach: true },
      });

      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick 10 open');
      await t.game('setState', { question: entry(Q_YEARS) });
      await settle(page);

      const pre = await readCard(page, '#scene-quiz');
      t.log('quick pre-rotation: ' + JSON.stringify({
        pairs: pre.pairs,
        answersW: pre.answersW,
        ansW: pre.ans.map((a) => a.rect?.width),
        ans3Bot: pre.ans[3]?.rect?.bottom,
        quitTop: pre.quit?.top,
        overflowY: pre.overflowY,
        hasMore: pre.hasMore,
      }));
      t.equal(pre.overflowX, false, 'pre-rotation: zero horizontal overflow');
      t.equal(pre.pairs, true, 'pre-rotation: hs-0369 uses 2-column .pairs on 320x568 at 1.3x');
      t.expect(pre.ans.every((a) => a.rect && a.rect.width <= 125 && a.rect.height >= 44),
        `pre-rotation: all choices <= 125px wide and >= 44px tall (${pre.ans.map((a) => a.rect?.width?.toFixed(1)).join(',')})`);
      t.expect(pre.ans[3].rect.bottom <= 420 && pre.quit && pre.ans[3].rect.bottom <= pre.quit.top - 1,
        `pre-rotation: ans3 clears sticky quiz-quit (ans3.bottom=${pre.ans[3].rect.bottom.toFixed(1)}, quit.top=${pre.quit?.top?.toFixed(1)})`);
      t.equal(pre.hasMore, pre.shouldHaveMore, 'pre-rotation: syncScrollCue matches actual overflow');
      await saveShot(page, 'w13b02-320-130-pre-rotation');

      // Rotate to 844x390 landscape with 42px left/right cutouts.
      await page.setViewportSize({ width: 844, height: 390 });
      await applyCutout(page, LANDSCAPE_INSETS);
      await settle(page);
      const land = await readCard(page, '#scene-quiz');
      t.equal(land.pairs, true, 'landscape 844x390: .pairs stays active');
      await saveShot(page, 'w13b02-844-130-landscape');

      // Cycle 1: Rotate back to 320x568 while landscape insets (left=42, right=42) are still active
      // during window.resize, then apply portrait insets right after setViewportSize (exact probe sequence).
      await page.setViewportSize({ width: 320, height: 568 });
      await applyCutout(page, PORTRAIT_INSETS);
      await settle(page, 2);

      const post1 = await readCard(page, '#scene-quiz');
      t.log('quick post-rotation (immediate inset): ' + JSON.stringify({
        pairs: post1.pairs,
        answersW: post1.answersW,
        ansW: post1.ans.map((a) => a.rect?.width),
        ans3Bot: post1.ans[3]?.rect?.bottom,
        quitTop: post1.quit?.top,
        overflowY: post1.overflowY,
        hasMore: post1.hasMore,
        shouldHaveMore: post1.shouldHaveMore,
      }));
      t.equal(post1.overflowX, false, 'post-rotation 1: zero horizontal overflow');
      t.equal(post1.scrollTop, 0, 'post-rotation 1: unanswered .qcard stays at scrollTop 0');
      t.equal(post1.pairs, true, 'post-rotation 1: .answers restores .pairs on 320x568 return');
      t.expect(post1.ans.every((a) => a.rect && a.rect.width <= 125 && a.rect.height >= 44),
        `post-rotation 1: choice widths restored <= 125px (${post1.ans.map((a) => a.rect?.width?.toFixed(1)).join(',')})`);
      t.expect(Math.abs(post1.ans[3].rect.width - pre.ans[3].rect.width) <= 1.5 && Math.abs(post1.ans[3].rect.bottom - pre.ans[3].rect.bottom) <= 1.5,
        `post-rotation 1: ans3 matches pre-rotation geometry (pre=${pre.ans[3].rect.width.toFixed(1)}w/${pre.ans[3].rect.bottom.toFixed(1)}b, post=${post1.ans[3].rect.width.toFixed(1)}w/${post1.ans[3].rect.bottom.toFixed(1)}b)`);
      t.expect(post1.ans[3].rect.bottom <= 420 && post1.quit && post1.ans[3].rect.bottom <= post1.quit.top - 1,
        `post-rotation 1: zero overlap between ans3 and sticky quiz-quit (ans3.bottom=${post1.ans[3].rect.bottom.toFixed(1)}, quit.top=${post1.quit?.top?.toFixed(1)})`);
      t.equal(post1.hasMore, post1.shouldHaveMore, 'post-rotation 1: syncScrollCue reflects accurate scrollability');
      await saveShot(page, 'w13b02-320-130-post-rotation');

      // Cycle 2: Rotate back to 844x390, then back to 320x568 with ASYNC safe-area settlement (60ms AFTER resize).
      await page.setViewportSize({ width: 844, height: 390 });
      await applyCutout(page, LANDSCAPE_INSETS);
      await settle(page, 2);

      await page.setViewportSize({ width: 320, height: 568 });
      // Wait 2 frames while landscape insets are still pinching width -> fitChoices strips .pairs transiently.
      await settle(page, 2);
      const pinched = await readCard(page, '#scene-quiz');
      t.log('quick transiently pinched (sal=42,sar=42 at 320w): ' + JSON.stringify({ pairs: pinched.pairs, answersW: pinched.answersW }));
      // Now settle portrait safe-area insets asynchronously with ZERO further window.resize events!
      await page.evaluate((insets) => new Promise((resolve) => setTimeout(() => {
        const s = document.documentElement.style;
        s.setProperty('--sat', `${insets.top}px`);
        s.setProperty('--sab', `${insets.bottom}px`);
        s.setProperty('--sal', `${insets.left}px`);
        s.setProperty('--sar', `${insets.right}px`);
        resolve();
      }, 60)), PORTRAIT_INSETS);
      await settle(page, 3);

      const post2 = await readCard(page, '#scene-quiz');
      t.log('quick post-rotation (async 60ms inset): ' + JSON.stringify({
        pairs: post2.pairs,
        answersW: post2.answersW,
        ansW: post2.ans.map((a) => a.rect?.width),
        ans3Bot: post2.ans[3]?.rect?.bottom,
        quitTop: post2.quit?.top,
        hasMore: post2.hasMore,
        shouldHaveMore: post2.shouldHaveMore,
      }));
      t.equal(post2.pairs, true, 'post-rotation 2 (async inset): ResizeObserver restores .pairs after delayed inset settlement');
      t.expect(post2.ans.every((a) => a.rect && a.rect.width <= 125 && a.rect.height >= 44),
        `post-rotation 2 (async inset): choice widths restored <= 125px`);
      t.expect(post2.ans[3].rect.bottom <= 420 && post2.quit && post2.ans[3].rect.bottom <= post2.quit.top - 1,
        `post-rotation 2 (async inset): ans3 clears sticky quiz-quit with zero overlap`);
      t.equal(post2.hasMore, post2.shouldHaveMore, 'post-rotation 2 (async inset): syncScrollCue matches actual overflow');

      // Cycle 3: Trail Game docked question (#modal.dock .qcard) across same async rotation cycle.
      await soloGame(t, {
        seed: 297,
        target: 4,
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1.3, theme: 'light', seenCoach: true },
      });
      await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await t.game('setState', { question: entry(Q_BOUNDARY, { purpose: 'landmark' }) });
      await settle(page, 2);

      const trPre = await readCard(page, '#modal.dock');
      t.equal(trPre.pairs, true, 'trail dock pre-rotation: hs-0084 uses .pairs on 320x568 at 1.3x');
      await page.setViewportSize({ width: 844, height: 390 });
      await applyCutout(page, LANDSCAPE_INSETS);
      await settle(page, 2);
      await page.setViewportSize({ width: 320, height: 568 });
      await settle(page, 2);
      const trPinched = await readCard(page, '#modal.dock');
      t.log('trail dock transiently pinched: ' + JSON.stringify({ pairs: trPinched.pairs, answersW: trPinched.answersW }));
      await applyCutout(page, PORTRAIT_INSETS);
      await settle(page, 3);

      const trPost = await readCard(page, '#modal.dock');
      t.log('trail dock post-rotation: ' + JSON.stringify({
        pairs: trPost.pairs,
        answersW: trPost.answersW,
        ansW: trPost.ans.map((a) => a.rect?.width),
        hasMore: trPost.hasMore,
        shouldHaveMore: trPost.shouldHaveMore,
      }));
      t.equal(trPost.overflowX, false, 'trail dock post-rotation: zero horizontal overflow');
      t.equal(trPost.pairs, true, 'trail dock post-rotation: restores .pairs after async inset settlement');
      t.equal(trPost.hasMore, trPost.shouldHaveMore, 'trail dock post-rotation: syncScrollCue accurate');
      await saveShot(page, 'w13b02-320-130-trail-dock-post-rotation');

      await applyCutout(page, { top: 0, bottom: 0, left: 0, right: 0 });
      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S5-01 w6_s5_01_settings_textscale_refit: Settings textScale 100% -> 130% -> 100% (and live applySettings textScale change) re-evaluates .pairs cleanly on Quick 10 and Trail',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('backGuard', { android: true });
      await applyCutout(page, PORTRAIT_INSETS);
      await t.game('setState', {
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1, theme: 'light', seenCoach: true },
      });

      // --- Part A: Quick 10 via Settings UI (100% -> 130% -> 100%) ---
      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick 10 open');
      await t.game('setState', { question: entry(Q_BOUNDARY) });
      await settle(page);

      const q100 = await readCard(page, '#scene-quiz');
      t.log('quick settings 100%: ' + JSON.stringify({
        pairs: q100.pairs,
        atext: q100.ans.map((a) => [a.textSw, a.textCw, a.textH, a.lineH]),
      }));
      t.equal(q100.pairs, true, 'quick 100%: boundary question starts in 2-column .pairs');
      t.expect(q100.ans.every((a) => a.textSw <= a.textCw + 1), 'quick 100%: zero .atext overflow');

      // Open Settings, switch to 130%, return via Done (no window resize or question change).
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings open');
      await page.locator('#scene-settings [data-act="set"][data-arg="textScale=1.3"]').click();
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.id === Q_BOUNDARY.id, 3000, 'return to quick 10 at 130%');
      await settle(page);

      const q130 = await readCard(page, '#scene-quiz');
      t.log('quick settings 130%: ' + JSON.stringify({
        pairs: q130.pairs,
        fontSize: q130.fontSize,
        atext: q130.ans.map((a) => [a.textSw, a.textCw, a.textH, a.lineH]),
      }));
      t.equal(q130.pairs, false, 'quick 130%: fitChoices drops .pairs to 1-column so Sculpin/Catfish does not clip');
      t.expect(q130.ans.every((a) => a.textSw <= a.textCw + 1), 'quick 130%: every .atext satisfies scrollWidth <= clientWidth');
      t.equal(q130.overflowX, false, 'quick 130%: zero horizontal overflow');
      await saveShot(page, 'w13b02-settings-130-quick');

      // Open Settings again, switch back to 100%, return via Done.
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'settings open 2');
      await page.locator('#scene-settings [data-act="set"][data-arg="textScale=1"]').click();
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'quiz' && s.question?.id === Q_BOUNDARY.id, 3000, 'return to quick 10 at 100%');
      await settle(page);

      const qBack100 = await readCard(page, '#scene-quiz');
      t.log('quick settings back 100%: ' + JSON.stringify({ pairs: qBack100.pairs, fontSize: qBack100.fontSize }));
      t.equal(qBack100.pairs, true, 'quick back to 100%: fitChoices restores 2-column .pairs');
      t.expect(qBack100.ans.every((a) => a.textSw <= a.textCw + 1), 'quick back to 100%: zero .atext overflow');

      // --- Part B: Live mid-question textScale change WITHOUT leaving scene (applySettings path) ---
      await t.game('setState', { settings: { textScale: 1.3 } });
      await settle(page);
      const qLive130 = await readCard(page, '#scene-quiz');
      t.log('quick live setState 130%: ' + JSON.stringify({ pairs: qLive130.pairs, fontSize: qLive130.fontSize, atext: qLive130.ans.map((a) => [a.textSw, a.textCw]) }));
      t.equal(qLive130.pairs, false, 'quick live 130%: applySettings re-runs fitChoices and drops .pairs without unmount');
      t.expect(qLive130.ans.every((a) => a.textSw <= a.textCw + 1), 'quick live 130%: zero .atext overflow');

      await t.game('setState', { settings: { textScale: 1 } });
      await settle(page);
      const qLive100 = await readCard(page, '#scene-quiz');
      t.equal(qLive100.pairs, true, 'quick live 100%: applySettings restores .pairs without unmount');
      t.expect(qLive100.ans.every((a) => a.textSw <= a.textCw + 1), 'quick live 100%: zero .atext overflow');

      // --- Part C: Trail Game docked question via Settings UI (100% -> 130% -> 100%) ---
      await soloGame(t, {
        seed: 297,
        target: 4,
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1, theme: 'light', seenCoach: true },
      });
      await t.game('setState', { asked: [], trail: { players: [{ tickets: 5 }] } });
      await moveTo(t, 4, 1, 5);
      await phase(t, 'question');
      await t.game('setState', { question: entry(Q_TRAIL_BOUNDARY, { purpose: 'landmark' }) });
      await settle(page);

      const t100 = await readCard(page, '#modal.dock');
      t.equal(t100.pairs, true, 'trail 100%: boundary question starts in 2-column .pairs');

      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'trail settings open');
      await page.locator('#scene-settings [data-act="set"][data-arg="textScale=1.3"]').click();
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'question' && s.question?.id === Q_TRAIL_BOUNDARY.id, 3000, 'return to trail question at 130%');
      await settle(page);

      const t130 = await readCard(page, '#modal.dock');
      t.log('trail settings 130%: ' + JSON.stringify({ pairs: t130.pairs, atext: t130.ans.map((a) => [a.textSw, a.textCw]) }));
      t.equal(t130.pairs, false, 'trail 130%: fitChoices drops .pairs on Settings return');
      t.expect(t130.ans.every((a) => a.textSw <= a.textCw + 1), 'trail 130%: zero .atext overflow');
      t.equal(t130.overflowX, false, 'trail 130%: zero horizontal overflow');

      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'trail settings open 2');
      await page.locator('#scene-settings [data-act="set"][data-arg="textScale=1"]').click();
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'question' && s.question?.id === Q_TRAIL_BOUNDARY.id, 3000, 'return to trail question at 100%');
      await settle(page);

      const tBack100 = await readCard(page, '#modal.dock');
      t.equal(tBack100.pairs, true, 'trail back to 100%: fitChoices restores 2-column .pairs on Settings return');
      t.expect(tBack100.ans.every((a) => a.textSw <= a.textCw + 1), 'trail back to 100%: zero .atext overflow');

      // Live mid-question textScale toggle on Trail dock without unmount.
      await t.game('setState', { settings: { textScale: 1.3 } });
      await settle(page);
      const tLive130 = await readCard(page, '#modal.dock');
      t.equal(tLive130.pairs, false, 'trail live 130%: applySettings drops .pairs without unmount');
      t.expect(tLive130.ans.every((a) => a.textSw <= a.textCw + 1), 'trail live 130%: zero .atext overflow');
      await t.game('setState', { settings: { textScale: 1 } });
      await settle(page);
      const tLive100 = await readCard(page, '#modal.dock');
      t.equal(tLive100.pairs, true, 'trail live 100%: applySettings restores .pairs without unmount');

      await applyCutout(page, { top: 0, bottom: 0, left: 0, right: 0 });
      await t.game('backGuard', { android: false });
    },
  },
  {
    name: 'W6-S5-01 hidden-tab zero-rAF guard (LEGACY-CD-WF3-08 / W3-S5-06): immediate hide, hidden resize/insets, resize-then-hide, and unmount fDrop-then-hide leave 0 active rAF while hidden and refit cleanly on visible',
    viewports: ['mobile'],
    initScript: () => {
      if (window.__w13Raf) return;
      const M = (window.__w13Raf = { active: new Set(), hiddenRegs: 0 });
      const oRaf = window.requestAnimationFrame.bind(window);
      const oCaf = window.cancelAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        if (document.hidden || document.visibilityState === 'hidden') M.hiddenRegs++;
        const id = oRaf((ts) => { M.active.delete(id); cb(ts); });
        M.active.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => { M.active.delete(id); return oCaf(id); };
    },
    async run(t) {
      const page = t.page;
      const setHidden = (v) => page.evaluate((val) => {
        Object.defineProperties(document, {
          visibilityState: { configurable: true, value: val ? 'hidden' : 'visible' },
          hidden: { configurable: true, value: val },
        });
        document.dispatchEvent(new Event('visibilitychange'));
      }, v);
      const rafSnap = () => page.evaluate(() => ({
        active: window.__w13Raf.active.size,
        hiddenRegs: window.__w13Raf.hiddenRegs,
        framePending: __game.getState().ui.framePending,
        scene: __game.getState().scene,
      }));

      // --- Part 1: Immediate hide right after opening a Trail question (5 consecutive trials) ---
      await soloGame(t, {
        seed: 7,
        settings: { seenCoach: true, timer: 10, motion: 'full', sound: false, textScale: 1 },
      });
      for (let trial = 0; trial < 5; trial++) {
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 4 }] }, question: null });
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await t.game('act', 'choose', 5);
        await t.game('act', 'finishAnim');
        await phase(t, 'question');
        await setHidden(true);
        const hid = await rafSnap();
        t.equal(hid.framePending, false, `immediate hide trial ${trial}: framePending false while hidden`);
        t.equal(hid.active, 0, `immediate hide trial ${trial}: 0 active rAF callbacks while hidden`);
        await setHidden(false);
        const vis = await rafSnap();
        t.equal(vis.framePending, true, `immediate hide trial ${trial}: framePending true on visible`);
        t.equal(vis.active, 1, `immediate hide trial ${trial}: exactly 1 active rAF on visible`);
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await phase(t, 'roll');
      }

      // --- Part 2: Hidden window.resize / visualViewport.resize / inset settlement -> 0 rAF while hidden, clean refit on visible ---
      await page.setViewportSize({ width: 320, height: 568 });
      await t.game('backGuard', { android: true });
      await applyCutout(page, LANDSCAPE_INSETS);
      await t.game('setState', {
        settings: { motion: 'reduced', sound: false, timer: 0, textScale: 1.3, theme: 'light', seenCoach: true },
      });
      await t.game('newGame', { mode: 'quick', seed: 243 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick 10 open for hidden resize');
      await t.game('setState', { question: entry(Q_YEARS) });
      await settle(page, 2);

      const pinched = await readCard(page, '#scene-quiz');
      t.equal(pinched.pairs, false, 'hidden resize setup: pinched at 320px with sal=42/sar=42 drops .pairs');

      await setHidden(true);
      await page.evaluate(() => { window.__w13Raf.hiddenRegs = 0; });
      const hidBeforeResize = await rafSnap();
      t.equal(hidBeforeResize.active, 0, 'hidden resize: 0 active rAF after hide');

      // Change safe-area insets and fire window + visualViewport resize while tab is hidden.
      await applyCutout(page, PORTRAIT_INSETS);
      await page.evaluate(() => new Promise((resolve) => {
        window.dispatchEvent(new Event('resize'));
        if (window.visualViewport) window.visualViewport.dispatchEvent(new Event('resize'));
        setTimeout(resolve, 25);
      }));
      const hidAfterResize = await rafSnap();
      t.equal(hidAfterResize.framePending, false, 'hidden resize: framePending remains false');
      t.equal(hidAfterResize.active, 0, 'hidden resize: 0 active rAF after hidden window/visualViewport resize & inset change');
      t.equal(hidAfterResize.hiddenRegs, 0, 'hidden resize: 0 rAF callbacks registered while hidden');

      await setHidden(false);
      const visAfterHiddenResize = await rafSnap();
      const restoredHidden = await readCard(page, '#scene-quiz');
      t.equal(visAfterHiddenResize.active, 1, 'hidden resize -> visible: exactly 1 active rAF on resume');
      t.equal(restoredHidden.pairs, true, 'hidden resize -> visible: .pairs cleanly restored on visible return');
      t.expect(restoredHidden.ans.every((a) => a.rect && a.rect.width <= 125) && restoredHidden.ans[3].rect.bottom <= restoredHidden.quit.top - 1,
        `hidden resize -> visible: choice geometry clear of sticky quiz-quit (ans3.bottom=${restoredHidden.ans[3]?.rect?.bottom?.toFixed(1)}, quit.top=${restoredHidden.quit?.top?.toFixed(1)})`);

      // --- Part 3: Visible resize-then-hide before rAF fires -> 0 active rAF on hide, clean refit on visible ---
      await applyCutout(page, LANDSCAPE_INSETS);
      await settle(page, 2);
      const pinched2 = await readCard(page, '#scene-quiz');
      t.equal(pinched2.pairs, false, 'resize-then-hide setup: pinched drops .pairs');

      const resizeThenHide = await page.evaluate((insets) => {
        window.dispatchEvent(new Event('resize'));
        const s = document.documentElement.style;
        s.setProperty('--sat', `${insets.top}px`);
        s.setProperty('--sab', `${insets.bottom}px`);
        s.setProperty('--sal', `${insets.left}px`);
        s.setProperty('--sar', `${insets.right}px`);
        Object.defineProperties(document, {
          visibilityState: { configurable: true, value: 'hidden' },
          hidden: { configurable: true, value: true },
        });
        document.dispatchEvent(new Event('visibilitychange'));
        return {
          active: window.__w13Raf.active.size,
          framePending: __game.getState().ui.framePending,
        };
      }, PORTRAIT_INSETS);
      t.equal(resizeThenHide.framePending, false, 'resize-then-hide: framePending false on hide');
      t.equal(resizeThenHide.active, 0, 'resize-then-hide: pending fRaf cancelled on hide (0 active rAF)');

      await setHidden(false);
      const visAfterRth = await rafSnap();
      const restoredRth = await readCard(page, '#scene-quiz');
      t.equal(visAfterRth.active, 1, 'resize-then-hide -> visible: exactly 1 active rAF on resume');
      t.equal(restoredRth.pairs, true, 'resize-then-hide -> visible: deferred refit runs cleanly on visible return');

      // --- Part 4: Unmount fDrop()-then-hide cancels pending fRaf immediately ---
      const unmountThenHide = await page.evaluate(() => {
        window.dispatchEvent(new Event('resize'));
        __game.act('ui', 'goto', 'title');
        const activeAfterDrop = window.__w13Raf.active.size;
        const sceneAfterDrop = __game.getState().scene;
        Object.defineProperties(document, {
          visibilityState: { configurable: true, value: 'hidden' },
          hidden: { configurable: true, value: true },
        });
        document.dispatchEvent(new Event('visibilitychange'));
        return {
          sceneAfterDrop,
          activeAfterDrop,
          activeAfterHide: window.__w13Raf.active.size,
          framePending: __game.getState().ui.framePending,
        };
      });
      t.equal(unmountThenHide.sceneAfterDrop, 'title', 'fDrop-then-hide: unmounted question card back to title');
      t.expect(unmountThenHide.activeAfterDrop <= 1, `fDrop-then-hide: fDrop cancels pending fRaf before hide (got ${unmountThenHide.activeAfterDrop})`);
      t.equal(unmountThenHide.framePending, false, 'fDrop-then-hide: framePending false after hide');
      t.equal(unmountThenHide.activeAfterHide, 0, 'fDrop-then-hide: 0 active rAF after unmount + hide');

      await setHidden(false);
      await applyCutout(page, { top: 0, bottom: 0, left: 0, right: 0 });
      await t.game('backGuard', { android: false });
    },
  },
];
