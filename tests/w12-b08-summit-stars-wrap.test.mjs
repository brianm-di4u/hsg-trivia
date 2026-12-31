// WF-7 Wave 12 Batch W12-B08 regression test for W6-S6-03:
// Verifies Trail Record's Summit Stars table (.rec-table.stars) never splits 'Day Trip',
// 'Weekend', or 'Grand Tour' mid-word at 320x568 + html.android + 130% text scale,
// preserves table-layout: fixed, zero horizontal overflow, aligned columns, and >= 44 px targets.
import assert from 'node:assert/strict';

async function waitFor(t, fn, timeout = 5000, msg = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const s = await t.state();
    if (fn(s)) return s;
    await t.page.waitForTimeout(25);
  }
  throw new Error(`timed out waiting for ${msg}`);
}

async function inspectSummitStars(page) {
  return page.evaluate(() => {
    const table = document.querySelector('#scene-record .rec-table.stars');
    const card = document.querySelector('#scene-record .record-card');
    if (!table || !card) return { missing: true };
    const tr = table.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const wordBoxes = (el) => {
      const out = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.nodeValue || '';
        for (const m of text.matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(node, m.index);
          r.setEnd(node, m.index + m[0].length);
          const rects = [...r.getClientRects()].filter((b) => b.width > 0.5 && b.height > 0.5);
          const ys = [];
          for (const b of rects) {
            if (!ys.some((y) => Math.abs(y - b.top) <= 2)) ys.push(b.top);
          }
          out.push({ word: m[0], lines: ys.length, maxWidth: Math.round(Math.max(0, ...rects.map((b) => b.width)) * 10) / 10 });
        }
      }
      return out;
    };
    const rowHeaders = [...table.querySelectorAll('tbody th[scope="row"]')].map((th) => ({
      text: th.textContent.replace(/\s+/g, ' ').trim(),
      width: Math.round(th.getBoundingClientRect().width * 10) / 10,
      words: wordBoxes(th),
    }));
    const colHeaders = [...table.querySelectorAll('thead th')].map((th) => ({
      text: th.textContent.replace(/\s+/g, ' ').trim(),
      width: Math.round(th.getBoundingClientRect().width * 10) / 10,
      words: wordBoxes(th),
    }));
    const cells = [...table.querySelectorAll('th, td')].map((c) => {
      const r = c.getBoundingClientRect();
      return {
        text: c.textContent.replace(/\s+/g, ' ').trim(),
        left: r.left,
        right: r.right,
        insideTable: r.left >= tr.left - 0.5 && r.right <= tr.right + 0.5,
      };
    });
    const scopeBtns = [...document.querySelectorAll('#scene-record .rec-scope button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { text: b.textContent.trim(), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    });
    return {
      missing: false,
      tableLayout: getComputedStyle(table).tableLayout,
      tableWidth: Math.round(tr.width * 10) / 10,
      tableInsideCard: tr.left >= cr.left - 0.5 && tr.right <= cr.right + 0.5,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      pageOverflow: document.querySelector('#scene-record')
        ? document.querySelector('#scene-record').scrollWidth - document.querySelector('#scene-record').clientWidth
        : 0,
      rowHeaders,
      colHeaders,
      allCellsInsideTable: cells.every((c) => c.insideTable),
      scopeBtns,
    };
  });
}

export const tests = [
  {
    name: 'W6-S6-03 record_summit_stars_no_midword_wrap_320_130: Summit Stars row headers render with zero mid-word line breaks at 320x568 + html.android + 130% text scale, zero overflow, and aligned fixed columns',
    viewports: ['mobile'],
    async run(t) {
      const page = t.page;
      const configs = [
        { w: 320, h: 568, theme: 'light', scale: 1.3, android: true, tag: '320-light-130-android', shot: true },
        { w: 320, h: 568, theme: 'dark', scale: 1.3, android: true, tag: '320-dark-130-android', shot: true },
        { w: 390, h: 844, theme: 'light', scale: 1.3, android: true, tag: '390-light-130-android', shot: false },
        { w: 430, h: 932, theme: 'light', scale: 1.15, android: true, tag: '430-light-115-android', shot: false },
      ];

      await page.locator('#scene-title [data-act="goto"][data-arg="record"]').click();
      await waitFor(t, (s) => s.scene === 'record', 4000, 'initial record');

      for (const cfg of configs) {
        await page.setViewportSize({ width: cfg.w, height: cfg.h });
        await page.evaluate(({ theme, scale, android }) => {
          document.documentElement.classList.toggle('android', android);
          document.documentElement.style.setProperty('--edge-guard', android ? '24px' : '0px');
          window.__game.setState({ settings: { theme, textScale: scale, motion: 'reduced', sound: false, seenCoach: true } });
        }, cfg);

        await page.locator('#scene-record .rec-table.stars').scrollIntoViewIfNeeded();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const info = await inspectSummitStars(page);
        t.log(`${cfg.tag}:`, JSON.stringify({
          tableLayout: info.tableLayout,
          tableWidth: info.tableWidth,
          docOverflow: info.docOverflow,
          pageOverflow: info.pageOverflow,
          colHeaders: info.colHeaders,
          rowHeaders: info.rowHeaders,
        }));

        assert.equal(info.missing, false, `${cfg.tag}: Summit Stars table rendered`);
        assert.equal(info.tableLayout, 'fixed', `${cfg.tag}: table-layout stays fixed`);
        assert.ok(info.docOverflow <= 0, `${cfg.tag}: zero document horizontal overflow (got ${info.docOverflow})`);
        assert.ok(info.pageOverflow <= 0, `${cfg.tag}: zero #scene-record horizontal overflow (got ${info.pageOverflow})`);
        assert.equal(info.tableInsideCard, true, `${cfg.tag}: table stays inside .record-card`);
        assert.equal(info.allCellsInsideTable, true, `${cfg.tag}: all cells stay aligned within table`);

        assert.deepEqual(
          info.rowHeaders.map((r) => r.text),
          ['Day Trip', 'Weekend', 'Grand Tour'],
          `${cfg.tag}: expected all three Summit Stars trip rows`,
        );

        for (const rh of info.rowHeaders) {
          for (const w of rh.words) {
            assert.equal(w.lines, 1, `${cfg.tag}: row header "${rh.text}" word "${w.word}" must not split mid-word (got ${w.lines} lines, cell width=${rh.width}px)`);
          }
        }
        for (const ch of info.colHeaders) {
          for (const w of ch.words) {
            assert.equal(w.lines, 1, `${cfg.tag}: column header "${ch.text}" word "${w.word}" must not split mid-word (got ${w.lines} lines, cell width=${ch.width}px)`);
          }
        }
        for (const b of info.scopeBtns) {
          assert.ok(b.w >= 44 && b.h >= 44, `${cfg.tag}: Record button "${b.text}" stays >= 44x44 (got ${b.w}x${b.h})`);
        }

        if (cfg.shot) {
          await t.shot(`w12b08-s603-record-${cfg.tag}`, { wait: false });
        }
      }
    },
  },
];
