#!/usr/bin/env node
// Packs generated art into compact WebP game assets, using the harness's own Chromium (no image libs).
//
//   node shared/test-harness/art-pack.mjs <game-dir> [--only name1,name2] [--report path.json]
//
// Reads <game-dir>/art-src/art.json:
//   { "quality": 0.82, "items": [ { "name": "court-qh", "src": "court-qh.png", "w": 420, "h": 588,
//       "fit": "cover"|"contain", "crop": [x, y, w, h] (0..1, optional), "keyWhite": 0..60 (optional),
//       "quality": 0.85 (optional) } ] }
// Validates selections and inputs up front, stages every output (WebPs, manifest.json, sheet.png) in
// isolation, verifies decoded dimensions, and commits atomically with rollback on any error.

import { chromium } from 'playwright';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const args = process.argv.slice(2);

function flagValue(name) {
  const i = args.indexOf(name);
  if (i < 0) return { present: false, value: null };
  const v = args[i + 1];
  if (!v || v.startsWith('--')) return { present: true, value: '' };
  return { present: true, value: v };
}

const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only' && args[i - 1] !== '--report');
const onlyFlag = flagValue('--only');
const reportFlag = flagValue('--report');
if (!target) {
  console.error('usage: node shared/test-harness/art-pack.mjs <game-dir> [--only a,b] [--report path.json]');
  process.exit(2);
}
if (onlyFlag.present && !onlyFlag.value.trim()) {
  console.error('error: --only requires a non-empty comma-separated list of item names');
  process.exit(1);
}

const gameDir = path.resolve(ROOT, target);
const srcDir = path.join(gameDir, 'art-src');
const outDir = path.join(gameDir, 'assets');
const specPath = path.join(srcDir, 'art.json');
if (!fs.existsSync(specPath)) {
  console.error(`error: missing art spec ${specPath}`);
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
if (!Array.isArray(spec.items)) {
  console.error('error: art.json must contain an items array');
  process.exit(1);
}

// Validate unique item names in spec and resolve --only selection up front before touching any files.
const specByName = new Map();
for (const it of spec.items) {
  if (!it || typeof it.name !== 'string' || !it.name.trim()) {
    console.error('error: every art.json item must have a non-empty string name');
    process.exit(1);
  }
  if (specByName.has(it.name)) {
    console.error(`error: duplicate item name in art.json: ${it.name}`);
    process.exit(1);
  }
  specByName.set(it.name, it);
}

let selected = spec.items.slice();
if (onlyFlag.present) {
  const requested = onlyFlag.value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!requested.length) {
    console.error('error: --only resolved to an empty selection');
    process.exit(1);
  }
  const unknown = requested.filter((n) => !specByName.has(n));
  if (unknown.length) {
    console.error(`error: unknown --only key(s): ${unknown.join(', ')}`);
    process.exit(1);
  }
  const want = new Set(requested);
  selected = spec.items.filter((it) => want.has(it.name));
}

// Upfront preflight: check dimensions, crop ranges, output paths, and source file existence for every selected item.
const preflightErrors = [];
for (const it of selected) {
  if (!Number.isInteger(it.w) || it.w <= 0 || !Number.isInteger(it.h) || it.h <= 0) {
    preflightErrors.push(`invalid dimensions for ${it.name}: ${it.w}x${it.h}`);
  }
  if (it.crop) {
    const valid = Array.isArray(it.crop) && it.crop.length === 4 && it.crop.every((v) => typeof v === 'number' && Number.isFinite(v))
      && it.crop[0] >= 0 && it.crop[1] >= 0 && it.crop[2] > 0 && it.crop[3] > 0
      && it.crop[0] + it.crop[2] <= 1.0001 && it.crop[1] + it.crop[3] <= 1.0001;
    if (!valid) preflightErrors.push(`invalid crop for ${it.name}: ${JSON.stringify(it.crop)}`);
  }
  const safeOut = path.resolve(outDir, it.name + '.webp');
  if (path.dirname(safeOut) !== path.resolve(outDir)) {
    preflightErrors.push(`invalid output name for ${it.name}`);
  }
  const file = path.join(srcDir, it.src || '');
  if (!it.src || !fs.existsSync(file)) {
    preflightErrors.push(`missing source for ${it.name} (${it.src})`);
  } else {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size === 0) preflightErrors.push(`empty or non-file source for ${it.name} (${it.src})`);
  }
}

if (preflightErrors.length) {
  for (const err of preflightErrors) console.error(`  error    ${err}`);
  process.exit(1);
}

const manPath = path.join(outDir, 'manifest.json');
const sheetPath = path.join(srcDir, 'sheet.png');
const existingManifest = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : {};
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const stageDir = path.join(srcDir, `.pack-stage-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
const stageAssetsDir = path.join(stageDir, 'assets');
const backupDir = path.join(stageDir, 'backup');

let browser = null;
const report = { ok: false, target: gameDir, selected: selected.map((it) => it.name), items: {}, errors: [] };

try {
  fs.mkdirSync(stageAssetsDir, { recursive: true });
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<!doctype html><body></body>');

  const stagedFiles = new Map(); // name -> { buf, w, h, bytes, sha256 }
  const nextManifest = { ...existingManifest };

  for (const it of selected) {
    const file = path.join(srcDir, it.src);
    const url = `data:${MIME[path.extname(file).toLowerCase()] || 'image/png'};base64,` + fs.readFileSync(file).toString('base64');
    const res = await page.evaluate(async ({ url, it, q }) => {
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
      } catch (err) {
        return { error: `decode failed: ${err?.message || String(err)}` };
      }
      if (!img.naturalWidth || !img.naturalHeight) {
        return { error: 'decoded image has zero dimensions' };
      }
      const natW = img.naturalWidth, natH = img.naturalHeight;
      const [cx, cy, cw, chh] = it.crop || [0, 0, 1, 1];
      const sx = cx * natW, sy = cy * natH, sw = cw * natW, sh = chh * natH;
      const fit = it.fit || 'cover';
      const checkAlpha = it.allowAlphaClip !== true && (it.checkAlpha === true || (!!it.crop && fit === 'contain') || /^(pawn|token)-/.test(it.name));
      let alphaCheck = null;
      if (checkAlpha) {
        const full = document.createElement('canvas'); full.width = natW; full.height = natH;
        const fg = full.getContext('2d'); fg.drawImage(img, 0, 0);
        const fp = fg.getImageData(0, 0, natW, natH).data;
        let x0 = natW, y0 = natH, x1 = -1, y1 = -1, opaqueCount = 0;
        const cx0 = Math.floor(sx), cy0 = Math.floor(sy);
        const cx1 = Math.ceil(sx + sw) - 1, cy1 = Math.ceil(sy + sh) - 1;
        let exLeft = 0, exRight = 0, exTop = 0, exBottom = 0, exTotal = 0;
        for (let y = 0; y < natH; y++) {
          for (let x = 0; x < natW; x++) {
            if (fp[(y * natW + x) * 4 + 3] > 8) {
              opaqueCount++;
              if (x < x0) x0 = x; if (x > x1) x1 = x;
              if (y < y0) y0 = y; if (y > y1) y1 = y;
              const outL = x < cx0, outR = x > cx1, outT = y < cy0, outB = y > cy1;
              if (outL) exLeft++;
              if (outR) exRight++;
              if (outT) exTop++;
              if (outB) exBottom++;
              if (outL || outR || outT || outB) exTotal++;
            }
          }
        }
        alphaCheck = {
          srcSize: [natW, natH],
          srcBounds: opaqueCount ? { x0, y0, x1, y1, opaqueCount } : null,
          cropPx: { x0: cx0, y0: cy0, x1: cx1, y1: cy1 },
          excluded: { left: exLeft, right: exRight, top: exTop, bottom: exBottom, total: exTotal },
        };
        if (opaqueCount === 0) {
          return { error: 'source image has no visible pixels (alpha > 8)', alphaCheck };
        }
        if (exTotal > 0) {
          return {
            error: `crop excludes ${exTotal} opaque source pixels (left=${exLeft}, right=${exRight}, top=${exTop}, bottom=${exBottom}; src bounds ${x0},${y0}-${x1},${y1} vs crop ${cx0},${cy0}-${cx1},${cy1})`,
            alphaCheck,
          };
        }
      }
      let src = document.createElement('canvas'); src.width = Math.max(1, Math.round(sw)); src.height = Math.max(1, Math.round(sh));
      src.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, src.width, src.height);
      if (it.keyWhite) {
        // Flood-fill from the border through near-white pixels, then feather the alpha edge.
        const g = src.getContext('2d'), W = src.width, H = src.height, d = g.getImageData(0, 0, W, H), p = d.data;
        const lim = 255 - it.keyWhite, seen = new Uint8Array(W * H), stack = [];
        const white = (i) => p[i * 4] >= lim && p[i * 4 + 1] >= lim && p[i * 4 + 2] >= lim;
        for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
        for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
        while (stack.length) {
          const i = stack.pop(); if (seen[i] || !white(i)) continue; seen[i] = 1;
          const x = i % W, y = (i / W) | 0;
          if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1);
          if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W);
        }
        for (let i = 0; i < W * H; i++) {
          if (seen[i]) { p[i * 4 + 3] = 0; continue; }
          const x = i % W, y = (i / W) | 0;
          const edge = (x > 0 && seen[i - 1]) || (x < W - 1 && seen[i + 1]) || (y > 0 && seen[i - W]) || (y < H - 1 && seen[i + W]);
          if (edge) { const m = Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]); p[i * 4 + 3] = Math.min(255, Math.round((255 - m) * 255 / (255 - lim + 1))); }
        }
        g.putImageData(d, 0, 0);
      }
      if (it.trim) {
        // Crop to the visible (alpha > 8) bounding box so every motif fills its box the same way.
        const g = src.getContext('2d'), W = src.width, H = src.height, p = g.getImageData(0, 0, W, H).data;
        let x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 > x0 && y1 > y0) {
          const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
          c.getContext('2d').drawImage(src, -x0, -y0); src = c;
        }
      }
      // Fit, then halve repeatedly so the final resample is never more than 2:1 (sharper than one big step).
      const W = it.w, H = it.h;
      const s = fit === 'cover' ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
      const targetW = src.width * s;
      while (src.width / 2 >= targetW) {
        const c = document.createElement('canvas'); c.width = Math.ceil(src.width / 2); c.height = Math.ceil(src.height / 2);
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); src = c;
      }
      const out = document.createElement('canvas'); out.width = W; out.height = H;
      const g = out.getContext('2d'); g.imageSmoothingQuality = 'high';
      const k = fit === 'cover' ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
      const dw = src.width * k, dh = src.height * k;
      g.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
      if (checkAlpha) {
        const op = g.getImageData(0, 0, W, H).data;
        let ox0 = W, oy0 = H, ox1 = -1, oy1 = -1, outOpaque = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (op[(y * W + x) * 4 + 3] > 8) {
          outOpaque++;
          if (x < ox0) ox0 = x; if (x > ox1) ox1 = x;
          if (y < oy0) oy0 = y; if (y > oy1) oy1 = y;
        }
        alphaCheck.outBounds = outOpaque ? { x0: ox0, y0: oy0, x1: ox1, y1: oy1, opaqueCount: outOpaque } : null;
        if (!outOpaque) return { error: 'output image has no visible pixels', alphaCheck };
        if (/^pawn-/.test(it.name) && (ox0 < 1 || oy0 < 1 || ox1 > W - 2 || oy1 > H - 2)) {
          return { error: `panel icon silhouette touches output edge (${ox0},${oy0}-${ox1},${oy1} in ${W}x${H})`, alphaCheck };
        }
      }
      const dataUrl = out.toDataURL('image/webp', q);
      // Verify the encoded WebP decodes cleanly to the exact target dimensions.
      const verify = new Image(); verify.src = dataUrl;
      await verify.decode();
      if (verify.naturalWidth !== W || verify.naturalHeight !== H) {
        return { error: `encoded WebP dimensions ${verify.naturalWidth}x${verify.naturalHeight} != ${W}x${H}`, alphaCheck };
      }
      return { b64: dataUrl.split(',')[1], w: verify.naturalWidth, h: verify.naturalHeight, alphaCheck };
    }, { url, it, q: it.quality || spec.quality || 0.82 });

    if (res.error) {
      report.errors.push(`${it.name}: ${res.error}`);
      report.items[it.name] = { error: res.error, ...(res.alphaCheck ? { alphaCheck: res.alphaCheck } : {}) };
      console.error(`  error    ${it.name}: ${res.error}`);
      continue;
    }
    const buf = Buffer.from(res.b64, 'base64');
    if (!buf.length) {
      report.errors.push(`${it.name}: empty WebP output`);
      console.error(`  error    ${it.name}: empty WebP output`);
      continue;
    }
    fs.writeFileSync(path.join(stageAssetsDir, it.name + '.webp'), buf);
    const meta = { file: it.name + '.webp', w: res.w, h: res.h, bytes: buf.length };
    stagedFiles.set(it.name, { buf, meta, sha256: sha256(buf) });
    nextManifest[it.name] = meta;
    report.items[it.name] = { ...meta, sha256: sha256(buf), ...(res.alphaCheck ? { alphaCheck: res.alphaCheck } : {}) };
  }

  if (report.errors.length) {
    throw new Error(`aborted pack with ${report.errors.length} error(s); live outputs left untouched`);
  }

  // Drop manifest entries whose items were removed from art.json, preserving all unrelated valid entries.
  for (const k of Object.keys(nextManifest)) {
    if (!specByName.has(k)) delete nextManifest[k];
  }
  const manifestText = JSON.stringify(nextManifest, null, 1) + '\n';
  fs.writeFileSync(path.join(stageAssetsDir, 'manifest.json'), manifestText);

  // Build staged contact sheet from staged WebPs + unchanged existing assets.
  const names = Object.keys(nextManifest).sort();
  const cells = [];
  for (const n of names) {
    const staged = stagedFiles.get(n);
    const buf = staged ? staged.buf : fs.readFileSync(path.join(outDir, nextManifest[n].file));
    cells.push({ n, url: 'data:image/webp;base64,' + buf.toString('base64') });
  }
  const sheetB64 = await page.evaluate(async (cells) => {
    const cw = 200, chh = 230, cols = Math.min(6, Math.max(1, cells.length)), rows = Math.ceil(cells.length / cols);
    const c = document.createElement('canvas'); c.width = cols * cw; c.height = Math.max(1, rows) * chh;
    const g = c.getContext('2d');
    for (let y = 0; y < c.height; y += 10) for (let x = 0; x < c.width; x += 10) { g.fillStyle = ((x + y) / 10) % 2 ? '#d8d8d8' : '#f2f2f2'; g.fillRect(x, y, 10, 10); }
    for (let i = 0; i < cells.length; i++) {
      const img = new Image(); img.src = cells[i].url; await img.decode();
      const x = (i % cols) * cw, y = Math.floor(i / cols) * chh, k = Math.min(190 / img.width, 200 / img.height);
      g.drawImage(img, x + (cw - img.width * k) / 2, y + 5 + (200 - img.height * k) / 2, img.width * k, img.height * k);
      g.fillStyle = '#111'; g.font = '13px system-ui'; g.fillText(cells[i].n, x + 6, y + 222);
    }
    return c.toDataURL('image/png').split(',')[1];
  }, cells);
  const sheetBuf = Buffer.from(sheetB64, 'base64');
  fs.writeFileSync(path.join(stageDir, 'sheet.png'), sheetBuf);

  // Atomic commit with full rollback on error.
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  const ops = [
    ...[...stagedFiles.keys()].map((n) => ({
      src: path.join(stageAssetsDir, n + '.webp'),
      dst: path.join(outDir, n + '.webp'),
      bak: path.join(backupDir, 'asset-' + n + '.webp'),
    })),
    { src: path.join(stageAssetsDir, 'manifest.json'), dst: manPath, bak: path.join(backupDir, 'manifest.json') },
    { src: path.join(stageDir, 'sheet.png'), dst: sheetPath, bak: path.join(backupDir, 'sheet.png') },
  ];
  const applied = [];
  try {
    for (const op of ops) {
      const existed = fs.existsSync(op.dst);
      if (existed) fs.copyFileSync(op.dst, op.bak);
      applied.push({ ...op, existed });
      fs.copyFileSync(op.src, op.dst);
    }
  } catch (commitErr) {
    for (const op of applied.reverse()) {
      try {
        if (op.existed && fs.existsSync(op.bak)) fs.copyFileSync(op.bak, op.dst);
        else if (!op.existed && fs.existsSync(op.dst)) fs.unlinkSync(op.dst);
      } catch { /* best-effort rollback */ }
    }
    throw commitErr;
  }

  for (const [name, info] of stagedFiles.entries()) {
    console.log(`  packed   ${name.padEnd(22)} ${info.meta.w}x${info.meta.h}  ${(info.meta.bytes / 1024).toFixed(1)} KB`);
  }
  const total = Object.values(nextManifest).reduce((a, m) => a + m.bytes, 0);
  console.log(`  total    ${Object.keys(nextManifest).length} assets, ${(total / 1024 / 1024).toFixed(2)} MB`);
  report.ok = true;
  report.manifestSha256 = sha256(Buffer.from(manifestText, 'utf8'));
  report.sheetSha256 = sha256(sheetBuf);
} catch (err) {
  if (!report.errors.length) report.errors.push(err?.message || String(err));
  console.error(`art-pack failed: ${err?.message || String(err)}`);
  process.exitCode = 1;
} finally {
  if (reportFlag.present && reportFlag.value) {
    fs.mkdirSync(path.dirname(path.resolve(reportFlag.value)), { recursive: true });
    fs.writeFileSync(path.resolve(reportFlag.value), JSON.stringify(report, null, 2) + '\n');
  }
  if (browser) await browser.close();
  fs.rmSync(stageDir, { recursive: true, force: true });
}
