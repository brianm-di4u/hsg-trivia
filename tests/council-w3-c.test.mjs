// Council wave 3, batch C: difficulty, progression and records
// (S6-07, P-N02, S4-10, S2-14, S3-03, S3-08, S4-08).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { H1, H2, soloGame, moveTo, waitFor, phase } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const KEY = 'hs-trivia-v1';
// The harness serializes initScript with toString, so a per-case script carries its data in its own source.
const withSave = (obj, today) => {
  const f = () => {};
  f.toString = () => `() => { ${today ? `window.__TEST_DATE__ = ${JSON.stringify(today)};` : ''} if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('hs-trivia-v1', JSON.stringify(${JSON.stringify(obj)})); } }`;
  return f;
};
const VETERAN = { v: 1, settings: { sound: true, volume: 0.7, timer: 0, aiSpeed: 'normal', seenCoach: true }, best: { quick: 0, era: {} }, daily: { last: null, streak: 0, results: {} }, trail: null };
const day = (d) => ({ score: 100, right: 5, marks: 'xxxxxxx', d });
const STREAKY = { ...VETERAN, daily: { last: '2026-11-03', streak: 3, results: { '2026-11-01': day(), '2026-11-02': day(), '2026-11-03': day() } } };
const rect = (t, sel) => t.page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height }; }, sel);
// Runs a snippet of the game's own rules in a separate Node process (the rules read a few globals the page would give them).
const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {}; for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 600));
  return JSON.parse(r.stdout.trim().split('\n').pop());
};
const setupHeader = (t) => t.game('scene', 'setup');

export const tests = [
  // ---------------- S6-07 ----------------
  {
    name: 'S6-07 the page, the panel, the question sheet and the top bar keep clear of a notch and the home indicator',
    async run(t) {
      // A real device supplies env(safe-area-inset-*); the page reads it through three variables, which the test sets by hand.
      const set = (l, r, b) => t.page.evaluate(([a, c, d]) => { const s = document.documentElement.style; s.setProperty('--sal', a + 'px'); s.setProperty('--sar', c + 'px'); s.setProperty('--sab', d + 'px'); }, [l, r, b]);
      const vw = t.vp.width;
      await t.game('scene', 'title');
      await t.waitForStable(8000);
      const flat = await rect(t, '.page');
      t.equal(flat.left, 0, 'with no inset the page is edge to edge: left');
      t.equal(flat.right, vw, 'and right');
      await set(44, 44, 34);
      const page = await rect(t, '.page');
      t.equal(page.left, 44, 'the title page starts after the left inset');
      t.equal(page.right, vw - 44, 'and ends before the right inset');
      t.equal(Math.round(page.bottom), t.vp.height - 34, 'and stops above the home indicator');
      const bar = await t.page.evaluate(() => { const b = document.querySelector('#topbar'); const k = [...b.querySelectorAll('button')]; const f = k[0].getBoundingClientRect(), l = k[k.length - 1].getBoundingClientRect(); return { first: f.left, last: l.right }; });
      t.expect(bar.first >= 44, `the first top-bar button is clear of the notch: ${bar.first}`);
      t.expect(bar.last <= vw - 44, `the last top-bar button is clear of the notch: ${bar.last}`);
      // the game: panel and the question sheet
      await set(0, 0, 0);
      await soloGame(t, { settings: { seenCoach: true } });
      await t.waitForStable(8000);
      const base = await rect(t, '#panel');
      await set(44, 44, 34);
      const ph = await rect(t, '#panel');
      const inner = await t.page.evaluate(() => { const p = document.querySelector('#panel'); const kids = [...p.children].filter((c) => getComputedStyle(c).display !== 'none'); const pr = p.getBoundingClientRect(); const rs = kids.map((c) => c.getBoundingClientRect()); const cs = getComputedStyle(p); return { right: Math.max(...rs.map((r) => r.right)), pr: pr.right, padB: parseFloat(cs.paddingBottom), padR: parseFloat(cs.paddingRight), padL: parseFloat(cs.paddingLeft) }; });
      if (t.viewport === 'mobile') {
        t.equal(Math.round(ph.h - base.h), 34, 'the bottom sheet grows by the home-indicator inset (it is part of --panel-h)');
        t.expect(inner.padB >= 10 + 34 - 0.5, `its buttons sit above the home indicator: bottom padding ${inner.padB}`);
        t.expect(inner.padL >= 10 + 44 - 0.5 && inner.padR >= 10 + 44 - 0.5, `and inside the side insets: ${inner.padL} / ${inner.padR}`);
        const stage = await rect(t, '#stage');
        t.equal(Math.round(stage.bottom), Math.round(ph.top), 'the board stage still meets the sheet exactly');
      } else {
        t.expect(inner.padR >= 12 + 44 - 0.5, `the side panel keeps its content clear of the right inset: padding ${inner.padR}`);
        t.expect(inner.right <= ph.right - 44 + 0.5, `and its content ends before the notch: ${inner.right} of ${ph.right}`);
      }
      // an open question docks into the panel's place and keeps clear as well
      await t.game('act', 'roll', 3); await phase(t, 'choose');
      await t.game('setState', { trail: { phase: 'roll' } });
      const s = await t.state();
      const cat = s.board.types.indexOf('cat');
      await moveTo(t, (await t.game('act', 'adj', cat))[0], 1, cat);
      await phase(t, 'question');
      await t.waitForStable(8000);
      const dock = await t.page.evaluate(() => { const m = document.querySelector('#modal'); const s = getComputedStyle(m); return { padB: parseFloat(s.paddingBottom), padR: parseFloat(s.paddingRight), cls: m.className }; });
      t.expect(/dock/.test(dock.cls), 'the question is docked');
      t.expect(dock.padR >= 8 + 44 - 0.5, `the docked question card keeps clear of the right inset: ${dock.padR}`);
      if (t.viewport === 'mobile') t.expect(dock.padB >= 8 + 34 - 0.5, `and of the home indicator: ${dock.padB}`);
      await set(0, 0, 0);
    },
  },
  // ---------------- P-N02 ----------------
  {
    name: 'P-N02 the streak shown is 0 once a whole day has been missed, and the stored streak is left alone',
    node: true,
    async run() {
      const { liveStreak } = await import('../src/js/save.js');
      const d = { last: '2026-11-03', streak: 3 };
      assert.equal(liveStreak(d, '2026-11-03'), 3, 'played today: the streak stands');
      assert.equal(liveStreak(d, '2026-11-04'), 3, 'played yesterday: it can still be kept today');
      assert.equal(liveStreak(d, '2026-11-05'), 0, 'a day missed: it is gone');
      assert.equal(liveStreak(d, '2026-12-25'), 0, 'weeks later: gone');
      assert.equal(liveStreak({ last: '2026-02-28', streak: 2 }, '2026-03-01'), 2, 'across the end of a month');
      assert.equal(liveStreak({ last: '2026-12-31', streak: 2 }, '2027-01-01'), 2, 'and of a year');
      assert.equal(liveStreak({ last: null, streak: 0 }, '2026-11-03'), 0, 'no dailies yet');
      assert.equal(liveStreak(undefined, '2026-11-03'), 0, 'no daily record at all');
      assert.equal(liveStreak({ last: null, streak: 5 }, '2026-11-03'), 0, 'a streak with no date cannot be shown');
      assert.equal(liveStreak({ last: '2026-11-03', streak: 'x' }, '2026-11-03'), 0, 'a damaged streak shows nothing');
    },
  },
  {
    name: 'P-N02 the title and the record show 0 after a missed day and the streak on the day after a Daily; the save keeps the number',
    initScript: withSave(STREAKY, '2026-11-12'),
    async run(t) {
      await t.game('scene', 'title');
      await t.waitForStable(8000);
      t.expect(/Daily streak: 0\b/.test(await t.page.locator('#scene-title .foot').innerText()), 'the title says 0 nine days after the last Daily');
      await t.game('scene', 'record');
      await t.waitForStable(8000);
      const row = await t.page.evaluate(() => [...document.querySelectorAll('#scene-record .rec-list li')].map((l) => l.innerText.replace(/\s+/g, ' ')).find((x) => /Daily Challenge streak/.test(x)));
      t.expect(/streak\s*0$/.test(row), 'the record says 0 too: ' + row);
      const saved = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)).daily, KEY);
      t.equal(saved.streak, 3, 'the stored number is untouched');
      // the day after the last Daily: still alive
      await t.page.evaluate(() => { window.__TEST_DATE__ = '2026-11-04'; });
      await t.game('scene', 'title');
      await t.waitForStable(8000);
      t.expect(/Daily streak: 3\b/.test(await t.page.locator('#scene-title .foot').innerText()), 'the title says 3 the day after');
      await t.shot('P-N02-title-streak');
    },
  },
  // ---------------- S4-10 ----------------
  {
    name: 'S4-10 the Daily Challenge never draws a question that names a 2020s year or a price, on 400 different dates',
    node: true,
    async run() {
      const r = inNode(`const Q = await imp('quiz.js'); const D = await imp('data.js');
        let dated = 0, bad = 0, cats = 0; const seen = new Set();
        for (let i = 0; i < 400; i++) { const date = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10); const ids = Q.dailyIds(date); if (ids.length !== 7) bad++;
          const qs = ids.map((id) => D.getQ(id)); dated += qs.filter(D.isDated).length; cats += new Set(qs.map((q) => q.category)).size === 7 ? 1 : 0; ids.forEach((x) => seen.add(x)); }
        console.log(JSON.stringify({ dated, bad, cats, distinct: seen.size, bank: D.BANK.length, datedInBank: D.BANK.filter(D.isDated).length, flagged: ['hs-0461', 'hs-0225', 'hs-0052', 'hs-0054'].map((id) => D.isDated(D.getQ(id))) }));`);
      assert.equal(r.dated, 0, 'no dated question in any of 400 Dailies');
      assert.equal(r.bad, 0, 'every Daily has seven questions');
      assert.equal(r.cats, 400, 'in seven different categories, as before');
      assert.ok(r.distinct > 150, 'the pool is still wide: ' + r.distinct);
      assert.ok(r.datedInBank >= 30 && r.datedInBank < r.bank / 4, `the filter leaves out a few (${r.datedInBank} of ${r.bank}), not the bank`);
      assert.deepEqual(r.flagged, [true, false, true, true], 'it catches the 2020 film, a price and the 2020 census; hs-0225, reframed around a lasting fact by C4-10, names no year or price and is let back in');
    },
  },
  // ---------------- S2-14 ----------------
  {
    name: 'S2-14 each question difficulty has its own mix, Adaptive is exactly what the Trail did before, and an old trip is Adaptive',
    node: true,
    async run() {
      const r = inNode(`const Game = await imp('game.js'); const D = await imp('data.js'); const { makeRng } = await imp('util.js');
        const out = { skills: {}, old: null, draws: {} };
        for (const id of Object.keys(Game.QDIFF)) out.skills[id] = [0.05, 0.35, 0.95].map((s) => +Game.questionSkill({ skill: s }, { qdiff: id }).toFixed(3));
        out.old = [0.05, 0.35, 0.95].map((s) => Game.questionSkill({ skill: s }, {}));
        out.junk = Game.questionSkill({ skill: 0.35 }, { qdiff: 'nope' });
        for (const id of Object.keys(Game.QDIFF)) { const rng = makeRng(77); const n = { easy: 0, medium: 0, hard: 0 };
          for (let i = 0; i < 600; i++) n[D.pickQuestion(rng, [], { skill: Game.questionSkill({ skill: 0.35 }, { qdiff: id }) }).difficulty]++; out.draws[id] = n; }
        console.log(JSON.stringify(out));`);
      assert.deepEqual(r.skills.adaptive, [0.05, 0.35, 0.95], 'Adaptive is the hidden skill itself');
      assert.deepEqual(r.old, [0.05, 0.35, 0.95], 'a trip with no setting (saved before) is Adaptive');
      assert.equal(r.junk, 0.35, 'and so is one with a setting nobody knows');
      assert.ok(r.skills.relaxed[2] < 0.5 && r.skills.expert[0] >= 0.5, `Relaxed never rises above half, Expert never starts below it: ${r.skills.relaxed} / ${r.skills.expert}`);
      // 600 seeded draws from a new traveler (skill 0.35): the shares are fixed by the seed, and these windows are wide
      const share = (id, k) => r.draws[id][k] / 600;
      assert.ok(share('relaxed', 'hard') < 0.06 && share('relaxed', 'easy') > 0.5, `Relaxed is mostly easy: ${JSON.stringify(r.draws.relaxed)}`);
      assert.ok(share('adaptive', 'hard') > 0.06 && share('adaptive', 'hard') < 0.25, `Adaptive starts mixed: ${JSON.stringify(r.draws.adaptive)}`);
      assert.ok(share('expert', 'hard') > 0.35 && share('expert', 'easy') < 0.2, `Expert is mostly medium and hard: ${JSON.stringify(r.draws.expert)}`);
    },
  },
  {
    name: 'S2-14 the trip plan offers Relaxed, Adaptive and Expert; the choice reaches the trip, survives a reload, and an old save is Adaptive',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.seed(5);
      await t.game('setState', { settings: { seenCoach: true, passScreen: false, aiSpeed: 'fast', timer: 0 } });
      await setupHeader(t);
      await t.waitForStable(8000);
      const labels = await t.page.evaluate(() => [...document.querySelectorAll('#scene-setup [aria-label="Question difficulty"] [role="radio"]')].map((b) => b.innerText + ':' + b.getAttribute('aria-checked')));
      t.equal(labels.join(' '), 'Relaxed:false Adaptive:true Expert:false', 'three choices, Adaptive chosen');
      const hint = () => t.page.locator('#scene-setup #qdiff-hint').innerText();
      t.expect(/harder as you win/i.test(await hint()), 'and the hint says Adaptive means harder as you win: ' + await hint());
      // arrow keys move inside the group
      await t.page.locator('#scene-setup [data-act="qdiff"][data-arg="adaptive"]').focus();
      await t.page.keyboard.press('ArrowRight');
      t.equal(await t.page.locator('#scene-setup [data-act="qdiff"][data-arg="expert"]').getAttribute('aria-checked'), 'true', 'the right arrow chooses Expert');
      t.expect(/medium and hard/i.test(await hint()), 'the hint follows: ' + await hint());
      await t.shot('S2-14-setup-expert');
      await t.checkLayout({ allowScrollY: true });
      await t.page.locator('#scene-setup [data-act="start-trail"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail, 4000, 'trip started');
      t.equal((await t.state()).trail.qdiff, 'expert', 'the trip is an Expert trip');
      t.equal(await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)).trail.qdiff, KEY), 'expert', 'and the save says so');
      await t.reload();
      await t.game('act', 'ui', 'continue-trail');
      await waitFor(t, (s) => s.scene === 'game' && s.trail, 4000, 'continued trip');
      t.equal((await t.state()).trail.qdiff, 'expert', 'it comes back Expert after a reload');
      // a trip saved before the setting existed has no key at all
      await t.page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); delete d.trail.qdiff; localStorage.setItem(k, JSON.stringify(d)); }, KEY);
      await t.reload();
      await t.game('act', 'ui', 'continue-trail');
      await waitFor(t, (s) => s.scene === 'game' && s.trail, 4000, 'continued old trip');
      t.equal((await t.state()).trail.qdiff, 'adaptive', 'an old trip is Adaptive');
    },
  },
  // ---------------- S3-08 ----------------
  {
    name: 'S3-08 the game says that it adapts: in the trip plan and in How to play, and the card still names each question\'s difficulty',
    viewports: ['desktop'],
    async run(t) {
      await setupHeader(t);
      await t.waitForStable(8000);
      t.expect(/Adaptive: harder as you win/i.test(await t.page.locator('#scene-setup').innerText()), 'the plan says Adaptive is harder as you win');
      await t.game('scene', 'help');
      await t.waitForStable(8000);
      t.expect(/adjusts the questions to how you are doing/i.test(await t.page.locator('#scene-help').innerText()), 'How to play says the Trail adjusts the questions');
      await soloGame(t, { settings: { seenCoach: true } });
      const s = await t.state();
      const cat = s.board.types.indexOf('cat');
      await moveTo(t, (await t.game('act', 'adj', cat))[0], 1, cat);
      await phase(t, 'question');
      await t.waitForStable(8000);
      t.expect(/(Easy|Medium|Hard) · /.test(await t.page.locator('#modal .qmeta').innerText()), 'the question card says which difficulty it is');
    },
  },
  // ---------------- S3-03 ----------------
  {
    name: 'S3-03 when one traveler holds every stamp the Final Lap bell rings once and each other traveler may ride three free Expresses, one a turn',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { target: 4, players: [H1, H2], settings: { seenCoach: true, passScreen: false } });
      const s0 = await t.state();
      const lands = Object.keys(s0.board.landmarks);
      const all = (n) => lands.slice(0, n);
      // Ada holds three of four stamps and stands beside the fourth landmark; Bo has none and is rich enough to pay for nothing
      const last = s0.board.landmarks[lands[3]];
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ stamps: all(3), tickets: 3 }, { stamps: [], tickets: 0 }] } });
      const before = await t.state();
      t.expect(!before.trail.lapBell && !before.trail.players[1].lap, 'no bell before anyone is done');
      await moveTo(t, (await t.game('act', 'adj', last))[0], 1, last);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await t.game('act', 'continue');
      const rung = await waitFor(t, (s) => s.trail.lapBell, 4000, 'the bell');
      t.equal(rung.trail.players[0].stamps.length, 4, 'Ada has all four stamps');
      t.equal(rung.trail.players[1].lap, 3, 'Bo may ride three free Expresses');
      t.expect(!rung.trail.players[0].lap, 'Ada, who rang it, gets none');
      t.expect(rung.trail.log.some((l) => /Stamp earned.*Final Lap bell rings/.test(l)), 'and the line about the answer says so: ' + rung.trail.log[0]);
      await phase(t, 'roll');
      // Bo's turn: the Express button is free, enabled with no tickets, and names the Final Lap
      await waitFor(t, (s) => s.trail.turn === 1, 4000, "Bo's turn");
      const btn = t.page.locator('#panel [data-act="express"]');
      const label = (await btn.innerText()).replace(/\s+/g, ' ');
      t.expect(/free, Final Lap/.test(label), 'the button says it is free: ' + label);
      t.expect(await btn.isEnabled(), 'and can be pressed with no tickets');
      await t.shot('S3-03-final-lap-offer');
      await t.checkLayout({ allowScrollY: true });
      await btn.click();
      await phase(t, 'question');
      const after = await t.state();
      t.equal(after.trail.players[1].tickets, 0, 'it cost nothing');
      t.equal(after.trail.players[1].lap, 2, 'two rides are left');
      await t.game('act', 'answer', 'correct'); await t.game('act', 'continue');
      // Ada again, then Bo: the second ride is free too; and a second traveler finishing does not ring the bell again
      await waitFor(t, (s) => s.trail.turn === 0 && s.trail.phase === 'roll', 4000, "Ada's turn");
      t.equal((await t.state()).trail.players[1].lap, 2, 'the rides keep');
    },
  },
  {
    name: 'S3-03 with the Final Lap, the first traveler to hold every stamp wins about two games in three, not five in six (two computer travelers, 100 seeded games)',
    node: true,
    async run() {
      const sim = (lap) => {
        const r = spawnSync(process.execPath, ['tools/lead-sim.mjs', '100', '2p'], { cwd: REPO, encoding: 'utf8', timeout: 300000, env: { ...process.env, ECON: JSON.stringify({ FINAL_LAP_EXPRESS: lap }) } });
        if (r.status !== 0) throw new Error('lead-sim failed: ' + r.stderr.slice(0, 400));
        return JSON.parse(r.stdout.trim().split('\n').pop());
      };
      const off = sim(0), on = sim(3);
      // the games are fixed by their seeds, so these numbers are the same every run; 100 games say 85 and 66 give or take 4
      assert.ok(off.firstToCollectWins >= 78, `without it the leader wins most games: ${off.firstToCollectWins}`);
      assert.ok(on.firstToCollectWins <= off.firstToCollectWins - 8, `with it the leader's edge falls by at least eight points: ${off.firstToCollectWins} to ${on.firstToCollectWins}`);
      assert.ok(on.firstToCollectWins <= 76, `and is well under the old 85: ${on.firstToCollectWins}`);
    },
  },
  // ---------------- S4-08 ----------------
  {
    name: 'S4-08 Day to dusk: the dusk comes in with the leader\'s stamps, reaches the summit step at the Tower, and Day and Night stay fixed',
    viewports: ['desktop', 'mobile'],
    reducedMotion: true,
    async run(t) {
      const lum = () => t.page.evaluate(() => {
        const c = document.querySelector('#stage canvas'); const k = document.createElement('canvas'); k.width = 160; k.height = 100;
        const g = k.getContext('2d'); g.drawImage(c, 0, 0, 160, 100); const d = g.getImageData(0, 0, 160, 100).data; let s = 0;
        for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        return s / (d.length / 4);
      });
      const dusk = async () => (await t.state()).ui.dusk;
      const settle = async () => { await t.waitIdle(15000); await t.waitFrames(6); };
      // Day: stamps change nothing
      await soloGame(t, { target: 4, settings: { seenCoach: true, theme: 'light' } });
      const lands = Object.keys((await t.state()).board.landmarks);
      await t.game('setState', { trail: { players: [{ stamps: lands.slice(0, 4) }] } });
      await t.waitFrames(6);
      t.equal(await dusk(), 0, 'Day never dims, whatever the stamps');
      // Dusk: from the first frame it is the day board
      await t.game('setState', { settings: { theme: 'dusk' }, trail: { players: [{ stamps: [] }] } });
      await settle();
      t.equal(await dusk(), 0, 'with no stamp the dusk board is the day board');
      const l0 = await lum();
      const seen = [];
      for (let n = 1; n <= 4; n++) {
        await t.game('setState', { trail: { players: [{ stamps: lands.slice(0, n) }] } });
        await waitFor(t, (s) => Math.abs(s.ui.dusk - (n / 4) * 0.55) < 0.001, 2000, `dusk step ${n}`);
        seen.push(await dusk());
      }
      t.expect(seen.every((v, i) => !i || v > seen[i - 1]), 'each stamp brings more dusk: ' + seen.join(', '));
      t.expect(Math.abs(seen[3] - 0.55) < 0.001, 'the last stamp lands at golden hour (0.55): ' + seen[3]);
      await settle();
      const l1 = await lum();
      t.expect(l1 < l0 - 2, `the board really is darker with all the stamps (mean brightness ${l0.toFixed(1)} to ${l1.toFixed(1)})`);
      await t.shot('S4-08-dusk-golden-hour');
      // the Tower: the summit step
      const tower = (await t.state()).board.tower; const s = await t.state();
      const nb = (await t.game('act', 'adj', tower)).find((n) => s.board.types[n] === 'trail');
      await moveTo(t, nb, 1, tower);
      await waitFor(t, (s) => s.ui.dusk > 0.84, 3000, 'summit dusk');
      t.expect(Math.abs((await dusk()) - 0.85) < 0.001, 'at the Tower it is dusk (0.85)');
      await settle();
      const l2 = await lum();
      t.expect(l2 < l1 - 2, `and darker again (${l1.toFixed(1)} to ${l2.toFixed(1)})`);
      await t.shot('S4-08-dusk-summit');
      // Night stays a fixed choice
      await t.game('setState', { settings: { theme: 'dark' } });
      await waitFor(t, (s) => s.ui.dusk === 0 && s.ui.theme === 'dark', 3000, 'night');
      t.equal(await dusk(), 0, 'Night is Night, not a stage of the trip');
    },
  },
  {
    name: 'S4-08 the dusk eases in by itself when motion is allowed, Settings offers it, and it is kept across a reload',
    viewports: ['desktop'],
    async run(t) {
      await soloGame(t, { target: 4, settings: { seenCoach: true, theme: 'dusk' } });
      const lands = Object.keys((await t.state()).board.landmarks);
      await t.game('setState', { trail: { players: [{ stamps: lands.slice(0, 2) }] } });
      const first = await waitFor(t, (s) => s.ui.dusk > 0, 3000, 'dusk begins');
      t.expect(first.ui.dusk < 0.275, 'it eases in, it does not jump to the half-way step: ' + first.ui.dusk);
      await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.275) < 0.001, 8000, 'dusk arrives');
      await t.game('scene', 'settings');
      await t.waitForStable(8000);
      const opts = await t.page.evaluate(() => [...document.querySelectorAll('#scene-settings [aria-label="Theme"] [role="radio"]')].map((b) => b.innerText + ':' + b.getAttribute('aria-checked')));
      t.equal(opts.join(' '), 'System:false Day:false Night:false Day to dusk:true', 'Settings offers four themes, Day to dusk chosen');
      await t.page.locator('#scene-settings [data-arg="theme=light"]').click();
      t.equal((await t.state()).settings.theme, 'light', 'choosing Day by hand still works');
      await t.page.locator('#scene-settings [data-arg="theme=dusk"]').click();
      await t.reload();
      t.equal((await t.state()).settings.theme, 'dusk', 'the choice survives a reload');
    },
  },
  // ---------------- W3-P-N03 ----------------
  {
    name: 'W3-P-N03 duskGoal reserves Summit exposure for a qualified occupant of TOWER and platePalette keeps 4.5:1 contrast across all grades',
    node: true,
    async run() {
      const r = inNode(`const R = await imp('render.js'); const B = await imp('board.js');
        const all4 = Object.keys(B.LANDMARK).slice(0, 4);
        const mk = (players, target = 4) => ({ scene: 'game', mode: 'trail', trail: { target, players } });
        R.setDusk(true);
        const approachNodes = [B.TRAILHEAD, 60, 61, 62, 63, 64, 65, 66, 67, 68];
        const approach = approachNodes.map((node) => R.duskGoal(mk([{ node, stamps: all4 }, { node: 62, stamps: all4 }])));
        const atTower = R.duskGoal(mk([{ node: B.TOWER, stamps: all4 }, { node: 62, stamps: all4 }]));
        const afterMiss = R.duskGoal(mk([{ node: B.TRAILHEAD, stamps: all4 }, { node: 62, stamps: all4 }]));
        const companionFork = R.duskGoal(mk([{ node: B.TRAILHEAD, stamps: all4 }, { node: 68, stamps: all4 }]));
        const mixedUnqualAtTower = R.duskGoal(mk([{ node: 62, stamps: all4 }, { node: B.TOWER, stamps: all4.slice(0, 2) }]));
        const stamps2 = R.duskGoal(mk([{ node: 6, stamps: all4.slice(0, 2) }]));
        R.setDusk(false);
        const fixedOff = R.duskGoal(mk([{ node: B.TOWER, stamps: all4 }]));
        const parse = (s) => s.match(/\\d+/g).slice(0, 3).map(Number);
        const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
        const cr = (a, b) => { const l1 = lum(parse(a)), l2 = lum(parse(b)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
        const grades = [];
        for (let i = 0; i <= 10; i++) {
          const p = R.platePalette(i / 10);
          grades.push({ g: i / 10, stockLo: parse(p.stockLo), stockHi: parse(p.stockHi),
            inkLo: +cr(p.ink, p.stockLo).toFixed(2), inkHi: +cr(p.ink, p.stockHi).toFixed(2),
            subLo: +cr(p.sub, p.stockLo).toFixed(2), subHi: +cr(p.sub, p.stockHi).toFixed(2) });
        }
        console.log(JSON.stringify({ approach, atTower, afterMiss, companionFork, mixedUnqualAtTower, stamps2, fixedOff, duskAOff: R.view.duskA, grades }));`);
      assert.ok(r.approach.every((v) => Math.abs(v - 0.55) < 1e-6), 'every mountain approach stop holds 0.55: ' + r.approach.join(', '));
      assert.ok(Math.abs(r.atTower - 0.85) < 1e-6, 'qualified occupant at TOWER grants 0.85: ' + r.atTower);
      assert.ok(Math.abs(r.afterMiss - 0.55) < 1e-6, 'returning to trailhead with companion on fork returns to 0.55: ' + r.afterMiss);
      assert.ok(Math.abs(r.companionFork - 0.55) < 1e-6, 'qualified companion on Peak Trail 68 never holds 0.85: ' + r.companionFork);
      assert.ok(Math.abs(r.mixedUnqualAtTower - 0.55) < 1e-6, 'unqualified traveler at 69 cannot inherit another seat\'s qualification: ' + r.mixedUnqualAtTower);
      assert.ok(Math.abs(r.stamps2 - 0.275) < 1e-6, 'half stamps yields 0.275: ' + r.stamps2);
      assert.equal(r.fixedOff, 0, 'turning dusk off yields 0');
      assert.equal(r.duskAOff, 0, 'turning dusk off clears duskA');
      for (const g of r.grades) {
        assert.ok(g.inkLo >= 4.5 && g.inkHi >= 4.5, `title ink >= 4.5:1 at grade ${g.g}: ${g.inkLo}/${g.inkHi}`);
        assert.ok(g.subLo >= 4.5 && g.subHi >= 4.5, `subtitle ink >= 4.5:1 at grade ${g.g}: ${g.subLo}/${g.subHi}`);
      }
      assert.ok(r.grades[10].stockHi[0] < r.grades[0].stockHi[0] - 25, `night parchment grades darker than day: ${r.grades[0].stockHi} -> ${r.grades[10].stockHi}`);
    },
  },
  {
    name: 'W3-P-N03 mountain approach holds 0.55 across both trails, only qualified Tower occupancy reaches 0.85, and plates grade with light',
    viewports: ['desktop', 'mobile'],
    reducedMotion: true,
    async run(t) {
      await soloGame(t, { target: 4, players: [H1, H2], settings: { seenCoach: true, passScreen: false, theme: 'dusk' } });
      const s0 = await t.state();
      const lands = Object.keys(s0.board.landmarks);
      const all4 = lands.slice(0, 4);
      const tower = s0.board.tower;
      const dusk = async () => (await t.state()).ui.dusk;
      const settle = async () => { await t.waitIdle(15000); await t.waitFrames(6); };
      // Both travelers qualified; companion waits on the trail fork (62)
      for (const node of [6, 60, 62, 63, 64, 66, 68]) {
        await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node, stamps: all4, tickets: 6 }, { node: 62, stamps: all4, tickets: 6 }] } });
        await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.55) < 0.001, 3000, `approach node ${node}`);
        t.expect(Math.abs((await dusk()) - 0.55) < 0.001, `approach node ${node} stays at 0.55 (got ${await dusk()})`);
      }
      // Enter Tower via Short Cut (64 -> 69) and verify Summit exposure
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 64, stamps: all4, tickets: 6 }, { node: 62, stamps: all4, tickets: 6 }] } });
      await moveTo(t, 64, 1, tower);
      await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.85) < 0.001, 3000, 'qualified Tower exposure 0.85');
      await settle();
      await t.shot('W3-P-N03-tower-summit');
      // Miss at Summit and return to trailhead (6) while qualified companion stays on fork (62)
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await t.game('act', 'continue');
      await t.game('act', 'finishAnim');
      await waitFor(t, (s) => s.trail.players[0].node === 6 && Math.abs(s.ui.dusk - 0.55) < 0.001, 5000, 'post-miss return to 0.55');
      t.equal((await t.state()).trail.players[1].node, 62, 'qualified companion remains on fork 62');
      t.expect(Math.abs((await dusk()) - 0.55) < 0.001, 'companion on fork alone never holds 0.85');
      // Mixed table: player 0 qualified at 62, player 1 unqualified at 69 -> other seat cannot donate qualification
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 62, stamps: all4, tickets: 6 }, { node: tower, stamps: all4.slice(0, 2), tickets: 3 }] } });
      await t.waitFrames(6);
      t.expect(Math.abs((await dusk()) - 0.55) < 0.001, 'unqualified seat at 69 cannot borrow qualification (got ' + await dusk() + ')');
      // Sample Bridge Street scroll parchment across Day, Dusk 0.55, Dusk 0.85, and Night (on desktop Fit view)
      if (t.viewport === 'desktop') {
        if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'zoom');
        const sampleBridge = () => t.page.evaluate(() => {
          const c = document.querySelector('#stage canvas');
          const r = c.getBoundingClientRect();
          const s = Math.min(r.width / 1000, r.height / 850.94) * 0.985;
          // Bridge Street plate is centered at board (848.14, 460.77); sample clean paper just inside its upper-left corner
          const sx = Math.round((848.14 - 36 - 500) * s + r.width / 2) * (c.width / r.width);
          const sy = Math.round((460.77 - 7 - 425.47) * s + r.height / 2) * (c.height / r.height);
          const k = document.createElement('canvas'); k.width = 5; k.height = 5;
          const g = k.getContext('2d'); g.drawImage(c, sx - 2, sy - 2, 5, 5, 0, 0, 5, 5);
          const d = g.getImageData(0, 0, 5, 5).data;
          let rr = 0, gg = 0, bb = 0, n = d.length / 4;
          for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; }
          return [Math.round(rr / n), Math.round(gg / n), Math.round(bb / n)];
        });
        await t.game('setState', { settings: { theme: 'light' }, trail: { phase: 'roll', players: [{ node: tower, stamps: all4 }, { node: 62, stamps: all4 }] } });
        await settle();
        t.equal(await dusk(), 0, 'fixed Day stays at 0 even with qualified occupant at Tower');
        const pDay = await sampleBridge();
        await t.game('setState', { settings: { theme: 'dusk' }, trail: { phase: 'roll', players: [{ node: 62, stamps: all4 }, { node: 6, stamps: all4 }] } });
        await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.55) < 0.001, 3000, 'dusk 0.55');
        await settle();
        const pDusk55 = await sampleBridge();
        await t.game('setState', { settings: { theme: 'dusk' }, trail: { phase: 'roll', players: [{ node: tower, stamps: all4 }, { node: 62, stamps: all4 }] } });
        await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.85) < 0.001, 3000, 'dusk 0.85');
        await settle();
        const pDusk85 = await sampleBridge();
        await t.game('setState', { settings: { theme: 'dark' }, trail: { phase: 'roll', players: [{ node: tower, stamps: all4 }, { node: 62, stamps: all4 }] } });
        await waitFor(t, (s) => s.ui.dusk === 0 && s.ui.theme === 'dark', 3000, 'fixed Night');
        await settle();
        const pNight = await sampleBridge();
        t.expect(pDusk55[0] < pDay[0] - 8, `Bridge plate grades darker at dusk 0.55 (${pDay} -> ${pDusk55})`);
        t.expect(pNight[0] < pDusk55[0] - 5, `Bridge plate grades darker again at Night (${pDusk55} -> ${pNight})`);
        t.expect(pDusk85[0] < pDusk55[0] - 4, `Bridge plate grades darker at Tower 0.85 (${pDusk55} -> ${pDusk85})`);
      } else {
        await t.game('setState', { settings: { theme: 'light' }, trail: { phase: 'roll', players: [{ node: tower, stamps: all4 }, { node: 62, stamps: all4 }] } });
        await t.waitFrames(4);
        t.equal(await dusk(), 0, 'fixed Day stays at 0');
        await t.game('setState', { settings: { theme: 'dark' } });
        await waitFor(t, (s) => s.ui.dusk === 0 && s.ui.theme === 'dark', 3000, 'fixed Night');
        t.equal(await dusk(), 0, 'fixed Night stays at 0');
      }
    },
  },
  {
    name: 'W3-P-N03 full motion eases smoothly between approach (0.55) and Tower (0.85) and back on departure, resetting immediately for fixed themes',
    viewports: ['desktop'],
    async run(t) {
      await soloGame(t, { target: 4, players: [H1, H2], settings: { seenCoach: true, passScreen: false, theme: 'dusk', motion: 'full' } });
      const s0 = await t.state();
      const all4 = Object.keys(s0.board.landmarks).slice(0, 4);
      const tower = s0.board.tower;
      // Qualified traveler on first mountain step (60) with qualified companion on fork (62): eases to 0.55 and stops there
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 60, stamps: all4 }, { node: 62, stamps: all4 }] } });
      await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.55) < 0.002, 8000, 'eased to 0.55 at node 60');
      await t.waitFrames(12);
      const hold60 = (await t.state()).ui.dusk;
      t.expect(Math.abs(hold60 - 0.55) < 0.002, 'holds 0.55 at node 60 without climbing to 0.85: ' + hold60);
      // Occupy Tower (69): eases up smoothly to 0.85
      const buildsBefore = (await t.state()).ui.cacheBuilds;
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: tower, stamps: all4 }, { node: 62, stamps: all4 }] } });
      const midUp = await waitFor(t, (s) => s.ui.dusk > 0.56, 3000, 'tower ease begins');
      t.expect(midUp.ui.dusk < 0.84, 'eases toward 0.85 instead of snapping: ' + midUp.ui.dusk);
      await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.85) < 0.002, 8000, 'eased to 0.85 at Tower');
      const buildsAfter = (await t.state()).ui.cacheBuilds;
      t.expect(buildsAfter > buildsBefore && buildsAfter <= buildsBefore + 5, `cache rebuilt in tenths (${buildsBefore} -> ${buildsAfter})`);
      // Leave Tower back to 6 while companion remains on fork 62: eases back down to 0.55
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 6, stamps: all4 }, { node: 62, stamps: all4 }] } });
      await waitFor(t, (s) => Math.abs(s.ui.dusk - 0.55) < 0.002, 8000, 'eased back to 0.55 after departure');
      // Switching to fixed Night clears dusk immediately even in full motion
      await t.game('setState', { settings: { theme: 'dark' } });
      await t.waitFrames(4);
      t.equal((await t.state()).ui.dusk, 0, 'switching from dusk to fixed Night clears ui.dusk immediately');
    },
  },
];
