// WF-7 Wave 10 Batch W10-B07 regression tests for W6-S5-05:
// Complementary stereo panning on SCENES.hollow daytime continuous beds widens Happy Hollow
// daytime ambience into the [0.05, 0.14] district stereo band matching the other 9 scenes,
// with 0 clipped samples and peak < 0.95 at full volume (1.0), quiet ambience RMS under music,
// and zero changes to the other 9 daytime ambience scenes.
import assert from 'node:assert/strict';
import { SCENES } from '../src/js/music.js';

function countWavClips(b64) {
  const buf = Buffer.from(b64, 'base64');
  const channels = buf.readUInt16LE(22);
  const dataLen = buf.readUInt32LE(40);
  const frames = Math.floor(dataLen / (2 * channels));
  let clipped = 0;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const s = buf.readInt16LE(44 + (i * channels + ch) * 2);
      if (Math.abs(s) >= 32767) clipped++;
    }
  }
  return clipped;
}

export const tests = [
  {
    name: 'W6-S5-05 [node] hollow_ambience_stereo_matches_district_band: SCENES.hollow daytime beds use complementary L/R panning while preserving nightHush',
    node: true,
    run(t) {
      const beds = SCENES.hollow.beds;
      assert.equal(beds.length, 3, 'SCENES.hollow keeps 2 daytime beds + nightHush');
      assert.ok(typeof beds[0].pan === 'number' && beds[0].pan < 0, `hollow bed 0 pans left (got ${beds[0].pan})`);
      assert.ok(typeof beds[1].pan === 'number' && beds[1].pan > 0, `hollow bed 1 pans right (got ${beds[1].pan})`);
      assert.equal(beds[0].pan, -beds[1].pan, `hollow daytime beds use complementary panning (${beds[0].pan} vs ${beds[1].pan})`);
      assert.equal(beds[2].param, 'night', 'hollow nightHush bed preserved');
      t.log(`SCENES.hollow pans: bed0=${beds[0].pan}, bed1=${beds[1].pan}, nightHush=${beds[2].pan}`);
    },
  },
  {
    name: 'W6-S5-05 hollow_ambience_stereo_matches_district_band: 30 s daytime hollow achieves stereo in [0.05, 0.14], peak < 0.95 & 0 clips at full volume, quiet RMS, and leaves non-hollow scenes unchanged',
    viewports: ['desktop'],
    async run(t) {
      const render = (name, secs, wav, vol, opts) =>
        t.page.evaluate(([n, s, w, v, o]) => window.__game.audioRender(n, s, w, v, o), [name, secs, wav, vol, opts]);

      const dayDef = await render('hollow', 30, true, 0.7, { night: 0 });
      const dayOmit = await render('hollow', 30, false, 0.7, {});
      const dayFull = await render('hollow', 30, true, 1.0, { night: 0 });
      const clipsDef = countWavClips(dayDef.wav);
      const clipsFull = countWavClips(dayFull.wav);

      t.log(`hollow day(0.7): stereo=${dayDef.stereo}, peak=${dayDef.peak} (${dayDef.peakDb} dB), rms=${dayDef.rms} (${dayDef.rmsDb} dB), silence=${dayDef.longestSilence}s, clips=${clipsDef}`);
      t.log(`hollow day(1.0): stereo=${dayFull.stereo}, peak=${dayFull.peak} (${dayFull.peakDb} dB), rms=${dayFull.rms} (${dayFull.rmsDb} dB), clips=${clipsFull}`);

      t.expect(dayDef.stereo >= 0.05 && dayDef.stereo <= 0.14, `hollow daytime stereo ${dayDef.stereo} within [0.05, 0.14]`);
      t.equal(dayOmit.stereo, dayDef.stereo, 'hollow default daytime stereo matches explicit night=0');
      t.expect(dayDef.peak < 0.07, `hollow default peak ${dayDef.peak} < 0.07`);
      t.expect(dayDef.rmsDb >= -52 && dayDef.rmsDb <= -38, `hollow default rmsDb ${dayDef.rmsDb} within [-52, -38] dBFS`);
      t.equal(dayDef.longestSilence, 0, 'hollow has 0 s silence');
      t.equal(clipsDef, 0, 'hollow default volume has 0 clipped samples');
      t.expect(dayFull.peak < 0.95 && clipsFull === 0, `hollow full volume peak ${dayFull.peak} < 0.95 with 0 clips (clips=${clipsFull})`);

      // Verify non-hollow daytime scenes retain exact baseline stereo & peakDb.
      const BASE_OTHER = {
        valley:     { peakDb: -30.7, rmsDb: -45.6, stereo: 0.073 },
        row:        { peakDb: -30.7, rmsDb: -45.6, stereo: 0.075 },
        bridge:     { peakDb: -29.9, rmsDb: -43.6, stereo: 0.059 },
        central:    { peakDb: -32.7, rmsDb: -46.1, stereo: 0.081 },
        oaklawn:    { peakDb: -30.6, rmsDb: -44.1, stereo: 0.072 },
        lakes:      { peakDb: -31.1, rmsDb: -46.5, stereo: 0.09 },
        ballfields: { peakDb: -33.0, rmsDb: -48.3, stereo: 0.113 },
        park:       { peakDb: -32.0, rmsDb: -47.6, stereo: 0.089 },
        mountain:   { peakDb: -31.5, rmsDb: -46.9, stereo: 0.056 },
      };
      for (const [scene, exp] of Object.entries(BASE_OTHER)) {
        const r = await render(scene, 30, false, 0.7, {});
        t.equal(r.peakDb, exp.peakDb, `${scene}: daytime peakDb unchanged (${r.peakDb} vs ${exp.peakDb})`);
        t.equal(r.rmsDb, exp.rmsDb, `${scene}: daytime rmsDb unchanged (${r.rmsDb} vs ${exp.rmsDb})`);
        t.equal(r.stereo, exp.stereo, `${scene}: daytime stereo unchanged (${r.stereo} vs ${exp.stereo})`);
      }
    },
  },
];
