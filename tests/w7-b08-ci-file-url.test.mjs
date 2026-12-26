// WF-7 Wave 7 Batch W7-B08 regression test for W6-S6-02:
// Verifies .github/workflows/test.yml invokes `npm run check:file-url` as a blocking CI step alongside `npm test`,
// and verifies tools/check-file-url.mjs validates all 37/37 manifest WebPs (including Night/Dusk, hi-DPI board-day/night,
// and all 6 pawn-* assets) over file:// with 0 errors and 0 external requests, failing nonzero if a Night/hi-DPI WebP is missing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseWorkflowSteps(yml) {
  const steps = [];
  const lines = yml.split(/\r?\n/);
  let cur = null;
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, '');
    const mStep = line.match(/^\s{6}-\s+(name|run|uses):\s*(.*)$/);
    if (mStep) {
      if (cur) steps.push(cur);
      cur = { [mStep[1]]: mStep[2].trim(), continueOnError: false, cond: null };
      continue;
    }
    if (!cur) continue;
    const mField = line.match(/^\s{8}(name|run|if|continue-on-error):\s*(.*)$/);
    if (mField) {
      const [, k, v] = mField;
      if (k === 'continue-on-error') cur.continueOnError = v.trim() === 'true';
      else if (k === 'if') cur.cond = v.trim();
      else cur[k] = v.trim();
    }
  }
  if (cur) steps.push(cur);
  return steps;
}

export const tests = [
  {
    name: 'W6-S6-02 [node]: CI workflow blocks on npm run check:file-url alongside npm test and manifest has all 37 WebPs',
    node: true,
    run() {
      const ymlPath = path.join(REPO, '.github', 'workflows', 'test.yml');
      const yml = fs.readFileSync(ymlPath, 'utf8');
      const steps = parseWorkflowSteps(yml);

      const testStep = steps.find((s) => typeof s.run === 'string' && /\bnpm test\b/.test(s.run));
      assert.ok(testStep, '.github/workflows/test.yml contains an npm test step');
      assert.equal(testStep.continueOnError, false, 'npm test step is blocking');

      const fileUrlStep = steps.find((s) => typeof s.run === 'string' && /\bnpm run check:file-url\b/.test(s.run));
      assert.ok(fileUrlStep, '.github/workflows/test.yml contains an explicit npm run check:file-url step');
      assert.equal(fileUrlStep.continueOnError, false, 'npm run check:file-url step is blocking (no continue-on-error)');
      assert.equal(fileUrlStep.cond, null, 'npm run check:file-url step runs unconditionally (no if: filter)');

      // Confirm npm test already retains build:check (w5-b12) and sim guardrails (w5-b02).
      assert.ok(fs.existsSync(path.join(REPO, 'tests', 'w5-b12-pipeline-hygiene.test.mjs')), 'w5-b12 build:check test present');
      assert.ok(fs.existsSync(path.join(REPO, 'tests', 'w5-b02-sim-guardrails.test.mjs')), 'w5-b02 sim guardrail test present');

      // Confirm manifest lists all 37 WebP assets including Day/Night lo+hi boards and all 6 pawns.
      const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'assets', 'manifest.json'), 'utf8'));
      const keys = Object.keys(manifest);
      assert.equal(keys.length, 37, `expected 37 manifest WebPs, got ${keys.length}`);
      for (const req of ['board-day', 'board-day-lo', 'board-night', 'board-night-lo',
        'pawn-circle', 'pawn-square', 'pawn-triangle', 'pawn-diamond', 'pawn-star', 'pawn-hexagon']) {
        assert.ok(keys.includes(req), `manifest includes ${req}`);
      }
    },
  },
  {
    name: 'W6-S6-02 [node]: tools/check-file-url.mjs verifies all 37/37 manifest WebPs over file:// and rejects a missing Night/hi-DPI WebP',
    node: true,
    run(t) {
      const script = path.join(REPO, 'tools', 'check-file-url.mjs');
      const okRes = spawnSync(process.execPath, [script, REPO], { encoding: 'utf8', timeout: 60000 });
      assert.equal(okRes.status, 0, `check-file-url.mjs exited ${okRes.status}:\n${okRes.stdout}\n${okRes.stderr}`);
      assert.match(okRes.stdout, /37\/37 manifest WebPs verified/, `expected 37/37 manifest verification summary, got:\n${okRes.stdout}`);
      assert.match(okRes.stdout, /0 failed · 0 errors · 0 external requests/, `expected zero errors/external requests, got:\n${okRes.stdout}`);
      t.log(okRes.stdout.trim());

      // Negative break-guard: remove board-night.webp in an isolated temp copy and verify check-file-url.mjs exits nonzero.
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hsg-file-url-neg-'));
      try {
        fs.copyFileSync(path.join(REPO, 'index.html'), path.join(tmp, 'index.html'));
        fs.cpSync(path.join(REPO, 'assets'), path.join(tmp, 'assets'), { recursive: true });
        fs.unlinkSync(path.join(tmp, 'assets', 'board-night.webp'));

        const badRes = spawnSync(process.execPath, [script, tmp], { encoding: 'utf8', timeout: 60000 });
        assert.notEqual(badRes.status, 0, 'check-file-url.mjs must exit nonzero when board-night.webp is missing');
        assert.match((badRes.stdout + '\n' + badRes.stderr), /board-night/, 'failure output names missing board-night asset');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  },
];
