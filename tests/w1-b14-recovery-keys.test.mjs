import assert from 'node:assert/strict';
import { createSaveStore, validTrail } from '../src/js/save.js';
import * as SaveMod from '../src/js/save.js';
import * as BoardMod from '../src/js/board.js';
import { TOKEN_SHAPES, TOKEN_COLORS } from '../src/js/art.js';
import { phase, waitFor } from './helpers.mjs';

const KEY = 'hs-trivia-v1';
const BAD_KEY = 'hs-trivia-v1.bad';
const VALID_FOUR = ['Places & Landmarks', 'History', 'Sports', 'People'];
const KNOWN_BEST = { quick: 1850, era: { frontier: 1400 } };
const KNOWN_SETTINGS = { sound: false, timer: 20, textScale: 1.15, motion: 'reduced', seenCoach: true, passScreen: false };

const rawOf = page => page.evaluate(k => localStorage.getItem(k), KEY);
const badOf = page => page.evaluate(k => localStorage.getItem(k), BAD_KEY);
const parsedOf = page => page.evaluate(k => { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; }, KEY);

function makePlayer(i, overrides = {}) {
  return {
    id: i,
    name: i === 0 ? 'Ada' : 'Burt',
    kind: 'human',
    level: 'medium',
    shape: TOKEN_SHAPES[i],
    color: TOKEN_COLORS[i],
    node: i === 0 ? 6 : 21,
    stamps: [],
    tickets: 5,
    rerolls: 0,
    skill: 0.35,
    skip: false,
    correct: 2,
    answered: 2,
    catStats: { History: [2, 2] },
    streak: 2,
    ...overrides,
  };
}

function makeSave(trailOverrides = {}, saveOverrides = {}) {
  const players = trailOverrides.players || [makePlayer(0, { stamps: VALID_FOUR.slice(), node: 6 })];
  return {
    v: 1,
    settings: { ...KNOWN_SETTINGS },
    best: JSON.parse(JSON.stringify(KNOWN_BEST)),
    daily: { last: '2026-11-10', streak: 2, results: { '2026-11-10': { score: 800, right: 5, marks: '1111100' } } },
    trailGeneration: 'gen-w1-b14-init',
    trail: {
      target: 4,
      qdiff: 'adaptive',
      round: 5,
      turn: 0,
      phase: 'roll',
      roll: null,
      rerolled: false,
      dests: [],
      sel: 0,
      players,
      pending: null,
      log: ['A saved trip waits.'],
      winner: null,
      lastTurnAt: 1700000000000,
      ...trailOverrides,
    },
    asked: ['hs-0001'],
    rng: 42,
    ...saveOverrides,
  };
}

async function setStorage(page, value, badValue = null) {
  await page.evaluate(([k, bk, v, bv]) => {
    localStorage.clear();
    if (v !== null) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    if (bv !== null) localStorage.setItem(bk, bv);
  }, [KEY, BAD_KEY, value, badValue]);
}

async function gotoFresh(t, { art = true } = {}) {
  const base = t.page.url().split('?')[0].split('#')[0];
  await t.page.goto(art ? base : `${base}?art=0`, { waitUntil: 'load' });
  await t.page.waitForFunction(() => !!window.__game, null, { timeout: 5000 });
}

async function activate(t, selector) {
  const el = t.page.locator(selector);
  await el.waitFor({ state: 'visible', timeout: 5000 });
  if (t.viewport === 'mobile') {
    await el.scrollIntoViewIfNeeded();
    await el.tap();
  } else {
    await el.click();
  }
}

async function rosterInfo(page) {
  return page.evaluate(() => {
    const items = [...document.querySelectorAll('#panel .players .pl')].map(li => {
      const img = li.querySelector('img.tok.pawn');
      const cv = li.querySelector('canvas.tok');
      return {
        on: li.classList.contains('on'),
        name: li.querySelector('.pname')?.textContent?.trim() || '',
        imgSrc: img ? img.getAttribute('src') : null,
        shape: cv ? cv.dataset.shape : (img ? img.getAttribute('src').match(/pawn-([a-z]+)\.webp/)?.[1] : null),
        tcolor: cv ? cv.dataset.tcolor : null,
      };
    });
    const turnImg = document.querySelector('#panel .turn img.tok.pawn');
    const turnCv = document.querySelector('#panel .turn canvas.tok');
    return {
      items,
      turnShape: turnCv ? turnCv.dataset.shape : (turnImg ? turnImg.getAttribute('src').match(/pawn-([a-z]+)\.webp/)?.[1] : null),
      turnColor: turnCv ? turnCv.dataset.tcolor : null,
      turnText: document.querySelector('#panel .turn')?.textContent?.trim() || '',
    };
  });
}

export const tests = [
  {
    name: 'W3-P-N01 Node: validTrail, distinctStamps, repairTrailCosmetics, discardTrail and newer-save guard',
    node: true,
    run() {
      const intact = makeSave().trail;
      assert.equal(validTrail(intact), true, 'intact 4-stamp trip passes validTrail');

      // Stamp key checks: unknown category & 4 copies of one valid category
      const unknownStamp = makeSave({ players: [makePlayer(0, { stamps: ['Places', 'History', 'Sports', 'People'] })] }).trail;
      const dupStamp = makeSave({ players: [makePlayer(0, { stamps: Array(4).fill('Places & Landmarks') })] }).trail;
      const protoStamp = makeSave({ players: [makePlayer(0, { stamps: ['toString', 'History', 'Sports', 'People'] })] }).trail;
      assert.equal(validTrail(unknownStamp), false, 'unknown category Places rejected');
      assert.equal(validTrail(dupStamp), false, 'four copies of one valid category rejected');
      assert.equal(validTrail(protoStamp), false, 'prototype key rejected');

      // Board helper distinctStamps / stampCount must exist and count only distinct valid landmarks
      assert.equal(typeof BoardMod.distinctStamps, 'function', 'board.js exports distinctStamps');
      assert.equal(typeof BoardMod.stampCount, 'function', 'board.js exports stampCount');
      assert.deepEqual(BoardMod.distinctStamps(['Places', 'History', 'History', 'Sports']), ['History', 'Sports']);
      assert.equal(BoardMod.stampCount({ stamps: Array(4).fill('Places & Landmarks') }), 1);
      assert.equal(BoardMod.stampCount({ stamps: ['Places', 'Bad1', 'Bad2', 'Bad3'] }), 0);

      // Seat key checks: duplicate ID and removed ID rejected
      const twoIntact = makeSave({ players: [makePlayer(0, { node: 6 }), makePlayer(1, { node: 21 })] }).trail;
      assert.equal(validTrail(twoIntact), true, 'intact two-seat trip valid');
      const dupId = makeSave({ players: [makePlayer(0, { id: 0, node: 6 }), makePlayer(1, { id: 0, node: 21 })] }).trail;
      const noIdPlayer = makePlayer(1, { node: 21 });
      delete noIdPlayer.id;
      const missingId = makeSave({ players: [makePlayer(0, { id: 0, node: 6 }), noIdPlayer] }).trail;
      assert.equal(validTrail(dupId), false, 'duplicate seat ID rejected');
      assert.equal(validTrail(missingId), false, 'removed seat ID rejected');

      // Unambiguous cosmetic repair (corrupted shape/color on valid 1-to-1 seat keys)
      assert.equal(typeof SaveMod.repairTrailCosmetics, 'function', 'save.js exports repairTrailCosmetics');
      for (const badPatch of [{ shape: 'oval' }, { shape: null }, { shape: 'circle', color: 'bad' }]) {
        const corrupted = makeSave({ players: [makePlayer(0, { node: 6 }), makePlayer(1, { node: 21, ...badPatch })] }).trail;
        assert.equal(validTrail(corrupted), true, `corrupted cosmetic ${JSON.stringify(badPatch)} remains recoverable`);
        assert.equal(SaveMod.repairTrailCosmetics(corrupted), true, `repairTrailCosmetics repairs ${JSON.stringify(badPatch)}`);
        assert.equal(corrupted.players[0].shape, TOKEN_SHAPES[0]);
        assert.equal(corrupted.players[0].color, TOKEN_COLORS[0]);
        assert.equal(corrupted.players[1].shape, TOKEN_SHAPES[1]);
        assert.equal(corrupted.players[1].color, TOKEN_COLORS[1]);
      }

      // Store discardTrail quarantines damaged v1 but NEVER touches v2 newer save or its .bad slot
      const makeMem = (initial, initBad = null) => {
        let raw = initial, bad = initBad;
        return {
          raw: () => raw,
          bad: () => bad,
          setRaw: v => { raw = v; },
          storage: () => ({
            getItem: k => (k === BAD_KEY ? bad : raw),
            setItem: (k, v) => { if (k === BAD_KEY) bad = v; else raw = v; },
          }),
        };
      };

      // Substitute damaged trip between load and adoptTrail -> discardTrail quarantines to .bad
      const m1 = makeMem(JSON.stringify(makeSave()));
      const s1 = createSaveStore({ storage: m1.storage });
      s1.load();
      assert.equal(s1.trailDiscarded, false);
      const badJson = JSON.stringify(makeSave({ players: [makePlayer(0, { stamps: ['Places'] })] }));
      m1.setRaw(badJson);
      const adopted = s1.adoptTrail();
      assert.equal(validTrail(adopted.trail), false);
      assert.equal(typeof s1.discardTrail, 'function', 'store exposes discardTrail');
      assert.equal(s1.discardTrail(), true);
      assert.equal(s1.trailDiscarded, true);
      assert.equal(m1.bad(), badJson, 'substituted damaged v1 trip quarantined to .bad');

      // Substitute v2 newer save between load and adoptTrail -> adoptTrail refuses and never touches raw or .bad
      const m2 = makeMem(JSON.stringify(makeSave()), 'keep-bad-v2');
      const s2 = createSaveStore({ storage: m2.storage });
      s2.load();
      const newerRaw = JSON.stringify({ v: 2, future: { keep: true }, trail: { players: [{ id: 0, shape: 'oval' }, { id: 0 }] } });
      m2.setRaw(newerRaw);
      assert.equal(s2.adoptTrail(), null, 'adoptTrail returns null when disk upgraded to v2');
      assert.equal(s2.newer, true);
      assert.equal(s2.discardTrail(), false, 'discardTrail is a no-op under v2 newer save');
      assert.equal(m2.raw(), newerRaw, 'v2 save stays byte-identical');
      assert.equal(m2.bad(), 'keep-bad-v2', '.bad slot stays byte-identical under v2');
    },
  },
  {
    name: 'W3-P-N01 w3p-resume-stamp-keys: unknown category, duplicate stamps, control, substitution, and no damaged ranking',
    async run(t) {
      const consoleErrors = [];
      t.page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
      t.page.on('pageerror', err => consoleErrors.push(String(err)));

      // 1. Intact 4-district control on load
      const intactSave = makeSave();
      await setStorage(t.page, intactSave);
      await gotoFresh(t);
      t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 1, 'intact 4-stamp control offers Continue');
      const titleBefore = await t.page.locator('#scene-title').textContent();
      t.expect(titleBefore.includes('Best Quick 10: 1,850') && !titleBefore.includes('1850'), 'unrelated best Quick 10 survives on title');
      await activate(t, '[data-act="continue-trail"]');
      await waitFor(t, s => s.scene === 'game', 4000, 'enters game');
      await phase(t, 'roll');
      let st = await t.state();
      t.equal(st.settings.sound, false, 'unrelated sound setting survives');
      t.equal(st.settings.timer, 20, 'unrelated timer setting survives');
      t.equal(st.settings.textScale, 1.15, 'unrelated textScale setting survives');
      t.equal(st.trail.players[0].stamps.length, 4, 'control keeps all 4 stamps');

      // Inspect Passport
      await activate(t, '[data-act="passport"]');
      await t.page.locator('#modal .passport').waitFor({ state: 'visible', timeout: 3000 });
      const passportText = await t.page.locator('#modal .passport').textContent();
      t.expect(passportText.includes('4 of 4 stamps needed'), 'Passport shows 4 of 4 stamps: ' + passportText.slice(0, 120));
      t.equal(await t.page.locator('#modal .passport .stamp.have').count(), 4, 'Passport marks all 4 districts stamped');
      await t.shot('w3p-stamp-control-passport', { wait: false });
      await activate(t, '[data-act="close-modal"]');

      // Try mountain gate from node 6 with roll 1 -> SPUR_ENTRY (60) is offered
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      st = await t.state();
      t.expect(st.trail.dests.includes(st.board.spurEntry), 'control qualifies for mountain gate (node 60)');
      await t.shot('w3p-stamp-control-gate', { wait: false });

      // 2. Unknown category ("Places") AND 4 copies of one valid category: on load + substituted before Continue
      const variants = [
        ['unknown-category', makeSave({ players: [makePlayer(0, { stamps: ['Places', 'History', 'Sports', 'People'], node: 6 })] })],
        ['duplicate-four', makeSave({ players: [makePlayer(0, { stamps: Array(4).fill('Places & Landmarks'), node: 6 })] })],
      ];

      for (const [label, damaged] of variants) {
        const damagedRaw = JSON.stringify(damaged);
        // 2a. On initial load
        await setStorage(t.page, damagedRaw);
        await gotoFresh(t);
        t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 0, `${label} load: Continue not offered`);
        const warnLoad = await t.page.locator('#scene-title .save-warn').textContent();
        t.expect(/could not be read|set aside/i.test(warnLoad), `${label} load: clear notice shown: ${warnLoad}`);
        t.equal(await badOf(t.page), damagedRaw, `${label} load: ambiguous trip preserved in .bad`);
        t.equal(await rawOf(t.page), damagedRaw, `${label} load: live key untouched on read`);
        const storedAfterLoad = await parsedOf(t.page);
        t.equal(storedAfterLoad.best.quick, 1850, `${label} load: best.quick survives`);
        t.equal(storedAfterLoad.settings.timer, 20, `${label} load: settings survive`);
        st = await t.state();
        t.equal(st.settings.sound, false, `${label} load: applied sound setting survives`);
        t.equal(st.settings.timer, 20, `${label} load: applied timer setting survives`);
        t.equal(st.trail, null, `${label} load: no broken trail adopted`);
        if (label === 'unknown-category') await t.shot('w3p-stamp-unknown-load', { wait: false });

        // 2b. Substituted between title load and Continue
        await setStorage(t.page, intactSave);
        await gotoFresh(t);
        t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 1, `${label} sub: Continue offered before substitution`);
        await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [KEY, damagedRaw]);
        await activate(t, '[data-act="continue-trail"]');
        await t.page.locator('#scene-title .save-warn').waitFor({ state: 'visible', timeout: 3000 });
        st = await t.state();
        t.equal(st.scene, 'title', `${label} sub: stays on title without entering board`);
        t.equal(st.trail, null, `${label} sub: damaged trail not adopted`);
        t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 0, `${label} sub: Continue removed`);
        t.equal(await badOf(t.page), damagedRaw, `${label} sub: substituted damaged trip quarantined to .bad`);
        const storedAfterSub = await parsedOf(t.page);
        t.equal(storedAfterSub.best.quick, 1850, `${label} sub: best survives`);
        t.equal(storedAfterSub.settings.timer, 20, `${label} sub: settings survive`);
        if (label === 'duplicate-four') await t.shot('w3p-stamp-dup-substituted', { wait: false });
      }

      // 3. Last-defense in-memory guard: unknown/duplicate stamps never crash board, never open mountain gate, never grant shareable runId
      await setStorage(t.page, intactSave);
      await gotoFresh(t);
      await activate(t, '[data-act="continue-trail"]');
      await phase(t, 'roll');
      await t.game('setState', { trail: { players: [{ node: 6, stamps: ['Places', 'Places & Landmarks', 'Places & Landmarks', 'Places & Landmarks'] }] } });
      await t.page.waitForTimeout(120);
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      st = await t.state();
      t.equal(st.trail.dests.includes(st.board.spurEntry), false, 'last defense: duplicate/unknown stamps cannot open mountain gate');
      const panelText = await t.page.locator('#panel .turn .tsub').textContent();
      t.expect(panelText.includes('1/4 stamps'), 'last defense: panel counts only 1 distinct valid stamp: ' + panelText);

      // Even if forced onto Tower and winning Summit with damaged stamps, no runId is granted for sharing
      await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: st.board.tower - 1, stamps: Array(4).fill('Places & Landmarks') }] } });
      await t.game('setState', { trail: { phase: 'summit', pending: { kind: 'summit', cat: 'History' }, players: [{ node: st.board.tower }] } });
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      st = await t.state();
      t.equal(st.trail.runId, undefined, 'damaged stamp finish never receives a shareable runId');

      t.equal(consoleErrors.length, 0, 'zero console/page errors: ' + consoleErrors.join(' | '));
    },
  },
  {
    name: 'W3-P-N01 w3p-resume-seat-keys: duplicate ID, missing ID, corrupted shape, intact, v2 newer, denied storage (with & without art)',
    async run(t) {
      const consoleErrors = [];
      t.page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
      t.page.on('pageerror', err => consoleErrors.push(String(err)));

      const makeTwoSeat = (p0Patch = {}, p1Patch = {}) => makeSave({
        target: 4,
        turn: 0,
        players: [
          makePlayer(0, { name: 'Ada', node: 6, stamps: ['History'], ...p0Patch }),
          makePlayer(1, { name: 'Burt', node: 21, stamps: ['Sports'], ...p1Patch }),
        ],
      });

      for (const art of [true, false]) {
        const modeTag = art ? 'art' : 'noart';

        // 1. Intact two-seat control + 2. Corrupted shape (recoverable deterministic cosmetic repair)
        const recoverableCases = [
          ['intact', makeTwoSeat(), false],
          ['corrupt-shape-str', makeTwoSeat({}, { shape: 'oval', color: 'bad-color' }), true],
          ['corrupt-shape-null', makeTwoSeat({}, { shape: null, color: null }), true],
        ];
        for (const [label, fixtureSave, expectRepair] of recoverableCases) {
          await setStorage(t.page, fixtureSave);
          await gotoFresh(t, { art });
          t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 1, `${modeTag}/${label}: Continue offered`);
          await activate(t, '[data-act="continue-trail"]');
          await waitFor(t, s => s.scene === 'game', 4000, `${modeTag}/${label}: entered game`);
          await phase(t, 'roll');
          // Wait one animation frame so drawTokens initializes poses for both seats
          await t.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

          let st = await t.state();
          t.equal(st.art.enabled, art, `${modeTag}/${label}: art mode matches`);
          t.equal(st.trail.players[0].id, 0);
          t.equal(st.trail.players[1].id, 1);
          t.equal(st.trail.players[0].shape, TOKEN_SHAPES[0], `${modeTag}/${label}: seat 0 canonical shape`);
          t.equal(st.trail.players[0].color, TOKEN_COLORS[0], `${modeTag}/${label}: seat 0 canonical color`);
          t.equal(st.trail.players[1].shape, TOKEN_SHAPES[1], `${modeTag}/${label}: seat 1 canonical shape`);
          t.equal(st.trail.players[1].color, TOKEN_COLORS[1], `${modeTag}/${label}: seat 1 canonical color`);

          const geo = await t.game('act', 'geo');
          const p0PosBefore = st.ui.motion.poses['0'];
          const p1PosBefore = st.ui.motion.poses['1'];
          t.expect(Math.hypot(p0PosBefore.x - geo.nodes[6].x, p0PosBefore.y - geo.nodes[6].y) < 1, `${modeTag}/${label}: seat 0 at node 6`);
          t.expect(Math.hypot(p1PosBefore.x - geo.nodes[21].x, p1PosBefore.y - geo.nodes[21].y) < 1, `${modeTag}/${label}: seat 1 at node 21`);
          t.expect(Math.hypot(p0PosBefore.x - p1PosBefore.x, p0PosBefore.y - p1PosBefore.y) > 20, `${modeTag}/${label}: distinct board positions`);

          const ros0 = await rosterInfo(t.page);
          t.equal(ros0.items.length, 2, `${modeTag}/${label}: two roster entries`);
          t.equal(ros0.items[0].on, true, `${modeTag}/${label}: seat 0 active in roster`);
          t.equal(ros0.items[1].on, false, `${modeTag}/${label}: seat 1 inactive in roster`);
          t.equal(ros0.items[0].shape, 'circle', `${modeTag}/${label}: roster seat 0 circle`);
          t.equal(ros0.items[1].shape, 'square', `${modeTag}/${label}: roster seat 1 square`);
          t.equal(ros0.turnShape, 'circle', `${modeTag}/${label}: active turn header shows circle`);
          if (!art) {
            t.equal(ros0.items[0].tcolor, TOKEN_COLORS[0], `${modeTag}/${label}: vector seat 0 color`);
            t.equal(ros0.items[1].tcolor, TOKEN_COLORS[1], `${modeTag}/${label}: vector seat 1 color`);
          }
          if (label === 'corrupt-shape-str') await t.shot(`w3p-seat-repaired-${modeTag}`, { wait: false });

          // Move seat 0 from node 6 (roll 1 -> choose neighbor 7, answer, continue) and verify seat 1 did NOT move
          await t.game('act', 'roll', 1);
          await phase(t, 'choose');
          st = await t.state();
          const target0 = st.trail.dests.find(n => n !== 6);
          await t.game('act', 'choose', target0);
          await t.game('act', 'finishAnim');
          await phase(t, 'question');
          await t.game('act', 'answer', 'correct');
          await phase(t, 'feedback');
          await t.game('act', 'continue');
          await phase(t, 'roll');
          await t.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

          st = await t.state();
          t.equal(st.trail.turn, 1, `${modeTag}/${label}: turn advanced to seat 1`);
          t.equal(st.trail.players[0].node, target0, `${modeTag}/${label}: seat 0 moved to ${target0}`);
          t.equal(st.trail.players[1].node, 21, `${modeTag}/${label}: seat 1 stayed at node 21`);
          const p0After0 = st.ui.motion.poses['0'];
          const p1After0 = st.ui.motion.poses['1'];
          t.expect(Math.hypot(p0After0.x - geo.nodes[target0].x, p0After0.y - geo.nodes[target0].y) < 1, `${modeTag}/${label}: seat 0 pose updated`);
          t.expect(Math.hypot(p1After0.x - geo.nodes[21].x, p1After0.y - geo.nodes[21].y) < 1, `${modeTag}/${label}: seat 1 pose NOT dragged`);

          const ros1 = await rosterInfo(t.page);
          t.equal(ros1.items[0].on, false, `${modeTag}/${label}: seat 0 inactive after turn`);
          t.equal(ros1.items[1].on, true, `${modeTag}/${label}: seat 1 active after turn`);
          t.equal(ros1.turnShape, 'square', `${modeTag}/${label}: turn header switched to square`);

          // Verify saved trip persisted canonical shape/color with no conflict
          const savedAfter = await parsedOf(t.page);
          t.equal(savedAfter.trail.players[1].shape, TOKEN_SHAPES[1], `${modeTag}/${label}: persisted seat 1 canonical shape`);
          t.equal(savedAfter.trail.players[1].color, TOKEN_COLORS[1], `${modeTag}/${label}: persisted seat 1 canonical color`);
          t.equal(await t.page.locator('[data-act="save-conflict-title"]:visible').count(), 0, `${modeTag}/${label}: no save conflict modal`);

          // Move seat 1 from node 21 -> verify seat 0 did NOT get dragged
          await t.game('act', 'roll', 1);
          await phase(t, 'choose');
          st = await t.state();
          const target1 = st.trail.dests.find(n => n !== 21);
          await t.game('act', 'choose', target1);
          await t.game('act', 'finishAnim');
          await waitFor(t, s => s.trail.phase !== 'moving', 4000, `${modeTag}/${label}: seat 1 landed`);
          await t.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
          st = await t.state();
          t.equal(st.trail.players[0].node, target0, `${modeTag}/${label}: seat 0 stayed at ${target0}`);
          t.equal(st.trail.players[1].node, target1, `${modeTag}/${label}: seat 1 moved to ${target1}`);
          t.expect(Math.hypot(st.ui.motion.poses['0'].x - geo.nodes[target0].x, st.ui.motion.poses['0'].y - geo.nodes[target0].y) < 1, `${modeTag}/${label}: seat 0 pose NOT dragged by seat 1`);
          t.expect(Math.hypot(st.ui.motion.poses['1'].x - geo.nodes[target1].x, st.ui.motion.poses['1'].y - geo.nodes[target1].y) < 1, `${modeTag}/${label}: seat 1 pose moved to ${target1}`);
          if (expectRepair && label === 'corrupt-shape-str' && art) await t.shot('w3p-seat-turn2-art', { wait: false });
        }

        // 3. Ambiguous seat keys: duplicate ID and removed ID (on load + substituted before Continue)
        const dupSave = makeTwoSeat({ id: 0 }, { id: 0 });
        const removedSave = makeTwoSeat();
        delete removedSave.trail.players[1].id;

        for (const [label, badSave] of [['dup-id', dupSave], ['removed-id', removedSave]]) {
          const badRaw = JSON.stringify(badSave);
          await setStorage(t.page, badRaw);
          await gotoFresh(t, { art });
          t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 0, `${modeTag}/${label} load: Continue not offered`);
          t.equal(await t.page.locator('#scene-title .save-warn').count(), 1, `${modeTag}/${label} load: clear notice shown`);
          t.equal(await badOf(t.page), badRaw, `${modeTag}/${label} load: preserved in .bad`);
          if (art && label === 'dup-id') await t.shot('w3p-seat-dup-id-notice', { wait: false });

          // Substituted before Continue
          await setStorage(t.page, makeTwoSeat());
          await gotoFresh(t, { art });
          await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [KEY, badRaw]);
          await activate(t, '[data-act="continue-trail"]');
          await t.page.locator('#scene-title .save-warn').waitFor({ state: 'visible', timeout: 3000 });
          const st = await t.state();
          t.equal(st.scene, 'title', `${modeTag}/${label} sub: refused without entering board`);
          t.equal(st.trail, null, `${modeTag}/${label} sub: no broken trail adopted`);
          t.equal(await badOf(t.page), badRaw, `${modeTag}/${label} sub: quarantined to .bad`);
        }

        // 4. Newer-version copy control (v2 save + existing .bad slot must stay byte-identical on load AND substitution)
        const newerRaw = JSON.stringify({ v: 2, future: { keep: 1 }, trail: { players: [{ id: 0, shape: 'oval' }, { id: 0 }] } });
        const sentinelBad = 'existing-bad-backup-do-not-touch';
        await setStorage(t.page, newerRaw, sentinelBad);
        await gotoFresh(t, { art });
        t.equal(await t.page.locator('[data-act="continue-trail"]').count(), 0, `${modeTag}/v2 load: Continue not offered`);
        t.expect((await t.page.locator('#scene-title .save-warn').textContent()).includes('newer version'), `${modeTag}/v2 load: newer version notice`);
        t.equal(await rawOf(t.page), newerRaw, `${modeTag}/v2 load: live key byte-identical`);
        t.equal(await badOf(t.page), sentinelBad, `${modeTag}/v2 load: .bad slot byte-identical`);

        // Also substitute v2 between title load and Continue
        await setStorage(t.page, makeTwoSeat(), sentinelBad);
        await gotoFresh(t, { art });
        await t.page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [KEY, newerRaw]);
        await activate(t, '[data-act="continue-trail"]');
        await t.page.locator('#scene-title .save-warn').waitFor({ state: 'visible', timeout: 3000 });
        t.equal((await t.state()).scene, 'title', `${modeTag}/v2 sub: stays on title`);
        t.expect((await t.page.locator('#scene-title .save-warn').textContent()).includes('newer version'), `${modeTag}/v2 sub: newer version notice`);
        t.equal(await rawOf(t.page), newerRaw, `${modeTag}/v2 sub: live key byte-identical`);
        t.equal(await badOf(t.page), sentinelBad, `${modeTag}/v2 sub: .bad slot byte-identical`);
      }

      // 5. Denied-storage control: in-memory play still works cleanly
      const deniedPage = await t.page.context().newPage();
      const deniedErrors = [];
      deniedPage.on('pageerror', err => deniedErrors.push(String(err)));
      await deniedPage.addInitScript(() => {
        const deny = () => { throw new DOMException('Denied', 'SecurityError'); };
        Storage.prototype.getItem = deny;
        Storage.prototype.setItem = deny;
      });
      const base = t.page.url().split('?')[0].split('#')[0];
      await deniedPage.goto(base, { waitUntil: 'load' });
      await deniedPage.waitForFunction(() => !!window.__game, null, { timeout: 5000 });
      const warnDenied = await deniedPage.locator('#scene-title .save-warn').textContent();
      t.expect(/not being saved/i.test(warnDenied), 'denied storage: visible memory-only notice');
      await deniedPage.evaluate(() => {
        window.__game.setState({ settings: { motion: 'reduced', seenCoach: true, passScreen: false, timer: 0 } });
        window.__game.newGame({ mode: 'trail', players: [{ kind: 'human', name: 'Ada' }, { kind: 'human', name: 'Burt' }], target: 4, seed: 77 });
        window.__game.act('roll', 1);
      });
      const deniedState = await deniedPage.evaluate(() => window.__game.getState());
      t.equal(deniedState.scene, 'game', 'denied storage: enters in-memory game');
      t.equal(deniedState.trail.phase, 'choose', 'denied storage: can roll and reach choose');
      t.equal(deniedState.storage, false, 'denied storage: reports storage false');
      t.equal(deniedErrors.length, 0, 'denied storage: zero page errors');
      await deniedPage.close();

      t.equal(consoleErrors.length, 0, 'zero console/page errors: ' + consoleErrors.join(' | '));
    },
  },
];
