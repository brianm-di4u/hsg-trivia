// W10-B03 (W6-S1-03): SUBJECT_ART evaluates Garvan/lake venue matches ahead of bathhouse
// surnames and guards 'Maurice Jennings' and 'Samuel Fordyce' so Garvan Woodland Gardens
// (hs-0557) renders data-art="land-lakes" ('Illustration · The Lakes') while genuine Maurice
// and Fordyce Bathhouse questions (hs-0291, hs-0052, hs-0057, hs-0611) retain data-art="land-row"
// ('Illustration · Bathhouse Row') and personal-name mentions never hijack non-Row categories.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { waitFor } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const PROOF_DIR = process.env.W10_PROOF_DIR || '';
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
];
