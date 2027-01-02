// WF-7 Wave 16 Batch W16-B02 regression tests for W6-S6-01 (merged W6-S1-01, W6-S2-06, W6-S3-03, W6-S5-04; CD-WF6-66, CD-WF6-69):
// 1. Non-Trail scenes (Quick 10, Title, Setup, Trail Record, clean Win) show neutral crash copy ('Back to title'
//    without 'save your trip'), clear quiz/question/mode/stale saveConflict on crash-quit, skip commitSnapshot/
//    reportRecoveryFailure, preserve any saved Trail trip untouched, and clear stale turnSnap on clean goto('title')
//    and startQuiz().
// 2. Crashing over a docked Trail modal (#modal.dock) on desktop (1280x800) and mobile (390x844) strips 'dock',
//    applies 'blocking' covering the full viewport (inset: 0) with the scrim, keeps #board-tools inert via #stage
//    without writing #board-tools.inert directly (CD-WF6-69), commits the turn-start snapshot cleanly on
//    'Save & quit to title', and restores interactivity on Title and Continue.
// 3. Active Trail recovery preserves snapshot commits, still reports uncertain-recovery when an active Trail
//    genuinely lacks turnSnap, preserves pending unsaved Win finishes across goto('title')/crash-quit, and clears
//    stale pre-crash ui.saveConflict without suppressing genuine new recovery conflicts.
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, landOn, waitFor } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const SHOT_DIR = process.env.W16_B02_SHOT_DIR || '';

async function saveShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function tapOrClick(t, locator) {
  await locator.waitFor({ state: 'visible', timeout: 4000 });
  if (t.viewport === 'mobile') {
    await locator.scrollIntoViewIfNeeded();
    await locator.tap();
  } else {
    await locator.click();
  }
}

async function settle(page, frames = 3) {
  await page.evaluate((n) => new Promise((resolve) => {
    const step = (k) => (k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
    step(n);
  }), frames);
}

async function triggerErrorCrash(page) {
  await page.evaluate(() => window.dispatchEvent(new Event('error')));
  await page.locator('#modal [data-act="crash-quit"]').waitFor({ state: 'visible', timeout: 4000 });
  await settle(page, 2);
}

async function readCrashModal(page) {
  return page.evaluate(() => {
    const modal = document.querySelector('#modal');
    const quit = modal?.querySelector('[data-act="crash-quit"]');
    const reload = modal?.querySelector('[data-act="crash-reload"]');
    const stage = document.querySelector('#stage');
    const tools = document.querySelector('#board-tools');
    const zoom = document.querySelector('#btn-zoom');
    const mr = modal?.getBoundingClientRect().toJSON() || null;
    const zr = zoom?.getBoundingClientRect().toJSON() || null;
    const hitZoom = zr && zr.width > 0 && zr.height > 0
      ? document.elementFromPoint(zr.left + zr.width / 2, zr.top + zr.height / 2)
      : null;
    const mCS = modal ? getComputedStyle(modal) : null;
    return {
      hidden: !!modal?.hidden,
      hasBlocking: !!modal?.classList.contains('blocking'),
      hasDock: !!modal?.classList.contains('dock'),
      rect: mr,
      vw: innerWidth,
      vh: innerHeight,
      zIndex: mCS?.zIndex ?? null,
      bg: mCS?.backgroundColor ?? null,
      text: (modal?.textContent || '').replace(/\s+/g, ' ').trim(),
      quitText: (quit?.textContent || '').trim(),
      reloadText: (reload?.textContent || '').trim(),
      stageInert: !!stage?.inert,
      toolsOwnInert: !!tools?.inert,
      toolsInertAncestor: tools?.closest('[inert]')?.id || null,
      zoomHitBySelf: !!(zoom && hitZoom && (zoom === hitZoom || zoom.contains(hitZoom))),
    };
  });
}

async function readTitleNotices(page) {
  return page.evaluate(() => ({
    toast: (document.querySelector('#toast')?.textContent || '').trim(),
    warns: [...document.querySelectorAll('#scene-title .save-warn')].map((el) => (el.textContent || '').trim()),
    live: (document.querySelector('#live')?.textContent || '').trim(),
    hasContinue: !!document.querySelector('#scene-title [data-act="continue-trail"]'),
    modalHidden: !!document.querySelector('#modal')?.hidden,
    conflictBtn: !!document.querySelector('#modal [data-act="save-conflict-title"]'),
  }));
}

async function installSaveSpy(page) {
  await page.evaluate((key) => {
    if (!window.__origSetItemW16) window.__origSetItemW16 = Storage.prototype.setItem;
    window.__trailSaveWrites = 0;
    Storage.prototype.setItem = function (k, v) {
      if (k === key) window.__trailSaveWrites++;
      return window.__origSetItemW16.call(this, k, v);
    };
  }, KEY);
}

async function uninstallSaveSpy(page) {
  await page.evaluate(() => {
    if (window.__origSetItemW16) {
      Storage.prototype.setItem = window.__origSetItemW16;
      delete window.__origSetItemW16;
    }
  });
}

async function setCleanWin(t, seed = 1605) {
  await soloGame(t, { seed, target: 4, settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
  const s0 = await t.state();
  const tower = s0.board.tower;
  const stamps = ['History', 'Springs', 'Nature', 'Culture'];
  await t.game('setState', { trail: { players: [{ node: tower - 1, stamps, tickets: 6 }] } });
  await t.game('act', 'roll', 1);
  await phase(t, 'choose');
  await t.game('act', 'choose', tower);
  await t.game('act', 'finishAnim');
  await phase(t, 'summit');
  await t.game('act', 'continue');
  await phase(t, 'question');
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback');
  await t.game('act', 'continue');
  await waitFor(t, (s) => s.scene === 'win' && s.trail?.phase === 'over' && s.trail?.winner === 0, 5000, 'clean Win screen');
}

export const tests = [
  {
    name: 'W6-S6-01 non-Trail scenes (Quick 10, Title, Setup, Record, clean Win) and post-Trail solo crash use neutral Back to title copy with zero false recovery errors',
    async run(t) {
      const page = t.page;
      await page.evaluate(() => localStorage.clear());

      // 1. Start a Trail Game, advance one turn so a confirmed save exists, then exit cleanly via goto('title').
      await soloGame(t, { seed: 1601, target: 4, settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      const s0 = await t.state();
      const pc = s0.board.types.indexOf('postcard');
      await landOn(t, pc);
      await phase(t, 'postcard');
      await t.game('act', 'continue');
      await phase(t, 'roll');
      const trailRound = (await t.state()).trail.round;
      t.expect(trailRound >= 2, `Trail advanced past Turn 1 (round=${trailRound})`);

      // Exit cleanly to Title through the Pause Menu -> Save & quit to title (calls goto('title')).
      await t.game('act', 'ui', 'goto', 'title');
      await waitFor(t, (s) => s.scene === 'title', 4000, 'clean Trail exit to Title');
      const savedBefore = await page.evaluate((k) => localStorage.getItem(k), KEY);
      t.expect(!!savedBefore && JSON.parse(savedBefore).trail?.round >= 2, 'confirmed Trail save exists on Title');

      // 2. Verify non-Trail scenes: Quick 10 (after post-Trail clean exit -> tests stale turnSnap clear too),
      //    Title, Setup, and Trail Record.
      const cases = [
        {
          label: 'quick-after-trail',
          enter: async () => {
            await t.game('act', 'ui', 'quick');
            await waitFor(t, (s) => s.scene === 'quiz' && !!s.quiz && !!s.question, 4000, 'Quick 10 opened');
          },
          shot: true,
        },
        {
          label: 'title',
          enter: async () => {
            await waitFor(t, (s) => s.scene === 'title', 4000, 'Title scene');
          },
        },
        {
          label: 'setup',
          enter: async () => {
            await t.game('act', 'ui', 'goto', 'setup');
            await waitFor(t, (s) => s.scene === 'setup', 4000, 'Setup scene');
          },
        },
        {
          label: 'record',
          enter: async () => {
            await t.game('act', 'ui', 'goto', 'record');
            await waitFor(t, (s) => s.scene === 'record', 4000, 'Trail Record scene');
          },
        },
      ];

      const savedTrailBefore = JSON.stringify(JSON.parse(savedBefore).trail);

      try {
        for (const c of cases) {
          await c.enter();
          const rawBeforeCrash = await page.evaluate((k) => localStorage.getItem(k), KEY);
          await installSaveSpy(page);
          await triggerErrorCrash(page);
          const m = await readCrashModal(page);
          t.equal(m.hasBlocking, true, `${c.label}: crash modal has .blocking`);
          t.equal(m.hasDock, false, `${c.label}: crash modal lacks .dock`);
          t.equal(m.quitText, 'Back to title', `${c.label}: button says Back to title`);
          t.expect(!/save your trip/i.test(m.text), `${c.label}: modal prose omits Trail save claim (${m.text})`);
          t.expect(/go back to the title/i.test(m.text), `${c.label}: modal prose offers neutral title return (${m.text})`);
          if (c.shot) await saveShot(page, `w16b02-quiz-crash-${t.viewport}`);

          await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
          const st = await waitFor(t, (s) => s.scene === 'title' && !s.ui.crash, 4000, `${c.label}: crash-quit returned to Title`);
          const writes = await page.evaluate(() => window.__trailSaveWrites);
          await uninstallSaveSpy(page);

          t.equal(writes, 0, `${c.label}: zero Trail save writes during non-Trail recovery`);
          t.equal(st.quiz, null, `${c.label}: G.state.quiz cleared to null`);
          t.equal(st.question, null, `${c.label}: G.state.question cleared to null`);
          t.equal(st.mode, null, `${c.label}: G.state.mode cleared to null`);
          t.equal(st.trail, null, `${c.label}: G.state.trail is null`);

          const notices = await readTitleNotices(page);
          t.equal(notices.toast, '', `${c.label}: zero recovery-failure toast`);
          t.equal(notices.warns.filter((w) => /could not save|recovery/i.test(w)).length, 0, `${c.label}: zero recovery-failure .save-warn banner`);
          t.expect(!/could not save/i.test(notices.live), `${c.label}: zero recovery-failure live-region error`);
          t.equal(notices.hasContinue, true, `${c.label}: saved Trail trip still available on Title`);
          const rawAfter = await page.evaluate((k) => localStorage.getItem(k), KEY);
          t.equal(rawAfter, rawBeforeCrash, `${c.label}: localStorage bytes untouched by crash-quit`);
          t.equal(JSON.stringify(JSON.parse(rawAfter).trail), savedTrailBefore, `${c.label}: saved Trail trip intact`);
        }
      } finally {
        await uninstallSaveSpy(page);
      }

      // 3. Clean Win screen (trail.phase === 'over', winner !== null, finish already saved): neutral Back to title copy.
      await setCleanWin(t, 1605);
      await triggerErrorCrash(page);
      const winM = await readCrashModal(page);
      t.equal(winM.quitText, 'Back to title', 'clean Win crash shows Back to title');
      t.expect(!/save your trip/i.test(winM.text), `clean Win crash omits Trail save claim (${winM.text})`);
      await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
      await waitFor(t, (s) => s.scene === 'title' && !s.ui.crash, 4000, 'clean Win crash-quit returned to Title');
      const winNotices = await readTitleNotices(page);
      t.equal(winNotices.toast, '', 'clean Win crash-quit emits zero failure toast');
      t.equal(winNotices.warns.filter((w) => /could not save|recovery/i.test(w)).length, 0, 'clean Win crash-quit emits zero failure banner');
    },
  },
  {
    name: 'W6-S6-01 crash over docked Trail modal strips #modal.dock, centers full-viewport blocking scrim, isolates #board-tools via #stage, and commits snapshot cleanly',
    async run(t) {
      const page = t.page;
      await page.evaluate(() => localStorage.clear());

      await soloGame(t, { seed: 1602, target: 4, settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      const s0 = await t.state();
      const catNode = s0.board.types.indexOf('cat');
      await landOn(t, catNode);
      await phase(t, 'question');
      await settle(page, 2);

      // Confirm docked Trail modal is active before crash.
      const before = await page.evaluate(() => ({
        hasDock: !!document.querySelector('#modal')?.classList.contains('dock'),
        hasBlocking: !!document.querySelector('#modal')?.classList.contains('blocking'),
        stageInert: !!document.querySelector('#stage')?.inert,
        toolsInert: !!document.querySelector('#board-tools')?.inert,
      }));
      t.equal(before.hasDock, true, 'pre-crash: Trail question uses #modal.dock');
      t.equal(before.hasBlocking, false, 'pre-crash: #modal is not blocking');
      t.equal(before.stageInert, false, 'pre-crash: #stage is interactive');
      t.equal(before.toolsInert, false, 'pre-crash: #board-tools is interactive');

      // Trigger crash while #modal carries class 'dock'.
      await triggerErrorCrash(page);
      const during = await readCrashModal(page);
      await saveShot(page, `w16b02-dock-crash-${t.viewport}`);

      t.equal(during.hidden, false, 'during crash: #modal is visible');
      t.equal(during.hasBlocking, true, 'during crash: #modal has class blocking');
      t.equal(during.hasDock, false, 'during crash: #modal.dock was removed');
      t.equal(during.zIndex, '65', 'during crash: #modal.blocking z-index is 65');
      t.expect(during.rect.left <= 0.5 && during.rect.top <= 0.5 && during.rect.right >= during.vw - 0.5 && during.rect.bottom >= during.vh - 0.5,
        `during crash: #modal covers full viewport (rect=${JSON.stringify(during.rect)} vs ${during.vw}x${during.vh})`);
      t.equal(during.stageInert, true, 'during crash: #stage is inert via isolateSheet()');
      t.equal(during.toolsInertAncestor, 'stage', 'during crash: #board-tools is inert through ancestor #stage');
      t.equal(during.toolsOwnInert, false, 'CD-WF6-69: #board-tools.inert is NOT written directly by showCrash()');
      t.equal(during.zoomHitBySelf, false, 'during crash: #btn-zoom is blocked by scrim/inertness');
      t.equal(during.quitText, 'Save & quit to title', 'active Trail crash button says Save & quit to title');
      t.expect(/save your trip/i.test(during.text), 'active Trail crash copy promises to save trip');

      // Activate Save & quit to title -> snapshot commits cleanly, Title is interactive, Continue works.
      await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
      await waitFor(t, (s) => s.scene === 'title' && !s.ui.crash, 4000, 'docked crash-quit returned to Title');
      const after = await page.evaluate(() => ({
        stageInert: !!document.querySelector('#stage')?.inert,
        toolsInert: !!document.querySelector('#board-tools')?.inert,
        modalHidden: !!document.querySelector('#modal')?.hidden,
        saved: JSON.parse(localStorage.getItem('hs-trivia-v1') || 'null'),
      }));
      const notices = await readTitleNotices(page);
      t.equal(after.modalHidden, true, 'post-crash: #modal hidden on Title');
      t.equal(after.stageInert, false, 'post-crash: #stage inertness restored');
      t.equal(after.toolsInert, false, 'post-crash: #board-tools remains non-inert');
      t.equal(notices.toast, '', 'post-crash: zero recovery failure toast');
      t.equal(notices.warns.filter((w) => /could not save|recovery/i.test(w)).length, 0, 'post-crash: zero recovery failure banner');
      t.expect(!!after.saved?.trail && after.saved.trail.players[0].node === catNode, 'post-crash: snapshot committed with current node');

      // Continue the trip and confirm #board-tools is interactive again.
      await tapOrClick(t, page.locator('#scene-title [data-act="continue-trail"]'));
      await waitFor(t, (s) => s.scene === 'game' && !!s.trail, 4000, 'continued saved Trail cleanly');
      const resumedInert = await page.evaluate(() => ({
        stage: !!document.querySelector('#stage')?.inert,
        tools: !!document.querySelector('#board-tools')?.inert,
      }));
      t.equal(resumedInert.stage, false, 'resumed Trail: #stage interactive');
      t.equal(resumedInert.tools, false, 'resumed Trail: #board-tools interactive');
    },
  },
  {
    name: 'W6-S6-01 active Trail uncertain-recovery fallback, pending unsaved finish recovery, and stale pre-crash saveConflict cleanup',
    async run(t) {
      const page = t.page;
      await page.evaluate(() => localStorage.clear());

      // 1. Simulated active Trail genuinely lacking turnSnap -> still shows 'Save & quit to title' and reports uncertain-recovery.
      await page.evaluate(() => {
        const orig = JSON.stringify;
        let tripped = false;
        JSON.stringify = function (val, ...rest) {
          if (!tripped && val && typeof val === 'object' && Array.isArray(val.players)) {
            tripped = true;
            throw new Error('simulated snapshot serialize failure');
          }
          return orig.call(this, val, ...rest);
        };
        try {
          window.__game.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Ada' }], target: 4, seed: 1603 });
        } catch (e) { /* expected: trail created before saveTrail() could populate turnSnap */ }
        JSON.stringify = orig;
        window.__game.scene('game');
      });
      await waitFor(t, (s) => s.scene === 'game' && !!s.trail && s.trail.winner === null, 4000, 'active Trail with missing turnSnap');
      await triggerErrorCrash(page);
      const missingM = await readCrashModal(page);
      t.equal(missingM.quitText, 'Save & quit to title', 'active Trail missing turnSnap still shows Save & quit to title');
      await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
      await waitFor(t, (s) => s.scene === 'title' && !s.ui.crash, 4000, 'returned to Title after uncertain-recovery');
      const missingNotices = await readTitleNotices(page);
      t.expect(missingNotices.warns.some((w) => /Recovery could not save your trip/i.test(w)),
        `uncertain-recovery surfaces .save-warn (${JSON.stringify(missingNotices.warns)})`);
      t.expect(/Recovery could not save your trip/i.test(missingNotices.toast),
        `uncertain-recovery surfaces toast (${missingNotices.toast})`);

      // 2. Unsaved pending Win finish (CD-WF6-69): storage fails at Summit Win, goto('title') preserves turnSnap.finish,
      //    crash shows 'Save & quit to title', and restoring storage commits the pending finish cleanly.
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.waitForFunction(() => !!window.__game);
      await soloGame(t, { seed: 1604, target: 4, settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
      const s0 = await t.state();
      const tower = s0.board.tower;
      await t.game('setState', { trail: { players: [{ node: tower - 1, stamps: ['History', 'Springs', 'Nature', 'Culture'], tickets: 6 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', tower);
      await t.game('act', 'finishAnim');
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');

      // Block storage writes right before answering the Summit question so the Win finish becomes pending!
      await page.evaluate((key) => {
        window.__origSetItemPend = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (k === key) throw new Error('quota-pending-finish');
          return window.__origSetItemPend.call(this, k, v);
        };
      }, KEY);
      try {
        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.scene === 'win', 4000, 'Win screen with unsaved pending finish');
        // Leaving Win to Title via goto('title') must preserve pending unsaved finish.
        await t.game('act', 'ui', 'goto', 'title');
        await waitFor(t, (s) => s.scene === 'title', 4000, 'Title with pending unsaved finish');
        await triggerErrorCrash(page);
        const pendM = await readCrashModal(page);
        t.equal(pendM.quitText, 'Save & quit to title', 'pending unsaved finish keeps Save & quit to title');
        // Restore storage so crash-quit commits the pending Win finish!
        await page.evaluate(() => {
          if (window.__origSetItemPend) {
            Storage.prototype.setItem = window.__origSetItemPend;
            delete window.__origSetItemPend;
          }
        });
        await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
        await waitFor(t, (s) => s.scene === 'title' && !s.ui.crash, 4000, 'pending finish committed on crash-quit');
        const pendNotices = await readTitleNotices(page);
        t.expect(!/could not save|recovery/i.test(pendNotices.toast), `committed pending finish emits zero recovery error toast (${pendNotices.toast})`);
        t.equal(pendNotices.warns.filter((w) => /could not save|recovery/i.test(w)).length, 0, 'committed pending finish emits zero recovery error banner');
        const savedAfterPend = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);
        t.expect((savedAfterPend?.stats?.wins || 0) >= 1, `pending Win finish committed to stats.wins (${JSON.stringify(savedAfterPend?.stats)})`);
      } finally {
        await page.evaluate(() => {
          if (window.__origSetItemPend) {
            Storage.prototype.setItem = window.__origSetItemPend;
            delete window.__origSetItemPend;
          }
        });
      }

      // 3. Stale pre-crash ui.saveConflict never traps recovered Title behind saveConflictHTML().
      const tabB = await page.context().newPage();
      try {
        await page.evaluate(() => localStorage.clear());
        await soloGame(t, { seed: 1606, target: 4, settings: { motion: 'reduced', seenCoach: true, sound: false, timer: 0 } });
        const rawTabA = await page.evaluate((k) => localStorage.getItem(k), KEY);
        await tabB.goto(page.url());
        await tabB.waitForFunction(() => !!window.__game);
        await tabB.evaluate(() => {
          window.__game.setState({ settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false } });
          window.__game.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'OtherTab' }], target: 4, seed: 1607 });
        });
        // Trigger conflict in Tab A -> ui.saveConflict becomes true and saveConflictHTML() opens.
        await page.evaluate(() => window.__game.act('roll', 1));
        await page.locator('#modal [data-act="save-conflict-title"]').waitFor({ state: 'visible', timeout: 4000 });
        // Restore storage back to Tab A's expected generation (or switch to a non-Trail crash scenario) so pre-crash
        // ui.saveConflict is stale when crash-quit runs — verifying crash-quit clears stale ui.saveConflict before commit!
        await page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [KEY, rawTabA]);
        await triggerErrorCrash(page);
        await tapOrClick(t, page.locator('#modal [data-act="crash-quit"]'));
        await waitFor(t, (s) => s.scene === 'title' && !s.ui.crash, 4000, 'recovered to Title after stale pre-crash saveConflict');
        const afterStale = await readTitleNotices(page);
        t.equal(afterStale.modalHidden, true, 'stale pre-crash saveConflict cleared: #modal is hidden on Title');
        t.equal(afterStale.conflictBtn, false, 'stale pre-crash saveConflict does not trap Title behind saveConflictHTML()');
      } finally {
        await tabB.close();
      }
    },
  },
];
