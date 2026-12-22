// WF-7 Wave 5 Batch W5-B01 regression tests for W6-S3-03:
// Eligible Day Trip (4/4) and Weekend (6/6) travelers get Grand Promenade trailhead (node 6) first
// in Time Warp warpOptions() and #modal .warp-list, alongside optional remaining uncollected landmarks.
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const ALL = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment', 'Nature & Lakes', 'Sports', 'Legends & Oddities', 'People'];

export const tests = [
  {
    name: 'W6-S3-03 eligible Day Trip (4/4) and Weekend (6/6) Time Warp offers Grand Promenade trailhead first and ends turn cleanly',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      for (const target of [4, 6]) {
        await soloGame(t, { seed: 30 + target, target, players: [H1], settings: { timer: 0, motion: 'reduced', seenCoach: true } });
        const s0 = await t.state();
        const warpNodes = s0.board.types.map((ty, i) => (ty === 'warp' ? i : -1)).filter((i) => i >= 0);
        const warpNode = target === 4 ? warpNodes[0] : warpNodes[warpNodes.length - 1];
        const heldStamps = ALL.slice(0, target);
        const expectedExtra = ALL.slice(target).map((cat) => s0.board.landmarks[cat]);

        // Eligible traveler at target stamps lands on Time Warp
        await t.game('setState', { trail: { players: [{ stamps: heldStamps, tickets: 3 }] } });
        await landOn(t, warpNode);
        await phase(t, 'order');
        await t.game('act', 'orderCorrect');
        await phase(t, 'orderResult');

        const resText = (await t.page.locator('#modal').innerText()).replace(/\s+/g, ' ');
        t.expect(/Grand Promenade trailhead/i.test(resText) && /stamp target is met/i.test(resText),
          `target ${target} orderResult announces Grand Promenade trailhead: ${resText}`);

        await t.game('act', 'continue');
        const sWarp = await phase(t, 'warp');
        t.equal(sWarp.trail.pending.options, [s0.board.trailhead, ...expectedExtra],
          `target ${target} warpOptions puts TRAILHEAD (6) first followed by ${expectedExtra.length} remaining landmarks`);

        const chooserText = (await t.page.locator('#modal .warp-list').innerText()).replace(/\s+/g, ' ');
        t.expect(/Warp to the trailhead or a landmark/i.test(chooserText), `target ${target} warp heading covers trailhead + landmarks: ${chooserText}`);
        t.expect(/Grand Promenade trailhead/i.test(chooserText) && /8 movement points to Tower/i.test(chooserText),
          `target ${target} warp list renders Grand Promenade trailhead row: ${chooserText}`);

        const firstBtn = t.page.locator('#modal .warp-list [data-act="warp"]').first();
        t.equal(await firstBtn.getAttribute('data-arg'), String(s0.board.trailhead), `target ${target} first warp button is node 6`);

        // Clicking Grand Promenade trailhead moves traveler to node 6 and ends turn with no landmark question.
        const roundBefore = sWarp.trail.round;
        if (t.viewport === 'mobile') await firstBtn.tap(); else await firstBtn.click();
        await t.game('act', 'finishAnim');
        const after = await waitFor(t, (x) => x.trail.phase === 'roll' && x.trail.round === roundBefore + 1, 4000, `target ${target} warp to trailhead ends turn`);
        t.equal(after.trail.players[0].node, s0.board.trailhead, `target ${target} arrived at node 6`);
        t.equal(after.question, null, `target ${target} asked no landmark question at trailhead`);

        // Optional extra landmark still works when chosen instead of trailhead.
        if (target === 4) {
          await landOn(t, warpNode);
          await phase(t, 'order');
          await t.game('act', 'orderCorrect');
          await phase(t, 'orderResult');
          await t.game('act', 'continue');
          await phase(t, 'warp');
          const optLm = expectedExtra[0];
          const lmBtn = t.page.locator(`#modal .warp-list [data-act="warp"][data-arg="${optLm}"]`);
          if (t.viewport === 'mobile') await lmBtn.tap(); else await lmBtn.click();
          await t.game('act', 'finishAnim');
          const qState = await phase(t, 'question');
          t.equal(qState.trail.players[0].node, optLm, 'optional uncollected landmark still reachable');
          t.equal(qState.question.purpose, 'warpLandmark', 'optional landmark opens warpLandmark question');
        }
      }

      // Help text matches all stamp targets (4, 6, 8), not only all eight stamps.
      await t.game('scene', 'help');
      const helpText = (await t.page.locator('#scene-help').innerText()).replace(/\s+/g, ' ');
      t.expect(/Grand Promenade trailhead once you hold your stamp target/i.test(helpText), 'Help describes trailhead warp for any stamp target');
    },
  },
];
