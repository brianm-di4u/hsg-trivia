// WF-7 Wave 7 Batch W7-B01 regression test for W6-S3-03:
// Eligible travelers see the Summit-prep (+1 ticket) telegraph on all reachable non-steep Mountain Spur
// rows (Grand Promenade 60-61, Trail fork 62, Peak Trail 65-68) while ascentPrep === false, never on
// steep Short Cut rows (63-64), the cue disappears once ascentPrep === true, and Help copy matches the rule.
import fs from 'node:fs';
import path from 'node:path';
import { H1, phase, soloGame, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const PROOF_DIR = process.env.W7_B01_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function destRows(t) {
  return t.page.evaluate(() => [...document.querySelectorAll('#panel .dest')].map((b) => ({
    id: +b.dataset.arg,
    note: b.querySelector('.climb-note')?.textContent?.trim() || '',
    full: b.innerText.replace(/\s+/g, ' ').trim(),
  })));
}

export const tests = [
  {
    name: 'W6-S3-03 spur_prep_telegraphed_before_landing: non-steep spur rows telegraph Summit prep before ascentPrep is spent, clear after, and Help copy matches',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { seed: 61, target: 4, players: [H1], settings: { motion: 'reduced', sound: false, seenCoach: true, timer: 0 } });

      // 1. At Trailhead (6) with ascentPrep = false: rolls 1, 2, 3 reach 60, 61, 62 — all must telegraph Summit prep.
      for (const [rollVal, wantId] of [[1, 60], [2, 61], [3, 62]]) {
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 6, stamps: ALL.slice(0, 4), tickets: 4, ascentSteep: false, ascentPrep: false }] } });
        await t.game('act', 'roll', rollVal);
        await phase(t, 'choose');
        const rows = await destRows(t);
        const row = rows.find((r) => r.id === wantId);
        t.expect(!!row, `roll ${rollVal} from trailhead 6 offers spur node ${wantId}`);
        t.expect(/Summit prep:\s*\+1 ticket/i.test(row.note), `node ${wantId} telegraphs Summit prep while ascentPrep=false: ${row.note}`);
        if (wantId === 62) {
          t.expect(/Short Cut 2\/space, Peak 1\/space/i.test(row.note), `fork 62 keeps branch-cost forecast: ${row.note}`);
          await maybeShot(t, 'w7b01-spur-prep-fork');
        }
      }

      // 2. At Trail fork (62) with ascentPrep = false: Peak Trail 65-68 telegraph Summit prep, Short Cut 63-64 do NOT.
      for (const [rollVal, prepIds, steepIds] of [[1, [61, 65], []], [2, [60, 66], [63]], [3, [67], []], [4, [68], [64]]]) {
        await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentSteep: false, ascentPrep: false }] } });
        await t.game('act', 'roll', rollVal);
        await phase(t, 'choose');
        const rows = await destRows(t);
        for (const id of prepIds) {
          const r = rows.find((x) => x.id === id);
          t.expect(r && /Summit prep:\s*\+1 ticket/i.test(r.note), `fork roll ${rollVal} non-steep node ${id} telegraphs Summit prep: ${r?.note}`);
        }
        for (const id of steepIds) {
          const r = rows.find((x) => x.id === id);
          t.expect(r && !/Summit prep/i.test(r.note) && /Hard check/i.test(r.note), `fork roll ${rollVal} steep node ${id} shows Hard check and no Summit prep: ${r?.note}`);
        }
      }

      // 3. Choose Grand Promenade 61 from trailhead -> answer spurPrep -> ascentPrep becomes true -> cue disappears on 60, 61, 62, 65, 66.
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 6, stamps: ALL.slice(0, 4), tickets: 4, ascentSteep: false, ascentPrep: false }] } });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.game('act', 'choose', 61);
      await t.game('act', 'finishAnim');
      const qPrep = await phase(t, 'question');
      t.equal(qPrep.question.purpose, 'spurPrep', 'landing on 61 triggers spurPrep check');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      const afterPrep = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 61, 4000, 'settled on 61 after spurPrep');
      t.equal(afterPrep.trail.players[0].ascentPrep, true, 'ascentPrep is true after resolving spurPrep');

      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const rowsAfter1 = await destRows(t);
      for (const id of [60, 62]) {
        const r = rowsAfter1.find((x) => x.id === id);
        t.expect(r && !/Summit prep/i.test(r.note), `node ${id} hides Summit prep cue once ascentPrep=true: ${r?.note}`);
      }
      await maybeShot(t, 'w7b01-spur-prep-spent');

      // Advance to fork 62 (no second spurPrep) and confirm Peak Trail 65/66 also hide Summit prep.
      await t.game('act', 'choose', 62);
      await t.game('act', 'finishAnim');
      await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.players[0].node === 62, 4000, 'settled on 62 without re-asking');
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      const rowsAfter2 = await destRows(t);
      const r66Spent = rowsAfter2.find((x) => x.id === 66);
      t.expect(r66Spent && !/Summit prep/i.test(r66Spent.note), `Peak Trail 66 hides Summit prep once ascentPrep=true: ${r66Spent?.note}`);

      // 4. Help copy matches the rule: mentions first non-steep mountain trail step (Grand Promenade, Trail fork, or Peak Trail).
      await t.game('scene', 'help');
      await waitFor(t, (x) => x.scene === 'help', 3000, 'help scene');
      const helpText = (await t.page.locator('#scene-help').innerText()).replace(/\s+/g, ' ');
      t.expect(/first non-steep mountain trail step/i.test(helpText)
        && /Grand Promenade, Trail fork, or Peak Trail/i.test(helpText)
        && /Summit-prep check/i.test(helpText)
        && /\+1 ticket/i.test(helpText)
        && /Peak Trail costs 1/i.test(helpText)
        && /Short Cut costs 2/i.test(helpText),
      'Help copy accurately states Summit-prep triggers on first non-steep spur step (Grand Promenade, Trail fork, or Peak Trail): ' + helpText.slice(0, 600));
    },
  },
];
