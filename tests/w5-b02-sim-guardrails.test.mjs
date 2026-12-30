// WF-7 Wave 5 Batch W5-B02 regression tests for W6-S6-07:
// tools/econ-sim.mjs and tools/lead-sim.mjs record stalled-game counts, fail non-zero on stalls or
// breached --check guardrails (identifying the breached metric), print explicit pass/warn statuses on
// healthy runs, stay enabled in npm run sim, and keep 1-JSON-per-row stdout compatibility.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runSimAsync } from './sim-cache.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });

const runNode = (args, env = {}) => runSimAsync(args[0], args.slice(1), { env });

const parseRows = (stdout) => stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

export const tests = [
  node('W6-S6-07 sim_scripts_assert_completion_and_bounds: normal run passes with stalled===0 and explicit pass/warn guardrail statuses; broken overrides and stalls fail non-zero', async () => {
    // 1. Verify package.json enables --check by default in npm run sim
    const pkg = JSON.parse(fs.readFileSync(REPO + 'package.json', 'utf8'));
    assert.ok(pkg.scripts?.sim?.includes('econ-sim.mjs') && pkg.scripts.sim.includes('--check'), 'npm run sim invokes econ-sim.mjs --check');
    assert.ok(pkg.scripts?.sim?.includes('lead-sim.mjs') && pkg.scripts.sim.split('&&')[1]?.includes('--check'), 'npm run sim invokes lead-sim.mjs --check');

    // Run independent default-cached checks and direct custom ablation/stall probes concurrently
    const [okEcon, okLead, badTrolley, badSnowball, ablationLead, stallEcon, stallLead] = await Promise.all([
      runNode(['tools/econ-sim.mjs', '80', '1,6,8', '--check']),
      runNode(['tools/lead-sim.mjs', '100', '2p', '--check']),
      runNode(['tools/econ-sim.mjs', '60', '1', '--check'], { ECON: JSON.stringify({ TROLLEY_COST: 999 }) }),
      runNode(['tools/lead-sim.mjs', '100', '2p', '--check'], { ECON: JSON.stringify({ FINAL_LAP_EXPRESS: 0 }) }),
      runNode(['tools/lead-sim.mjs', '100', '2p'], { ECON: JSON.stringify({ FINAL_LAP_EXPRESS: 0 }) }),
      runNode(['tools/econ-sim.mjs', '5', '1'], { MAX_ROUNDS: '2' }),
      runNode(['tools/lead-sim.mjs', '5', '2p'], { MAX_ROUNDS: '2' }),
    ]);

    // 2. Normal econ-sim --check (rows 1,6,8 at 80 games) passes exit 0 with stalled===0 and explicit pass/warn statuses
    assert.equal(okEcon.status, 0, 'normal econ-sim --check exits 0: ' + okEcon.stderr.slice(0, 400));
    const econRows = parseRows(okEcon.stdout);
    assert.equal(econRows.length, 3, 'econ-sim emits 1 JSON row per requested row');
    for (const row of econRows) {
      assert.equal(row.stalled, 0, `${row.label} stalled === 0`);
      assert.equal(row.games, 80, `${row.label} completed all 80 games`);
      assert.ok(row.guardrails && ['pass', 'warn'].includes(row.guardrails.status), `${row.label} guardrail status is pass or warn`);
      assert.equal(row.guardrails.fail, 0, `${row.label} has 0 guardrail failures`);
    }
    assert.match(okEcon.stderr, /\[(PASS|WARN)\]/, 'econ-sim --check prints explicit PASS/WARN guardrail statuses');

    // 3. Normal lead-sim --check passes exit 0 with stalled===0 and explicit pass/warn status
    assert.equal(okLead.status, 0, 'normal lead-sim --check exits 0: ' + okLead.stderr.slice(0, 400));
    const leadRows = parseRows(okLead.stdout);
    assert.equal(leadRows.length, 1, 'lead-sim emits 1 JSON row for 2p');
    assert.equal(leadRows[0].stalled, 0, 'lead-sim stalled === 0');
    assert.ok(['pass', 'warn'].includes(leadRows[0].guardrails.status), 'lead-sim guardrail status is pass or warn');
    assert.match(okLead.stderr, /\[(PASS|WARN)\]/, 'lead-sim --check prints explicit PASS/WARN guardrail status');

    // 4. Deliberately broken ECON='{"TROLLEY_COST":999}' fails non-zero identifying breached metric 'trolley'
    assert.notEqual(badTrolley.status, 0, 'TROLLEY_COST=999 fails non-zero under --check');
    assert.match(badTrolley.stderr, /\[FAIL\].*trolley=0/, 'stderr identifies breached trolley metric');
    const badTrolleyRows = parseRows(badTrolley.stdout);
    assert.equal(badTrolleyRows[0].guardrails.status, 'fail', 'JSON guardrail status reports fail');
    assert.ok(badTrolleyRows[0].guardrails.checks.some((c) => c.metric === 'trolley' && c.status === 'fail'), 'JSON checks flag trolley failure');

    // 5. Deliberately broken ECON='{"FINAL_LAP_EXPRESS":0}' fails non-zero in lead-sim --check identifying firstToCollectWins,
    //    while staying exit 0 without --check (preserving council-w3-c ablation runs)
    assert.notEqual(badSnowball.status, 0, 'FINAL_LAP_EXPRESS=0 fails non-zero under lead-sim --check');
    assert.match(badSnowball.stderr, /\[FAIL\].*firstToCollectWins/, 'stderr identifies breached firstToCollectWins metric');
    assert.equal(ablationLead.status, 0, 'without --check, non-stalling ablation run still exits 0');
    assert.equal(parseRows(ablationLead.stdout)[0].stalled, 0, 'ablation run still records stalled === 0');

    // 6. Stalled games fail non-zero in both scripts even without --check
    assert.notEqual(stallEcon.status, 0, 'econ-sim fails non-zero when games stall');
    assert.equal(parseRows(stallEcon.stdout)[0].stalled, 5, 'econ-sim records stalled === 5');
    assert.match(stallEcon.stderr, /\[FAIL\].*completion stalled=5\/5/, 'econ-sim stderr identifies completion stall');

    assert.notEqual(stallLead.status, 0, 'lead-sim fails non-zero when games stall');
    assert.equal(parseRows(stallLead.stdout)[0].stalled, 5, 'lead-sim records stalled === 5');
    assert.match(stallLead.stderr, /\[FAIL\].*completion stalled=5\/5/, 'lead-sim stderr identifies completion stall');
  }),
];
