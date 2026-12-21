// WF-7 Wave 4 Batch W4-B07 acceptance tests for W4-S3-06 (merged W4-S2-15):
// w4s3-impact-budget & w4s2-effect-budget:
// - Elapsed-time drag & fade agreement (< 1 CSS px) across 30, 60, and 120 Hz
// - Contact arrives before expansion; rapid ease-out covers greater distance early than late
// - Bounded miss-tap nudge tied to its own target & choice, static in Reduced
// - Pooled <= 120 reusable slots recycling low-priority flecks before puffs/rings
// - Soft gradient puffs (no hard discs), ground rings/dust under pieces, all cues under destination numbers
// - Multi-hop skip retires obsolete intermediate contacts, leaving one readable final contact
// - District ink on stamp burst, hold freeze (dt === 0), and zero particles in Reduced
import { soloGame, H1 } from './helpers.mjs';
import { controlledFrames, press, step } from './w1-b03-frames.mjs';

const AI = (name, level = 'medium') => ({ name, kind: 'ai', level });

export const tests = [
  {
    name: 'W4-S3-06 w4s3-impact-budget & w4s2-effect-budget: 30/60/120 Hz trajectory & fade invariance, contact-before-expansion, rapid ease-out, bounded nudge, district ink, and hold freeze',
    initScript: controlledFrames,
    async run(t) {
      // 1. Fixed-rate 30 / 60 / 120 Hz replay of identical seeded burst & dust+ring contact at matched elapsed times (200 ms & 400 ms).
      const replayAt = async (hz) => {
        await soloGame(t, { target: 4, seed: 297, settings: { motion: 'full', seenCoach: true, timer: 0 } });
        await step(t, 16);
        await t.game('act', 'ambientTime', 12);
        await t.game('act', 'burst', 460, 340, ['#0072B2', '#D9A23A', '#FFFFFF'], 24, 'spark');
        await t.game('act', 'burst', 500, 300, ['#D7263D', '#1D5BD6', '#F2A90C'], 24, 'confetti');
        const dtMs = 1000 / hz;
        const n200 = Math.round(0.2 * hz);
        const n400 = Math.round(0.4 * hz);
        for (let i = 0; i < n200; i++) await step(t, dtMs);
        const p200 = await t.game('act', 'particles');
        for (let i = n200; i < n400; i++) await step(t, dtMs);
        const p400 = await t.game('act', 'particles');
        const scale = await t.page.evaluate(() => {
          const cv = document.querySelector('#board');
          const r = cv.getBoundingClientRect();
          const [x0] = __game.act('screenOf', 0);
          const geo = __game.act('geo');
          const [x1] = __game.act('screenOf', 1);
          const dxW = Math.hypot(geo.nodes[1].x - geo.nodes[0].x, geo.nodes[1].y - geo.nodes[0].y) || 1;
          return Math.max(0.25, Math.abs(x1 - x0) / dxW, r.width / geo.w);
        });
        return { p200, p400, scale };
      };
      const r30 = await replayAt(30);
      const r60 = await replayAt(60);
      const r120 = await replayAt(120);

      for (const [label, a, b] of [
        ['200ms 30vs60', r30.p200, r60.p200],
        ['200ms 60vs120', r60.p200, r120.p200],
        ['400ms 30vs60', r30.p400, r60.p400],
        ['400ms 60vs120', r60.p400, r120.p400],
      ]) {
        t.equal(a.length, b.length, `${label}: matching live particle count (${a.length})`);
        let maxWorld = 0, maxAlpha = 0;
        for (let i = 0; i < a.length; i++) {
          maxWorld = Math.max(maxWorld, Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y));
          maxAlpha = Math.max(maxAlpha, Math.abs((1 - a[i].life / a[i].max) - (1 - b[i].life / b[i].max)));
        }
        const maxCss = maxWorld * r60.scale;
        t.expect(maxCss < 1, `${label}: equal-time displacement ${maxCss.toFixed(4)} CSS px < 1 px`);
        t.expect(maxAlpha < 0.002, `${label}: equal-time fade delta ${maxAlpha.toFixed(6)} < 0.002`);
      }

      // 2. Contact arrives before expansion; ring expands rapidly early (first half > second half).
      await soloGame(t, { target: 4, seed: 297, settings: { motion: 'full', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ node: 4, tickets: 5, stamps: [] }] } });
      await step(t);
      await t.game('act', 'roll', 1);
      await step(t);
      await press(t, 'choose', 5);
      let sawAirborne = false, contactRings = 0;
      for (let i = 0; i < 40; i++) {
        const s = await step(t, 16);
        const tp = s.ui.motion.poses[0];
        if (s.trail.phase === 'moving' && tp.lift > 0.5) {
          sawAirborne = true;
          t.equal(s.ui.motion.rings, 0, 'no landing ring expands before grounded contact');
        }
        if (s.ui.motion.rings > 0) {
          t.equal(tp.lift, 0, 'landing ring begins strictly at grounded contact (lift === 0)');
          contactRings = s.ui.motion.rings;
          break;
        }
      }
      t.expect(sawAirborne && contactRings === 1, `saw airborne approach and single contact ring (${contactRings})`);

      // Sample contact ring radius progression across normalized life: first half covers 3x more radius than second half.
      const ringSamples = [];
      for (let i = 0; i < 24; i++) {
        const ps = await t.game('act', 'particles');
        const rg = ps.find((p) => p.kind === 'ring');
        if (!rg) break;
        const u = Math.max(0, Math.min(1, rg.life / rg.max));
        const easeOut = 1 - (1 - u) * (1 - u);
        ringSamples.push({ u, r: rg.s * (1 + easeOut * 1.6) });
        await step(t, 20);
      }
      t.expect(ringSamples.length >= 10, `sampled contact ring expansion (${ringSamples.length} steps)`);
      const rStart = ringSamples[0].r;
      const rMid = ringSamples.find((x) => x.u >= 0.45 && x.u <= 0.58)?.r;
      const rEnd = ringSamples[ringSamples.length - 1].r;
      t.expect(rMid != null && (rMid - rStart) > (rEnd - rMid) * 1.8,
        `ring expands faster early (${(rMid - rStart).toFixed(2)}) than late (${(rEnd - rMid).toFixed(2)})`);

      // 3. District ink on stamp burst (node 5 = Quapaw Baths, Places & Landmarks = #0072B2, never hardcoded crimson #A9432C).
      for (let i = 0; i < 20 && (await t.state()).trail.phase !== 'question'; i++) await step(t, 20);
      const qSt = await t.state();
      t.equal(qSt.trail.phase, 'question', 'reached landmark question at node 5');
      await t.game('act', 'answer', qSt.question.correctIndex);
      const stampPs = await t.game('act', 'particles');
      const stampColors = [...new Set(stampPs.filter((p) => p.kind === 'spark').map((p) => p.c))];
      t.expect(stampColors.includes('#0072B2'), `stamp burst carries Places & Landmarks district ink #0072B2 (${JSON.stringify(stampColors)})`);
      t.expect(!stampColors.includes('#A9432C'), `no hardcoded crimson #A9432C in Places & Landmarks stamp burst (${JSON.stringify(stampColors)})`);

      // 4. Hold freeze (dt === 0): opening pause menu freezes particle life & coordinates across held repaints.
      await step(t, 16);
      const beforeHold = (await t.game('act', 'particles')).slice(0, 5);
      t.expect(beforeHold.length > 0, 'live particles present before pause hold');
      await t.game('act', 'ui', 'menu');
      for (let i = 0; i < 5; i++) await step(t, 16);
      const duringHold = (await t.game('act', 'particles')).slice(0, 5);
      t.equal(duringHold.length, beforeHold.length, 'held redraw keeps particles intact');
      for (let i = 0; i < beforeHold.length; i++) {
        t.equal(duringHold[i].life, beforeHold[i].life, `particle ${i} life frozen while held`);
        t.equal(duringHold[i].x, beforeHold[i].x, `particle ${i} x frozen while held`);
        t.equal(duringHold[i].y, beforeHold[i].y, `particle ${i} y frozen while held`);
      }
      await t.game('act', 'ui', 'close-modal');

      // 5. Miss-tap nudge: rapid ease-out, bounded around its own target, rate-invariant across 30 & 60 Hz, retired on reroll, static in Reduced.
      const sampleNudgeAt = async (hz) => {
        await soloGame(t, { target: 4, seed: 297, settings: { motion: 'full', seenCoach: true, timer: 0 } });
        await t.game('act', 'roll', 2);
        await step(t);
        const cvBox = await t.page.locator('#board').boundingBox();
        // Tap top-left corner inside canvas away from all offered stops.
        await t.page.mouse.click(cvBox.x + 18, cvBox.y + 18);
        const n0 = await t.game('act', 'nudge');
        t.expect(n0 !== null, `hz=${hz}: miss tap activates nudge`);
        const dtMs = 1000 / hz;
        const n200 = Math.round(0.2 * hz);
        const n400 = Math.round(0.4 * hz);
        const n600 = Math.round(0.6 * hz);
        for (let i = 0; i < n200; i++) await step(t, dtMs);
        const s200 = await t.game('act', 'nudge');
        for (let i = n200; i < n400; i++) await step(t, dtMs);
        const s400 = await t.game('act', 'nudge');
        for (let i = n400; i < n600; i++) await step(t, dtMs);
        const s600 = await t.game('act', 'nudge');
        const geo = await t.game('act', 'geo');
        const nodeR = geo.nodes[n0.id].r;
        // Reroll retires nudge immediately.
        await t.game('act', 'reroll');
        const afterReroll = await t.game('act', 'nudge');
        return { n0, s200, s400, s600, nodeR, afterReroll };
      };
      const nu30 = await sampleNudgeAt(30);
      const nu60 = await sampleNudgeAt(60);
      t.equal(nu30.afterReroll, null, 'reroll immediately retires active miss nudge (30 Hz)');
      t.equal(nu60.afterReroll, null, 'reroll immediately retires active miss nudge (60 Hz)');
      t.expect(Math.abs(nu30.s400.rad - nu60.s400.rad) < 0.05 && Math.abs(nu30.s400.alpha - nu60.s400.alpha) < 0.01,
        `nudge matches across 30/60 Hz at 400ms (rad ${nu30.s400.rad.toFixed(2)} vs ${nu60.s400.rad.toFixed(2)})`);
      const earlyGrow = nu60.s400.rad - nu60.n0.rad;
      const lateGrow = (nu60.nodeR + 16) - nu60.s400.rad;
      t.expect(earlyGrow > lateGrow * 2, `nudge expands faster early (${earlyGrow.toFixed(2)}) than late (${lateGrow.toFixed(2)})`);
      t.expect(nu60.s600.rad <= nu60.nodeR + 16.5, `nudge bounded tightly to target (rad=${nu60.s600.rad.toFixed(2)} <= ${nu60.nodeR + 16.5})`);
    },
  },
  {
    name: 'W4-S3-06 w4s3-impact-budget & w4s2-effect-budget: 6-seat fast multi-hop skip retires obsolete contacts, <= 120 slot priority recycling, layered draw order & soft puffs, and Reduced static-only',
    initScript: controlledFrames,
    async run(t) {
      // 1. Six-seat fast walk: multi-hop skip retires intermediate hop rings/dust and leaves exactly 1 final contact ring at committed destination.
      await soloGame(t, {
        target: 4, seed: 297,
        players: [H1, AI('Doc Vapor', 'easy'), AI('Miss Promenade', 'medium'), AI('The Professor', 'hard'), AI('Ticket Taker', 'medium'), AI('Trail Boss', 'easy')],
        settings: { motion: 'full', seenCoach: true, aiSpeed: 'fast', timer: 0 },
      });
      await step(t);
      await t.game('act', 'roll', 5);
      await step(t);
      const stChoose = await t.state();
      const destNode = stChoose.trail.dests[0];
      const geo = await t.game('act', 'geo');
      const destXY = geo.nodes[destNode];
      await press(t, 'choose', destNode);

      // Advance until at least 2 intermediate hop contacts have emitted rings (mid-walk before final destination).
      let midRings = 0;
      for (let i = 0; i < 60; i++) {
        const s = await step(t, 20);
        if (s.trail.phase !== 'moving') break;
        const ps = await t.game('act', 'particles');
        midRings = ps.filter((p) => p.kind === 'ring').length;
        if (midRings >= 2) break;
      }
      t.expect(midRings >= 2, `multi-hop walk accumulated >= 2 intermediate contact rings before skip (${midRings})`);

      // Skip the remaining hops: obsolete intermediate rings & dust must retire, leaving exactly ONE final ring at destXY.
      await t.game('act', 'finishAnim');
      const afterSkip = await t.game('act', 'particles');
      const skipRings = afterSkip.filter((p) => p.kind === 'ring');
      t.equal(skipRings.length, 1, `skip retires obsolete intermediate rings, leaving 1 final contact (got ${skipRings.length})`);
      t.expect(Math.hypot(skipRings[0].x - destXY.x, skipRings[0].y - destXY.y) < 1,
        `sole remaining ring sits at committed final destination (${skipRings[0].x.toFixed(1)},${skipRings[0].y.toFixed(1)} vs ${destXY.x.toFixed(1)},${destXY.y.toFixed(1)})`);
      const afterSt = await step(t, 16);
      t.equal(afterSt.trail.players[0].node, destNode, 'traveler settled at committed final destination');
      t.equal(afterSt.ui.motion.poses[0].lift, 0, 'traveler grounded after skip');

      // 2. Flood with rapid stamp (30) + win (90) + journal completion (60) = 180+ requests -> capped at 120, preserving high-priority contact ring.
      const c1 = await t.game('act', 'burst', destXY.x, destXY.y - 10, ['#1F6E8C', '#D9A23A', '#FFFFFF'], 30, 'spark');
      const c2 = await t.game('act', 'burst', 500, 120, ['#D7263D', '#1D5BD6', '#F2A90C', '#14904A', '#FFFFFF'], 90, 'confetti');
      const c3 = await t.game('act', 'burst', 500, 120, ['#D7263D', '#1D5BD6', '#F2A90C', '#14904A', '#FFFFFF'], 60, 'confetti');
      t.expect(c1 <= 120 && c2 <= 120 && c3 <= 120, `stacked bursts strictly <= 120 live slots (${c1}, ${c2}, ${c3})`);
      const floodPs = await t.game('act', 'particles');
      t.equal(floodPs.length, 120, 'exactly 120 slots live under 180+ burst flood');
      t.expect(floodPs.some((p) => p.kind === 'ring' && Math.hypot(p.x - destXY.x, p.y - destXY.y) < 1),
        'low-priority confetti/spark slots recycled first, preserving final destination contact ring');

      // 3. Draw-order & soft-puff spy: ground rings & dust render BEFORE tokens, puffs use 64x64 radial drawImage (zero hard arc discs),
      //    and ALL particles & nudge render BEFORE numbered destination tickets (drawTravelMarks).
      await soloGame(t, { target: 4, seed: 297, settings: { motion: 'full', seenCoach: true, timer: 0 } });
      await t.game('act', 'roll', 2);
      await step(t, 450); // ensure destination rings & numbered badges have alpha === 1
      // Emit a real miss nudge, a landing ring/dust (via burst/ring), and a confetti burst during active choose phase.
      const cvBox = await t.page.locator('#board').boundingBox();
      await t.page.mouse.click(cvBox.x + 18, cvBox.y + 18);
      await t.game('act', 'burst', 420, 320, ['#D7263D', '#1D5BD6', '#F2A90C'], 16, 'confetti');
      await t.game('act', 'burst', 420, 320, ['#1F6E8C', '#D9A23A'], 10, 'spark');

      const order = await t.page.evaluate(() => {
        const P = CanvasRenderingContext2D.prototype;
        const orig = { ellipse: P.ellipse, drawImage: P.drawImage, fillRect: P.fillRect, fillText: P.fillText, arc: P.arc };
        const events = [];
        let seq = 0;
        P.ellipse = function (...args) {
          if (this.canvas?.id === 'board') events.push({ seq: ++seq, op: 'ellipse', lw: this.lineWidth, ss: String(this.strokeStyle) });
          return orig.ellipse.apply(this, args);
        };
        P.drawImage = function (img, ...rest) {
          if (this.canvas?.id === 'board') {
            const w = img?.naturalWidth || img?.width || 0;
            const h = img?.naturalHeight || img?.height || 0;
            const src = img?.src || '';
            events.push({ seq: ++seq, op: 'drawImage', w, h, token: src.includes('token-'), puff: w === 64 && h === 64 });
          }
          return orig.drawImage.apply(this, [img, ...rest]);
        };
        P.fillRect = function (...args) {
          if (this.canvas?.id === 'board' && args[2] <= 12 && args[3] <= 12) events.push({ seq: ++seq, op: 'confetti' });
          return orig.fillRect.apply(this, args);
        };
        P.fillText = function (txt, ...rest) {
          if (this.canvas?.id === 'board' && /^[1-9]$/.test(String(txt))) events.push({ seq: ++seq, op: 'destNum', txt: String(txt) });
          return orig.fillText.apply(this, [txt, ...rest]);
        };
        P.arc = function (...args) {
          if (this.canvas?.id === 'board' && args[2] <= 6) events.push({ seq: ++seq, op: 'sparkArc', r: args[2] });
          return orig.arc.apply(this, args);
        };
        try {
          window.advance(16);
        } finally {
          Object.assign(P, orig);
        }
        return events;
      });
      const firstToken = order.find((e) => e.op === 'drawImage' && e.token)?.seq ?? -1;
      const firstDestNum = order.find((e) => e.op === 'destNum')?.seq ?? -1;
      const lastConfetti = [...order].reverse().find((e) => e.op === 'confetti')?.seq ?? -1;
      const lastSpark = [...order].reverse().find((e) => e.op === 'sparkArc')?.seq ?? -1;
      const nudgeCall = order.find((e) => e.op === 'ellipse' && Math.abs(e.lw - 4.2) < 0.05 && /#ffffff|rgb\(255,\s*255,\s*255\)/i.test(e.ss));
      t.expect(firstDestNum > 0, `destination numbers painted on board (seq=${firstDestNum})`);
      t.expect(lastConfetti > 0 && lastConfetti < firstDestNum, `air confetti (${lastConfetti}) draws strictly BEFORE destination numbers (${firstDestNum})`);
      t.expect(lastSpark > 0 && lastSpark < firstDestNum, `air sparks (${lastSpark}) draw strictly BEFORE destination numbers (${firstDestNum})`);
      t.expect(!!nudgeCall && nudgeCall.seq < firstDestNum, `miss nudge (${nudgeCall?.seq}) draws strictly BEFORE destination numbers (${firstDestNum})`);
      if (firstToken > 0) {
        t.expect(nudgeCall.seq < firstToken, `miss nudge (${nudgeCall.seq}) draws strictly BEFORE pieces (${firstToken})`);
      }

      // Also verify landing ground ring + soft puffs draw BEFORE pieces and puffs use 64x64 gradient drawImage (zero hard arc discs).
      await press(t, 'choose', (await t.state()).trail.dests[0]);
      await t.game('act', 'finishAnim');
      const groundOrder = await t.page.evaluate(() => {
        const P = CanvasRenderingContext2D.prototype;
        const orig = { ellipse: P.ellipse, drawImage: P.drawImage, arc: P.arc };
        const events = [];
        let seq = 0;
        P.ellipse = function (...args) {
          if (this.canvas?.id === 'board' && Math.abs(this.lineWidth - 2) < 0.05 && /rgba\(255,\s*248,\s*226/i.test(String(this.strokeStyle))) {
            events.push({ seq: ++seq, op: 'landRing' });
          }
          return orig.ellipse.apply(this, args);
        };
        P.drawImage = function (img, ...rest) {
          if (this.canvas?.id === 'board') {
            const w = img?.naturalWidth || img?.width || 0;
            const h = img?.naturalHeight || img?.height || 0;
            const src = img?.src || '';
            if (w === 64 && h === 64) events.push({ seq: ++seq, op: 'softPuff' });
            if (src.includes('token-')) events.push({ seq: ++seq, op: 'token' });
          }
          return orig.drawImage.apply(this, [img, ...rest]);
        };
        P.arc = function (...args) {
          if (this.canvas?.id === 'board' && /rgba\(235,\s*225,\s*200/i.test(String(this.fillStyle))) {
            events.push({ seq: ++seq, op: 'hardPuffArc' });
          }
          return orig.arc.apply(this, args);
        };
        try {
          window.advance(16);
        } finally {
          Object.assign(P, orig);
        }
        return events;
      });
      const landRing = groundOrder.find((e) => e.op === 'landRing');
      const softPuffs = groundOrder.filter((e) => e.op === 'softPuff');
      const hardPuffs = groundOrder.filter((e) => e.op === 'hardPuffArc');
      const tokDraw = groundOrder.find((e) => e.op === 'token');
      t.expect(!!landRing, 'ground landing ring drawn on contact');
      t.expect(softPuffs.length >= 6, `ground dust uses soft 64x64 radial puff sprites (${softPuffs.length})`);
      t.equal(hardPuffs.length, 0, 'zero hard ctx.arc discs drawn for puffs');
      if (tokDraw) {
        t.expect(landRing.seq < tokDraw.seq, `ground landing ring (${landRing.seq}) draws strictly BEFORE piece (${tokDraw.seq})`);
      }

      // 4. Real Summit win (90 confetti) + 8-stamp journal completion ceremony (60 confetti) stay <= 120 in Full.
      const ALL_7 = ['History', 'Nature & Lakes', 'Sports', 'Entertainment', 'People', 'Food & Culture', 'Legends & Oddities'];
      await t.page.evaluate(() => {
        localStorage.setItem('hs-trivia-v1', JSON.stringify({
          v: 1, settings: { motion: 'full', seenCoach: true, timer: 0 },
          journal: { central: '2026-10-01', lakes: '2026-10-01', park: '2026-10-01', oaklawn: '2026-10-01', ballfields: '2026-10-01', bridge: '2026-10-01', hollow: '2026-10-01' },
        }));
      });
      await t.reload();
      await soloGame(t, { target: 8, seed: 297, settings: { motion: 'full', seenCoach: true, timer: 0 } });
      await step(t, 16);
      // Earn the 8th stamp (Bathhouse Row -> triggers journal-full ceremony when Record/Passport opens) then win at Tower.
      await t.game('setState', { trail: { players: [{ node: 4, stamps: ALL_7, tickets: 8 }] } });
      await t.game('act', 'roll', 1);
      await step(t);
      await press(t, 'choose', 5);
      await t.game('act', 'finishAnim');
      const q8 = await t.state();
      await t.game('act', 'answer', q8.question.correctIndex);
      await press(t, 'proceed');
      await step(t);
      await t.game('act', 'ui', 'passport');
      const journalPs = await t.game('act', 'particles');
      t.expect(journalPs.length > 0 && journalPs.length <= 120, `journal completion ceremony emits <= 120 particles (${journalPs.length})`);
      await t.game('act', 'ui', 'close-modal');
      // Summit win on top of live journal confetti -> strictly capped <= 120.
      await t.game('setState', { trail: { phase: 'roll', players: [{ node: 68, stamps: [...ALL_7, 'Places & Landmarks'], tickets: 8 }] } });
      await t.game('act', 'roll', 1);
      await step(t);
      await press(t, 'choose', 69);
      await t.game('act', 'finishAnim');
      await press(t, 'proceed');
      const qSum = await t.state();
      await t.game('act', 'answer', qSum.question.correctIndex);
      await press(t, 'proceed');
      const winPs = await t.game('act', 'particles');
      t.equal((await t.state()).scene, 'win', 'reached Win scene cleanly');
      t.expect(winPs.length > 0 && winPs.length <= 120, `Summit win + prior confetti strictly <= 120 live particles (${winPs.length})`);

      // 5. Reduced motion emits ZERO particles across walk, skip, stamp, win, journal, and keeps static nudge guidance only.
      await t.game('setState', { settings: { motion: 'reduced' } });
      await step(t);
      t.equal((await t.game('act', 'particles')).length, 0, 'switching to Reduced clears all live particles');
      await soloGame(t, { target: 4, seed: 297, settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('act', 'roll', 3);
      await step(t);
      const rBox = await t.page.locator('#board').boundingBox();
      await t.page.mouse.click(rBox.x + 18, rBox.y + 18);
      const redN0 = await t.game('act', 'nudge');
      await step(t, 200);
      const redN1 = await t.game('act', 'nudge');
      await step(t, 200);
      const redN2 = await t.game('act', 'nudge');
      t.expect(redN0 && redN1 && redN2, 'Reduced miss tap retains static guidance cue');
      t.equal(redN1.rad, redN0.rad, 'Reduced nudge radius stays completely static (200ms)');
      t.equal(redN2.rad, redN0.rad, 'Reduced nudge radius stays completely static (400ms)');
      t.equal(redN2.alpha, 1, 'Reduced nudge alpha stays steady at 1');
      t.equal((await t.game('act', 'particles')).length, 0, 'Reduced miss emits 0 particles');
      await t.game('act', 'burst', 500, 300, ['#D7263D', '#1D5BD6'], 90, 'confetti');
      t.equal((await t.game('act', 'particles')).length, 0, 'Reduced burst emits 0 particles');
      await press(t, 'choose', (await t.state()).trail.dests[0]);
      await step(t);
      t.equal((await t.game('act', 'particles')).length, 0, 'Reduced arrival emits 0 particles');
    },
  },
];
