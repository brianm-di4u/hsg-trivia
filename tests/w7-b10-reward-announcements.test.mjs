// WF-7 Wave 7 Batch W7-B10 regression tests for W6-S2-05 (reward_unlock_announcements_and_titles_jump):
// Fresh human profile (0 stamps, 0 wins) in Trail Game:
// 1) First human stamp receipt announces the newly opened Passport journal page (no overlap with .slam)
//    and the achievement toast names unlocked title 'Stamp Collector'.
// 2) AI stamp turns NEVER announce a Passport journal page or mutate the human journal (CD-WF6-17).
// 3) First Summit win explicitly names unlocked title 'Summit Seeker' and cover 'Copper' in both
//    #scene-win .win-record and the deferred #toast.
// 4) Trail Record's .rec-jump strip includes a working 'Titles' chip (id="rec-titles") >= 44px tall
//    with zero horizontal overflow that scrolls and focuses the Titles heading.
// 5) Re-earning a stamp whose journal page is already open does not repeat the journal-opened note.
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, moveTo, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W7_B10_SHOT_DIR || '';
const SAVE_KEY = 'hs-trivia-v1';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

export const tests = [
  {
    name: 'W6-S2-05 reward_unlock_announcements_and_titles_jump: journal-page receipt note (human-only, first open only), title/cover names in toast and win record, and Titles jump chip in Trail Record',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const mobile = t.viewport === 'mobile';
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      else await page.setViewportSize({ width: 1280, height: 800 });

      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
      const aiSeat = { kind: 'ai', name: 'Clara', level: 'medium' };
      await soloGame(t, {
        seed: 715,
        target: 4,
        players: [H1, aiSeat],
        settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, passScreen: false, theme: 'light' },
      });

      const s0 = await t.state();
      const cats = Object.keys(s0.board.landmarks);
      const histLand = s0.board.landmarks.History; // Arlington Hotel (node 21, district 'central')
      const histAdj = (await t.game('act', 'adj', histLand))[0];

      // 1. Human wins first district stamp -> journal-opened note + 'Stamp Collector' in achievement toast.
      await moveTo(t, histAdj, 1, histLand);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');

      const fb1 = await page.evaluate(() => {
        const note = document.querySelector('#modal .fb .journal-note');
        const slam = document.querySelector('#modal .fb .slam');
        let overlap = false;
        if (note && slam) {
          const a = note.getBoundingClientRect();
          const b = slam.getBoundingClientRect();
          overlap = Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1
            && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1;
        }
        return {
          hasNote: !!note,
          noteText: note?.textContent?.replace(/\s+/g, ' ').trim() || '',
          overlap,
        };
      });
      t.equal(fb1.hasNote, true, 'first human stamp receipt renders .journal-note');
      t.expect(/Passport journal page opened/i.test(fb1.noteText),
        `first human stamp receipt announces opened journal page: ${fb1.noteText}`);
      t.equal(fb1.overlap, false, 'journal-opened note clears the .slam stamp graphic');

      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Ink on the Passport'),
        null,
        { timeout: 5000 },
      );
      const stampToast = await page.evaluate(() => document.querySelector('#toast')?.textContent?.replace(/\s+/g, ' ').trim() || '');
      t.expect(stampToast.includes('Ink on the Passport') && stampToast.includes('Win your first district stamp.'),
        `stamp toast keeps achievement title & description: ${stampToast}`);
      t.expect(/Stamp Collector/i.test(stampToast),
        `first-stamp achievement toast explicitly names unlocked title Stamp Collector: ${stampToast}`);
      await maybeShot(page, `s2-05-first-stamp-toast-${t.viewport}`);

      // 2. AI wins a district stamp on a different district -> NEVER announces journal page opened (CD-WF6-17).
      const aiCat = cats.find((c) => c !== 'History');
      const aiLand = s0.board.landmarks[aiCat];
      const aiAdj = (await t.game('act', 'adj', aiLand))[0];
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.trail.turn === 1, 4000, 'AI turn start');
      await t.game('setState', { trail: { turn: 1, phase: 'roll', players: [null, { node: aiAdj, stamps: [], tickets: 4 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', aiLand);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');

      const aiFb = await page.evaluate((k) => {
        const saved = JSON.parse(localStorage.getItem(k) || 'null');
        return {
          hasNote: !!document.querySelector('#modal .fb .journal-note'),
          fbText: document.querySelector('#modal .fb')?.innerText || '',
          journalKeys: Object.keys(saved?.journal || {}),
        };
      }, SAVE_KEY);
      t.equal(aiFb.hasNote, false, 'CD-WF6-17: AI stamp feedback never renders .journal-note');
      t.expect(!/Passport journal page opened/i.test(aiFb.fbText),
        `CD-WF6-17: AI stamp feedback never mentions opening a Passport journal page: ${aiFb.fbText}`);
      t.equal(aiFb.journalKeys, ['central'], 'CD-WF6-17: AI stamp never opens a human journal page');

      // 3. Human wins first Summit -> win record AND deferred #toast explicitly name 'Summit Seeker' and 'Copper'.
      await t.game('act', 'continue');
      await waitFor(t, (s) => s.trail.turn === 0 && s.trail.phase === 'roll', 4000, 'back to human turn');
      await t.game('setState', {
        trail: {
          turn: 0,
          phase: 'roll',
          players: [{ node: 68, stamps: cats.slice(0, 4), tickets: 6 }, null],
        },
      });
      await moveTo(t, 68, 1, s0.board.tower);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await page.locator('#modal [data-act="proceed"]').click();
      await waitFor(t, (s) => s.scene === 'win' && s.trail?.phase === 'over', 4000, 'win scene');

      const winRecord = await page.evaluate(() => document.querySelector('#scene-win .win-record')?.innerText?.replace(/\s+/g, ' ').trim() || '');
      t.expect(winRecord.includes('Achievement: Top of the Mountain'),
        `win record names Top of the Mountain: ${winRecord}`);
      t.expect(/Summit Seeker/i.test(winRecord) && /Copper/i.test(winRecord),
        `win record explicitly names unlocked title Summit Seeker and cover Copper: ${winRecord}`);

      await page.waitForFunction(
        () => document.querySelector('#toast.on')?.textContent?.includes('Top of the Mountain'),
        null,
        { timeout: 6000 },
      );
      const winToast = await page.evaluate(() => document.querySelector('#toast')?.textContent?.replace(/\s+/g, ' ').trim() || '');
      t.expect(/Summit Seeker/i.test(winToast) && /Copper/i.test(winToast),
        `Summit achievement toast explicitly names unlocked title Summit Seeker and cover Copper: ${winToast}`);
      await maybeShot(page, `s2-05-win-rewards-${t.viewport}`);

      // 4. Open Trail Record -> .rec-jump includes 'Titles' (rec-titles) and clicking scrolls/focuses #rec-titles.
      const openRec = page.locator('#scene-win [data-act="goto"][data-arg="record"]');
      if (mobile) await openRec.tap(); else await openRec.click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'record scene');

      const recMeta = await page.evaluate(() => {
        const jumps = [...document.querySelectorAll('#scene-record .rec-jump [data-act="record-jump"]')];
        const titlesChip = jumps.find((b) => b.dataset.arg === 'rec-titles');
        return {
          jumpArgs: jumps.map((b) => b.dataset.arg),
          titlesLabel: titlesChip?.textContent?.trim() || '',
          titlesHeight: titlesChip?.getBoundingClientRect()?.height || 0,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      });
      t.equal(recMeta.jumpArgs, ['rec-accuracy', 'rec-journal', 'rec-ach', 'rec-titles', 'rec-covers'],
        `Trail Record jump bar includes Titles: ${JSON.stringify(recMeta.jumpArgs)}`);
      t.equal(recMeta.titlesLabel, 'Titles', 'Titles jump chip reads Titles');
      t.expect(recMeta.titlesHeight >= 44, `Titles jump chip height >= 44px (${recMeta.titlesHeight.toFixed(1)}px)`);
      t.equal(recMeta.overflowX, false, 'zero horizontal overflow on Trail Record with Titles jump chip');

      await page.evaluate(() => { document.querySelector('#scene-record').scrollTop = 0; });
      const titlesBtn = page.locator('#scene-record [data-act="record-jump"][data-arg="rec-titles"]');
      if (mobile) await titlesBtn.tap(); else await titlesBtn.click();
      await page.waitForTimeout(80);
      const jumped = await page.evaluate(() => {
        const sc = document.querySelector('#scene-record');
        const el = document.getElementById('rec-titles');
        const sr = sc.getBoundingClientRect();
        const er = el?.getBoundingClientRect();
        return {
          exists: !!el,
          scrollTop: sc.scrollTop,
          inView: !!er && er.top >= sr.top - 2 && er.top < sr.bottom,
          focusedId: document.activeElement?.id || '',
          hasStampCollector: !!document.querySelector('#scene-record [data-act="wear"][data-arg="title:first-stamp"]'),
          hasSummitSeeker: !!document.querySelector('#scene-record [data-act="wear"][data-arg="title:first-summit"]'),
          hasCopper: !!document.querySelector('#scene-record [data-act="wear"][data-arg="cover:copper"]'),
        };
      });
      t.equal(jumped.exists, true, '#rec-titles heading exists');
      t.expect(jumped.scrollTop > 0 && jumped.inView, `Titles jump scrolls #rec-titles into view (scrollTop=${jumped.scrollTop})`);
      t.equal(jumped.focusedId, 'rec-titles', 'Titles jump focuses #rec-titles heading');
      t.expect(jumped.hasStampCollector && jumped.hasSummitSeeker && jumped.hasCopper,
        'unlocked Stamp Collector, Summit Seeker, and Copper controls are live in Trail Record');
      await maybeShot(page, `s2-05-record-titles-jump-${t.viewport}`);

      // 5. Re-earning a stamp for an already-open journal page ('central') does NOT repeat the journal-opened note.
      await soloGame(t, {
        seed: 716,
        target: 4,
        players: [H1],
        settings: { timer: 0, motion: 'reduced', seenCoach: true, sound: false, passScreen: false, theme: 'light' },
      });
      await moveTo(t, histAdj, 1, histLand);
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      const fbRepeat = await page.evaluate(() => ({
        hasNote: !!document.querySelector('#modal .fb .journal-note'),
        fbText: document.querySelector('#modal .fb')?.innerText || '',
      }));
      t.expect(/Stamp earned:/i.test(fbRepeat.fbText), 'repeat trip still awards the district stamp');
      t.equal(fbRepeat.hasNote, false, 'already-open journal district does not repeat .journal-note');
      t.expect(!/Passport journal page opened/i.test(fbRepeat.fbText), 'already-open journal district does not repeat journal-opened copy');
    },
  },
];
