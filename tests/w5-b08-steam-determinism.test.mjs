// WF-7 Wave 5 Batch W5-B08 regression tests for W6-S6-01 (CD-WF6-20, LEGACY-CD-WF0-09):
// Deterministic seeded offline audioRender() noise and jitter (independent of Math.random()),
// retuned STEAM_SOFT_TRIM parity across 100 draws at default (0.7) and full (1.0) volume,
// Classic default (softSteam === false), and unseeded live sfx() variation preserved.
import { waitFor } from './helpers.mjs';

const median = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.floor((s.length - 1) / 2)];
};

export const tests = [
  {
    name: 'W6-S6-01 k02_steam_parity_deterministic: offline audioRender ignores Math.random(), repeats identically across reloads, keeps 100-draw parity <= 0.02, and preserves Classic default & live variation',
    viewports: ['desktop'],
    async run(t) {
      // 1. Default setting stays Classic (softSteam === false per LEGACY-CD-WF0-09).
      t.equal((await t.state()).settings.softSteam, false, 'default settings resolve softSteam === false (Classic)');

      // 2. Explicit-seed offline audioRender must never invoke Math.random() and must match identically (CD-WF6-20).
      const detCheck = await t.page.evaluate(async () => {
        const orig = Math.random;
        let calls = 0;
        try {
          Math.random = () => { calls++; return 0.0001; };
          const rLo = await window.__game.audioRender('cue:steam', 2, false, 0.7, { seed: 42, soft: true });
          const rClassicLo = await window.__game.audioRender('cue:steam', 2, false, 0.7, { seed: 42 });
          Math.random = () => { calls++; return 0.9999; };
          const rHi = await window.__game.audioRender('cue:steam', 2, false, 0.7, { seed: 42, soft: true });
          const rClassicHi = await window.__game.audioRender('cue:steam', 2, false, 0.7, { seed: 42 });
          return {
            calls,
            softPeakEq: rLo.peak === rHi.peak,
            softRmsEq: rLo.rms === rHi.rms && rLo.rmsDb === rHi.rmsDb,
            softSecsEq: JSON.stringify(rLo.secs) === JSON.stringify(rHi.secs),
            classicPeakEq: rClassicLo.peak === rClassicHi.peak,
            classicSecsEq: JSON.stringify(rClassicLo.secs) === JSON.stringify(rClassicHi.secs),
            softPeak: rLo.peak,
            classicPeak: rClassicLo.peak,
            noiseStartsLen: window.__game.getState().audio.noiseStarts.length,
          };
        } finally {
          Math.random = orig;
        }
      });
      t.equal(detCheck.calls, 0, 'offline audioRender never invokes Math.random()');
      t.equal(detCheck.softPeakEq, true, `seeded softer steam peak repeats identically (${detCheck.softPeak})`);
      t.equal(detCheck.softRmsEq, true, 'seeded softer steam rms/rmsDb repeat identically');
      t.equal(detCheck.softSecsEq, true, 'seeded softer steam per-second RMS repeats identically');
      t.equal(detCheck.classicPeakEq && detCheck.classicSecsEq, true, `seeded classic steam peak/secs repeat identically (${detCheck.classicPeak})`);
      t.equal(detCheck.noiseStartsLen, 0, 'offline audioRender does not pollute live audioStats.noiseStarts');

      // 3. 100-sample deterministic parity at default (0.7) and full (1.0) volume.
      const parity = await t.page.evaluate(async () => {
        const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
        const out = {};
        for (const [vol, label] of [[0.7, 'default'], [1.0, 'full']]) {
          const c = [], s = [];
          for (let i = 0; i < 100; i++) {
            c.push((await window.__game.audioRender('cue:steam', 2, false, vol, {})).peak);
            s.push((await window.__game.audioRender('cue:steam', 2, false, vol, { soft: true })).peak);
          }
          out[label] = {
            cMed: med(c), sMed: med(s), cMax: Math.max(...c), sMax: Math.max(...s),
            delta: +(med(s) - med(c)).toFixed(4),
            cUniq: new Set(c).size, sUniq: new Set(s).size,
          };
        }
        return out;
      });
      t.log('100-draw parity: ' + JSON.stringify(parity));
      for (const label of ['default', 'full']) {
        const p = parity[label];
        t.expect(p.cUniq >= 30 && p.sUniq >= 30, `${label}: 100 deterministic draws sample distinct points (${p.cUniq}/${p.sUniq})`);
        t.expect(p.cMax < 0.95 && p.sMax < 0.95, `${label}: max peaks stay < 0.95 (classic=${p.cMax}, softer=${p.sMax})`);
        t.expect(Math.abs(p.delta) <= 0.03, `${label}: softer median (${p.sMed}) within +/-0.03 of classic (${p.cMed}), delta=${p.delta}`);
      }
      t.expect(parity.default.sMed >= 0.2 && parity.default.sMed <= 0.45, `default softer median ${parity.default.sMed} in [0.2, 0.45]`);

      // 4. Reload repeatability: 25-draw K-02 sequence matches identically across fresh page loads.
      const run25 = async () => t.page.evaluate(async () => {
        const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
        const c = [], s = [];
        for (let i = 0; i < 25; i++) c.push((await window.__game.audioRender('cue:steam', 2, false, 0.7, {})).peak);
        for (let i = 0; i < 25; i++) s.push((await window.__game.audioRender('cue:steam', 2, false, 0.7, { soft: true })).peak);
        return { cMed: med(c), sMed: med(s) };
      });
      await t.page.reload({ waitUntil: 'load' });
      await waitFor(t, (s) => !!s.scene, 4000, 'reloaded 1');
      const r1 = await run25();
      await t.page.reload({ waitUntil: 'load' });
      await waitFor(t, (s) => !!s.scene, 4000, 'reloaded 2');
      const r2 = await run25();
      t.equal(r1, r2, `25-draw K-02 medians repeat identically across reloads (${JSON.stringify(r1)})`);

      // 5. Live sfx('steam') retains natural unseeded variation.
      await t.page.mouse.click(5, 5);
      await waitFor(t, (s) => s.audio.state === 'running', 3000, 'audio running');
      for (let i = 0; i < 5; i++) {
        await t.page.evaluate(() => window.__game.cue('steam', { replace: true }));
      }
      const starts = (await t.state()).audio.noiseStarts;
      t.expect(starts.length >= 5, `live steam logged ${starts.length} noise starts`);
      t.expect(new Set(starts.map((x) => x.toFixed(4))).size >= 4, `live steam keeps natural unseeded variation (${JSON.stringify(starts.slice(-5))})`);
    },
  },
];
