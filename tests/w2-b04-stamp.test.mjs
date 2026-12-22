// WF-7 Wave 2 Batch W2-B04 — W2-S1-04 (+ W1-B04 w3s2-seal-clearance recheck):
// Dedicated in-flow stamp seal slot, synchronized contact haptic & audio,
// fallback .stampc parity, explicit-Full reduced-motion override, and held-stamp restraint.
import { soloGame, landOn, phase, waitFor } from './helpers.mjs';

const hitRect = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

async function measureReceipt(page) {
  return page.evaluate(() => {
    const card = document.querySelector('.qcard');
    const fb = card?.querySelector('.fb');
    const slam = card?.querySelector('.slam');
    const cont = document.querySelector('#modal .mfoot button');
    if (!card || !fb || !cont) return null;
    const cr = card.getBoundingClientRect();
    const sr = slam ? slam.getBoundingClientRect() : null;
    const br = cont.getBoundingClientRect();
    const verdict = fb.querySelector('.verdict');
    const vr = verdict ? verdict.getBoundingClientRect() : null;
    const textEls = [...fb.querySelectorAll('.verdict, .outcome, .flyup, .expl, .src, .badge-note, .ansline')].map(el => ({
      cls: el.className,
      r: el.getBoundingClientRect().toJSON(),
    }));
    const ansEls = [...card.querySelectorAll('.ans')].map(el => el.getBoundingClientRect().toJSON());
    const slamStyle = slam ? getComputedStyle(slam) : null;
    const sealEl = slam?.querySelector('.stampimg, .stampc');
    const sealStyle = sealEl ? getComputedStyle(sealEl) : null;
    return {
      card: cr.toJSON(),
      slam: sr ? sr.toJSON() : null,
      cont: br.toJSON(),
      verdict: vr ? vr.toJSON() : null,
      verdictText: verdict?.innerText || '',
      fbText: fb.innerText || '',
      textEls,
      ansEls,
      overflow: slamStyle?.overflow,
      pointerEvents: slamStyle?.pointerEvents,
      sealTag: sealEl?.tagName || null,
      sealAnim: sealStyle?.animationName || 'none',
      contClickable: [br.left + 4, br.right - 4].every(x => [br.top + 4, br.bottom - 4].every(y => cont.contains(document.elementFromPoint(x, y)))),
      inViewVerdict: !!vr && vr.top >= cr.top - 1 && vr.bottom <= cr.bottom + 1,
    };
  });
}

export const tests = [
  {
    name: 'W2-S1-04 dedicated seal slot clears verdict, place name, answers, source, and Continue across themes, sizes, text scales, and art-off',
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const cases = phone
        ? [
            { w: 320, h: 568, scale: 1, theme: 'light', motion: 'full', node: 5, place: 'Quapaw Baths' },
            { w: 320, h: 568, scale: 1.3, theme: 'dark', motion: 'reduced', node: 53, place: 'Park Avenue' },
            { w: 430, h: 932, scale: 1.3, theme: 'light', motion: 'full', node: 5, place: 'Quapaw Baths' },
            { w: 844, h: 390, scale: 1, theme: 'dark', motion: 'reduced', node: 53, place: 'Park Avenue' },
          ]
        : [
            { w: 1280, h: 800, scale: 1, theme: 'light', motion: 'full', node: 5, place: 'Quapaw Baths' },
            { w: 1280, h: 800, scale: 1.3, theme: 'dark', motion: 'reduced', node: 53, place: 'Park Avenue' },
          ];
      for (const c of cases) {
        await page.setViewportSize({ width: c.w, height: c.h });
        await soloGame(t, { target: 4, seed: 297, settings: { timer: 0, textScale: c.scale, theme: c.theme, motion: c.motion, sound: false, seenCoach: true } });
        await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
        await landOn(t, c.node);
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        const m = await measureReceipt(page);
        t.expect(m && m.slam, `${c.w}x${c.h} ${c.theme} ${c.scale}x ${c.motion}: slam slot present`);
        t.equal(m.overflow, 'clip', 'slam bounds overflow');
        t.equal(m.pointerEvents, 'none', 'slam is pointer-transparent');
        t.expect(m.cont.width >= 44 && m.cont.height >= 44 && m.contClickable, 'Continue >= 44px and uncovered');
        t.expect(m.inViewVerdict, `${c.w}x${c.h} ${c.scale}x: verdict & prize visible before scroll`);
        t.expect(m.verdictText.includes('+2'), `${c.w}x${c.h}: +2 payout shown in verdict (${m.verdictText})`);
        t.expect(!hitRect(m.slam, m.cont), 'slam clears Continue');
        for (const el of m.textEls) {
          t.expect(!hitRect(m.slam, el.r), `${c.w}x${c.h} ${c.theme}: slam clears ${el.cls}`);
        }
        for (const ar of m.ansEls) {
          t.expect(!hitRect(m.slam, ar), `${c.w}x${c.h} ${c.theme}: slam clears answer row`);
        }
        if (c.motion === 'reduced') t.equal(m.sealAnim, 'none', 'reduced keeps static visible seal');
        else t.equal(m.sealAnim, 'slam', 'full motion animates seal');
        if (c.w === 320 && c.scale === 1 && c.theme === 'light') await t.shot('w2s104-quapaw-320-day');
        if (c.w === 320 && c.scale === 1.3 && c.theme === 'dark') await t.shot('w2s104-park-320-night-130');
        if (!phone && c.scale === 1) await t.shot('w2s104-quapaw-desktop-day');
        if (!phone && c.scale === 1.3) await t.shot('w2s104-park-desktop-night-130');
        await t.game('act', 'continue');
        await phase(t, 'roll');
      }
      // Fallback art-off (?art=0) renders animated .stampc in Full and still .stampc in Reduced
      await page.goto(page.url().split('?')[0] + '?art=0');
      await page.waitForFunction(() => !!window.__game);
      if (phone) await page.setViewportSize({ width: 320, height: 568 });
      else await page.setViewportSize({ width: 1280, height: 800 });
      for (const motion of ['full', 'reduced']) {
        await soloGame(t, { target: 4, seed: 297, settings: { timer: 0, motion, sound: false, seenCoach: true } });
        await landOn(t, 5);
        await phase(t, 'question');
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        const m = await measureReceipt(page);
        t.equal(m.sealTag, 'CANVAS', `art-off ${motion}: renders canvas .stampc`);
        t.equal(m.sealAnim, motion === 'full' ? 'slam' : 'none', `art-off ${motion}: .stampc animation matches motion`);
        for (const el of m.textEls) t.expect(!hitRect(m.slam, el.r), `art-off ${motion}: slam clears ${el.cls}`);
      }
    },
  },
  {
    name: 'W2-S1-04 stamp contact haptic & sound synchronize on thump, cancel on early Continue, skip repeats, and honor explicit Full over system reduce',
    async run(t) {
      const page = t.page;
      await page.evaluate(() => {
        window.__vibes = [];
        window.__thumps = [];
        navigator.vibrate = (p) => { window.__vibes.push({ p, at: performance.now() }); return true; };
        document.addEventListener('animationstart', (e) => {
          if (e.animationName === 'thump' && e.target.matches('.qcard.slammed')) window.__thumps.push(performance.now());
        });
      });
      await page.mouse.click(5, 5);
      await waitFor(t, s => s.audio.state === 'running', 4000, 'audio running');

      // 1. Full motion: haptic does NOT fire at t=0; fires with sfx('stamp') on thump (~302.5 ms)
      await soloGame(t, { target: 4, seed: 297, settings: { timer: 0, motion: 'full', sound: true, effects: true, haptics: true, seenCoach: true } });
      await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'lifeline');
      await page.evaluate(() => { window.__vibes.length = 0; window.__thumps.length = 0; window.__ansAt = performance.now(); });
      const played0 = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const immediate = await page.evaluate(() => ({ vibes: window.__vibes.length, thumps: window.__thumps.length }));
      t.equal(immediate.vibes, 0, 'Full motion: stamp haptic waits for contact instead of firing at t=0');
      await page.waitForFunction(() => window.__thumps.length >= 1, null, { timeout: 3000 });
      await page.waitForTimeout(40);
      const settled = await page.evaluate(() => ({ vibes: window.__vibes.slice(), thumps: window.__thumps.slice(), ansAt: window.__ansAt }));
      const st = await t.state();
      const newCues = st.audio.log.slice(-Math.min(st.audio.played - played0, st.audio.log.length)).map(c => c.name);
      // W6-S6-03: stamp haptic aligns with thump on coarse-pointer mobile; non-coarse desktop emits 0 vibrate calls.
      if (t.viewport === 'mobile') {
        t.equal(settled.vibes.length, 1, 'Full motion: exactly one stamp vibration at contact');
        t.expect(Math.abs(settled.vibes[0].at - settled.thumps[0]) <= 20, `haptic aligned with thump within 1 frame (delta ${(settled.vibes[0].at - settled.thumps[0]).toFixed(1)} ms)`);
      } else {
        t.equal(settled.vibes.length, 0, 'Desktop emits 0 stamp vibration calls (W6-S6-03)');
      }
      t.expect(settled.thumps[0] - settled.ansAt >= 240, `contact occurs near 302.5 ms (${(settled.thumps[0] - settled.ansAt).toFixed(1)} ms)`);
      t.equal(newCues.filter(n => n === 'stamp').length, 1, 'exactly one stamp audio cue at contact: ' + newCues);
      t.equal(st.trail.players[0].tickets, 5, 'hinted Quapaw reward restores 3->5 tickets');
      t.equal(st.trail.players[0].stamps, ['Places & Landmarks'], 'earned Bathhouse Row stamp');

      // Open Passport and verify matching stamp & 1/1
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await t.game('act', 'ui', 'passport');
      const ppText = await page.locator('.passport .stamp.have').innerText();
      t.expect(/Bathhouse Row[\s\S]*1\/1 right/.test(ppText), 'Passport repeats earned Bathhouse Row stamp & 1/1');
      await t.game('act', 'ui', 'close-modal');

      // 2. Held repeat at Quapaw: pays +2 tickets, keeps .ans.burst, ZERO .slam, ZERO stamp cue or haptic
      await landOn(t, 5);
      await phase(t, 'question');
      await page.evaluate(() => { window.__vibes.length = 0; window.__thumps.length = 0; });
      const playedRep = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.waitForTimeout(380);
      const repInfo = await page.evaluate(() => ({ slam: document.querySelectorAll('.slam').length, burst: document.querySelectorAll('.ans.burst').length, vibes: window.__vibes.length }));
      const repSt = await t.state();
      const repCues = repSt.audio.log.slice(-Math.min(repSt.audio.played - playedRep, repSt.audio.log.length)).map(c => c.name);
      t.equal(repInfo.slam, 0, 'held landmark emits no duplicate .slam');
      t.equal(repInfo.burst, 1, 'held landmark retains ordinary .ans.burst');
      t.equal(repInfo.vibes, 0, 'held landmark emits zero stamp haptic');
      t.equal(repCues.filter(n => n === 'stamp').length, 0, 'held landmark emits zero stamp audio');
      t.equal(repSt.trail.players[0].tickets, 7, 'held landmark still pays +2 tickets');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 3. Early Continue before 302.5 ms: retains stamp + tickets, cancels late stamp audio & haptic
      await soloGame(t, { target: 4, seed: 297, settings: { timer: 0, motion: 'full', sound: true, effects: true, haptics: true, seenCoach: true } });
      await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'lifeline');
      await page.evaluate(() => { window.__vibes.length = 0; });
      const playedEarly = (await t.state()).audio.played;
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await page.waitForTimeout(420);
      const earlyVibes = await page.evaluate(() => window.__vibes.length);
      const earlySt = await t.state();
      const earlyCues = earlySt.audio.log.slice(-Math.min(earlySt.audio.played - playedEarly, earlySt.audio.log.length)).map(c => c.name);
      t.equal(earlySt.trail.players[0].stamps, ['Places & Landmarks'], 'early Continue preserves stamp');
      t.equal(earlySt.trail.players[0].tickets, 5, 'early Continue preserves 5 tickets');
      t.equal(earlyVibes, 0, 'early Continue cancels late stamp vibration');
      t.equal(earlyCues.filter(n => n === 'stamp').length, 0, 'early Continue cancels late stamp audio: ' + earlyCues);

      // 4. Reduced motion: still seal, zero vibration, immediate stamp audio; explicit Full overrides system reduce
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await soloGame(t, { target: 4, seed: 297, settings: { timer: 0, motion: 'auto', sound: true, effects: true, haptics: true, seenCoach: true } });
      await landOn(t, 5);
      await phase(t, 'question');
      await page.evaluate(() => { window.__vibes.length = 0; });
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const redAnim = await page.evaluate(() => getComputedStyle(document.querySelector('.slam .stampimg')).animationName);
      t.equal(redAnim, 'none', 'System reduce keeps static seal');
      t.equal(await page.evaluate(() => window.__vibes.length), 0, 'System reduce emits zero vibration');
      await t.game('act', 'continue');
      // Switch to explicit Full while OS prefers-reduced-motion: reduce
      await soloGame(t, { target: 4, seed: 297, settings: { timer: 0, motion: 'full', sound: false, seenCoach: true } });
      await landOn(t, 5);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const fullOverride = await page.evaluate(() => ({
        cls: document.body.classList.contains('motion-full'),
        anim: getComputedStyle(document.querySelector('.slam .stampimg')).animationName,
      }));
      t.equal(fullOverride.cls, true, 'explicit Full sets motion-full class');
      t.equal(fullOverride.anim, 'slam', 'explicit Full retains authored slam under OS prefers-reduced-motion: reduce');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    },
  },
];
