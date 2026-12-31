// WF-7 Wave 12 Batch W12-B05 regression test for W6-S3-04 (mountain_spur_fork_clarity, CD-WF6-15):
// At Trail fork (node 62) with ascentPrep spent, destination climbNote() copy preserves exact NPS trail
// names while clearly distinguishing lower Short Cut (63: Hard +1 stride to 1 pt vs Roll-1 retreat to
// Trail fork), upper Short Cut (64: 1 pt left, no retreat, any roll reaches Tower, Hard +1 ticket), and
// Peak Trail (66/68: steady 1 pt/space) across desktop (1280x800) and mobile (320x568 / 390x844).
import fs from 'node:fs';
import path from 'node:path';
import { H1, phase, soloGame, waitFor } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];
const PROOF_DIR = process.env.W12_B05_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(6000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function destRows(t) {
  return t.page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    rows: [...document.querySelectorAll('#panel .dest')].map((b) => ({
      id: +b.dataset.arg,
      name: b.querySelector('.dname')?.textContent?.trim() || '',
      note: b.querySelector('.climb-note')?.textContent?.trim() || '',
      full: b.innerText.replace(/\s+/g, ' ').trim(),
      overflowX: b.scrollWidth > b.clientWidth + 1,
    })),
  }));
}

export const tests = [
  {
    name: 'W6-S3-04 mountain_spur_fork_clarity: Trail fork Roll 2 (63 vs 66) and Roll 4 (64 vs 68) distinguish lower/upper Short Cut and Peak Trail while preserving NPS names',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const mobile = t.viewport === 'mobile';
      const sizes = mobile ? [[320, 568, 'mobile-320'], [390, 844, 'mobile-390']] : [[1280, 800, 'desktop']];
      await soloGame(t, { seed: 1205, target: 4, players: [H1], settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });

      for (const [w, h, tag] of sizes) {
        await t.page.setViewportSize({ width: w, height: h });

        // 1. Trail fork (62) with ascentPrep spent, ascentSteep available, Roll 2 -> 63 vs 66 (and 60).
        await t.game('setState', {
          trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentPrep: true, ascentSteep: false }] },
        });
        await t.game('act', 'roll', 2);
        const sR2 = await phase(t, 'choose');
        t.equal(sR2.trail.dests.slice().sort((a, b) => a - b), [60, 63, 66], `${tag} fork roll 2 offers 60, 63, 66`);
        const mR2 = await destRows(t);
        t.equal(mR2.overflowX, false, `${tag} fork roll 2: zero document horizontal overflow`);
        const r63 = mR2.rows.find((r) => r.id === 63);
        const r66 = mR2.rows.find((r) => r.id === 66);
        t.equal(r63?.name, 'Short Cut (21.1% grade)', `${tag} 63 preserves exact NPS trail name`);
        t.equal(r66?.name, 'Peak Trail (12.6% grade)', `${tag} 66 preserves exact NPS trail name`);
        t.expect(
          /Uphill/i.test(r63.note) && /3 movement points left/i.test(r63.note) && /2 pts\/space/i.test(r63.note)
          && /Hard check: \+1 stride to 1 pt/i.test(r63.note) && /or roll 1 returns to Trail fork/i.test(r63.note)
          && !/Summit prep/i.test(r63.note),
          `${tag} lower Short Cut 63 clearly frames stride-to-1-pt vs Roll-1 retreat gamble: ${r63.note}`
        );
        t.expect(
          /Uphill/i.test(r66.note) && /3 movement points left/i.test(r66.note) && /1 pt\/space/i.test(r66.note)
          && /steady/i.test(r66.note) && /roll 1 can advance/i.test(r66.note)
          && !/Hard check/i.test(r66.note) && !/Summit prep/i.test(r66.note),
          `${tag} Peak Trail 66 clearly contrasts steady climb with Roll-1 advance: ${r66.note}`
        );
        t.equal(r63.overflowX, false, `${tag} 63 button zero overflow`);
        t.equal(r66.overflowX, false, `${tag} 66 button zero overflow`);
        if (tag === 'desktop' || tag === 'mobile-390') await maybeShot(t, `w12b05-fork-roll2-${tag}`);

        // 2. Trail fork (62) with ascentPrep spent, ascentSteep available, Roll 4 -> 64 vs 68.
        await t.game('setState', {
          trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentPrep: true, ascentSteep: false }] },
        });
        await t.game('act', 'roll', 4);
        const sR4 = await phase(t, 'choose');
        t.equal(sR4.trail.dests.slice().sort((a, b) => a - b), [5, 7, 64, 68], `${tag} fork roll 4 offers 5, 7, 64, 68`);
        const mR4 = await destRows(t);
        t.equal(mR4.overflowX, false, `${tag} fork roll 4: zero document horizontal overflow`);
        const r64 = mR4.rows.find((r) => r.id === 64);
        const r68 = mR4.rows.find((r) => r.id === 68);
        t.equal(r64?.name, 'Short Cut (21.1% grade)', `${tag} 64 preserves exact NPS trail name`);
        t.equal(r68?.name, 'Peak Trail (12.6% grade)', `${tag} 68 preserves exact NPS trail name`);
        t.expect(
          /Uphill/i.test(r64.note) && /1 movement point left/i.test(r64.note) && /2 pts\/space/i.test(r64.note)
          && /no retreat/i.test(r64.note) && /any roll reaches Tower/i.test(r64.note)
          && /Hard check: \+1 ticket/i.test(r64.note) && !/roll 1 returns/i.test(r64.note) && !/Summit prep/i.test(r64.note),
          `${tag} upper Short Cut 64 clearly states 1 pt left, no retreat, any roll reaches Tower, and Hard +1 ticket: ${r64.note}`
        );
        t.expect(
          /Uphill/i.test(r68.note) && /1 movement point left/i.test(r68.note) && /1 pt\/space/i.test(r68.note)
          && /steady/i.test(r68.note) && /any roll reaches Tower/i.test(r68.note)
          && !/Hard check/i.test(r68.note) && !/Summit prep/i.test(r68.note),
          `${tag} Peak Trail 68 clearly states steady 1 pt left and any roll reaches Tower: ${r68.note}`
        );
        t.equal(r64.overflowX, false, `${tag} 64 button zero overflow`);
        t.equal(r68.overflowX, false, `${tag} 68 button zero overflow`);
        if (tag === 'desktop' || tag === 'mobile-390') await maybeShot(t, `w12b05-fork-roll4-${tag}`);
      }

      // 3. Spent ascentSteep removes Hard check while keeping retreat/no-retreat clarity on 63 & 64.
      await t.game('setState', {
        trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentPrep: true, ascentSteep: true }] },
      });
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      const spent63 = (await destRows(t)).rows.find((r) => r.id === 63);
      t.expect(/roll 1 returns to Trail fork/i.test(spent63.note) && !/Hard check/i.test(spent63.note) && !/or roll 1/i.test(spent63.note),
        'spent ascentSteep on 63 shows plain roll-1 retreat without Hard check: ' + spent63.note);

      await t.game('setState', {
        trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentPrep: true, ascentSteep: true }] },
      });
      await t.game('act', 'roll', 4);
      await phase(t, 'choose');
      const spent64 = (await destRows(t)).rows.find((r) => r.id === 64);
      t.expect(/no retreat/i.test(spent64.note) && /any roll reaches Tower/i.test(spent64.note) && !/Hard check/i.test(spent64.note),
        'spent ascentSteep on 64 keeps no-retreat + any roll reaches Tower without Hard check: ' + spent64.note);

      // 4. Unspent ascentPrep still telegraphs Summit prep on Peak Trail 66/68 and never on Short Cut 63/64.
      await t.game('setState', {
        trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: 62, stamps: ALL.slice(0, 4), tickets: 4, ascentPrep: false, ascentSteep: false }] },
      });
      await t.game('act', 'roll', 4);
      await phase(t, 'choose');
      const unspentR4 = (await destRows(t)).rows;
      const u64 = unspentR4.find((r) => r.id === 64);
      const u68 = unspentR4.find((r) => r.id === 68);
      t.expect(/Summit prep:\s*\+1 ticket/i.test(u68.note) && /steady/i.test(u68.note), 'unspent ascentPrep shows Summit prep on 68: ' + u68.note);
      t.expect(!/Summit prep/i.test(u64.note) && /Hard check: \+1 ticket/i.test(u64.note), 'unspent ascentPrep never shows Summit prep on 64: ' + u64.note);
      await waitFor(t, (s) => s.trail.phase === 'choose', 2000, 'still choose');
    },
  },
];
