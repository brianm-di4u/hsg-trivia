// W4-B06 (W5-P-N06 / w5p-runner-up):
// Summary line, podium, and standings table derive from one shared finishing order
// (winner first, then stamps, then tickets, then seat order), keeping solo/AI paths and awards unchanged.
import { soloGame, phase, waitFor, H1, H2 } from './helpers.mjs';

const ALL6 = ['Sports', 'Entertainment', 'Nature & Lakes', 'People', 'History', 'Places & Landmarks'];
const STAMPS3 = ALL6.slice(0, 3);

async function finishSummitWin(t, players, target = 6) {
  await soloGame(t, {
    seed: 73,
    target,
    players: players.map((p) => ({ name: p.name, kind: p.kind, level: p.level || 'medium' })),
    settings: { timer: 0, motion: 'reduced', sound: false, seenCoach: true, passScreen: false },
  });
  const s0 = await t.state();
  await t.game('act', 'stopAI');
  const patchPlayers = players.map((p, i) => ({
    node: i === 0 ? s0.board.tower : 62,
    stamps: p.stamps,
    tickets: p.tickets,
  }));
  await t.game('setState', {
    trail: {
      phase: 'summit',
      turn: 0,
      pending: { kind: 'summit', cat: ALL6[0] },
      players: patchPlayers,
    },
  });
  await t.game('act', 'stopAI');
  await t.game('act', 'continue');
  await phase(t, 'question', 10000);
  await t.game('act', 'answer', 'correct');
  await phase(t, 'feedback', 10000);
  await t.game('act', 'continue');
  return waitFor(t, (s) => s.scene === 'win', 4000, 'win scene');
}

async function readWinDisplay(page) {
  return page.evaluate(() => {
    const clean = (el) => {
      if (!el) return '';
      const clone = el.cloneNode(true);
      clone.querySelectorAll('.sr-only').forEach((n) => n.remove());
      return clone.textContent.replace(/\s+/g, ' ').trim();
    };
    const heading = clean(document.querySelector('.win-card h2'));
    const line = clean(document.querySelector('.win-card .win-line'));
    const podium = [...document.querySelectorAll('.win-card .podium .pod')].map((li) => ({
      place: clean(li.querySelector('.place')),
      name: clean(li.querySelector('strong')),
      meta: clean(li.querySelector('small')),
    }));
    const standings = [...document.querySelectorAll('.win-card .standings tbody tr')].map((tr) => {
      const tds = [...tr.querySelectorAll('td')];
      return { name: clean(tds[0]), stamps: Number(clean(tds[1])), tickets: Number(clean(tds[2])) };
    });
    return { heading, line, podium, standings };
  });
}

const readStats = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('hs-trivia-v1') || '{}').stats || { games: 0, wins: 0 });

export const tests = [
  {
    name: 'W5-P-N06 summary line, podium, and standings agree on ticket-broken runner-up, seat swap, equal-ticket tie, solo, and AI wins',
    viewports: ['desktop', 'mobile'],
    async run(t) {
      // --- 1. Human winner X + Rival Y (3 stamps, 1 ticket) at seat 1 + Rival Z (3 stamps, 8 tickets) at seat 2 ---
      let st = await finishSummitWin(t, [
        { name: 'Ada', kind: 'human', stamps: ALL6, tickets: 5 },
        { name: 'Rival Y', kind: 'ai', level: 'medium', stamps: STAMPS3, tickets: 1 },
        { name: 'Rival Z', kind: 'ai', level: 'hard', stamps: STAMPS3, tickets: 8 },
      ]);
      let d = await readWinDisplay(t.page);
      t.equal(d.heading, 'Ada conquered the Mountain Tower!', 'human winner heading');
      t.equal(d.podium.map((p) => p.name), ['Ada', 'Rival Z', 'Rival Y'], 'podium orders X, Z (8 tix), Y (1 tix)');
      t.equal(d.standings.map((r) => r.name), ['Ada', 'Rival Z', 'Rival Y'], 'standings table orders X, Z, Y');
      t.equal(d.line, 'The next traveler, Rival Z, held 3 of 6 stamps.', 'summary line matches 2nd place (Rival Z), not earlier seat Rival Y');
      t.equal(st.trail.winner, 0, 'winner remains seat 0');
      t.equal(st.trail.finishSnapshot.board, 'trail', 'human win snapshot preserved');
      t.equal(st.trail.finishSnapshot.dimensions.stamps, '6', '6-stamp snapshot preserved');
      const winsAfter1 = (await readStats(t.page)).wins;
      t.expect(winsAfter1 >= 1, 'win award counted');

      // --- 2. Seats exchanged: Rival Z (3 stamps, 8 tickets) at seat 1 + Rival Y (3 stamps, 1 ticket) at seat 2 ---
      st = await finishSummitWin(t, [
        { name: 'Ada', kind: 'human', stamps: ALL6, tickets: 5 },
        { name: 'Rival Z', kind: 'ai', level: 'hard', stamps: STAMPS3, tickets: 8 },
        { name: 'Rival Y', kind: 'ai', level: 'medium', stamps: STAMPS3, tickets: 1 },
      ]);
      d = await readWinDisplay(t.page);
      t.equal(d.podium.map((p) => p.name), ['Ada', 'Rival Z', 'Rival Y'], 'swapped seats podium still X, Z, Y');
      t.equal(d.standings.map((r) => r.name), ['Ada', 'Rival Z', 'Rival Y'], 'swapped seats standings still X, Z, Y');
      t.equal(d.line, 'The next traveler, Rival Z, held 3 of 6 stamps.', 'swapped seats summary line still names Rival Z');
      t.equal((await readStats(t.page)).wins, winsAfter1 + 1, 'second human win counted cleanly');

      // --- 3. Equal stamps AND equal tickets: seat order tie-break agrees across line, podium, and standings ---
      st = await finishSummitWin(t, [
        { name: 'Ada', kind: 'human', stamps: ALL6, tickets: 5 },
        { name: 'Rival Y', kind: 'ai', level: 'medium', stamps: STAMPS3, tickets: 4 },
        { name: 'Rival Z', kind: 'ai', level: 'hard', stamps: STAMPS3, tickets: 4 },
      ]);
      d = await readWinDisplay(t.page);
      t.equal(d.podium.map((p) => p.name), ['Ada', 'Rival Y', 'Rival Z'], 'equal-ticket podium preserves seat order X, Y, Z');
      t.equal(d.standings.map((r) => r.name), ['Ada', 'Rival Y', 'Rival Z'], 'equal-ticket standings preserves seat order X, Y, Z');
      t.equal(d.line, 'The next traveler, Rival Y, held 3 of 6 stamps.', 'equal-ticket summary line agrees with podium & standings (Rival Y)');

      // --- 4. Close race with two 6-stamp rivals: higher-ticket rival named in close-race line ---
      st = await finishSummitWin(t, [
        { name: 'Ada', kind: 'human', stamps: ALL6, tickets: 5 },
        { name: 'Rival Y', kind: 'ai', level: 'medium', stamps: ALL6, tickets: 2 },
        { name: 'Rival Z', kind: 'ai', level: 'hard', stamps: ALL6, tickets: 9 },
      ]);
      d = await readWinDisplay(t.page);
      t.equal(d.podium.map((p) => p.name), ['Ada', 'Rival Z', 'Rival Y'], 'close-race podium orders higher tickets 2nd');
      t.equal(d.standings.map((r) => r.name), ['Ada', 'Rival Z', 'Rival Y'], 'close-race standings orders higher tickets 2nd');
      t.equal(d.line, 'A close race: Rival Z held all 6 stamps too.', 'close-race line names 2nd place Rival Z');

      // --- 5. Solo human win retains solo line ---
      st = await finishSummitWin(t, [
        { name: H1.name, kind: 'human', stamps: ALL6, tickets: 5 },
      ]);
      d = await readWinDisplay(t.page);
      t.equal(d.line, 'A quiet climb, all to yourself.', 'solo human line preserved');
      t.equal(d.podium.length, 1, 'solo podium shows single winner');
      t.equal(d.standings.length, 1, 'solo standings shows single winner');

      // --- 6. AI win against one human and against two humans retains AI audience lines ---
      st = await finishSummitWin(t, [
        { name: 'The Professor', kind: 'ai', level: 'hard', stamps: ALL6, tickets: 6 },
        { name: H1.name, kind: 'human', stamps: STAMPS3, tickets: 3 },
      ]);
      d = await readWinDisplay(t.page);
      t.equal(d.heading, 'The Professor reached the Mountain Tower first!', 'AI win heading preserved');
      t.equal(d.line, 'You were beaten to the summit. The mountain will wait.', 'AI win vs 1 human line preserved');
      t.equal(st.trail.finishSnapshot, null, 'AI win emits no human leaderboard finishSnapshot');

      st = await finishSummitWin(t, [
        { name: 'The Professor', kind: 'ai', level: 'hard', stamps: ALL6, tickets: 6 },
        { name: H1.name, kind: 'human', stamps: STAMPS3, tickets: 3 },
        { name: H2.name, kind: 'human', stamps: STAMPS3, tickets: 5 },
      ]);
      d = await readWinDisplay(t.page);
      t.equal(d.line, `${H1.name} and ${H2.name} were beaten to the summit. The mountain will wait.`, 'AI win vs 2 humans names both humans');
      t.equal(d.podium.map((p) => p.name), ['The Professor', H2.name, H1.name], 'AI win podium orders humans by tickets');
      t.equal(d.standings.map((r) => r.name), ['The Professor', H2.name, H1.name], 'AI win standings orders humans by tickets');
    },
  },
];
