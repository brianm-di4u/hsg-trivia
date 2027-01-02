// WF-7 Wave 14 Batch W14-B06 regression test (W6-S1-01, W6-S1-02, W6-S1-03 / CD-WF6-51 / LEGACY-CD-WF0-10):
// 1. W6-S1-01: Guard 'lakes' in SUBJECT_ART so all 7 Lake Hamilton High School Sports questions
//    (hs-0251, hs-0252, hs-0253, hs-0262, hs-0274, hs-0275, hs-0279) resolve to land-ballfields
//    ('Illustration · The Ballfields') while Nature & Lakes Lake Hamilton questions retain land-lakes.
// 2. W6-S1-02: Omit only the contradicting numeric start-end year span in .qperiod when every explicit
//    4-digit year in q.text lies outside [ERA[q.era].start, ERA[q.era].end] (hs-0068, hs-0264, hs-0289,
//    hs-0317, hs-0323, hs-0424), keeping '<span class="qperiod">Question period: <Era Name></span>' and
//    preserving full numeric spans on in-era cards (e.g. hs-0069).
// 3. W6-S1-03: Selectively exclude unrelated dual-topic single-semicolon timeline rows outside frontier
//    in isStandaloneTimelineEvent() while preserving single-topic semicolon rows, ~573-ft, frontier >= 20
//    undated clean events, modern >= 60 undated clean events, and untouched data JSONs.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOT_DIR = process.env.W14_B06_SHOT_DIR || '';
const node = (name, run) => ({ name, node: true, run });
const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, rel))).digest('hex');

const BANK = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions;
const BY_ID = new Map(BANK.map((q) => [q.id, q]));

const LH_SPORTS_IDS = ['hs-0251', 'hs-0252', 'hs-0253', 'hs-0262', 'hs-0274', 'hs-0275', 'hs-0279'];
const LH_LAKES_IDS = ['hs-0121', 'hs-0122', 'hs-0140', 'hs-0141', 'hs-0174', 'hs-0553'];
const CROSS_ERA_CASES = [
  ['hs-0068', 'Question period: Gilded Spa', '1875–1920'],
  ['hs-0264', 'Question period: Modern Spa City', '2000–2026'],
  ['hs-0289', 'Question period: Gilded Spa', '1875–1920'],
  ['hs-0317', 'Question period: Roaring Spa Town', '1921–1946'],
  ['hs-0323', 'Question period: Midcentury Vapors', '1947–1967'],
  ['hs-0424', 'Question period: Revival Years', '1968–1999'],
];
const DUAL_TOPIC_IDX = [
  75, 76, 82, 83, 96, 98, 111, 120, 134, 148, 155, 162, 187,
  192, 210, 212, 216, 217, 218, 223, 225, 237, 244, 248, 250, 256, 263, 265, 292,
];
const SINGLE_TOPIC_SEMI_IDX = [
  18, 28, 38, 42, 50, 59, 74, 101, 104, 160, 168, 178, 195, 200, 207, 220, 247, 290, 319, 340,
];

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
    globalThis.document = { querySelector: () => null, body: { dataset: {} }, addEventListener() {} };
    globalThis.performance = globalThis.performance || { now: () => 0 };
    globalThis.ASSET_MANIFEST = JSON.parse(fs.readFileSync('assets/manifest.json', 'utf8'));
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 1200));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

async function maybeShot(t, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(SHOT_DIR, `${name}-${t.viewport}.png`) });
}

export const tests = [
  node('W6-S1-01 & W6-S1-02 node scan: Lake Hamilton Sports cards use land-ballfields, cross-era cards omit contradicting .qperiod spans, in-era controls keep spans, and bank/PLACE_RES stay byte-identical', () => {
    assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');
    assert.equal(sha256('data/timeline-lite.json'), 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json sha256 unchanged');
    assert.equal(sha256('research/trivia-bank.json'), 'de5d70a3036f0b13714c0ca9adffe3920b132cf27a250be32bb815fb84cfc357', 'research/trivia-bank.json sha256 unchanged');

    const r = inNode(`
      const D = await imp('data.js');
      const U = await imp('ui.js');
      const { makeRng } = await imp('util.js');

      const parseCard = (html) => ({
        art: (html.match(/data-art="([^"]+)"/) || [])[1] || null,
        cap: (html.match(/<span class="qcap">([^<]+)<\\/span>/) || [])[1] || null,
        period: (html.match(/<span class="qperiod">([^<]+)<\\/span>/) || [])[1] || null,
      });

      const sports = ${JSON.stringify(LH_SPORTS_IDS)}.map((id) => {
        const q = D.makeQuestion(D.getQ(id), makeRng(11), 'quiz');
        const direct = typeof U.cardArt === 'function' ? U.cardArt(q) : null;
        return { id, directKey: direct?.key || null, directName: direct?.name || null, ...parseCard(U.questionCardHTML(q)) };
      });

      const lakes = ${JSON.stringify(LH_LAKES_IDS)}.map((id) => {
        const q = D.makeQuestion(D.getQ(id), makeRng(11), 'quiz');
        const direct = typeof U.cardArt === 'function' ? U.cardArt(q) : null;
        return { id, directKey: direct?.key || null, ...parseCard(U.questionCardHTML(q)) };
      });

      const crossEra = ${JSON.stringify(CROSS_ERA_CASES.map((c) => c[0]))}.map((id) => {
        const q = D.makeQuestion(D.getQ(id), makeRng(11), 'quiz');
        const pre = parseCard(U.questionCardHTML(q));
        q.chosen = q.correctIndex; q.correct = true;
        const post = parseCard(U.questionCardHTML(q));
        return { id, prePeriod: pre.period, postPeriod: post.period };
      });

      const controls = ['hs-0069', 'hs-0002', 'hs-0456', 'hs-0589', 'hs-0337', 'hs-0412'].map((id) => {
        const q = D.makeQuestion(D.getQ(id), makeRng(11), 'quiz');
        const pre = parseCard(U.questionCardHTML(q));
        q.chosen = q.correctIndex; q.correct = true;
        const post = parseCard(U.questionCardHTML(q));
        return { id, era: q.era, prePeriod: pre.period, postPeriod: post.period };
      });

      // Full 608-question scan: zero cards display a numeric year span contradicting every prompt year.
      const YEAR_RE = /\\b(1[4-9]\\d{2}|20[012]\\d)\\b/g;
      const SPAN_RE = /\\b(1[4-9]\\d{2}|20[012]\\d)[–-](1[4-9]\\d{2}|20[012]\\d)\\b/;
      const contradictions = [];
      for (const b of D.BANK) {
        const q = D.makeQuestion(b, makeRng(17), 'quiz');
        const yrs = [...q.text.matchAll(YEAR_RE)].map((m) => +m[1]);
        if (!yrs.length) continue;
        for (const phaseTag of ['pre', 'post']) {
          if (phaseTag === 'post') { q.chosen = q.correctIndex; q.correct = true; }
          const p = parseCard(U.questionCardHTML(q)).period;
          const sm = p && p.match(SPAN_RE);
          if (sm) {
            const lo = +sm[1], hi = +sm[2];
            if (yrs.every((y) => y < lo || y > hi)) contradictions.push({ id: b.id, phaseTag, yrs, p });
          }
        }
      }

      console.log(JSON.stringify({ sports, lakes, crossEra, controls, contradictions }));
    `);

    for (const s of r.sports) {
      assert.equal(s.art, 'land-ballfields', `${s.id} renders land-ballfields (got ${s.art})`);
      assert.equal(s.cap, 'Illustration · The Ballfields', `${s.id} caption is The Ballfields (got ${s.cap})`);
      assert.equal(s.directKey, 'land-ballfields', `${s.id} cardArt(q).key is land-ballfields`);
    }
    for (const l of r.lakes) {
      assert.equal(l.art, 'land-lakes', `Nature & Lakes control ${l.id} stays land-lakes (got ${l.art})`);
      assert.equal(l.cap, 'Illustration · The Lakes', `Nature & Lakes control ${l.id} caption stays The Lakes`);
      assert.equal(l.directKey, 'land-lakes', `Nature & Lakes control ${l.id} cardArt(q).key stays land-lakes`);
    }
    for (const [id, want, badSpan] of CROSS_ERA_CASES) {
      const row = r.crossEra.find((x) => x.id === id);
      assert.equal(row.prePeriod, want, `${id} pre-answer .qperiod is "${want}" (got "${row.prePeriod}")`);
      assert.equal(row.postPeriod, want, `${id} post-answer .qperiod is "${want}" (got "${row.postPeriod}")`);
      assert.ok(!row.prePeriod.includes(badSpan), `${id} omits contradicting span ${badSpan}`);
    }
    const ctrlMap = Object.fromEntries(r.controls.map((c) => [c.id, c]));
    assert.equal(ctrlMap['hs-0069'].prePeriod, 'Question period: Gilded Spa 1875–1920', 'hs-0069 keeps full span pre-answer');
    assert.equal(ctrlMap['hs-0069'].postPeriod, 'Question period: Gilded Spa 1875–1920', 'hs-0069 keeps full span post-answer');
    assert.equal(ctrlMap['hs-0002'].prePeriod, 'Question period: Frontier Springs 1804–1874', 'hs-0002 keeps full span');
    assert.equal(ctrlMap['hs-0456'].prePeriod, 'Question period: Modern Spa City 2000–2026', 'hs-0456 keeps full span');
    assert.equal(ctrlMap['hs-0589'].prePeriod, 'Question period: Roaring Spa Town 1921–1946', 'hs-0589 (street 1008 + in-era 1937) keeps full span');
    assert.equal(ctrlMap['hs-0337'].prePeriod, 'Question period: Modern Spa City 2000–2026', 'hs-0337 (1011 Park Ave) keeps full span');
    assert.equal(ctrlMap['hs-0412'].prePeriod, 'Question period: Midcentury Vapors 1947–1967', 'hs-0412 (1090 kHz) keeps full span');
    assert.deepEqual(r.contradictions, [], '0 of 608 questions print a contradicting numeric .qperiod span: ' + JSON.stringify(r.contradictions));
  }),

  node('W6-S1-03 node scan: dual-topic semicolon timeline splices excluded from isStandaloneTimelineEvent/pickPostcard/pickOrdering while single-topic semicolons, ~573-ft, and frontier >= 20 undated floor survive', () => {
    assert.equal(sha256('data/timeline-lite.json'), 'dcf4a4abb1c34087f08a5339fcc0b2cdb438d4f774602e84addd84d00add94c4', 'data/timeline-lite.json sha256 unchanged');

    const r = inNode(`
      const D = await imp('data.js');
      const { makeRng } = await imp('util.js');
      const dualIdx = ${JSON.stringify(DUAL_TOPIC_IDX)};
      const keepIdx = ${JSON.stringify(SINGLE_TOPIC_SEMI_IDX)};
      const dualKeys = new Set(dualIdx.map((i) => D.EVENTS[i].y + '|' + D.EVENTS[i].e));

      const dualChecks = dualIdx.map((i) => ({
        i,
        era: D.EVENTS[i].era,
        e: D.EVENTS[i].e,
        keptObj: D.isStandaloneTimelineEvent(D.EVENTS[i]),
        keptStr: D.isStandaloneTimelineEvent(D.EVENTS[i].e),
      }));
      const keepChecks = keepIdx.map((i) => ({
        i,
        era: D.EVENTS[i].era,
        e: D.EVENTS[i].e,
        keptObj: D.isStandaloneTimelineEvent(D.EVENTS[i]),
        keptStr: D.isStandaloneTimelineEvent(D.EVENTS[i].e),
      }));

      const eraCounts = {}, eraUndated = {};
      for (const era of D.ERAS) { eraCounts[era.id] = 0; eraUndated[era.id] = 0; }
      for (const ev of D.EVENTS) {
        if (!D.isStandaloneTimelineEvent(ev)) continue;
        eraCounts[ev.era]++;
        if (!D.hasOrderYear(ev)) eraUndated[ev.era]++;
      }

      const pcHits = [];
      const pcRng = makeRng(1406);
      for (let i = 0; i < 600; i++) {
        const pc = D.pickPostcard(pcRng);
        if (dualKeys.has(pc.y + '|' + pc.e)) pcHits.push({ draw: i, e: pc.e });
      }

      const orderHits = [];
      const oRng = makeRng(1407);
      for (let i = 0; i < 600; i++) {
        for (const ev of D.pickOrdering(oRng, 3)) {
          if (dualKeys.has(ev.y + '|' + ev.e)) orderHits.push({ draw: i, e: ev.e });
        }
      }
      for (let s = 1; s <= 100; s++) {
        for (const ev of D.pickOrdering(makeRng(s), 3, { maxTries: 0 })) {
          if (dualKeys.has(ev.y + '|' + ev.e)) orderHits.push({ fb: s, e: ev.e });
        }
      }

      console.log(JSON.stringify({
        dualChecks,
        keepChecks,
        ruthKept: D.isStandaloneTimelineEvent(D.EVENTS[130]),
        eraCounts,
        eraUndated,
        pcHits,
        orderHits,
      }));
    `);

    for (const row of r.dualChecks) {
      assert.equal(row.keptObj, false, `dual-topic events/${row.i} excluded as object: ${row.e}`);
      assert.equal(row.keptStr, false, `dual-topic events/${row.i} excluded as string: ${row.e}`);
    }
    for (const row of r.keepChecks) {
      assert.equal(row.keptObj, true, `single-topic events/${row.i} preserved as object: ${row.e}`);
      assert.equal(row.keptStr, true, `single-topic events/${row.i} preserved as string: ${row.e}`);
    }
    assert.equal(r.ruthKept, true, 'events/130 (~573-ft) remains preserved');
    assert.deepEqual(r.pcHits, [], '0 dual-topic hits across 600 pickPostcard draws: ' + JSON.stringify(r.pcHits.slice(0, 5)));
    assert.deepEqual(r.orderHits, [], '0 dual-topic hits across 600 pickOrdering + 100 fallback draws: ' + JSON.stringify(r.orderHits.slice(0, 5)));
    for (const era of ['frontier', 'gilded-spa', 'roaring', 'midcentury', 'revival', 'modern']) {
      assert.ok(r.eraCounts[era] >= 20, `${era} retains >= 20 clean entries (got ${r.eraCounts[era]})`);
      assert.ok(r.eraUndated[era] >= 20, `${era} retains >= 20 undated clean entries (got ${r.eraUndated[era]})`);
    }
    assert.ok(r.eraUndated.modern >= 60, `modern retains >= 60 undated clean entries (got ${r.eraUndated.modern})`);
  }),

  {
    name: 'W6-S1-01 & W6-S1-02 browser DOM: Lake Hamilton Sports cards render land-ballfields, cross-era cards omit contradicting .qperiod spans pre/post-answer, and controls stay intact',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 1406 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quick ready');

      const setQ = async (id, purpose = 'quiz') => {
        const q = BY_ID.get(id);
        await t.game('setState', {
          question: {
            id: q.id, category: q.category, difficulty: q.difficulty, era: q.era,
            text: q.question, choices: [q.answer, ...q.wrong.slice(0, 3)],
            correctIndex: 0, chosen: null, correct: null, removed: [],
            purpose, explanation: q.explanation, source: q.source, confidence: q.confidence || null,
          },
        });
        await waitFor(t, (s) => s.art.pending === 0 && s.question?.id === id, 6000, `${id} ready`);
        await t.waitFrames(3);
      };

      const readCard = (sel) => page.evaluate((s) => {
        const card = document.querySelector(s);
        const img = card?.querySelector('.qart');
        const cap = card?.querySelector('.qcap');
        const per = card?.querySelector('.qmeta .qperiod');
        return {
          art: img?.dataset?.art || '',
          loaded: !!img && img.complete && img.naturalWidth > 0,
          cap: cap?.textContent?.trim() || '',
          period: per?.textContent?.trim() || '',
          hasPeriod: !!per,
          overflowX: document.documentElement.scrollWidth > innerWidth + 1,
        };
      }, sel);

      // 1. All 7 Lake Hamilton High School Sports cards -> land-ballfields
      for (const id of LH_SPORTS_IDS) {
        await setQ(id, 'quiz');
        const info = await readCard('#scene-quiz .qcard');
        t.equal(info.art, 'land-ballfields', `${id} renders land-ballfields (got ${info.art})`);
        t.equal(info.cap, 'Illustration · The Ballfields', `${id} caption is Illustration · The Ballfields`);
        t.equal(info.loaded, true, `${id} banner loaded`);
        t.equal(info.overflowX, false, `${id} zero horizontal overflow`);
        if (id === 'hs-0251') await maybeShot(t, 'w14b06-s101-hs0251-ballfields');
      }

      // Nature & Lakes Lake Hamilton control -> land-lakes
      await setQ('hs-0121', 'quiz');
      const lakeInfo = await readCard('#scene-quiz .qcard');
      t.equal(lakeInfo.art, 'land-lakes', 'hs-0121 control renders land-lakes');
      t.equal(lakeInfo.cap, 'Illustration · The Lakes', 'hs-0121 control caption is Illustration · The Lakes');

      // 2. All 6 cross-era cards pre-answer & post-answer + in-era control hs-0069
      for (const [id, want, badSpan] of CROSS_ERA_CASES) {
        await setQ(id, 'quiz');
        const pre = await readCard('#scene-quiz .qcard');
        t.equal(pre.hasPeriod, true, `${id} pre-answer retains span.qperiod`);
        t.equal(pre.period, want, `${id} pre-answer .qperiod is "${want}" (got "${pre.period}")`);
        t.expect(!pre.period.includes(badSpan), `${id} pre-answer omits ${badSpan}`);
        if (id === 'hs-0264') await maybeShot(t, 'w14b06-s102-hs0264-pre');

        await t.game('act', 'answer', 'correct');
        await t.waitFrames(3);
        const post = await readCard('#scene-quiz .qcard');
        t.equal(post.hasPeriod, true, `${id} post-answer retains span.qperiod`);
        t.equal(post.period, want, `${id} post-answer .qperiod is "${want}" (got "${post.period}")`);
        t.expect(!post.period.includes(badSpan), `${id} post-answer omits ${badSpan}`);
      }

      // In-era control hs-0069 keeps full year span
      await setQ('hs-0069', 'quiz');
      const ctrlPre = await readCard('#scene-quiz .qcard');
      t.equal(ctrlPre.period, 'Question period: Gilded Spa 1875–1920', 'hs-0069 control keeps full span');

      // Trail Game docked card check on hs-0264 (cross-era)
      await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await landOn(t, 5);
      await phase(t, 'question');
      await setQ('hs-0264', 'landmark');
      const trailPre = await readCard('#modal .qcard');
      t.equal(trailPre.period, 'Question period: Modern Spa City', 'Trail dock hs-0264 omits contradicting 2000–2026 span');
      await maybeShot(t, 'w14b06-s102-trail-hs0264');
    },
  },
];
