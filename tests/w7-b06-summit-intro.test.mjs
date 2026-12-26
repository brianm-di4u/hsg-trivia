// WF-7 Wave 7 Batch W7-B06 regression tests for W6-S1-01 (summit-intro-copy-order-desktop-mobile):
// The Summit weather-vane intro modal reads coherently top-to-bottom with no trailing anticipatory
// ellipsis below the revealed category badge, while keeping the lead line, spun category (.vane),
// miss-penalty rules (.hint), Mountain Tower illustration (.mbanner), and both action buttons (.mfoot)
// immediately visible without scrolling on desktop (1280x800) and mobile (390x844, 320x568), both
// before and after activating 'Spin the vane again · once'.
import { H1, soloGame, moveTo, phase } from './helpers.mjs';

const ALL4 = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];

async function arriveSummit(t, { width, height, textScale = 1, seed = 711 }) {
  const page = t.page;
  await page.setViewportSize({ width, height });
  await soloGame(t, {
    players: [H1],
    target: 4,
    seed,
    settings: { timer: 0, motion: 'reduced', textScale, theme: 'light', sound: false, seenCoach: true },
  });
  const s0 = await t.state();
  await t.game('setState', { trail: { phase: 'roll', roll: null, dests: [], players: [{ node: 68, stamps: ALL4, tickets: 6 }] } });
  await moveTo(t, 68, 1, s0.board.tower);
  await phase(t, 'summit');
  await page.waitForSelector('.summit .mbanner img[data-art="land-tower"]', { timeout: 6000 });
  await page.waitForFunction(() => {
    const im = document.querySelector('.summit .mbanner img[data-art="land-tower"]');
    return !!im && im.complete && im.naturalWidth > 0;
  }, null, { timeout: 6000 });
  await t.waitFrames(2);
}

async function inspectSummitModal(page) {
  return page.evaluate(() => {
    const summit = document.querySelector('#modal .summit');
    const vc = summit.querySelector('.vane-copy');
    const mhead = vc.querySelector('.mhead');
    const title = vc.querySelector('#mtitle');
    const vane = vc.querySelector('.vane');
    const hint = vc.querySelector('.hint');
    const banner = vc.querySelector('.mbanner');
    const foot = summit.querySelector('.mfoot');
    const ps = [...vc.querySelectorAll('p')];
    const children = [...vc.children];
    const vcr = vc.getBoundingClientRect();
    const inVC = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top >= vcr.top - 0.5 && r.bottom <= vcr.bottom + 0.5 && r.height > 0;
    };
    const inVP = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5;
    };
    const buttons = [...foot.querySelectorAll('button')].map((b) => {
      const r = b.getBoundingClientRect();
      return {
        act: b.dataset.act || '',
        text: b.innerText.trim(),
        w: r.width,
        h: r.height,
        inView: inVP(b),
      };
    });
    const vaneIdx = children.indexOf(vane);
    const hintIdx = children.indexOf(hint);
    const bannerIdx = children.indexOf(banner);
    const paragraphs = ps.map((p) => ({
      cls: p.className,
      idx: children.indexOf(p),
      text: p.innerText.trim(),
      top: p.getBoundingClientRect().top,
      bottom: p.getBoundingClientRect().bottom,
      inVC: inVC(p),
    }));
    const belowVaneTexts = paragraphs.filter((p) => p.idx > vaneIdx).map((p) => p.text);
    const belowHintTexts = paragraphs.filter((p) => p.idx > hintIdx).map((p) => p.text);
    const leadP = paragraphs.find((p) => p.idx < vaneIdx) || null;
    return {
      fullText: summit.innerText.trim(),
      cat: vane.querySelector('strong')?.textContent?.trim() || '',
      scrollTop: vc.scrollTop,
      scrollOverflow: vc.scrollHeight - vc.clientHeight,
      mheadBottom: mhead.getBoundingClientRect().bottom,
      vaneTop: vane.getBoundingClientRect().top,
      vaneBottom: vane.getBoundingClientRect().bottom,
      hintTop: hint.getBoundingClientRect().top,
      hintBottom: hint.getBoundingClientRect().bottom,
      bannerTop: banner.getBoundingClientRect().top,
      bannerBottom: banner.getBoundingClientRect().bottom,
      footTop: foot.getBoundingClientRect().top,
      vaneIdx,
      hintIdx,
      bannerIdx,
      leadP,
      belowVaneTexts,
      belowHintTexts,
      vaneInVC: inVC(vane),
      hintInVC: inVC(hint),
      bannerInVC: inVC(banner),
      hintText: hint.innerText.trim(),
      buttons,
      titleText: title?.innerText?.trim() || '',
    };
  });
}

function assertSummitOrderAndFit(t, m, { label, expectRedraw, strictBannerNoScroll = true }) {
  t.equal(m.titleText, 'The Summit question', `${label}: title intact`);
  // 1. No dangling anticipatory ellipsis below the revealed category badge (or anywhere in Summit copy).
  const hasDanglingEllipsis = m.belowVaneTexts.some((txt) => /[…]$|\.\.\.$|swings to/i.test(txt));
  t.equal(hasDanglingEllipsis, false, `${label}: no trailing anticipatory ellipsis below .vane (belowVane=${JSON.stringify(m.belowVaneTexts)})`);
  t.equal(m.belowHintTexts.length, 0, `${label}: no narrative paragraph trailing after .hint above the photo (got ${JSON.stringify(m.belowHintTexts)})`);

  // 2. Coherent top-to-bottom dramatic order: heading -> lead naming 216-ft Mountain Tower & weather vane -> .vane -> .hint -> .mbanner -> .mfoot.
  t.expect(!!m.leadP, `${label}: concise lead sentence sits ABOVE the revealed .vane category badge`);
  if (m.leadP) {
    t.expect(/216-ft Mountain Tower/i.test(m.leadP.text) && /weather vane/i.test(m.leadP.text),
      `${label}: lead above .vane names 216-ft Mountain Tower and weather vane (${JSON.stringify(m.leadP.text)})`);
    t.expect(!/[…]$|\.\.\.$/.test(m.leadP.text), `${label}: lead avoids dangling ellipsis (${JSON.stringify(m.leadP.text)})`);
    t.expect(m.mheadBottom <= m.leadP.top + 1 && m.leadP.bottom <= m.vaneTop + 1,
      `${label}: visual order mhead -> lead -> vane (${m.mheadBottom.toFixed(1)} <= ${m.leadP.top.toFixed(1)}, ${m.leadP.bottom.toFixed(1)} <= ${m.vaneTop.toFixed(1)})`);
    t.equal(m.leadP.inVC, true, `${label}: lead line visible without scrolling`);
  }
  t.expect(m.vaneIdx < m.hintIdx && m.hintIdx < m.bannerIdx, `${label}: DOM order vane < hint < mbanner`);
  t.expect(m.vaneBottom <= m.hintTop + 1 && m.hintBottom <= m.bannerTop + 1,
    `${label}: visual order vane -> hint -> mbanner`);
  t.expect(m.bannerBottom <= m.footTop + 1, `${label}: visual order mbanner -> mfoot`);

  // 3. Preserve key Summit rules & copy invariants.
  t.expect(!/\(6\)/.test(m.fullText), `${label}: omits raw node index (6)`);
  t.expect(/Grand Promenade trailhead/i.test(m.hintText) && /8 movement points to the Tower/i.test(m.hintText),
    `${label}: hint retains Grand Promenade trailhead and 8 movement points`);
  t.expect(/up to one ticket/i.test(m.hintText) && /keep your stamps/i.test(m.hintText),
    `${label}: hint retains ticket penalty and stamp preservation`);

  // 4. Above-the-fold visibility without scrolling.
  t.equal(m.scrollTop, 0, `${label}: un-scrolled initial view`);
  t.equal(m.vaneInVC, true, `${label}: revealed .vane category badge visible without scrolling`);
  t.equal(m.hintInVC, true, `${label}: miss-penalty .hint visible without scrolling`);
  if (strictBannerNoScroll) {
    t.equal(m.bannerInVC, true, `${label}: Tower .mbanner fully visible without scrolling (overflow=${m.scrollOverflow})`);
  }

  // 5. Action buttons reachable and >= 44x44.
  const redrawBtn = m.buttons.find((b) => b.act === 'summit-redraw');
  const proceedBtn = m.buttons.find((b) => b.act === 'proceed');
  t.expect(!!proceedBtn && proceedBtn.inView && proceedBtn.w >= 44 && proceedBtn.h >= 44,
    `${label}: Take the question button visible & >= 44x44`);
  if (expectRedraw) {
    t.expect(!!redrawBtn && redrawBtn.inView && redrawBtn.w >= 44 && redrawBtn.h >= 44,
      `${label}: Spin the vane again button visible & >= 44x44`);
  } else {
    t.equal(redrawBtn, undefined, `${label}: Spin the vane again button retired after one spin`);
  }
}

export const tests = [
  {
    name: 'W6-S1-01 summit-intro-copy-order-desktop-mobile: Summit intro reads coherently top-to-bottom with no dangling ellipsis below .vane before and after redraw on 1280x800, 390x844, and 320x568',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const page = t.page;
      const phone = t.viewport === 'mobile';
      const cases = phone
        ? [
          { id: '390x844', width: 390, height: 844, textScale: 1, seed: 711, shot: true },
          { id: '320x568', width: 320, height: 568, textScale: 1, seed: 712, shot: true },
          { id: '320x568-130', width: 320, height: 568, textScale: 1.3, seed: 713, shot: false },
        ]
        : [
          { id: '1280x800', width: 1280, height: 800, textScale: 1, seed: 711, shot: true },
        ];

      for (const cfg of cases) {
        await arriveSummit(t, cfg);
        const before = await inspectSummitModal(page);
        assertSummitOrderAndFit(t, before, { label: `${cfg.id} before-spin`, expectRedraw: true });
        if (cfg.shot) await t.shot(`w7b06-s101-summit-before-spin-${cfg.id}`, { wait: false });

        // Activate 'Spin the vane again · once' and verify updated category, coherent order, and fit.
        await page.locator('#modal [data-act="summit-redraw"]').click();
        await page.waitForFunction(() => !document.querySelector('#modal [data-act="summit-redraw"]'), null, { timeout: 4000 });
        await t.waitFrames(2);

        const after = await inspectSummitModal(page);
        t.expect(after.cat && after.cat !== before.cat, `${cfg.id}: redraw changes category (${before.cat} -> ${after.cat})`);
        assertSummitOrderAndFit(t, after, { label: `${cfg.id} after-spin`, expectRedraw: false });
        if (cfg.shot) await t.shot(`w7b06-s101-summit-after-spin-${cfg.id}`, { wait: false });
      }
    },
  },
];
