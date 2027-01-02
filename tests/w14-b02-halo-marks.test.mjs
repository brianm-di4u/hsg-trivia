// WF-7 Wave 14 Batch W14-B02 regression tests for:
// 1. W6-S4-01 (active-halo-night-contrast-all-seats): Three-stroke active base halo (outer #132039 ink,
//    middle #fffaf0 warm-paper separation ring, inner player hue lifted with shade(co, 0.25) in dark theme)
//    achieves >= 3:1 non-text contrast in color & grayscale across all 6 seats on Night (and Day) boards,
//    clearly out-contrasting adjacent inactive collars without altering tokenLayout() spacing (CD-WF6-24/56).
// 2. W6-S4-02 (landmark-pips-clear-trailgate-and-chevron): drawTravelMarks() includes view.trailGate
//    (radius (open ? 12 : 9.5) * s, weight 30) and active token front-chevron bottom (y + 24 * k) in
//    obstacle avoidance so landmark stars, earned checks, and trailhead beacons never intersect the
//    6->60 trail gate or the active pawn's front turn chevron on mobile Close-up and desktop Fit (CD-WF6-60).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const SHOT_DIR = process.env.W14_B02_SHOT_DIR || '';
const SEAT_NAMES = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'];

async function maybeShot(page, name, clip) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), ...(clip ? { clip } : {}) });
}

function circleRectOverlap(cx, cy, r, rect) {
  const nx = Math.max(rect.l, Math.min(cx, rect.r));
  const ny = Math.max(rect.t, Math.min(cy, rect.b));
  const dist = Math.hypot(cx - nx, cy - ny);
  return { dist: +dist.toFixed(2), overlap: Math.max(0, +(r - dist).toFixed(2)) };
}

async function sampleActiveVsInactiveHalo(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const dpr = cv.width / br.width;
    const g = window.__game.act('geo');
    const lay = window.__game.act('tokenLayout');
    const act = lay.find((it) => it.act);
    const inact = lay.find((it) => !it.act);
    const p0 = window.__game.act('screenOf', 0);
    const p1 = window.__game.act('screenOf', 1);
    const n0 = g.nodes[0], n1 = g.nodes[1];
    const scale = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) / Math.hypot(n0.x - n1.x, n0.y - n1.y);
    const toPx = (wx, wy) => [
      ((p0[0] - br.left) + (wx - n0.x) * scale) * dpr,
      ((p0[1] - br.top) + (wy - n0.y) * scale) * dpr,
    ];
    const ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const w = cv.width, h = cv.height;
    const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = (r, gr, b) => 0.2126 * lin(r) + 0.7152 * lin(gr) + 0.0722 * lin(b);
    const cr = (l1, l2) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const pxAt = (x, y) => {
      const ix = Math.max(0, Math.min(w - 1, Math.round(x)));
      const iy = Math.max(0, Math.min(h - 1, Math.round(y)));
      const i = (iy * w + ix) * 4;
      return [img[i], img[i + 1], img[i + 2]];
    };

    const sq = g.squash;
    const rr = 20 * act.scale + 4.5;
    // Sample lower-right and lower-left arcs of active halo (clear of sprite crown, inactive companion, and front chevron at pi/2).
    const angles = [];
    for (let d = 12; d <= 68; d += 4) angles.push((d * Math.PI) / 180);
    for (let d = 112; d <= 165; d += 4) angles.push((d * Math.PI) / 180);

    const haloPeaks = [];
    const bgLums = [];
    const outerInkLums = [];
    let warmPaperCount = 0;
    for (const a of angles) {
      let maxL = 0, minOuterL = 1;
      for (let dr = -3.2; dr <= 3.2; dr += 0.25) {
        const r = rr + dr;
        const [px, py] = toPx(act.x + Math.cos(a) * r, act.y + Math.sin(a) * r * sq);
        const [R, G, B] = pxAt(px, py);
        const L = lum(R, G, B);
        if (L > maxL) maxL = L;
        if (dr >= 1.5 && dr <= 3.0 && L < minOuterL) minOuterL = L;
        if (L >= 0.42 && Math.min(R, G, B) >= 135) warmPaperCount++;
      }
      haloPeaks.push(maxL);
      outerInkLums.push(minOuterL);
      const [bx, by] = toPx(act.x + Math.cos(a) * (rr + 7.5), act.y + Math.sin(a) * (rr + 7.5) * sq);
      const [bR, bG, bB] = pxAt(bx, by);
      bgLums.push(lum(bR, bG, bB));
    }

    // Sample adjacent inactive companion collar along its exposed upper-left / left arc
    const inactPeaks = [];
    if (inact) {
      const rm = (20 * 0.96 + 1.2) * inact.scale;
      for (let d = 195; d <= 255; d += 5) {
        const a = (d * Math.PI) / 180;
        let maxL = 0;
        for (let dr = -2.0; dr <= 2.5; dr += 0.25) {
          const r = rm + dr;
          const [px, py] = toPx(inact.x + Math.cos(a) * r, inact.y + Math.sin(a) * r * sq);
          const [R, G, B] = pxAt(px, py);
          const L = lum(R, G, B);
          if (L > maxL) maxL = L;
        }
        inactPeaks.push(maxL);
      }
    }

    const median = (arr) => {
      if (!arr.length) return 0;
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.floor(s.length / 2)];
    };
    const p75 = (arr) => {
      if (!arr.length) return 0;
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.floor(s.length * 0.75)];
    };
    const haloMedLum = median(haloPeaks);
    const haloP75Lum = p75(haloPeaks);
    const bgMedLum = median(bgLums);
    const outerInkMed = median(outerInkLums);
    const inactMedLum = median(inactPeaks);
    const [cx, cy] = toPx(act.x, act.y);
    return {
      seat: act.seat,
      scale: +scale.toFixed(3),
      dpr,
      haloMedLum: +haloMedLum.toFixed(4),
      haloP75Lum: +haloP75Lum.toFixed(4),
      bgMedLum: +bgMedLum.toFixed(4),
      outerInkMed: +outerInkMed.toFixed(4),
      inactMedLum: +inactMedLum.toFixed(4),
      contrastVsBg: +cr(haloMedLum, bgMedLum).toFixed(2),
      contrastVsInk: +cr(haloMedLum, outerInkMed).toFixed(2),
      warmPaperCount,
      layout: lay.map((it) => ({ seat: it.seat, act: it.act, x: +it.x.toFixed(2), y: +it.y.toFixed(2), dx: +(it.x - n0.x).toFixed(2), dy: +((it.y - n0.y) / sq).toFixed(2), scale: it.scale })),
      crop: {
        x: Math.max(0, Math.round(br.left + cx / dpr - 90)),
        y: Math.max(0, Math.round(br.top + cy / dpr - 90)),
        width: 180,
        height: 180,
      },
    };
  });
}

async function measureMarksGateChevron(page) {
  return page.evaluate(() => {
    const cv = document.querySelector('#board');
    const br = cv.getBoundingClientRect();
    const g = window.__game.act('geo');
    const lay = window.__game.act('tokenLayout');
    const act = lay.find((it) => it.act);
    const p0 = window.__game.act('screenOf', 0);
    const p1 = window.__game.act('screenOf', 1);
    const n0 = g.nodes[0], n1 = g.nodes[1];
    const scale = Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) / Math.hypot(n0.x - n1.x, n0.y - n1.y);
    const ws = (wx, wy) => [
      (p0[0] - br.left) + (wx - n0.x) * scale,
      (p0[1] - br.top) + (wy - n0.y) * scale,
    ];
    let gate = null;
    if (g.trailGate) {
      const [gx, gy] = ws(g.trailGate.x, g.trailGate.y);
      const visR = (g.trailGate.open ? 12.0 : 9.1) * scale;
      gate = {
        open: g.trailGate.open,
        x: +gx.toFixed(2),
        y: +gy.toFixed(2),
        r: +visR.toFixed(2),
        rect: { l: +(gx - visR).toFixed(2), r: +(gx + visR).toFixed(2), t: +(gy - visR).toFixed(2), b: +(gy + visR).toFixed(2) },
      };
    }
    let chevron = null;
    if (act) {
      const rr = 20 * act.scale + 4.5;
      const cy = act.y + rr * g.squash + 1.2;
      const [l, t] = ws(act.x - 5.3, cy - 1.3);
      const [r, b] = ws(act.x + 5.3, cy + 5.1);
      const [ax, ay] = ws(act.x, act.y);
      chevron = {
        seat: act.seat,
        ax: +ax.toFixed(2),
        ay: +ay.toFixed(2),
        rect: { l: +l.toFixed(2), r: +r.toFixed(2), t: +t.toFixed(2), b: +b.toFixed(2) },
      };
    }
    return {
      w: +br.width.toFixed(1),
      h: +br.height.toFixed(1),
      scale: +scale.toFixed(4),
      stageLeft: +br.left.toFixed(1),
      stageTop: +br.top.toFixed(1),
      gate,
      chevron,
      plates: g.plateRects || [],
      marks: g.travelMarks || { tickets: [], checks: [], uncollected: [], beacons: [] },
    };
  });
}

function assertMarksClearGateAndChevron(t, m, tag) {
  const all = [
    ...(m.marks.tickets || []).map((x) => ({ kind: 'ticket', ...x })),
    ...(m.marks.beacons || []).map((x) => ({ kind: 'beacon', ...x })),
    ...(m.marks.checks || []).map((x) => ({ kind: 'check', ...x })),
    ...(m.marks.uncollected || []).map((x) => ({ kind: 'uncollected', ...x })),
  ];
  for (const mk of all) {
    if (mk.x < -mk.r || mk.x > m.w + mk.r || mk.y < -mk.r || mk.y > m.h + mk.r) continue;
    if (m.gate) {
      const dist = Math.hypot(mk.x - m.gate.x, mk.y - m.gate.y);
      const minDist = mk.r + m.gate.r;
      t.expect(
        dist >= minDist - 0.5,
        `${tag} ${mk.kind} N${mk.id} (${mk.x},${mk.y},r=${mk.r}) clears trailGate (${m.gate.x},${m.gate.y},r=${m.gate.r},open=${m.gate.open}): dist=${dist.toFixed(2)} >= ${(minDist - 0.5).toFixed(2)}`,
      );
      const boxOv = circleRectOverlap(mk.x, mk.y, mk.r, m.gate.rect);
      t.expect(
        boxOv.overlap <= 0.5,
        `${tag} ${mk.kind} N${mk.id} clears trailGate bbox (overlap=${boxOv.overlap}px)`,
      );
    }
    if (m.chevron) {
      const chOv = circleRectOverlap(mk.x, mk.y, mk.r, m.chevron.rect);
      t.expect(
        chOv.overlap <= 0.5,
        `${tag} ${mk.kind} N${mk.id} (${mk.x},${mk.y},r=${mk.r}) clears active front chevron [${m.chevron.rect.l}..${m.chevron.rect.r}]x[${m.chevron.rect.t}..${m.chevron.rect.b}] (overlap=${chOv.overlap}px)`,
      );
    }
    // Also verify zero scroll-plate regression
    for (const pl of m.plates) {
      const ox = Math.min(mk.x + mk.r, pl.r) - Math.max(mk.x - mk.r, pl.l);
      const oy = Math.min(mk.y + mk.r, pl.b) - Math.max(mk.y - mk.r, pl.t);
      t.expect(!(ox > 0.5 && oy > 0.5), `${tag} ${mk.kind} N${mk.id} clears plate ${pl.key}`);
    }
  }
}

export const tests = [
  {
    name: 'W6-S4-01 active-halo-night-contrast-all-seats: all 6 active token halos show warm-paper separation ring >= 3:1 vs Night street and out-contrast inactive collar on desktop and mobile',
    async run(t) {
      const isMob = t.viewport === 'mobile';
      await t.page.setViewportSize(isMob ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      // Start a 6-seat Night Trail game with seats 0..5, then test 2-seat pairings on Arlington Lawn (node 0):
      // Seat 1 (index 0, red dome) inactive alongside active Seat 2 (blue parasol) and Seat 5 (purple tower),
      // plus all 6 seats cycling active on node 0 with an inactive companion at node 0 (others parked far away at node 32).
      await soloGame(t, {
        target: 4,
        seed: 414,
        players: SEAT_NAMES.map((name, i) => (i === 0 ? { ...H1, name } : { name, kind: 'human' })),
        settings: { motion: 'reduced', theme: 'dark', seenCoach: true, timer: 0, sound: false, passScreen: false },
      });
      await t.game('act', 'stopAI');
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'Night 6-seat ready');

      if (!isMob && (await t.state()).ui.camera !== 'fit') {
        await t.game('act', 'ui', 'zoom');
        await t.game('act', 'finishAnim');
      }

      for (let activeSeat = 0; activeSeat < 6; activeSeat++) {
        const compSeat = activeSeat === 0 ? 1 : 0; // Seat 1 (red dome) inactive for Seats 2..6; Seat 2 inactive for Seat 1
        const players = SEAT_NAMES.map((_, i) => ({
          node: i === activeSeat || i === compSeat ? 0 : 32,
          stamps: [],
          tickets: 3,
        }));
        await t.game('setState', {
          trail: { turn: activeSeat, phase: 'roll', roll: null, dests: [], pending: null, players },
        });
        await t.waitFrames(2);
        await t.game('act', 'finishAnim');
        await t.waitFrames(3);

        const res = await sampleActiveVsInactiveHalo(t.page);
        t.log(`${t.viewport} Night Seat ${activeSeat + 1}: haloMedL=${res.haloMedLum} inactMedL=${res.inactMedLum} bgMedL=${res.bgMedLum} vsBg=${res.contrastVsBg}:1 vsInk=${res.contrastVsInk}:1 warmPx=${res.warmPaperCount}`);

        // 1. High-luminance warm-paper separation ring yields >= 3:1 non-text contrast in both color and grayscale
        t.expect(
          res.contrastVsBg >= 3.0,
          `${t.viewport} Night Seat ${activeSeat + 1}: active halo contrast vs Night street ${res.contrastVsBg}:1 >= 3.0:1 (haloL=${res.haloMedLum}, bgL=${res.bgMedLum})`,
        );
        t.expect(
          res.contrastVsInk >= 3.0,
          `${t.viewport} Night Seat ${activeSeat + 1}: active halo warm-paper ring contrast vs outer #132039 ink ${res.contrastVsInk}:1 >= 3.0:1`,
        );
        // 2. Active halo out-contrasts adjacent inactive parchment collar (no hierarchy inversion!)
        t.expect(
          res.haloP75Lum >= res.inactMedLum + 0.05 && res.haloMedLum >= res.inactMedLum,
          `${t.viewport} Night Seat ${activeSeat + 1}: active halo (med=${res.haloMedLum}, p75=${res.haloP75Lum}) out-contrasts inactive collar (med=${res.inactMedLum})`,
        );
        t.expect(
          res.warmPaperCount >= (isMob ? 24 : 18),
          `${t.viewport} Night Seat ${activeSeat + 1}: crisp warm-paper separation ring pixels present (${res.warmPaperCount})`,
        );
        // 3. CD-WF6-24: 2-seat tokenLayout() offsets stay untouched (|dx| <= 9.5, active +4/+4.2, inactive -7.5/-8.5)
        const n0Lay = res.layout.filter((it) => it.seat === activeSeat || it.seat === compSeat);
        const aLay = n0Lay.find((it) => it.act);
        const iLay = n0Lay.find((it) => !it.act);
        t.expect(Math.abs(aLay.dx - 4) < 0.05 && Math.abs(aLay.dy - 4.2) < 0.05, `${t.viewport} Seat ${activeSeat + 1}: 2-seat active offset preserved (${aLay.dx},${aLay.dy})`);
        t.expect(Math.abs(iLay.dx + 7.5) < 0.05 && Math.abs(iLay.dy + 8.5) < 0.05, `${t.viewport} Seat ${activeSeat + 1}: 2-seat inactive offset preserved (${iLay.dx},${iLay.dy})`);

        if (activeSeat === 1 || activeSeat === 4) {
          await maybeShot(t.page, `w14b02-night-seat${activeSeat + 1}-${t.viewport}`);
          await maybeShot(t.page, `w14b02-night-seat${activeSeat + 1}-crop-${t.viewport}`, res.crop);
        }
      }
    },
  },
  {
    name: 'W6-S4-02 landmark-pips-clear-trailgate-and-chevron: landmark stars, earned checks, and trailhead beacons clear 6->60 trailGate and active front chevron on mobile Close-up and desktop Fit',
    async run(t) {
      const isMob = t.viewport === 'mobile';
      await t.page.setViewportSize(isMob ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await soloGame(t, {
        target: 4,
        seed: 422,
        players: [H1, { name: 'Bot', kind: 'ai', level: 'easy' }],
        settings: { motion: 'reduced', theme: 'light', seenCoach: true, timer: 0, sound: false, passScreen: false },
      });
      await t.game('act', 'stopAI');
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'Trail ready');

      const ensureCam = async (want) => {
        if ((await t.state()).ui.camera !== want) {
          await t.game('act', 'ui', 'zoom');
          await waitFor(t, (s) => s.ui.camera === want, 3000, `cam=${want}`);
        }
        await t.waitFrames(2);
        await t.game('act', 'finishAnim');
        await t.waitFrames(3);
      };

      const wantCam = isMob ? 'follow' : 'fit';

      // Scenario (a): Active pawn near Bathhouse Row (node 5 Quapaw Baths uncollected, 6->60 gate locked)
      await t.game('setState', {
        trail: {
          turn: 0,
          phase: 'roll',
          roll: null,
          dests: [],
          pending: null,
          players: [{ node: 4, stamps: [], tickets: 3 }, { node: 0, stamps: [], tickets: 3 }],
        },
      });
      await ensureCam(wantCam);
      const mA = await measureMarksGateChevron(t.page);
      t.expect(mA.gate && mA.gate.open === false, `${t.viewport} (a): trailGate locked`);
      t.expect(mA.marks.uncollected.some((mk) => mk.id === 5), `${t.viewport} (a): Quapaw Baths N5 uncollected star pip present`);
      assertMarksClearGateAndChevron(t, mA, `${t.viewport}-(a)-locked-row`);
      await maybeShot(t.page, `w14b02-marks-a-locked-${t.viewport}`);

      // Also test active pawn directly on Quapaw Baths (node 5) in question phase (matches mobile/05-question.png)
      await landOn(t, 5);
      await phase(t, 'question');
      await ensureCam(wantCam);
      const mA2 = await measureMarksGateChevron(t.page);
      assertMarksClearGateAndChevron(t, mA2, `${t.viewport}-(a2)-n5-question`);
      await maybeShot(t.page, `w14b02-marks-a2-n5-question-${t.viewport}`);

      // Scenario (b): 4/4 stamps earned (including Places & Landmarks on N5), 6->60 gate OPEN, trailhead beacon on N6
      await t.game('setState', {
        trail: {
          turn: 0,
          phase: 'roll',
          roll: null,
          dests: [],
          pending: null,
          players: [
            { node: 4, stamps: ['Places & Landmarks', 'History', 'Nature & Lakes', 'Sports'], tickets: 4 },
            { node: 0, stamps: [], tickets: 3 },
          ],
        },
      });
      await ensureCam(wantCam);
      const mB = await measureMarksGateChevron(t.page);
      t.expect(mB.gate && mB.gate.open === true, `${t.viewport} (b): trailGate open when 4/4 stamps earned`);
      t.expect(mB.marks.checks.some((mk) => mk.id === 5), `${t.viewport} (b): Quapaw Baths N5 earned checkmark present`);
      t.expect(mB.marks.beacons.some((mk) => mk.kind === 'trailhead' && mk.id === 6), `${t.viewport} (b): Grand Promenade N6 trailhead beacon present`);
      assertMarksClearGateAndChevron(t, mB, `${t.viewport}-(b)-open-gate-qualified`);
      await maybeShot(t.page, `w14b02-marks-b-open-gate-${t.viewport}`);

      // Scenario (c): Active pawn standing on uncollected Park Avenue landmark (node 53) in Night mode (matches 35b-dark-question.png)
      await t.game('setState', {
        settings: { theme: 'dark' },
        trail: {
          turn: 0,
          phase: 'roll',
          roll: null,
          dests: [],
          pending: null,
          players: [{ node: 53, stamps: [], tickets: 3 }, { node: 0, stamps: [], tickets: 3 }],
        },
      });
      await landOn(t, 53);
      await phase(t, 'question');
      await ensureCam(wantCam);
      const mC = await measureMarksGateChevron(t.page);
      t.expect(mC.marks.uncollected.some((mk) => mk.id === 53), `${t.viewport} (c): Park Avenue N53 uncollected star pip present`);
      assertMarksClearGateAndChevron(t, mC, `${t.viewport}-(c)-n53-active-chevron`);
      await maybeShot(t.page, `w14b02-marks-c-n53-chevron-${t.viewport}`);
    },
  },
];
