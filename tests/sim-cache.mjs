// Shared per-run (in-process) simulation memoization helper (W6-S6-02).
// Memoizes deterministic default-seed econ-sim.mjs and lead-sim.mjs rows inside the current
// Node process (zero on-disk files, so stale caches across runs or parallel worktrees are impossible)
// while executing any custom ECON/MAX_ROUNDS/PACE/ALL_IN/SIM_CHECK override directly.
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SIM_ENV_KEYS = ['ECON', 'MAX_ROUNDS', 'PACE', 'ALL_IN', 'SIM_CHECK'];
const ALL_ECON_ROWS = Array.from({ length: 20 }, (_, i) => String(i));
const DEFAULT_TIMEOUT = 300000;
const WORKER_LIMIT = Math.max(1, Math.min(4, os.cpus().length || 1));

const rowCache = new Map();
const pendingRows = new Map();
let tripRoundsCache = null;
let tripRoundsPending = null;
const stats = { rowSpawns: 0, rowHits: 0, directSpawns: 0, tripCellSpawns: 0, tripCacheHits: 0 };

function normalizeScript(script) {
  return path.basename(String(script));
}

export function hasCustomSimEnv(envOverride = {}) {
  for (const k of Object.keys(envOverride || {})) {
    if (envOverride[k] !== undefined) return true;
  }
  for (const k of SIM_ENV_KEYS) {
    if (process.env[k] !== undefined && process.env[k] !== '') return true;
  }
  return false;
}

export function buildSimCacheKey(script, args = [], envOverride = {}) {
  const name = normalizeScript(script);
  const normArgs = (args || []).map(String);
  const envMap = {};
  for (const k of SIM_ENV_KEYS) {
    if (process.env[k] !== undefined && process.env[k] !== '') envMap[k] = String(process.env[k]);
  }
  for (const k of Object.keys(envOverride || {})) {
    if (envOverride[k] !== undefined) envMap[k] = String(envOverride[k]);
  }
  const sortedEnv = Object.keys(envMap).sort().map((k) => [k, envMap[k]]);
  return `${name}|${normArgs.join(' ')}|${JSON.stringify(sortedEnv)}`;
}

function parseSimSpec(script, args = []) {
  const name = normalizeScript(script);
  const normArgs = (args || []).map(String);
  const check = normArgs.includes('--check');
  const pos = normArgs.filter((a) => !a.startsWith('--'));
  if (name === 'econ-sim.mjs') {
    const n = +(pos[0] || 300);
    const rowKeys = (pos[1] ? pos[1].split(',') : ALL_ECON_ROWS).map((x) => String(Number(x)));
    return { name, n, rowKeys, check };
  }
  if (name === 'lead-sim.mjs') {
    const n = +(pos[0] || 300);
    const want = pos[1] || 'both';
    const rowKeys = want === 'both' ? ['2p', '4p'] : [want];
    return { name, n, rowKeys, check };
  }
  return null;
}

function parseRows(stdout) {
  const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
  const rows = [];
  for (const l of lines) {
    try { rows.push(JSON.parse(l)); } catch { return null; }
  }
  return rows;
}

function spawnNodeAsync(argv, { env = {}, timeout = DEFAULT_TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, argv, {
      cwd: REPO,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let killed = false;
    const timer = timeout > 0 ? setTimeout(() => { killed = true; child.kill(); }, timeout) : null;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (err) => { if (timer) clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ status: killed ? 1 : (code ?? 1), stdout, stderr });
    });
  });
}

async function runPool(items, limit, worker) {
  const out = new Array(items.length);
  let next = 0;
  const runOne = async () => {
    while (next < items.length) {
      const idx = next++;
      out[idx] = await worker(items[idx], idx);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runOne));
  return out;
}

function rowEntryFromResult(r) {
  const lines = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  if (lines.length !== 1) return null;
  let parsed;
  try { parsed = JSON.parse(lines[0]); } catch { return null; }
  if (!parsed || typeof parsed !== 'object') return null;
  return {
    stdoutLine: lines[0],
    checkStderr: String(r.stderr || '').trim(),
    checkStatus: r.status,
    stalled: parsed.stalled || 0,
  };
}

function assembleFromEntries(entries, check, cacheKey) {
  const rows = entries.map((e) => JSON.parse(e.stdoutLine));
  const stdout = entries.map((e) => e.stdoutLine).join('\n') + '\n';
  const stderrLines = check
    ? entries.map((e) => e.checkStderr).filter(Boolean)
    : entries.filter((e) => e.stalled > 0).map((e) => e.checkStderr).filter(Boolean);
  const stderr = stderrLines.length ? stderrLines.join('\n') + '\n' : '';
  const status = check
    ? (entries.some((e) => e.checkStatus !== 0) ? 1 : 0)
    : (entries.some((e) => e.stalled > 0) ? 1 : 0);
  return { status, stdout, stderr, rows, cacheKey };
}

async function fetchRowAsync(name, n, rowKey, timeout) {
  const rk = `${name}|${n}|${rowKey}`;
  if (rowCache.has(rk)) {
    stats.rowHits++;
    return { ok: true, entry: rowCache.get(rk) };
  }
  if (pendingRows.has(rk)) {
    stats.rowHits++;
    return pendingRows.get(rk);
  }
  stats.rowSpawns++;
  const promise = spawnNodeAsync([`tools/${name}`, String(n), rowKey, '--check'], { timeout }).then((r) => {
    pendingRows.delete(rk);
    const entry = rowEntryFromResult(r);
    if (!entry) return { ok: false, raw: r };
    rowCache.set(rk, entry);
    return { ok: true, entry };
  }, (err) => {
    pendingRows.delete(rk);
    throw err;
  });
  pendingRows.set(rk, promise);
  return promise;
}

function fetchRowSync(name, n, rowKey, timeout) {
  const rk = `${name}|${n}|${rowKey}`;
  if (rowCache.has(rk)) {
    stats.rowHits++;
    return { ok: true, entry: rowCache.get(rk) };
  }
  stats.rowSpawns++;
  const r = spawnSync(process.execPath, [`tools/${name}`, String(n), rowKey, '--check'], {
    cwd: REPO,
    encoding: 'utf8',
    timeout,
  });
  const entry = rowEntryFromResult(r);
  if (!entry) return { ok: false, raw: r };
  rowCache.set(rk, entry);
  return { ok: true, entry };
}

export async function runSimAsync(script, args = [], opts = {}) {
  const timeout = opts.timeout ?? DEFAULT_TIMEOUT;
  const env = opts.env || {};
  const cacheKey = buildSimCacheKey(script, args, env);
  const name = normalizeScript(script);
  const spec = hasCustomSimEnv(env) ? null : parseSimSpec(name, args);
  if (!spec) {
    stats.directSpawns++;
    const r = await spawnNodeAsync([`tools/${name}`, ...(args || []).map(String)], { env, timeout });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, rows: parseRows(r.stdout) || [], cacheKey };
  }
  const results = await runPool(spec.rowKeys, WORKER_LIMIT, (rowKey) => fetchRowAsync(spec.name, spec.n, rowKey, timeout));
  const broken = results.find((x) => !x.ok);
  if (broken) return { status: broken.raw.status || 1, stdout: broken.raw.stdout, stderr: broken.raw.stderr, rows: [], cacheKey };
  return assembleFromEntries(results.map((x) => x.entry), spec.check, cacheKey);
}

export async function runSimRowsAsync(script, args = [], opts = {}) {
  const r = await runSimAsync(script, args, opts);
  if (r.status !== 0) throw new Error(`${normalizeScript(script)} failed (exit ${r.status}): ${String(r.stderr || '').slice(0, 800)}`);
  return r.rows;
}

export function runSimSync(script, args = [], opts = {}) {
  const timeout = opts.timeout ?? DEFAULT_TIMEOUT;
  const env = opts.env || {};
  const cacheKey = buildSimCacheKey(script, args, env);
  const name = normalizeScript(script);
  const spec = hasCustomSimEnv(env) ? null : parseSimSpec(name, args);
  if (!spec) {
    stats.directSpawns++;
    const r = spawnSync(process.execPath, [`tools/${name}`, ...(args || []).map(String)], {
      cwd: REPO,
      encoding: 'utf8',
      timeout,
      env: { ...process.env, ...env },
    });
    return { status: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '', rows: parseRows(r.stdout) || [], cacheKey };
  }
  const results = spec.rowKeys.map((rowKey) => fetchRowSync(spec.name, spec.n, rowKey, timeout));
  const broken = results.find((x) => !x.ok);
  if (broken) return { status: broken.raw.status || 1, stdout: broken.raw.stdout || '', stderr: broken.raw.stderr || '', rows: [], cacheKey };
  return assembleFromEntries(results.map((x) => x.entry), spec.check, cacheKey);
}

export function runSimRowsSync(script, args = [], opts = {}) {
  const r = runSimSync(script, args, opts);
  if (r.status !== 0) throw new Error(`${normalizeScript(script)} failed (exit ${r.status}): ${String(r.stderr || '').slice(0, 800)}`);
  return r.rows;
}

// Parallelized, per-run cached 12-cell x 100-game TRIP_ROUNDS calibration sweep (w7-b02-trip-rounds).
// Executes the exact same 1,200 seeded games (seeds 1000..1099 per cell) across independent workers.
export async function runTripRoundsAsync() {
  if (tripRoundsCache && !hasCustomSimEnv()) {
    stats.tripCacheHits++;
    return structuredClone(tripRoundsCache);
  }
  if (tripRoundsPending && !hasCustomSimEnv()) {
    stats.tripCacheHits++;
    return structuredClone(await tripRoundsPending);
  }
  const specs = [];
  for (const target of [4, 6, 8]) {
    for (const nSeats of [1, 2, 4, 6]) specs.push({ target, nSeats });
  }
  const runCell = async ({ target, nSeats }) => {
    stats.tripCellSpawns++;
    const code = `
      import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
      globalThis.window = {};
      for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
        globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
      }
      let now = 0, q = [], seq = 0;
      globalThis.setTimeout = (fn, ms) => { const id = ++seq; q.push({ id, t: now + ms, fn }); return id; };
      globalThis.clearTimeout = (id) => { q = q.filter((x) => x.id !== id); };
      const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);
      const Game = await imp('game.js');
      const { makeRng } = await imp('util.js');
      const { G, TRIP_ROUNDS, tripMinutes } = Game;
      function runGame(nSeats, target, seed) {
        q = []; now = 0;
        G.rng = makeRng(seed);
        G.state = { settings: { aiSpeed: 'fast', timer: 0, passScreen: false }, asked: [], scene: 'game', mode: 'trail', question: null };
        G.hooks.announce = () => {};
        G.hooks.moveToken = (p, pth, cb) => { cb(); };
        G.hooks.scene = () => {}; G.hooks.effect = () => {}; G.hooks.save = () => {}; G.hooks.update = () => {};
        Game.newTrail({ players: Array.from({ length: nSeats }, () => ({ kind: 'ai', level: 'medium' })), target });
        let guard = 0;
        while (G.state.trail.phase !== 'over' && guard++ < 2e6) {
          q.sort((a, b) => a.t - b.t || a.id - b.id);
          const next = q.shift(); if (!next) break; now = next.t;
          next.fn();
          if (G.state.trail.round > 400) break;
        }
        return { over: G.state.trail.phase === 'over', rounds: G.state.trail.round };
      }
      const rounds = []; let stalled = 0;
      for (let i = 0; i < 100; i++) {
        const res = runGame(${nSeats}, ${target}, 1000 + i);
        if (!res.over) stalled++; else rounds.push(res.rounds);
      }
      rounds.sort((a, b) => a - b);
      const median = rounds[Math.floor(rounds.length / 2)];
      const tableVal = TRIP_ROUNDS[${target}][${nSeats - 1}];
      const cell = { target: ${target}, nSeats: ${nSeats}, tableVal, median, diff: tableVal - median, pct: +((Math.abs(tableVal - median) / median) * 100).toFixed(2), stalled };
      const extra = (${target} === 4 && ${nSeats} === 1) ? {
        TRIP_ROUNDS,
        default2: [4, 6, 8].map((t) => tripMinutes([{ kind: 'human' }, { kind: 'ai', level: 'medium' }], t, 'brisk')),
        easy2: tripMinutes([{ kind: 'human' }, { kind: 'ai', level: 'easy' }], 6, 'brisk'),
        hard2: tripMinutes([{ kind: 'human' }, { kind: 'ai', level: 'hard' }], 6, 'brisk'),
      } : null;
      console.log(JSON.stringify({ cell, extra }));
    `;
    const r = await spawnNodeAsync(['--input-type=module', '-e', code]);
    if (r.status !== 0) throw new Error(`trip-rounds (${target}, ${nSeats}) failed: ${r.stderr.slice(0, 800)}`);
    return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
  };
  const promise = runPool(specs, WORKER_LIMIT, runCell).then((parts) => {
    const meta = parts.find((p) => p.extra).extra;
    const out = { ...meta, cells: parts.map((p) => p.cell) };
    if (!hasCustomSimEnv()) tripRoundsCache = out;
    tripRoundsPending = null;
    return out;
  }, (err) => {
    tripRoundsPending = null;
    throw err;
  });
  if (!hasCustomSimEnv()) tripRoundsPending = promise;
  return structuredClone(await promise);
}

export function clearSimCache() {
  rowCache.clear();
  pendingRows.clear();
  tripRoundsCache = null;
  tripRoundsPending = null;
  stats.rowSpawns = 0;
  stats.rowHits = 0;
  stats.directSpawns = 0;
  stats.tripCellSpawns = 0;
  stats.tripCacheHits = 0;
}

export function getSimCacheStats() {
  return { ...stats, cachedRows: rowCache.size, workers: WORKER_LIMIT };
}
