// WF-7 Wave 7 Batch W7-B02 regression test for W6-S3-07:
// TRIP_ROUNDS in src/js/game.js matches live econ-sim median rounds within +/-2 rounds (<= 10%)
// across 1, 2, 4, and 6 Medium seats and targets 4, 6, and 8, and Trip Setup renders accurate,
// strictly ordered rounded minute estimates on desktop and mobile while keeping sticky footer (CD-WF6-23).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W7_B02_PROOF_DIR || '';
const node = (name, run) => ({ name, node: true, run });

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 300000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W6-S3-07 trip_rounds_matches_current_sim_medians: 1, 2, 4, and 6 Medium seats across targets 4, 6, and 8 stay within +/-2 rounds (<= 10%)', () => {
    const r = inNode(`
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G, TRIP_ROUNDS, tripMinutes } = Game;

      function runGame(nSeats, target, seed) {
        q = []; now = 0;
        G.rng = makeRng(seed);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.announce = () => {};
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: Array.from({ length: nSeats }, () => ({ kind: 'ai', level: 'medium' })), target });
        let guard = 0;
        while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
          q.sort((a, b) => a.t - b.t || a.id - b.id);
          const next = q.shift(); if (!next) break; now = next.t;
          next.fn();
          if (G.state.trail.round > 400) break;
        }
        return { over: G.state.trail.phase === 'over', rounds: G.state.trail.round };
      }

      const cells = [];
      for (const target of [4, 6, 8]) {
        for (const nSeats of [1, 2, 4, 6]) {
          const rounds = [];
          let stalled = 0;
          for (let i = 0; i < 100; i++) {
            const res = runGame(nSeats, target, 1000 + i);
            if (!res.over) stalled++;
            else rounds.push(res.rounds);
          }
          rounds.sort((a, b) => a - b);
          const median = rounds[Math.floor(rounds.length / 2)];
          const tableVal = TRIP_ROUNDS[target][nSeats - 1];
          cells.push({ target, nSeats, tableVal, median, diff: tableVal - median, pct: +((Math.abs(tableVal - median) / median) * 100).toFixed(2), stalled });
        }
      }

      const default2 = [4, 6, 8].map((t) => tripMinutes([{ kind: 'human' }, { kind: 'ai', level: 'medium' }], t, 'brisk'));
      const easy2 = tripMinutes([{ kind: 'human' }, { kind: 'ai', level: 'easy' }], 6, 'brisk');
      const hard2 = tripMinutes([{ kind: 'human' }, { kind: 'ai', level: 'hard' }], 6, 'brisk');

      console.log(JSON.stringify({ TRIP_ROUNDS, cells, default2, easy2, hard2 }));
    `);

    for (const c of r.cells) {
      assert.equal(c.stalled, 0, `target=${c.target} seats=${c.nSeats} stalled=${c.stalled}`);
      assert.ok(Math.abs(c.diff) <= 2,
        `TRIP_ROUNDS[${c.target}][${c.nSeats - 1}]=${c.tableVal} vs live median ${c.median} (diff=${c.diff}, must be within +/-2 rounds)`);
      assert.ok(c.pct <= 10,
        `TRIP_ROUNDS[${c.target}][${c.nSeats - 1}]=${c.tableVal} vs live median ${c.median} (${c.pct}% > 10%)`);
    }

    // Full 18-cell table monotonicity across seats (1..6) and targets (4 < 6 < 8)
    for (const target of [4, 6, 8]) {
      const row = r.TRIP_ROUNDS[target];
      assert.equal(row.length, 6, `target ${target} has 6 seat entries`);
      for (let i = 0; i < 5; i++) {
        assert.ok(row[i] >= row[i + 1], `target ${target} rounds non-increasing from ${i + 1} to ${i + 2} seats: ${row.join(',')}`);
      }
    }
    for (let i = 0; i < 6; i++) {
      assert.ok(r.TRIP_ROUNDS[4][i] < r.TRIP_ROUNDS[6][i] && r.TRIP_ROUNDS[6][i] < r.TRIP_ROUNDS[8][i],
        `seats=${i + 1} strictly increases across 4/6/8 stamps`);
    }

    assert.ok(r.default2[0] < r.default2[1] && r.default2[1] < r.default2[2], 'tripMinutes strictly increases across targets');
    assert.ok(r.easy2 > r.hard2, 'Easy AI takes longer than Hard AI');
  }),

  {
    name: 'W6-S3-07 live browser: Trip Setup displays accurate calibrated rounded minute estimates across 1, 2, 4, and 6 seats without breaking sticky footer',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await t.game('setState', { settings: { motion: 'reduced', sound: false, seenCoach: true, aiSpeed: 'brisk', textScale: 1 } });
      await t.game('scene', 'setup');
      await waitFor(t, (s) => s.scene === 'setup', 3000, 'setup scene');
      await t.waitForStable(2000);

      const readSetup = async () => t.page.evaluate(() => {
        const btns = [...document.querySelectorAll('#scene-setup [aria-label="Stamps to collect"] .seg-b')];
        const seats = [...document.querySelectorAll('#scene-setup [data-seatkind]')].map((sel) => {
          const v = sel.value;
          return v === 'human' ? { kind: 'human' } : { kind: 'ai', level: v.split(':')[1] };
        });
        const expected = [4, 6, 8].map((n) => Math.max(1, Math.round(window.__game.tripMinutes(seats, n, 'brisk'))));
        const displayed = btns.map((b) => {
          const m = /about (\d+) min/.exec(b.innerText);
          return m ? +m[1] : null;
        });
        const row = document.querySelector('#scene-setup .setup-card > .row');
        const start = document.querySelector('#scene-setup [data-key="start-trail:"]');
        return {
          seatCount: seats.length,
          displayed,
          expected,
          labels: btns.map((b) => b.innerText.replace(/\s+/g, ' ').trim()),
          rowPos: row ? getComputedStyle(row).position : '',
          startRect: start ? start.getBoundingClientRect().toJSON() : null,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          vh: innerHeight,
        };
      });

      // Default 2 seats (Human + AI Medium)
      const two = await readSetup();
      t.equal(two.seatCount, 2, 'default setup starts with 2 seats');
      t.equal(two.displayed, two.expected, `2-seat displayed minutes match calibrated tripMinutes (${two.labels.join(' | ')})`);
      t.expect(two.displayed[0] < two.displayed[1] && two.displayed[1] < two.displayed[2],
        `2-seat Setup minutes strictly increase (${two.displayed.join(' < ')})`);
      t.equal(two.rowPos, 'sticky', 'Setup footer stays position: sticky (CD-WF6-23)');
      t.equal(two.overflowX, false, 'zero horizontal overflow on default Setup');
      t.expect(two.startRect && two.startRect.height >= 44 && two.startRect.bottom <= two.vh + 0.5, 'Start the trip >= 44px and inside viewport');

      if (PROOF_DIR) {
        fs.mkdirSync(PROOF_DIR, { recursive: true });
        await t.page.screenshot({ path: path.join(PROOF_DIR, `w7b02-setup-2p-${t.viewport}.png`) });
      }

      // 1 seat (Solo Human)
      await t.page.locator('#scene-setup [data-act="seat-remove"]').last().click();
      const one = await readSetup();
      t.equal(one.seatCount, 1, 'removed to 1 seat');
      t.equal(one.displayed, one.expected, `1-seat displayed minutes match calibrated tripMinutes (${one.labels.join(' | ')})`);
      t.expect(one.displayed[0] < one.displayed[1] && one.displayed[1] < one.displayed[2],
        `1-seat Setup minutes strictly increase (${one.displayed.join(' < ')})`);

      // 4 seats (Human + 3 AI Medium)
      for (let i = 0; i < 3; i++) await t.page.locator('#scene-setup [data-act="seat-add"]').click();
      const four = await readSetup();
      t.equal(four.seatCount, 4, 'added to 4 seats');
      t.equal(four.displayed, four.expected, `4-seat displayed minutes match calibrated tripMinutes (${four.labels.join(' | ')})`);
      t.expect(four.displayed[0] < four.displayed[1] && four.displayed[1] < four.displayed[2],
        `4-seat Setup minutes strictly increase (${four.displayed.join(' < ')})`);

      // 6 seats (Human + 5 AI Medium)
      for (let i = 0; i < 2; i++) await t.page.locator('#scene-setup [data-act="seat-add"]').click();
      const six = await readSetup();
      t.equal(six.seatCount, 6, 'added to 6 seats');
      t.equal(six.displayed, six.expected, `6-seat displayed minutes match calibrated tripMinutes (${six.labels.join(' | ')})`);
      t.expect(six.displayed[0] < six.displayed[1] && six.displayed[1] < six.displayed[2],
        `6-seat Setup minutes strictly increase (${six.displayed.join(' < ')})`);
      t.expect(six.displayed[1] > two.displayed[1] && six.displayed[2] > two.displayed[2],
        `6 travelers take longer than 2 (${six.displayed.join('/')} vs ${two.displayed.join('/')})`);

      if (PROOF_DIR && t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 320, height: 568 });
        await t.game('scene', 'setup');
        await t.waitForStable(2000);
        const narrow = await readSetup();
        t.equal(narrow.overflowX, false, '320x568 Setup has zero horizontal overflow');
        t.expect(narrow.startRect && narrow.startRect.bottom <= 568.5, '320x568 Start button stays inside viewport');
        await t.page.screenshot({ path: path.join(PROOF_DIR, 'w7b02-setup-320x568-mobile.png') });
      }
    },
  },
];
