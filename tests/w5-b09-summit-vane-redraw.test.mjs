// WF-7 Wave 5 Batch W5-B09 regression tests for W6-S5-07:
// Summit weather-vane redraw plays a short non-blocking CSS flip animation on .vane
// and a distinct brass 'vane' audio cue in Full motion, runs zero CSS animations in
// Reduced motion (and system prefers-reduced-motion unless Motion: Full is set),
// and keeps 'Take the question' immediately usable without blocking.
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const ALL4 = ['Places & Landmarks', 'History', 'Sports', 'People'];

async function openSummit(t, { motion, seed = 507 }) {
  await soloGame(t, {
    players: [H1],
    target: 4,
    seed,
    settings: { sound: true, effects: true, music: false, ambience: false, timer: 0, motion, seenCoach: true },
  });
  await t.game('setState', {
    trail: {
      phase: 'summit',
      roll: null,
      dests: [],
      pending: { kind: 'summit', cat: 'History', redraws: 0 },
      players: [{ node: 69, stamps: ALL4, tickets: 6 }],
    },
  });
  await phase(t, 'summit');
  await t.page.waitForSelector('#modal .summit .vane', { timeout: 3000 });
}

export const tests = [
  {
    name: 'W6-S5-07 summit_vane_redraw_animates_without_blocking: Full motion animates .vane and logs brass vane cue while proceed stays immediately usable; Reduced motion runs zero CSS animations',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 4000, 'audio running');

      // --- Part 1: Full motion ---
      await openSummit(t, { motion: 'full', seed: 507 });
      const beforeFull = await page.evaluate(() => {
        const v = document.querySelector('#modal .summit .vane');
        return {
          cat: v.querySelector('strong')?.textContent?.trim(),
          cls: v.className,
          anim: getComputedStyle(v).animationName,
        };
      });
      t.equal(beforeFull.anim, 'none', 'initial Summit .vane has no redraw animation before spin');

      const logBefore = (await t.state()).audio.log.length;
      await page.keyboard.press('s');
      await waitFor(t, (s) => s.trail?.pending?.redraws === 1, 3000, 'summit redraw in full motion');

      const afterFull = await page.evaluate(() => {
        const v = document.querySelector('#modal .summit .vane');
        const ico = v.querySelector('.ico');
        const proceed = document.querySelector('#modal [data-act="proceed"]');
        return {
          cat: v.querySelector('strong')?.textContent?.trim(),
          hasFlip: v.classList.contains('vane-flip'),
          vaneAnim: getComputedStyle(v).animationName,
          icoAnim: ico ? getComputedStyle(ico).animationName : 'none',
          proceedDisabled: proceed ? proceed.disabled : true,
        };
      });
      const cuesFull = (await t.state()).audio.log.slice(logBefore).map((c) => c.name);
      t.expect(afterFull.cat && afterFull.cat !== beforeFull.cat, `vane category updated immediately (${beforeFull.cat} -> ${afterFull.cat})`);
      t.equal(afterFull.hasFlip, true, '.vane receives vane-flip class on redraw');
      t.equal(afterFull.vaneAnim, 'vaneflip', 'Full motion runs vaneflip CSS animation on .vane');
      t.equal(afterFull.icoAnim, 'badgeflip', 'Full motion runs badgeflip CSS animation on .vane .ico');
      t.equal(afterFull.proceedDisabled, false, 'Take the question button remains immediately enabled during vane flip');
      t.expect(cuesFull.includes('vane') && !cuesFull.includes('click'), 'summitRedraw logs distinct brass vane cue instead of plain click: ' + JSON.stringify(cuesFull));

      // Click 'Take the question' immediately without waiting for animation end — must be non-blocking.
      await page.locator('#modal [data-act="proceed"]').click();
      await phase(t, 'question');
      const stQ = await t.state();
      t.equal(stQ.question.category, afterFull.cat, 'immediate proceed opens hard Summit question in redrawn category');
      t.equal(stQ.question.difficulty, 'hard', 'Summit question remains strictly hard');

      // --- Part 2: Reduced motion ---
      await openSummit(t, { motion: 'reduced', seed: 508 });
      const logBeforeRed = (await t.state()).audio.log.length;
      await page.keyboard.press('s');
      await waitFor(t, (s) => s.trail?.pending?.redraws === 1, 3000, 'summit redraw in reduced motion');

      const afterRed = await page.evaluate(() => {
        const v = document.querySelector('#modal .summit .vane');
        const ico = v.querySelector('.ico');
        return {
          cat: v.querySelector('strong')?.textContent?.trim(),
          vaneAnim: getComputedStyle(v).animationName,
          icoAnim: ico ? getComputedStyle(ico).animationName : 'none',
          runningAnims: [v, ico].filter(Boolean).flatMap((el) => el.getAnimations()).length,
        };
      });
      const cuesRed = (await t.state()).audio.log.slice(logBeforeRed).map((c) => c.name);
      t.expect(afterRed.cat && afterRed.cat !== 'History', `Reduced motion still updates category immediately (${afterRed.cat})`);
      t.equal(afterRed.vaneAnim, 'none', 'Reduced motion runs zero CSS animation on .vane');
      t.equal(afterRed.icoAnim, 'none', 'Reduced motion runs zero CSS animation on .vane .ico');
      t.equal(afterRed.runningAnims, 0, 'Reduced motion creates zero active Web Animations on .vane');
      t.expect(cuesRed.includes('vane'), 'Reduced motion still plays brass vane audio cue');

      // --- Part 3: Offline cue:vane level check ---
      const peaksDef = [], peaksFull = [];
      for (let i = 0; i < 6; i++) {
        peaksDef.push(Number((await page.evaluate(() => window.__game.audioRender('cue:vane', 2, false, 0.7))).peak.toFixed(4)));
        peaksFull.push(Number((await page.evaluate(() => window.__game.audioRender('cue:vane', 2, false, 1.0))).peak.toFixed(4)));
      }
      t.log(`cue:vane @0.7: ${peaksDef.join(', ')} | @1.0: ${peaksFull.join(', ')}`);
      t.equal(new Set(peaksDef).size, 6, 'cue:vane produces 6 distinct deterministic offline trials');
      t.expect(Math.max(...peaksFull) < 0.95, `cue:vane full-volume max ${Math.max(...peaksFull)} < 0.95`);
    },
  },
];
