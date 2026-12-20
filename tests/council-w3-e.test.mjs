// Council wave 3, batch E: sound (CL-01, S2-07, S3-24, S4-23, S5-06, S5-13, S5-16, S5-17, S3-19).
import { H1, H2, soloGame, landOn, waitFor, phase } from './helpers.mjs';

const render = (t, ...a) => t.page.evaluate((x) => window.__game.audioRender(...x), a);
const audio = (t) => t.page.evaluate(() => window.__game.audioState());
const unlock = async (t) => { await t.page.mouse.click(5, 5); await waitFor(t, (s) => s.audio.state === 'running', 3000, 'audio running'); };

// The pitch of a cue in a window (seconds), from a WAV render: zero crossings in the left channel.
const hz = (b64, from, to) => {
  const b = Buffer.from(b64, 'base64'), rate = b.readUInt32LE(24), at = (i) => b.readInt16LE(44 + i * 4);
  const a = Math.floor(from * rate), z = Math.floor(to * rate); let n = 0;
  for (let i = a + 1; i < z; i++) if ((at(i - 1) < 0) !== (at(i) < 0)) n++;
  return n / 2 / (to - from);
};
// How much of one frequency a WAV render holds in a window (seconds): a Goertzel sum over the left channel.
const power = (b64, f, from, to) => {
  const b = Buffer.from(b64, 'base64'), rate = b.readUInt32LE(24), w = (2 * Math.PI * f) / rate;
  let re = 0, im = 0;
  for (let i = Math.floor(from * rate); i < Math.floor(to * rate); i++) { const x = b.readInt16LE(44 + i * 4); re += x * Math.cos(w * i); im += x * Math.sin(w * i); }
  return re * re + im * im;
};
const wav = (t, name, seconds, o) => render(t, name, seconds, true, 0.7, o);

const ALL = ['Sports', 'Entertainment', 'Nature & Lakes', 'People', 'History', 'Places & Landmarks', 'Food & Culture', 'Legends & Oddities'];
// Records every call to navigator.vibrate (a phone's motor) in window.__vib.
const recordVibration = () => { window.__vib = []; navigator.vibrate = (p) => { window.__vib.push(p); return true; }; };
const vib = (t) => t.page.evaluate(() => window.__vib.slice());

export const tests = [
  // ---------------- CL-01 ----------------
  {
    name: 'CL-01 the busiest moment stays under 0.95 with the volume at its maximum',
    viewports: ['desktop'],
    async run(t) {
      // The render hook takes the Volume slider as its fourth argument; the other controls are on/off.
      const soft = [], loud = [];
      for (let i = 0; i < 5; i++) { soft.push((await render(t, 'cue:hop', 1.5, false)).peak); loud.push((await render(t, 'cue:hop', 1.5, false, 1)).peak); }
      const mid = (a) => a.slice().sort((x, y) => x - y)[2];
      t.expect(mid(loud) > mid(soft) * 1.25, `the volume argument is used (a hop peaks at ${mid(soft)} at the shipped volume, ${mid(loud)} at full)`);
      for (let i = 0; i < 5; i++) { const r = await render(t, 'busy', 9, false, 1); t.expect(r.peak < 0.95, `busy moment at full volume peaks at ${r.peak}`); }
      // and the win: the board piece, the Row bed and the win cue
      for (let i = 0; i < 3; i++) { const r = await render(t, 'mix', 9, false, 1); t.expect(r.peak < 0.95, `win moment at full volume peaks at ${r.peak}`); }
    },
  },
  {
    name: 'CL-01 the loudest cues stay under 0.95 at full volume over 20 repeats each',
    viewports: ['desktop'],
    async run(t) {
      for (const n of ['win', 'stamp', 'bell', 'correct', 'gauge']) {
        let worst = 0;
        for (let i = 0; i < 20; i++) worst = Math.max(worst, (await render(t, 'cue:' + n, 2.5, false, 1)).peak);
        t.log(`${n}: loudest of 20 at full volume ${worst}`);
        t.expect(worst < 0.95, `${n} at full volume peaks at ${worst}`);
      }
    },
  },
  // ---------------- S5-13 ----------------
  {
    name: 'S5-13 turning sound off silences a cue already sounding, and the volume glides',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t);
      const gains = async () => (await audio(t)).gains;
      let g = await waitFor2(t, async () => (await gains()).master > 0.3, 'master at the default volume');
      t.expect(Math.abs(g.master - 0.35) < 0.01 && Math.abs(g.sfx - 2.2) < 0.01, 'default master 0.35 and cue bus 2.2: ' + JSON.stringify(g));
      // a volume change does not jump: read straight after the change, in the same task
      const jump = await t.page.evaluate(() => { window.__game.setState({ settings: { volume: 0.2 } }); return window.__game.audioState().gains.master; });
      t.expect(jump > 0.3, 'the master gain has not jumped to its new value (' + jump + ')');
      g = await waitFor2(t, async () => Math.abs((await gains()).master - 0.1) < 0.005, 'master glides to 0.1');
      // Sound off: master and the cue bus go to nothing; the sting that was playing is silenced with them
      await t.game('setState', { settings: { sound: false } });
      g = await waitFor2(t, async () => { const x = await gains(); return x.master < 0.001 && x.sfx < 0.001; }, 'master and cue bus silent');
      await t.game('setState', { settings: { sound: true } });
      g = await waitFor2(t, async () => { const x = await gains(); return x.master > 0.09 && x.sfx > 2; }, 'back on');
      // Sound effects off silences the cue bus only: the music's own switch is separate
      await t.game('setState', { settings: { effects: false } });
      g = await waitFor2(t, async () => (await gains()).sfx < 0.001, 'cue bus silent with Sound effects off');
      t.expect(g.master > 0.09, 'the master stays up for the music: ' + JSON.stringify(g));
    },
  },
  // ---------------- S5-06 ----------------
  {
    name: 'S5-06 the steam gauge counts the roll: a 6 lands higher and later than a 1',
    viewports: ['desktop'],
    async run(t) {
      // n + 2 ticks, then a settle note at 440 * 2^((n-1)/6) Hz (440 for a 1, 784 for a 6), judged just after the ticks and their echoes have
      // died. Zero crossings of a chord are not its pitch (a harmonic can win), so ask how much of each of the two notes the window holds.
      const settle = async (n) => { const r = await wav(t, 'cue:gauge', 2, { n }); const end = (n + 2) * 0.08; return { low: power(r.wav, 440, end + 0.14, end + 0.3), high: power(r.wav, 440 * 2 ** (5 / 6), end + 0.14, end + 0.3), secs: r.secs }; };
      const one = await settle(1), six = await settle(6);
      t.log(`settle note power: roll 1 low ${one.low.toExponential(2)} high ${one.high.toExponential(2)}; roll 6 low ${six.low.toExponential(2)} high ${six.high.toExponential(2)}`);
      t.expect(one.low > one.high * 4, 'a 1 settles on 440 Hz, not on 784 Hz');
      t.expect(six.high > six.low * 4, 'a 6 settles on 784 Hz, not on 440 Hz');
      // the game says which roll it is: the cue log carries n
      await unlock(t); await soloGame(t);
      for (const n of [1, 6]) {
        // a cue struck again within 80 ms of its last start is dropped (S5-17): let the gap pass between the two rolls
        await t.page.waitForTimeout(200);
        await t.game('act', 'roll', n); await phase(t, 'choose');
        const log = (await t.state()).audio.log.filter((x) => x.name === 'gauge');
        t.equal(log[log.length - 1].n, n, 'the gauge cue for a roll of ' + n + ' carries it');
        await t.game('setState', { trail: { phase: 'roll' } });
      }
    },
  },
  // ---------------- S5-16 ----------------
  {
    name: 'S5-16 running out of time has its own cue, and the tick is audible and climbs each second',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t);
      await soloGame(t, { settings: { timer: 10 } });
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('setState', { question: { timeLeft: 5.3 } });
      const ticks = () => t.state().then((s) => s.audio.log.filter((x) => x.name === 'tick').map((x) => x.sec));
      for (let end = Date.now() + 9000; Date.now() < end && (await ticks()).length < 5; ) await t.page.waitForTimeout(80);
      const secs = await ticks();
      t.equal(JSON.stringify(secs.slice(0, 5)), JSON.stringify([5, 4, 3, 2, 1]), 'a tick each second from 5 down to 1');
      await phase(t, 'feedback');
      const names = (await t.state()).audio.log.map((x) => x.name);
      t.expect(names.includes('timeout') && !names.slice(names.indexOf('timeout')).includes('wrong'), 'time up plays the timeout cue, not the wrong-answer cue: ' + names.join());
      // a wrong answer still has its own sound
    },
  },
  {
    name: 'S5-16 a wrong answer still plays the wrong cue; the tick climbs and is no longer inaudible',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t); await soloGame(t);
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      const names = (await t.state()).audio.log.map((x) => x.name);
      t.expect(names.includes('wrong') && !names.includes('timeout'), 'wrong answer: ' + names.join());
      const f5 = hz((await wav(t, 'cue:tick', 0.3, { sec: 5 })).wav, 0.02, 0.05), f1 = hz((await wav(t, 'cue:tick', 0.3, { sec: 1 })).wav, 0.02, 0.05);
      t.log(`tick pitch: 5 s left ${f5.toFixed(0)} Hz, 1 s left ${f1.toFixed(0)} Hz`);
      t.expect(f1 / f5 > 1.3, 'the tick is higher with 1 second left than with 5');
      const peaks = []; for (let i = 0; i < 5; i++) peaks.push((await render(t, 'cue:tick', 1, false, 0.7, { sec: 3 })).peak);
      peaks.sort((a, b) => a - b);
      t.expect(peaks[2] >= 0.07, 'the tick is audible: median peak ' + peaks[2] + ' (it was 0.02)');
      const to = []; for (let i = 0; i < 5; i++) to.push((await render(t, 'cue:timeout', 2.5, false)).peak);
      to.sort((a, b) => a - b);
      t.expect(to[2] >= 0.2 / 1.19 && to[2] <= 0.45 * 1.19, 'the timeout cue sits with the other cues: median peak ' + to[2]);
    },
  },
  // ---------------- S5-17 ----------------
  {
    name: 'S5-17 a cue struck again within a few milliseconds does not pile on itself',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t);
      const played = async () => (await t.state()).audio.played;
      const base = await played();
      // one task: the audio clock cannot move between the calls
      await t.page.evaluate(() => { for (let i = 0; i < 4; i++) window.__game.cue('steam'); });
      t.equal(await played() - base, 1, 'four steam cues in one moment sound once');
      await t.page.evaluate(() => { for (let i = 0; i < 3; i++) window.__game.cue('hop', { i }); window.__game.cue('click'); });
      t.equal(await played() - base, 3, 'a different cue is not held back by the first (steam, hop, click = 3)');
      await t.page.waitForTimeout(250);
      await t.page.evaluate(() => window.__game.cue('steam'));
      t.equal(await played() - base, 4, 'the same cue sounds again after a short gap');
    },
  },
  // ---------------- S3-24 ----------------
  {
    name: 'S3-24 a right answer rings higher for a harder question, and a run of 3 or 5 adds a chime',
    viewports: ['desktop'],
    async run(t) {
      // The cue is a chord of a triangle, sines and noise, each detuned a little at random, so counting zero crossings does not give its
      // pitch. Ask instead which of the three expected notes (the first note, 523.25 Hz, raised by 0, 2 or 4 semitones) is loudest in
      // the 75 ms before the second note begins: the candidates are 200 cents apart and the random detune is 20 at most.
      const notes = [0, 2, 4].map((st) => 523.25 * 2 ** (st / 12));
      const heard = async (tier) => { const r = await wav(t, 'cue:correct', 0.3, { streak: 1, tier }); const p = notes.map((f) => power(r.wav, f, 0.01, 0.085)); return p.indexOf(Math.max(...p)); };
      const [e, m, h] = [await heard(0), await heard(1), await heard(2)];
      t.log(`right-answer note (0 = 523 Hz, 1 = 587 Hz, 2 = 659 Hz): easy ${e}, medium ${m}, hard ${h}`);
      t.equal(e, 0, 'an easy question rings the base note');
      t.equal(m, 1, 'a medium question rings a whole tone above');
      t.equal(h, 2, 'a hard question rings four semitones above the base');
      await unlock(t); await soloGame(t);
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('setState', { trail: { players: [{ streak: 2 }] } });
      const q = (await t.state()).question;
      await t.game('act', 'answer', 'correct');
      const log = (await t.state()).audio.log;
      const c = log.filter((x) => x.name === 'correct').pop();
      t.equal(c.tier, ['easy', 'medium', 'hard'].indexOf(q.difficulty), 'the cue is told the difficulty of the question');
      const ch = log.filter((x) => x.name === 'streak').pop();
      t.expect(ch && ch.n === 3, 'the third right answer in a row adds the chime: ' + JSON.stringify(ch));
    },
  },
  {
    name: 'S3-24 tickets earned play a coin after the answer; a miss plays none and a first right answer has no chime',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t); await soloGame(t);
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      const before = (await t.state()).trail.players[0].tickets;
      await t.game('act', 'answer', 'correct');
      const s = await t.state(), names = s.audio.log.map((x) => x.name);
      t.expect(s.trail.players[0].tickets > before, 'the answer paid tickets');
      const coin = s.audio.log.filter((x) => x.name === 'coin').pop();
      t.expect(coin && coin.at > 0.2 && coin.k >= 1, 'a coin follows the answer cue: ' + JSON.stringify(coin));
      t.expect(!names.includes('streak'), 'no chime for a first right answer');
      await t.game('act', 'continue'); await phase(t, 'roll');
      const n0 = (await t.state()).audio.log.filter((x) => x.name === 'coin').length;
      await landOn(t, s0.board.types.indexOf('cat', s0.board.types.indexOf('cat') + 1));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      t.equal((await t.state()).audio.log.filter((x) => x.name === 'coin').length, n0, 'a wrong answer pays nothing and plays no coin');
    },
  },
  {
    name: 'S3-24 the turn passing to another traveler ticks softly',
    viewports: ['desktop'],
    async run(t) {
      await unlock(t);
      await soloGame(t, { players: [H1, H2] });
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      await t.game('act', 'continue');
      const s = await waitFor(t, (x) => x.trail.turn === 1, 4000, 'the next turn');
      const tk = s.audio.log.filter((x) => x.name === 'turn').pop();
      t.expect(tk && tk.me === true, 'the turn of a person starts with a tick: ' + JSON.stringify(tk));
    },
  },
  // ---------------- S4-23 ----------------
  {
    name: 'S4-23 a wrong answer, a stamp and the win pulse the phone; a right answer on a district does not',
    viewports: ['mobile'],
    initScript: recordVibration,
    async run(t) {
      await soloGame(t, { players: [H1] });
      const s0 = await t.state();
      t.equal(s0.settings.haptics, true, 'Vibration is on by default');
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      t.equal((await vib(t)).length, 0, 'a right answer on a district does not buzz');
      await t.game('act', 'continue'); await phase(t, 'roll');
      await landOn(t, s0.board.types.indexOf('cat', s0.board.types.indexOf('cat') + 1));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      let v = await vib(t);
      t.equal(JSON.stringify(v), JSON.stringify([20]), 'a wrong answer is one short pulse');
      await t.game('act', 'continue'); await phase(t, 'roll');
      await landOn(t, s0.board.types.indexOf('landmark'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      // W2-S1-04 / wf-5/CONTRACT.md:94: stamp pulse aligns with visual thump contact (~302.5 ms) instead of t=0.
      await t.page.waitForFunction(() => window.__vib.length >= 2, null, { timeout: 1500 }).catch(() => {});
      v = await vib(t);
      t.equal(JSON.stringify(v), JSON.stringify([20, 20]), 'a stamp is one short pulse');
      await t.game('act', 'continue'); await phase(t, ['roll', 'landed']);
      await t.game('setState', { trail: { phase: 'roll', players: [{ tickets: 9, node: 0, stamps: ALL.slice(0, 6) }] } });
      await landOn(t, s0.board.tower);
      await phase(t, 'summit'); await t.game('act', 'continue'); await phase(t, 'question');
      await t.game('act', 'answer', 'correct'); await t.game('act', 'continue'); await phase(t, 'over');
      v = await vib(t);
      t.expect(Array.isArray(v[v.length - 1]) && v[v.length - 1].length >= 3, 'the win is a pattern: ' + JSON.stringify(v));
      t.expect(v.flat(2).every((n) => n <= 50), 'every pulse is short');
    },
  },
  {
    name: 'S4-23 Vibration can be switched off in Settings, and reduced motion keeps the phone still',
    viewports: ['mobile'],
    initScript: recordVibration,
    async run(t) {
      await t.game('scene', 'settings');
      const group = t.page.locator('#scene-settings [role=radiogroup][aria-label="Vibration"]');
      t.equal(await group.count(), 1, 'the Settings page has a Vibration switch on a touch screen');
      t.equal(await group.locator('[aria-checked=true]').innerText(), 'On', 'it starts On');
      await t.page.locator('[data-key="set-haptics-false"]').click();
      t.equal((await t.state()).settings.haptics, false, 'the switch turns it off');
      await t.shot('S4-23-vibration-setting');
      await soloGame(t);
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      t.equal((await vib(t)).length, 0, 'switched off: a wrong answer is silent to the hand');
      await t.game('setState', { settings: { haptics: true, motion: 'reduced' } });
      await t.game('act', 'continue'); await phase(t, 'roll');
      await landOn(t, s0.board.types.indexOf('cat', s0.board.types.indexOf('cat') + 1));
      await phase(t, 'question');
      await t.game('act', 'answer', 'wrong');
      t.equal((await vib(t)).length, 0, 'reduced motion: no pulse even with Vibration on');
    },
  },
  {
    name: 'S4-23 a screen with no touch has no Vibration switch',
    viewports: ['desktop'],
    initScript: recordVibration,
    async run(t) {
      await t.game('scene', 'settings');
      t.equal(await t.page.locator('#scene-settings [role=radiogroup][aria-label="Vibration"]').count(), 0, 'no Vibration switch on a mouse screen');
      await t.shot('S4-23-no-vibration-desktop');
    },
  },
  // ---------------- S2-07 ----------------
  {
    name: 'S2-07 the answer timer shows the seconds left in digits, and they stay in step with the bar',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { settings: { timer: 30 } });
      const s0 = await t.state();
      await landOn(t, s0.board.types.indexOf('cat'));
      await phase(t, 'question');
      const num = () => t.page.locator('#modal .timer .tnum');
      const words = async () => (await num().innerText()).trim();
      t.expect(/^(29|30) s$/.test(await words()), 'a full timer reads 30 s: ' + await words());
      const box = await t.page.evaluate(() => { const r = document.querySelector('#modal .timer').getBoundingClientRect(), n = document.querySelector('#modal .timer .tnum').getBoundingClientRect(), b = document.querySelector('#modal .timer .bar').getBoundingClientRect(); return { tl: r.left, tr: r.right, nl: n.left, nr: n.right, bw: b.width, h: r.height, vw: innerWidth }; });
      t.expect(box.nl >= box.tl - 1 && box.nr <= box.tr + 1, 'the number sits inside the timer');
      t.expect(box.bw > 80 && box.h < 40, 'the bar still has room (' + Math.round(box.bw) + ' px) and the timer is one line');
      await t.shot('S2-07-timer-digits');
      // with nothing else touching the page, the clock alone moves the digits
      for (let end = Date.now() + 6000; Date.now() < end && /^30 s$/.test(await words()); ) await t.page.waitForTimeout(60);
      t.expect(/^(29|28|27) s$/.test(await words()), 'the digits count down with the clock: ' + await words());
      await t.game('setState', { question: { timeLeft: 12.5 } });
      for (let end = Date.now() + 4000; Date.now() < end && !/^(1[0-3]) s$/.test(await words()); ) await t.page.waitForTimeout(60);
      t.expect(/^(1[0-3]) s$/.test(await words()), 'the digits follow the clock: ' + await words());
      t.expect(!(await num().getAttribute('class')).includes('low'), 'not in the low state at 12 s');
      await t.game('setState', { question: { timeLeft: 3.5 } });
      for (let end = Date.now() + 4000; Date.now() < end && !/^[34] s$/.test(await words()); ) await t.page.waitForTimeout(60);
      t.expect(/^[34] s$/.test(await words()) && (await num().getAttribute('class')).includes('low'), 'under 5 s the digits take the low colour: ' + await words());
      t.equal(await t.page.locator('#modal .timer').getAttribute('aria-hidden'), null, 'the timer itself is still announced');
      t.equal(await num().getAttribute('aria-hidden'), 'true', 'the digits are not read out twice');
      await t.shot('S2-07-timer-low');
      await t.checkLayout();
    },
  },
  // ---------------- S3-19 ----------------
  {
    name: 'S3-19 the destination list says how far the nearest missing stamp is; it goes once the stamps needed are held',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { target: 2 });
      await t.game('act', 'roll', 3); await phase(t, 'choose');
      const s = await t.state();
      const line = t.page.locator('#panel .nearest');
      t.equal(await line.count(), 1, 'one line under the destination list');
      const text = (await line.innerText()).replace(/[ \n\t]+/g, ' ');
      const m = /^Nearest missing stamp: (.+), ([0-9]+) spaces? away[.]$/.exec(text);
      t.expect(!!m, 'it reads "Nearest missing stamp: <place>, N spaces away.": ' + text);
      const where = await t.game('act', 'nearestStamp');
      t.equal(m[1], where.name, 'the place is the nearest landmark with no stamp');
      t.equal(+m[2], where.spaces, 'and the distance is the one the rules use');
      await t.shot('S3-19-nearest-stamp');
      // holding the stamps needed removes the line
      await t.game('setState', { trail: { phase: 'roll', players: [{ stamps: ALL.slice(0, 2) }] } });
      await waitFor(t, (x) => x.trail.phase === 'roll', 2000, 'roll');
      t.equal(await t.page.locator('#panel .nearest').count(), 0, 'no line once the target of 2 stamps is met');
      await t.game('setState', { trail: { phase: 'roll', players: [{ stamps: [] }] } });
      await t.page.locator('#panel .nearest').waitFor({ timeout: 3000 });
      t.equal(await t.page.locator('#panel .nearest').count(), 1, 'it shows before the roll too');
    },
  },
  {
    name: 'S3-19 the traveler ahead on stamps, then tickets, is marked "ahead" in the list; level travelers are not',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      await soloGame(t, { players: [H1, H2] });
      const names = async () => t.page.locator('#panel .pl').evaluateAll((els) => els.map((e) => ({ ahead: !!e.querySelector('.lead'), text: e.querySelector('.lead') ? e.querySelector('.lead').textContent : '' })));
      let l = await names();
      t.equal(JSON.stringify(l.map((x) => x.ahead)), JSON.stringify([false, false]), 'level at the start: nobody is marked');
      await t.game('setState', { trail: { players: [{ tickets: 9 }, { tickets: 4 }] } });
      l = await waitForList(t, names, (x) => x[0].ahead);
      t.equal(JSON.stringify(l.map((x) => x.ahead)), JSON.stringify([true, false]), 'more tickets: marked');
      t.equal(l[0].text, 'ahead', 'in words, not colour alone');
      await t.game('setState', { trail: { players: [{ stamps: [] }, { stamps: ['Sports'] }] } });
      l = await waitForList(t, names, (x) => x[1].ahead);
      t.equal(JSON.stringify(l.map((x) => x.ahead)), JSON.stringify([false, true]), 'a stamp outweighs tickets');
      await t.shot('S3-19-ahead');
      await t.checkLayout();
    },
  },
];
async function waitForList(t, get, ok) { for (let end = Date.now() + 3000; Date.now() < end; ) { const v = await get(); if (ok(v)) return v; await t.page.waitForTimeout(60); } return get(); }
async function waitFor2(t, pred, label, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await pred()) return (await audio(t)).gains; await t.page.waitForTimeout(60); }
  t.fail('timed out waiting for ' + label); return (await audio(t)).gains;
}
