// WF-7 Wave 9 Batch W9-B01 regression tests for W6-S5-02 (theme_switch_repaints_all_canvas_branches):
// Dynamic theme switches (Settings -> Theme: Night -> Done and OS prefers-color-scheme light -> dark -> light)
// invoke UI.repaintIcons(), immediately updating all three theme-sensitive branches of paintCanvases():
// (1) currentColor canvas.ico in #panel and #scene-help (>= 7:1 contrast in both light and dark),
// (2) data-landmark="1" brass rim specular highlights (warm gold in light vs cool moonlight in dark), and
// (3) ?art=0 fallback canvas.stampc palettes (lifted >= 4.5:1 contrast in dark, exact revert in light).
import fs from 'node:fs';
import path from 'node:path';
import { soloGame, phase, waitFor, H1 } from './helpers.mjs';

function relLum([r, g, b]) {
  return [r, g, b].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0);
}

function contrast(rgbA, rgbB) {
  const l1 = relLum(rgbA), l2 = relLum(rgbB);
  return +((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2);
}

async function inspectCurrentColorIcons(page, selector) {
  return page.evaluate((sel) => {
    const parseRgb = (s) => (s.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number);
    const opaqueBg = (el) => {
      for (let cur = el; cur; cur = cur.parentElement) {
        const bg = getComputedStyle(cur).backgroundColor;
        const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (m && (m[4] === undefined || parseFloat(m[4]) >= 0.85)) return [+m[1], +m[2], +m[3]];
      }
      return parseRgb(getComputedStyle(document.body).backgroundColor);
    };
    return [...document.querySelectorAll(sel)].map((c) => {
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const icon = c.dataset.icon;
      let rSum = 0, gSum = 0, bSum = 0, n = 0;
      const cx = c.width / 2, cy = c.height / 2, rMax = icon === 'landmark' ? c.width * 0.14 : c.width;
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if (icon === 'landmark' && Math.hypot(x - cx, y - cy) > rMax) continue;
          const o = (y * c.width + x) * 4;
          if (d[o + 3] >= 180) { rSum += d[o]; gSum += d[o + 1]; bSum += d[o + 2]; n++; }
        }
      }
      const inkRgb = n ? [Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)] : [0, 0, 0];
      return {
        icon,
        n,
        inkRgb,
        cssInk: parseRgb(getComputedStyle(c).color),
        bgRgb: opaqueBg(c),
      };
    });
  }, selector);
}

async function inspectLandmarkRims(page, selector) {
  return page.evaluate((sel) => {
    return [...document.querySelectorAll(sel)].map((c) => {
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const s = c.width / 2;
      // Sample the lower-right rim arc around 45 deg (0.82 gradient stop: #fff6c8 light vs #dce8ff dark).
      let rSum = 0, gSum = 0, bSum = 0, n = 0;
      for (let y = Math.floor(s); y < c.height; y++) {
        for (let x = Math.floor(s); x < c.width; x++) {
          const dist = Math.hypot(x - s, y - s);
          if (dist < s * 0.78 || dist > s * 0.90) continue;
          const o = (y * c.width + x) * 4;
          if (d[o + 3] < 200) continue;
          // Focus on the bright specular band along the inner rim (high luma).
          const lum = 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
          if (lum >= 195) { rSum += d[o]; gSum += d[o + 1]; bSum += d[o + 2]; n++; }
        }
      }
      return {
        icon: c.dataset.icon,
        n,
        specRgb: n ? [Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)] : null,
      };
    });
  }, selector);
}

async function inspectStampCanvases(page, selector) {
  return page.evaluate((sel) => {
    const parseRgb = (s) => (s.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map(Number);
    const bg = (() => {
      const el = document.querySelector('#modal .mcard.passport') || document.body;
      return parseRgb(getComputedStyle(el).backgroundColor);
    })();
    return [...document.querySelectorAll(sel)].map((c) => {
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let rSum = 0, gSum = 0, bSum = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] >= 180) { rSum += d[i]; gSum += d[i + 1]; bSum += d[i + 2]; n++; }
      }
      return {
        d: c.dataset.d,
        have: c.dataset.have === '1',
        n,
        inkRgb: n ? [Math.round(rSum / n), Math.round(gSum / n), Math.round(bSum / n)] : null,
        bgRgb: bg,
      };
    });
  }, selector);
}

export const tests = [
  {
    name: 'W6-S5-02 theme_switch_repaints_all_canvas_branches: Settings Night toggle and OS prefers-color-scheme flips repaint currentColor icons (>= 7:1), landmark rims, and ?art=0 stampc',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      const shotDir = process.env.W9_B01_SHOT_DIR;
      if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

      const checkIcons = (rows, mode, ctxLabel) => {
        t.expect(rows.length > 0, `${ctxLabel}: found mounted currentColor canvas.ico (${rows.length})`);
        for (const r of rows) {
          const cr = contrast(r.inkRgb, r.bgRgb);
          const dist = Math.max(Math.abs(r.inkRgb[0] - r.cssInk[0]), Math.abs(r.inkRgb[1] - r.cssInk[1]), Math.abs(r.inkRgb[2] - r.cssInk[2]));
          t.expect(cr >= 7.0, `${ctxLabel} [${r.icon}] (${mode}): contrast ${cr}:1 >= 7:1 (ink=${r.inkRgb}, bg=${r.bgRgb})`);
          t.expect(dist <= 18, `${ctxLabel} [${r.icon}] (${mode}): painted RGB ${r.inkRgb} tracks computed color ${r.cssInk} (maxDiff=${dist})`);
        }
      };

      const checkRims = (rows, dark, ctxLabel) => {
        t.expect(rows.length > 0, `${ctxLabel}: found data-landmark="1" canvas.ico (${rows.length})`);
        for (const r of rows) {
          t.expect(r.n > 0 && !!r.specRgb, `${ctxLabel} [${r.icon}]: sampled rim highlight (${r.n} px)`);
          const [rr, , bb] = r.specRgb;
          if (dark) t.expect(bb > rr + 5, `${ctxLabel} [${r.icon}] (dark): moonlit rim highlight B > R (${r.specRgb})`);
          else t.expect(rr > bb + 5, `${ctxLabel} [${r.icon}] (light): warm gold rim highlight R > B (${r.specRgb})`);
        }
      };

      // ---- Part 1: Default art (Settings -> Night -> Done AND OS prefers-color-scheme light -> dark -> light) ----
      await page.emulateMedia({ colorScheme: 'light' });
      await soloGame(t, {
        target: 4,
        seed: 71,
        players: [H1],
        settings: { theme: 'light', motion: 'reduced', seenCoach: true, timer: 0, sound: false },
      });
      await waitFor(t, (s) => s.scene === 'game' && s.art.pending === 0 && s.trail?.phase === 'roll', 8000, 'light trail ready');

      // Roll 5 from node 0 -> shows Quapaw Baths (data-landmark="1") and Ballfields trolley stop (data-ink="currentColor").
      await t.game('act', 'roll', 5);
      await phase(t, 'choose');
      await t.waitFrames(3);

      // Visit #scene-help once so its legend markup is cached in last.help, then return to #scene-game.
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'help cached');
      await t.waitFrames(2);
      const helpLight = await inspectCurrentColorIcons(page, '#scene-help canvas.ico[data-ink="currentColor"]');
      checkIcons(helpLight, 'light', 'initial #scene-help');
      await page.locator('#scene-help [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'choose', 4000, 'back to game');
      await t.waitFrames(2);

      const panelLight = await inspectCurrentColorIcons(page, '#panel canvas.ico[data-ink="currentColor"]');
      const rimsLight = await inspectLandmarkRims(page, '#panel canvas.ico[data-landmark="1"]');
      checkIcons(panelLight, 'light', 'initial #panel');
      checkRims(rimsLight, false, 'initial #panel');

      // 1A. Dynamic switch via Settings -> Theme: Night -> Done (without changing turn state or re-rolling).
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 4000, 'settings open');
      await page.locator('#scene-settings [data-arg="theme=dark"]').click();
      await waitFor(t, (s) => s.ui.theme === 'dark', 4000, 'dark applied');
      await page.locator('#scene-settings [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'choose', 4000, 'returned from settings');
      await t.waitFrames(3);

      const panelSettingsDark = await inspectCurrentColorIcons(page, '#panel canvas.ico[data-ink="currentColor"]');
      const rimsSettingsDark = await inspectLandmarkRims(page, '#panel canvas.ico[data-landmark="1"]');
      checkIcons(panelSettingsDark, 'dark', 'Settings->Night->Done #panel');
      checkRims(rimsSettingsDark, true, 'Settings->Night->Done #panel');
      if (shotDir) await page.screenshot({ path: path.join(shotDir, 'w9b01-s502-settings-night-panel-desktop.png') });

      // Re-open cached #scene-help: icons must already be repainted in dark ink.
      await page.locator('#btn-help').click();
      await waitFor(t, (s) => s.scene === 'help', 4000, 'cached help after Night');
      await t.waitFrames(2);
      const helpSettingsDark = await inspectCurrentColorIcons(page, '#scene-help canvas.ico[data-ink="currentColor"]');
      checkIcons(helpSettingsDark, 'dark', 'Settings->Night->Done #scene-help');
      if (shotDir) {
        await page.locator('#scene-help h3:has-text("Special spaces")').scrollIntoViewIfNeeded();
        await t.waitFrames(2);
        await page.screenshot({ path: path.join(shotDir, 'w9b01-s502-settings-night-help-desktop.png') });
      }
      await page.locator('#scene-help [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'choose', 4000, 'back to game for OS test');

      // 1B. Switch to Theme: System ('auto') under light OS -> then emulateMedia light -> dark -> light in-place.
      await page.locator('#btn-settings').click();
      await waitFor(t, (s) => s.scene === 'settings', 4000, 'settings for auto');
      await page.locator('#scene-settings [data-arg="theme=auto"]').click();
      await waitFor(t, (s) => s.ui.theme === 'light', 4000, 'auto resolves light');
      await page.locator('#scene-settings [data-act="back"]').click();
      await waitFor(t, (s) => s.scene === 'game' && s.trail?.phase === 'choose', 4000, 'back to game in auto light');
      await t.waitFrames(2);

      checkIcons(await inspectCurrentColorIcons(page, '#panel canvas.ico[data-ink="currentColor"]'), 'light', 'auto-light #panel');
      checkRims(await inspectLandmarkRims(page, '#panel canvas.ico[data-landmark="1"]'), false, 'auto-light #panel');

      // Flip OS light -> dark in place (no scene change, no re-roll).
      await page.emulateMedia({ colorScheme: 'dark' });
      await waitFor(t, (s) => s.ui.theme === 'dark', 4000, 'OS dark applied');
      await t.waitFrames(2);
      const panelOsDark = await inspectCurrentColorIcons(page, '#panel canvas.ico[data-ink="currentColor"]');
      const rimsOsDark = await inspectLandmarkRims(page, '#panel canvas.ico[data-landmark="1"]');
      const helpOsDark = await inspectCurrentColorIcons(page, '#scene-help canvas.ico[data-ink="currentColor"]');
      checkIcons(panelOsDark, 'dark', 'OS light->dark #panel');
      checkRims(rimsOsDark, true, 'OS light->dark #panel');
      checkIcons(helpOsDark, 'dark', 'OS light->dark cached #scene-help');

      // Flip OS dark -> light in place.
      await page.emulateMedia({ colorScheme: 'light' });
      await waitFor(t, (s) => s.ui.theme === 'light', 4000, 'OS light restored');
      await t.waitFrames(2);
      const panelOsLight = await inspectCurrentColorIcons(page, '#panel canvas.ico[data-ink="currentColor"]');
      const rimsOsLight = await inspectLandmarkRims(page, '#panel canvas.ico[data-landmark="1"]');
      const helpOsLight = await inspectCurrentColorIcons(page, '#scene-help canvas.ico[data-ink="currentColor"]');
      checkIcons(panelOsLight, 'light', 'OS dark->light #panel');
      checkRims(rimsOsLight, false, 'OS dark->light #panel');
      checkIcons(helpOsLight, 'light', 'OS dark->light cached #scene-help');

      // ---- Part 2: ?art=0 fallback canvas.stampc + canvas.ico repaint on dynamic theme flips ----
      const baseUrl = page.url().split('?')[0];
      const sub = await page.context().newPage();
      try {
        await sub.setViewportSize({ width: 1280, height: 800 });
        await sub.emulateMedia({ colorScheme: 'light' });
        await sub.goto(baseUrl + '?art=0', { waitUntil: 'networkidle' });
        await sub.waitForFunction(() => !!window.__game);
        await sub.evaluate(() => {
          window.__game.seed(71);
          window.__game.setState({ settings: { theme: 'auto', motion: 'reduced', seenCoach: true, timer: 0, sound: false, passScreen: false } });
          window.__game.newGame({ mode: 'trail', seed: 71, target: 4, players: [{ name: 'Ada', kind: 'human' }] });
          window.__game.setState({
            trail: {
              phase: 'roll',
              players: [{ node: 0, stamps: ['Places & Landmarks', 'Food & Culture', 'Legends & Oddities', 'People'], tickets: 4 }],
            },
          });
          window.__game.act('roll', 5);
        });
        await sub.waitForFunction(() => window.__game.getState().trail?.phase === 'choose');
        await sub.evaluate(() => window.__game.act('ui', 'passport'));
        await sub.waitForFunction(() => window.__game.getState().ui.modal === 'passport');
        await sub.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const stampsLight = await inspectStampCanvases(sub, '#modal canvas.stampc');
        const earnedLight = stampsLight.filter((s) => s.have);
        t.equal(stampsLight.length, 8, '?art=0 Passport renders 8 canvas.stampc');
        t.equal(earnedLight.length, 4, '?art=0 Passport renders 4 earned canvas.stampc');

        // Flip OS light -> dark while Passport modal stays mounted (cached HTML).
        await sub.emulateMedia({ colorScheme: 'dark' });
        await sub.waitForFunction(() => window.__game.getState().ui.theme === 'dark');
        await sub.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const stampsDark = await inspectStampCanvases(sub, '#modal canvas.stampc');
        const earnedDark = stampsDark.filter((s) => s.have);
        for (const sd of earnedDark) {
          const sl = earnedLight.find((x) => x.d === sd.d);
          const crDark = contrast(sd.inkRgb, sd.bgRgb);
          const lumLight = relLum(sl.inkRgb);
          const lumDark = relLum(sd.inkRgb);
          t.expect(lumDark > lumLight + 0.05, `?art=0 stampc [${sd.d}] palette lifts in dark mode (${sl.inkRgb} -> ${sd.inkRgb})`);
          t.expect(crDark >= 4.5, `?art=0 stampc [${sd.d}] dark contrast ${crDark}:1 >= 4.5:1 (ink=${sd.inkRgb}, bg=${sd.bgRgb})`);
        }
        // Also verify #panel icons behind the modal updated in ?art=0.
        checkIcons(await inspectCurrentColorIcons(sub, '#panel canvas.ico[data-ink="currentColor"]'), 'dark', '?art=0 OS dark #panel');
        checkRims(await inspectLandmarkRims(sub, '#panel canvas.ico[data-landmark="1"]'), true, '?art=0 OS dark #panel');
        if (shotDir) await sub.screenshot({ path: path.join(shotDir, 'w9b01-s502-noart-night-passport-desktop.png') });

        // Flip OS dark -> light: stampc palette must revert to original light RGB.
        await sub.emulateMedia({ colorScheme: 'light' });
        await sub.waitForFunction(() => window.__game.getState().ui.theme === 'light');
        await sub.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const stampsBack = await inspectStampCanvases(sub, '#modal canvas.stampc');
        for (const sb of stampsBack.filter((s) => s.have)) {
          const sl = earnedLight.find((x) => x.d === sb.d);
          const diff = Math.max(Math.abs(sb.inkRgb[0] - sl.inkRgb[0]), Math.abs(sb.inkRgb[1] - sl.inkRgb[1]), Math.abs(sb.inkRgb[2] - sl.inkRgb[2]));
          t.expect(diff <= 4, `?art=0 stampc [${sb.d}] reverts cleanly on dark->light (${sb.inkRgb} vs ${sl.inkRgb})`);
        }

        t.log(JSON.stringify({
          panelSettingsDark: panelSettingsDark.map((x) => ({ icon: x.icon, ink: x.inkRgb, cr: contrast(x.inkRgb, x.bgRgb) })),
          rimsLight: rimsLight.map((x) => x.specRgb),
          rimsSettingsDark: rimsSettingsDark.map((x) => x.specRgb),
          earnedLight: earnedLight.map((x) => ({ d: x.d, ink: x.inkRgb })),
          earnedDark: earnedDark.map((x) => ({ d: x.d, ink: x.inkRgb, cr: contrast(x.inkRgb, x.bgRgb) })),
        }));
      } finally {
        await sub.close();
      }
    },
  },
];
