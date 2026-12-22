// WF-7 Wave 2 Batch W2-B05 regression tests for W1-S2-10 (merged W1-S1-06, W1-S4-09, W2-S4-10, W2-S1-17, W2-S2-10, W2-S3-11):
// Mountain fork forecast (62 -> 63 vs 66), Peak Trail direction & remaining weighted movement without color (66/67),
// plain mountain landing progress announcements without extra tickets or forced pauses, Summit risk & miss recovery,
// and static 6->60 mountain gate emblem.
import fs from 'node:fs';
import path from 'node:path';
import { H1, H2, phase, soloGame, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const PROOF_DIR = process.env.W2_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function destRows(t) {
  return t.page.evaluate(() => [...document.querySelectorAll('#panel .dest')].map((b) => ({
    id: +b.dataset.arg,
    num: b.querySelector('.num')?.textContent?.trim() || '',
    name: b.querySelector('.dname')?.textContent?.trim() || '',
    note: b.querySelector('.climb-note')?.textContent?.trim() || '',
    full: b.innerText.replace(/\s+/g, ' ').trim(),
    selected: b.classList.contains('sel'),
  })));
}

export const tests = [
  {
    name: 'W1-S2-10 fork-forecast & w2s1/w2s2/w2s3/w2s4: fork 62 roll 2 distinguishes 63 vs 66, and roll 1 at 63/66/67 distinguishes direction & remaining movement',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 21, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });

      // 1. Unqualified traveler at trailhead 6 cannot enter spur 60 and gate emblem is locked.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 6, stamps: ALL.slice(0, 3), tickets: 5 }] } });
      await t.waitForStable(6000);
      const lockedGeo = await t.game('act', 'geo');
      t.expect(lockedGeo.trailGate && lockedGeo.trailGate.open === false, '6->60 threshold emblem is locked before 4 stamps');
      await t.game('act', 'roll', 1);
      const sLocked = await phase(t, 'choose');
      t.expect(!sLocked.trail.dests.includes(60), 'unqualified traveler at 6 cannot enter 60');

      // 2. Qualified at Trail fork 62 rolling 2 (with reroll available): compare 60, 63, 66 before committing.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 5 }] } });
      await t.waitForStable(6000);
      const openGeo = await t.game('act', 'geo');
      t.expect(openGeo.trailGate && openGeo.trailGate.open === true, '6->60 threshold emblem is open once qualified');
      await t.game('act', 'roll', 2);
      const s62 = await phase(t, 'choose');
      t.equal(s62.trail.dests.slice().sort((a, b) => a - b), [60, 63, 66], 'fork 62 roll 2 offers 60, 63, 66');
      const rows62 = await destRows(t);
      const r60 = rows62.find((r) => r.id === 60);
      const r63 = rows62.find((r) => r.id === 63);
      const r66 = rows62.find((r) => r.id === 66);
      t.expect(/Return/i.test(r60.note) && /7 movement points/.test(r60.note), '60 shows Return + 7 movement points: ' + r60.full);
      t.expect(/Uphill/i.test(r63.note) && /3 movement points/.test(r63.note) && /2 pts\/space/.test(r63.note) && /roll 1 returns/i.test(r63.note),
        '63 shows Uphill + 3 left + 2 pts/space + roll 1 returns: ' + r63.full);
      t.expect(/Uphill/i.test(r66.note) && /3 movement points/.test(r66.note) && /1 pt\/space/.test(r66.note) && /roll 1 can advance/i.test(r66.note),
        '66 shows Uphill + 3 left + 1 pt/space + roll 1 can advance: ' + r66.full);
      t.expect(r63.full !== r66.full, 'accessible button labels for 63 and 66 differ before committing');
      await maybeShot(t, 'w2b05-fork62-roll2');

      // 3. Choose 63 via UI (keyboard/click) -> W6-S3-02 opens capped Hard steepClimb check; missing stays put on 63 with 0 extra tickets, then roll 1 forces retreat to 62 only.
      const tixBefore = (await t.state()).trail.players[0].tickets;
      const btn63 = t.page.locator('#panel .dest[data-arg="63"]');
      if (t.viewport === 'mobile') await btn63.tap();
      else { await waitFor(t, (x) => x.ui.keyGuard === 0, 2000, 'keyGuard clear'); await btn63.focus(); await t.page.keyboard.press('Enter'); }
      const q63 = await phase(t, 'question');
      t.equal(q63.question.purpose, 'steepClimb', 'first landing on Short Cut 63 opens steepClimb question');
      t.equal(q63.question.difficulty, 'hard', 'steepClimb question is hard');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 63, 4000, 'settled on 63');
      const after63 = await t.state();
      t.equal(after63.trail.players[0].tickets, tixBefore, 'no farmable bonus on Short Cut miss');
      t.equal(after63.trail.players[0].ascentSteep, true, 'steepClimb cap marked spent for this ascent');

      await t.game('act', 'roll', 1);
      const s63r1 = await phase(t, 'choose');
      t.equal(s63r1.trail.dests, [62], 'roll 1 from 63 returns to 62 only');
      const rows63 = await destRows(t);
      t.expect(/Return/i.test(rows63[0].note) && /5 movement points/.test(rows63[0].note), '63->62 shows Return + 5 movement points: ' + rows63[0].full);

      // 4. Separate trial: choose 66 from fork 62 on roll 2 -> opens capped once-per-ascent spurPrep check, then 67 settles directly without re-asking.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 5, ascentPrep: false, ascentSteep: false }] } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      const btn66 = t.page.locator('#panel .dest[data-arg="66"]');
      if (t.viewport === 'mobile') await btn66.tap(); else await btn66.click();
      const q66 = await phase(t, 'question');
      t.equal(q66.question.purpose, 'spurPrep', 'first landing on Peak Trail 66 opens capped spurPrep check');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 66, 4000, 'settled on 66');
      const after66 = await t.state();
      t.equal(after66.trail.players[0].tickets, 5, 'zero knockback and no bonus on spurPrep miss');
      t.equal(after66.trail.players[0].ascentPrep, true, 'spurPrep cap marked spent for this ascent');

      await t.game('act', 'roll', 1);
      const s66r1 = await phase(t, 'choose');
      t.equal(s66r1.trail.dests.slice().sort((a, b) => a - b), [65, 67], 'roll 1 from 66 offers 65 and 67');
      const rows66 = await destRows(t);
      const r65 = rows66.find((r) => r.id === 65);
      const r67 = rows66.find((r) => r.id === 67);
      t.expect(/Return/i.test(r65.note) && /4 movement points/.test(r65.note), '65 from 66 shows Return + 4 movement points: ' + r65.full);
      t.expect(/Uphill/i.test(r67.note) && /2 movement points/.test(r67.note), '67 from 66 shows Uphill + 2 movement points: ' + r67.full);
      t.expect(r65.name === r67.name && r65.full !== r67.full, 'repeated Peak Trail names distinguished without color');
      await maybeShot(t, 'w2b05-peak66-roll1');

      // 5. Advance to 67 (ascentPrep already spent -> quick climb step without second question) and roll 1 -> 66 (Return, 3 left) and 68 (Uphill, 1 left).
      const btn67 = t.page.locator('#panel .dest[data-arg="67"]');
      if (t.viewport === 'mobile') await btn67.tap(); else await btn67.click();
      await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 67, 4000, 'settled on 67');
      await t.game('act', 'roll', 1);
      const s67r1 = await phase(t, 'choose');
      t.equal(s67r1.trail.dests.slice().sort((a, b) => a - b), [66, 68], 'roll 1 from 67 offers 66 and 68');
      const rows67 = await destRows(t);
      const r66Back = rows67.find((r) => r.id === 66);
      const r68Up = rows67.find((r) => r.id === 68);
      t.expect(/Return/i.test(r66Back.note) && /3 movement points/.test(r66Back.note), '66 from 67 shows Return + 3 movement points: ' + r66Back.full);
      t.expect(/Uphill/i.test(r68Up.note) && /1 movement point/.test(r68Up.note), '68 from 67 shows Uphill + 1 movement point: ' + r68Up.full);

      // 6. Excess movement from 68 (roll 3) absorbs at Tower 69 and explains overshoot without auto-winning.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL.slice(0, 4), tickets: 5 }] } });
      await t.game('act', 'roll', 3);
      const s68r3 = await phase(t, 'choose');
      t.expect(s68r3.trail.dests.includes(69), 'roll 3 from 68 reaches Tower 69');
      const r69 = (await destRows(t)).find((r) => r.id === 69);
      t.expect(/Summit/i.test(r69.note) && /extra movement stops here/i.test(r69.note), 'Tower row explains overshoot absorption: ' + r69.full);
    },
  },

  {
    name: 'W1-S2-10 s4-climb-retry & w2s4-summit-risk: Summit miss at 0 and 6 tickets, Final Lap preserved, retry via fork 62 to 65 with rotation',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 31, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });

      // First test solo Summit miss with 0 tickets: risk explicit on vane, no ticket lost, returns to 6 with 8 movement points.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL.slice(0, 4), tickets: 0 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 69);
      await t.game('act', 'finishAnim');
      await phase(t, 'summit');
      const vaneText = await t.page.locator('.summit').innerText();
      t.expect(/Grand Promenade trailhead/i.test(vaneText) && /8 movement points/i.test(vaneText) && !/\(6\)/.test(vaneText) && /up to one ticket/i.test(vaneText) && /keep your stamps/i.test(vaneText), 'vane discloses reset & cost: ' + vaneText);
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      t.expect(/No ticket lost/i.test(await t.page.locator('#modal .outcome').innerText()), '0-ticket miss reports No ticket lost');
      await t.game('act', 'continue');
      await t.game('act', 'finishAnim');
      const ret0 = await phase(t, 'roll');
      t.equal([ret0.trail.players[0].node, ret0.trail.players[0].tickets, ret0.trail.players[0].stamps.length], [6, 0, 4], '0-ticket return to 6 keeps 4 stamps & 0 tickets');
      t.expect(/8 movement points/i.test(ret0.trail.log[0]), 'post-miss return log announces 8 movement points: ' + ret0.trail.log[0]);

      // Now test solo Summit miss with 6 tickets -> 5 tickets, 4 stamps, return to 6, roll 3 -> 62 -> roll 1 -> 65 vs 61.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL.slice(0, 4), tickets: 6 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 69);
      await t.game('act', 'finishAnim');
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      t.expect(/−1 ticket/i.test(await t.page.locator('#modal .outcome').innerText()), '6-ticket miss reports −1 ticket');
      await t.game('act', 'continue');
      await t.game('act', 'finishAnim');
      const ret6 = await phase(t, 'roll');
      t.equal([ret6.trail.players[0].node, ret6.trail.players[0].tickets, ret6.trail.players[0].stamps.length], [6, 5, 4], '6-ticket miss leaves 5 tickets & 4 stamps at 6');
      t.expect(/8 movement points/i.test(await t.page.locator('#panel .objective').innerText()), 'objective reads 8 movement points at trailhead');
      await maybeShot(t, 'w2b05-summit-return6');

      // Rotate on mobile during recovery retry to ensure state & announcements survive rotation.
      if (t.viewport === 'mobile') {
        await t.page.setViewportSize({ width: 844, height: 390 });
        await t.waitForStable(4000);
        await t.page.setViewportSize({ width: 390, height: 844 });
        await t.waitForStable(4000);
      }

      // Roll 3 from trailhead 6 -> choose fork 62 -> Summit miss reset ascentPrep so fork 62 opens capped spurPrep -> roll 1 -> 65 settles directly.
      await t.game('act', 'roll', 3);
      await phase(t, 'choose');
      const r62 = (await destRows(t)).find((r) => r.id === 62);
      t.expect(r62 && /5 movement points/.test(r62.note), 'fork 62 shows 5 movement points from trailhead: ' + r62?.full);
      await t.game('act', 'choose', 62);
      const q62 = await phase(t, 'question');
      t.equal(q62.question.purpose, 'spurPrep', 'Summit miss reset ascentPrep so fork 62 opens capped spurPrep check');
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 62, 4000, 'landed at 62');
      t.equal((await t.state()).trail.players[0].tickets, 5, 'still 5 tickets after fork spurPrep miss');

      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const rowsFork1 = await destRows(t);
      const r65 = rowsFork1.find((r) => r.id === 65);
      const r61 = rowsFork1.find((r) => r.id === 61);
      t.expect(/Uphill/i.test(r65.note) && /4 movement points/.test(r65.note), '65 leaves 4 movement points: ' + r65.full);
      t.expect(/Return/i.test(r61.note) && /6 movement points/.test(r61.note), '61 leaves 6 movement points: ' + r61.full);
      await t.game('act', 'choose', 65);
      await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 65, 4000, 'landed at 65');
      const s65 = await t.state();
      t.equal([s65.trail.players[0].tickets, s65.trail.winner], [5, null], 'no extra ticket or automatic win on 65 (ascentPrep already spent)');
      t.expect(/4 movement points/i.test(s65.trail.log[0]), '65 landing announces 4 movement points: ' + s65.trail.log[0]);

      // Multiplayer Final Lap regression guard: first qualifier grants unqualified rival 3 free Express rides.
      await soloGame(t, { seed: 41, target: 4, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { turn: 0, phase: 'roll', players: [{ node: 4, stamps: ALL.slice(1, 4), tickets: 3 }, { node: 0, stamps: [], tickets: 0 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 5); // Quapaw Baths (Places & Landmarks)
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      const lapState = await phase(t, 'feedback');
      t.equal(lapState.trail.lapBell, true, 'Final Lap bell rings on first qualifier');
      t.equal(lapState.trail.players[1].lap, 3, 'unqualified rival receives 3 free Express rides');
    },
  },
];
