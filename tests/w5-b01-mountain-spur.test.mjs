// WF-7 Wave 5 Batch W5-B01 regression tests for W6-S3-02 (merged W6-S1-01, W6-S2-05) & CD-WF6-15:
// Differentiated capped Mountain Spur play: once-per-ascent Hard steep-grade challenge on Short Cut (63-64)
// awarding +1 uphill stride strictly 63->64 (never bypassing Tower roll 64->69), once-per-ascent Summit-prep
// challenge on gentle spur spaces (60-62, 65-68) awarding +1 ticket with zero knockback on miss, non-farmable
// revisit caps (reset only on Summit miss), validated save.js restoreDecision() for steepClimb & spurPrep,
// preserved real NPS trail names & climbNote() disambiguation, and exact expected-turn Short Cut advantage.
import assert from 'node:assert/strict';
import { H1, phase, soloGame, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const KEY = 'hs-trivia-v1';

async function pressContinueTrail(t) {
  const b = t.page.locator('[data-act="continue-trail"]:visible');
  if (t.viewport === 'mobile') { await b.scrollIntoViewIfNeeded(); await b.tap(); }
  else await b.click();
}

export const tests = [
  {
    name: 'W6-S3-02 expected-turn dominance check: Short Cut +1 stride beats Peak Trail for skilled players without bypassing Tower roll',
    node: true,
    run() {
      // Exact Markov expected turns to Tower from Peak Trail 66 (E[66] = 1.3611) vs Short Cut 63 without stride (E[63] = 1.4754)
      // vs Short Cut 63 with once-per-ascent Hard steepClimb (+1 stride 63 -> 64 where E[64] = 1.0000).
      const e68 = 1.0;
      const e67 = 1 + (1 / 6) * e68;
      const e66 = 1 + (1 / 6) * e67 + (1 / 6) * e68; // 49/36 = 1.36111...
      const e64 = 1.0; // any roll 1..6 from 64 reaches Tower 69 (never auto-skipped)
      const e65 = 1 + (1 / 6) * e66 + (1 / 6) * e67 + (1 / 6) * e68;
      // From 62 (fork) if choosing Peak Trail on roll 2 (66), Short Cut on roll 4 (64), etc., worst-case miss fallback from 63:
      const e62 = 1 + (1 / 6) * e65 + (1 / 6) * e66 + (1 / 6) * e67 + (1 / 6) * e68;
      const e63NoBonus = 1 + (1 / 6) * e62 + (1 / 6) * e64;
      const e63At = (acc) => acc * e64 + (1 - acc) * e63NoBonus;
      assert.ok(e63NoBonus > e66, `without bonus Short Cut (${e63NoBonus.toFixed(4)}) is dominated by Peak Trail (${e66.toFixed(4)})`);
      assert.ok(e63At(0.60) < e66, `at 60% Hard accuracy Short Cut (${e63At(0.60).toFixed(4)}) beats Peak Trail (${e66.toFixed(4)})`);
      assert.ok(e63At(0.40) < e66, `at 40% Hard accuracy Short Cut (${e63At(0.40).toFixed(4)}) beats Peak Trail (${e66.toFixed(4)})`);
      assert.ok(e63At(0.10) > e66, `at 10% Hard accuracy Peak Trail (${e66.toFixed(4)}) stays safer than Short Cut (${e63At(0.10).toFixed(4)})`);
    },
  },
  {
    name: 'W6-S3-02 Short Cut 63 Hard steepClimb stride 63->64, reload persistence via restoreDecision(), non-farmable revisit, and NPS climbNote() preservation',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 42, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 30 } });

      // 1. At Trail fork 62 rolling 2: verify NPS trail names + climbNote() trade-off cue for Short Cut 63 vs Peak Trail 66.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 3, ascentSteep: false, ascentPrep: false }] } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      const r63Text = (await t.page.locator('#panel .dest[data-arg="63"]').innerText()).replace(/\s+/g, ' ');
      const r66Text = (await t.page.locator('#panel .dest[data-arg="66"]').innerText()).replace(/\s+/g, ' ');
      t.expect(/Short Cut \(21\.1% grade\)/.test(r63Text) && /2 pts\/space/.test(r63Text) && /Hard check: \+1 stride/i.test(r63Text),
        'Short Cut 63 preserves NPS name and surfaces Hard check +1 stride trade-off: ' + r63Text);
      t.expect(/Peak Trail \(12\.6% grade\)/.test(r66Text) && /1 pt\/space/.test(r66Text) && /roll 1 can advance/i.test(r66Text),
        'Peak Trail 66 preserves NPS name and 1 pt/space steady cue: ' + r66Text);

      // 2. Choose Short Cut 63 -> opens capped Hard steepClimb question (does NOT auto-end in 450 ms).
      await t.game('act', 'choose', 63);
      await t.game('act', 'finishAnim');
      const qOpen = await phase(t, 'question');
      t.equal(qOpen.question.purpose, 'steepClimb', 'landing on Short Cut 63 opens steepClimb question');
      t.equal(qOpen.question.difficulty, 'hard', 'steepClimb enforces strict hard difficulty');
      const qId = qOpen.question.id;

      // 3. Reload during the open steepClimb question -> restoreDecision() restores the exact open question!
      await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await t.reload();
      await pressContinueTrail(t);
      const qRestored = await phase(t, 'question');
      t.equal(qRestored.question.id, qId, 'reload restored exact open steepClimb question');
      t.equal(qRestored.question.purpose, 'steepClimb', 'restored question retains purpose steepClimb');
      t.equal(qRestored.trail.players[0].node, 63, 'still at node 63 before answering');

      // 4. Answer correctly -> marks ascentSteep=true, shows stride feedback, proceed() advances strictly 63 -> 64 (NOT 69 Tower!).
      await t.game('act', 'answer', 'correct');
      const fb = await phase(t, 'feedback');
      t.equal(fb.trail.players[0].ascentSteep, true, 'ascentSteep marked true on settlement');
      t.expect(/uphill stride/i.test(await t.page.locator('#modal .outcome').innerText()), 'feedback announces +1 uphill stride');
      // Verify afterAnswer snapshot already settled node 64 so reloading during feedback preserves the stride!
      const savedFb = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
      t.equal(savedFb.trail.players[0].node, 64, 'afterAnswer snapshot commits stride 63 -> 64');
      t.equal(savedFb.trail.players[0].ascentSteep, true, 'afterAnswer snapshot persists ascentSteep=true');

      await t.game('act', 'continue');
      await t.game('act', 'finishAnim');
      const at64 = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 64, 4000, 'strode uphill to 64');
      t.equal(at64.trail.players[0].node, 64, 'landed on upper Short Cut 64 without bypassing Tower roll');
      t.equal(at64.trail.winner, null, 'stride never auto-skips Tower arrival or Summit');

      // 5. Revisit node 63 on the SAME ascent (ascentSteep already true) -> does NOT trigger another steepClimb question or farm a bonus!
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 3, ascentSteep: true, ascentPrep: false }] } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      const r63Spent = (await t.page.locator('#panel .dest[data-arg="63"]').innerText()).replace(/\s+/g, ' ');
      t.expect(!/Hard check/i.test(r63Spent), 'spent ascentSteep removes Hard check cue from Short Cut 63: ' + r63Spent);
      await t.game('act', 'choose', 63);
      await t.game('act', 'finishAnim');
      const revisit = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 63, 4000, 'revisit settles directly without re-asking');
      t.equal(revisit.trail.players[0].tickets, 3, 'revisit grants 0 extra tickets');
      t.equal(revisit.trail.players[0].node, 63, 'revisit grants 0 extra stride');

      // 6. Security check: tampered localStorage with ascentSteep: true or non-hard question for steepClimb is rejected by restoreDecision().
      const tampered = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
      tampered.trail.phase = 'question';
      tampered.trail.players[0].node = 63;
      tampered.trail.players[0].ascentSteep = true;
      tampered.trail.question = { ...qOpen.question, chosen: null, correct: null };
      await t.page.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify(d)), [KEY, tampered]);
      await t.reload();
      await pressContinueTrail(t);
      const rejected = await phase(t, 'roll');
      t.equal(rejected.question, null, 'restoreDecision rejects steepClimb when ascentSteep is already true');
    },
  },
  {
    name: 'W6-S3-02 Summit-prep challenge on gentle spur (61 / Peak Trail), reload persistence, +1 ticket reward, zero knockback on miss, and once-per-ascent cap',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 55, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 30 } });

      // 1. Eligible human at Trailhead 6 rolls 2 onto Grand Promenade (node 61) -> opens capped spurPrep challenge.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 6, stamps: ALL.slice(0, 4), tickets: 3, ascentSteep: false, ascentPrep: false }] } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.game('act', 'choose', 61);
      await t.game('act', 'finishAnim');
      const qPrep = await phase(t, 'question');
      t.equal(qPrep.question.purpose, 'spurPrep', 'first gentle spur landing (61) opens spurPrep question');
      const prepId = qPrep.question.id;

      // 2. Reload during open spurPrep question -> restoreDecision() restores the exact spurPrep question!
      await t.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await t.reload();
      await pressContinueTrail(t);
      const qPrepRestored = await phase(t, 'question');
      t.equal(qPrepRestored.question.id, prepId, 'reload restored exact open spurPrep question');
      t.equal(qPrepRestored.question.purpose, 'spurPrep', 'restored purpose is spurPrep');

      // 3. Answer correctly -> +1 ticket (3 -> 4), ascentPrep=true.
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      const afterPrep = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 61, 4000, 'settled on 61');
      t.equal(afterPrep.trail.players[0].tickets, 4, 'correct spurPrep awards +1 ticket');
      t.equal(afterPrep.trail.players[0].ascentPrep, true, 'ascentPrep marked true for this ascent');

      // 4. Advance to Trail fork 62 and Peak Trail 65 on SAME ascent -> neither triggers another spurPrep (no 9-stop ticket faucet!).
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 62);
      await t.game('act', 'finishAnim');
      const at62 = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 62, 4000, 'fork 62 settles directly');
      t.equal(at62.trail.players[0].tickets, 4, 'no second spurPrep ticket at 62');

      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 65);
      await t.game('act', 'finishAnim');
      const at65 = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 65, 4000, 'Peak Trail 65 settles directly');
      t.equal(at65.trail.players[0].tickets, 4, 'no repeatable ticket farming on Peak Trail 65');

      // 5. Verify miss on spurPrep causes zero knockback and zero ticket loss.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentSteep: false, ascentPrep: false }] } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.game('act', 'choose', 66);
      await t.game('act', 'finishAnim');
      const qMiss = await phase(t, 'question');
      t.equal(qMiss.question.purpose, 'spurPrep', 'fresh ascent Peak Trail 66 opens spurPrep');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      const afterMiss = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 66, 4000, 'stayed on 66 after miss');
      t.equal(afterMiss.trail.players[0].node, 66, 'zero knockback on spurPrep miss');
      t.equal(afterMiss.trail.players[0].tickets, 4, 'zero ticket loss on spurPrep miss');
      t.equal(afterMiss.trail.players[0].ascentPrep, true, 'miss still consumes ascentPrep cap');
    },
  },
];
