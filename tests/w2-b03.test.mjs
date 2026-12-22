// Wave 2 Batch W2-B03 regression suite:
// - W1-S5-01: Unified 4-notched brass landmark rim across board, Help, destination & Warp lists; Start star separation; route relief
// - W1-S5-02: Opponent persona & voice continuity across Restart, Continue, repeated tiers, custom aliases, and legacy saves
// - W1-S1-10: Decision 133 Batch 1 — 7 approved period illustrations, fixed open rails, trackless streetcar, focal banner/journal crops
// - W1-S1-11: Decision 133 Batch 2 — 6 Blender tabletop pieces (12 WebPs + tokens.py), active-front shared grouping, accessible companions, winner plinth foot anchor
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { H1, soloGame, phase, waitFor } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inNode = (code) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
  import fs from 'node:fs';
  const load = (p) => JSON.parse(fs.readFileSync(${JSON.stringify(ROOT)} + '/' + p, 'utf8'));
  globalThis.window = {};
  globalThis.QUESTIONS = load('data/questions.json');
  globalThis.TIMELINE = load('data/timeline-lite.json');
  globalThis.BOARD_GEO = load('data/board-geo.json');
  globalThis.ART_MANIFEST = load('assets/manifest.json');
  const imp = (m) => import('file://' + ${JSON.stringify(ROOT.replace(/\\/g, '/'))} + '/src/js/' + m);
  ${code}
`], { encoding: 'utf8' }));

const sha256 = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');

const APPROVED_PERIOD_HASHES = {
  'assets/stamp-central.webp': ['4b04b89ee50f68c749299e1d46adf458b0383ac2109e9bf9ddca94869ef20549', 39898],
  'assets/stamp-hollow.webp': ['b35f7365ce1f7283c95b9196dc41206af703286ed89fb58a841e24ede818c63c', 44608],
  'assets/land-bridge.webp': ['60ce726d3947b03b1365994339d026b2f7b37ff025589f3bf472a3aa303d7666', 163234],
  'assets/land-oaklawn.webp': ['d827ed274ffedfd07169ca7579bf6b93975154e05a665d3336c9bc121e3db230', 124238],
  'assets/land-ballfields.webp': ['175e0efc891505bcae5d9c9abc5154369734e0c644c75e6363158090117ef51b', 142534],
  'assets/land-park.webp': ['eb6398ccbfb3e4e1c939c7a408be30644b4d0186a4a75b57bc6632610e933af6', 177410],
  'assets/doodle-streetcar.webp': ['18659bb64b70baa8484066a2d46ad2213cd13e5628273c86ef5d4360cc9ff4a0', 12006],
};

const APPROVED_TOKEN_HASHES = {
  'tools/map/tokens.py': ['9647f98cab3c1ff485cb90022fa9171cc6df25ada82a2ee4afe3cfb98030f3ef', null],
  'assets/pawn-circle.webp': ['9bd648c636e8ada62d1bc4686942a7840c2bf433a9dc276800761289f95bac7d', 3404],
  'assets/pawn-diamond.webp': ['da9af1c41e92e31bac65b879f352eaf73dd0b20ed6933be12634d7e5e26fba83', 3656],
  'assets/pawn-hexagon.webp': ['a23f083af42ed1f75181d90880d976272ce5010bd389135f47035ea493d5bc5f', 3050],
  'assets/pawn-square.webp': ['8ef63c4ab958dcf0b881d125e23e595d6fbe7e2dd28f48d8ee1385fbf1c87ff0', 2924],
  'assets/pawn-star.webp': ['f154c9a178dee15b5b07585ae1b661554f64f4d5739a011bff2b028df9b4e06d', 3394],
  'assets/pawn-triangle.webp': ['d787d56c6a038304eb3bdaab63cc100dedd06bd7c8e0b42a400def5ffb93acc5', 3110],
  'assets/token-circle.webp': ['b21fca9a5927a51987873c3fbd03a1da702af63a86c45ec9ad4f440187d5fbd7', 4632],
  'assets/token-diamond.webp': ['84bb951ac4722cf06aa535e307571413861125856274b8fac82edfa8eb842b88', 4858],
  'assets/token-hexagon.webp': ['63c18f4b924c4b545b029d3fc055d42759bcdd3344e4ce13193a56f4ae53d3fe', 3938],
  'assets/token-square.webp': ['86f5cc43b5391fae3cbb47e4c1c4a05584edf8fd0f7e192d8aac0ccb26ed41f3', 3688],
  'assets/token-star.webp': ['a14b8ba73390d2e73627c2daaebdfe54afe0e51c0ea7e0db89df4d8700bde60d', 4056],
  'assets/token-triangle.webp': ['f55dc6dd7a1e7c84d177728f1628dfc0afec94fd9a32c7bc9a4d46850046dc1b', 3432],
};

export const tests = [
  {
    name: 'W2-B03 (Node) approved 7+12 art hashes, manifest merges, tokens.py, and board/bank invariants',
    viewports: ['desktop'],
    async run() {
      let periodBytes = 0;
      for (const [rel, [expSha, expBytes]] of Object.entries(APPROVED_PERIOD_HASHES)) {
        const size = fs.statSync(path.join(ROOT, rel)).size;
        assert.equal(sha256(rel), expSha, `${rel} sha256 matches approved review hash`);
        assert.equal(size, expBytes, `${rel} byte size matches`);
        periodBytes += size;
      }
      assert.equal(periodBytes, 703928, '7 period WebPs total 703,928 bytes');

      let tokenBytes = 0;
      for (const [rel, [expSha, expBytes]] of Object.entries(APPROVED_TOKEN_HASHES)) {
        assert.equal(sha256(rel), expSha, `${rel} sha256 matches approved review hash`);
        if (expBytes !== null) {
          const size = fs.statSync(path.join(ROOT, rel)).size;
          assert.equal(size, expBytes, `${rel} byte size matches`);
          tokenBytes += size;
        }
      }
      assert.equal(tokenBytes, 44142, '12 Blender token/pawn WebPs total 44,142 bytes');

      const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/manifest.json'), 'utf8'));
      const artJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'art-src/art.json'), 'utf8'));
      assert.equal(Object.keys(manifest).length, 37, 'all 37 manifest keys preserved');
      assert.equal(artJson.items.length, 37, 'all 37 art.json items preserved');
      const byName = Object.fromEntries(artJson.items.map((x) => [x.name, x]));
      assert.equal(byName['stamp-row'].src, 'pilot-stamp-row.png', 'pilot-stamp-row.png preserved');
      assert.equal(byName['land-row'].src, 'pilot-row.png', 'pilot-row.png preserved');
      assert.deepEqual(byName['pawn-circle'].crop, [0.125, 0.19166666666666668, 0.75, 0.75], 'updated 156x180 pawn crop');
      assert.equal(byName['doodle-streetcar'].trim, true, 'streetcar trim preserved');
      assert.equal(byName['doodle-streetcar'].keyWhite, undefined, 'streetcar uses native PNG alpha');
      assert.equal(sha256('data/questions.json'), '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'questions.json untouched');
      const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/board-geo.json'), 'utf8'));
      assert.equal(geo.nodes.length, 70, '70 board nodes intact');
    },
  },
  {
    name: 'W1-S5-02 (Node) persona, traits, and voiceKey survive restarts, custom aliases, repeated tiers, and legacy saves',
    viewports: ['desktop'],
    async run() {
      const r = inNode(`
        const g = await imp('game.js');
        g.G.state = { settings: { aiSpeed: 'brisk', passScreen: false, timer: 0 }, asked: [] };

        // 1. Default human + medium restarted twice (simulating restart with and without carried persona)
        g.newTrail({ players: [{ kind: 'human' }, { kind: 'ai', level: 'medium' }], target: 6 });
        const p0 = { name: g.T().players[1].name, persona: g.T().players[1].persona, vk: g.voiceKey(g.T().players[1]), shiftH: g.personaShift(g.T().players[1], 'History'), shiftS: g.personaShift(g.T().players[1], 'Sports') };
        g.newTrail({ players: g.T().players.map((p) => ({ name: p.name, kind: p.kind, level: p.level, persona: p.persona })), target: 6 });
        const p1 = { name: g.T().players[1].name, persona: g.T().players[1].persona, vk: g.voiceKey(g.T().players[1]), shiftH: g.personaShift(g.T().players[1], 'History'), shiftS: g.personaShift(g.T().players[1], 'Sports') };
        g.newTrail({ players: g.T().players.map((p) => ({ name: p.name, kind: p.kind, level: p.level })), target: 6 });
        const p2 = { name: g.T().players[1].name, persona: g.T().players[1].persona, vk: g.voiceKey(g.T().players[1]), shiftH: g.personaShift(g.T().players[1], 'History'), shiftS: g.personaShift(g.T().players[1], 'Sports') };

        // 2. Medium aliased to "Doc Vapor" alongside default Easy (both seat orders)
        g.newTrail({ players: [{ kind: 'human' }, { kind: 'ai', level: 'medium', name: 'Doc Vapor' }, { kind: 'ai', level: 'easy' }], target: 4 });
        const aliasA = g.T().players.slice(1).map((p) => ({ name: p.name, persona: p.persona, vk: g.voiceKey(p), shiftH: g.personaShift(p, 'History') }));
        g.newTrail({ players: [{ kind: 'human' }, { kind: 'ai', level: 'easy' }, { kind: 'ai', level: 'medium', name: 'Doc Vapor' }], target: 4 });
        const aliasB = g.T().players.slice(1).map((p) => ({ name: p.name, persona: p.persona, vk: g.voiceKey(p), shiftH: g.personaShift(p, 'History') }));

        // 3. Arbitrary alias "Zed" keeps Miss Promenade specialty & voice, independent from default Easy
        g.newTrail({ players: [{ kind: 'human' }, { kind: 'ai', level: 'medium', name: 'Zed' }, { kind: 'ai', level: 'easy' }], target: 4 });
        const zed = g.T().players.slice(1).map((p) => ({ name: p.name, persona: p.persona, vk: g.voiceKey(p), shiftH: g.personaShift(p, 'History') }));

        // 4. Legacy persona-less saves stay safe
        const legacyNamed = { kind: 'ai', level: 'medium', name: 'Miss Promenade', persona: undefined };
        const legacyCustom = { kind: 'ai', level: 'medium', name: 'Zed', persona: undefined };
        const legacy = {
          namedVk: g.voiceKey(legacyNamed), namedShift: g.personaShift(legacyNamed, 'History'), namedTrait: g.personaTrait(legacyNamed.persona),
          customVk: g.voiceKey(legacyCustom), customShift: g.personaShift(legacyCustom, 'History'),
        };

        // 5. Repeated levels keep six distinct personas across restart
        g.newTrail({ players: Array.from({ length: 6 }, () => ({ kind: 'ai', level: 'medium' })), target: 4 });
        const rep1 = g.T().players.map((p) => [p.name, p.persona]);
        g.newTrail({ players: g.T().players.map((p) => ({ name: p.name, kind: p.kind, level: p.level, persona: p.persona })), target: 4 });
        const rep2 = g.T().players.map((p) => [p.name, p.persona]);

        console.log(JSON.stringify({ p0, p1, p2, aliasA, aliasB, zed, legacy, rep1, rep2 }));
      `);
      assert.deepEqual(r.p1, r.p0, 'restart 1 retains Miss Promenade persona, voice, and odds');
      assert.deepEqual(r.p2, r.p0, 'restart 2 without carried persona still keeps Miss Promenade');
      assert.equal(r.p0.persona, 'Miss Promenade');
      assert.equal(r.p0.shiftH, 0.1);
      assert.equal(r.p0.shiftS, -0.1);

      assert.equal(r.aliasA[0].name, 'Doc Vapor');
      assert.equal(r.aliasA[0].persona, 'Miss Promenade', 'aliased medium keeps Miss Promenade persona');
      assert.equal(r.aliasA[0].vk, 'Miss Promenade', 'aliased medium keeps Miss Promenade voice');
      assert.notEqual(r.aliasA[1].persona, 'Miss Promenade', 'easy rival stays independent');

      assert.equal(r.aliasB[1].name, 'Doc Vapor');
      assert.equal(r.aliasB[1].persona, 'Miss Promenade', 'aliased medium keeps Miss Promenade even after easy seat');
      assert.equal(r.aliasB[1].vk, 'Miss Promenade');
      assert.notEqual(r.aliasB[0].persona, r.aliasB[1].persona);

      assert.equal(r.zed[0].name, 'Zed');
      assert.equal(r.zed[0].persona, 'Miss Promenade');
      assert.equal(r.zed[0].vk, 'Miss Promenade');
      assert.equal(r.zed[1].persona, 'Doc Vapor');

      assert.equal(r.legacy.namedVk, 'Miss Promenade');
      assert.equal(r.legacy.namedShift, 0);
      assert.equal(r.legacy.namedTrait, '');
      assert.equal(r.legacy.customVk, null);

      assert.deepEqual(r.rep2, r.rep1, 'repeated levels preserve exact names and personas across restart');
      assert.equal(new Set(r.rep1.map((x) => x[1])).size, 6, 'all 6 repeated-level seats have distinct personas');
    },
  },
  {
    name: 'W1-S5-01 & W1-B04 reward vs travel: unified notched landmark rim in Help, destinations, Warp, and Start separation',
    async run(t) {
      await soloGame(t, { seed: 7, settings: { motion: 'reduced', seenCoach: true, theme: 'light' }, players: [H1] });

      // Help separates Landmark (notched rim) from Start (star), History (document), Vent, and Cold spring (ripple)
      await t.game('scene', 'help');
      await t.waitForStable(6000);
      const help = await t.page.evaluate(() => {
        const items = [...document.querySelectorAll('#scene-help .legend li')].map((li) => ({
          icon: li.querySelector('canvas.ico')?.dataset.icon || '',
          text: li.textContent.trim(),
        }));
        const credit = document.querySelector('#art-credit')?.textContent?.trim() || '';
        return { items, credit };
      });
      const lmHelp = help.items.find((x) => x.text.includes('Landmark (notched gold ring)'));
      const startHelp = help.items.find((x) => x.text.includes('Start (Arlington Lawn)'));
      t.equal(lmHelp?.icon, 'landmark', 'Help Landmark uses notched landmark rim icon, not star');
      t.equal(startHelp?.icon, 'star', 'Help separates Start star entry');
      t.expect(help.items.some((x) => x.icon === 'document' && x.text.includes('History')), 'History uses document icon');
      t.equal(help.credit, 'Art: painted with AI image tools for this game.', 'AI art credit preserved verbatim');

      // Back to game: roll 3 (Arlington Hotel N21 is NOT legal) then roll 5 (Quapaw Baths N5 IS legal landmark)
      await t.game('scene', 'game');
      await t.game('act', 'roll', 3);
      let s = await phase(t, 'choose');
      t.expect(!s.trail.dests.includes(21), 'roll 3 from Start never lists Arlington Hotel N21');
      const roll3Icons = await t.page.evaluate(() => [...document.querySelectorAll('.dest canvas.ico')].map((c) => ({
        w: c.getBoundingClientRect().width,
        lm: c.dataset.landmark || '',
      })));
      t.expect(roll3Icons.every((x) => x.w >= 20 && x.lm === ''), 'ordinary roll 3 stops show icons and no landmark rim');

      // Fresh trip for roll 5 -> Quapaw Baths (available vs held)
      await soloGame(t, { seed: 7, settings: { motion: 'reduced', seenCoach: true, theme: 'light' }, players: [H1] });
      await t.game('act', 'roll', 5);
      s = await phase(t, 'choose');
      t.expect(s.trail.dests.includes(5), 'roll 5 reaches Quapaw Baths (N5)');
      const availRow = await t.page.evaluate(() => {
        const b = document.querySelector('.dest[data-arg="5"]');
        const c = b?.querySelector('canvas.ico');
        return { text: b?.textContent || '', lm: c?.dataset.landmark || '', iconW: c?.getBoundingClientRect().width || 0 };
      });
      t.equal(availRow.lm, '1', 'Quapaw Baths destination row carries notched brass landmark rim');
      t.expect(availRow.iconW >= 20, 'landmark icon visible on desktop & mobile');
      t.expect(availRow.text.includes('Stamp available') && availRow.text.includes('+2 tickets'), 'available landmark distinguishes new stamp + 2 tickets: ' + availRow.text);

      // Hold the Places & Landmarks stamp -> destination distinguishes repeat 2 tickets only
      await t.game('setState', { trail: { players: [{ stamps: ['Places & Landmarks'] }] } });
      const heldRow = await t.page.evaluate(() => document.querySelector('.dest[data-arg="5"]')?.textContent || '');
      t.expect(heldRow.includes('Stamp held') && heldRow.includes('2 tickets'), 'held landmark distinguishes repeat tickets: ' + heldRow);
    },
  },
  {
    name: 'W1-S5-02 rival identity survives UI Restart twice, Continue, and custom alias Doc Vapor',
    async run(t) {
      await soloGame(t, { seed: 11, settings: { motion: 'reduced', seenCoach: true, aiSpeed: 'fast' }, players: [H1, { kind: 'ai', level: 'medium' }] });
      await t.game('act', 'stopAI');
      const getRival = async () => {
        const s = await t.state();
        const trait = await t.page.evaluate(() => document.querySelectorAll('.players .pl')[1]?.querySelector('.trait')?.textContent || '');
        return { name: s.trail.players[1].name, persona: s.trail.players[1].persona, trait };
      };
      const initial = await getRival();
      t.equal(initial.name, 'Miss Promenade');
      t.equal(initial.persona, 'Miss Promenade');
      t.equal(initial.trait, 'Sharp on History, Places. Shaky on Sports, Nature & Lakes.');

      // Restart twice through UI menu -> restart -> confirm-yes
      for (let i = 1; i <= 2; i++) {
        await t.game('act', 'ui', 'restart');
        await t.page.waitForSelector('#modal [data-act="confirm-yes"]', { timeout: 3000 });
        await t.game('act', 'ui', 'confirm-yes');
        await t.page.waitForSelector('#modal[hidden]', { state: 'attached', timeout: 4000 });
        await t.game('act', 'stopAI');
        const after = await getRival();
        t.equal(after, initial, `restart ${i} keeps exact Miss Promenade identity and trait`);
      }

      // Custom alias "Doc Vapor" on Medium seat speaks Miss Promenade's lines under "Doc Vapor"
      await soloGame(t, { seed: 11, settings: { motion: 'reduced', seenCoach: true, aiSpeed: 'fast' }, players: [{ kind: 'ai', level: 'medium', name: 'Doc Vapor' }, { kind: 'ai', level: 'easy' }] });
      await t.game('act', 'stopAI');
      let s = await t.state();
      t.equal(s.trail.players[0].name, 'Doc Vapor', 'alias displayed');
      t.equal(s.trail.players[0].persona, 'Miss Promenade', 'medium persona preserved under alias');
      await t.game('setState', { trail: { players: [{ node: 0 }, {}] } });
      await t.game('act', 'roll', 5);
      await phase(t, 'choose');
      await t.game('act', 'choose', 5);
      await t.game('act', 'finishAnim');
      await phase(t, 'question');
      await t.game('act', 'answer', 'correct');
      s = await phase(t, 'feedback');
      const voices = await t.game('voices');
      t.expect(voices['Miss Promenade'].stamp.some((l) => s.trail.log[0] === `Doc Vapor: “${l}”`), 'aliased medium uses Miss Promenade stamp voice under Doc Vapor: ' + s.trail.log[0]);
    },
  },
  {
    name: 'W1-S1-10 fixed open rails, continuous trackless streetcar contact, and subject-specific banner/journal crops',
    async run(t) {
      await soloGame(t, { seed: 7, settings: { motion: 'full', seenCoach: true, theme: 'light' }, players: [H1] });
      const s = await waitFor(t, (x) => x.art.pending === 0, 8000, 'all art decoded');
      t.equal(s.art.failed, [], 'no failed assets');
      for (const k of ['land-park', 'stamp-central', 'stamp-hollow', 'land-oaklawn', 'land-ballfields', 'land-bridge', 'doodle-streetcar']) {
        t.expect(s.art.loaded.includes(k), `${k} loaded`);
      }
      await t.waitFrames(4);
      const geo = await t.game('act', 'geo');
      t.equal(geo.hasTrack, true, 'fixed rails active in board cache');

      // Sample full streetcar cycle: open route, continuous movement, smooth reversal with zero wraparound jump
      let prev = null, maxJump = 0, sawFwd = false, sawRev = false;
      for (let tm = 0; tm <= 200; tm += 2) {
        const pose = await t.game('act', 'streetcar', tm);
        t.expect(pose && Number.isFinite(pose.rear.x) && Number.isFinite(pose.front.x), `valid pose at t=${tm}`);
        if (pose.forward) sawFwd = true; else sawRev = true;
        if (prev) maxJump = Math.max(maxJump, Math.hypot(pose.rear.x - prev.rear.x, pose.rear.y - prev.rear.y));
        prev = pose;
      }
      t.expect(sawFwd && sawRev, 'streetcar reverses cleanly along open path');
      t.expect(maxJump < 35, `no closed-loop teleport (max 2s step ${maxJump.toFixed(1)} u)`);

      // Verify banner object-position crops on desktop/mobile question card & desktop here-card
      await t.game('setState', { trail: { players: [{ node: 5 }] } });
      const crops = await t.page.evaluate(() => {
        const probe = (cls, imgName) => {
          const wrap = document.createElement('div');
          wrap.className = cls;
          const img = document.createElement('img');
          img.className = 'qart';
          img.src = `assets/${imgName}.webp`;
          wrap.appendChild(img);
          document.body.appendChild(wrap);
          const pos = getComputedStyle(img).objectPosition;
          wrap.remove();
          return pos;
        };
        return {
          qPark: probe('qbanner', 'land-park'),
          qOaklawn: probe('qbanner', 'land-oaklawn'),
          qBallfields: probe('qbanner', 'land-ballfields'),
          qBridge: probe('qbanner', 'land-bridge'),
          jPark: probe('jpage', 'land-park'),
          jOaklawn: probe('jpage', 'land-oaklawn'),
          jBallfields: probe('jpage', 'land-ballfields'),
          jBridge: probe('jpage', 'land-bridge'),
        };
      });
      t.equal(crops, {
        qPark: '50% 74%', qOaklawn: '50% 79%', qBallfields: '50% 84%', qBridge: '50% 84%',
        jPark: '50% 66%', jOaklawn: '50% 70%', jBallfields: '50% 74%', jBridge: '50% 76%',
      }, 'subject-specific focal crops applied');
    },
  },
  {
    name: 'W1-S1-11 six Blender pieces stay active-in-front in 6-player stack, report companions accessibly, and seat all 6 winners on plinth',
    async run(t) {
      const six = [
        { kind: 'human', name: 'Ada' },
        { kind: 'human', name: 'Bo' },
        { kind: 'human', name: 'Cy' },
        { kind: 'human', name: 'Di' },
        { kind: 'human', name: 'Ed' },
        { kind: 'human', name: 'Fay' },
      ];
      await soloGame(t, { seed: 7, settings: { motion: 'reduced', seenCoach: true, passScreen: false, theme: 'light' }, players: six });
      const s = await waitFor(t, (x) => x.art.pending === 0, 8000, 'tokens loaded');
      for (const sh of ['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon']) {
        t.expect(s.art.loaded.includes('token-' + sh), `token-${sh} loaded`);
      }

      const geo = await t.game('act', 'geo');
      const n0 = geo.nodes[0];

      // Cycle active seat across all 6 players at Start: active is always drawn LAST (on top) at scale 1, companions within |dx| <= 9.5
      for (let turn = 0; turn < 6; turn++) {
        await t.game('setState', { trail: { turn } });
        const lay = await t.game('act', 'tokenLayout');
        t.equal(lay.length, 6, '6 tokens laid out');
        const last = lay[lay.length - 1];
        t.equal(last.id, turn, `seat ${turn} is drawn last (on top) when active`);
        t.equal(last.act, true);
        t.equal(last.scale, 1, 'active piece stays full scale');
        t.expect(lay.every((it) => it.lift >= 0 && Math.abs(it.lean) <= 0.22), 'nonnegative lift and bounded lean');
        t.expect(lay.every((it) => Math.abs(it.x - n0.x) <= 9.6), 'compact grouping stays clear of neighboring Arlington Hotel N21');
      }

      // Accessible companion account in turn header and traveler roster
      await t.game('setState', { trail: { turn: 0 } });
      const panelAcc = await t.page.evaluate(() => ({
        tsub: document.querySelector('#panel .turn .tsub')?.textContent || '',
        sameBadges: document.querySelectorAll('#panel .players .co').length,
      }));
      t.expect(panelAcc.tsub.includes('5 others here') && !panelAcc.tsub.includes('+5 here') && panelAcc.tsub.includes('Bo') && panelAcc.tsub.includes('Fay'), 'turn header accounts for all 5 companions: ' + panelAcc.tsub);
      t.equal(panelAcc.sameBadges, 5, 'five companion rows tagged same space');

      // Split seat 0 away to node 5 -> solo seat uses scale 1 at exact node center; remaining 5 share Start
      await t.game('setState', { trail: { players: [{ node: 5 }, {}, {}, {}, {}, {}] } });
      const splitLay = await t.game('act', 'tokenLayout');
      const solo0 = splitLay.find((it) => it.id === 0);
      t.equal(solo0.scale, 1, 'solo active piece scale 1');
      t.expect(Math.hypot(solo0.x - geo.nodes[5].x, solo0.y - geo.nodes[5].y) < 0.01, 'solo piece centered on node 5');

      // Verify all 6 winner shapes anchor their projected foot (~68.6% down) squarely inside .plinth-top
      const allStamps = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
      for (let winner = 0; winner < 6; winner++) {
        await t.game('setState', {
          trail: {
            phase: 'over',
            winner,
            players: six.map((_, i) => (i === winner ? { node: 69, stamps: allStamps } : {})),
          },
        });
        await t.game('scene', 'win');
        await t.waitForStable(4000);
        const m = await t.page.evaluate(() => {
          const plinth = document.querySelector('.plinth').getBoundingClientRect();
          const top = document.querySelector('.plinth-top').getBoundingClientRect();
          const img = document.querySelector('.plinth img.tok.pawn').getBoundingClientRect();
          const stamps = document.querySelector('.win-stamps').getBoundingClientRect();
          const footY = img.top + 0.686 * img.height;
          return {
            plinthH: plinth.height,
            imgH: img.height,
            footY: +footY.toFixed(1),
            topMin: +top.top.toFixed(1),
            topMax: +top.bottom.toFixed(1),
            stampsTop: +stamps.top.toFixed(1),
          };
        });
        t.expect(m.footY >= m.topMin && m.footY <= m.topMax, `winner ${winner} foot (${m.footY}) rests on plinth top [${m.topMin}, ${m.topMax}]`);
        t.expect(m.footY < m.stampsTop, `winner ${winner} stays clear of win stamps (${m.stampsTop})`);
      }
    },
  },
  {
    name: 'W1-S1-11 vector fallback (?art=0) preserves active-in-front grouping and winner plinth contact',
    url: 'index.html?art=0',
    async run(t) {
      const six = Array.from({ length: 6 }, (_, i) => ({ kind: 'human', name: 'P' + (i + 1) }));
      await soloGame(t, { seed: 7, settings: { motion: 'reduced', seenCoach: true, passScreen: false }, players: six });
      const lay = await t.game('act', 'tokenLayout');
      t.equal(lay[lay.length - 1].id, 0, 'active seat drawn on top in vector fallback');
      const allStamps = ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'];
      await t.game('setState', { trail: { phase: 'over', winner: 2, players: six.map((_, i) => (i === 2 ? { node: 69, stamps: allStamps } : {})) } });
      await t.game('scene', 'win');
      await t.waitForStable(4000);
      const m = await t.page.evaluate(() => {
        const top = document.querySelector('.plinth-top').getBoundingClientRect();
        const cv = document.querySelector('.plinth canvas.tok').getBoundingClientRect();
        const footY = cv.top + 0.85 * cv.height;
        return { footY: +footY.toFixed(1), topMin: +top.top.toFixed(1), topMax: +top.bottom.toFixed(1) };
      });
      t.expect(m.footY >= m.topMin && m.footY <= m.topMax, `vector fallback winner foot (${m.footY}) rests on plinth top [${m.topMin}, ${m.topMax}]`);
    },
  },
];
