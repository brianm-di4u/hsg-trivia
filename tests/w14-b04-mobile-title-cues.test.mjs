// WF-7 Wave 14 Batch W14-B04 regression tests for W6-S2-02, W6-S2-01, and W6-S2-05:
// 1. W6-S2-02: On 320x568 portrait mobile Turn-1 Roll (solo & 2-player, first-run coach enabled),
//    COACH[0] remains ahead of locked [data-act="express"] (CD-WF6-57), [data-act="express"] clears
//    the 22px #panel.has-more::after rail without partial slicing (with all targets >= 44px and
//    verbatim copy per CD-WF6-50), and body.scene-game #panel scroll-padding-bottom >= 26px + --sab
//    keeps focused lower buttons clear of the sticky rail.
// 2. W6-S2-01: On 844x390 landscape Title (both fresh 4-button and saved-trip 5-button Continue,
//    Day & Night), Trail Game, Quick 10, Era Express, and Daily Challenge all show visible <small>
//    subtitles, Daily Challenge spans full menu width in the 5-button Continue state (CD-WF6-58),
//    every button is >= 44px tall with bottom <= 390.5px, and .foot sits cleanly unclipped.
// 3. W6-S2-05: On 320x568 portrait Choose phase (Day & Night), .dests.has-more + .dests-cue renders
//    as a compact (<= 18px) flat borderless non-interactive scroll caption (no border, background
//    box, border-radius, or drop shadow; pointer-events: none; >= 4.5:1 WCAG AA contrast) while
//    preserving stop/stamp count text and COACH[1] clearance (CD-WF6-22, CD-WF6-57).
import fs from 'node:fs';
import path from 'node:path';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const SHOT_DIR = process.env.W14_B04_SHOT_DIR || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
}

async function settle(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const overlapY = (a, b) => (a && b ? Number(Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)).toFixed(2)) : 0);

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
  if (!m) return { r: 0, g: 0, b: 0, a: 0 };
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : parseFloat(m[4]) };
}

function relLum({ r, g, b }) {
  const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastRatio(fg, bg) {
  const l1 = relLum(fg), l2 = relLum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export const tests = [
  {
    name: 'W6-S2-02 turn1_portrait_express_unclipped & mobile_panel_scroll_padding: 320x568 Turn-1 Roll keeps COACH[0] before Express, Express clear of More below rail, targets >= 44px, and scroll-padding-bottom >= 26px + --sab',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '0px'); });

      const cases = [
        { label: 'solo-light', players: [H1], theme: 'light', shot: 'w14b04-s202-turn1-320-solo' },
        { label: '2p-light', players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }], theme: 'light', shot: 'w14b04-s202-turn1-320-2p' },
        { label: '2p-dark', players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }], theme: 'dark', shot: 'w14b04-s202-turn1-320-2p-dark' },
      ];

      for (const cfg of cases) {
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 1404,
          target: 6,
          players: cfg.players,
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, textScale: 1, theme: cfg.theme, passScreen: false },
        });
        await phase(t, 'roll');
        await settle(page);
        await t.waitForStable(4000);

        const m = await page.evaluate(() => {
          const p = document.querySelector('#panel');
          const pr = p.getBoundingClientRect();
          const pcs = getComputedStyle(p);
          const acs = getComputedStyle(p, '::after');
          const cueActive = acs.content !== 'none' && acs.content !== '""' && parseFloat(acs.height) > 0;
          const cueH = cueActive ? parseFloat(acs.height) || 0 : 0;
          const cueRect = cueActive ? { top: +(pr.bottom - cueH).toFixed(2), bottom: +pr.bottom.toFixed(2), height: +cueH.toFixed(2) } : null;
          const rr = (sel) => {
            const el = p.querySelector(sel);
            if (!el) return null;
            const b = el.getBoundingClientRect();
            return { top: +b.top.toFixed(2), bottom: +b.bottom.toFixed(2), height: +b.height.toFixed(2), text: el.textContent.replace(/\s+/g, ' ').trim(), disabled: !!el.disabled };
          };
          const actionKids = [...(p.querySelector('.action')?.children || [])].map((el) => el.dataset?.act || el.className);
          return {
            scrollTop: p.scrollTop,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || p.scrollWidth > p.clientWidth + 1,
            panelHasMore: p.classList.contains('has-more'),
            scrollPadBottom: +(parseFloat(pcs.scrollPaddingBottom) || 0).toFixed(2),
            panelRect: { top: +pr.top.toFixed(2), bottom: +pr.bottom.toFixed(2), height: +pr.height.toFixed(2) },
            cueRect,
            actionKids,
            turn: rr('.turn'),
            lastline: rr('.lastline'),
            roll: rr('[data-act="roll"]'),
            trolley: rr('[data-act="trolley-open"]'),
            coach: rr('.coach[data-tip="goal"]'),
            coachSkip: rr('.coach [data-act="coach-skip"]'),
            express: rr('[data-act="express"]'),
            nearest: rr('.hint.nearest'),
          };
        });
        t.log(`${cfg.label} Turn-1 Roll 320x568: ` + JSON.stringify(m));

        t.equal(m.overflowX, false, `${cfg.label}: zero horizontal overflow`);
        t.equal(m.scrollTop, 0, `${cfg.label}: #panel starts at scrollTop 0`);
        t.equal(m.panelHasMore, true, `${cfg.label}: #panel.has-more active on Turn 1`);
        t.expect(m.cueRect && m.cueRect.height >= 22, `${cfg.label}: #panel.has-more::after rail active (${m.cueRect?.height}px)`);
        t.expect(m.scrollPadBottom >= 26, `${cfg.label}: #panel scroll-padding-bottom >= 26px (got ${m.scrollPadBottom}px)`);
        t.expect(m.roll && m.lastline && m.roll.top - m.lastline.bottom >= 4.5,
          `${cfg.label}: Roll focus ring clears .lastline (${m.roll?.top} - ${m.lastline?.bottom} >= 4.5px)`);

        // CD-WF6-57: COACH[0] stays ahead of locked Express in DOM and vertically.
        const coachIdx = m.actionKids.findIndex((k) => k.includes('coach'));
        const expIdx = m.actionKids.indexOf('express');
        t.expect(coachIdx > 0 && expIdx > coachIdx, `${cfg.label}: COACH[0] stays ahead of locked Express in .action (${JSON.stringify(m.actionKids)})`);
        t.expect(m.coach && m.coach.top >= m.trolley.bottom - 1 && m.coach.bottom <= m.cueRect.top + 0.5,
          `${cfg.label}: COACH[0] sits cleanly below Trolley and above More below rail (coach=${m.coach?.top}..${m.coach?.bottom}, railTop=${m.cueRect?.top})`);

        // All interactive targets >= 44px.
        for (const [name, box] of [['roll', m.roll], ['trolley', m.trolley], ['coachSkip', m.coachSkip], ['express', m.express]]) {
          t.expect(box && box.height >= 44, `${cfg.label}: ${name} target height >= 44px (got ${box?.height}px)`);
        }

        // W6-S2-02: Express strictly clears the sticky rail (bottom <= panelBottom - 22) with zero partial slice,
        // and .hint.nearest begins cleanly below the rail top without a peeking text sliver.
        const railTop = m.panelRect.bottom - 22;
        t.expect(m.express && m.express.bottom <= railTop + 0.5,
          `${cfg.label}: Turn-1 [data-act="express"] clears sticky More below rail (bottom=${m.express?.bottom} <= ${railTop})`);
        t.equal(overlapY(m.express, m.cueRect), 0, `${cfg.label}: 0px overlap between Express and #panel.has-more::after`);
        t.expect(!m.nearest || m.nearest.top >= railTop - 0.5 || m.nearest.bottom <= railTop + 0.5,
          `${cfg.label}: .hint.nearest never leaves a peeking sliver above More below rail (nearest=${m.nearest?.top}..${m.nearest?.bottom}, railTop=${railTop})`);
        t.expect(m.express.disabled && /^Express to .+ · 6 tickets · landmark question$/.test(m.express.text),
          `${cfg.label}: verbatim locked Express copy preserved ("${m.express.text}")`);
        await maybeShot(page, cfg.shot);
      }

      // Check --sab safe-area addition on scroll-padding-bottom AND focus scroll clearance for lower #panel buttons.
      await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '34px'); });
      await settle(page);
      const sabPad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#panel')).scrollPaddingBottom) || 0);
      t.expect(sabPad >= 60, `320x568 with --sab: 34px keeps scroll-padding-bottom >= 60px (got ${sabPad}px)`);
      await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '0px'); });
      await settle(page);

      // Move focus to lowest enabled button in #panel while #panel.has-more is active and verify scroll clearance above rail.
      const focusCheck = await page.evaluate(() => {
        const p = document.querySelector('#panel');
        p.scrollTop = 0;
        const target = p.querySelector('.tools [data-act="passport"]') || [...p.querySelectorAll('button:not(:disabled)')].at(-1);
        target.focus();
        target.scrollIntoView({ block: 'nearest' });
        const pr = p.getBoundingClientRect();
        const acs = getComputedStyle(p, '::after');
        const cueH = acs.content !== 'none' && acs.content !== '""' ? parseFloat(acs.height) || 0 : 0;
        const tr = target.getBoundingClientRect();
        return {
          act: target.dataset.act,
          hasMore: p.classList.contains('has-more'),
          cueTop: +(pr.bottom - cueH).toFixed(2),
          targetTop: +tr.top.toFixed(2),
          targetBottom: +tr.bottom.toFixed(2),
          panelBottom: +pr.bottom.toFixed(2),
          scrollPadBottom: +(parseFloat(getComputedStyle(p).scrollPaddingBottom) || 0).toFixed(2),
        };
      });
      t.log('Focus scroll clearance check: ' + JSON.stringify(focusCheck));
      t.expect(focusCheck.targetBottom <= focusCheck.cueTop + 0.5,
        `focused lower #panel button (${focusCheck.act}) clears sticky rail (bottom=${focusCheck.targetBottom} <= cueTop=${focusCheck.cueTop})`);
    },
  },
  {
    name: 'W6-S2-01 landscape_title_mode_subtitles_and_grid_symmetry: 844x390 Title shows all 4 mode subtitles, spans Daily full-width on 5-button Continue, keeps buttons >= 44px & <= 390.5px, and keeps .foot unclipped',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 844, height: 390 });

      for (const theme of ['light', 'dark']) {
        // Fresh 4-button Title state
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await page.reload({ waitUntil: 'load' });
        await waitFor(t, (s) => s.scene === 'title', 4000, `${theme} fresh title`);
        await t.game('setState', { settings: { motion: 'reduced', sound: false, theme } });
        await t.game('scene', 'title');
        await settle(page);
        await t.waitForStable(4000);

        const measureTitle = () => page.evaluate(() => {
          const pg = document.querySelector('#scene-title');
          const card = pg.querySelector('.title-card');
          const menu = card.querySelector('.menu:not(.small)');
          const foot = card.querySelector('.foot');
          const mr = menu.getBoundingClientRect();
          const btns = [...card.querySelectorAll('.btn')].map((b) => {
            const r = b.getBoundingClientRect();
            const sm = b.querySelector('small');
            const smCS = sm ? getComputedStyle(sm) : null;
            const smR = sm ? sm.getBoundingClientRect() : null;
            return {
              act: b.dataset.act + (b.dataset.arg ? ':' + b.dataset.arg : ''),
              inPrimary: menu.contains(b),
              top: +r.top.toFixed(2),
              bottom: +r.bottom.toFixed(2),
              left: +r.left.toFixed(2),
              right: +r.right.toFixed(2),
              width: +r.width.toFixed(2),
              height: +r.height.toFixed(2),
              hasSmall: !!sm,
              smallVisible: !!(sm && smCS.display !== 'none' && smCS.visibility !== 'hidden' && smR.height > 0 && smR.width > 0),
              smallText: sm?.textContent?.trim() || '',
            };
          });
          const fr = foot?.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          return {
            vw: innerWidth,
            vh: innerHeight,
            overflowX: document.documentElement.scrollWidth > innerWidth + 1 || pg.scrollWidth > pg.clientWidth + 1,
            overflowY: pg.scrollHeight - pg.clientHeight,
            pgHasMore: pg.classList.contains('has-more'),
            menuWidth: +mr.width.toFixed(2),
            cardBottom: +cr.bottom.toFixed(2),
            foot: fr ? { top: +fr.top.toFixed(2), bottom: +fr.bottom.toFixed(2), height: +fr.height.toFixed(2) } : null,
            btns,
          };
        });

        const fresh = await measureTitle();
        t.log(`844x390 ${theme} fresh 4-btn Title: ` + JSON.stringify(fresh));
        t.equal(fresh.overflowX, false, `${theme} fresh: zero horizontal overflow`);
        t.equal(fresh.pgHasMore, false, `${theme} fresh: no scroll overflow on Title (overflowY=${fresh.overflowY})`);
        t.expect(fresh.foot && fresh.foot.bottom <= 390.5, `${theme} fresh: .foot unclipped inside 390px (bottom=${fresh.foot?.bottom})`);
        for (const b of fresh.btns) {
          t.expect(b.height >= 44, `${theme} fresh: ${b.act} height >= 44px (${b.height})`);
          t.expect(b.bottom <= 390.5 && b.top >= 47.5 && b.right <= 844.5, `${theme} fresh: ${b.act} inside 844x390 (top=${b.top}, bot=${b.bottom})`);
        }
        const primaryFresh = fresh.btns.filter((b) => b.inPrimary);
        t.equal(primaryFresh.length, 4, `${theme} fresh: 4 primary mode buttons`);
        for (const act of ['goto:setup', 'quick', 'goto:era', 'daily']) {
          const b = primaryFresh.find((x) => x.act === act);
          t.expect(b && b.smallVisible && b.smallText.length > 0, `${theme} fresh: ${act} displays visible <small> subtitle ("${b?.smallText}")`);
        }
        if (theme === 'light') await maybeShot(page, 'w14b04-s201-title-844x390-fresh');

        // 5-button Continue Title state
        await t.game('newGame', { mode: 'trail', players: [H1], target: 4, seed: 4 });
        await t.game('scene', 'title');
        await waitFor(t, (s) => s.scene === 'title', 3000, `${theme} continue title`);
        await settle(page);
        await t.waitForStable(4000);

        const cont = await measureTitle();
        t.log(`844x390 ${theme} 5-btn Continue Title: ` + JSON.stringify(cont));
        t.equal(cont.overflowX, false, `${theme} continue: zero horizontal overflow`);
        t.equal(cont.pgHasMore, false, `${theme} continue: no scroll overflow on Title (overflowY=${cont.overflowY})`);
        t.expect(cont.foot && cont.foot.bottom <= 390.5, `${theme} continue: .foot sits cleanly unclipped inside 390px (bottom=${cont.foot?.bottom})`);
        for (const b of cont.btns) {
          t.expect(b.height >= 44, `${theme} continue: ${b.act} height >= 44px (${b.height})`);
          t.expect(b.bottom <= 390.5 && b.top >= 47.5 && b.right <= 844.5, `${theme} continue: ${b.act} inside 844x390 (top=${b.top}, bot=${b.bottom})`);
        }
        const primaryCont = cont.btns.filter((b) => b.inPrimary);
        t.equal(primaryCont.length, 5, `${theme} continue: 5 primary buttons incl. Continue`);
        for (const act of ['goto:setup', 'quick', 'goto:era', 'daily']) {
          const b = primaryCont.find((x) => x.act === act);
          t.expect(b && b.smallVisible && b.smallText.length > 0, `${theme} continue: ${act} displays visible <small> subtitle ("${b?.smallText}")`);
        }
        const dailyBtn = primaryCont.find((x) => x.act === 'daily');
        t.expect(dailyBtn && Math.abs(dailyBtn.width - cont.menuWidth) <= 2,
          `${theme} continue: Daily Challenge spans full menu width with zero orphan column (dailyW=${dailyBtn?.width}, menuW=${cont.menuWidth})`);
        if (theme === 'light') await maybeShot(page, 'w14b04-s201-title-844x390-continue');
        if (theme === 'dark') await maybeShot(page, 'w14b04-s201-title-844x390-continue-dark');
      }
    },
  },
  {
    name: 'W6-S2-05 mobile_dests_cue_debuttonized: 320x568 Choose .dests-cue renders as flat borderless <= 18px caption with pointer-events: none, >= 4.5:1 contrast, and COACH[1] clearance',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      await page.setViewportSize({ width: 320, height: 568 });
      await page.evaluate(() => { document.documentElement.style.setProperty('--sab', '0px'); });

      for (const theme of ['light', 'dark']) {
        await t.game('act', 'ui', 'coach-replay');
        await soloGame(t, {
          seed: 1405,
          target: 6,
          players: [H1, { kind: 'ai', name: 'Miss Promenade', level: 'medium' }],
          settings: { motion: 'reduced', seenCoach: false, sound: false, timer: 0, textScale: 1, theme, passScreen: false },
        });
        await phase(t, 'roll');
        await settle(page);
        await t.game('act', 'roll', 1);
        await phase(t, 'choose');
        await settle(page);
        await t.waitForStable(4000);

        const c = await page.evaluate(() => {
          const p = document.querySelector('#panel');
          const d = p.querySelector('.dests');
          const cue = p.querySelector('.dests-cue');
          const coach = p.querySelector('.coach[data-tip="move"]');
          const cs = getComputedStyle(cue);
          const pcs = getComputedStyle(p);
          const acs = getComputedStyle(p, '::after');
          const pr = p.getBoundingClientRect();
          const cueH = acs.content !== 'none' && acs.content !== '""' ? parseFloat(acs.height) || 0 : 0;
          const r = cue.getBoundingClientRect();
          const cr = coach ? coach.getBoundingClientRect() : null;
          return {
            destsHasMore: d.classList.contains('has-more'),
            text: cue.textContent.trim(),
            display: cs.display,
            pe: cs.pointerEvents,
            height: +r.height.toFixed(2),
            top: +r.top.toFixed(2),
            bottom: +r.bottom.toFixed(2),
            borderTop: parseFloat(cs.borderTopWidth) || 0,
            borderRight: parseFloat(cs.borderRightWidth) || 0,
            borderBottom: parseFloat(cs.borderBottomWidth) || 0,
            borderLeft: parseFloat(cs.borderLeftWidth) || 0,
            borderRadius: cs.borderRadius,
            bgColor: cs.backgroundColor,
            boxShadow: cs.boxShadow,
            color: cs.color,
            panelBg: pcs.backgroundColor,
            coachRect: cr ? { top: +cr.top.toFixed(2), bottom: +cr.bottom.toFixed(2) } : null,
            afterRect: cueH ? { top: +(pr.bottom - cueH).toFixed(2), bottom: +pr.bottom.toFixed(2) } : null,
          };
        });
        const cr = contrastRatio(parseRgb(c.color), parseRgb(c.panelBg));
        const bgAlpha = parseRgb(c.bgColor).a;
        t.log(`320x568 ${theme} .dests-cue: ` + JSON.stringify({ ...c, contrast: +cr.toFixed(2), bgAlpha }));

        t.equal(c.destsHasMore, true, `${theme}: .dests.has-more active`);
        t.expect(c.display !== 'none' && c.height > 0 && c.height <= 18.5, `${theme}: .dests-cue visible and compact <= 18px (got ${c.height}px)`);
        t.equal(c.pe, 'none', `${theme}: .dests-cue remains pointer-events: none (CD-WF6-57)`);
        t.expect(/3 more stops below · 1 stamp ↓/.test(c.text), `${theme}: exact stop/stamp count text preserved ("${c.text}")`);
        // Flat de-buttonized chrome assertions:
        t.equal(c.borderTop + c.borderRight + c.borderBottom + c.borderLeft, 0, `${theme}: .dests-cue has 0px border (de-buttonized)`);
        t.equal(bgAlpha, 0, `${theme}: .dests-cue has transparent background (bg=${c.bgColor})`);
        t.equal(c.boxShadow, 'none', `${theme}: .dests-cue has no drop shadow (${c.boxShadow})`);
        t.equal(c.borderRadius, '0px', `${theme}: .dests-cue has no pill border-radius (${c.borderRadius})`);
        t.expect(cr >= 4.5, `${theme}: .dests-cue text contrast >= 4.5:1 on #panel surface (got ${cr.toFixed(2)}:1)`);
        // COACH[1] clearance preserved
        t.expect(c.coachRect && c.coachRect.bottom <= 568, `${theme}: COACH[1] stays <= 568px (bottom=${c.coachRect?.bottom})`);
        t.equal(overlapY(c.coachRect, { top: c.top, bottom: c.bottom }), 0, `${theme}: COACH[1] clears .dests-cue`);
        t.equal(overlapY(c.coachRect, c.afterRect), 0, `${theme}: COACH[1] clears #panel.has-more::after`);
        await maybeShot(page, `w14b04-s205-dests-cue-320-${theme}`);
      }
    },
  },
];
