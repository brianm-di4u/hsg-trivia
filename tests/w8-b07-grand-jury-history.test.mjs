// WF-7 Wave 8 Batch W8-B07 regression tests for W6-S1-04 (CD-WF6-30, Owner Decision 32):
// Synchronized Grand Jury 'History' routing across src/js/game.js, src/js/save.js (accepts
// 'History', tolerates legacy in-flight 'Legends & Oddities', rejects forged categories),
// src/js/ui.js (#jury-rule names History while keeping owner-approved #jury-line verbatim),
// and #scene-help, while preserving next-turn sit-out and cold-steam miss feedback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOT_DIR = process.env.W8_B07_SHOT_DIR || '';
const SHOT_PREFIX = process.env.W8_B07_SHOT_PREFIX || 'after';
const JURY_LINE = 'In 1946 a federal judge threw out almost a quarter of the poll tax receipts used in the primary, after GI reform candidates sued.';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${SHOT_PREFIX}-${name}.png`) });
}

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  {
    name: 'W6-S1-04 [node] grand_jury_start_and_save_restore: startPendingQuestion draws History on both Grand Jury spaces and restoreDecision accepts History + legacy Legends while rejecting forged categories',
    node: true,
    run() {
      const r = inNode(`
        const Game = await imp('game.js');
        const Save = await imp('save.js');
        const Board = await imp('board.js');
        const { makeRng } = await imp('util.js');
        const { G } = Game;

        G.rng = makeRng(8704);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.announce = () => {}; G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {}; G.hooks.seen = () => {};

        const juryNodes = Board.NODES.filter((n) => n.type === 'jury').map((n) => n.id);
        const drawn = {};
        for (const nid of juryNodes) {
          Game.newTrail({ players: [{ kind: 'human', name: 'Ada' }], target: 6 });
          const t = G.state.trail;
          t.players[0].node = nid;
          t.phase = 'jury';
          t.pending = { kind: 'jury' };
          Game.startPendingQuestion();
          drawn[nid] = { category: G.state.question?.category, purpose: G.state.question?.purpose };
        }

        const makeQ = (cat) => {
          const b = globalThis.QUESTIONS.questions.find((q) => q.category === cat);
          return {
            id: b.id, category: b.category, text: b.question, difficulty: b.difficulty,
            correctIndex: 0, choices: [b.answer, ...b.wrong.slice(0, 3)],
            purpose: 'jury', removed: [], chosen: null, timeLeft: 0, timeMax: 0,
          };
        };
        const makeTrail = (nodeId, cat) => {
          Game.newTrail({ players: [{ kind: 'human', name: 'Ada' }], target: 6 });
          const t = JSON.parse(JSON.stringify(G.state.trail));
          t.players[0].node = nodeId;
          t.phase = 'question';
          t.pending = { kind: 'jury' };
          t.question = makeQ(cat);
          return t;
        };

        const restHistory = Save.restoreDecision(makeTrail(juryNodes[0], 'History'), Game);
        const restLegacy = Save.restoreDecision(makeTrail(juryNodes[0], 'Legends & Oddities'), Game);
        const restForged = Save.restoreDecision(makeTrail(juryNodes[0], 'Sports'), Game);
        console.log(JSON.stringify({
          juryNodes,
          juryCat: Game.JURY_CAT || null,
          drawn,
          restHistoryCat: restHistory?.question?.category || null,
          restLegacyCat: restLegacy?.question?.category || null,
          restForged: restForged === null,
        }));
      `);

      assert.deepEqual(r.juryNodes, [16, 44], 'board has Grand Jury nodes 16 (Central Avenue) and 44 (Happy Hollow)');
      assert.equal(r.juryCat, 'History', `Game.JURY_CAT is 'History' (got ${JSON.stringify(r.juryCat)})`);
      assert.equal(r.drawn[16]?.category, 'History', `node 16 draws History (got ${JSON.stringify(r.drawn[16])})`);
      assert.equal(r.drawn[16]?.purpose, 'jury', 'node 16 purpose is jury');
      assert.equal(r.drawn[44]?.category, 'History', `node 44 draws History (got ${JSON.stringify(r.drawn[44])})`);
      assert.equal(r.drawn[44]?.purpose, 'jury', 'node 44 purpose is jury');
      assert.equal(r.restHistoryCat, 'History', 'restoreDecision accepts open History Grand Jury question');
      assert.equal(r.restLegacyCat, 'Legends & Oddities', 'restoreDecision tolerates legacy in-flight Legends & Oddities Grand Jury save');
      assert.equal(r.restForged, true, 'restoreDecision rejects forged non-jury category (Sports)');
    },
  },
  {
    name: 'W6-S1-04 grand_jury_category_cohesion: node 16 Grand Jury modal names History with verbatim #jury-line, draws History, reloads intact, triggers skip & cold steam on miss, and matches Help',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 8705, settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      const s0 = await t.state();
      const jury16 = s0.board.types.indexOf('jury');
      assert.equal(jury16, 16, 'Central Avenue Grand Jury is node 16');

      await landOn(t, jury16);
      await phase(t, 'jury');

      await maybeShot(page, `s104-jury-modal-${t.viewport}`);

      const modal = await page.evaluate(() => ({
        rule: document.querySelector('#jury-rule')?.innerText?.replace(/\s+/g, ' ').trim() || '',
        line: document.querySelector('#jury-line')?.innerText?.replace(/\s+/g, ' ').trim() || '',
        describedBy: document.querySelector('#modal .sheet')?.getAttribute('aria-describedby') || '',
      }));

      assert.equal(modal.line, JURY_LINE, 'owner-approved #jury-line kept verbatim character-for-character');
      assert.equal(modal.describedBy, 'jury-rule jury-line', 'aria-describedby links rule and approved 1946 line');
      assert.match(modal.rule, /\bHistory\b/, `#jury-rule names History (got: ${modal.rule})`);
      assert.doesNotMatch(modal.rule, /Legends/i, `#jury-rule no longer names Legends (got: ${modal.rule})`);

      // Press 'Face the jury' -> draws a History question
      await page.locator('#modal [data-act="proceed"]').click();
      const sQ = await phase(t, 'question');
      assert.equal(sQ.question.purpose, 'jury', 'question purpose is jury');
      assert.equal(sQ.question.category, 'History', `Face the jury draws History question (got ${sQ.question.category})`);

      await maybeShot(page, `s104-jury-question-${t.viewport}`);

      // Reload mid-question and Continue -> restoreDecision restores the exact History jury question
      const qId = sQ.question.id;
      await t.reload();
      await page.locator('#scene-title [data-act="continue-trail"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'question' && s.question?.id === qId, 4000, 'reloaded History jury question');
      const sReload = await t.state();
      assert.equal(sReload.question.category, 'History', 'reloaded Grand Jury question stays History');
      assert.equal(sReload.question.purpose, 'jury', 'reloaded Grand Jury question keeps jury purpose');

      // Miss -> cold-steam feedback + next-turn sit-out preserved
      const chillBefore = sReload.ui?.fx?.chill || 0;
      await t.game('act', 'answer', 'wrong');
      const sFb = await phase(t, 'feedback');
      assert.equal(sFb.trail.players[0].skip, true, 'missing Grand Jury History question sets skip=true');
      assert.equal(sFb.ui?.fx?.chill, chillBefore + 1, 'missing Grand Jury triggers cold-steam feedback');
      await t.game('act', 'continue');
      await phase(t, 'skipped');
      const sRoll = await phase(t, 'roll', 4000);
      assert.equal(sRoll.trail.players[0].skip, false, 'sit-out consumed cleanly');

      // How to play Special spaces matches History
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'help scene');
      const helpText = await page.locator('#scene-help').innerText();
      assert.match(helpText, /Grand Jury:\s*miss a History question and lose a turn/i, 'How to play states History for Grand Jury');
      assert.doesNotMatch(helpText, /Grand Jury:\s*miss a Legends/i, 'How to play no longer says Legends for Grand Jury');
    },
  },
];
