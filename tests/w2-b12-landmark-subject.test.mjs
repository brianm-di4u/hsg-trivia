// WF-7 Wave 2 Batch W2-B12 — W3-S3-07 (absorbs W5-S1-09, W6-S1-02, W6-S2-11, W6-S4-06):
// Keep every district landmark blurb explicitly attached to its named landmark subject across
// location cards, Passport, and Journal; keep generic stops (trailhead, Display Spring vent,
// Buckstaff, Central Avenue) free of borrowed dates/domes; verify hs-0069 Buckstaff period vs
// illustration separation; and verify 13-47 cold spring vs 3-30 thermal vent rides both ways.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { soloGame, landOn, phase, waitFor, H1 } from './helpers.mjs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const node = (name, run) => ({ name, node: true, run });
const BANK = JSON.parse(fs.readFileSync(REPO + '/data/questions.json', 'utf8')).questions;
const Q_BUCKSTAFF = BANK.find((q) => q.id === 'hs-0069');

const inNode = (code) => {
  const head = `import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    globalThis.window = {};
    for (const [k, f] of [['QUESTIONS','questions'],['TIMELINE','timeline-lite'],['BOARD_GEO','board-geo']]) {
      globalThis[k] = JSON.parse(fs.readFileSync('data/' + f + '.json', 'utf8'));
    }
    const imp = (f) => import(pathToFileURL(process.cwd() + '/src/js/' + f).href);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', head + code], { cwd: REPO, encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error('node snippet failed: ' + r.stderr.slice(0, 800));
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
};

export const tests = [
  node('W3-S3-07 board blurbs, 39 journal facts, 70 node positions, and hs-0069 stay unmodified', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(REPO + '/data/questions.json')).digest('hex');
    assert.equal(hash, '5f17acd0702823a551aafe7edd772ea8052150325c401279aaa9573f130b455d', 'questions.json sha256 unchanged');
    assert.ok(Q_BUCKSTAFF && Q_BUCKSTAFF.category === 'Places & Landmarks' && Q_BUCKSTAFF.era === 'gilded-spa', 'hs-0069 is Buckstaff Bathhouse in Gilded Spa');
    const r = inNode(`
      const { DISTRICTS, NODES, THERMAL_VENTS, COLD_SPRING_PAIR } = await imp('board.js');
      console.log(JSON.stringify({
        nodes: NODES.length,
        facts: DISTRICTS.reduce((s, d) => s + (d.facts || []).length, 0),
        row: DISTRICTS.find(d => d.key === 'row'),
        central: DISTRICTS.find(d => d.key === 'central'),
        hollow: DISTRICTS.find(d => d.key === 'hollow'),
        thermal: THERMAL_VENTS,
        cold: COLD_SPRING_PAIR,
      }));
    `);
    assert.equal(r.nodes, 70);
    assert.equal(r.facts, 39);
    assert.equal(r.row.stamp, 'Quapaw Baths');
    assert.equal(r.row.blurb, '1922 · the widest front on the Row, under a tile dome');
    assert.equal(r.central.stamp, 'Arlington Hotel');
    assert.equal(r.central.blurb, '1924 · at the north end of Central Avenue');
    assert.equal(r.hollow.blurb, 'Home of a cold spring treated by ozone filtration');
    assert.deepEqual(r.thermal, [3, 30]);
    assert.deepEqual(r.cold, [13, 47]);
  }),

  {
    name: 'W3-S3-07 w3s3-landmark-subject, w5s1-name-the-landmark, w6s1-row-subject & w6s4-landmark-subject: trailhead/vent/generic stops stay distinct while Quapaw and Arlington own their blurbs in herecard, Passport and Journal',
    async run(t) {
      const page = t.page, phone = t.viewport === 'mobile';
      const baseUrl = page.url().split('?')[0];

      for (const art of [true, false]) {
        await page.goto(baseUrl + (art ? '' : '?art=0'));
        await page.waitForFunction(() => !!window.__game);
        if (phone) await page.setViewportSize({ width: 320, height: 568 });
        else await page.setViewportSize({ width: 1280, height: 800 });

        await soloGame(t, { players: [H1], target: 4, seed: 297, settings: { timer: 0, motion: 'reduced', theme: 'light', sound: false, seenCoach: true } });

        // 1. Display Spring vent (3) stands alone without Quapaw's dome blurb.
        await t.game('setState', { trail: { phase: 'roll', players: [{ node: 3 }] }, question: null });
        await t.waitFrames(2);
        const atVent3 = await page.locator('#panel .here figcaption').innerText();
        t.expect(atVent3.includes('Display Spring vent') && atVent3.includes('Bathhouse Row'), `art=${art} node 3 names stop & district (${atVent3})`);
        t.expect(!atVent3.includes('tile dome') && !atVent3.includes('1922'), `art=${art} node 3 omits Quapaw dome blurb (${atVent3})`);

        // 2. Quapaw Baths (5) + hs-0069 (Buckstaff): period stays on question, illustration identifies Bathhouse Row, earning Quapaw opens Journal page.
        await landOn(t, 5);
        await phase(t, 'question');
        await t.game('setState', {
          question: {
            id: Q_BUCKSTAFF.id, category: Q_BUCKSTAFF.category, difficulty: Q_BUCKSTAFF.difficulty, era: Q_BUCKSTAFF.era,
            text: Q_BUCKSTAFF.question, choices: [Q_BUCKSTAFF.answer, ...Q_BUCKSTAFF.wrong.slice(0, 3)],
            correctIndex: 0, chosen: null, removed: [], explanation: Q_BUCKSTAFF.explanation,
            source: Q_BUCKSTAFF.source, confidence: Q_BUCKSTAFF.confidence || null,
          },
        });
        await t.waitFrames(2);
        const buckCard = await page.evaluate(() => {
          const card = document.querySelector('#modal .qcard');
          return {
            meta: card?.querySelector('.qmeta')?.innerText || '',
            cap: card?.querySelector('.qbanner .qcap')?.innerText || '',
            hasEraOnBanner: !!card?.querySelector('.qbanner .qera'),
            hasBanner: !!card?.querySelector('.qbanner'),
          };
        });
        t.expect(buckCard.meta.includes('Question period:') && buckCard.meta.includes('Gilded Spa 1875–1920'),
          `art=${art} hs-0069 assigns period to question (${buckCard.meta})`);
        t.equal(buckCard.hasEraOnBanner, false, `art=${art} hs-0069 never prints era badge on banner`);
        if (art) t.equal(buckCard.cap, 'Illustration · Bathhouse Row', 'hs-0069 banner identifies district illustration');
        else t.equal(buckCard.hasBanner, false, '?art=0 omits banner while keeping question period');

        await t.game('act', 'answer', 'correct');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await phase(t, 'roll');

        const atQuapaw = await page.locator('#panel .here figcaption').innerText();
        t.expect(atQuapaw.includes('Quapaw Baths') && atQuapaw.includes('1922 · the widest front on the Row, under a tile dome'),
          `art=${art} node 5 attaches Quapaw dome blurb to Quapaw Baths (${atQuapaw})`);

        // 3. Miss at the Summit (node 69) and return to Grand Promenade trailhead (node 6).
        await t.game('setState', {
          trail: {
            phase: 'roll',
            players: [{ node: 68, stamps: ['Places & Landmarks', 'Food & Culture', 'History', 'Entertainment'], tickets: 6 }],
          },
          question: null,
        });
        await landOn(t, 69);
        await phase(t, 'summit');
        await t.game('act', 'continue');
        await phase(t, 'question');
        await t.game('act', 'answer', 'wrong');
        await phase(t, 'feedback');
        await t.game('act', 'continue');
        await waitFor(t, (s) => s.trail.phase === 'roll' && s.trail.players[0].node === 6, 6000, 'returned to trailhead 6');
        await t.waitFrames(2);

        const atTrailhead = await page.locator('#panel .here figcaption').innerText();
        t.expect(atTrailhead.includes('Grand Promenade trailhead') && atTrailhead.includes('Bathhouse Row'),
          `art=${art} trailhead 6 names stop & district (${atTrailhead})`);
        t.expect(!atTrailhead.includes('tile dome') && !atTrailhead.includes('1922'),
          `art=${art} trailhead 6 omits Quapaw dome blurb (${atTrailhead})`);

        // 4. Buckstaff (7), non-landmark Central Avenue (15), Arlington Hotel (21), and generic stops across all other districts.
        const checks = [
          [7, 'Buckstaff', 'Bathhouse Row', false, 'tile dome'],
          [15, 'Central Avenue', 'Central Avenue', false, '1924'],
          [21, 'Arlington Hotel', 'Central Avenue', true, '1924 · at the north end of Central Avenue'],
          [8, 'Reserve Street', 'Bridge Street', false, '98 ft'],
          [22, 'Grandstand', 'Oaklawn', false, '1904'],
          [29, 'Lake Hamilton', 'The Lakes', false, 'Blakely Mountain Dam'],
          [36, 'Ban Johnson Field', 'The Ballfields', false, '1894'],
          [43, 'Goat Rock', 'Happy Hollow', false, 'ozone filtration'],
          [50, 'Velda Rose', 'Park Avenue', false, 'hotel boom'],
        ];
        for (const [nodeId, stopName, distName, expectBlurb, snippet] of checks) {
          await t.game('setState', { trail: { phase: 'roll', players: [{ node: nodeId }] }, question: null });
          await t.waitFrames(2);
          const cap = await page.locator('#panel .here figcaption').innerText();
          t.expect(cap.includes(stopName) && cap.includes(distName), `art=${art} node ${nodeId} names ${stopName} / ${distName} (${cap})`);
          t.equal(cap.includes(snippet), expectBlurb, `art=${art} node ${nodeId} blurb presence=${expectBlurb} (${cap})`);
        }

        // 5. Passport explicitly identifies Quapaw Baths, Arlington Hotel, Lake Ouachita, Whittington Park with their unmodified blurbs.
        await t.game('act', 'ui', 'passport');
        await waitFor(t, (s) => s.ui.modal === 'passport', 3000, 'passport open');
        const ppRows = await page.evaluate(() => [...document.querySelectorAll('#modal .passport .stamp')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()));
        t.equal(ppRows.length, 8, `art=${art} Passport lists all 8 districts`);
        t.expect(ppRows[0].includes('Bathhouse Row') && ppRows[0].includes('Quapaw Baths · 1922 · the widest front on the Row, under a tile dome'),
          `art=${art} Passport binds 1922 dome blurb explicitly to Quapaw Baths (${ppRows[0]})`);
        t.expect(ppRows[2].includes('Central Avenue') && ppRows[2].includes('Arlington Hotel · 1924 · at the north end of Central Avenue'),
          `art=${art} Passport binds 1924 date explicitly to Arlington Hotel (${ppRows[2]})`);
        t.expect(ppRows[4].includes('Lake Ouachita · Blakely Mountain Dam, 1948–53'),
          `art=${art} Passport binds Lakes blurb to Lake Ouachita (${ppRows[4]})`);
        t.expect(ppRows[5].includes('Whittington Park · Ballpark from 1894 · Ruth’s long homer, 1918'),
          `art=${art} Passport binds Ballfields blurb to Whittington Park (${ppRows[5]})`);
        // Same-name districts avoid redundant "Bridge Street · About 98 ft" prefix.
        t.expect(!ppRows[1].includes('Bridge Street · About 98 ft') && ppRows[1].includes('About 98 ft — the shortest parade route'),
          `art=${art} Passport avoids duplicating same-name Bridge Street (${ppRows[1]})`);
        await t.game('act', 'ui', 'close-modal');
        await waitFor(t, (s) => s.ui.modal === null, 3000, 'passport closed');

        // 6. Trail Record Passport journal preserves Quapaw Baths stamp association and unmodified blurb.
        await t.game('scene', 'record');
        await waitFor(t, (s) => s.scene === 'record', 3000, 'record scene');
        const journalRow = await page.locator('#scene-record .jpage.got').first().innerText();
        t.expect(journalRow.includes('Bathhouse Row') && journalRow.includes('Quapaw Baths stamp') && journalRow.includes('1922 · the widest front on the Row, under a tile dome'),
          `art=${art} Journal keeps Quapaw Baths stamp & unmodified blurb (${journalRow})`);

        // 7. Help retains AI credit line without inventing dates.
        await t.game('scene', 'help');
        await waitFor(t, (s) => s.scene === 'help', 3000, 'help scene');
        const helpText = await page.locator('#scene-help .help-card').innerText();
        t.expect(helpText.includes('Art: painted with AI image tools for this game.'), `art=${art} Help keeps exact AI credit`);
        t.expect(helpText.includes('Cold spring: free ride between Bridge Street and Happy Hollow'), `art=${art} Help lists Cold spring`);
        t.expect(helpText.includes('Steam vent: free ride between Display Spring and Creek mouth'), `art=${art} Help lists Steam vent`);
      }
      if (phone) await page.setViewportSize({ width: 390, height: 844 });
    },
  },

  {
    name: 'W3-S3-07 w6s2-right-subject: 13-47 cold spring and 3-30 thermal vent preserve separate facts, endpoints, Ride/Stay, sound on/off, and Classic default',
    async run(t) {
      const page = t.page;
      for (const sound of [true, false]) {
        await page.mouse.click(5, 5);
        await soloGame(t, { players: [H1], target: 4, seed: 44, settings: { timer: 0, motion: 'reduced', theme: 'light', sound, softSteam: false, seenCoach: true } });
        const st0 = await t.state();
        t.equal(st0.settings.softSteam, false, `sound=${sound} Classic steam preset stays default`);

        const geo = await t.game('act', 'geo');
        t.equal(geo.thermalVents, [3, 30], 'thermal pair is 3-30');
        t.equal(geo.coldSpringPair, [13, 47], 'cold spring pair is 13-47');
        for (const id of [13, 47]) {
          const n = geo.nodes[id];
          const hasSteam = geo.steamSources.some(([x, y]) => Math.hypot(x - n.x, y - n.y) < 1);
          t.equal(hasSteam, false, `node ${id} has zero thermal steam source`);
        }

        // Test both ends of 13-47: Stay and Ride.
        for (const [from, to] of [[13, 47], [47, 13]]) {
          await landOn(t, from);
          await phase(t, 'vent');
          const txt = await page.locator('#modal .mcard').innerText();
          t.expect(txt.includes('Cold spring ride'), `sound=${sound} ${from}->${to} title is Cold spring ride (${txt})`);
          t.expect(txt.includes('Home of a cold spring treated by ozone filtration'), `sound=${sound} ${from}->${to} carries exact cold-spring line`);
          t.expect(!txt.includes('143 °F') && !txt.includes('Ride the steam'), `sound=${sound} ${from}->${to} has no thermal/steam copy`);
          // Stay first
          await t.game('act', 'vent', false);
          await phase(t, 'roll');
          t.equal((await t.state()).trail.players[0].node, from, `sound=${sound} Stay at ${from} keeps player at ${from}`);
          // Ride next
          await landOn(t, from);
          await phase(t, 'vent');
          const beforeSteam = (await t.state()).audio.byKind?.steam || 0;
          await t.game('act', 'vent', true);
          await phase(t, 'roll');
          const after = await t.state();
          t.equal(after.trail.players[0].node, to, `sound=${sound} Ride from ${from} lands at ${to}`);
          t.equal(after.audio.byKind?.steam || 0, beforeSteam, `sound=${sound} cold spring ride never fires steam cue`);
        }

        // Test both ends of 3-30: Stay and Ride.
        for (const [from, to] of [[3, 30], [30, 3]]) {
          await landOn(t, from);
          await phase(t, 'vent');
          const txt = await page.locator('#modal .mcard').innerText();
          t.expect(txt.includes('Steam vent ride') && txt.includes('143 °F') && txt.includes('Bathhouse Row'),
            `sound=${sound} ${from}->${to} carries thermal fact (${txt})`);
          await t.game('act', 'vent', false);
          await phase(t, 'roll');
          t.equal((await t.state()).trail.players[0].node, from, `sound=${sound} Stay at ${from} keeps player at ${from}`);
          await landOn(t, from);
          await phase(t, 'vent');
          await t.game('act', 'vent', true);
          await phase(t, 'roll');
          t.equal((await t.state()).trail.players[0].node, to, `sound=${sound} Ride from ${from} lands at ${to}`);
        }
      }
    },
  },
];
