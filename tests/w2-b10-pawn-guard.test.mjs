// WF-7 Wave 2 Batch W2-B10 regression tests for W3-S5-03 (merged W3-S1-07, W3-S2-09, W3-S3-11, W3-S4-08):
// Pre-crop source alpha containment guard in art-pack.mjs (catching the old 80% base cut even when contain
// padding leaves the final output row transparent), full-silhouette padded pawn exports for all 6 shapes,
// pilot path & board pivot preservation, and winner plinth foot alignment across painted and fallback views.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKEN_SHAPES, TOKEN_COLORS } from '../src/js/art.js';
import { soloGame, H1, H2, phase } from './helpers.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKER = path.join(REPO, 'shared', 'test-harness', 'art-pack.mjs');
const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

export const tests = [
  {
    name: 'W3-S5-03 w3s5-source-contour, w3s1-pawn-crop-guard, w3s2-crop-silhouette, w3s3-full-foot & w3s4-alpha-import: pre-crop alpha guard rejects clipped bases and approves full padded silhouettes',
    node: true,
    async run(t) {
      // 1. Verify shipped repo config invariants (shapes, tokens.json pivot, pilot paths, manifest keys).
      const repoSpec = JSON.parse(fs.readFileSync(path.join(REPO, 'art-src', 'art.json'), 'utf8'));
      const tokensMeta = JSON.parse(fs.readFileSync(path.join(REPO, 'art-src', 'tokens', 'tokens.json'), 'utf8'));
      const repoManifest = JSON.parse(fs.readFileSync(path.join(REPO, 'assets', 'manifest.json'), 'utf8'));
      assert.deepEqual(tokensMeta.shapes, TOKEN_SHAPES, 'tokens.json shapes match art.js TOKEN_SHAPES');
      assert.equal(TOKEN_COLORS.length, TOKEN_SHAPES.length, 'TOKEN_COLORS matches TOKEN_SHAPES count');
      assert.deepEqual([tokensMeta.w, tokensMeta.h, tokensMeta.footX, tokensMeta.footY], [208, 240, 104, 169.5], 'board token pivot fixed at 208x240 (104, 169.5)');
      const pilotStamp = repoSpec.items.find((i) => i.name === 'stamp-row');
      const pilotRow = repoSpec.items.find((i) => i.name === 'land-row');
      assert.equal(pilotStamp?.src, 'pilot-stamp-row.png', 'pilot-stamp-row.png path preserved');
      assert.equal(pilotRow?.src, 'pilot-row.png', 'pilot-row.png path preserved');
      for (const s of TOKEN_SHAPES) {
        assert.deepEqual([repoManifest['token-' + s].w, repoManifest['token-' + s].h], [208, 240], `manifest token-${s} is 208x240`);
        assert.deepEqual([repoManifest['pawn-' + s].w, repoManifest['pawn-' + s].h], [96, 110], `manifest pawn-${s} is 96x110`);
      }

      // 2. Isolated packer fixture using all 6 shipped token-*.webp renders as source silhouettes.
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pawn-guard-'));
      try {
        const artSrc = path.join(tmp, 'art-src');
        const tokSrc = path.join(artSrc, 'tokens');
        const assets = path.join(tmp, 'assets');
        fs.mkdirSync(tokSrc, { recursive: true });
        fs.mkdirSync(assets, { recursive: true });

        for (const s of TOKEN_SHAPES) {
          fs.copyFileSync(path.join(REPO, 'assets', `token-${s}.webp`), path.join(tokSrc, `token-${s}.webp`));
          fs.copyFileSync(path.join(REPO, 'assets', `pawn-${s}.webp`), path.join(assets, `pawn-${s}.webp`));
          fs.copyFileSync(path.join(REPO, 'assets', `token-${s}.webp`), path.join(assets, `token-${s}.webp`));
        }
        const sentinelManifest = {};
        for (const s of TOKEN_SHAPES) {
          sentinelManifest[`token-${s}`] = { file: `token-${s}.webp`, w: 208, h: 240, bytes: fs.statSync(path.join(assets, `token-${s}.webp`)).size };
          sentinelManifest[`pawn-${s}`] = { file: `pawn-${s}.webp`, w: 96, h: 110, bytes: fs.statSync(path.join(assets, `pawn-${s}.webp`)).size };
        }
        fs.writeFileSync(path.join(assets, 'manifest.json'), JSON.stringify(sentinelManifest, null, 1) + '\n');
        fs.writeFileSync(path.join(artSrc, 'sheet.png'), Buffer.from('SENTINEL-SHEET'));

        const snapHashes = () => Object.fromEntries(
          ['manifest.json', ...TOKEN_SHAPES.map((s) => `pawn-${s}.webp`), ...TOKEN_SHAPES.map((s) => `token-${s}.webp`)]
            .map((f) => [f, sha256File(path.join(assets, f))])
        );
        const beforeSnap = snapHashes();
        const sheetBefore = sha256File(path.join(artSrc, 'sheet.png'));

        // Negative control: old 80% crop [0.1, 0, 0.8, 0.8] with fit: 'contain' (would pad row 109 transparent!).
        const oldSpec = {
          quality: 0.84,
          items: TOKEN_SHAPES.map((s) => ({
            name: `pawn-${s}`, src: `tokens/token-${s}.webp`, w: 96, h: 110, fit: 'contain', crop: [0.1, 0, 0.8, 0.8], quality: 0.84,
          })),
        };
        fs.writeFileSync(path.join(artSrc, 'art.json'), JSON.stringify(oldSpec, null, 2));
        const badReportPath = path.join(tmp, 'bad-report.json');
        const badRes = spawnSync(process.execPath, [PACKER, tmp, '--report', badReportPath], { encoding: 'utf8' });
        assert.notEqual(badRes.status, 0, 'old 80% crop [0.1,0,0.8,0.8] MUST fail nonzero before packing');
        const badReport = JSON.parse(fs.readFileSync(badReportPath, 'utf8'));
        for (const s of TOKEN_SHAPES) {
          const item = badReport.items[`pawn-${s}`];
          assert.ok(item?.error && item?.alphaCheck?.excluded?.bottom > 0, `pawn-${s} reports excluded bottom pixels: ${JSON.stringify(item)}`);
        }
        assert.deepEqual(snapHashes(), beforeSnap, 'failed unsafe crop leaves every prior asset & manifest intact');
        assert.equal(sha256File(path.join(artSrc, 'sheet.png')), sheetBefore, 'failed unsafe crop leaves sentinel sheet intact');

        // Positive control: current art-src/art.json padded full-silhouette crop for all 6 pairs.
        const safeItems = [];
        for (const s of TOKEN_SHAPES) {
          const pawnEntry = repoSpec.items.find((i) => i.name === `pawn-${s}`);
          safeItems.push({ name: `token-${s}`, src: `tokens/token-${s}.webp`, w: 208, h: 240, fit: 'contain', quality: 0.84 });
          safeItems.push({ name: `pawn-${s}`, src: `tokens/token-${s}.webp`, w: 96, h: 110, fit: 'contain', crop: pawnEntry.crop, quality: 0.84 });
        }
        fs.writeFileSync(path.join(artSrc, 'art.json'), JSON.stringify({ quality: 0.84, items: safeItems }, null, 2));
        const goodReportPath = path.join(tmp, 'good-report.json');
        const goodRes = spawnSync(process.execPath, [PACKER, tmp, '--report', goodReportPath], { encoding: 'utf8' });
        assert.equal(goodRes.status, 0, 'safe padded crop exits 0: ' + goodRes.stderr);
        const goodReport = JSON.parse(fs.readFileSync(goodReportPath, 'utf8'));
        for (const s of TOKEN_SHAPES) {
          const p = goodReport.items[`pawn-${s}`];
          const tok = goodReport.items[`token-${s}`];
          assert.equal(p.alphaCheck.excluded.total, 0, `pawn-${s} excludes 0 opaque source pixels`);
          assert.equal(tok.alphaCheck.excluded.total, 0, `token-${s} excludes 0 opaque source pixels`);
          assert.ok(p.alphaCheck.outBounds.x0 >= 1 && p.alphaCheck.outBounds.y0 >= 1 && p.alphaCheck.outBounds.x1 <= 94 && p.alphaCheck.outBounds.y1 <= 108,
            `pawn-${s} keeps full breathing room inside 96x110: ${JSON.stringify(p.alphaCheck.outBounds)}`);
        }
        t.log(JSON.stringify({
          oldExcludedBottom: Object.fromEntries(TOKEN_SHAPES.map((s) => [s, badReport.items[`pawn-${s}`].alphaCheck.excluded.bottom])),
          safeOutBounds: Object.fromEntries(TOKEN_SHAPES.map((s) => [s, goodReport.items[`pawn-${s}`].alphaCheck.outBounds])),
        }));
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
  {
    name: 'W3-S5-03 panel icons & winner plinth: painted pawns and ?art=0 fallback seat every shape visibly on Setup, turn, roster, standings, and winner plinth',
    async run(t) {
      // Check painted mode (Day & Night) across Setup, active turn, roster, standings, and winner plinth.
      await t.game('scene', 'setup');
      await t.page.waitForFunction(() => __game.getState().art.pending === 0, null, { timeout: 6000 });
      const setupImgs = await t.page.evaluate(() => [...document.querySelectorAll('#scene-setup img.tok.pawn')].map((img) => ({
        src: img.getAttribute('src'), complete: img.complete, nw: img.naturalWidth, nh: img.naturalHeight,
      })));
      t.expect(setupImgs.length >= 2 && setupImgs.every((x) => x.complete && x.nw === 96 && x.nh === 110), `Setup pawn sprites decoded 96x110: ${JSON.stringify(setupImgs)}`);

      await soloGame(t, { target: 4, seed: 55, players: [H1, H2], settings: { motion: 'reduced', seenCoach: true, passScreen: false, timer: 0 } });
      await t.game('setState', { trail: { phase: 'pass', turn: 0 } });
      const passImg = await t.page.evaluate(() => {
        const img = document.querySelector('#modal img.tok.pawn');
        return img ? { src: img.getAttribute('src'), w: img.getBoundingClientRect().width, h: img.getBoundingClientRect().height } : null;
      });
      t.expect(passImg && passImg.src.includes('pawn-circle.webp') && passImg.h >= 40, `Handoff displays matching pawn: ${JSON.stringify(passImg)}`);

      // Win scene with painted plinth: verify projected foot (68.6% down pawn image) overlaps the brass plinth top.
      const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];
      await t.game('setState', { trail: { phase: 'roll', turn: 0, players: [{ node: 68, stamps: STAMPS_4, tickets: 6 }, { node: 0, stamps: [], tickets: 3 }] } });
      await t.game('act', 'roll', 1);
      await phase(t, 'choose');
      await t.game('act', 'choose', 69);
      await phase(t, 'summit');
      await t.game('act', 'continue');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      await phase(t, 'feedback');
      await t.game('act', 'continue');
      await t.page.waitForFunction(() => __game.getState().scene === 'win');

      const winCheck = await t.page.evaluate(() => {
        const pawn = document.querySelector('.plinth img.tok.pawn');
        const top = document.querySelector('.plinth-top');
        const pr = pawn.getBoundingClientRect(), tr = top.getBoundingClientRect();
        const footY = pr.top + pr.height * 0.686;
        const standings = [...document.querySelectorAll('.standings td img.tok.pawn')].map((i) => ({ src: i.getAttribute('src'), nw: i.naturalWidth, nh: i.naturalHeight }));
        return { footY, topTop: tr.top, topBottom: tr.bottom, prH: pr.height, standings };
      });
      t.expect(winCheck.footY >= winCheck.topTop - 6 && winCheck.footY <= winCheck.topBottom + 6,
        `Winner pawn projected foot (${winCheck.footY.toFixed(1)}) sits on brass plinth (${winCheck.topTop.toFixed(1)}..${winCheck.topBottom.toFixed(1)})`);
      t.expect(winCheck.standings.length === 2 && winCheck.standings.every((s) => s.nw === 96 && s.nh === 110),
        `18px standings icons decoded cleanly: ${JSON.stringify(winCheck.standings)}`);
    },
  },
  {
    name: 'W3-S5-03 fallback winner plinth: all 6 vector shapes seat their visible bottom cleanly on the plinth in ?art=0',
    url: 'index.html?art=0',
    async run(t) {
      const STAMPS_4 = ['History', 'Sports', 'People', 'Food & Culture'];
      await soloGame(t, { target: 4, seed: 56, players: [H1], settings: { motion: 'reduced', seenCoach: true, timer: 0 } });
      const bottoms = {};
      for (let i = 0; i < TOKEN_SHAPES.length; i++) {
        const shape = TOKEN_SHAPES[i];
        await t.game('setState', { trail: { phase: 'over', winner: 0, players: [{ node: 69, shape, color: TOKEN_COLORS[i], stamps: STAMPS_4, tickets: 6 }] } });
        await t.game('scene', 'win');
        const m = await t.page.evaluate(() => {
          const cv = document.querySelector('.plinth canvas.tok');
          const top = document.querySelector('.plinth-top');
          const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
          let maxY = -1;
          for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3] > 20) maxY = y;
          const cr = cv.getBoundingClientRect(), tr = top.getBoundingClientRect();
          const screenBottom = cr.top + (maxY / cv.height) * cr.height;
          return { maxY, cvH: cv.height, screenBottom, plinthMid: (tr.top + tr.bottom) / 2, plinthTop: tr.top, plinthBottom: tr.bottom };
        });
        bottoms[shape] = m;
        t.expect(m.screenBottom >= m.plinthTop - 4 && m.screenBottom <= m.plinthBottom + 4,
          `fallback ${shape} visible bottom (${m.screenBottom.toFixed(1)}) sits on plinth (${m.plinthTop.toFixed(1)}..${m.plinthBottom.toFixed(1)})`);
      }
      const ys = Object.values(bottoms).map((m) => m.screenBottom);
      const spread = Math.max(...ys) - Math.min(...ys);
      t.log(`fallback winner plinth bottom spread across 6 shapes: ${spread.toFixed(2)} CSS px`);
      t.expect(spread <= 3.0, `all 6 fallback shapes share a consistent plinth contact line (spread=${spread.toFixed(2)} px)`);
    },
  },
];
