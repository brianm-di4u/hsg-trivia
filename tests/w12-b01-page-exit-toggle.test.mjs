// WF-7 Wave 12 Batch W12-B01 regression tests for W6-S5-02 (CD-WF6-34, CD-WF6-47):
// 1. Re-clicking #btn-settings, #btn-help, or pressing '?' on Help toggles back cleanly
//    to the active Trail Game (or prior scene) with accurate aria-pressed state on #btn-help
//    and #btn-settings.
// 2. Settings, Help, and Trail Record expose a >=44x44 above-the-fold header exit control
//    at scrollTop === 0 across desktop (1280x800), portrait mobile (320x568 & 130% text),
//    and compact landscape (863x256) without colliding with PAGE_SCROLL_CUES (::after) or
//    starving 863x256 content.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W12_B01_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function inspectPageExit(page, sceneSel, cardSel) {
  return page.evaluate(({ sceneSel, cardSel }) => {
    const pg = document.querySelector(sceneSel);
    const card = pg?.querySelector(cardSel);
    const topExit = card?.querySelector('[data-act="page-back"]');
    const topbar = document.querySelector('#topbar');
    const h2 = card?.querySelector('h2');
    const cueCS = card ? getComputedStyle(card, '::after') : null;
    const tbR = topbar?.getBoundingClientRect();
    const exitR = topExit?.getBoundingClientRect();
    const h2R = h2?.getBoundingClientRect();
    const hit = exitR && exitR.width > 0 && exitR.height > 0
      ? document.elementFromPoint(exitR.left + exitR.width / 2, exitR.top + exitR.height / 2)
      : null;
    const cueH = cueCS && cueCS.content !== 'none' ? parseFloat(cueCS.height) || 0 : 0;
    const cueTop = cueH > 0 ? innerHeight - cueH : innerHeight;
    return {
      vw: innerWidth,
      vh: innerHeight,
      scrollTop: pg?.scrollTop ?? -1,
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      overflowY: pg ? pg.scrollHeight - pg.clientHeight : 0,
      hasMore: !!card?.classList.contains('has-more'),
      cueContent: cueCS?.content || 'none',
      cuePos: cueCS?.position || '',
      cueH: +cueH.toFixed(1),
      cueTop: +cueTop.toFixed(1),
      topbarBot: tbR ? +tbR.bottom.toFixed(1) : 0,
      h2Rect: h2R ? { top: +h2R.top.toFixed(1), bot: +h2R.bottom.toFixed(1), left: +h2R.left.toFixed(1), right: +h2R.right.toFixed(1) } : null,
      exitRect: exitR ? { top: +exitR.top.toFixed(1), bot: +exitR.bottom.toFixed(1), left: +exitR.left.toFixed(1), right: +exitR.right.toFixed(1), w: +exitR.width.toFixed(1), h: +exitR.height.toFixed(1) } : null,
      exitText: topExit?.textContent?.trim() || '',
      exitClickable: !!(topExit && hit && (topExit === hit || topExit.contains(hit))),
      helpPressed: document.querySelector('#btn-help')?.getAttribute('aria-pressed'),
      settingsPressed: document.querySelector('#btn-settings')?.getAttribute('aria-pressed'),
      // Verify no sticky .row footer hijacks short landscape height (CD-WF6-47).
      bottomRowPos: card?.querySelector(':scope > .row') ? getComputedStyle(card.querySelector(':scope > .row')).position : null,
    };
  }, { sceneSel, cardSel });
}

function assertAboveFoldExit(t, info, label) {
  t.equal(info.overflowX, false, `${label}: zero horizontal overflow`);
  t.equal(info.scrollTop, 0, `${label}: starts at scrollTop 0`);
  t.expect(!!info.exitRect, `${label}: above-the-fold header exit button present`);
  if (!info.exitRect) return;
  t.expect(info.exitRect.w >= 44 && info.exitRect.h >= 44, `${label}: exit >= 44x44 (${info.exitRect.w}x${info.exitRect.h})`);
  t.expect(info.exitRect.top >= info.topbarBot - 1, `${label}: exit clears #topbar (${info.exitRect.top} >= ${info.topbarBot})`);
  t.expect(info.exitRect.bot <= info.cueTop + 1, `${label}: exit sits above scroll cue / fold (${info.exitRect.bot} <= ${info.cueTop})`);
  t.equal(info.exitClickable, true, `${label}: exit directly clickable before scrolling`);
  if (info.hasMore) {
    t.expect(info.cueContent.includes('More below'), `${label}: PAGE_SCROLL_CUES ::after stays intact (${info.cueContent})`);
    t.equal(info.cuePos, 'sticky', `${label}: ::after cue remains sticky`);
  }
  if (info.vh <= 360) {
    t.expect(info.bottomRowPos !== 'sticky', `${label}: no sticky .row footer starving <=360px landscape (pos=${info.bottomRowPos})`);
  }
}

export const tests = [
  {
    name: 'W6-S5-02 settings_help_record_toggle_and_reachable_exit [desktop]: #btn-settings, #btn-help, and ? toggle cleanly with aria-pressed and above-the-fold header exit on 1280x800',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 1280, height: 800 });
      await soloGame(t, { seed: 1221, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 30 } });

      // Initial state in game: both topbar buttons unpressed.
      t.equal(await page.locator('#btn-settings').getAttribute('aria-pressed'), 'false', 'in game: #btn-settings aria-pressed=false');
      t.equal(await page.locator('#btn-help').getAttribute('aria-pressed'), 'false', 'in game: #btn-help aria-pressed=false');

      // 1) Open Settings -> aria-pressed=true, top exit visible above fold -> re-click #btn-settings toggles back to game!
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'opened Settings from game');
      await settle(page);
      const setInfo = await inspectPageExit(page, '#scene-settings', '.settings-card');
      t.equal(setInfo.settingsPressed, 'true', 'on Settings: #btn-settings aria-pressed=true');
      t.equal(setInfo.helpPressed, 'false', 'on Settings: #btn-help aria-pressed=false');
      assertAboveFoldExit(t, setInfo, 'desktop 1280x800 Settings');
      await maybeShot(page, 'w12b01-settings-1280');

      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'game', 3000, 're-clicking #btn-settings returns to active Trail Game');
      t.equal(await page.locator('#btn-settings').getAttribute('aria-pressed'), 'false', 'back in game: #btn-settings aria-pressed=false');

      // Also verify top header Done button returns to game cleanly.
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 're-opened Settings');
      await page.locator('#scene-settings [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'game', 3000, 'header Done button returns to active Trail Game');

      // 2) Open Help via #btn-help -> aria-pressed=true, top exit visible -> re-click #btn-help returns to game!
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 3000, 'opened Help from game');
      await settle(page);
      const helpInfo = await inspectPageExit(page, '#scene-help', '.help-card');
      t.equal(helpInfo.helpPressed, 'true', 'on Help: #btn-help aria-pressed=true');
      t.equal(helpInfo.settingsPressed, 'false', 'on Help: #btn-settings aria-pressed=false');
      assertAboveFoldExit(t, helpInfo, 'desktop 1280x800 Help');
      await maybeShot(page, 'w12b01-help-1280');

      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'game', 3000, 're-clicking #btn-help returns to active Trail Game');
      t.equal(await page.locator('#btn-help').getAttribute('aria-pressed'), 'false', 'back in game: #btn-help aria-pressed=false');

      // 3) Keyboard '?' opens Help and repeat '?' toggles back to active Trail Game!
      await page.keyboard.press('?');
      await waitFor(t, (s) => s.scene === 'help', 3000, '? opens Help from game');
      t.equal(await page.locator('#btn-help').getAttribute('aria-pressed'), 'true', 'after ?: #btn-help aria-pressed=true');
      await page.keyboard.press('?');
      await waitFor(t, (s) => s.scene === 'game', 3000, 'repeat ? returns from Help to active Trail Game');
      t.equal(await page.locator('#btn-help').getAttribute('aria-pressed'), 'false', 'after repeat ?: #btn-help aria-pressed=false');

      // 4) Switching Settings -> Help via #btn-help keeps prevScene='game', then re-clicking #btn-help returns to game.
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 3000, 'Settings detour');
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 3000, 'Settings -> Help detour');
      t.equal(await page.locator('#btn-settings').getAttribute('aria-pressed'), 'false', 'on Help after Settings: #btn-settings=false');
      t.equal(await page.locator('#btn-help').getAttribute('aria-pressed'), 'true', 'on Help after Settings: #btn-help=true');
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'game', 3000, 'repeat #btn-help after Settings->Help returns to active game');

      // 5) Trail Record from Title -> top Back button visible above fold and returns cleanly to Title (restoring opener focus).
      await page.locator('#btn-home').click();
      await page.locator('#modal [data-act="goto"][data-arg="title"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'title');
      await page.locator('#scene-title [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 3000, 'opened Trail Record');
      await settle(page);
      const recInfo = await inspectPageExit(page, '#scene-record', '.record-card');
      assertAboveFoldExit(t, recInfo, 'desktop 1280x800 Record');
      await maybeShot(page, 'w12b01-record-1280');

      await page.locator('#scene-record [data-act="page-back"]').click();
      await waitFor(t, (s) => s.scene === 'title', 3000, 'Record header Back returns to Title');
      t.equal(await page.evaluate(() => document.activeElement?.dataset?.key || null), 'goto:record', 'Record header Back restores focus to Trail Record opener');
    },
  },
  {
    name: 'W6-S5-02 settings_help_record_toggle_and_reachable_exit [mobile]: 320x568 portrait (100% & 130%) and 863x256 compact landscape keep header exit reachable and scroll cues clean',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      for (const cfg of [
        { tag: '320x568-100', w: 320, h: 568, ts: 1 },
        { tag: '320x568-130', w: 320, h: 568, ts: 1.3 },
        { tag: '863x256-100', w: 863, h: 256, ts: 1 },
      ]) {
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await soloGame(t, { seed: 1222, target: 6, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 30, textScale: cfg.ts } });

        // Settings
        await page.locator('#btn-settings').tap();
        await waitFor(t, (s) => s.scene === 'settings', 3000, `${cfg.tag} Settings`);
        await settle(page);
        const setInfo = await inspectPageExit(page, '#scene-settings', '.settings-card');
        t.equal(setInfo.settingsPressed, 'true', `${cfg.tag} Settings aria-pressed=true`);
        assertAboveFoldExit(t, setInfo, `${cfg.tag} Settings`);
        if (cfg.ts === 1) await maybeShot(page, `w12b01-settings-${cfg.tag}`);

        // Re-tap #btn-settings toggles back to active Trail Game
        await page.locator('#btn-settings').tap();
        await waitFor(t, (s) => s.scene === 'game', 3000, `${cfg.tag} re-tap #btn-settings -> game`);
        t.equal(await page.locator('#btn-settings').getAttribute('aria-pressed'), 'false', `${cfg.tag} back in game aria-pressed=false`);

        // Help
        await page.locator('#btn-help').tap();
        await waitFor(t, (s) => s.scene === 'help', 3000, `${cfg.tag} Help`);
        await settle(page);
        const helpInfo = await inspectPageExit(page, '#scene-help', '.help-card');
        t.equal(helpInfo.helpPressed, 'true', `${cfg.tag} Help aria-pressed=true`);
        assertAboveFoldExit(t, helpInfo, `${cfg.tag} Help`);
        if (cfg.ts === 1) await maybeShot(page, `w12b01-help-${cfg.tag}`);

        // Header Back returns cleanly to active Trail Game
        await page.locator('#scene-help [data-act="page-back"]').tap();
        await waitFor(t, (s) => s.scene === 'game', 3000, `${cfg.tag} Help header Back -> game`);

        // Trail Record (from Title)
        await t.game('scene', 'title');
        await waitFor(t, (s) => s.scene === 'title', 3000, `${cfg.tag} title`);
        await page.locator('#scene-title [data-act="goto"][data-arg="record"]').scrollIntoViewIfNeeded();
        await page.locator('#scene-title [data-act="goto"][data-arg="record"]').tap();
        await waitFor(t, (s) => s.scene === 'record', 3000, `${cfg.tag} Record`);
        await settle(page);
        const recInfo = await inspectPageExit(page, '#scene-record', '.record-card');
        assertAboveFoldExit(t, recInfo, `${cfg.tag} Record`);
        if (cfg.ts === 1) await maybeShot(page, `w12b01-record-${cfg.tag}`);

        await page.locator('#scene-record [data-act="page-back"]').tap();
        await waitFor(t, (s) => s.scene === 'title', 3000, `${cfg.tag} Record header Back -> title`);
      }
    },
  },
];
