// WF-7 Wave 5 Batch W5-B07 regression test for W6-S1-08:
// Desktop side panel status line (#panel .action .status) reflects each active
// special-space ceremony (steam vent, cold spring, Post Time, Time Warp ordering /
// result / destination picker, Postcard, Grand Jury, and Mountain Tower Summit)
// instead of generic '— your move', while preserving question/feedback status.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, landOn } from './helpers.mjs';

const PROOF_DIR = process.env.W5_B07_PROOF_DIR || '';
const ALL_STAMPS = [
  'Places & Landmarks', 'Food & Culture', 'History', 'Entertainment',
  'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People',
];

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitForStable(4000);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

const readStatus = (t) => t.page.evaluate(() => (
  document.querySelector('#panel .action .status')?.textContent.replace(/\s+/g, ' ').trim() || ''
));

export const tests = [
  {
    name: 'W6-S1-08 sidebar_status_matches_special_space_ceremony: desktop #panel .action .status names every special-space ceremony instead of "— your move"',
    viewports: ['desktop'],
    async run(t) {
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, { seed: 708, name: 'Ada' });
      let s = await t.state();
      const firstOf = (type) => s.board.types.indexOf(type);

      // 1. Thermal Steam Vent (node 3)
      s = await landOn(t, 3);
      t.equal(s.trail.phase, 'vent', 'thermal vent modal open');
      let st = await readStatus(t);
      t.log('vent(thermal): ' + st);
      t.expect(st.includes('Ada') && st.includes('at the steam vent') && !st.includes('your move'),
        `thermal vent sidebar status names steam vent: "${st}"`);
      await t.game('act', 'vent', false);
      await phase(t, 'roll');

      // 2. Cold Spring (node 13 — must not say 'steam' or 'vent', per W6-S2-06)
      s = await landOn(t, 13);
      t.equal(s.trail.phase, 'vent', 'cold spring modal open');
      st = await readStatus(t);
      t.log('vent(cold): ' + st);
      t.expect(st.includes('Ada') && st.includes('at the cold spring') && !/steam|vent|your move/i.test(st),
        `cold spring sidebar status names cold spring without steam/vent: "${st}"`);
      await t.game('act', 'vent', false);
      await phase(t, 'roll');

      // 3. Post Time (wager)
      await t.game('setState', { trail: { players: [{ tickets: 5 }] } });
      s = await landOn(t, firstOf('wager'));
      t.equal(s.trail.phase, 'wager', 'Post Time modal open');
      st = await readStatus(t);
      t.log('wager: ' + st);
      t.expect(st.includes('Ada') && st.includes('at Post Time') && !st.includes('your move'),
        `Post Time sidebar status names Post Time: "${st}"`);
      await maybeShot(t, 'w5b07-s108-wager');
      await t.game('act', 'wager', 1);
      await phase(t, 'question');
      st = await readStatus(t);
      t.expect(st.includes('Ada answers at '), `question phase preserves "answers at ...": "${st}"`);
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      st = await readStatus(t);
      t.expect(st.includes('Ada answers at '), `feedback phase preserves "answers at ...": "${st}"`);
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 4. Time Warp (order -> orderResult -> warp)
      s = await landOn(t, firstOf('warp'));
      t.equal(s.trail.phase, 'order', 'Time Warp ordering modal open');
      st = await readStatus(t);
      t.log('order: ' + st);
      t.expect(st.includes('Ada') && st.includes('at Time Warp') && !st.includes('your move'),
        `Time Warp order sidebar status names Time Warp: "${st}"`);
      await maybeShot(t, 'w5b07-s108-timewarp');
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      st = await readStatus(t);
      t.log('orderResult: ' + st);
      t.expect(st.includes('Ada') && st.includes('at Time Warp') && !st.includes('your move'),
        `Time Warp orderResult sidebar status names Time Warp: "${st}"`);
      await t.game('act', 'continue');
      await phase(t, 'warp');
      st = await readStatus(t);
      t.log('warp: ' + st);
      t.expect(st.includes('Ada') && st.includes('at Time Warp') && !st.includes('your move'),
        `Time Warp destination picker sidebar status names Time Warp: "${st}"`);
      const target = s.board.landmarks['History'];
      await t.game('act', 'warp', target);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 5. Postcard
      s = await landOn(t, firstOf('postcard'));
      t.equal(s.trail.phase, 'postcard', 'Postcard modal open');
      st = await readStatus(t);
      t.log('postcard: ' + st);
      t.expect(st.includes('Ada') && /postcard/i.test(st) && !st.includes('your move'),
        `Postcard sidebar status names postcard ceremony: "${st}"`);
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 6. Grand Jury
      s = await landOn(t, firstOf('jury'));
      t.equal(s.trail.phase, 'jury', 'Grand Jury modal open');
      st = await readStatus(t);
      t.log('jury: ' + st);
      t.expect(st.includes('Ada') && st.includes('before the Grand Jury') && !st.includes('your move'),
        `Grand Jury sidebar status names Grand Jury: "${st}"`);
      await maybeShot(t, 'w5b07-s108-jury');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await phase(t, 'roll');

      // 7. Mountain Tower Summit prompt
      await t.game('setState', { trail: { players: [{ stamps: ALL_STAMPS.slice(0, 6), node: 64 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 69);
      await t.game('act', 'finishAnim');
      s = await phase(t, 'summit');
      st = await readStatus(t);
      t.log('summit: ' + st);
      t.expect(st.includes('Ada') && st.includes('at the Mountain Tower') && !st.includes('your move'),
        `Summit sidebar status names Mountain Tower: "${st}"`);
      await maybeShot(t, 'w5b07-s108-summit');
    },
  },
];
