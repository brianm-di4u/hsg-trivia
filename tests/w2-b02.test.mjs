// WF-7 Wave 2 Batch W2-B02 regression tests:
// W1-S2-14 (Lakes dam boundary), W1-P-N05 (Solo review claim qualifier & accessible disclosure),
// W1-P-N06 (Happy Hollow cold spring separation & History document icon),
// W1-S1-12 (Transaction cues, free Express pass, transit-specific arrival cues, reduced/muted parity).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  // ---------------- W1-S2-14 ----------------
  node('W1-S2-14 PLACE_RES.lakes prioritizes hs-0173, hs-0552 and hs-0554 as whole words without matching substrings or crossing categories', () => {
    const bankBytes = fs.readFileSync(REPO + 'data/questions.json');
    const bankHash = crypto.createHash('sha256').update(bankBytes).digest('hex');
    const r = inNode(`
      const { BANK, PLACE_RES, isAbout, pickQuestion, getQ } = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const targets = ['hs-0173', 'hs-0552', 'hs-0554'];
      const lakesAll = BANK.filter(q => q.category === 'Nature & Lakes');
      const generic = lakesAll.find(q => !isAbout(q, 'lakes'));
      const matched = targets.map(id => ({ id, cat: getQ(id).category, about: isAbout(getQ(id), 'lakes') }));
      const picks = targets.map(id => {
        const asked = lakesAll.filter(q => q.id !== id && q.id !== generic.id).map(q => q.id);
        const picked = pickQuestion(makeRng(7), asked, { category: 'Nature & Lakes', place: 'lakes', skill: 0.5 });
        return { want: id, got: picked.id, cat: picked.category };
      });
      // Exhaust all local matches -> fallback stays inside Nature & Lakes
      const localIds = lakesAll.filter(q => isAbout(q, 'lakes')).map(q => q.id);
      const fb = pickQuestion(makeRng(11), localIds.slice(), { category: 'Nature & Lakes', place: 'lakes', skill: 0.5 });
      // Substring controls must NOT match
      const substrings = [
        { text: 'Maxine Temple Jones: Life of a Hot Springs Madam', about: isAbout({ question: 'Maxine Temple Jones: Life of a Hot Springs Madam' }, 'lakes') },
        { text: 'Storm damage along Central Avenue', about: isAbout({ question: 'Storm damage along Central Avenue' }, 'lakes') },
        { text: 'Adams Street crossing', about: isAbout({ question: 'Adams Street crossing' }, 'lakes') },
        { text: 'hs-0179 dammed', about: isAbout(getQ('hs-0179'), 'lakes') },
        { text: 'hs-0323 madam', about: isAbout(getQ('hs-0323'), 'lakes') },
        { text: 'hs-0429 madam', about: isAbout(getQ('hs-0429'), 'lakes') },
      ];
      // Cross-category control: hs-0568 is People ("Carpenter Dam") -> never drawn for Nature & Lakes
      const crossPool = [getQ('hs-0568'), generic];
      const crossPick = pickQuestion(makeRng(3), lakesAll.filter(q => q.id !== generic.id).map(q => q.id), { category: 'Nature & Lakes', place: 'lakes', skill: 0.5 });
      console.log(JSON.stringify({ source: PLACE_RES.lakes.source, matched, picks, fallback: { id: fb.id, cat: fb.category, about: isAbout(fb, 'lakes') }, substrings, crossCat: crossPick.category, crossId: crossPick.id, crossControlCat: getQ('hs-0568').category }));
    `);
    assert.ok(r.source.includes('\\bdam\\b'), 'uses whole-word \\bdam\\b boundary: ' + r.source);
    for (const m of r.matched) {
      assert.equal(m.cat, 'Nature & Lakes', m.id + ' stays in Nature & Lakes');
      assert.equal(m.about, true, m.id + ' recognized by PLACE_RES.lakes');
    }
    for (const p of r.picks) {
      assert.equal(p.got, p.want, p.want + ' prioritized over generic Lakes card');
      assert.equal(p.cat, 'Nature & Lakes');
    }
    assert.equal(r.fallback.cat, 'Nature & Lakes', 'fallback stays within Nature & Lakes');
    assert.equal(r.fallback.about, false, 'fallback picks generic in-category question after local pool exhausted');
    for (const s of r.substrings) {
      if (s.text === 'hs-0179 dammed') continue; // hs-0179 also names Lake Ouachita/Hamilton/Catherine via 'Lakes' not 'Lake '
      assert.equal(s.about, false, 'substring does not match: ' + s.text);
    }
    assert.equal(r.crossControlCat, 'People', 'hs-0568 is People');
    assert.equal(r.crossCat, 'Nature & Lakes', 'Lakes landmark never pulls People dam question');
    assert.notEqual(r.crossId, 'hs-0568');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'question bank bytes unchanged');
  }),

  // ---------------- W1-P-N05 ----------------
  node('W1-P-N05 shared confidence helpers preserve Local claim, omit confirmed badges, and support isolated summary fixture without bank edits', () => {
    const bankBytes = fs.readFileSync(REPO + 'data/questions.json');
    const bankHash = crypto.createHash('sha256').update(bankBytes).digest('hex');
    const r = inNode(`
      globalThis.document = { querySelector: () => null, addEventListener() {}, visibilityState: 'visible', body: { dataset: {}, className: '', classList: { toggle() {} } }, documentElement: { style: {} } };
      globalThis.window.addEventListener = () => {};
      const { getQ } = await imp('data.js');
      const { confidenceBadgeHTML, confidenceNoteHTML, reviewRowHTML } = await imp('ui.js');
      const claimQ = getQ('hs-0131');
      const confQ = getQ('hs-0173');
      const summaryFixture = { id: 'fixture-summary', question: 'Synthetic summary fixture?', answer: 'Yes', explanation: 'Fixture explanation.', source: 'Fixture Source', confidence: 'summary' };
      console.log(JSON.stringify({
        claimRowClosed: reviewRowHTML({ id: claimQ.id, correct: true }, 0, claimQ, false),
        claimRowOpen: reviewRowHTML({ id: claimQ.id, correct: false }, 0, claimQ, true),
        confRowClosed: reviewRowHTML({ id: confQ.id, correct: true }, 1, confQ, false),
        confRowOpen: reviewRowHTML({ id: confQ.id, correct: true }, 1, confQ, true),
        summaryBadge: confidenceBadgeHTML(summaryFixture.confidence, { key: 'live', open: true }),
        summaryNote: confidenceNoteHTML(summaryFixture.confidence, 'live', true),
        summaryRowOpen: reviewRowHTML({ id: summaryFixture.id, correct: true }, 2, summaryFixture, true),
      }));
    `);
    assert.ok(r.claimRowClosed.includes('badge claim') && r.claimRowClosed.includes('Local claim'), 'claim row shows Local claim badge while collapsed');
    assert.ok(!r.claimRowClosed.includes('class="rev-detail"'), 'compact default review hides detail block');
    assert.ok(r.claimRowOpen.includes('This is how the place bills itself; not independently verified.'), 'expanded claim row shows qualification context without hover');
    assert.ok(r.claimRowOpen.includes('Wikipedia: DeGray Lake'), 'expanded claim row shows exact source');
    assert.ok(!r.confRowClosed.includes('badge'), 'confirmed row acquires no badge');
    assert.ok(!r.confRowOpen.includes('badge-note') && r.confRowOpen.includes('Source:'), 'expanded confirmed row has explanation and source without claim note');
    assert.ok(r.summaryBadge.includes('Lightly verified') && r.summaryNote.includes('search summary') && r.summaryRowOpen.includes('Lightly verified'), 'isolated summary fixture renders cleanly');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'question bank bytes unchanged');
  }),
  {
    name: 'W1-P-N05 solo review keeps Local claim badge, exact explanation, source and 44px keyboard/touch disclosure across desktop and 320-430px portrait',
    async run(t) {
      const bank = JSON.parse(fs.readFileSync(REPO + 'data/questions.json', 'utf8')).questions;
      const byId = new Map(bank.map(q => [q.id, q]));
      // Controlled Quick 10 with two audited claims (hs-0580, hs-0525), hs-0131, plus confirmed items
      await t.seed(2);
      await t.game('setState', { settings: { timer: 0, motion: 'reduced', seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 2 });
      const liveChecked = { claimOpen: false, claimFb: false };
      for (let i = 0; i < 10; i++) {
        let s = await t.state();
        if (s.scene !== 'quiz') break;
        if (i === 0) {
          const b = byId.get('hs-0580');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        } else if (i === 1) {
          const b = byId.get('hs-0525');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        } else if (i === 2) {
          const b = byId.get('hs-0131');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        } else if (i === 3) {
          const b = byId.get('hs-0173');
          await t.game('setState', { question: { id: b.id, category: b.category, difficulty: b.difficulty, era: b.era, text: b.question, choices: [b.answer, ...b.wrong], correctIndex: 0, chosen: null, correct: null, removed: [], explanation: b.explanation, source: b.source, confidence: b.confidence } });
        }
        s = await t.state();
        if (i === 0) {
          const badgeBtn = t.page.locator('.qcard .badge.claim');
          t.equal(await badgeBtn.count(), 1, 'live claim card has one Local claim badge button');
          const box = await badgeBtn.boundingBox();
          t.expect(box && box.width >= 44 && box.height >= 44, `live claim button >= 44x44 (${box?.width}x${box?.height})`);
          if (t.viewport === 'desktop') {
            await badgeBtn.focus();
            await t.page.keyboard.press('Enter');
          } else {
            await badgeBtn.tap().catch(() => badgeBtn.click());
          }
          const note = await t.page.locator('.qcard .badge-note').innerText();
          t.expect(note.includes('This is how the place bills itself; not independently verified.'), 'live claim note opens without hover: ' + note);
          liveChecked.claimOpen = true;
        }
        // Answer hs-0580 right, miss hs-0525, answer rest right
        await t.game('act', 'answer', i === 1 ? 'wrong' : 'correct');
        if (i === 0 || i === 1) {
          const fbText = await t.page.locator('.qcard .fb').innerText();
          const b = byId.get(i === 0 ? 'hs-0580' : 'hs-0525');
          t.expect(fbText.includes('Local claim') && fbText.includes(b.explanation) && fbText.includes(b.source), 'feedback keeps Local claim, explanation and source for ' + b.id);
          liveChecked.claimFb = true;
        }
        await t.game('act', 'continue');
      }
      t.expect(liveChecked.claimOpen && liveChecked.claimFb, 'checked live claim card and feedback');
      const resStateBefore = await t.state();
      t.equal(resStateBefore.scene, 'results', 'reached solo results');
      const saveBefore = await t.page.evaluate(() => localStorage.getItem('hs-trivia-v1'));

      // Check compact default rows: claims (0, 1, 2) have Local claim badge; confirmed (3) has none
      const rowCheck = await t.page.evaluate(() => [...document.querySelectorAll('.review li')].slice(0, 4).map(li => ({
        cls: li.className,
        badges: [...li.querySelectorAll('.badge')].map(b => b.textContent.trim()),
        detailCount: li.querySelectorAll('.rev-detail').length,
        btn: li.querySelector('.rev-btn')?.getBoundingClientRect().toJSON(),
      })));
      t.equal(rowCheck[0].badges, ['Local claim'], 'hs-0580 (right) keeps Local claim in review');
      t.equal(rowCheck[1].badges, ['Local claim'], 'hs-0525 (wrong) keeps Local claim in review');
      t.equal(rowCheck[2].badges, ['Local claim'], 'hs-0131 keeps Local claim in review');
      t.equal(rowCheck[3].badges, [], 'hs-0173 (confirmed) acquires no badge');
      t.expect(rowCheck.every(r => r.detailCount === 0 && r.btn.width >= 44 && r.btn.height >= 44), 'review starts compact with >=44px controls');

      // Open details for claim (0, 1) and confirmed (3) via keyboard/touch without hover
      for (const idx of [0, 1, 3]) {
        const btn = t.page.locator(`[data-key="rev-${idx}"]`);
        if (t.viewport === 'desktop') {
          await btn.focus();
          await t.page.keyboard.press('Enter');
        } else {
          await btn.scrollIntoViewIfNeeded();
          await btn.tap().catch(() => btn.click());
        }
      }
      for (const [idx, id, isClaim] of [[0, 'hs-0580', true], [1, 'hs-0525', true], [3, 'hs-0173', false]]) {
        const b = byId.get(id);
        const det = await t.page.locator(`#rev-detail-${idx}`).innerText();
        t.expect(det.includes(b.explanation) && det.includes('Source: ' + b.source), `review detail ${id} has exact explanation and source`);
        t.equal(det.includes('not independently verified'), isClaim, `review detail ${id} claim context matches bank`);
      }

      // Reviewing changes neither score nor saved data
      const resStateAfter = await t.state();
      const saveAfter = await t.page.evaluate(() => localStorage.getItem('hs-trivia-v1'));
      t.equal(resStateAfter.quiz.score, resStateBefore.quiz.score, 'score unchanged by review');
      t.equal(saveAfter, saveBefore, 'saved counts unchanged by review');

      // Check responsive widths on mobile (320 and 430)
      if (t.viewport === 'mobile') {
        for (const w of [320, 430]) {
          await t.page.setViewportSize({ width: w, height: 640 });
          const over = await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
          t.equal(over, false, `no horizontal overflow on results review at ${w}px`);
        }
      }
    },
  },

  // ---------------- W1-P-N06 ----------------
  node('W1-P-N06 board classifies 13-47 as cold spring, 3-30 as thermal, and History uses document icon instead of steam', () => {
    const r = inNode(`
      const { VENT_PAIRS, THERMAL_VENTS, COLD_SPRING_PAIR, isColdSpring, ventPartner, ventKind, DISTRICT, NODES } = await imp('board.js');
      const { CAT } = await imp('data.js');
      console.log(JSON.stringify({
        vents: VENT_PAIRS, thermal: THERMAL_VENTS, cold: COLD_SPRING_PAIR,
        cold13: isColdSpring(13), cold47: isColdSpring(47), cold3: isColdSpring(3), cold30: isColdSpring(30),
        p13: ventPartner(13), p47: ventPartner(47), p3: ventPartner(3), p30: ventPartner(30),
        k13: ventKind(13), k47: ventKind(47), k3: ventKind(3), k30: ventKind(30),
        histIcon: CAT['History'].icon,
        hollowBlurb: DISTRICT.hollow.blurb,
        names: [3, 13, 30, 47].map(id => NODES[id].name),
      }));
    `);
    assert.deepEqual(r.thermal, [3, 30]);
    assert.deepEqual(r.cold, [13, 47]);
    assert.equal(r.cold13, true); assert.equal(r.cold47, true);
    assert.equal(r.cold3, false); assert.equal(r.cold30, false);
    assert.equal(r.p13, 47); assert.equal(r.p47, 13);
    assert.equal(r.p3, 30); assert.equal(r.p30, 3);
    assert.equal(r.k13, 'cold'); assert.equal(r.k47, 'cold');
    assert.equal(r.k3, 'thermal'); assert.equal(r.k30, 'thermal');
    assert.equal(r.histIcon, 'document', 'History uses period document icon, never steam');
    assert.equal(r.hollowBlurb, 'Home of a cold spring treated by ozone filtration');
    assert.deepEqual(r.names, ['Display Spring vent', 'Steam vent', 'Creek mouth vent', 'Happy Hollow Spring vent']);
  }),
  {
    name: 'W1-P-N06 Happy Hollow 13-47 uses exact cold-spring blurb, ripple mark and zero steam while 3-30 keeps Row thermal fact and trailhead 6 drops Quapaw dome',
    async run(t) {
      await t.page.mouse.click(5, 5);
      await t.game('setState', { settings: { sound: true, effects: true, softSteam: false, motion: 'reduced', seenCoach: true, timer: 0 } });
      await t.game('newGame', { mode: 'trail', players: [{ kind: 'human', name: 'Ada' }], target: 4, seed: 12 });
      const geo = await t.game('act', 'geo');
      // Verify 47 (Happy Hollow) and 13 are excluded from STEAM_SRC
      for (const cid of [13, 47]) {
        const n = geo.nodes[cid];
        const hasSteam = geo.steamSources.some(([sx, sy]) => Math.hypot(sx - n.x, sy - n.y) < 1);
        t.equal(hasSteam, false, `node ${cid} has no ambient steam emitter`);
      }
      for (const tid of [3, 30]) {
        const n = geo.nodes[tid];
        const hasSteam = geo.steamSources.some(([sx, sy]) => Math.hypot(sx - n.x, sy - n.y) < 1);
        t.equal(hasSteam, true, `thermal vent ${tid} keeps ambient steam emitter`);
      }

      // Roll 3 from Start (0) -> destination list shows Display Spring exit name and History uses document icon
      await t.game('act', 'roll', 3);
      const chooseList = await t.page.evaluate(() => [...document.querySelectorAll('#panel .dest')].map(b => ({
        arg: Number(b.dataset.arg),
        text: b.innerText.replace(/\s+/g, ' ').trim(),
        icon: b.querySelector('canvas.ico')?.dataset.icon || null,
      })));
      const disp = chooseList.find(x => x.arg === 3);
      t.expect(disp && disp.text.includes('Creek mouth vent') && disp.icon === 'vent', 'Display Spring destination names partner and vent icon: ' + JSON.stringify(disp));

      // Check both directions of cold spring 13 <-> 47 (Stay and Ride) and thermal 3 <-> 30 (Stay and Ride)
      const landViaRoll = async (from, to) => {
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: from, tickets: 5 }] } });
        await t.game('act', 'roll', 1);
        const destInfo = await t.page.evaluate((id) => {
          const b = document.querySelector(`#panel .dest[data-arg="${id}"]`);
          return b ? { text: b.innerText.replace(/\s+/g, ' ').trim(), icon: b.querySelector('canvas.ico')?.dataset.icon } : null;
        }, to);
        await t.game('act', 'choose', to);
        await t.game('act', 'finishAnim');
        return destInfo;
      };

      for (const [from, at, partner, cold] of [[12, 13, 47, true], [46, 47, 13, true], [2, 3, 30, false], [29, 30, 3, false]]) {
        const di = await landViaRoll(from, at);
        t.equal(di.icon, cold ? 'ripple' : 'vent', `dest ${at} uses ${cold ? 'ripple' : 'vent'} icon`);
        t.expect(di.text.includes(cold ? 'Cold spring' : 'Steam vent'), `dest ${at} kind text: ${di.text}`);
        const modal = await t.page.evaluate(() => ({
          title: document.querySelector('#mtitle')?.textContent?.trim(),
          text: document.querySelector('#modal')?.innerText || '',
          icon: document.querySelector('#modal canvas.ico')?.dataset.icon || null,
        }));
        if (cold) {
          t.equal(modal.icon, 'ripple', `cold modal at ${at} uses ripple icon`);
          t.expect(modal.text.includes('Home of a cold spring treated by ozone filtration'), `cold modal at ${at} carries exact Happy Hollow blurb`);
          t.expect(!modal.text.includes('143'), `cold modal at ${at} never cites 143 F`);
        } else {
          t.equal(modal.icon, 'vent', `thermal modal at ${at} uses vent icon`);
          t.expect(modal.text.includes('143 °F') && modal.text.includes('tunnel under Bathhouse Row'), `thermal modal at ${at} keeps 143 F and Row tunnel fact`);
        }
        // Stay: position unchanged, tickets unchanged, zero steam
        const logBeforeStay = (await t.state()).audio.log.length;
        await t.game('act', 'vent', false);
        const afterStay = await t.state();
        t.equal(afterStay.trail.players[0].node, at, `Stay at ${at} preserves position`);
        t.equal(afterStay.trail.players[0].tickets, 5, `Stay at ${at} costs 0 tickets`);
        const stayCues = afterStay.audio.log.slice(logBeforeStay).map(c => c.name);
        t.expect(!stayCues.includes('steam') && !stayCues.includes('ripple'), `Stay at ${at} emits no travel cue: ${stayCues}`);

        // Ride: reaches exact partner, 0 tickets, ripple for cold / single steam for thermal
        await landViaRoll(from, at);
        const logBeforeRide = (await t.state()).audio.log.length;
        await t.game('act', 'vent', true);
        await t.game('act', 'finishAnim');
        const afterRide = await t.state();
        t.equal(afterRide.trail.players[0].node, partner, `Ride from ${at} arrives at ${partner}`);
        t.equal(afterRide.trail.players[0].tickets, 5, `Ride from ${at} costs 0 tickets`);
        const rideCues = afterRide.audio.log.slice(logBeforeRide).map(c => c.name);
        if (cold) {
          t.equal(rideCues.filter(c => c === 'ripple').length, 1, `cold ride ${at}->${partner} emits one ripple: ${rideCues}`);
          t.equal(rideCues.filter(c => c === 'steam').length, 0, `cold ride ${at}->${partner} emits zero steam: ${rideCues}`);
        } else {
          t.equal(rideCues.filter(c => c === 'steam').length, 1, `thermal ride ${at}->${partner} emits one steam: ${rideCues}`);
        }
      }

      // Trailhead 6 herecard must not attach Quapaw's dome blurb; Quapaw (5) keeps it
      if (t.viewport === 'desktop') {
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 6 }] } });
        const thCap = await t.page.locator('.here figcaption').innerText();
        t.expect(thCap.includes('Grand Promenade trailhead') && !thCap.includes('tile dome') && !thCap.includes('1922'), 'trailhead 6 drops Quapaw dome blurb: ' + thCap);
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 5 }] } });
        const qCap = await t.page.locator('.here figcaption').innerText();
        t.expect(qCap.includes('Quapaw Baths') && qCap.includes('1922 · the widest front on the Row, under a tile dome'), 'Quapaw landmark keeps its blurb: ' + qCap);
      }

      // Help legend shows History document icon and Cold spring ripple alongside Steam vent
      await t.game('scene', 'help');
      const helpIcons = await t.page.evaluate(() => [...document.querySelectorAll('#scene-help .legend canvas.ico')].map(c => c.dataset.icon));
      t.expect(helpIcons.includes('document') && !helpIcons.includes('spring'), 'Help legend uses document for History: ' + helpIcons);
      t.expect(helpIcons.includes('vent') && helpIcons.includes('ripple'), 'Help legend distinguishes Steam vent and Cold spring');
    },
  },
];


