#!/usr/bin/env node
// Verifies committed index.html is byte-identical to a fresh deterministic build from src/.
// Does not modify index.html or leave any temporary files in the repository.
//
//   node tools/check-build.mjs [repoDir]
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GAME = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const INLINE = path.join(GAME, 'shared', 'tools', 'inline.mjs');
const SHIPPED = path.join(GAME, 'index.html');

if (!fs.existsSync(SHIPPED)) {
  console.error(`FAIL build:check — missing ${SHIPPED}`);
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-build-check-'));
const tmpOut = path.join(tmpDir, 'index.html');
try {
  const res = spawnSync(process.execPath, [INLINE, GAME, '--out', tmpOut], { encoding: 'utf8' });
  if (res.status !== 0) {
    console.error(`FAIL build:check — inline.mjs exited ${res.status}: ${(res.stderr || res.stdout || '').trim()}`);
    process.exit(1);
  }
  const shippedBuf = fs.readFileSync(SHIPPED);
  const freshBuf = fs.readFileSync(tmpOut);
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const shippedSha = sha(shippedBuf);
  const freshSha = sha(freshBuf);
  if (!shippedBuf.equals(freshBuf)) {
    console.error(`FAIL build:check — index.html out of sync with src/ (shipped ${shippedBuf.length} B ${shippedSha.slice(0, 12)} vs fresh ${freshBuf.length} B ${freshSha.slice(0, 12)}). Run: npm run build`);
    process.exit(1);
  }
  console.log(`PASS build:check — index.html byte-identical to fresh build (${shippedBuf.length} B, sha256 ${shippedSha})`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
