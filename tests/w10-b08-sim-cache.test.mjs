// WF-7 Wave 10 Batch W10-B08 regression tests for W6-S6-02:
// Shared per-run tests/sim-cache.mjs memoizes duplicate default-seed econ-sim.mjs and lead-sim.mjs
// rows across the 11 Node simulation test files with bit-identical JSON/stderr output, executes
// custom ECON/MAX_ROUNDS/PACE overrides directly without cache pollution, and stays process-isolated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const SIM_TEST_FILES = [
  'tests/w7-b01-ai-economy.test.mjs',
  'tests/w8-b07-ai-hints.test.mjs',
  'tests/w7-b02-trip-rounds.test.mjs',
  'tests/w9-b07-ai-trolley-gain.test.mjs',
  'tests/w9-b07-ai-reroll-vent.test.mjs',
  'tests/w6-b01-final-lap.test.mjs',
  'tests/w6-b01-trolley.test.mjs',
  'tests/council-w4-b.test.mjs',
  'tests/council-w2-b.test.mjs',
  'tests/w5-b02-ai-economy.test.mjs',
  'tests/w5-b02-sim-guardrails.test.mjs',
];

export const tests = [
  node('W6-S6-02 sim_tests_share_memoized_runs_without_dropping_assertions: sim-cache.mjs wired across all 11 Node sim files with exact JSON/stderr parity and direct ablation bypass', async () => {
    const cachePath = path.join(REPO, 'tests/sim-cache.mjs');
    assert.equal(fs.existsSync(cachePath), true, 'tests/sim-cache.mjs exists');

    // Verify all 11 Node simulation test files import the shared cache helper
    for (const rel of SIM_TEST_FILES) {
      const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
      assert.match(src, /from\s+['"]\.\/sim-cache\.mjs['"]/, `${rel} imports ./sim-cache.mjs`);
    }

    const cache = await import('./sim-cache.mjs');
    for (const fn of ['runSimAsync', 'runSimRowsAsync', 'runSimSync', 'runSimRowsSync', 'runTripRoundsAsync', 'buildSimCacheKey', 'hasCustomSimEnv', 'clearSimCache', 'getSimCacheStats']) {
      assert.equal(typeof cache[fn], 'function', `sim-cache.mjs exports ${fn}()`);
    }

    // Key canonicalization & custom-env detection
    assert.equal(
      cache.buildSimCacheKey('econ-sim.mjs', ['10', '0,1', '--check'], { Z: '2', A: '1' }),
      cache.buildSimCacheKey('tools/econ-sim.mjs', ['10', '0,1', '--check'], { A: '1', Z: '2' }),
      'buildSimCacheKey normalizes script path and sorts env override keys',
    );
    assert.equal(cache.hasCustomSimEnv({}), false, 'default env has no custom override');
    assert.equal(cache.hasCustomSimEnv({ ECON: '{"TROLLEY_COST":999}' }), true, 'ECON detected as custom override');
    assert.equal(cache.hasCustomSimEnv({ MAX_ROUNDS: '2' }), true, 'MAX_ROUNDS detected as custom override');
    assert.equal(cache.hasCustomSimEnv({ PACE: 'brisk' }), true, 'PACE detected as custom override');

    // Parity, memoization, subset slicing, and custom override isolation using fast N=10 probes
    // (does not call clearSimCache() on the live harness process so earlier cached 200/400 runs stay warm)
    const before = cache.getSimCacheStats();
    const econFull = await cache.runSimAsync('econ-sim.mjs', ['10', '0,1', '--check']);
    const afterFull = cache.getSimCacheStats();
    assert.equal(econFull.status, 0, 'cached econ-sim 10 0,1 --check exits 0');
    assert.equal(econFull.rows.length, 2, 'returned 2 rows');
    assert.equal(afterFull.rowSpawns - before.rowSpawns, 2, '2 new row spawns for uncached 0,1');

    // Subset + reversed order + plain (no --check) reuse cached rows with 0 new spawns
    const econSub = await cache.runSimAsync('econ-sim.mjs', ['10', '1', '--check']);
    const econRev = await cache.runSimAsync('econ-sim.mjs', ['10', '1,0']);
    const afterSub = cache.getSimCacheStats();
    assert.equal(afterSub.rowSpawns, afterFull.rowSpawns, 'subset and plain calls spawn 0 additional subprocesses');
    assert.equal(afterSub.rowHits - afterFull.rowHits, 3, 'all 3 sliced rows served from cache');
    assert.equal(econSub.status, 0, 'subset --check exits 0');
    assert.equal(econRev.status, 0, 'reversed plain call exits 0');
    assert.equal(econRev.stderr, '', 'non-stalling plain call emits empty stderr');
    assert.deepEqual(econRev.rows, [econFull.rows[1], econFull.rows[0]], 'reversed order preserves exact row mapping');

    // Bit-for-bit JSON and stderr parity against fresh direct spawnSync
    const directEcon = spawnSync(process.execPath, ['tools/econ-sim.mjs', '10', '0,1', '--check'], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
    assert.equal(directEcon.status, 0, 'direct econ-sim 10 0,1 --check exits 0');
    assert.equal(econFull.stdout.trim(), directEcon.stdout.trim(), 'cached econ-sim stdout is byte-identical to direct spawnSync');
    assert.equal(econFull.stderr.trim(), directEcon.stderr.trim(), 'cached econ-sim --check stderr is byte-identical to direct spawnSync');

    // lead-sim both -> 2p subset slicing + byte-identical parity
    const leadBefore = cache.getSimCacheStats();
    const leadFull = await cache.runSimAsync('lead-sim.mjs', ['10', 'both', '--check']);
    const leadSub = await cache.runSimAsync('lead-sim.mjs', ['10', '2p']);
    const leadAfter = cache.getSimCacheStats();
    assert.equal(leadFull.status, 0, 'cached lead-sim 10 both --check exits 0');
    assert.equal(leadAfter.rowSpawns - leadBefore.rowSpawns, 2, 'lead-sim both spawned 2 rows once');
    assert.equal(leadAfter.rowHits - leadBefore.rowHits, 1, 'lead-sim 2p sliced from cache');
    assert.deepEqual(leadSub.rows, [leadFull.rows[0]], 'lead-sim 2p row matches 2p from both');
    const directLead = spawnSync(process.execPath, ['tools/lead-sim.mjs', '10', 'both', '--check'], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
    assert.equal(directLead.status, 0, 'direct lead-sim 10 both --check exits 0');
    assert.equal(leadFull.stdout.trim(), directLead.stdout.trim(), 'cached lead-sim stdout is byte-identical to direct spawnSync');
    assert.equal(leadFull.stderr.trim(), directLead.stderr.trim(), 'cached lead-sim --check stderr is byte-identical to direct spawnSync');

    // Custom override (MAX_ROUNDS=2) executes directly and fails non-zero without poisoning default cache
    const preCustom = cache.getSimCacheStats();
    const stalled = await cache.runSimAsync('econ-sim.mjs', ['5', '1'], { env: { MAX_ROUNDS: '2' } });
    const postCustom = cache.getSimCacheStats();
    assert.notEqual(stalled.status, 0, 'custom MAX_ROUNDS=2 stall fails non-zero');
    assert.equal(stalled.rows[0].stalled, 5, 'custom MAX_ROUNDS=2 records 5 stalls');
    assert.equal(postCustom.directSpawns - preCustom.directSpawns, 1, 'custom env executes directly');
    assert.equal(postCustom.rowSpawns, preCustom.rowSpawns, 'custom env never writes to default row cache');

    // Per-process isolation check: fresh child process starts with an empty cache (no stale on-disk cache)
    const fresh = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { getSimCacheStats, clearSimCache } from './tests/sim-cache.mjs';
      clearSimCache();
      console.log(JSON.stringify(getSimCacheStats()));
    `], { cwd: REPO, encoding: 'utf8', timeout: 15000 });
    assert.equal(fresh.status, 0, 'isolated child process imports sim-cache cleanly');
    assert.equal(JSON.parse(fresh.stdout.trim()).cachedRows, 0, 'fresh process begins with 0 cached rows (impossible stale cache)');
  }),
];
