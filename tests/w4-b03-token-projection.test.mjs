// WF-7 Wave 4 Batch W4-B03 — W3-S5-12 (merged W3-S1-06, W3-S2-11):
// Single-source traveler identity/palette (TOKEN_SHAPES, TOKEN_COLORS, TOKEN_NAMES) across art.js,
// ui.js, game.js, save.js, render.js, tools/map/tokens.py, art-src/tokens/tokens.json, art-src/art.json,
// and assets/manifest.json; shared 45° default projection (BOARD_SQUASH = 0.7071) across board.js,
// main.js, and render.js; preserved independent UI pawn aspect ratio (96/110 ≈ 0.87); and exact
// 6-seat roundtrip + canonical vs omitted-squash projection parity with art on and off.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKEN_SHAPES, TOKEN_COLORS, TOKEN_NAMES, TOKEN_ART_NAMES } from '../src/js/art.js';
import { soloGame, waitFor, phase } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const node = (name, run) => ({ name, node: true, run });

const SIX_SEATS = [
  { name: 'Ada', kind: 'human', level: 'medium' },
  { name: "Cap'n Bob", kind: 'ai', level: 'easy' },
  { name: 'Clara', kind: 'human', level: 'medium' },
  { name: 'Zed', kind: 'ai', level: 'medium' },
  { name: 'Eli', kind: 'human', level: 'medium' },
  { name: 'Prof X', kind: 'ai', level: 'hard' },
];

const STAMPS_4 = ['Places & Landmarks', 'History', 'Sports', 'People'];

function runNodeEsm(geoObj, body) {
  const geoDecl = geoObj === undefined ? '' : `globalThis.BOARD_GEO = ${JSON.stringify(geoObj)};`;
  const script = `
    import fs from 'node:fs';
    const root = ${JSON.stringify(REPO.replace(/\\/g, '/'))};
    const load = (p) => JSON.parse(fs.readFileSync(root + '/' + p, 'utf8'));
    globalThis.window = {};
    globalThis.QUESTIONS = load('data/questions.json');
    globalThis.TIMELINE = load('data/timeline-lite.json');
    globalThis.ASSET_MANIFEST = load('assets/manifest.json');
    ${geoDecl}
    const imp = (m) => import('file://' + root + '/src/js/' + m);
    ${body}
  `;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }));
}

function inspectTokensPy() {
  const pyCode = `
import importlib.util, json, math, sys
spec = importlib.util.spec_from_file_location('tokens_mod', sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
meshes = [{'shape': m.shape, 'enamel': m.palette['enamel']} for m in mod.models()]
print(json.dumps({
  'shapes': list(mod.SHAPES),
  'colors': list(mod.COLORS),
  'tiltDeg': round(math.degrees(mod.TILT), 4),
  'squash': round(math.cos(mod.TILT), 4),
  'meta': {**mod.metadata(), 'shapes': list(mod.metadata()['shapes'])},
  'meshes': meshes,
}))
`;
  const py = process.platform === 'win32' ? 'python' : 'python3';
  return JSON.parse(execFileSync(py, ['-c', pyCode, path.join(REPO, 'tools', 'map', 'tokens.py')], { encoding: 'utf8' }));
}

// Reusable contract validator tested against both the real checkout and negative mismatch fixtures.
function validateTokenProjectionContract(fx) {
  const errs = [];
  const { shapes, colors, names, exporter, tokensJson, renderTok, artJson, manifest, boardGeo, defaultSquash, assetsDir } = fx;

  if (shapes.length !== 6 || colors.length !== 6 || names.length !== 6) {
    errs.push(`art.js identity lengths mismatch: shapes=${shapes.length} colors=${colors.length} names=${names.length}`);
  }
  if (JSON.stringify(exporter.shapes) !== JSON.stringify(shapes)) {
    const diff = exporter.shapes.filter((s, i) => s !== shapes[i]).concat(shapes.filter((s, i) => s !== exporter.shapes[i]));
    errs.push(`exporter SHAPES mismatch (${[...new Set(diff)].join(', ')}): got ${JSON.stringify(exporter.shapes)} expected ${JSON.stringify(shapes)}`);
  }
  if (JSON.stringify(exporter.colors) !== JSON.stringify(colors)) {
    const bad = exporter.colors.map((c, i) => (c !== colors[i] ? `${shapes[i] || i}:${c}!=${colors[i]}` : null)).filter(Boolean);
    errs.push(`exporter COLORS mismatch (${bad.join(', ')})`);
  }
  const meshShapes = exporter.meshes.map((m) => m.shape);
  const meshColors = exporter.meshes.map((m) => m.enamel);
  if (JSON.stringify(meshShapes) !== JSON.stringify(shapes)) {
    errs.push(`exporter meshes shape mismatch: ${JSON.stringify(meshShapes)}`);
  }
  if (JSON.stringify(meshColors) !== JSON.stringify(colors)) {
    errs.push(`exporter meshes enamel color mismatch: ${JSON.stringify(meshColors)}`);
  }
  if (JSON.stringify(tokensJson.shapes) !== JSON.stringify(shapes)) {
    errs.push(`tokens.json shapes mismatch: ${JSON.stringify(tokensJson.shapes)}`);
  }

  // Projection checks: 45° tilt -> 0.7071 squash everywhere
  if (Math.abs(exporter.tiltDeg - 45) > 1e-4 || Math.abs(exporter.squash - 0.7071) > 1e-4) {
    errs.push(`exporter projection mismatch: tilt=${exporter.tiltDeg} squash=${exporter.squash} (expected 45 / 0.7071)`);
  }
  if (Math.abs(defaultSquash - 0.7071) > 1e-4) {
    errs.push(`board.js DEFAULT_SQUASH mismatch: ${defaultSquash} (expected 0.7071)`);
  }
  if (Math.abs((boardGeo.tilt ?? 0) - 45) > 1e-4 || Math.abs((boardGeo.squash ?? 0) - 0.7071) > 1e-4) {
    errs.push(`board-geo.json projection mismatch: tilt=${boardGeo.tilt} squash=${boardGeo.squash} (expected 45 / 0.7071)`);
  }
  if (!Array.isArray(boardGeo.nodes) || boardGeo.nodes.length !== 70) {
    errs.push(`board-geo.json nodes count mismatch: ${boardGeo.nodes?.length}`);
  }

  // Foot / sprite pivot checks across exporter metadata(), tokens.json, and render.js TOK
  for (const [field, tokField] of [['w', 'w'], ['h', 'h'], ['footX', 'fx'], ['footY', 'fy'], ['unitPx', 'unit']]) {
    const ev = exporter.meta[field], tv = tokensJson[field], rv = renderTok[tokField];
    if (Math.abs(ev - tv) > 1e-3 || Math.abs(tv - rv) > 1e-3) {
      errs.push(`foot/pivot metadata mismatch on ${field}: exporter=${ev} tokens.json=${tv} render.TOK.${tokField}=${rv}`);
    }
  }

  // Paired token-* (208x240) and pawn-* (96x110) entries across art.json, manifest.json, and disk
  const artByName = new Map((artJson.items || []).map((it) => [it.name, it]));
  for (const s of shapes) {
    const tk = `token-${s}`, pk = `pawn-${s}`;
    const mTok = manifest[tk], mPawn = manifest[pk];
    if (!mTok) errs.push(`manifest missing paired entry ${tk}`);
    else if (mTok.w !== tokensJson.w || mTok.h !== tokensJson.h) errs.push(`manifest ${tk} size ${mTok.w}x${mTok.h} != ${tokensJson.w}x${tokensJson.h}`);
    if (!mPawn) errs.push(`manifest missing paired entry ${pk}`);
    else if (mPawn.w !== 96 || mPawn.h !== 110) errs.push(`manifest ${pk} size ${mPawn.w}x${mPawn.h} != 96x110`);
    const aTok = artByName.get(tk), aPawn = artByName.get(pk);
    if (!aTok) errs.push(`art.json missing ${tk}`);
    if (!aPawn) errs.push(`art.json missing ${pk}`);
    if (assetsDir) {
      for (const [k, ent] of [[tk, mTok], [pk, mPawn]]) {
        if (!ent) continue;
        const p = path.join(assetsDir, ent.file);
        if (!fs.existsSync(p)) errs.push(`missing asset file for ${k}: ${ent.file}`);
        else if (fs.statSync(p).size !== ent.bytes) errs.push(`asset byte mismatch for ${k}`);
      }
    }
  }
  return errs;
}

async function openFixture(t, { art = true, omitSquash = false } = {}) {
  const baseUrl = new URL(t.page.url());
  const targetUrl = `${baseUrl.origin}${baseUrl.pathname}${art ? '' : '?art=0'}`;
  const routePattern = '**/index.html*';
  const handler = async (route) => {
    const reqUrl = route.request().url();
    if (!/\/(?:index\.html)?(?:\?.*)?$/.test(reqUrl) || reqUrl.includes('/assets/')) return route.continue();
    const res = await route.fetch();
    let html = await res.text();
    const before = html;
    html = html.replace(/"squash":0\.7071,/, '');
    if (html === before) throw new Error('omitted-squash fixture patch did not match BOARD_GEO');
    await route.fulfill({ response: res, body: html });
  };
  if (omitSquash) await t.page.route('**/*', handler);
  try {
    await t.page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => !!window.__game && typeof window.__game.getState === 'function', null, { timeout: 10000 });
    await t.page.evaluate(() => { localStorage.clear(); });
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => !!window.__game && typeof window.__game.getState === 'function', null, { timeout: 10000 });
  } finally {
    if (omitSquash) await t.page.unroute('**/*', handler);
  }
}

async function readCanvasPatch(page, cx, cy, half) {
  return page.evaluate(({ cx, cy, half }) => {
    const cv = document.querySelector('#board');
    const r = cv.getBoundingClientRect();
    const dpr = cv.width / r.width;
    const px = Math.round((cx - r.left) * dpr);
    const py = Math.round((cy - r.top) * dpr);
    const rad = Math.max(4, Math.round(half * dpr));
    const x0 = Math.max(0, Math.min(cv.width - 2 * rad, px - rad));
    const y0 = Math.max(0, Math.min(cv.height - 2 * rad, py - rad));
    const w = Math.min(2 * rad, cv.width - x0);
    const h = Math.min(2 * rad, cv.height - y0);
    const data = Array.from(cv.getContext('2d').getImageData(x0, y0, w, h).data);
    return { x0, y0, w, h, data };
  }, { cx, cy, half });
}

function diffPatches(a, b) {
  assert.equal(a.w, b.w, 'patch widths match');
  assert.equal(a.h, b.h, 'patch heights match');
  let maxDiff = 0, changedPx = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(
      Math.abs(a.data[i] - b.data[i]),
      Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2]),
      Math.abs(a.data[i + 3] - b.data[i + 3])
    );
    if (d > maxDiff) maxDiff = d;
    if (d > 0) changedPx++;
  }
  return { maxDiff, changedPx, totalPx: a.w * a.h };
}

export const tests = [
  node('W3-S5-12 w3s5-shape-contract (Node): exporter IDs, palette, 45° squash, foot pivot, paired manifest, and negative controls', async (t) => {
    const exporter = inspectTokensPy();
    const tokensJson = JSON.parse(fs.readFileSync(path.join(REPO, 'art-src', 'tokens', 'tokens.json'), 'utf8'));
    const artJson = JSON.parse(fs.readFileSync(path.join(REPO, 'art-src', 'art.json'), 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'assets', 'manifest.json'), 'utf8'));
    const boardGeo = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'board-geo.json'), 'utf8'));

    // 1. Source hygiene checks: single-source imports in render.js, ui.js, board.js, main.js; independent UI aspect ratio preserved.
    const renderSrc = fs.readFileSync(path.join(REPO, 'src', 'js', 'render.js'), 'utf8');
    const uiSrc = fs.readFileSync(path.join(REPO, 'src', 'js', 'ui.js'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(REPO, 'src', 'js', 'main.js'), 'utf8');
    assert.ok(renderSrc.includes("for (const s of TOKEN_SHAPES) Assets.load('token-' + s)"), 'render.js requestArt iterates TOKEN_SHAPES');
    assert.ok(!renderSrc.includes("['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon']"), 'render.js has no duplicate shape literal array');
    assert.ok(renderSrc.includes('const SQ = BOARD_SQUASH;'), 'render.js uses shared BOARD_SQUASH');
    assert.ok(mainSrc.includes('squash: BOARD_SQUASH'), 'main.js geo hook uses shared BOARD_SQUASH');
    assert.ok(uiSrc.includes('shape: TOKEN_SHAPES[i], color: TOKEN_COLORS[i]'), 'ui.js setupHTML uses TOKEN_SHAPES and TOKEN_COLORS');
    assert.ok(uiSrc.includes('Math.round(size * 0.87)'), 'ui.js preserves independent 96/110 UI pawn aspect ratio');

    // 2. Node ESM evaluation of canonical BOARD_GEO, omitted-squash BOARD_GEO, and missing BOARD_GEO.
    const canonicalNode = runNodeEsm(boardGeo, `
      const b = await imp('board.js');
      const r = await imp('render.js');
      console.log(JSON.stringify({ def: b.DEFAULT_SQUASH, sq: b.BOARD_SQUASH, w: b.BOARD_W, h: b.BOARD_H, n: b.NODES.length, tok: r.TOK }));
    `);
    const omittedGeo = { ...boardGeo };
    delete omittedGeo.squash;
    const omittedNode = runNodeEsm(omittedGeo, `
      const b = await imp('board.js');
      console.log(JSON.stringify({ def: b.DEFAULT_SQUASH, sq: b.BOARD_SQUASH, w: b.BOARD_W, h: b.BOARD_H, n: b.NODES.length }));
    `);
    const nullNode = runNodeEsm(undefined, `
      const b = await imp('board.js');
      console.log(JSON.stringify({ def: b.DEFAULT_SQUASH, sq: b.BOARD_SQUASH, n: b.NODES.length }));
    `);
    assert.equal(canonicalNode.def, 0.7071, 'DEFAULT_SQUASH is 0.7071');
    assert.equal(canonicalNode.sq, 0.7071, 'canonical BOARD_SQUASH is 0.7071');
    assert.equal(omittedNode.sq, 0.7071, 'omitted-squash BOARD_SQUASH resolves to 0.7071');
    assert.equal(nullNode.sq, 0.7071, 'null-geo BOARD_SQUASH resolves to 0.7071');
    assert.equal(canonicalNode.n, 70, 'canonical board keeps 70 nodes');
    assert.equal(omittedNode.n, 70, 'omitted-squash board keeps 70 nodes');

    // 3. Positive contract validation on real checkout.
    const baseFx = {
      shapes: TOKEN_SHAPES,
      colors: TOKEN_COLORS,
      names: TOKEN_NAMES,
      exporter,
      tokensJson,
      renderTok: canonicalNode.tok,
      artJson,
      manifest,
      boardGeo,
      defaultSquash: canonicalNode.def,
      assetsDir: path.join(REPO, 'assets'),
    };
    assert.deepEqual(validateTokenProjectionContract(baseFx), [], 'canonical checkout passes full token & projection contract');

    // 4. Negative controls: each intentional mismatch fails naming the affected key.
    const badId = structuredClone(baseFx);
    badId.exporter.shapes[5] = 'octagon';
    const eId = validateTokenProjectionContract(badId);
    assert.ok(eId.some((m) => m.includes('octagon') && m.includes('hexagon')), `changed exporter ID caught: ${eId}`);

    const badColor = structuredClone(baseFx);
    badColor.exporter.colors[2] = '#00FF00';
    const eColor = validateTokenProjectionContract(badColor);
    assert.ok(eColor.some((m) => m.includes('triangle') && m.includes('#00FF00')), `changed exporter color caught: ${eColor}`);

    const badManifest = structuredClone(baseFx);
    delete badManifest.manifest['pawn-diamond'];
    const eMan = validateTokenProjectionContract(badManifest);
    assert.ok(eMan.some((m) => m.includes('pawn-diamond')), `missing paired manifest entry caught: ${eMan}`);

    const badFoot = structuredClone(baseFx);
    badFoot.tokensJson.footY = 178;
    const eFoot = validateTokenProjectionContract(badFoot);
    assert.ok(eFoot.some((m) => m.includes('footY')), `mismatched footY caught: ${eFoot}`);

    const badSquash = structuredClone(baseFx);
    badSquash.defaultSquash = 0.87;
    const eSq = validateTokenProjectionContract(badSquash);
    assert.ok(eSq.some((m) => m.includes('0.87') && m.includes('DEFAULT_SQUASH')), `mismatched 0.87 fallback caught: ${eSq}`);

    t.log(JSON.stringify({
      shapes: TOKEN_SHAPES,
      colors: TOKEN_COLORS,
      exporterSquash: exporter.squash,
      canonicalSquash: canonicalNode.sq,
      omittedSquash: omittedNode.sq,
      tok: canonicalNode.tok,
      negativesCaught: 5,
    }));
  }),

  {
    name: 'W3-S5-12 w3s1-seat-id-roundtrip: 6 travelers (humans + renamed AIs) agree across setup, board, pass card, roster, save/reload, and standings (painted & ?art=0)',
    async run(t) {
      for (const art of [true, false]) {
        const tag = art ? 'art-on' : 'art-off';
        await openFixture(t, { art, omitSquash: false });
        await t.seed(41);
        await t.game('setState', { settings: { passScreen: true, aiSpeed: 'fast', timer: 0, motion: 'reduced', seenCoach: true } });

        // 1. Setup view: build 6 travelers with humans and renamed computers.
        await t.game('scene', 'setup');
        await t.page.waitForSelector('#scene-setup .seat', { timeout: 6000 });
        for (let add = 0; add < 4; add++) {
          await t.page.click('#scene-setup [data-act="seat-add"]');
        }
        await t.page.waitForFunction(() => document.querySelectorAll('#scene-setup .seat').length === 6, null, { timeout: 4000 });
        for (let i = 0; i < 6; i++) {
          const s = SIX_SEATS[i];
          await t.page.selectOption(`#seat-kind-${i}`, s.kind === 'human' ? 'human' : `ai:${s.level}`);
          await t.page.fill(`#seat-name-${i}`, s.name);
        }
        const setupRows = await t.page.evaluate(() => [...document.querySelectorAll('#scene-setup .seat')].map((li) => {
          const tok = li.querySelector('.tok');
          const lbl = li.querySelector('label[for^="seat-name-"]')?.textContent || '';
          return {
            tag: tok?.tagName,
            art: tok?.dataset.art || null,
            shape: tok?.dataset.shape || null,
            color: tok?.dataset.tcolor || null,
            w: tok?.getAttribute('width') ? Number(tok.getAttribute('width')) : null,
            h: tok?.getAttribute('height') ? Number(tok.getAttribute('height')) : null,
            lbl,
          };
        }));
        t.equal(setupRows.length, 6, `${tag}: 6 setup rows`);
        for (let i = 0; i < 6; i++) {
          t.equal(setupRows[i].shape, TOKEN_SHAPES[i], `${tag}: setup seat ${i} shape`);
          t.equal(setupRows[i].color, TOKEN_COLORS[i], `${tag}: setup seat ${i} color`);
          t.expect(setupRows[i].lbl.includes(TOKEN_NAMES[i]), `${tag}: setup seat ${i} label includes ${TOKEN_NAMES[i]}`);
          if (art) {
            t.equal(setupRows[i].tag, 'IMG', `${tag}: setup seat ${i} painted img`);
            t.equal(setupRows[i].art, 'pawn-' + TOKEN_SHAPES[i], `${tag}: setup seat ${i} pawn key`);
            t.equal(setupRows[i].w, Math.round(26 * 0.87), `${tag}: setup seat ${i} preserves independent 96/110 UI width`);
            t.equal(setupRows[i].h, 26, `${tag}: setup seat ${i} height`);
          } else {
            t.equal(setupRows[i].tag, 'CANVAS', `${tag}: setup seat ${i} vector canvas fallback`);
          }
        }

        // 2. Start trip from Setup -> Pass card (Seat 0 Ada), Roster, Board tokenLayout.
        await t.page.click('#scene-setup [data-act="start-trail"]');
        await phase(t, 'pass');
        await t.waitFrames(3);

        const inspectPassCard = () => t.page.evaluate(() => {
          const card = document.querySelector('#modal .pass-card');
          const tok = card?.querySelector('.pass-tok .tok');
          return {
            shapeAttr: card?.dataset.shape || null,
            name: card?.querySelector('.pass-name strong')?.textContent?.trim() || '',
            shapeName: card?.querySelector('.pass-shape')?.textContent?.trim() || '',
            tokTag: tok?.tagName || null,
            tokArt: tok?.dataset.art || null,
            tokShape: tok?.dataset.shape || null,
            tokColor: tok?.dataset.tcolor || null,
            tokW: tok?.getAttribute('width') ? Number(tok.getAttribute('width')) : null,
            tokH: tok?.getAttribute('height') ? Number(tok.getAttribute('height')) : null,
          };
        });
        const pass0 = await inspectPassCard();
        t.equal(pass0.name, 'Ada', `${tag}: pass card 0 name`);
        t.equal(pass0.shapeAttr, TOKEN_SHAPES[0], `${tag}: pass card 0 data-shape`);
        t.equal(pass0.shapeName, art ? TOKEN_ART_NAMES[0] : TOKEN_NAMES[0], `${tag}: pass card 0 shape name`);
        t.equal(pass0.tokShape, TOKEN_SHAPES[0], `${tag}: pass card 0 token shape`);
        t.equal(pass0.tokColor, TOKEN_COLORS[0], `${tag}: pass card 0 token color`);
        if (art) {
          t.equal(pass0.tokArt, 'pawn-' + TOKEN_SHAPES[0], `${tag}: pass card 0 pawn key`);
          t.equal(pass0.tokW, Math.round(56 * 0.87), `${tag}: pass card 0 preserves independent UI width`);
          t.equal(pass0.tokH, 56, `${tag}: pass card 0 height`);
        } else {
          t.equal(pass0.tokTag, 'CANVAS', `${tag}: pass card 0 vector fallback`);
        }

        const verifyBoardAndRoster = async (label) => {
          const st = await t.state();
          const layout = await t.game('act', 'tokenLayout');
          t.equal(st.trail.players.length, 6, `${tag}/${label}: 6 actors in state`);
          t.equal(layout.length, 6, `${tag}/${label}: 6 tokens on board`);
          for (let i = 0; i < 6; i++) {
            const p = st.trail.players[i];
            const lt = layout.find((x) => x.seat === i);
            t.equal(p.name, SIX_SEATS[i].name, `${tag}/${label}: state seat ${i} name`);
            t.equal(p.shape, TOKEN_SHAPES[i], `${tag}/${label}: state seat ${i} shape`);
            t.equal(p.color, TOKEN_COLORS[i], `${tag}/${label}: state seat ${i} color`);
            t.expect(!!lt, `${tag}/${label}: board layout has seat ${i}`);
            t.equal(lt.shape, TOKEN_SHAPES[i], `${tag}/${label}: board seat ${i} shape`);
          }
          const roster = await t.page.evaluate(() => [...document.querySelectorAll('#panel .players .pl')].map((li) => {
            const tok = li.querySelector('.tok');
            return {
              text: li.querySelector('.pname')?.textContent || '',
              tag: tok?.tagName || null,
              art: tok?.dataset.art || null,
              shape: tok?.dataset.shape || null,
              color: tok?.dataset.tcolor || null,
            };
          }));
          t.equal(roster.length, 6, `${tag}/${label}: 6 roster entries`);
          for (let i = 0; i < 6; i++) {
            t.expect(roster[i].text.includes(SIX_SEATS[i].name), `${tag}/${label}: roster ${i} includes ${SIX_SEATS[i].name}`);
            t.expect(roster[i].text.includes(TOKEN_NAMES[i]), `${tag}/${label}: roster ${i} includes ${TOKEN_NAMES[i]}`);
            t.equal(roster[i].shape, TOKEN_SHAPES[i], `${tag}/${label}: roster ${i} shape`);
            t.equal(roster[i].color, TOKEN_COLORS[i], `${tag}/${label}: roster ${i} color`);
            if (art) t.equal(roster[i].art, 'pawn-' + TOKEN_SHAPES[i], `${tag}/${label}: roster ${i} pawn key`);
            else t.equal(roster[i].tag, 'CANVAS', `${tag}/${label}: roster ${i} canvas fallback`);
          }
        };

        await t.game('act', 'pass');
        await phase(t, 'roll');
        await verifyBoardAndRoster('before-reload');

        // 3. Save, reload page, and Continue saved trip -> verify persisted identities & non-zero seat pass card.
        const savedBefore = await t.page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}'));
        t.equal(savedBefore.trail?.players?.length, 6, `${tag}: localStorage saved 6 seats`);
        for (let i = 0; i < 6; i++) {
          t.equal(savedBefore.trail.players[i].name, SIX_SEATS[i].name, `${tag}: saved seat ${i} name`);
          t.equal(savedBefore.trail.players[i].shape, TOKEN_SHAPES[i], `${tag}: saved seat ${i} shape`);
          t.equal(savedBefore.trail.players[i].color, TOKEN_COLORS[i], `${tag}: saved seat ${i} color`);
        }

        await t.page.reload({ waitUntil: 'domcontentloaded' });
        await t.page.waitForFunction(() => !!window.__game && typeof window.__game.getState === 'function', null, { timeout: 10000 });
        await t.page.waitForSelector('#scene-title [data-act="continue-trail"]', { timeout: 6000 });
        await t.page.click('#scene-title [data-act="continue-trail"]');
        await waitFor(t, (s) => s.scene === 'game' && s.trail?.players?.length === 6, 6000, `${tag}: resumed 6-seat game`);
        await t.waitFrames(3);
        await verifyBoardAndRoster('after-reload');

        // Exercise seat 2 (Clara, green triangle) pass card after resume.
        await t.game('setState', { trail: { turn: 2, phase: 'pass' } });
        await phase(t, 'pass');
        const pass2 = await inspectPassCard();
        t.equal(pass2.name, 'Clara', `${tag}: resumed pass card 2 name`);
        t.equal(pass2.shapeAttr, TOKEN_SHAPES[2], `${tag}: resumed pass card 2 data-shape`);
        t.equal(pass2.shapeName, art ? TOKEN_ART_NAMES[2] : TOKEN_NAMES[2], `${tag}: resumed pass card 2 shape name`);
        t.equal(pass2.tokShape, TOKEN_SHAPES[2], `${tag}: resumed pass card 2 token shape`);
        t.equal(pass2.tokColor, TOKEN_COLORS[2], `${tag}: resumed pass card 2 token color`);

        // 4. Standings & Win Podium (winner = seat 4 Eli, purple star, with all 6 seats ranked in table.standings).
        await t.game('setState', {
          trail: {
            phase: 'over',
            winner: 4,
            round: 14,
            players: SIX_SEATS.map((s, i) => ({
              node: i === 4 ? 69 : i + 1,
              stamps: i === 4 ? STAMPS_4 : STAMPS_4.slice(0, Math.min(3, i)),
              tickets: 10 - i,
            })),
          },
        });
        await t.game('scene', 'win');
        await waitFor(t, (s) => s.scene === 'win' && s.art.pending === 0, 6000, `${tag}: win scene settled`);
        await t.page.waitForSelector('#scene-win .standings tbody tr', { timeout: 6000 });
        const winInfo = await t.page.evaluate(() => {
          const plinth = document.querySelector('#scene-win .plinth');
          const ptok = plinth?.querySelector('.tok');
          const podium = [...document.querySelectorAll('#scene-win .podium .pod')].map((li) => {
            const tok = li.querySelector('.tok');
            return {
              text: li.textContent?.trim() || '',
              tag: tok?.tagName || null,
              art: tok?.dataset.art || null,
              shape: tok?.dataset.shape || null,
              color: tok?.dataset.tcolor || null,
            };
          });
          const rows = [...document.querySelectorAll('#scene-win .standings tbody tr')].map((tr) => {
            const tok = tr.querySelector('.tok');
            return {
              text: tr.cells[0]?.textContent?.trim() || '',
              tag: tok?.tagName || null,
              art: tok?.dataset.art || null,
              shape: tok?.dataset.shape || null,
              color: tok?.dataset.tcolor || null,
            };
          });
          return {
            plinthShape: plinth?.dataset.shape || null,
            ptokTag: ptok?.tagName || null,
            ptokArt: ptok?.dataset.art || null,
            ptokShape: ptok?.dataset.shape || null,
            ptokColor: ptok?.dataset.tcolor || null,
            ptokW: ptok?.getAttribute('width') ? Number(ptok.getAttribute('width')) : null,
            ptokH: ptok?.getAttribute('height') ? Number(ptok.getAttribute('height')) : null,
            podium,
            rows,
          };
        });
        t.equal(winInfo.podium.length, 3, `${tag}: podium shows top 3`);
        t.expect(winInfo.podium[0].text.includes(SIX_SEATS[4].name) && winInfo.podium[0].shape === TOKEN_SHAPES[4] && winInfo.podium[0].color === TOKEN_COLORS[4], `${tag}: podium 1st matches winner Eli / star`);
        t.equal(winInfo.plinthShape, TOKEN_SHAPES[4], `${tag}: plinth winner shape`);
        t.equal(winInfo.ptokShape, TOKEN_SHAPES[4], `${tag}: plinth token shape`);
        t.equal(winInfo.ptokColor, TOKEN_COLORS[4], `${tag}: plinth token color`);
        if (art) {
          t.equal(winInfo.ptokArt, 'pawn-' + TOKEN_SHAPES[4], `${tag}: plinth pawn key`);
          t.equal(winInfo.ptokW, Math.round(96 * 0.87), `${tag}: plinth preserves independent UI width`);
          t.equal(winInfo.ptokH, 96, `${tag}: plinth height`);
        } else {
          t.equal(winInfo.ptokTag, 'CANVAS', `${tag}: plinth vector canvas fallback`);
        }
        t.equal(winInfo.rows.length, 6, `${tag}: standings lists all 6 travelers`);
        for (let i = 0; i < 6; i++) {
          const row = winInfo.rows.find((r) => r.text.includes(SIX_SEATS[i].name));
          t.expect(!!row, `${tag}: standings includes ${SIX_SEATS[i].name}`);
          t.expect(row.text.includes(TOKEN_NAMES[i]), `${tag}: standings ${SIX_SEATS[i].name} includes ${TOKEN_NAMES[i]}`);
          t.equal(row.shape, TOKEN_SHAPES[i], `${tag}: standings ${SIX_SEATS[i].name} shape`);
          t.equal(row.color, TOKEN_COLORS[i], `${tag}: standings ${SIX_SEATS[i].name} color`);
          if (art) t.equal(row.art, 'pawn-' + TOKEN_SHAPES[i], `${tag}: standings ${SIX_SEATS[i].name} pawn key`);
          else t.equal(row.tag, 'CANVAS', `${tag}: standings ${SIX_SEATS[i].name} canvas fallback`);
        }
      }
    },
  },

  {
    name: 'W3-S5-12 w3s2-projection & w3s5-shape-contract: canonical vs omitted-squash projection & canvas contact match at 0.7071 (painted & ?art=0)',
    async run(t) {
      const sampleNodes = [0, 5, 21, 69];

      async function captureFixture(art, omitSquash) {
        await openFixture(t, { art, omitSquash });
        await soloGame(t, { seed: 7, target: 4, settings: { motion: 'reduced', theme: 'light', seenCoach: true } });
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 5, stamps: [], tickets: 3 }] } });
        await waitFor(t, (s) => s.art.pending === 0 && s.trail?.players[0]?.node === 5, 8000, `settled art=${art} omit=${omitSquash}`);
        await t.waitIdle(6000);
        await t.waitFrames(4);

        const geo = await t.game('act', 'geo');
        const adj = [];
        for (let i = 0; i < geo.nodes.length; i++) adj.push(await t.game('act', 'adj', i));
        const layout = await t.game('act', 'tokenLayout');
        const screens = {};
        const patches = {};
        for (const id of sampleNodes) {
          const [sx, sy] = await t.game('act', 'screenOf', id);
          screens[id] = [sx, sy];
          patches[id] = await readCanvasPatch(t.page, sx, sy, 28);
        }
        return { geo, adj, layout, screens, patches };
      }

      for (const art of [true, false]) {
        const tag = art ? 'art-on' : 'art-off';
        const canon = await captureFixture(art, false);
        const omit = await captureFixture(art, true);

        // 1. Both metadata cases agree on exact 45° squash (0.7071), dimensions, 70 node coords, and all links.
        t.equal(canon.geo.squash, 0.7071, `${tag}: canonical geo.squash === 0.7071`);
        t.equal(omit.geo.squash, 0.7071, `${tag}: omitted-squash geo.squash === 0.7071`);
        t.equal(canon.geo.w, 1000, `${tag}: canonical board width 1000`);
        t.equal(canon.geo.h, 850.94, `${tag}: canonical board height 850.94`);
        t.equal(omit.geo.w, canon.geo.w, `${tag}: omitted board width unchanged`);
        t.equal(omit.geo.h, canon.geo.h, `${tag}: omitted board height unchanged`);
        t.equal(canon.geo.nodes.length, 70, `${tag}: canonical keeps all 70 locations`);
        t.equal(omit.geo.nodes.length, 70, `${tag}: omitted keeps all 70 locations`);
        t.equal(omit.geo.nodes, canon.geo.nodes, `${tag}: all 70 node positions, radii, and types unchanged`);
        t.equal(omit.adj, canon.adj, `${tag}: all 70 adjacency links unchanged`);
        t.equal(omit.layout, canon.layout, `${tag}: centered traveler pose & contact unchanged`);
        t.equal(omit.screens, canon.screens, `${tag}: screen projection coordinates identical`);

        // 2. Rendered board medallions (Start 0, Quapaw Baths 5 + centered traveler, Arlington 21, Tower 69) are pixel-identical.
        for (const id of sampleNodes) {
          const d = diffPatches(canon.patches[id], omit.patches[id]);
          t.equal(d.maxDiff, 0, `${tag}: node ${id} canvas crop matches (maxDiff=${d.maxDiff}, changed=${d.changedPx}/${d.totalPx})`);
        }
      }
    },
  },
];
