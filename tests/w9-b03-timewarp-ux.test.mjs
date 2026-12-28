// WF-7 Wave 9 Batch W9-B03 regression test for W6-S2-04:
// Time Warp ordering modal adapts prompt verb via input mode (Click/Tap/Press 1-3),
// states stakes & reward tailored to Game.eligible(p) / warpOptions(p), and allows
// toggling off picks 1-2 (with renumbering and aria-pressed) before the 3rd distinct
// pick locks and scores.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase } from './helpers.mjs';

const PROOF_DIR = process.env.W9_B03_PROOF_DIR || '';

async function maybeShot(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}-${t.viewport}.png`) });
}

async function landOnWarp(t, { target = 4, stamps = [], seed = 9 } = {}) {
  await soloGame(t, { seed, target, settings: { timer: 0, motion: 'reduced', seenCoach: true } });
  const s0 = await t.state();
  const warpNode = s0.board.types.indexOf('warp');
  const nb = (await t.game('act', 'adj', warpNode)).find((n) => s0.board.types[n] !== 'trail' && s0.board.types[n] !== 'tower');
  await t.game('setState', { trail: { players: [{ node: nb, stamps }] } });
  await t.game('act', 'roll', 1);
  await phase(t, 'choose');
  await t.seed(seed);
  await t.game('act', 'choose', warpNode);
  await t.game('act', 'finishAnim');
  return phase(t, 'order');
}

export const tests = [
  {
    name: 'W6-S2-04 time_warp_stakes_input_verb_and_pick_undo: input-adapted verb, eligible-aware stakes, pick 1-2 toggle/renumber undo, and clean completion across desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const phone = t.viewport === 'mobile';
      const tapOrClick = async (loc) => {
        if (phone) await loc.tap({ timeout: 4000 });
        else await loc.click({ timeout: 4000 });
      };

      // 1. Pre-eligible (0/4 stamps) at Time Warp node 37
      let s = await landOnWarp(t, { target: 4, stamps: [], seed: 9 });
      const evs = s.trail.pending.events;
      const asc = [0, 1, 2].sort((a, b) => evs[a].y - evs[b].y);

      const prompt0 = await t.page.locator('#modal .mcard > p').first().innerText();
      if (phone) {
        t.expect(/\bTap\b/.test(prompt0) && !/\bClick\b/.test(prompt0), 'mobile prompt uses Tap: ' + prompt0);
      } else {
        t.expect(/\bClick\b/.test(prompt0) && !/\bTap\b/.test(prompt0), 'desktop prompt uses Click: ' + prompt0);
      }
      t.expect(/missing landmark/i.test(prompt0), 'pre-eligible prompt names missing landmark reward: ' + prompt0);
      t.expect(/wrong order ends your turn/i.test(prompt0), 'prompt states miss-ends-turn stakes: ' + prompt0);
      t.expect(!/trailhead/i.test(prompt0), 'pre-eligible prompt does not promise trailhead: ' + prompt0);

      // Pick event 0 -> stays enabled with aria-pressed="true" and badge "1"
      const evBtn = (i) => t.page.locator(`#modal [data-act="order-pick"][data-arg="${i}"]`);
      await tapOrClick(evBtn(0));
      await t.waitFrames(2);
      s = await t.state();
      t.equal(s.trail.phase, 'order', 'still in order after pick 1');
      t.equal(s.trail.pending.picks, [0], 'pick 1 recorded as [0]');
      t.equal(await evBtn(0).isDisabled(), false, 'picked event 0 stays enabled for undo');
      t.equal(await evBtn(0).getAttribute('aria-pressed'), 'true', 'picked event 0 has aria-pressed=true');
      t.equal((await evBtn(0).locator('.evn').innerText()).trim(), '1', 'event 0 badge shows 1');
      await maybeShot(t, 'w9b03-s204-timewarp-pick1');

      // Click/tap event 0 again -> toggles off cleanly to picks = []
      await tapOrClick(evBtn(0));
      await t.waitFrames(2);
      s = await t.state();
      t.equal(s.trail.phase, 'order', 'still in order after undo pick 1');
      t.equal(s.trail.pending.picks, [], 'second click/tap on event 0 removes pick -> []');
      t.equal(await evBtn(0).getAttribute('aria-pressed'), 'false', 'undone event 0 has aria-pressed=false');
      t.equal((await evBtn(0).locator('.evn').innerText()).trim(), '·', 'undone event 0 badge resets to ·');

      // Pick event 0 then event 2 -> undo event 0 -> event 2 renumbers from 2 to 1
      await tapOrClick(evBtn(0));
      await tapOrClick(evBtn(2));
      await t.waitFrames(2);
      t.equal((await t.state()).trail.pending.picks, [0, 2], 'two picks [0, 2]');
      t.equal(await evBtn(0).isDisabled(), false, 'event 0 still enabled with 2 picks');
      t.equal(await evBtn(2).isDisabled(), false, 'event 2 still enabled with 2 picks');
      await tapOrClick(evBtn(0));
      await t.waitFrames(2);
      t.equal((await t.state()).trail.pending.picks, [2], 'undoing pick 1 leaves [2]');
      t.equal((await evBtn(2).locator('.evn').innerText()).trim(), '1', 'remaining event 2 renumbered to 1');
      // Undo event 2 so picks is empty again
      await tapOrClick(evBtn(2));
      await t.waitFrames(2);
      t.equal((await t.state()).trail.pending.picks, [], 'undoing remaining pick restores []');

      // On desktop, also verify keyboard mode updates prompt verb and toggles via key '1'
      if (!phone) {
        await t.page.keyboard.press('1');
        await t.waitFrames(2);
        t.equal((await t.state()).trail.pending.picks, [0], 'key 1 selects event 0');
        const keyPrompt = await t.page.locator('#modal .mcard > p').first().innerText();
        t.expect(/Press 1–3/i.test(keyPrompt), 'keyboard mode prompt uses Press 1–3: ' + keyPrompt);
        await t.page.keyboard.press('1');
        await t.waitFrames(2);
        t.equal((await t.state()).trail.pending.picks, [], 'second key 1 deselects event 0');
      }

      // Now select all 3 events in chronological order -> locks and scores orderResult (ok === true)
      for (const idx of asc) await tapOrClick(evBtn(idx));
      s = await phase(t, 'orderResult');
      t.equal(s.trail.pending.ok, true, 'chronological picks complete Time Warp cleanly');
      for (let i = 0; i < 3; i++) {
        t.equal(await evBtn(i).isDisabled(), true, `event ${i} locks disabled in orderResult`);
      }

      // 2. Eligible with missing landmarks (4/4 target on Day Trip)
      const allCats = Object.keys((await t.state()).board.landmarks);
      await landOnWarp(t, { target: 4, stamps: allCats.slice(0, 4), seed: 11 });
      const eligPrompt = await t.page.locator('#modal .mcard > p').first().innerText();
      t.expect(/Grand Promenade trailhead/i.test(eligPrompt) && /missing landmark/i.test(eligPrompt),
        'eligible 4/4 prompt states trailhead or missing landmark reward: ' + eligPrompt);
      t.expect(/wrong order ends your turn/i.test(eligPrompt), 'eligible 4/4 prompt states miss-ends-turn stakes: ' + eligPrompt);
      await maybeShot(t, 'w9b03-s204-timewarp-eligible');

      // 3. All 8 stamps held (only trailhead eligible)
      await landOnWarp(t, { target: 8, stamps: allCats, seed: 11 });
      const all8Prompt = await t.page.locator('#modal .mcard > p').first().innerText();
      t.expect(/Grand Promenade trailhead/i.test(all8Prompt) && !/missing landmark/i.test(all8Prompt),
        '8/8 prompt states trailhead-only reward: ' + all8Prompt);
      t.expect(/wrong order ends your turn/i.test(all8Prompt), '8/8 prompt states miss-ends-turn stakes: ' + all8Prompt);
    },
  },
];
