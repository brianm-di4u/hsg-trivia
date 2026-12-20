// WF-7 Wave 2 Batch W2-B10 regression tests for W3-S5-05 (merged W6-S6-20):
// Deterministic inline.mjs builds without wall-clock timestamps or raw PNGs, and atomic art-pack.mjs
// preflight + isolated staging + rollback on unknown keys, missing sources, and late decode failures.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INLINE = path.join(REPO, 'shared', 'tools', 'inline.mjs');
const PACKER = path.join(REPO, 'shared', 'test-harness', 'art-pack.mjs');

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function snapshotTree(files) {
  const out = {};
  for (const [k, p] of Object.entries(files)) out[k] = fs.existsSync(p) ? sha256File(p) : null;
  return out;
}

// Create a minimal valid RGBA PNG (uncompressed zlib stored blocks) using zero external dependencies.
function makePng(w, h, rgbaFn) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0; // filter None
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = rgbaFn(x, y);
      const off = row + 1 + x * 4;
      raw[off] = r; raw[off + 1] = g; raw[off + 2] = b; raw[off + 3] = a;
    }
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.concat([t, data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(crcBuf), 0);
    return Buffer.concat([len, crcBuf, crc]);
  };
  const adler32 = (buf) => {
    let s1 = 1, s2 = 0;
    for (let i = 0; i < buf.length; i++) { s1 = (s1 + buf[i]) % 65521; s2 = (s2 + s1) % 65521; }
    return ((s2 << 16) | s1) >>> 0;
  };
  // Zlib stored stream (blocks of <= 65535 bytes)
  const zParts = [Buffer.from([0x78, 0x01])];
  for (let off = 0; off < raw.length; off += 65535) {
    const slice = raw.subarray(off, Math.min(raw.length, off + 65535));
    const last = off + slice.length >= raw.length ? 1 : 0;
    const hdr = Buffer.alloc(5);
    hdr[0] = last;
    hdr.writeUInt16LE(slice.length, 1);
    hdr.writeUInt16LE((~slice.length) & 0xffff, 3);
    zParts.push(hdr, slice);
  }
  const adl = Buffer.alloc(4); adl.writeUInt32BE(adler32(raw), 0);
  zParts.push(adl);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', Buffer.concat(zParts)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const tests = [
  {
    name: 'W3-S5-05 w3s5-repeat-import: inline.mjs builds deterministically across wall time without raw PNGs and preserves manifest & credits',
    node: true,
    async run(t) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-inline-det-'));
      try {
        // Copy only page-build inputs (src/, data/, assets/manifest.json) with zero raw art-src PNGs.
        fs.cpSync(path.join(REPO, 'src'), path.join(tmp, 'src'), { recursive: true });
        fs.cpSync(path.join(REPO, 'data'), path.join(tmp, 'data'), { recursive: true });
        fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
        fs.copyFileSync(path.join(REPO, 'assets', 'manifest.json'), path.join(tmp, 'assets', 'manifest.json'));

        const r1 = spawnSync(process.execPath, [INLINE, tmp], { encoding: 'utf8' });
        assert.equal(r1.status, 0, 'first build exits 0: ' + r1.stderr);
        const outHtml = path.join(tmp, 'index.html');
        const h1 = sha256File(outHtml);
        const body = fs.readFileSync(outHtml, 'utf8');
        assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(body.slice(0, 300)), 'generated banner contains no volatile ISO wall-clock timestamp');
        assert.ok(body.includes('Art: painted with AI image tools for this game.'), 'AI art credit preserved in built page');
        assert.ok(body.includes('MANIFEST'), 'built page still inlines existing assets/manifest.json');

        await new Promise((r) => setTimeout(r, 1100));
        const r2 = spawnSync(process.execPath, [INLINE, tmp], { encoding: 'utf8' });
        assert.equal(r2.status, 0, 'second build exits 0: ' + r2.stderr);
        const h2 = sha256File(outHtml);
        assert.equal(h1, h2, 'repeated build at a later wall-clock second yields identical SHA-256');
        const shippedHash = sha256File(path.join(REPO, 'index.html'));
        assert.equal(h1, shippedHash, 'clean rebuild matches committed index.html byte-for-byte');
        t.log(JSON.stringify({ h1, h2, shippedHash }));
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
  {
    name: 'W3-S5-05 w3-chair-pack-atomic & w6s6-pack-safe: art-pack.mjs rejects unknown keys, missing inputs, and decode failures atomically and reproduces identical hashes',
    node: true,
    async run(t) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-pack-atomic-'));
      try {
        const artSrc = path.join(tmp, 'art-src');
        const assets = path.join(tmp, 'assets');
        fs.mkdirSync(artSrc, { recursive: true });
        fs.mkdirSync(assets, { recursive: true });

        // Seed two valid PNGs, one intentionally corrupt PNG, and an existing unrelated WebP + sentinel sheet.
        fs.writeFileSync(path.join(artSrc, 'a.png'), makePng(64, 64, (x, y) => [180, (x * 3) & 255, (y * 3) & 255, 255]));
        fs.writeFileSync(path.join(artSrc, 'b.png'), makePng(64, 64, (x, y) => [40, 120, 200, 255]));
        fs.writeFileSync(path.join(artSrc, 'bad.png'), Buffer.from('NOT-A-VALID-PNG-PAYLOAD'));

        // Copy one real shipped WebP as an unrelated kept asset.
        const keepSrc = path.join(REPO, 'assets', 'token-circle.webp');
        fs.copyFileSync(keepSrc, path.join(assets, 'keep-c.webp'));
        const keepBytes = fs.statSync(path.join(assets, 'keep-c.webp')).size;

        const spec = {
          quality: 0.84,
          items: [
            { name: 'item-a', src: 'a.png', w: 48, h: 48, fit: 'cover' },
            { name: 'item-b', src: 'b.png', w: 48, h: 48, fit: 'cover' },
            { name: 'item-missing', src: 'does-not-exist.png', w: 48, h: 48, fit: 'cover' },
            { name: 'item-bad', src: 'bad.png', w: 48, h: 48, fit: 'cover' },
            { name: 'keep-c', src: 'keep-c.png', w: 208, h: 240, fit: 'contain' },
          ],
        };
        fs.writeFileSync(path.join(artSrc, 'art.json'), JSON.stringify(spec, null, 2));
        fs.writeFileSync(path.join(assets, 'manifest.json'), JSON.stringify({
          'keep-c': { file: 'keep-c.webp', w: 208, h: 240, bytes: keepBytes },
        }, null, 1) + '\n');
        fs.writeFileSync(path.join(artSrc, 'sheet.png'), Buffer.from('SENTINEL-SHEET-BYTES'));

        // First valid selective import: item-a only.
        const t0 = Date.now();
        const good1 = spawnSync(process.execPath, [PACKER, tmp, '--only', 'item-a'], { encoding: 'utf8' });
        const dt1 = Date.now() - t0;
        assert.equal(good1.status, 0, 'valid selective pack exits 0: ' + good1.stderr);
        const tracked = {
          a: path.join(assets, 'item-a.webp'),
          b: path.join(assets, 'item-b.webp'),
          keep: path.join(assets, 'keep-c.webp'),
          manifest: path.join(assets, 'manifest.json'),
          sheet: path.join(artSrc, 'sheet.png'),
        };
        const snap1 = snapshotTree(tracked);
        assert.ok(snap1.a && snap1.sheet, 'item-a.webp and sheet.png created');
        assert.equal(snap1.keep, sha256File(keepSrc), 'unrelated keep-c.webp untouched');

        // Repeat with unchanged inputs -> identical SHA-256 across all outputs.
        const good2 = spawnSync(process.execPath, [PACKER, tmp, '--only', 'item-a'], { encoding: 'utf8' });
        assert.equal(good2.status, 0, 'repeated selective pack exits 0: ' + good2.stderr);
        assert.deepEqual(snapshotTree(tracked), snap1, 'identical inputs reproduce identical hashes for WebP, manifest, and sheet');

        // 1. Unknown --only key -> nonzero, names offending key, leaves all files unchanged.
        const badKey = spawnSync(process.execPath, [PACKER, tmp, '--only', 'item-a,no-such-asset'], { encoding: 'utf8' });
        assert.notEqual(badKey.status, 0, 'unknown --only key exits nonzero');
        assert.match(badKey.stderr, /no-such-asset/, 'diagnostic names offending unknown key');
        assert.deepEqual(snapshotTree(tracked), snap1, 'unknown key leaves prior outputs intact');

        // 2. Missing second source -> nonzero, names missing item, leaves item-a and manifest/sheet intact.
        // Modify a.png first so if atomic staging were broken, item-a.webp would change!
        fs.writeFileSync(path.join(artSrc, 'a.png'), makePng(64, 64, (x, y) => [20, 220, (x + y) & 255, 255]));
        const badMissing = spawnSync(process.execPath, [PACKER, tmp, '--only', 'item-a,item-missing'], { encoding: 'utf8' });
        assert.notEqual(badMissing.status, 0, 'missing second source exits nonzero');
        assert.match(badMissing.stderr, /item-missing/, 'diagnostic names missing source item');
        assert.deepEqual(snapshotTree(tracked), snap1, 'missing second source leaves item-a, manifest, and sheet intact');

        // 3. Late decode failure on second item -> nonzero, leaves item-a, manifest, and sheet intact.
        const badDecode = spawnSync(process.execPath, [PACKER, tmp, '--only', 'item-a,item-bad'], { encoding: 'utf8' });
        assert.notEqual(badDecode.status, 0, 'late decode failure exits nonzero');
        assert.match(badDecode.stderr, /item-bad/, 'diagnostic names failing decode item');
        assert.deepEqual(snapshotTree(tracked), snap1, 'late decode failure rolls back / leaves prior outputs intact');

        // 4. Controlled source change + valid re-export succeeds and updates only item-a, manifest, and sheet.
        const good3 = spawnSync(process.execPath, [PACKER, tmp, '--only', 'item-a'], { encoding: 'utf8' });
        assert.equal(good3.status, 0, 're-export after source change exits 0: ' + good3.stderr);
        const snap3 = snapshotTree(tracked);
        assert.notEqual(snap3.a, snap1.a, 'modified source produces updated item-a.webp hash');
        assert.equal(snap3.keep, snap1.keep, 'unrelated keep-c.webp still untouched');
        assert.equal(snap3.b, null, 'unselected item-b.webp not created');
        const man = JSON.parse(fs.readFileSync(tracked.manifest, 'utf8'));
        assert.deepEqual([man['item-a'].w, man['item-a'].h], [48, 48], 'manifest records exact dimensions');
        assert.ok(man['keep-c'], 'unrelated manifest entry preserved');
        // No leftover stage dirs.
        assert.equal(fs.readdirSync(artSrc).filter((n) => n.startsWith('.pack-stage-')).length, 0, 'no leftover staging directories');
        t.log(JSON.stringify({ elapsedMs: dt1, hashBefore: snap1.a.slice(0, 12), hashAfter: snap3.a.slice(0, 12) }));
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
];
