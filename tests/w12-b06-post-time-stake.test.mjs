// WF-7 Wave 12 Batch W12-B06 (W6-P-N01 / post_time_pays_checks_stake_not_doubled_payout):
// 'Post Time Pays' checks the pledged wager stake (w >= 3), not the doubled Hard payout (wn >= 3),
// while preserving backward compatibility for callers passing only `won`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRng } from '../src/js/util.js';
import { applyIntent, freshRecord } from '../src/js/record.js';
import { H1, soloGame, moveTo, phase } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const KEY = 'hs-trivia-v1';
const saved = (t) => t.page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);

export const tests = [
  {
    name: 'W6-P-N01 node: Game.answer() emits wager + won and applyIntent() gates post-time on stake >= 3 (2-ticket Hard pays +4 without unlock; 3-ticket Easy unlocks)',
    node: true,
    async run() {
      // 1. Direct applyIntent() checks (new wager+won payload and legacy won-only compatibility)
      const d = freshRecord();
      assert.deepEqual(applyIntent(d, { kind: 'event', ev: 'wager', wager: 2, won: 4, today: '2026-12-31' }).earned, [],
        '2-ticket Hard wager paying 4 must not unlock post-time');
      assert.equal(d.ach['post-time'], undefined);
      assert.deepEqual(applyIntent(d, { kind: 'event', ev: 'wager', wager: 0, won: 1, today: '2026-12-31' }).earned, [],
        'House purse (0 wager) must not unlock post-time');
      assert.deepEqual(applyIntent(d, { kind: 'event', ev: 'wager', wager: 3, won: 3, today: '2026-12-31' }).earned, ['post-time'],
        '3-ticket stake unlocks post-time');
      assert.equal(d.ach['post-time'], '2026-12-31');

      const legacy = freshRecord();
      assert.deepEqual(applyIntent(legacy, { kind: 'event', ev: 'wager', won: 2, today: '2026-12-31' }).earned, []);
      assert.deepEqual(applyIntent(legacy, { kind: 'event', ev: 'wager', won: 3, today: '2026-12-31' }).earned, ['post-time']);

      // 2. End-to-end Game.answer() -> captured record events -> applyIntent()
      const globals = {
        window: {},
        QUESTIONS: JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')),
        TIMELINE: JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'timeline-lite.json'), 'utf8')),
      };
      const prev = Object.fromEntries(Object.keys(globals).map((k) => [k, globalThis[k]]));
      Object.assign(globalThis, globals);
      try {
        const game = await import('../src/js/game.js');
        const { G } = game;
        const captured = [];
        const prevSave = G.hooks.save;
        G.hooks.save = (opts) => { if (opts?.events) captured.push(...opts.events); return { ok: true }; };
        try {
          const runWager = (tickets, wager, difficulty) => {
            captured.length = 0;
            G.rng = makeRng(297);
            G.state = { scene: 'game', settings: { timer: 0 }, asked: [] };
            game.newTrail({ players: [{ kind: 'human' }] });
            Object.assign(game.cur(), { tickets, node: 23 });
            Object.assign(G.state.trail, { phase: 'wager', pending: { kind: 'wager' } });
            game.setWager(wager);
            G.state.question.difficulty = difficulty;
            game.answer('correct');
            return { tickets: game.cur().tickets, events: captured.filter((e) => e.ev === 'wager') };
          };

          const rec = freshRecord();
          const hard2 = runWager(5, 2, 'hard');
          assert.equal(hard2.tickets, 9, '2-ticket Hard wager pays +4 (5 -> 9)');
          assert.equal(hard2.events.length, 1, 'emits one wager event');
          assert.equal(hard2.events[0].wager, 2, 'event carries pledged stake wager=2');
          assert.equal(hard2.events[0].won, 4, 'event carries payout won=4');
          const r1 = applyIntent(rec, { ...hard2.events[0], today: '2026-12-31' });
          assert.deepEqual(r1.earned, [], '2-ticket Hard win must not unlock post-time');
          assert.equal(rec.ach['post-time'], undefined);

          const easy3 = runWager(5, 3, 'easy');
          assert.equal(easy3.tickets, 8, '3-ticket Easy wager pays +3 (5 -> 8)');
          assert.equal(easy3.events.length, 1, 'emits one wager event');
          assert.equal(easy3.events[0].wager, 3, 'event carries pledged stake wager=3');
          assert.equal(easy3.events[0].won, 3, 'event carries payout won=3');
          const r2 = applyIntent(rec, { ...easy3.events[0], today: '2026-12-31' });
          assert.deepEqual(r2.earned, ['post-time'], '3-ticket Easy win unlocks post-time');
          assert.equal(rec.ach['post-time'], '2026-12-31');
        } finally {
          G.hooks.save = prevSave;
        }
      } finally {
        for (const [k, v] of Object.entries(prev)) {
          if (v === undefined) delete globalThis[k];
          else globalThis[k] = v;
        }
      }
    },
  },
  {
    name: 'W6-P-N01 browser: 2-ticket Hard Post Time pays +4 without unlocking post-time; 3-ticket Easy/Medium unlocks post-time and shows Post Time Pays toast',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false } });
      await t.game('setState', { trail: { players: [{ tickets: 5 }] } });

      // Turn 1: Land on Oaklawn Post Time (node 23), wager 2 on a Hard question, win +4 without unlocking 'post-time'
      await moveTo(t, 22, 1, 23);
      await phase(t, 'wager');
      await t.page.locator('[data-act="wager"][data-arg="2"]').click();
      const q1 = (await phase(t, 'question')).question;
      t.equal(q1.wager, 2, 'wagered 2 tickets');
      await t.game('setState', { question: { ...q1, difficulty: 'hard' } });
      await t.game('act', 'answer', 'correct');
      const fb1 = await phase(t, 'feedback');
      t.equal(fb1.trail.players[0].tickets, 9, '2-ticket Hard win pays +4 (5 -> 9)');
      const sv1 = await saved(t);
      t.equal(sv1.ach['post-time'], undefined, '2-ticket Hard win does NOT save ach["post-time"]');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // Turn 2: Land on Oaklawn Post Time (node 23) again, wager 3 on an Easy question, win +3 and unlock 'post-time' + toast
      await moveTo(t, 22, 1, 23);
      await phase(t, 'wager');
      await t.page.locator('[data-act="wager"][data-arg="3"]').click();
      const q2 = (await phase(t, 'question')).question;
      t.equal(q2.wager, 3, 'wagered 3 tickets');
      await t.game('setState', { question: { ...q2, difficulty: 'easy' } });
      await t.game('act', 'answer', 'correct');
      const fb2 = await phase(t, 'feedback');
      t.equal(fb2.trail.players[0].tickets, 12, '3-ticket Easy win pays +3 (9 -> 12)');
      const sv2 = await saved(t);
      t.expect(typeof sv2.ach['post-time'] === 'string' && sv2.ach['post-time'].length === 10, '3-ticket Easy win saves ach["post-time"]');
      await t.page.waitForFunction(() => {
        const el = document.querySelector('#toast');
        return !!el && el.classList.contains('on') && /Post Time Pays/.test(el.innerText);
      }, null, { timeout: 8000 });
      const toastText = await t.page.locator('#toast').innerText();
      t.expect(toastText.includes('Post Time Pays'), 'Post Time Pays toast shown: ' + toastText.replace(/\s+/g, ' '));
    },
  },
];
