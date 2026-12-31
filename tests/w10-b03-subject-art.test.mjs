// W10-B03 (W6-S1-03): SUBJECT_ART evaluates Garvan/lake venue matches ahead of bathhouse
// surnames and guards 'Maurice Jennings' and 'Samuel Fordyce' so Garvan Woodland Gardens
// (hs-0557) renders data-art="land-lakes" ('Illustration · The Lakes') while genuine Maurice
// and Fordyce Bathhouse questions (hs-0291, hs-0052, hs-0057, hs-0611) retain data-art="land-row"
// ('Illustration · Bathhouse Row') and personal-name mentions never hijack non-Row categories.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W12_PROOF_DIR || process.env.W10_PROOF_DIR || '';
const BANK = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'questions.json'), 'utf8')).questions;
const BY_ID = new Map(BANK.map((q) => [q.id, q]));
const node = (name, run) => ({ name, node: true, run });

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

async function saveProof(t, name) {
  if (!PROOF_DIR) return;
  fs.mkdirSync(PROOF_DIR, { recursive: true });
  await t.waitFrames(3);
  await t.page.screenshot({ path: path.join(PROOF_DIR, `${name}.png`) });
}

export const tests = [
  node('W6-S1-03 subject_art_garvan_lakes_match (unit): hs-0557 maps to land-lakes, personal-name mentions Maurice Jennings and Samuel Fordyce do not hijack to land-row, and genuine Maurice/Fordyce Bathhouse questions stay land-row', () => {
    const r = inNode(`
      const { getQ, makeQuestion } = await imp('data.js');
      const { questionCardHTML } = await imp('ui.js');
      const { makeRng } = await imp('util.js');

      const parseArt = (html) => ({
        art: (html.match(/data-art="([^"]+)"/) || [])[1] || null,
        cap: (html.match(/<span class="qcap">([^<]+)<\\/span>/) || [])[1] || null,
      });

      const checkId = (id) => {
        const q = makeQuestion(getQ(id), makeRng(19), 'quiz');
        return { id, ...parseArt(questionCardHTML(q)) };
      };

      const synthMaurice = parseArt(questionCardHTML({
        id: 'synth-mj', category: 'People', difficulty: 'medium', era: 'modern',
        text: 'Architect Maurice Jennings collaborated on modern Arkansas pavilions.',
        choices: ['A', 'B', 'C', 'D'], correctIndex: 0, chosen: null, correct: null, removed: [],
      }));
      const synthSamuel = parseArt(questionCardHTML({
        id: 'synth-sf', category: 'History', difficulty: 'medium', era: 'gilded-spa',
        text: "Samuel Fordyce's hilltop cabin stood above Stonebridge Road.",
        choices: ['A', 'B', 'C', 'D'], correctIndex: 0, chosen: null, correct: null, removed: [],
      }));

      console.log(JSON.stringify({
        hs0557: checkId('hs-0557'),
        hs0291: checkId('hs-0291'),
        hs0052: checkId('hs-0052'),
        hs0057: checkId('hs-0057'),
        hs0611: checkId('hs-0611'),
        synthMaurice,
        synthSamuel,
      }));
    `);

    assert.equal(r.hs0557.art, 'land-lakes', `hs-0557 should map to land-lakes (got ${JSON.stringify(r.hs0557)})`);
    assert.equal(r.hs0557.cap, 'Illustration · The Lakes');
    assert.equal(r.hs0291.art, 'land-row', `hs-0291 should stay land-row (got ${JSON.stringify(r.hs0291)})`);
    assert.equal(r.hs0291.cap, 'Illustration · Bathhouse Row');
    assert.equal(r.hs0052.art, 'land-row', 'hs-0052 (Maurice Bathhouse) stays land-row');
    assert.equal(r.hs0057.art, 'land-row', 'hs-0057 (Fordyce Bathhouse) stays land-row');
    assert.equal(r.hs0611.art, 'land-row', 'hs-0611 (Fordyce Bathhouse museum) stays land-row');
    assert.equal(r.synthMaurice.art, 'land-park', `Maurice Jennings must not hijack People to land-row (got ${JSON.stringify(r.synthMaurice)})`);
    assert.equal(r.synthSamuel.art, 'land-central', `Samuel Fordyce must not hijack History to land-row (got ${JSON.stringify(r.synthSamuel)})`);
  }),

  {
    name: 'W6-S1-03 subject_art_garvan_lakes_match (browser): hs-0557 renders land-lakes / Illustration · The Lakes and hs-0291 renders land-row / Illustration · Bathhouse Row on desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'quick', seed: 103 });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'quick ready');

      const inspectQ = async (id, wantArt, wantCap, shotTag) => {
        const q = BY_ID.get(id);
        await t.game('setState', {
          question: {
            id: q.id, category: q.category, difficulty: q.difficulty, era: q.era,
            text: q.question, choices: [q.answer, ...q.wrong.slice(0, 3)],
            correctIndex: 0, chosen: null, correct: null, removed: [],
            purpose: 'quiz', explanation: q.explanation, source: q.source, confidence: q.confidence || null,
          },
        });
        await waitFor(t, (s) => s.art.pending === 0 && s.question?.id === id, 6000, `${id} art ready`);
        await t.waitFrames(3);

        const info = await page.evaluate(() => {
          const img = document.querySelector('#scene-quiz .qcard .qart');
          const cap = document.querySelector('#scene-quiz .qcard .qcap');
          return {
            dataArt: img?.dataset?.art || '',
            loaded: !!img && img.complete && img.naturalWidth > 0,
            capText: cap?.textContent?.trim() || '',
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          };
        });
        t.equal(info.dataArt, wantArt, `${id} data-art is ${wantArt} (got ${info.dataArt})`);
        t.equal(info.capText, wantCap, `${id} .qcap is "${wantCap}" (got "${info.capText}")`);
        t.equal(info.loaded, true, `${id} banner image decoded cleanly`);
        t.equal(info.overflowX, false, `${id} zero horizontal overflow`);
        await saveProof(t, `w10b03-s103-${shotTag}-${t.viewport}`);
      };

      await inspectQ('hs-0557', 'land-lakes', 'Illustration · The Lakes', 'hs0557-lakes');
      await inspectQ('hs-0291', 'land-row', 'Illustration · Bathhouse Row', 'hs0291-row');
    },
  },

  node('W12-B03 (W6-S1-01 / W6-S2-03 / CD-WF6-43) subject_art_central_malco_and_promenade_banners (unit): all 608 questions resolve Central Avenue, Malco/Malvern Ave/Reserve St, and Display Spring/Grand Promenade cleanly with Malvern AR safe, 0 new banner spoilers, and PLACE_RES + bank byte-identical', () => {
    const bankHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, 'data', 'questions.json'))).digest('hex');
    assert.equal(bankHash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'data/questions.json sha256 unchanged');

    const r = inNode(`
      const { BANK, PLACE_RES, makeQuestion } = await imp('data.js');
      const { questionCardHTML, bannerSpoilsAnswer, preAnswerMetadataGuard } = await imp('ui.js');
      const { makeRng } = await imp('util.js');

      const parseArt = (html) => ({
        art: (html.match(/data-art="([^"]+)"/) || [])[1] || null,
        cap: (html.match(/<span class="qcap">([^<]+)<\\/span>/) || [])[1] || null,
        hasBanner: /<div class="qbanner">/.test(html),
      });

      const placeResSnapshot = Object.fromEntries(
        Object.entries(PLACE_RES).map(([k, re]) => [k, re.source + '/' + re.flags])
      );

      const GENERIC = new Set(['the', 'hot', 'springs', 'avenue', 'street']);
      const toks = (s) => (String(s || '').toLowerCase().match(/[a-z0-9]+/g) || []);

      const centralRe = /central avenue|ohio club|southern club|medical arts|majestic hotel|gangster museum/i;
      const centralCoreRe = /central avenue|ohio club|southern club/i;
      const bridgeRe = /malco|malvern avenue|reserve street/i;
      const rowRe = /display spring|grand promenade/i;

      const centralBad = [], bridgeBad = [], rowBad = [], preLeaks = [], preSuppressed = [], postMissing = [];
      let centralCoreCount = 0, centralAllCount = 0, bridgeCount = 0, rowCount = 0;
      const byId = {};

      for (const b of BANK) {
        const q = makeQuestion(b, makeRng(19), 'quiz');
        const pre = parseArt(questionCardHTML(q));
        if (pre.hasBanner && pre.cap) {
          const capName = pre.cap.replace(/^Illustration · /, '');
          const artToks = toks(capName).filter((t) => !GENERIC.has(t));
          const qToks = new Set(toks(q.text));
          const aToks = new Set(toks(q.choices[q.correctIndex]));
          if (artToks.some((t) => aToks.has(t) && !qToks.has(t))) preLeaks.push({ id: b.id, cap: pre.cap });
          if (bannerSpoilsAnswer(q, { name: capName })) preLeaks.push({ id: b.id, cap: pre.cap, via: 'guard' });
        } else {
          preSuppressed.push(b.id);
        }

        q.chosen = q.correctIndex;
        q.correct = true;
        const post = parseArt(questionCardHTML(q));
        if (!post.hasBanner || !post.art || !post.cap) postMissing.push(b.id);
        const guardPost = preAnswerMetadataGuard(q, { name: (post.cap || '').replace(/^Illustration · /, '') });
        if (!guardPost.showBanner) postMissing.push(b.id + ':guard');

        if (['hs-0467', 'hs-0430', 'hs-0464', 'hs-0585', 'hs-0587', 'hs-0588', 'hs-0120', 'hs-0163', 'hs-0014', 'hs-0015', 'hs-0073', 'hs-0074', 'hs-0579'].includes(b.id)) {
          byId[b.id] = { pre, post };
        }
        if (centralCoreRe.test(b.question)) centralCoreCount++;
        if (centralRe.test(b.question)) {
          centralAllCount++;
          if (post.art !== 'land-central' || post.cap !== 'Illustration · Central Avenue') centralBad.push({ id: b.id, post });
        }
        if (bridgeRe.test(b.question)) {
          bridgeCount++;
          if (post.art !== 'land-bridge' || post.cap !== 'Illustration · Bridge Street') bridgeBad.push({ id: b.id, post });
        }
        if (rowRe.test(b.question)) {
          rowCount++;
          if (post.art !== 'land-row' || post.cap !== 'Illustration · Bathhouse Row') rowBad.push({ id: b.id, post });
        }
      }

      const synth = (id, category, text) => parseArt(questionCardHTML({
        id, category, difficulty: 'medium', era: 'modern', text,
        choices: ['Alpha', 'Beta', 'Gamma', 'Delta'], correctIndex: 0, chosen: null, correct: null, removed: [],
      }));

      console.log(JSON.stringify({
        total: BANK.length,
        placeResSnapshot,
        centralCoreCount,
        centralAllCount,
        bridgeCount,
        rowCount,
        centralBad,
        bridgeBad,
        rowBad,
        preLeaks,
        preSuppressed: preSuppressed.sort(),
        postMissing,
        byId,
        synths: {
          medicalArts: synth('syn-ma', 'Entertainment', 'When did the Medical Arts Building open downtown?'),
          gangsterMuseum: synth('syn-gm', 'Entertainment', 'Which artifact sits inside the Gangster Museum of America?'),
          malvernAve: synth('syn-mva', 'Entertainment', 'Which landmark stood along Malvern Avenue in Hot Springs?'),
          reserveSt: synth('syn-rs', 'Entertainment', 'Where did Reserve Street meet the downtown corridor?'),
          bareMalvernTown: synth('syn-mt', 'Nature & Lakes', 'Which river runs south toward Malvern, Arkansas?'),
        },
      }));
    `);

    assert.equal(r.total, 608, 'scanned all 608 audited questions');
    assert.deepEqual(r.placeResSnapshot, {
      row: 'bathhouse|bath house|fordyce|quapaw|buckstaff|maurice|superior|ozark|lamar|hale bath|display spring/i',
      bridge: 'bridge street|parade|malco|malvern|reserve street/i',
      central: 'arlington|central avenue|ohio club|southern club|medical arts/i',
      oaklawn: 'oaklawn|racing|derby|thoroughbred|jockey|racetrack|grandstand|paddock/i',
      lakes: 'lake (ouachita|hamilton|catherine)|garvan|\\bdam\\b|fishing|bass/i',
      ballfields: 'whittington|ballpark|spring training|baseball|majestic park|fogel|ban johnson/i',
      park: 'park avenue|motor court|motel|velda rose|tourist court|mountainaire/i',
    }, 'PLACE_RES in src/js/data.js remains byte-identical per CD-WF6-32 and CD-WF6-43');

    assert.ok(r.centralCoreCount >= 19, `at least 19 Central Avenue/Ohio Club/Southern Club prompts checked (got ${r.centralCoreCount})`);
    assert.equal(r.centralAllCount, 28, `all 28 Central Avenue/Ohio/Southern/Majestic/Gangster Museum prompts scanned (got ${r.centralAllCount})`);
    assert.equal(r.bridgeCount, 4, `all 4 Malco prompts scanned (got ${r.bridgeCount})`);
    assert.equal(r.rowCount, 5, `all 5 Display Spring/Grand Promenade prompts scanned (got ${r.rowCount})`);
    assert.deepEqual(r.centralBad, [], `all Central Avenue landmark prompts resolve to land-central: ${JSON.stringify(r.centralBad)}`);
    assert.deepEqual(r.bridgeBad, [], `all Malco/Malvern Avenue/Reserve Street prompts resolve to land-bridge: ${JSON.stringify(r.bridgeBad)}`);
    assert.deepEqual(r.rowBad, [], `all Display Spring/Grand Promenade prompts resolve to land-row: ${JSON.stringify(r.rowBad)}`);

    assert.equal(r.byId['hs-0467'].pre.art, 'land-central', 'hs-0467 (Gangster Museum / Central Avenue) resolves to land-central pre-answer');
    assert.equal(r.byId['hs-0467'].pre.cap, 'Illustration · Central Avenue');
    assert.equal(r.byId['hs-0464'].pre.art, 'land-bridge', 'hs-0464 (Malco Theatre) resolves to land-bridge pre-answer');
    assert.equal(r.byId['hs-0163'].pre.art, 'land-row', 'hs-0163 (Grand Promenade) resolves to land-row pre-answer');
    assert.equal(r.byId['hs-0120'].pre.art, 'land-row', 'hs-0120 (Display Spring) resolves to land-row pre-answer');
    assert.notEqual(r.byId['hs-0014'].pre.art, 'land-bridge', 'hs-0014 (Malvern, AR) must NOT match land-bridge (CD-WF6-43)');
    assert.notEqual(r.byId['hs-0015'].pre.art, 'land-bridge', 'hs-0015 (Malvern, AR) must NOT match land-bridge (CD-WF6-43)');
    assert.equal(r.byId['hs-0014'].pre.art, 'land-central', 'hs-0014 keeps History default land-central');
    assert.equal(r.byId['hs-0015'].pre.art, 'land-central', 'hs-0015 keeps History default land-central');

    assert.equal(r.synths.medicalArts.art, 'land-central', 'Medical Arts resolves to land-central');
    assert.equal(r.synths.gangsterMuseum.art, 'land-central', 'Gangster Museum resolves to land-central');
    assert.equal(r.synths.malvernAve.art, 'land-bridge', 'Malvern Avenue resolves to land-bridge');
    assert.equal(r.synths.reserveSt.art, 'land-bridge', 'Reserve Street resolves to land-bridge');
    assert.equal(r.synths.bareMalvernTown.art, 'land-lakes', 'bare Malvern town never hijacks Nature & Lakes to land-bridge (CD-WF6-43)');

    assert.deepEqual(r.preLeaks, [], `0 pre-answer banner spoilers across all 608 questions: ${JSON.stringify(r.preLeaks)}`);
    assert.deepEqual(r.preSuppressed, ['hs-0028', 'hs-0111', 'hs-0280', 'hs-0321', 'hs-0368', 'hs-0470', 'hs-0497'],
      `exact 7 spoiler questions remain suppressed pre-answer (0 new banner spoilers): ${JSON.stringify(r.preSuppressed)}`);
    assert.deepEqual(r.postMissing, [], `all 608 questions render banners on feedback: ${JSON.stringify(r.postMissing)}`);
  }),

  {
    name: 'W12-B03 (W6-S1-01 / W6-S2-03) subject_art_matches_central_avenue_and_row_prompts (browser): hs-0467 Daily Challenge renders land-central, hs-0464 renders land-bridge, hs-0163/hs-0120 render land-row, and hs-0014 stays non-bridge on desktop and mobile',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      const { page } = t;
      const mobile = t.viewport === 'mobile';
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });

      await t.game('setState', { settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });
      await t.game('newGame', { mode: 'daily', date: '2026-12-12' });
      await waitFor(t, (s) => s.scene === 'quiz' && !!s.question, 6000, 'daily ready');

      const inspectQ = async (id, wantArt, wantCap, shotTag) => {
        const q = BY_ID.get(id);
        await t.game('setState', {
          question: {
            id: q.id, category: q.category, difficulty: q.difficulty, era: q.era,
            text: q.question, choices: [q.answer, ...q.wrong.slice(0, 3)],
            correctIndex: 0, chosen: null, correct: null, removed: [],
            purpose: 'quiz', explanation: q.explanation, source: q.source, confidence: q.confidence || null,
          },
        });
        await waitFor(t, (s) => s.art.pending === 0 && s.question?.id === id, 6000, `${id} art ready`);
        await t.waitFrames(3);

        const info = await page.evaluate(() => {
          const img = document.querySelector('#scene-quiz .qcard .qart');
          const cap = document.querySelector('#scene-quiz .qcard .qcap');
          return {
            dataArt: img?.dataset?.art || '',
            loaded: !!img && img.complete && img.naturalWidth > 0,
            capText: cap?.textContent?.trim() || '',
            overflowX: document.documentElement.scrollWidth > innerWidth + 1,
          };
        });
        t.equal(info.dataArt, wantArt, `${id} data-art is ${wantArt} (got ${info.dataArt})`);
        t.equal(info.capText, wantCap, `${id} .qcap is "${wantCap}" (got "${info.capText}")`);
        t.equal(info.loaded, true, `${id} banner image decoded cleanly`);
        t.equal(info.overflowX, false, `${id} zero horizontal overflow`);
        if (shotTag) await saveProof(t, `w12b03-s101-${shotTag}-${t.viewport}`);
      };

      await inspectQ('hs-0467', 'land-central', 'Illustration · Central Avenue', 'hs0467-central');
      await inspectQ('hs-0464', 'land-bridge', 'Illustration · Bridge Street', mobile ? '' : 'hs0464-bridge');
      await inspectQ('hs-0163', 'land-row', 'Illustration · Bathhouse Row', mobile ? '' : 'hs0163-row');
      await inspectQ('hs-0120', 'land-row', 'Illustration · Bathhouse Row', '');
      await inspectQ('hs-0014', 'land-central', 'Illustration · Central Avenue', '');
    },
  },
];
