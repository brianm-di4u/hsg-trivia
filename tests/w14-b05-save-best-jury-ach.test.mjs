// WF-7 Wave 14 Batch W14-B05 regression tests for W6-S6-01, W6-S3-02, W6-S3-01, and W6-S2-04:
// 1. W6-S6-01: store.walletRecovered initializes false, survives boot settleJournal() and Title
//    updateSettings() writes (CD-WF6-53), and resets cleanly in store.load(), store.commitTrail(),
//    and store.discardTrail() so Title no longer renders a stale negative-ticket recovery banner.
// 2. W6-S3-02: Additive sanitized bestByTimer buckets ('off'|'10'|'20'|'30' -> { quick, era })
//    preserve legacy best/bestMeta and quiz.js speed scoring (CD-WF6-52); Results displays
//    same-timer personal best context and Trail Record Best Quick 10 puts timer label in a
//    sibling <small> outside <strong>.
// 3. W6-S3-01: Correct Grand Jury answer awards bounded +1 ticket ('Case dismissed! +1 ticket'),
//    wrong answer keeps turn-skip, verbatim #jury-line and locked #panel cue stay intact, and
//    card/help rule wording reflects +1 ticket (CD-WF6-53, CD-WF6-60).
// 4. W6-S2-04: Trail Record Achievements list displays formatted Title and Passport Cover unlock
//    rewards (achUnlocks) for locked and earned rows without overflow on 320x568 or 1440x900.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSaveStore } from '../src/js/save.js';
import { ACHIEVEMENTS, COVERS, freshRecord } from '../src/js/record.js';
import { TOKEN_SHAPES, TOKEN_COLORS } from '../src/js/art.js';
import { H1, soloGame, landOn, phase, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';
const SHOT_DIR = process.env.W14_B05_SHOT_DIR || '';
const JURY_LINE = 'In 1946 a federal judge threw out almost a quarter of the poll tax receipts used in the primary, after GI reform candidates sued.';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

function makeMemoryStorage(initial = null) {
  const map = new Map();
  if (initial !== null) map.set(SAVE_KEY, JSON.stringify(initial));
  let serial = 0;
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
  };
  return {
    read: () => (map.has(SAVE_KEY) ? JSON.parse(map.get(SAVE_KEY)) : null),
    bad: () => map.get(SAVE_KEY + '.bad') || null,
    replace: (v) => { if (v === null) map.delete(SAVE_KEY); else map.set(SAVE_KEY, JSON.stringify(v)); },
    store: () => createSaveStore({ storage: () => storage, newGeneration: () => 'w14b05-gen-' + (++serial) }),
  };
}

function makeValidTrail(tickets = 3) {
  return {
    target: 6,
    round: 2,
    turn: 0,
    phase: 'roll',
    roll: null,
    rerolled: false,
    sel: 0,
    dests: [],
    pending: null,
    winner: null,
    log: ['Ada rolled a 2.'],
    players: [{
      id: 0,
      kind: 'human',
      name: 'Ada',
      node: 0,
      shape: TOKEN_SHAPES[0],
      color: TOKEN_COLORS[0],
      stamps: ['History'],
      tickets,
      skill: 0.4,
      correct: 1,
      answered: 1,
      streak: 1,
      bestStreak: 1,
      catStats: { History: [1, 1] },
      skip: false,
      lap: 0,
      rerolls: 0,
    }],
  };
}

function makeNegTicketSave(tickets = -3, withEightStampWin = false) {
  const rec = freshRecord();
  if (withEightStampWin) rec.ach['grand-tour'] = '2026-12-01';
  return {
    v: 1,
    settings: { sound: true, motion: 'reduced', seenCoach: true, timer: 0 },
    best: { quick: 0, era: {} },
    daily: { last: null, streak: 0, results: {} },
    trail: makeValidTrail(tickets),
    asked: [],
    rng: 123,
    ...rec,
  };
}

async function neighborOf(t, nodeId) {
  return t.page.evaluate((id) => {
    const s = window.__game.getState();
    for (let i = 0; i < s.board.nodes; i++) {
      if (i === id || s.board.types[i] === 'tower') continue;
      window.__game.setState({ trail: { phase: 'roll', roll: null, dests: [], rerolled: false, players: [{ node: i }] } });
      window.__game.act('roll', 1);
      if (window.__game.getState().trail.dests.includes(id)) return i;
    }
    return -1;
  }, nodeId);
}

export const tests = [
  {
    name: 'W6-S6-01 [node] wallet_recovered_lifecycle: initialized false, survives settleJournal & updateSettings, clears on commitTrail, discardTrail, and clean load',
    node: true,
    run() {
      // 1. Fresh store initializes walletRecovered === false before and after clean load.
      const fClean = makeMemoryStorage(null);
      const sClean = fClean.store();
      assert.equal(sClean.walletRecovered, false, 'createSaveStore initializes walletRecovered: false');
      assert.equal(sClean.load().ok, true);
      assert.equal(sClean.walletRecovered, false, 'clean load keeps walletRecovered: false');

      // 2. Negative tickets -> load() sets walletRecovered: true; settleJournal() and updateSettings() MUST preserve it (CD-WF6-53).
      const f = makeMemoryStorage(makeNegTicketSave(-3, true));
      const s = f.store();
      assert.equal(s.load().ok, true);
      assert.equal(s.walletRecovered, true, 'load() flags walletRecovered on negative tickets');
      assert.equal(s.data.trail.players[0].tickets, 0, 'negative tickets clamped to 0 in memory');

      const jr = s.settleJournal('2027-01-02');
      assert.equal(jr.ok, true);
      assert.equal(jr.changed, true, 'settleJournal wrote opened journal pages');
      assert.equal(s.walletRecovered, true, 'boot settleJournal() write MUST NOT clear unread walletRecovered');

      const sr = s.updateSettings({ sound: false });
      assert.equal(sr.ok, true);
      assert.equal(s.walletRecovered, true, 'Title updateSettings() write MUST NOT clear unread walletRecovered');

      // 3. Clean commitTrail() clears walletRecovered.
      const cr = s.commitTrail({ trail: makeValidTrail(4), asked: [], rng: 456 });
      assert.equal(cr.ok, true);
      assert.equal(s.walletRecovered, false, 'commitTrail() clears walletRecovered after clean save');

      // 4. discardTrail() clears walletRecovered.
      f.replace(makeNegTicketSave(-2, false));
      assert.equal(s.load().ok, true);
      assert.equal(s.walletRecovered, true, 're-seeded negative tickets sets walletRecovered: true');
      assert.equal(s.discardTrail(), true);
      assert.equal(s.walletRecovered, false, 'discardTrail() clears walletRecovered');

      // 5. Clean store.load() resets walletRecovered after repaired data is on disk.
      f.replace(makeNegTicketSave(-2, false));
      assert.equal(s.load().ok, true);
      assert.equal(s.walletRecovered, true);
      assert.equal(s.updateSettings({ sound: true }).ok, true); // persists clamped tickets: 0 without clearing unread flag
      assert.equal(s.walletRecovered, true, 'updateSettings still preserves unread walletRecovered');
      assert.equal(f.read().trail.players[0].tickets, 0, 'repaired tickets persisted to disk');
      assert.equal(s.load().ok, true);
      assert.equal(s.walletRecovered, false, 'subsequent clean store.load() resets walletRecovered to false');
    },
  },
  {
    name: 'W6-S6-01 wallet_recovered_banner_clears_after_commit: Title recovery banner survives settings toggle and clears after clean Trail commit',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      const seeded = makeNegTicketSave(-3, false);
      await page.evaluate(([k, sv]) => { localStorage.setItem(k, JSON.stringify(sv)); }, [SAVE_KEY, seeded]);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__game?.getState, null, { timeout: 6000 });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title scene');
      await settle(page);

      const warnBefore = (await page.locator('#scene-title .save-warn').innerText()).trim();
      assert.match(warnBefore, /negative ticket balance was restored to zero/i, `Title shows wallet recovery banner (got: ${warnBefore})`);

      // Toggle a setting on Title -> Settings -> Back; unread banner must survive updateSettings().
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 4000, 'settings scene');
      await page.locator('#scene-settings [data-key="set-sound-false"]').click();
      await page.locator('#scene-settings [data-act="back"]').first().click();
      await waitFor(t, (s) => s.scene === 'title', 4000, 'back to title');
      await settle(page);

      const warnAfterSet = (await page.locator('#scene-title .save-warn').innerText()).trim();
      assert.match(warnAfterSet, /negative ticket balance was restored to zero/i, `recovery banner survives Title settings edit (got: ${warnAfterSet})`);

      // Continue the recovered trip, commit a clean move/save, then return to Title -> banner must clear.
      await page.locator('#scene-title [data-act="continue-trail"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'roll', 4000, 'resumed trail');
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('scene', 'title');
      await waitFor(t, (s) => s.scene === 'title', 4000, 'returned to title after clean commit');
      await settle(page);

      const warnAfterCommit = await page.locator('#scene-title .save-warn').count();
      assert.equal(warnAfterCommit, 0, 'Title no longer displays stale wallet recovery banner after clean Trail commit');
    },
  },
  {
    name: 'W6-S3-02 [node] best_by_timer_buckets_and_sanitization: additive bestByTimer preserves legacy best/bestMeta and sanitizes malformed buckets',
    node: true,
    run() {
      const seeded = {
        v: 1,
        settings: { sound: true },
        best: { quick: 2600, era: { roaring: 2500 } },
        bestMeta: {
          quick: { right: 10, total: 10, timer: 30 },
          era: { roaring: { right: 10, total: 10, timer: 30 } },
        },
        daily: { last: null, streak: 0, results: {} },
        trail: null,
        ...freshRecord(),
      };
      const f = makeMemoryStorage(seeded);
      const s = f.store();
      assert.equal(s.load().ok, true);
      assert.equal(s.data.bestByTimer, undefined, 'legacy save without bestByTimer stays clean on load');

      // Complete an untimed Quick 10 scoring 2,420 (< 2,600 timed overall best).
      assert.equal(s.commitQuiz({ kind: 'quick', score: 2420, right: 10, total: 10, timer: 0 }).ok, true);
      let disk = f.read();
      assert.equal(disk.best.quick, 2600, 'legacy best.quick stays 2,600');
      assert.deepEqual(disk.bestMeta.quick, { right: 10, total: 10, timer: 30 }, 'legacy bestMeta.quick stays 30s');
      assert.equal(disk.bestByTimer?.off?.quick, 2420, 'additive bestByTimer.off.quick records 2,420');

      // A lower untimed run does not overwrite bestByTimer.off.quick.
      assert.equal(s.commitQuiz({ kind: 'quick', score: 1500, right: 7, total: 10, timer: 0 }).ok, true);
      assert.equal(f.read().bestByTimer.off.quick, 2420, 'lower untimed score does not lower bestByTimer.off.quick');

      // A lower 30s run inherits legacy 30s best (2,600) rather than recording a lower 30s bucket.
      assert.equal(s.commitQuiz({ kind: 'quick', score: 1800, right: 8, total: 10, timer: 30 }).ok, true);
      assert.equal(f.read().bestByTimer['30'].quick, 2600, 'bestByTimer["30"].quick respects known 30s legacy best');

      // Era Express untimed best tracks independently of timed Era best.
      assert.equal(s.commitQuiz({ kind: 'era', era: 'roaring', score: 2200, right: 10, total: 10, timer: 0 }).ok, true);
      disk = f.read();
      assert.equal(disk.best.era.roaring, 2500, 'legacy best.era.roaring stays 2,500');
      assert.equal(disk.bestByTimer.off.era.roaring, 2200, 'bestByTimer.off.era.roaring records 2,200');

      // Malformed bestByTimer is sanitized cleanly on read().
      f.replace({
        ...disk,
        bestByTimer: {
          off: { quick: 2420, era: { roaring: 2200, bad: -5, str: 'nope', tooLongEraKeyNameExceeds20: 999 } },
          '10': { quick: -10, era: {} },
          '20': 'corrupt',
          bogus: { quick: 9999, era: { roaring: 9999 } },
        },
      });
      assert.equal(s.load().ok, true);
      assert.deepEqual(s.data.bestByTimer, { off: { quick: 2420, era: { roaring: 2200 } } }, 'malformed bestByTimer sanitized on load');
    },
  },
  {
    name: 'W6-S3-02 solo_best_by_timer_ui: untimed Quick 10 records bestByTimer.off.quick, Results shows untimed best context, and Trail Record keeps timer in sibling <small> outside <strong>',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      const seeded = {
        v: 1,
        settings: { sound: false, motion: 'reduced', seenCoach: true, timer: 0 },
        best: { quick: 2600, era: {} },
        bestMeta: { quick: { right: 10, total: 10, timer: 30 }, era: {} },
        daily: { last: null, streak: 0, results: {} },
        trail: null,
        ...freshRecord(),
      };
      await page.evaluate(([k, sv]) => { localStorage.setItem(k, JSON.stringify(sv)); }, [SAVE_KEY, seeded]);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__game?.getState, null, { timeout: 6000 });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title scene');

      // Run a 10/10 untimed Quick 10.
      await t.game('newGame', { mode: 'quick', seed: 1405 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 4000, 'quick quiz started');
      for (let i = 0; i < 10; i++) {
        await t.game('act', 'answer', 'correct');
        await t.game('act', 'continue');
      }
      const resState = await waitFor(t, (s) => s.scene === 'results' && s.quiz?.done, 5000, 'results scene');
      await settle(page);

      const score = resState.quiz.score;
      assert.ok(score > 0 && score < 2600, `untimed 10/10 Quick 10 score ${score} is below 2,600 timed best`);
      const sv = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), SAVE_KEY);
      assert.equal(sv.best.quick, 2600, 'legacy best.quick remains 2,600');
      assert.deepEqual(sv.bestMeta.quick, { right: 10, total: 10, timer: 30 }, 'legacy bestMeta.quick stays 30s');
      assert.equal(sv.bestByTimer?.off?.quick, score, `bestByTimer.off.quick records untimed score ${score}`);

      const scoreLine = (await page.locator('#scene-results .score').innerText()).replace(/\s+/g, ' ').trim();
      const fmtScore = score.toLocaleString('en-US');
      assert.match(scoreLine, /personal best 2,600 \(10 of 10, 30 s timer\)/, `Results keeps overall best: ${scoreLine}`);
      assert.ok(scoreLine.includes(`no timer best ${fmtScore}`), `Results shows same-timer untimed best (${fmtScore}): ${scoreLine}`);
      await maybeShot(page, `w14b05-s302-results-${t.viewport}`);

      // Open Trail Record and verify Best Quick 10 row DOM structure.
      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene');
      await settle(page);

      const row = await page.evaluate(() => {
        const li = [...document.querySelectorAll('#scene-record .rec-list li')].find((el) => /Best Quick 10/.test(el.textContent || ''));
        if (!li) return null;
        li.scrollIntoView({ block: 'center' });
        const strong = li.querySelector('strong');
        const nextEl = strong?.nextElementSibling || null;
        const small = li.querySelector('small');
        const card = document.querySelector('#scene-record .record-card');
        return {
          strongText: strong?.textContent?.trim() || '',
          smallInsideStrong: !!strong?.querySelector('small'),
          nextTag: nextEl?.tagName || '',
          smallText: small?.textContent?.replace(/\s+/g, ' ').trim() || '',
          rowText: li.innerText.replace(/\s+/g, ' ').trim(),
          overflowX: card ? card.scrollWidth > card.clientWidth + 1 : false,
        };
      });
      assert.ok(row, 'Best Quick 10 row exists in Trail Record');
      assert.equal(row.strongText, '2,600', `<strong> stays exact formatted number '2,600' (got: ${row.strongText})`);
      assert.equal(row.smallInsideStrong, false, '<small> is NOT nested inside <strong> (CD-WF6-52)');
      assert.equal(row.nextTag, 'SMALL', '<small> is a direct sibling of <strong>');
      assert.match(row.smallText, /30 s timer/, `sibling <small> shows overall timer label (got: ${row.smallText})`);
      assert.ok(row.smallText.includes(`no timer ${fmtScore}`), `sibling <small> also surfaces untimed best (${fmtScore}): ${row.smallText}`);
      assert.equal(row.overflowX, false, 'Trail Record Best Quick 10 introduces zero horizontal overflow');
      await maybeShot(page, `w14b05-s302-record-${t.viewport}`);
    },
  },
  {
    name: 'W6-S3-01 grand_jury_dismissal_payoff_and_miss_skip: correct Grand Jury pays +1 ticket with verbatim #jury-line; wrong keeps skip-turn; Help & card wording align',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await soloGame(t, { seed: 14051, target: 6, players: [H1], settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: true } });
      await t.game('setState', { trail: { players: [{ tickets: 3, skip: false }] } });
      const s0 = await t.state();
      const jury16 = s0.board.types.indexOf('jury');
      assert.equal(jury16, 16, 'node 16 is Grand Jury');

      // Verify specialCue in Choose panel stays untouched ('Risk: miss = skip turn') per CD-WF6-60.
      const from = await neighborOf(t, jury16);
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], rerolled: false, pending: null, players: [{ node: from, tickets: 3, skip: false }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      const panelCue = await page.locator(`#panel .dest[data-arg="${jury16}"] .special-cue`).innerText();
      assert.equal(panelCue.trim(), 'Risk: miss = skip turn', 'locked #panel Grand Jury special cue preserved');

      // Land on Grand Jury -> check intro card verbatim #jury-line + rule wording.
      await t.game('act', 'choose', jury16);
      await phase(t, 'jury');
      await settle(page);
      const intro = await page.evaluate(() => ({
        rule: document.querySelector('#jury-rule')?.innerText?.replace(/\s+/g, ' ').trim() || '',
        line: document.querySelector('#jury-line')?.innerText?.replace(/\s+/g, ' ').trim() || '',
      }));
      assert.equal(intro.line, JURY_LINE, 'owner-approved #jury-line stays verbatim');
      assert.match(intro.rule, /\bHistory\b/i, `#jury-rule names History: ${intro.rule}`);
      assert.match(intro.rule, /\+1 ticket/i, `#jury-rule states +1 ticket payoff: ${intro.rule}`);

      // Face the jury -> check question purpose line, then answer correctly.
      await page.locator('#modal [data-act="proceed"]').click();
      await phase(t, 'question');
      const purpose = (await page.locator('#modal .purpose').innerText()).replace(/\s+/g, ' ').trim();
      assert.match(purpose, /Grand Jury/i);
      assert.match(purpose, /\+1 ticket/i, `question purpose mentions +1 ticket: ${purpose}`);

      await t.game('act', 'answer', 'correct');
      const fbWin = await phase(t, 'feedback');
      await settle(page);
      const outcomeWin = (await page.locator('#modal .outcome').innerText()).replace(/\s+/g, ' ').trim();
      assert.match(outcomeWin, /Case dismissed!\s*\+1 ticket/i, `feedback shows dismissal +1 ticket (got: ${outcomeWin})`);
      assert.equal(fbWin.trail.players[0].tickets, 4, 'tickets increase from 3 to 4 on Grand Jury dismissal');
      assert.equal(fbWin.trail.players[0].skip, false, 'p.skip remains false on Grand Jury dismissal');
      await maybeShot(page, `w14b05-s301-jury-win-${t.viewport}`);

      // Proceed to roll, then land on Grand Jury again with 3 tickets and answer incorrectly.
      await t.game('act', 'continue');
      await phase(t, 'roll');
      await t.game('setState', { trail: { players: [{ tickets: 3, skip: false }] } });
      await landOn(t, jury16);
      await phase(t, 'jury');
      await page.locator('#modal [data-act="proceed"]').click();
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      const fbMiss = await phase(t, 'feedback');
      assert.equal(fbMiss.trail.players[0].tickets, 3, 'tickets remain 3 on Grand Jury miss');
      assert.equal(fbMiss.trail.players[0].skip, true, 'p.skip becomes true on Grand Jury miss');

      // Proceed -> traveler sits out next turn ('skipped') cleanly, then resumes normal roll.
      await t.game('act', 'continue');
      await phase(t, 'skipped');
      await t.game('act', 'continue');
      const resumed = await phase(t, 'roll', 4000);
      assert.equal(resumed.trail.players[0].skip, false, 'sit-out consumed cleanly on resume');

      // How to play documents both History miss skip and right +1 ticket payoff.
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'help scene');
      const helpText = await page.locator('#scene-help').innerText();
      assert.match(helpText, /Grand Jury:\s*miss a History question and lose a turn;\s*right pays \+1 ticket/i, 'How to play documents Grand Jury risk and +1 ticket payoff');
    },
  },
  {
    name: 'W6-S2-04 trail_record_achievements_show_unlocks: locked and earned achievements show Title and Cover unlocks cleanly on 1440x900 and 320x568',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      if (t.viewport === 'mobile') await page.setViewportSize({ width: 320, height: 568 });
      else await page.setViewportSize({ width: 1440, height: 900 });

      const rec = freshRecord();
      rec.ach['first-stamp'] = '2027-01-01';
      rec.ach['first-summit'] = '2027-01-02';
      const seeded = {
        v: 1,
        settings: { sound: false, motion: 'reduced', seenCoach: true, timer: 0 },
        best: { quick: 0, era: {} },
        daily: { last: null, streak: 0, results: {} },
        trail: null,
        ...rec,
      };
      await page.evaluate(([k, sv]) => { localStorage.setItem(k, JSON.stringify(sv)); }, [SAVE_KEY, seeded]);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!window.__game?.getState, null, { timeout: 6000 });
      await waitFor(t, (s) => s.scene === 'title', 4000, 'title scene');

      await t.game('scene', 'record');
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene');
      await page.locator('#scene-record [data-key="jump-rec-ach"]').click();
      await settle(page);

      const expected = ACHIEVEMENTS.map((a) => {
        const cv = a.cover && COVERS.find((c) => c.id === a.cover);
        const unlock = [a.title && `Title: ${a.title}`, cv && `Cover: ${cv.name}`].filter(Boolean).join(' · ');
        return { id: a.id, name: a.name, earned: !!rec.ach[a.id], unlock };
      });

      const actual = await page.evaluate(() => {
        const card = document.querySelector('#scene-record .record-card');
        const rows = [...document.querySelectorAll('#scene-record .ach-list li')].map((li) => ({
          cls: li.className,
          name: li.querySelector('strong')?.textContent?.trim() || '',
          small: li.querySelector('small')?.textContent?.replace(/\s+/g, ' ').trim() || '',
          overflowX: li.scrollWidth > li.clientWidth + 1,
        }));
        return { rows, cardOverflowX: card ? card.scrollWidth > card.clientWidth + 1 : false };
      });

      assert.equal(actual.cardOverflowX, false, `Trail Record has zero horizontal overflow at ${t.viewport}`);
      assert.equal(actual.rows.length, expected.length, 'every achievement rendered');

      for (let i = 0; i < expected.length; i++) {
        const exp = expected[i], got = actual.rows[i];
        assert.equal(got.name, exp.name, `row ${i} name matches ${exp.name}`);
        assert.equal(got.overflowX, false, `row ${exp.id} wraps cleanly with zero horizontal overflow`);
        if (exp.unlock) {
          const prefix = exp.earned ? 'Unlocked' : 'Unlocks';
          assert.ok(got.small.includes(`${prefix} ${exp.unlock}`),
            `row ${exp.id} (${prefix}) displays '${prefix} ${exp.unlock}' (got: ${got.small})`);
        } else {
          assert.doesNotMatch(got.small, /Unlock/i, `row ${exp.id} without cosmetic reward omits Unlock label (got: ${got.small})`);
        }
      }

      await maybeShot(page, `w14b05-s204-ach-${t.viewport}`);
    },
  },
];
