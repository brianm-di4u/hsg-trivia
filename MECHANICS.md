# MECHANICS — Valley of Vapors Trivia Trail

The core-mechanics foundation, built from the ideas in `SAMPLES.md` (state model after boardgame.io,
mulberry32 RNG, our own exact-step path search, a named-parameter WebAudio synth).

## 1. Architecture

```
src/index.html            page shell, DOM scenes, @inline directives for data and asset manifest
src/styles/main.css       theme tokens (from shared/design), layout, components, @import fonts.css
src/styles/fonts.css      inlined Kalam and Rye display/board fonts as data URIs (tools/build-fonts.mjs)
src/styles/art.css        painted-art cards, question banner, stamp slam, passport booklet, win hero
src/styles/feel.css       table feel, pawn plaques, notice lane, scroll cues, mobile/Android layout
src/js/util.js            mulberry32 RNG (public domain, bryc), FNV-1a hash32, math, easing, shuffle, dates
src/js/data.js            categories, eras, 608-question index, adaptive/landmark picker, timeline subset
src/js/board.js           70-node board graph from data/board-geo.json: districts, journal facts, hops(), reachable()
src/js/assets.js          manifest-gated WebP loader (new Image() + decode(), single-settlement fallback, ?art=0)
src/js/art.js             palettes, vector tokens, category/space icons, portable roundRect(), passport stamps
src/js/render.js          Canvas 2D renderer: Day/Night/Dusk diorama or vector fallback, cache, plates, camera, FX
src/js/audiokit.js        generative WebAudio music & ambience scheduler, bus ducking, hold/release
src/js/music.js           score definitions (title, board, question, summit) and district ambience scenes
src/js/audio.js           WebAudio SFX presets, soft-clip master bus, room high-pass delay, seeded audioRender()
src/js/voices.js          voiced opponent lines (AI_LINES) for six named travelers across six events
src/js/game.js            Trail Game rules engine, ticket economy (ECON), AI decision engine, trip duration model
src/js/quiz.js            Quick 10, Era Express (deterministic skill-tier ladder) and Daily Challenge
src/js/record.js          pure Trail Record data & intent rules: stats, 16 achievements, titles, covers, journal
src/js/save.js            intent-scoped localStorage store (hs-trivia-v1), conflict & newer-save guards, restore
src/js/scores.js          optional same-origin hosted scores adapter (hsg-scores-v1; zero network requests)
src/js/ui.js              DOM scenes, turn panel, modals, Passport & Trail Record, serialized ARIA live region
src/js/main.js            boot, rAF loop, save/load wiring, keyboard/pointer/gamepad input, Android guard, __game
data/questions.json       audited question bank (608 questions) → inlined as QUESTIONS
data/timeline-lite.json   confirmed timeline events (7 eras, 348 events; sensitive history excluded) → inlined as TIMELINE
data/board-geo.json       projected 70-node board coordinates, edges, labels and anchors → inlined as BOARD_GEO
assets/manifest.json      manifest of the 37 shipped WebP assets in assets/ → inlined as ASSET_MANIFEST
```

Build & verification commands (`package.json`):
- `npm run build` (`node shared/tools/inline.mjs .`) → `index.html` (one self-contained HTML file loading only local WebP files listed in `assets/manifest.json`; zero network requests).
- `npm run build:check` (`node tools/check-build.mjs`) — verifies committed `index.html` is byte-identical to a fresh deterministic build from `src/`.
- `npm run check:file-url` (`node tools/check-file-url.mjs`) — verifies offline `file://` launch and all 37/37 manifest WebPs across desktop and mobile viewports (wired as a blocking CI step).
- `npm run sim` (`node tools/econ-sim.mjs 200 1,6,8 --check && node tools/lead-sim.mjs 400 2p --check`) — checks Trail economy and 2-player Final Lap balance guardrails.
- `npm test` (`node shared/test-harness/run.mjs .`) — runs the Playwright + Node test suite.

The inliner resolves imports as snapshots (`const {a} = __mN`), so modules export only constants,
functions and objects that are mutated in place (`G`, `view`, `ui`, `ART`), never reassigned `let` bindings.

Data & asset tools: `tools/make-timeline-lite.mjs`, `tools/apply-audit.mjs`, `tools/write-audit-log.mjs`,
`tools/build-fonts.mjs`, `tools/distractor-ladder.mjs`, `tools/before-after.mjs`, `tools/econ-sim.mjs`,
`tools/lead-sim.mjs`, `tools/check-build.mjs`, `tools/check-file-url.mjs`, and `tools/map/*`.

## 2. Game loop and timing

- One `requestAnimationFrame` loop (`src/js/main.js`), canceled when the page is hidden (`visibilitychange` /
  `pagehide`) and resumed when visible. Animation `dt` is clamped to 50 ms (`0.05 s`); the answer timer uses
  wall-clock delta `tdt` capped at 0.5 s so slow devices stay accurate without draining across hidden tabs.
  Game logic is event-driven (no fixed tick needed: it is a turn-based game).
- Animations (`src/js/render.js`): token walk hops (`170–320 ms` scaled by edge length and AI pace), six distinct
  special-transit profiles (`thermal`, `coldSpring`, `trolley`, `express`, `warp`, `summitReturn`), camera pans,
  destination-ring suspense fade (`DEST_DELAY_S = 0.25 s`, `DEST_FADE_S = 0.15 s`), stamp slam (`STAMP_CONTACT_S = 0.3025 s`),
  Bourdon steam-gauge spin, and a pooled particle system (`MAX_PARTICLES = 120`).
  `isIdle()` is true when `!view.dirty`, `paintedRev >= rev`, `!view.lost`, `!isAnimating()`, `camSettled()`,
  `!artBusy()`, and (unless reduced motion) the modal/reveal/answer transition settle windows have elapsed.
- `prefers-reduced-motion` (or `Settings → Motion: Reduced`; explicit `Motion: Full` overrides OS reduced motion
  via `body.motion-full`) snaps hops to 0 ms, disables camera easing and steam/confetti bursts, and shortens
  transitions to 0 ms.
- AI "thinking" uses pause-aware managed timers (`later()` in `src/js/game.js`) scaled by `AI_PACE` (`normal` /
  Relaxed `1.0×`, `brisk` `0.55×` default for fresh profiles, `fast` `220 ms` cap). Pausing preserves the already
  selected `aiPlan` and remaining delay without re-rolling decisions.
- Question timer: counts down in `frameStep()` while an unanswered human question is open and unblocked
  (`0` = Off; choices `0 / 10 / 20 / 30 s`). Timeout counts as a wrong answer. Solo quizzes lock their starting
  timer for the run; Trail Game marks `timerMixed: true` on mid-trip timer edits.

## 3. State model (one serializable object)

```js
state = {
  v: 1, scene: 'title',               // title|setup|game|quiz|era|results|help|settings|win|record
  mode: null,                         // 'trail'|'quick'|'era'|'daily'
  rngSeed,                            // seed number; live mulberry32 state is G.rng.state
  settings: {
    sound, effects, music, ambience, softSteam, haptics, volume,
    timer, motion, textScale, theme, passScreen, aiSpeed, seenCoach
  },
  asked: [ids],                       // questions used across visits/session (seeded from save.seen, up to 400)
  trail: {
    target: 6, qdiff: 'adaptive',     // target: 4|6|8; qdiff: relaxed|adaptive|expert
    timerStart: 30, timerMixed: false,
    round: 1, turn: 0,
    phase: 'roll',                    // pass|roll|choose|moving|landed|stuck|skipped|question|feedback|
                                      // vent|wager|order|orderResult|warp|postcard|jury|summit|over
    roll: null, rollSeq: 0, rerolled: false, dests: [{ node, path }], sel: 0,
    players: [{
      id, name, persona, kind: 'human'|'ai', level: 'easy'|'medium'|'hard', shape, color,
      node, stamps: [cat], tickets, rerolls, skill, skip, correct, answered,
      catStats: { cat: [c, n] }, streak, lap, ascentSteep, ascentPrep
    }],
    pending: null,                    // active space prompt payload (vent, wager, order, warp, postcard, jury, summit)
    log: [string],                    // up to 30 recent lines
    winner: null, lapBell: false, final: null, lastTurnAt
  },
  question: {
    id, category, difficulty, era, text, choices: [4], correctIndex, chosen, correct,
    removed: [], timeLeft, timeMax, purpose, explanation, source, sourceUrl, confidence, hadStamp
  },
  quiz: {
    kind, era, date, idx, total, score, streak, bestStreak, skill,
    results: [{ id, correct, points, difficulty }], ids: [id], timer, practice, visitOnly, done
  }
}
```
Static data (board geometry, question bank, timeline, asset manifest) is never stored in `state`; nodes are referenced by id.

## 4. Rules engine (`src/js/game.js`)

Turn state machine (`trail.phase`):

```
pass? → roll ──(roll gauge 1–6)──▶ choose ──(pick dest)──▶ moving ──▶ resolve(space)
   ▲      │ trolley (2 tickets) / express (6 tickets or free Final Lap) ────┘    │
   │      └ skip (Grand Jury) ──▶ skipped ─────────────────────────────────────┐ │
   └──────────────── endTurn ◀── feedback/postcard/landed/stuck/vent/warp/order ◀┘
```

- `reachable(from, steps, eligible)` in `src/js/board.js`: depth-first search over the 70-node graph without
  revisiting a node. Each entered node costs `node.cost` (`1`, or `2` on steep Short Cut nodes 63–64); destinations
  have path cost equal to `steps` exactly, **or** reach `TOWER` (node 69, absorbing leftover steps). Entering
  `SPUR_ENTRY` (node 60) from `TRAILHEAD` (node 6) requires `stampCount(p) >= target`. `hops(from, to, eligible)`
  computes weighted shortest distance via Dijkstra.
- Space resolution (`resolve()` in `src/js/game.js`):
  - `cat`: district-category question (`+1 / +2 / +3` tickets for easy / medium / hard).
  - `landmark`: landmark question (prefers place-specific `PLACE_RES` matches within the chosen difficulty);
    correct → district stamp (if uncollected) + `2` tickets.
  - `vent`: thermal steam vent pair (`Display Spring vent` ↔ `Creek mouth vent`) or cold spring pair
    (`Bridge Street spring` ↔ `Happy Hollow Cold Spring`) ride offer.
  - `wager`: Post Time at Oaklawn. Usual cap is `min(tickets, max(5, min(10, floor(tickets * 0.25))))`;
    on a Grand Tour (`target === 8`), a traveler may stake the full hoard. Correct hard answers pay `2×`
    the wager (`1×` on easy/medium); pledged tickets are reserved out of `freeTickets()` until settlement.
  - `warp`: order three undated events (`ORDER_MIN_GAP = 5` years, drawn from adjacent non-ancient eras);
    success → choose an uncollected landmark (or Grand Promenade trailhead once eligible) and answer its question.
  - `postcard`: `+1` ticket and a timeline fact.
  - `jury`: History question; wrong → skip next turn.
  - `trolley` / `start`: auto-ends on landing; on a later turn's `roll` phase, may ride to any other trolley stop
    for `2` tickets (ends turn).
  - `trail` (Mountain Spur): once per ascent, first landing on Short Cut (`steep`) asks a strict hard `steepClimb`
    footing question (right on node 63 strides uphill to node 64; right on node 64 grants `+1` ticket; wrong has no
    knockback) and first landing on non-steep spur trail asks a `spurPrep` question (`+1` ticket on right; no
    knockback on wrong). Subsequent trail landings log remaining points and auto-end.
  - `tower`: Summit vane picks one of eight categories (humans get `1` redraw via `SUMMIT_REDRAWS = 1`), then
    draws a strict `hard` question (recycling only that category's hard pool if exhausted). Correct → win.
    Wrong or timeout → keep all stamps, return to Grand Promenade trailhead (node 6), reset per-ascent spur flags,
    and lose `1` ticket if any remain. The climb from the trailhead costs `8` movement points (`3` to Trail Fork +
    `5` via either Short Cut or Peak Trail).
- Ticket actions (`ECON` in `src/js/game.js`):
  - Starting balance: `3` tickets (`START_TICKETS`).
  - Lifeline (50/50): `2` tickets (`4` at the Summit), removes two wrong choices, once per question, paid from
    uncommitted `freeTickets()`.
  - Re-roll: escalating per-trip cost `[1, 2, 3, 4]` (`REROLL_COSTS`), once per turn in `choose`.
  - Express ticket: `6` tickets (`EXPRESS_COST`) in `roll` to jump directly to the nearest missing landmark and
    answer its question.
  - Final Lap: when the first traveler reaches `target` stamps, the Final Lap bell rings (`lapBell = true`) and
    each trailing rival receives `3` free Express rides (`FINAL_LAP_EXPRESS = 3`, usable for missing landmarks or,
    once qualified off-spur, a free ride to Grand Promenade trailhead).

## 5. Questions and adaptive difficulty (`src/js/data.js` & `src/js/quiz.js`)

- Indexed by id, category, era and difficulty at boot (`608` questions: `576` `confirmed`, `32` `claim`, `0` `summary`).
- `pickQuestion(rng, asked, opts)` (`src/js/data.js`):
  1. In Trail Game, `questionSkill(p)` maps human `p.skill` ∈ `[0.05, 0.95]` (start `0.35`) through trip difficulty
     `QDIFF` (`relaxed`: `0.5s`, `adaptive`: `s`, `expert`: `0.5s + 0.5`) while AI seats (`p?.kind === 'ai'`) stay on
     adaptive `clamp(p.skill, 0, 1)`, then samples target difficulty from `easy = (1 − s)²`, `medium = 2s(1 − s) + 0.1`,
     `hard = s²` (unless `difficulty` is forced; `summit` and `steepClimb` set `strict: true, difficulty: 'hard'`).
     In Quick 10 and Era Express, `quizDifficulty(skill)` (`src/js/quiz.js`) uses deterministic skill thresholds
     (`< 0.42` easy, `< 0.65` medium, `>= 0.65` hard) so identical accuracy sequences share identical ladders.
  2. Excludes `state.asked` and active-run `exclude`; prefers place-specific landmark matches (`PLACE_RES`) inside
     the chosen difficulty before falling back within the same category. When a pool is exhausted, only that pool's
     ids are recycled.
  3. Choices = answer + 3 distractors, shuffled with the RNG; `correctIndex` stored.
- Skill update (`updateSkill()` in `src/js/data.js`): correct → `s += 0.12·(1 − s)·w`, wrong → `s −= 0.12·s·(2.4 − w)`,
  where `w = 1` (easy), `1.4` (medium), `1.8` (hard), clamped to `[0.05, 0.95]`.
- Confidence flags: `claim` items show a "Local claim" badge with keyboard/touch accessible provenance; `confirmed`
  items have no badge. Every feedback card displays the explanation and `Source: <source name>` (no live links).
- Daily Challenge (`src/js/quiz.js`): 7 date-seeded confirmed questions across 7 distinct categories ramping
  `easy × 2 → medium × 3 → hard × 2`, excluding dated (`isDated()`) and `DAILY_HELD_OUT` entries.

## 6. AI (`src/js/game.js` & `src/js/voices.js`)

| Level | Base accuracy (`AI_ACC`) easy / medium / hard | Movement & travel | Wager & hints |
|---|---|---|---|
| Easy | 72% / 52% / 32% | random legal move 15% of turns (`AI_EASY_RANDOM_MOVE`), else greedy; paid Express at 30% with `>= 11` tickets & `>= 4` hops | wager 1 (+surplus); 50/50 on `core` prompts keeping `>= 2` (+2 non-landmark) |
| Medium | 80% / 60% / 40% | greedy; re-rolls 20% off-spur when best score `< 15` (keeping `>= 6`); paid Express 40% base (75% behind, 20% ahead, `>= 4` hops) | wager up to 2 (+surplus when behind); 50/50 on `key` prompts keeping `>= 4` |
| Hard | 82% / 63% / 43% | greedy; always re-rolls `< 15` (keeping `>= 3`); always takes paid Express when affordable | wager up to 4 (+1 when behind); 50/50 on Summit & hard landmarks |

- Six named personas (`AI_PERSONAS` in `src/js/game.js`, dialogue in `src/js/voices.js`): *Doc Vapor*, *Miss Promenade*,
  *The Professor*, *Ticket Taker*, *Trail Boss*, and *Lady Tufa*. Each non-even persona has two strong and two weak
  categories (`±10%` `AI_PERSONA_SWING` on accuracy and `+6` `AI_PERSONA_STEER` on category-space routing);
  *The Professor* is even across all categories. A seat retains its `persona` even if renamed.
- Greedy destination score (`scoreDest(p, node)`): Tower `1000` (if eligible); uncollected landmark `120` (if not
  eligible); Grand Promenade trailhead `120` (if eligible); spur progress `200 − hops(node, TOWER) * 10` (`±4` on
  node 63 by `ascentSteep`); Time Warp `60` (or up to `55` when eligible); vent `45` (or `15 + gain * 6` when
  eligible) when partner reduces `goalHops()`; trolley up to `48` on `gain >= 3`; Post Time `25` (if tickets `>= 3`
  and not eligible); postcard `20`; category `15` (`+6` persona steer); Grand Jury `−40`; minus
  `goalHops * (eligible ? 6 : 2)`.
- All levels use free Final Lap Express rides (`p.lap > 0`), ride vents/trolleys when `goalHops()` improves, answer
  Summit questions at `0.9×` accuracy (`acc + (1 − acc) / 2` after a 50/50), and resolve Time Warp ordering at their
  medium base accuracy.

## 7. Input

- **Mouse/touch:** click or tap highlighted board destinations or panel buttons; hover, tap or long-press spaces to
  inspect (`spaceLabel()`); drag to pan and toggle Close-up / Whole map (`#btn-zoom`; viewports `< 700 px` default
  to `follow` camera at `1.9×` under `600 px` and `1.6×` otherwise, focus-panning onto off-screen selected routes).
- **Keyboard:** `Space`/`R`/`Enter` roll · `←/→/↑/↓` or `Tab` cycle destinations (`1–9` direct pick) · `R` re-roll in
  `choose` · `1–4` or `A–D` answer · `F` 50/50 · `T` trolley · `E` express · `S` spin Summit vane again · `Y`/`N` vent ·
  `0–9`/`A` wager · `P` passport (blocked during unanswered Trail `question` and `order` prompts) · `Z` zoom (also
  active inside docked `trolley` / `routes` pickers) · `Esc` menu/close · `?` help · `M` mute. Includes a 250 ms
  double-tap guard (`KEY_GUARD_MS`) and fresh-question/list autofocus guard.
- **Gamepad:** standard layout polling (`pollPad()` / `PAD_KEYS` in `src/js/main.js`) maps D-pad/stick to arrows,
  `A` to Enter, `B`/`Start` to Escape, `X` to `R`, `Select` to `P`, shoulders to `F`, and `A/B/X/Y` to choices `A–D`
  on open questions.
- **ARIA live region (`#live`):** serialized through a single managed timer queue in `UI.announce()` (`src/js/ui.js`)
  alongside persistent `<span data-storage>` and `<span data-newer>` status notices.

## 8. Rendering

- Canvas 2D board, world `1000 × BOARD_H` (`BOARD_H = 850.94`, `BOARD_SQUASH = 0.7071` from `data/board-geo.json`,
  fallback `900`), scaled by `Math.min(2, devicePixelRatio || 1)`.
- Base art: painted Day and Night valley dioramas (`assets/board-day[-lo].webp`, `board-night[-lo].webp`) with
  optional progressive Day-to-Dusk blending (`DUSK_AT_STAMPS = 0.55`, `DUSK_AT_SUMMIT = 0.85`), degrading cleanly
  to the procedural vector board when `?art=0` or if an asset fails to decode.
- Layer 1 (cached offscreen canvas, rebuilt on settled resize, theme/dusk step, font/art load, or context restore):
  base map, route paths, spaces with icons, district scroll plates (with collision clearance), and vector tower fallback.
- Layer 2 (every frame): destination highlights (pulsing rings, numbered badges, travel marks), ambient life
  (feathered clouds, streetcar, racehorse, boats, steam wisps), tokens (sculpted WebP pawns or vector shapes with
  compact multi-seat stagger), speech bubbles, tooltips, and pooled particles. All canvas rounded rectangles use
  the portable `roundRect()` helper in `src/js/art.js`.
- Camera: `fit` (whole map) or `follow` (zoomed on active token / focused route), with Android `--edge-guard` margins
  and smooth easing.
- DOM over canvas for topbar, turn panel, scenes, fixed non-reflowing notice lane (`#toast`), and modals (with
  `#panel.inert` isolation under blocking centered modals).

## 9. RNG

mulberry32 (`src/js/util.js`), state = one uint32 in `G.rng.state`; every random choice (rolls, picks,
shuffles, AI) goes through it, so `seed(n)` makes a game reproducible. Resuming a saved trip fresh-seeds
`G.rng` so future rolls do not replay across reloads. Daily Challenge uses a separate RNG seeded from the
date string hash (`hash32('hs-trivia-daily:' + date)` and `hash32(date + id)` for choice order), so it never
disturbs the main stream.

## 10. Save format (`src/js/save.js` & `src/js/record.js`)

`localStorage['hs-trivia-v1']` (all access wrapped in try/catch; the game runs without storage):
```js
{
  v: 1,
  settings: { /* sound, effects, music, ambience, softSteam, haptics, volume, timer, motion, textScale, theme, passScreen, aiSpeed, seenCoach */ },
  best: { quick: 0, era: { id: score } },
  bestMeta: { quick: { right, total, timer } | null, era: { id: { right, total, timer } } },
  daily: { last: 'YYYY-MM-DD', streak: 0, results: { 'YYYY-MM-DD': { score, right, marks } }, started: { 'YYYY-MM-DD': true } },
  seen: [ids],                        // up to 400 recent question ids across visits
  stats: { games, wins, byLevel, cat, bestStreak, stamps, summits, fastest, stars },
  quizCat: { cat: [right, total] },   // solo quiz category accuracy (present once a solo quiz finishes)
  ach: { id: 'YYYY-MM-DD' },
  profile: { title, cover },
  journal: { districtKey: 'YYYY-MM-DD' | 'before' },
  trail: <state.trail snapshot or null>,
  asked: [ids],                       // up to 300 active-trip question ids
  rng: uint32,
  trailGeneration: '<uuid>'
}
```
- Saves written by a newer version (`v > 1`) are detected by `isNewerSave()`, left byte-intact (never overwritten
  or quarantined), and surfaced via a persistent notice while the visit plays in memory.
- Corrupted `v: 1` or unreadable JSON is quarantined once to `hs-trivia-v1.bad` before resetting to defaults.
- Trail checkpoints save on trip start, human decision/open-question checkpoints, post-answer resolution, turn end,
  and page hide/leave, using `trailGeneration` to prevent another tab's trip from being overwritten silently.

## 11. `window.__game` hooks

- Core hooks: `seed(n)`, `getState()`, `setState(s)`, `isIdle()`, `scene(name)`, `newGame(opts)`, `act(name, ...args)`
  (see `DEV-PLAN.md` §3 and `src/js/main.js`).
- Diagnostic & probe hooks: `destAlpha(age)`, `resizeSettle(ms)`, `audioList()`, `audioRender(...)`,
  `audioState()`, `cue(name, opts)`, `coachTexts(input)`, `voices()`, `tripMinutes(seats, target, speed)`,
  `fpsFrames()`.
- `backGuard(opts)` returns the Android Back guard `{android, armed, onEntry, live, arms, caught}`;
  `opts.android` turns the Android behaviour (the guard, the `html.android` edge insets and the board's edge margin)
  on or off; `opts.arm` arms it now if a trip or a quiz is in progress.
- `canvasLoss()` returns the board canvas's context-loss state `{lost, recoveries, cache}`.
- `getState().ui` also exposes live motion, audio, focus, modal, and crash-dialog diagnostics (`crash`, `waits`,
  `aiPlan`, `motion`, `travelPreview`, `keyGuard`).
