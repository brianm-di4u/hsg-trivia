// W10-B02 (W6-S1-01): Separate AI third-person (naming p.name) and human second-person
// voice across finalLap(), answer(), verdict(), modalHTML(), and passportHTML(), including
// human-vs-AI Final Lap, duplicate landmark, Grand Jury, Vent/Wager/Warp/Summit modals,
// AI Passport tab, and 2-seat All-AI spectator Summit victory.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, neighborOf, phase, waitFor } from './helpers.mjs';
import { hash32 } from '../src/js/util.js';

const PROOF_DIR = process.env.W10_PROOF_DIR || '';
const SECOND_PERSON = /\b(?:you(?:['’](?:re|ve|ll|d))?|your(?:s|self)?)\b/i;
const STAMPS_4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function landCur(t, to, fromNode = null) {
  const s = await t.state();
  const from = fromNode ?? await neighborOf(t, to);
  const players = s.trail.players.map((_, i) => (i === s.trail.turn ? { node: from } : {}));
  await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players } });
  await t.game('act', 'stopAI');
  await t.game('act', 'roll', 1);
  const ch = await phase(t, 'choose');
  await t.game('act', 'stopAI');
  t.expect(ch.trail.dests.includes(to), `node ${to} reachable from ${from} with 1 (got ${ch.trail.dests.join(',')})`);
  await t.game('act', 'choose', to);
  await t.game('act', 'finishAnim');
  const res = await waitFor(t, (x) => x.trail.phase !== 'moving', 4000, 'move end');
  await t.game('act', 'stopAI');
  return res;
}

export const tests = [
  {
    name: 'W6-S1-01 ai_final_lap_third_person: Miss Promenade qualifying first names her opening her Mountain Trail without saying Your Mountain Trail is open while stating free Express rides',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await soloGame(t, {
        seed: 201,
        target: 4,
        players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false, theme: 'light' },
      });

      const s0 = await t.state();
      const missingNode = s0.board.landmarks['History']; // Arlington Hotel (node 21)
      await t.game('setState', {
        trail: {
          turn: 1,
          phase: 'roll',
          roll: null,
          dests: [],
          players: [
            { node: 0, stamps: ['Places & Landmarks'], tickets: 3 },
            { node: 0, stamps: ['Places & Landmarks', 'Food & Culture', 'Entertainment'], tickets: 4 },
          ],
        },
      });
      await t.game('act', 'stopAI');

      await landCur(t, missingNode);
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      await settle(page);

      const qPurpose = (await page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Miss Promenade/.test(qPurpose) && !/Answer to win/i.test(qPurpose) && !SECOND_PERSON.test(qPurpose),
        `AI landmark purpose uses third-person naming Miss Promenade: "${qPurpose}"`);

      await t.game('act', 'answer', 'correct');
      const fbState = await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      await settle(page);

      const lapText = (await page.locator('#modal .fb .lap').innerText()).replace(/\s+/g, ' ').trim();
      const logLine = fbState.trail.log.find((l) => /Final Lap/i.test(l)) || '';
      t.expect(/Miss Promenade/.test(lapText) && /Mountain Trail/i.test(lapText),
        `AI Final Lap banner names Miss Promenade opening Mountain Trail: "${lapText}"`);
      t.expect(!/Your Mountain Trail/i.test(lapText) && !SECOND_PERSON.test(lapText),
        `AI Final Lap banner never tells human Your Mountain Trail is open: "${lapText}"`);
      t.expect(/3 free Expresses/i.test(lapText),
        `AI Final Lap banner states trailing human free Express rides: "${lapText}"`);
      t.expect(!/Your Mountain Trail/i.test(logLine) && /Miss Promenade/.test(logLine),
        `AI Final Lap log line also names Miss Promenade in third person: "${logLine}"`);
      t.equal(fbState.trail.players[0].lap, 3, 'Human rival received 3 free Final Lap Express rides');
      await saveProof(t, `w10b02-s101-ai-final-lap-${t.viewport}`);
    },
  },
  {
    name: 'W6-S1-01 ai_turn_modals_and_all_ai_summit: zero second-person leakage across AI modals, miss verdicts, AI Passport tab, and All-AI Summit win',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await soloGame(t, {
        seed: 202,
        target: 4,
        players: [H1, { kind: 'ai', name: 'Doc Vapor', level: 'easy' }],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false, theme: 'light' },
      });
      const s0 = await t.state();
      const historyNode = s0.board.landmarks['History'];
      const juryNode = s0.board.types.indexOf('jury');
      const wagerNode = s0.board.types.indexOf('wager');
      const warpNode = s0.board.types.indexOf('warp');
      const ventNode = 3;
      const coldNode = 13;
      const tower = s0.board.tower;

      // 1. Duplicate landmark on AI turn + AI miss verdict (including hash slot 3 where human says "Next one's yours.")
      await t.game('setState', {
        trail: {
          turn: 1,
          phase: 'roll',
          roll: null,
          dests: [],
          players: [
            { node: 0, stamps: [], tickets: 3 },
            { node: 0, stamps: ['History'], tickets: 5 },
          ],
        },
      });
      await t.game('act', 'stopAI');
      await landCur(t, historyNode);
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      const dupPurpose = (await page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(dupPurpose) && !SECOND_PERSON.test(dupPurpose),
        `AI duplicate landmark avoids second person: "${dupPurpose}"`);

      // Force a wrong answer on a question whose verdict hash slot is 3 ("Next one's yours." for humans)
      let hitSlot3 = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        const curQ = (await t.state()).question;
        if (curQ && hash32('verdict:' + curQ.id) % 5 === 3) {
          hitSlot3 = true;
          await t.game('act', 'answer', 'wrong');
          await phase(t, 'feedback');
          await t.game('act', 'stopAI');
          const fb = await page.evaluate(() => ({
            verdict: document.querySelector('#modal .verdict')?.textContent?.trim() || '',
            wrongMark: document.querySelector('#modal .ans.wrong .mark')?.getAttribute('aria-label') || '',
          }));
          t.expect(!SECOND_PERSON.test(fb.verdict), `AI miss verdict (slot 3) avoids "Next one's yours": "${fb.verdict}"`);
          t.expect(!SECOND_PERSON.test(fb.wrongMark), `AI wrong answer mark aria-label avoids "your": "${fb.wrongMark}"`);
          break;
        }
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        await t.game('act', 'stopAI');
        await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], players: [{}, { node: 0, stamps: ['History'], tickets: 5 }] } });
        await t.game('act', 'stopAI');
        await landCur(t, historyNode);
        await phase(t, 'question');
        await t.game('act', 'stopAI');
      }
      t.equal(hitSlot3, true, 'exercised verdict hash slot 3 on an AI miss');

      // 2. Grand Jury modal, question purpose, and miss outcome on AI turn
      await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], players: [{}, { stamps: ['History'], tickets: 5, skip: false }] } });
      await t.game('act', 'stopAI');
      await landCur(t, juryNode);
      await phase(t, 'jury');
      await t.game('act', 'stopAI');
      await settle(page);
      const juryRule = (await page.locator('#modal #jury-rule').innerText()).replace(/\s+/g, ' ').trim();
      const juryLine = (await page.locator('#modal #jury-line').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(juryRule) && /grand jury/i.test(juryRule) && !SECOND_PERSON.test(juryRule),
        `AI Grand Jury modal uses third person: "${juryRule}"`);
      t.expect(/1946 a federal judge/i.test(juryLine), 'approved #jury-line stays untouched');
      await saveProof(t, `w10b02-s101-ai-jury-${t.viewport}`);

      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      const juryPurpose = (await page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(juryPurpose) && !SECOND_PERSON.test(juryPurpose),
        `AI Grand Jury purpose uses third person: "${juryPurpose}"`);
      await t.game('act', 'answer', 'wrong');
      await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      const juryOutcome = (await page.locator('#modal .outcome').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(juryOutcome) && !SECOND_PERSON.test(juryOutcome),
        `AI Grand Jury miss outcome uses third person: "${juryOutcome}"`);

      // 3. Steam Vent, Cold Spring, Wager, Time Warp (order/orderResult/warp), and Summit on AI turn
      for (const nodeId of [ventNode, coldNode]) {
        await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], players: [{}, { skip: false }] } });
        await t.game('act', 'stopAI');
        await landCur(t, nodeId);
        await phase(t, 'vent');
        await t.game('act', 'stopAI');
        const ventInfo = await page.evaluate(() => ({
          lead: document.querySelector('#modal .mcard > p:not(.fact)')?.textContent?.trim() || '',
          aria: document.querySelector('#modal .vent-compare')?.getAttribute('aria-label') || '',
        }));
        t.expect(/Doc Vapor/.test(ventInfo.lead) && !SECOND_PERSON.test(ventInfo.lead),
          `AI vent (${nodeId}) lead uses third person: "${ventInfo.lead}"`);
        t.expect(/Doc Vapor/.test(ventInfo.aria) && !SECOND_PERSON.test(ventInfo.aria),
          `AI vent (${nodeId}) compare aria-label uses third person: "${ventInfo.aria}"`);
      }

      await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], players: [{}, { tickets: 5, skip: false }] } });
      await t.game('act', 'stopAI');
      await landCur(t, wagerNode);
      await phase(t, 'wager');
      await t.game('act', 'stopAI');
      const wagerLead = (await page.locator('#modal .mcard > p').first().innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(wagerLead) && !SECOND_PERSON.test(wagerLead),
        `AI wager modal uses third person: "${wagerLead}"`);

      await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], players: [{}, { stamps: STAMPS_4.slice(), tickets: 5, skip: false }] } });
      await t.game('act', 'stopAI');
      await landCur(t, warpNode);
      await phase(t, 'order');
      await t.game('act', 'stopAI');
      const orderLead = (await page.locator('#modal .mcard > p').first().innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(orderLead) && !SECOND_PERSON.test(orderLead),
        `AI Time Warp order modal uses third person: "${orderLead}"`);
      await t.game('act', 'orderCorrect');
      await phase(t, 'orderResult');
      await t.game('act', 'stopAI');
      const orderResLead = (await page.locator('#modal .mcard > p').first().innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(orderResLead) && !SECOND_PERSON.test(orderResLead),
        `AI Time Warp orderResult uses third person: "${orderResLead}"`);
      await t.game('act', 'continue');
      await phase(t, 'warp');
      await t.game('act', 'stopAI');
      const warpLead = (await page.locator('#modal .mcard > p').first().innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(warpLead) && !SECOND_PERSON.test(warpLead),
        `AI Warp picker modal uses third person: "${warpLead}"`);

      // 4. AI Passport tab when AI is qualified off-spur -> never says "Your trail to the Mountain Tower is open"
      await t.game('setState', { trail: { turn: 1, phase: 'roll', roll: null, dests: [], players: [{}, { node: 0, stamps: STAMPS_4.slice(), tickets: 5 }] } });
      await t.game('act', 'stopAI');
      await t.game('act', 'ui', 'passport');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'AI passport open');
      const aiPpHint = (await page.locator('#modal .passport .hint').last().innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/Doc Vapor/.test(aiPpHint) && !SECOND_PERSON.test(aiPpHint),
        `AI Passport tab hint uses third person: "${aiPpHint}"`);
      await t.game('act', 'ui', 'close-modal');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'AI passport closed');

      // 5. 2-seat All-AI spectator trip reaching Summit victory
      await soloGame(t, {
        seed: 203,
        target: 4,
        players: [
          { kind: 'ai', name: 'The Professor', level: 'hard' },
          { kind: 'ai', name: 'Miss Promenade', level: 'medium' },
        ],
        settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0, passScreen: false, theme: 'light' },
      });
      await t.game('setState', {
        trail: {
          turn: 0,
          phase: 'roll',
          roll: null,
          dests: [],
          players: [
            { node: 68, stamps: STAMPS_4.slice(), tickets: 4 },
            { node: 0, stamps: ['History'], tickets: 3 },
          ],
        },
      });
      await t.game('act', 'stopAI');
      await landCur(t, tower, 68);
      await phase(t, 'summit');
      await t.game('act', 'stopAI');
      const summitVaneHint = (await page.locator('#modal .summit .vane-copy .hint').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/The Professor/.test(summitVaneHint) && !SECOND_PERSON.test(summitVaneHint),
        `All-AI Summit vane modal uses third person: "${summitVaneHint}"`);

      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'stopAI');
      const summitPurpose = (await page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/The Professor wins if right/.test(summitPurpose) && !/answer correctly to win/i.test(summitPurpose) && !SECOND_PERSON.test(summitPurpose),
        `All-AI Summit question purpose uses third person: "${summitPurpose}"`);

      await t.game('act', 'answer', 'correct');
      const allAiFb = await phase(t, 'feedback');
      await t.game('act', 'stopAI');
      await settle(page);

      const allAiOutcome = (await page.locator('#modal .outcome').innerText()).replace(/\s+/g, ' ').trim();
      const allAiLog = allAiFb.trail.log[0] || '';
      t.expect(/The Professor conquered the Mountain Tower!/.test(allAiOutcome) && !/You conquered/i.test(allAiOutcome) && !SECOND_PERSON.test(allAiOutcome),
        `All-AI Summit win outcome names The Professor instead of You: "${allAiOutcome}"`);
      t.expect(/The Professor conquered the Mountain Tower!/.test(allAiLog) && !/You conquered/i.test(allAiLog),
        `All-AI Summit win log names The Professor instead of You: "${allAiLog}"`);
      await saveProof(t, `w10b02-s101-all-ai-summit-${t.viewport}`);

      await t.game('act', 'continue');
      await waitFor(t, (s) => s.scene === 'win' && s.trail.phase === 'over', 4000, 'All-AI win scene');
      const winH2 = (await page.locator('#scene-win h2').innerText()).replace(/\s+/g, ' ').trim();
      t.expect(/The Professor conquered the Mountain Tower!/.test(winH2) && !SECOND_PERSON.test(winH2),
        `All-AI Win screen heading names The Professor: "${winH2}"`);
    },
  },
];
