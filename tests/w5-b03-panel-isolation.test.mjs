// WF-7 Wave 5 Batch W5-B03 — W6-P-N01 (CD-WF6-18):
// Desktop Paused menu and Passport modal mark #panel and #stage inert (leaving #topbar
// reachable outside blockingSheet()), block turn-mutating ACTIONS (roll, reroll, express,
// choose, trolley-open, proceed) and Passport/Menu stacking, preserve localStorage and
// trail state unchanged across click attempts, and restore caller focus cleanly on close.
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SAVE_KEY = 'hs-trivia-v1';

async function inertState(t) {
  return t.page.evaluate(() => ({
    panel: !!document.querySelector('#panel')?.inert,
    stage: !!document.querySelector('#stage')?.inert,
    topbar: !!document.querySelector('#topbar')?.inert,
    scenes: !!document.querySelector('#scenes')?.inert,
  }));
}

async function rawClick(t, sel) {
  return t.page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return { found: false };
    const r = el.getBoundingClientRect();
    el.click();
    return { found: true, x: r.left + r.width / 2, y: r.top + r.height / 2, inert: !!el.closest('[inert]') };
  }, sel);
}

async function pointerClick(t, sel) {
  const box = await t.page.locator(sel).first().boundingBox();
  if (!box) return false;
  await t.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  return true;
}

export const tests = [
  {
    name: 'W6-P-N01 desktop_pause_and_passport_block_panel_mutations: Passport and Paused make #panel/#stage inert and reject live turn mutations in roll and choose phases',
    viewports: ['desktop'],
    async run(t) {
      await t.page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, { seed: 53, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('setState', { trail: { players: [{ tickets: 8 }] } });
      await phase(t, 'roll');

      const snapTrail = async () => {
        const s = await t.state();
        const raw = await t.page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
        return {
          phase: s.trail.phase,
          round: s.trail.round,
          node: s.trail.players[0].node,
          tickets: s.trail.players[0].tickets,
          roll: s.trail.roll,
          rerolled: s.trail.rerolled,
          raw,
        };
      };

      // Baseline: #panel and #stage active before opening Passport.
      t.equal(await inertState(t), { panel: false, stage: false, topbar: false, scenes: false }, 'normal roll: nothing inert');
      const beforeRoll = await snapTrail();

      // 1. Open Passport in phase 'roll' via #panel button.
      await t.page.locator('#panel [data-act="passport"]').click();
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open in roll');
      t.equal(await inertState(t), { panel: true, stage: true, topbar: false, scenes: false }, 'Passport isolates #panel/#stage, preserves #topbar');

      // Attempt pointer clicks + programmatic clicks + direct UI actions on Roll, Express, Trolley, Menu while Passport is open.
      await pointerClick(t, '#panel [data-act="roll"]');
      await pointerClick(t, '#panel [data-act="express"]');
      await pointerClick(t, '#panel [data-act="trolley-open"]');
      await rawClick(t, '#panel [data-act="roll"]');
      await rawClick(t, '#panel [data-act="express"]');
      await rawClick(t, '#panel [data-act="trolley-open"]');
      await rawClick(t, '#panel [data-act="menu"]');
      await t.game('act', 'ui', 'roll');
      await t.game('act', 'ui', 'express');
      await t.game('act', 'ui', 'trolley-open');

      t.equal(await snapTrail(), beforeRoll, 'Passport in roll: trail state and localStorage untouched');
      t.equal((await t.state()).ui.modal, 'passport', 'Passport stays open');
      t.equal((await t.state()).ui.menu, false, 'Menu did not stack over Passport via inert #panel button');

      // Close Passport -> #panel un-inerts and caller focus returns to Passport button.
      await t.page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');
      t.equal(await inertState(t), { panel: false, stage: false, topbar: false, scenes: false }, 'Passport close restores #panel/#stage');
      t.equal((await t.state()).ui.focus, 'passport:', 'focus restores to Passport button');

      // 2. Open Paused menu (Esc) in phase 'roll' and attempt Roll, Express, Trolley, Passport.
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'menu open in roll');
      t.equal(await inertState(t), { panel: true, stage: true, topbar: false, scenes: false }, 'Paused isolates #panel/#stage, preserves #topbar');

      await pointerClick(t, '#panel [data-act="roll"]');
      await pointerClick(t, '#panel [data-act="express"]');
      await pointerClick(t, '#panel [data-act="passport"]');
      await rawClick(t, '#panel [data-act="roll"]');
      await rawClick(t, '#panel [data-act="express"]');
      await rawClick(t, '#panel [data-act="passport"]');
      await t.game('act', 'ui', 'roll');
      await t.game('act', 'ui', 'express');
      await t.game('act', 'ui', 'trolley-open');
      await t.game('act', 'ui', 'passport');

      t.equal(await snapTrail(), beforeRoll, 'Paused in roll: trail state and localStorage untouched');
      t.equal((await t.state()).ui.menu, true, 'Paused menu stays open');
      t.equal((await t.state()).ui.modal, null, 'Passport did not stack behind Paused menu');

      // #topbar Mute button remains reachable while Paused.
      const soundBefore = (await t.state()).settings.sound;
      await t.page.locator('#btn-sound').click();
      t.equal((await t.state()).settings.sound, !soundBefore, '#topbar sound button stays reachable while Paused');
      await t.page.locator('#btn-sound').click();

      // Resume closes menu cleanly.
      await t.page.locator('#modal [data-act="close-modal"]').click();
      await waitFor(t, (s) => s.ui.menu === false, 3000, 'menu closed');
      t.equal(await inertState(t), { panel: false, stage: false, topbar: false, scenes: false }, 'Paused close restores #panel/#stage');

      // 3. Repeat in phase 'choose' after rolling: Passport and Paused block destination choose & re-roll.
      await t.page.locator('#panel [data-act="roll"]').click();
      await phase(t, 'choose');
      const beforeChoose = await snapTrail();
      const firstDest = (await t.state()).trail.dests[0];

      await t.page.keyboard.press('p');
      await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open in choose');
      t.equal(await inertState(t), { panel: true, stage: true, topbar: false, scenes: false }, 'Passport in choose isolates #panel/#stage');
      await pointerClick(t, `#panel [data-act="choose"][data-arg="${firstDest}"]`);
      await pointerClick(t, '#panel [data-act="reroll"]');
      await rawClick(t, `#panel [data-act="choose"][data-arg="${firstDest}"]`);
      await rawClick(t, '#panel [data-act="reroll"]');
      await t.game('act', 'ui', 'choose', String(firstDest));
      await t.game('act', 'ui', 'reroll');
      t.equal(await snapTrail(), beforeChoose, 'Passport in choose: destination and reroll blocked');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed in choose');

      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === true, 3000, 'menu open in choose');
      t.equal(await inertState(t), { panel: true, stage: true, topbar: false, scenes: false }, 'Paused in choose isolates #panel/#stage');
      await pointerClick(t, `#panel [data-act="choose"][data-arg="${firstDest}"]`);
      await pointerClick(t, '#panel [data-act="reroll"]');
      await t.game('act', 'ui', 'choose', String(firstDest));
      await t.game('act', 'ui', 'reroll');
      t.equal(await snapTrail(), beforeChoose, 'Paused in choose: destination and reroll blocked');
      await t.page.keyboard.press('Escape');
      await waitFor(t, (s) => s.ui.menu === false, 3000, 'menu closed in choose');

      // After closing, normal destination choice still works cleanly.
      await t.page.locator(`#panel [data-act="choose"][data-arg="${firstDest}"]`).click();
      await t.game('act', 'finishAnim');
      t.equal((await t.state()).trail.players[0].node, firstDest, 'after closing overlays, destination click works normally');
    },
  },
];
