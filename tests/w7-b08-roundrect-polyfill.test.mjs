// WF-7 Wave 7 Batch W7-B08 regression test for W6-S6-03:
// Replaces all direct ctx.roundRect() / g.roundRect() calls in src/js/render.js with the portable
// roundRect() helper from src/js/art.js so older Safari/iOS WebViews and Firefox without native
// CanvasRenderingContext2D.prototype.roundRect render Night title cylinders, selected destination badges,
// AI speech bubbles, and space tooltips with zero pageerror and zero UI.showCrash().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { H1, phase, waitFor } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

async function triggerTip(t, id) {
  if ((await t.state()).ui.camera !== 'fit') await t.game('act', 'ui', 'zoom');
  await t.waitForStable(4000);
  const [x, y] = await t.game('act', 'screenOf', id);
  if (t.viewport === 'mobile') {
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true }));
    }, { x, y });
    const st = await waitFor(t, (v) => v.ui.tip && v.ui.tip.id === id, 4000, `long-press tip on ${id}`);
    await t.page.evaluate(({ x, y }) => {
      const c = document.getElementById('board');
      c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerType: 'touch', pointerId: 1, isPrimary: true }));
    }, { x, y });
    return st.ui.tip.text;
  }
  await t.page.mouse.move(Math.max(4, x - 40), Math.max(4, y - 40));
  await t.page.mouse.move(x, y);
  const st = await waitFor(t, (v) => v.ui.tip && v.ui.tip.id === id, 4000, `hover tip on ${id}`);
  return st.ui.tip.text;
}

export const tests = [
  {
    name: 'W6-S6-03 [node]: zero direct .roundRect( calls remain anywhere in src/',
    node: true,
    run() {
      const files = walkFiles(path.join(REPO, 'src'));
      const hits = [];
      for (const f of files) {
        const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (/\.roundRect\s*\(/.test(line)) hits.push(`${path.relative(REPO, f)}:${idx + 1}: ${line.trim()}`);
        });
      }
      assert.deepEqual(hits, [], `expected 0 direct .roundRect( calls in src/, found:\n${hits.join('\n')}`);
    },
  },
  {
    name: 'W6-S6-03 Night title cylinders, AI speech bubble, selected destination badge, and space tooltip render with CanvasRenderingContext2D.prototype.roundRect deleted',
    initScript: () => {
      if (typeof CanvasRenderingContext2D !== 'undefined') delete CanvasRenderingContext2D.prototype.roundRect;
      if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') delete OffscreenCanvasRenderingContext2D.prototype.roundRect;
    },
    async run(t) {
      const pageErrors = [];
      t.page.on('pageerror', (e) => pageErrors.push(e.message));

      const hasNative = await t.page.evaluate(() => typeof CanvasRenderingContext2D.prototype.roundRect);
      assert.equal(hasNative, 'undefined', 'CanvasRenderingContext2D.prototype.roundRect is deleted');

      await t.game('setState', {
        settings: { sound: false, theme: 'dark', motion: 'reduced', seenCoach: true, timer: 0, passScreen: false },
      });
      await t.game('newGame', {
        mode: 'trail',
        seed: 19,
        players: [{ kind: 'ai', level: 'medium' }, H1],
        target: 6,
      });
      await t.game('act', 'stopAI');
      await t.page.waitForFunction(() => window.__game.getState().art.pending === 0, null, { timeout: 15000 });
      await t.waitFrames(3);

      // 1. Verify Night title cartouche rendered without crashing.
      const stNight = await t.state();
      assert.equal(stNight.ui.theme, 'dark', 'Night theme active');
      const geoNight = await t.game('act', 'geo');
      assert.ok(geoNight.plates.some((p) => p.key === 'title'), 'Night title cartouche plate built into board cache');
      assert.equal(await t.page.locator('#modal [data-act="crash-reload"]').count(), 0, 'no crash after Night title cache');

      // 2. Trigger an AI speech bubble on Miss Promenade (seat 0) and paint it over the board.
      await t.game('act', 'roll', 1);
      const aiCh = await phase(t, 'choose');
      const qDest = aiCh.trail.dests.find((n) => ['district', 'landmark'].includes(aiCh.board.types[n])) ?? aiCh.trail.dests[0];
      await t.game('act', 'choose', qDest);
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      const fb = await phase(t, 'feedback');
      assert.ok(fb.ui.bubble && fb.ui.bubble.length > 0, 'AI speech bubble populated');
      await t.game('act', 'continue');
      await t.game('act', 'stopAI');
      await t.waitFrames(3);
      assert.ok((await t.state()).ui.bubble, 'AI speech bubble visible on canvas after feedback');
      assert.equal(await t.page.locator('#modal [data-act="crash-reload"]').count(), 0, 'no crash after AI speech bubble');
      await t.shot('s6-03-night-bubble', { wait: false });

      // 3. Human seat rolls to render selected destination square badge (roundRect).
      await phase(t, 'roll');
      await t.game('act', 'roll', 2);
      await phase(t, 'choose');
      await t.waitFrames(3);
      const geoChoose = await t.game('act', 'geo');
      assert.ok(geoChoose.travelMarks.tickets.length >= 1, 'selected destination ticket badge rendered');
      assert.equal(await t.page.locator('#modal [data-act="crash-reload"]').count(), 0, 'no crash after selected destination badge');

      // 4. Hover (desktop) or long-press (mobile) a landmark space to render drawTip (roundRect).
      const tipText = await triggerTip(t, 5);
      assert.ok(tipText && tipText.length > 0, `space tooltip rendered: ${tipText}`);
      await t.waitFrames(3);
      assert.equal(await t.page.locator('#modal [data-act="crash-reload"]').count(), 0, 'no crash after space tooltip');
      await t.shot('s6-03-night-badge-tip', { wait: false });

      assert.deepEqual(pageErrors, [], `expected 0 pageerrors without native roundRect, got: ${pageErrors.join('; ')}`);
    },
  },
];
