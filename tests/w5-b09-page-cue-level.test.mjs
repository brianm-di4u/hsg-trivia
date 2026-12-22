// WF-7 Wave 5 Batch W5-B09 regression tests for W6-S5-06:
// Routine page-turn rustle (cue:page) sits in the subtle stationery UI band (0.10-0.22 default peak),
// clearly audible above click yet strictly below reward cues (stamp, correct, achieve),
// with 6 distinct offline trials and zero clipping at full (1.0) volume.

const median = (arr) => {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export const tests = [
  {
    name: 'W6-S5-06 page_cue_sits_below_reward_cues: 6 offline trials of cue:page sit in [0.10, 0.22] at default volume, above click, below stamp/correct/achieve, with 0 clipping at full volume',
    viewports: ['desktop'],
    async run(t) {
      const page = t.page;
      const measure = async (cue, volume, n = 6) => {
        const peaks = [];
        for (let i = 0; i < n; i++) {
          const r = await page.evaluate(
            ({ c, v }) => window.__game.audioRender('cue:' + c, 2, false, v),
            { c: cue, v: volume },
          );
          peaks.push(Number(r.peak.toFixed(4)));
        }
        return {
          peaks,
          min: Math.min(...peaks),
          max: Math.max(...peaks),
          med: median(peaks),
          distinct: new Set(peaks).size,
        };
      };

      const defPage = await measure('page', 0.7, 6);
      const fullPage = await measure('page', 1.0, 6);
      const defClick = await measure('click', 0.7, 6);
      const defCorrect = await measure('correct', 0.7, 6);
      const defStamp = await measure('stamp', 0.7, 6);
      const defAchieve = await measure('achieve', 0.7, 6);

      t.log(`page default: min=${defPage.min} med=${defPage.med} max=${defPage.max} distinct=${defPage.distinct}`);
      t.log(`page full: min=${fullPage.min} med=${fullPage.med} max=${fullPage.max} distinct=${fullPage.distinct}`);
      t.log(`comparison medians @0.7: click=${defClick.med} page=${defPage.med} achieve=${defAchieve.med} correct=${defCorrect.med} stamp=${defStamp.med}`);

      t.equal(defPage.distinct, 6, 'cue:page produces 6 distinct deterministic trials at default volume');
      t.equal(fullPage.distinct, 6, 'cue:page produces 6 distinct deterministic trials at full volume');
      t.expect(defPage.min >= 0.10, `cue:page default min ${defPage.min} >= 0.10`);
      t.expect(defPage.max <= 0.22, `cue:page default max ${defPage.max} <= 0.22`);
      t.expect(defPage.med > defClick.med, `cue:page median ${defPage.med} stays audible above click ${defClick.med}`);
      t.expect(defPage.med < defStamp.med, `cue:page median ${defPage.med} sits below stamp ${defStamp.med}`);
      t.expect(defPage.med < defCorrect.med, `cue:page median ${defPage.med} sits below correct ${defCorrect.med}`);
      t.expect(defPage.med < defAchieve.med, `cue:page median ${defPage.med} sits below achieve ${defAchieve.med}`);
      t.expect(defPage.max < defStamp.min, `cue:page max ${defPage.max} never exceeds stamp min ${defStamp.min}`);
      t.expect(fullPage.max < 0.95, `cue:page full volume max ${fullPage.max} < 0.95 (0 clips)`);
    },
  },
];
