// WF-7 Wave 5 Batch W5-B12 regression test for W6-S6-06:
// Dead-code hygiene (0 matches for ERA_TINT, waitArtAttr, council-w4-k.test.mjs across src/ and index.html),
// accurate K-02 test reference in src/js/audio.js, and build:check / check:file-url npm script exposure.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

export const tests = [
  {
    name: 'W6-S6-06 pipeline_hygiene_and_npm_scripts_clean [node]: dead symbols pruned, stale K-02 ref fixed, and build:check / check:file-url scripts exposed and working',
    node: true,
    async run(t) {
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
      assert.equal(typeof pkg.scripts?.['build:check'], 'string', 'package.json exposes build:check');
      assert.equal(typeof pkg.scripts?.['check:file-url'], 'string', 'package.json exposes check:file-url');
      assert.ok(pkg.scripts['check:file-url'].includes('tools/check-file-url.mjs'), 'check:file-url invokes tools/check-file-url.mjs');
      assert.ok(fs.existsSync(path.join(REPO, 'tools', 'check-file-url.mjs')), 'tools/check-file-url.mjs exists');
      assert.ok(fs.existsSync(path.join(REPO, 'tools', 'check-build.mjs')), 'tools/check-build.mjs exists');

      // Dead-code scan across all of src/ and built index.html.
      const srcFiles = walkFiles(path.join(REPO, 'src'));
      const banned = ['ERA_TINT', 'waitArtAttr', 'council-w4-k.test.mjs'];
      const hits = [];
      for (const f of [...srcFiles, path.join(REPO, 'index.html')]) {
        const text = fs.readFileSync(f, 'utf8');
        for (const sym of banned) {
          if (text.includes(sym)) hits.push(`${path.relative(REPO, f)}:${sym}`);
        }
      }
      assert.deepEqual(hits, [], `0 matches for dead symbols across src/ and index.html (found: ${hits.join(', ')})`);

      // Audio comment references the real K-02 test file.
      const audioSrc = fs.readFileSync(path.join(REPO, 'src', 'js', 'audio.js'), 'utf8');
      assert.ok(audioSrc.includes('tests/council-w4b-a.test.mjs'), 'src/js/audio.js references tests/council-w4b-a.test.mjs');
      assert.ok(fs.existsSync(path.join(REPO, 'tests', 'council-w4b-a.test.mjs')), 'referenced tests/council-w4b-a.test.mjs exists');

      // build:check succeeds on clean repo.
      const okRes = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-build.mjs'), REPO], { encoding: 'utf8' });
      assert.equal(okRes.status, 0, 'check-build.mjs exits 0 on synced repo: ' + (okRes.stderr || okRes.stdout));
      assert.match(okRes.stdout, /PASS build:check/, 'check-build.mjs prints PASS summary');

      // Negative test: check-build.mjs detects drift in an isolated temp copy and exits nonzero.
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-build-drift-'));
      try {
        fs.cpSync(path.join(REPO, 'src'), path.join(tmp, 'src'), { recursive: true });
        fs.cpSync(path.join(REPO, 'data'), path.join(tmp, 'data'), { recursive: true });
        fs.mkdirSync(path.join(tmp, 'assets'), { recursive: true });
        fs.copyFileSync(path.join(REPO, 'assets', 'manifest.json'), path.join(tmp, 'assets', 'manifest.json'));
        fs.mkdirSync(path.join(tmp, 'shared', 'tools'), { recursive: true });
        fs.copyFileSync(path.join(REPO, 'shared', 'tools', 'inline.mjs'), path.join(tmp, 'shared', 'tools', 'inline.mjs'));
        fs.writeFileSync(path.join(tmp, 'index.html'), fs.readFileSync(path.join(REPO, 'index.html'), 'utf8') + '\n<!-- drift -->');

        const driftRes = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-build.mjs'), tmp], { encoding: 'utf8' });
        assert.notEqual(driftRes.status, 0, 'check-build.mjs exits nonzero when index.html drifts from src/');
        assert.match(driftRes.stderr, /out of sync/i, 'diagnostic explains index.html is out of sync');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }

      t.log(okRes.stdout.trim());
    },
  },
];
