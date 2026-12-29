// W10-B04 (W6-S3-03 / CD-WF6-38 / CD-WF1-12 / CD-WF1-13 / CD-WF6-09 / LEGACY-CD-WF0-03 / LEGACY-CD-WF0-07):
// Zero-ticket Post Time skips the dead single-chip 0 wager modal and opens a direct House Purse
// question (+1 ticket on right, 0 lost on miss, never negative), sets t.pending = { kind: 'wager',
// wager: 0, housePurse: true }, allowlists housePurse in save.js restoreDecision() strictly when
// pd.housePurse === true && q.wager === 0 && available === 0 (blocking spoofing by funded or
// lifeline-using players), renders accurate House Purse stakes wording in ui.js, and leaves
// funded (> 0 tickets) Post Time 0..wagerCap chips and 'No wager, no loss' unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, moveTo, phase } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const SAVE_KEY = 'hs-trivia-v1';
const node = (name, run) => ({ name, node: true, run });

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

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function reloadAndContinue(t) {
  await t.page.reload();
  await t.page.locator('[data-act="continue-trail"]').click();
  return t.state();
}

export const tests = [
  node('W6-S3-03 post_time_zero_ticket_recovery_purse (Node): 0-ticket House Purse settlement across easy/medium/hard, AI symmetry, and save.js restoreDecision() tamper resistance', () => {
    const r = inNode(`
      const Game = await imp('game.js');
      const { restoreDecision } = await imp('save.js');
      const { makeRng } = await imp('util.js');
      const { G } = Game;

      const noop = () => {};
      const capturedEvents = [];
      G.hooks = {
        ...G.hooks, update: noop, announce: noop, scene: noop, effect: noop, seen: noop,
        moveToken: (p, pth, cb) => cb(),
        save: (o) => { if (o?.events) capturedEvents.push(...o.events); },
      };

      function landWager(tickets, kind = 'human', level = 'medium', seed = 297) {
        G.rng = makeRng(seed);
        G.state = { scene: 'game', mode: 'trail', settings: { timer: 0, aiSpeed: 'fast', sound: false }, asked: [], question: null };
        Game.newTrail({ players: [{ kind, ...(kind === 'ai' ? { level } : {}) }], target: 4 });
        const t = G.state.trail, p = Game.cur();
        p.tickets = tickets;
        p.node = 22;
        t.phase = 'choose';
        t.roll = 1;
        t.dests = [{ node: 23, path: [22, 23] }];
        t.sel = 0;
        Game.choose(23);
        return { t, p, q: G.state.question };
      }

      // 1. Human at 0 tickets opens House Purse directly and settles +1 across easy, medium, hard (never +2 on hard).
      const rightOutcomes = {};
      for (const diff of ['easy', 'medium', 'hard']) {
        capturedEvents.length = 0;
        const { t, p, q } = landWager(0, 'human', 'medium', 297);
        const before = { phase: t.phase, pending: structuredClone(t.pending), purpose: q?.purpose, wager: q?.wager, housePurse: q?.housePurse };
        if (q) q.difficulty = diff;
        Game.answer('correct');
        rightOutcomes[diff] = {
          before,
          ticketsAfter: p.tickets,
          outcome: q?.outcome?.slice() || [],
          wagerAchEvents: capturedEvents.filter((e) => e.ev === 'wager').length,
        };
      }

      // 2. Human at 0 tickets missing or timing out loses 0 tickets (never negative).
      const missOutcomes = {};
      for (const mode of ['wrong', 'timeout']) {
        const { p, q } = landWager(0, 'human', 'medium', 301);
        Game.answer(mode);
        missOutcomes[mode] = { ticketsAfter: p.tickets, outcome: q?.outcome?.slice() || [] };
      }

      // 3. Human at 3 tickets still enters phase='wager' and choosing 0 pays 0 ('No wager, no loss').
      const funded = landWager(3, 'human', 'medium', 297);
      const fundedPhase = funded.t.phase;
      Game.setWager(0);
      const fundedZeroQ = { wager: G.state.question?.wager, housePurse: G.state.question?.housePurse };
      Game.answer('correct');
      const fundedZeroRight = { ticketsAfter: funded.p.tickets, outcome: G.state.question?.outcome?.slice() || [] };

      // 4. AI at 0 tickets skips phase='wager', enters House Purse directly, and gets +1 on right / 0 on wrong.
      const aiRight = landWager(0, 'ai', 'medium', 401);
      Game.stopAI();
      const aiRightBefore = { phase: aiRight.t.phase, pending: structuredClone(aiRight.t.pending), housePurse: aiRight.q?.housePurse };
      Game.answer('correct');
      const aiRightTickets = aiRight.p.tickets;

      const aiWrong = landWager(0, 'ai', 'medium', 402);
      Game.stopAI();
      Game.answer('wrong');
      const aiWrongTickets = aiWrong.p.tickets;

      // 5. save.js restoreDecision() verification & anti-spoofing matrix.
      const makeSnapshot = ({ tickets, pending, qOverrides = {} }) => {
        const { t, q } = landWager(0, 'human', 'medium', 505);
        const snap = JSON.parse(JSON.stringify({ ...t, question: q }));
        snap.players[0].tickets = tickets;
        snap.pending = pending;
        Object.assign(snap.question, qOverrides);
        return snap;
      };

      // (a) Genuine mid-House-Purse save restores housePurse: true.
      const snapGenuine = makeSnapshot({ tickets: 0, pending: { kind: 'wager', wager: 0, housePurse: true } });
      const resGenuine = restoreDecision(snapGenuine, Game);

      // (b) Funded player (tickets=3, available=3) spoofing housePurse=true gets housePurse stripped.
      const snapFundedSpoof = makeSnapshot({ tickets: 3, pending: { kind: 'wager', wager: 0, housePurse: true }, qOverrides: { wager: 0, housePurse: true } });
      const resFundedSpoof = restoreDecision(snapFundedSpoof, Game);

      // (c) Player with tickets=0 AFTER buying a 2-ticket lifeline (available=2 != 0) spoofing housePurse gets stripped.
      const snapHintBase = makeSnapshot({ tickets: 0, pending: { kind: 'wager', wager: 0, housePurse: true } });
      const wrongs = [0, 1, 2, 3].filter((i) => i !== snapHintBase.question.correctIndex).slice(0, 2);
      snapHintBase.question.removed = wrongs;
      const resHintSpoof = restoreDecision(snapHintBase, Game);

      // (d) 0-ticket save with q.housePurse=true but pending lacking housePurse: true gets stripped.
      const snapNoPendingFlag = makeSnapshot({ tickets: 0, pending: { kind: 'wager', wager: 0 }, qOverrides: { wager: 0, housePurse: true } });
      const resNoPendingFlag = restoreDecision(snapNoPendingFlag, Game);

      // (e) Missing t.pending altogether rejects restoreDecision (returns null).
      const snapNullPending = makeSnapshot({ tickets: 0, pending: null });
      const resNullPending = restoreDecision(snapNullPending, Game);

      console.log(JSON.stringify({
        rightOutcomes,
        missOutcomes,
        fundedPhase,
        fundedZeroQ,
        fundedZeroRight,
        aiRightBefore,
        aiRightTickets,
        aiWrongTickets,
        restore: {
          genuine: resGenuine ? { wager: resGenuine.question.wager, housePurse: resGenuine.question.housePurse } : null,
          fundedSpoof: resFundedSpoof ? { wager: resFundedSpoof.question.wager, housePurse: resFundedSpoof.question.housePurse, pendingFlag: snapFundedSpoof.pending?.housePurse } : null,
          hintSpoof: resHintSpoof ? { wager: resHintSpoof.question.wager, housePurse: resHintSpoof.question.housePurse, pendingFlag: snapHintBase.pending?.housePurse } : null,
          noPendingFlag: resNoPendingFlag ? { wager: resNoPendingFlag.question.wager, housePurse: resNoPendingFlag.question.housePurse } : null,
          nullPending: resNullPending,
        },
      }));
    `);

    for (const diff of ['easy', 'medium', 'hard']) {
      const o = r.rightOutcomes[diff];
      assert.equal(o.before.phase, 'question', `0-ticket ${diff}: opens question directly without wager modal`);
      assert.deepEqual(o.before.pending, { kind: 'wager', wager: 0, housePurse: true }, `0-ticket ${diff}: sets t.pending`);
      assert.equal(o.before.purpose, 'wager', `0-ticket ${diff}: purpose is wager`);
      assert.equal(o.before.wager, 0, `0-ticket ${diff}: wager is 0`);
      assert.equal(o.before.housePurse, true, `0-ticket ${diff}: housePurse flag is true`);
      assert.equal(o.ticketsAfter, 1, `0-ticket ${diff}: right pays exact +1 ticket (never double on hard)`);
      assert.deepEqual(o.outcome, ['House purse: +1 ticket'], `0-ticket ${diff}: outcome wording exact`);
      assert.equal(o.wagerAchEvents, 0, `0-ticket ${diff}: does not emit wager achievement event`);
    }
    for (const mode of ['wrong', 'timeout']) {
      assert.equal(r.missOutcomes[mode].ticketsAfter, 0, `0-ticket ${mode}: balance stays 0`);
      assert.deepEqual(r.missOutcomes[mode].outcome, ['No wager, no loss'], `0-ticket ${mode}: miss wording exact`);
    }
    assert.equal(r.fundedPhase, 'wager', '3-ticket arrival still opens wager phase');
    assert.equal(r.fundedZeroQ.wager, 0, '3-ticket deliberate 0 wager sets wager=0');
    assert.ok(!r.fundedZeroQ.housePurse, '3-ticket deliberate 0 wager does NOT set housePurse');
    assert.equal(r.fundedZeroRight.ticketsAfter, 3, '3-ticket deliberate 0 wager right pays 0');
    assert.deepEqual(r.fundedZeroRight.outcome, ['No wager, no loss'], '3-ticket deliberate 0 wager keeps No wager, no loss');

    assert.equal(r.aiRightBefore.phase, 'question', 'AI at 0 tickets opens House Purse directly');
    assert.equal(r.aiRightBefore.housePurse, true, 'AI at 0 tickets sets housePurse');
    assert.equal(r.aiRightTickets, 1, 'AI at 0 tickets earns +1 on right');
    assert.equal(r.aiWrongTickets, 0, 'AI at 0 tickets stays at 0 on miss');

    assert.deepEqual(r.restore.genuine, { wager: 0, housePurse: true }, 'genuine mid-House-Purse save restores housePurse: true');
    assert.equal(r.restore.fundedSpoof?.wager, 0, 'funded spoof still restores valid 0-wager question');
    assert.equal(r.restore.fundedSpoof?.housePurse, undefined, 'funded spoof strips housePurse');
    assert.equal(r.restore.fundedSpoof?.pendingFlag, undefined, 'funded spoof clears pending.housePurse');
    assert.equal(r.restore.hintSpoof?.housePurse, undefined, 'lifeline-using (available=2) spoof strips housePurse');
    assert.equal(r.restore.hintSpoof?.pendingFlag, undefined, 'lifeline-using spoof clears pending.housePurse');
    assert.equal(r.restore.noPendingFlag?.housePurse, undefined, 'missing pending.housePurse strips question.housePurse');
    assert.equal(r.restore.nullPending, null, 'missing t.pending fails restoreDecision cleanly');
  }),

  {
    name: 'W6-S3-03 post_time_zero_ticket_recovery_purse (Browser): 0-ticket House Purse direct question, UI stakes copy, mid-question reload + settlement, and 3-ticket chip preservation',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // 1. 0-ticket landing on Oaklawn Post Time (node 23) opens direct House Purse question + survives reload + pays +1 on right.
      await soloGame(t, { seed: 297, settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true } });
      await t.game('setState', { trail: { players: [{ tickets: 0 }] } });
      await moveTo(t, 22, 1, 23);
      const hp = await phase(t, 'question');
      t.equal(await t.page.locator('.chips [data-act="wager"]').count(), 0, 'no single-chip 0 wager modal shown');
      t.equal(hp.question.purpose, 'wager', 'question purpose is wager');
      t.equal(hp.question.wager, 0, 'wager is 0');
      t.equal(hp.question.housePurse, true, 'housePurse flag active');
      t.equal(hp.trail.pending, { kind: 'wager', wager: 0, housePurse: true }, 't.pending carries housePurse for reload');

      const purposeText = (await t.page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(purposeText.includes('Post Time · house purse: +1 ticket if right · 0 risked'), `House Purse stakes copy exact (got "${purposeText}")`);
      t.expect(!/reserved|pays double/i.test(purposeText), `House Purse omits stale reserved/double copy ("${purposeText}")`);
      t.equal(await t.page.locator('#modal .qcard').evaluate((el) => el.scrollWidth > el.clientWidth + 1), false, 'no horizontal overflow on House Purse card');
      await saveProof(t, `w10b04-s303-house-purse-${t.viewport}`);

      // Reload mid-House-Purse question -> exact same question restored with housePurse: true!
      const reloaded = await reloadAndContinue(t);
      t.equal(reloaded.trail.phase, 'question', 'reload restores open House Purse question');
      t.equal(reloaded.question.id, hp.question.id, 'reload restores exact same question ID');
      t.equal(reloaded.question.wager, 0, 'reload preserves wager: 0');
      t.equal(reloaded.question.housePurse, true, 'reload preserves housePurse: true');
      const reloadedPurpose = (await t.page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(reloadedPurpose.includes('Post Time · house purse: +1 ticket if right · 0 risked'), `reloaded copy stays House Purse ("${reloadedPurpose}")`);

      // Answer right -> +1 ticket (0 -> 1) and persists across reload!
      await t.game('act', 'answer', 'correct');
      const afterRight = await t.state();
      t.equal(afterRight.trail.players[0].tickets, 1, 'correct House Purse awards +1 ticket');
      t.expect((await t.page.locator('#modal').innerText()).includes('House purse: +1 ticket'), 'feedback shows House purse: +1 ticket');
      const savedAfterRight = await t.page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      t.equal(savedAfterRight.trail.players[0].tickets, 1, 'saved balance persisted as 1');
      await t.game('act', 'continue');

      // 2. 0-ticket landing on Post Time (node 23) answering wrong keeps 0 tickets (never negative).
      await t.game('setState', { trail: { players: [{ tickets: 0 }] } });
      await moveTo(t, 22, 1, 23);
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      const afterWrong = await t.state();
      t.equal(afterWrong.trail.players[0].tickets, 0, 'missed House Purse keeps 0 tickets (never negative)');
      t.expect((await t.page.locator('#modal').innerText()).includes('No wager, no loss'), 'miss feedback shows No wager, no loss');
      await t.game('act', 'continue');

      // 3. 3-ticket arrival still opens wager modal with chips 0..3 and pays 0 when 0 is chosen deliberately.
      await t.game('setState', { trail: { players: [{ tickets: 3 }] } });
      await moveTo(t, 22, 1, 23);
      const funded = await phase(t, 'wager');
      t.equal(funded.trail.phase, 'wager', '3-ticket arrival opens normal wager modal');
      const chips = await t.page.locator('.chips [data-act="wager"]').allInnerTexts();
      t.equal(chips.map((x) => x.trim()), ['0', '1', '2', '3'], '3-ticket modal offers chips 0..3');
      const chip0 = t.page.locator('.chips [data-act="wager"][data-arg="0"]');
      if (t.viewport === 'mobile') await chip0.tap(); else await chip0.click();
      const deliberateZero = await phase(t, 'question');
      t.equal(deliberateZero.question.wager, 0, 'deliberate 0 sets wager: 0');
      t.expect(!deliberateZero.question.housePurse, 'deliberate 0 on funded arrival does NOT enable housePurse');
      const zeroPurpose = (await t.page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(zeroPurpose.includes('wager: 0 tickets reserved · 3 free'), `deliberate 0 keeps reserved/free copy ("${zeroPurpose}")`);
      await t.game('act', 'answer', 'correct');
      t.equal((await t.state()).trail.players[0].tickets, 3, 'deliberate 0 right awards 0 tickets');
      t.expect((await t.page.locator('#modal').innerText()).includes('No wager, no loss'), 'deliberate 0 right shows No wager, no loss');
    },
  },
];
