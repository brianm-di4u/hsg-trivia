// Boot, main loop, save/load, input wiring and the window.__game test hooks.
import { makeRng, deepMerge, todayISO, canVibrate } from './util.js';
import { BANK, CAT, getQ } from './data.js';
import { NODES, ADJ, START, TOWER, TRAILHEAD, TROLLEYS, LANDMARK, VENT_PAIRS, THERMAL_VENTS, COLD_SPRING_PAIR, SPUR_ENTRY, BOARD_W, BOARD_H, BOARD_SQUASH, GEO_META, stampCount, hops } from './board.js';
import * as Game from './game.js';
import { G } from './game.js';
import * as Quiz from './quiz.js';
import * as R from './render.js';
import * as UI from './ui.js';
import { ui } from './ui.js';
import { sfx, cancelCues, cancelAnswerCues, setAudio, unlockAudio, audioStats, setSoundscape, setAudioPaused, setAudioHostHold, audioList, audioRender, audioInfo, beginResultCadence, cancelResultCadence, activeResultCadence, onResultCadenceEnd, RESULT_OUTGOING_FADE } from './audio.js';
import { ART } from './assets.js';
import { createSaveStore, validTrail, restoreDecision, repairTrailCosmetics, SEEN_MAX } from './save.js';
import { scores, randomId } from './scores.js';

const $ = (s) => document.querySelector(s), on = (el, e, f, o) => el?.addEventListener?.(e, f, o), ms = () => performance.now();
const SAVE_KEY = 'hs-trivia-v1';
// Android browsers turn a swipe in from either side edge into Back (see --edge-guard in feel.css and the Back guard below).
const IS_ANDROID = /Android/i.test(navigator.userAgent || '');
const DEFAULT_SETTINGS = { sound: true, effects: true, music: true, ambience: true, softSteam: false, haptics: true, volume: 0.7, timer: 30, motion: 'auto', textScale: 1, theme: 'auto', passScreen: true, aiSpeed: 'normal', seenCoach: true }; // aiSpeed 'normal' is what a save from before the setting existed meant; a new profile starts at Brisk (see baseSettings)
// What a setting is when the save does not name it: a new profile gets the Brisk AI speed, an older save keeps Normal. An unknown speed falls back to Brisk.
// seenCoach: only a brand-new profile is a newcomer who gets the first-run tips; a save that has no such key is an older player's.
const baseSettings = () => ({ ...DEFAULT_SETTINGS, aiSpeed: G.save.fresh ? Game.DEFAULT_AI_SPEED : DEFAULT_SETTINGS.aiSpeed, seenCoach: !G.save.fresh });
// S6-06: every setting read from the save is checked before it is used; one that is the wrong type or outside what the Settings screen offers falls back to
// what it would be without the save (a hand edit or another build must not leave the Settings screen unreadable: text size 0 or 50 would).
const CHOICES = { timer: [0, 10, 20, 30], motion: ['auto', 'full', 'reduced'], textScale: [1, 1.15, 1.3], theme: ['auto', 'light', 'dark', 'dusk'] };
const validSettings = (s) => {
  const base = baseSettings(), out = { ...s };
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    const d = DEFAULT_SETTINGS[k], v = s[k];
    if (CHOICES[k]) out[k] = CHOICES[k].includes(v) ? v : base[k];
    else if (k === 'volume') out[k] = typeof v === 'number' && v >= 0 && v <= 1 ? v : base[k]; // (NaN and Infinity are not in 0..1)
    else if (k === 'aiSpeed') out[k] = Object.keys(Game.AI_PACE).includes(v) ? v : Game.DEFAULT_AI_SPEED;
    else if (typeof d === 'boolean') out[k] = typeof v === 'boolean' ? v : k === 'seenCoach' || k === 'haptics' ? true : base[k]; // (a save without seenCoach is an older player's; haptics are on)
  }
  return out;
};

// ---------- save ----------
G.save = createSaveStore({ onNewer() {
  UI.announceNewerSave(true);
  if (G.state) UI.update();
}, onConflict() {
  ui.saveConflict = true;
  UI.announce('The saved trip changed in another tab. This trip will not overwrite it.');
  if (G.state) UI.update();
} });
G.today = () => (window.__TEST_DATE__ || todayISO());

// Say so once when saving stops working (and again if it works, then fails again). The notice itself is drawn by ui.js.
let saveWarned = false;
function noted(result) {
  if (saveWarned !== !G.save.ok) {
    saveWarned = !G.save.ok;
    UI.announceStorageFailure(saveWarned);
  }
  return result;
}

// The last turn-start snapshot handed to the save store, kept so a failed write can be retried when the page is hidden.
let turnSnap = null;
let deferredFinishEarned = [];
const RECOVERY_NOTES = {
  'trail-conflict': 'Recovery could not save your trip because another tab changed the saved trip.',
  'newer-save': 'Recovery could not save your trip because the saved game comes from a newer version.',
  'storage-unavailable': 'Recovery could not save your trip while browser storage is unavailable.',
};
function reportRecoveryFailure(reason) {
  const msg = RECOVERY_NOTES[reason] || 'Recovery could not save your trip. The last confirmed save was left intact.';
  ui.recoveryNote = msg;
  UI.update();
  if (!ui.saveConflict) UI.notice(msg);
}
function commitSnapshot(extra) {
  if (!turnSnap) return { ok: false, reason: 'uncertain-recovery' };
  const payload = extra ? { ...turnSnap, ...extra } : turnSnap;
  const r = noted(applyCommittedSettings(G.save.commitTrail(payload)));
  if (r.ok) {
    const deferFinish = !!payload.finish && G.state.scene === 'game' && (G.state.trail?.phase === 'feedback' || G.state.trail?.phase === 'over');
    const delayMs = payload.finish ? 0 : (payload.toastDelayMs || 0);
    if (payload.recovery) {
      turnSnap = null;
      if (ui.recoveryNote) { ui.recoveryNote = null; UI.update(); }
    } else {
      turnSnap.expected = G.save.trailGroup();
      delete turnSnap.events;
      delete turnSnap.toastDelayMs;
    }
    if (payload.finish) {
      G.lastRecord = r;
      // Only a confirmed human finish can supply a comparison. Its ephemeral
      // identity and dimensions are frozen before the saved trip clears.
      if (payload.finish.won && payload.finish.rankable !== false && !G.save.newer) {
        r.runId = randomId(globalThis.crypto);
        r.snapshot = Object.freeze({
          board: 'trail',
          value: payload.finish.rounds,
          dimensions: Object.freeze({
            stamps: String(payload.finish.target),
            difficulty: payload.finish.difficulty,
            table: payload.finish.table,
            timer: payload.finish.timer,
          }),
          runId: r.runId,
        });
      }
      if (G.state.scene === 'win' && G.state.trail?.phase === 'over') {
        scores.finish(G.state.trail, { lastRecord: G.lastRecord });
        UI.update();
      }
    }
    if (r.earned?.length) {
      if (deferFinish) {
        for (const id of r.earned) if (!deferredFinishEarned.includes(id)) deferredFinishEarned.push(id);
      } else {
        UI.toastAchievements(r.earned, { delayMs });
      }
      if (r.earned.includes('journal-full')) ui.journalCeremony = true; // played when the journal is next opened
    }
    if (G.state.scene === 'record' || G.state.scene === 'title') UI.update();
  } else {
    if (r.reason === 'storage-unavailable' && G.save.pending.trail && turnSnap) {
      turnSnap.expected = G.save.expectedTrailGroup();
      if (G.save.pending.trail.payload?.events?.length) {
        turnSnap.events = G.save.pending.trail.payload.events.map((it) => ({ ...it }));
      }
    } else if (r.reason === 'trail-conflict' && turnSnap) {
      delete turnSnap.events;
      delete turnSnap.toastDelayMs;
    }
    if (payload.recovery && !extra && r.reason !== 'storage-unavailable') {
      turnSnap = null;
      reportRecoveryFailure(r.reason);
    }
  }
  return r;
}
function saveTrail({ afterAnswer = false, inQuestion = false, decision = false, warpEarned = false, terminal = false, finish = null, events = null, toastDelayMs = 0 } = {}) {
  const t = G.state.trail; if (!t) return;
  // inQuestion: a human's open question is stored as it stands (question, choice order, time left), so Continue returns to it.
  const snap = terminal || t.phase === 'over' ? null : JSON.parse(JSON.stringify(
    inQuestion ? { ...t, question: G.state.question }
      : warpEarned ? { ...t, phase: 'warp', pending: { kind: 'warp', options: Game.warpOptions() } }
      : decision ? t
      : { ...t, phase: 'roll', roll: null, dests: [], pending: null }
  ));
  if (snap && afterAnswer) {
    // Saved right after an answer scores: store the state endTurn will reach (the next player's turn), so that reloading
    // neither re-asks the question nor undoes the result. A missed Summit question sends the token to the trailhead.
    const curSnap = snap.players[snap.turn];
    if (G.state.question && G.state.question.purpose === 'summit') { curSnap.node = TRAILHEAD; curSnap.ascentSteep = false; curSnap.ascentPrep = false; }
    else if (G.state.question && G.state.question.purpose === 'steepClimb' && G.state.question.correct && curSnap.node === 63) curSnap.node = 64;
    snap.turn = (snap.turn + 1) % snap.players.length;
    if (snap.turn === 0) snap.round++;
  }
  const today = G.today();
  const datedEvents = Array.isArray(events) && events.length
    ? events.map((ev) => ({ ...ev, today: ev.today || today }))
    : null;
  turnSnap = { trail: snap, asked: G.state.asked.slice(-300), rng: G.rng.state, expected: G.save.expectedTrailGroup() };
  if (finish) turnSnap.finish = { ...finish, today };
  if (datedEvents) {
    turnSnap.events = datedEvents;
    if (toastDelayMs > 0) turnSnap.toastDelayMs = toastDelayMs;
  }
  return commitSnapshot();
}
// Leaving the page: record the time left on an open question, persist mixed-clock edits on any active turn, and retry a write that failed.
function saveOnLeave() {
  const q = G.state.question, t = G.state.trail;
  const inGame = underlyingScene() === 'game' && t;
  const live = inGame && Game.cur().kind === 'human';
  if (live && t.phase === 'question' && q && q.chosen === null) saveTrail({ inQuestion: true });
  else if (live && ['choose', 'stuck', 'summit', 'wager', 'jury', 'vent', 'order', 'warp'].includes(t.phase)) saveTrail({ decision: true });
  else if (inGame && t.phase !== 'over' && t.winner === null && t.timerMixed && !turnSnap?.trail?.timerMixed) {
    if (turnSnap?.trail) { turnSnap.trail.timerMixed = true; delete turnSnap.toastDelayMs; commitSnapshot(); }
    else if (live) saveTrail();
  }
  else retryUnsavedTrail();
}
function retryUnsavedTrail() {
  if (turnSnap && (G.save.pending.trail || G.save.pending.reservation)) {
    delete turnSnap.toastDelayMs;
    return commitSnapshot();
  }
  return null;
}
function saveQuiz(q) {
  if (q.practice || q.results.length !== q.total) return { ok: true }; // a practice Daily is not counted: nothing is saved (S6-18)
  const right = q.results.filter((r) => r.correct).length;
  const cats = {};
  for (const answer of q.results) {
    const category = getQ(answer.id)?.category;
    if (!category) continue;
    const pair = cats[category] || (cats[category] = [0, 0]);
    pair[1]++;
    if (answer.correct) pair[0]++;
  }
  const result = noted(applyCommittedSettings(G.save.commitQuiz({ cats, today: G.today(), kind: q.kind, era: q.era, date: q.date, score: q.score, total: q.total, timer: q.timer,
    right, marks: q.results.map((r) => r.correct ? '1' : '0').join('') })));
  if (result.dailyConflict) q.practice = true;
  if (result.ok && result.earned?.length) {
    q.earned = result.earned.slice();
    for (const id of result.earned) if (!deferredFinishEarned.includes(id)) deferredFinishEarned.push(id);
  }
  return result;
}

// ---------- settings ----------
const mq = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);
let appliedTheme = null;
function applySettings() {
  const s = G.state.settings;
  if (G.state.trail && G.state.trail.phase !== 'over' && G.state.trail.winner === null) {
    Game.noteTrailTimer(G.state.trail, s.timer);
    scores.tripTimer(G.state.trail, s.timer);
  }
  setAudio({ on: s.sound, volume: s.volume, effects: s.effects, music: s.music, ambience: s.ambience, softSteam: s.softSteam });
  const dark = s.theme === 'dark' || (s.theme === 'auto' && mq('(prefers-color-scheme: dark)'));
  document.body.dataset.theme = dark ? 'dark' : 'light';
  if (R.view.duskOn !== (s.theme === 'dusk')) { R.setDusk(s.theme === 'dusk'); R.requestArt(); }
  // setTheme throws the board cache away, so only call it when the resolved theme really changes (not on volume or mute).
  if (appliedTheme !== (dark ? 'dark' : 'light')) { appliedTheme = dark ? 'dark' : 'light'; R.setTheme(appliedTheme); R.requestArt(); UI.repaintIcons(); }
  const reduced = s.motion === 'reduced' || (s.motion === 'auto' && mq('(prefers-reduced-motion: reduce)'));
  if (reduced && !R.view.reduced && (pulsing || stampPending)) {
    if (typeof navigator.vibrate === 'function') try { navigator.vibrate(0); } catch (e) { /* a device may refuse cancellation */ }
    pulsing = false;
    stampPending = null;
  }
  R.setReduced(reduced);
  if (reduced) UI.settleGauge();
  document.body.classList.toggle('motion-full', s.motion === 'full');
  document.body.classList.toggle('reduced', reduced);
  const fs = (16 * s.textScale) + 'px', rs = document.documentElement.style;
  if (rs.fontSize !== fs) { rs.fontSize = fs; if ($('.qcard .answers')) UI.fitChoices(); }
  if (G.state && !ui.crash) syncSoundscape();
}

function syncSavedSettings() {
  Object.assign(G.state.settings, validSettings({ ...baseSettings(), ...G.save.data.settings }));
  applySettings();
}
function applyCommittedSettings(result) {
  if (result.ok) syncSavedSettings();
  return result;
}
function changeSettings(changes) {
  Object.assign(G.state.settings, changes);
  const result = noted(applyCommittedSettings(G.save.updateSettings(changes)));
  if (!result.ok) applySettings();
  return result;
}

// ---------- scenes ----------
function scene(name, opts = {}) {
  cancelBoardPress();
  if ((name === 'title' || name === 'win') && turnSnap?.finish) retryUnsavedTrail();
  if (name === 'results' && G.state.quiz) {
    scores.finish(G.state.quiz, { savedDaily: G.save.data.daily?.results?.[G.state.quiz.date], savedOk: G.save.ok && !G.save.newer });
  }
  if (name === 'win' && G.state.trail) {
    scores.finish(G.state.trail, { lastRecord: G.lastRecord, allowRetry: !!(turnSnap?.finish && G.save.pending.trail) });
  }
  const detour = name === 'settings' || name === 'help';
  if (detour && G.state && !['help', 'settings'].includes(G.state.scene)) {
    prevScene = G.state.scene;
    detourCam = prevScene === 'game' ? { mode: R.view.mode, manual: R.view.manual } : null;
  } else if (!detour) detourCam = null;
  if (activeResultCadence()?.scene !== name) cancelResultCadence();
  if (name !== 'win' && name !== 'results' && !detour) { deferredFinishEarned = []; UI.clearFinishToasts(); }
  if (name !== 'game' && !detour) {
    Game.stopAI();
    if (name !== 'win' && name !== 'results' && !opts.keepCues) cancelCues();
    if (R.view.journey || R.view.anims.length) R.resetTokens();
  }
  if (!detour && name !== 'game' && name !== 'quiz') { hostHeld = false; lastActKey = -1e9; }
  if (name === 'game' || name === 'quiz') { ui.recordBack = 'title'; ui.recordReturn = null; ui.setupBack = 'title'; ui.setupReturn = null; }
  const backdrop = name !== 'game';
  R.view.backdrop = backdrop;
  if (backdrop) { R.view.mode = 'fit'; const tw = R.towerTop(); R.view.backdropFocus = name === 'win' ? { x: tw.x - 40, y: tw.y + 20, at: 0.72 } : null; }
  else { R.view.mode = opts.cam?.mode || (R.view.w < 700 ? 'follow' : 'fit'); R.view.manual = !!opts.cam?.manual; }
  if (name === 'setup' && !ui.setup) ui.setup = null;
  UI.showScene(name);
  syncPause();
  syncSoundscape();
  if ((name === 'win' || name === 'results') && deferredFinishEarned.length) {
    const earned = deferredFinishEarned.splice(0);
    const cad = activeResultCadence();
    const delayMs = cad ? (cad.kind === 'consolation' ? 950 : 2200) : 0;
    UI.toastAchievements(earned, { delayMs, finish: true });
  }
  R.resize(); R.snapCamera(); R.requestArt();
  if (name === 'game' && !opts.noResume) Game.resume();
  if (!opts.prepare && BG.armed && !backGuardLive()) disarmBackGuard(); // the title, the results and the winner's page leave the history as it was
}
let prevScene = 'title', detourReturn = null, detourCam = null;
const underlyingScene = () => ['help', 'settings'].includes(G.state.scene) ? prevScene : G.state.scene;
const sceneEl = (name) => $('#scene-' + name);
const recordCaller = () => (ui.recordBack === 'win' && G.state.trail?.winner != null ? 'win' : ui.recordBack === 'results' && G.state.quiz?.done ? 'results' : 'title');
const setupCaller = () => (ui.setupBack === 'results' && G.state.quiz?.done ? 'results' : 'title');
function captureControl(sc) {
  const ae = document.activeElement;
  const scrollTop = sceneEl(sc)?.scrollTop || 0;
  const inTopbar = !!ae?.closest('#topbar');
  const inScene = !!ae?.closest('#scene-' + sc);
  const key = (inScene || inTopbar) && ae?.dataset?.key ? ae.dataset.key : null;
  const id = !key && (inScene || inTopbar) && ae?.id ? ae.id : null;
  return { scene: sc, scrollTop, key, id };
}
function restoreReturn(ret) {
  if (!ret || G.state.scene !== ret.scene) return false;
  const page = sceneEl(ret.scene);
  if (page && Number.isFinite(ret.scrollTop)) page.scrollTop = ret.scrollTop;
  let target = null;
  if (ret.key) {
    target = page?.querySelector(`[data-key="${CSS.escape(ret.key)}"]:enabled`)
      || $(`#topbar [data-key="${CSS.escape(ret.key)}"]:enabled`);
  } else if (ret.id) {
    const byId = document.getElementById(ret.id);
    if (byId && !byId.disabled && !byId.closest('[inert]')) target = byId;
  }
  if (target && target.getClientRects().length) {
    UI.revealControl(target);
    return true;
  }
  return false;
}
const clearQuiz = () => { const s = G.state; s.quiz = s.question = s.mode = detourReturn = null; };
const countedDaily = q => q?.kind === 'daily' && !q.practice && !q.done;
function leaveQuiz() {
  const q = G.state.quiz;
  if (countedDaily(q) || q?.idx > 0) askConfirm({ kind: 'quit-quiz', daily: countedDaily(q) });
  else { clearQuiz(); scene('title'); }
  sfx('click');
}
function goto(name, { force = false } = {}) {
  const from = underlyingScene();
  if (name === 'title' && from === 'game') {
    const t = G.state.trail;
    if (!force) {
      saveOnLeave();
      if (t && t.phase !== 'over' && t.winner == null && (!G.save.ok || G.save.newer || G.save.pending.trail || G.save.pending.reservation || ui.saveConflict)) {
        if (!ui.saveConflict) askConfirm({ kind: 'quit-trail', round: t.round, newer: G.save.newer });
        return;
      }
    }
    G.state.trail = null;
    G.state.question = null;
    G.state.mode = null;
  }
  if (name === 'title' && from === 'quiz') return leaveQuiz();
  let ret = null;
  if (from === 'record' && name === recordCaller()) {
    ret = ui.recordReturn?.scene === name ? ui.recordReturn : { scene: name, scrollTop: 0, key: 'goto:record', id: null };
    ui.recordReturn = null;
    detourReturn = null;
  } else if (from === 'setup' && name === setupCaller() && name === 'results') {
    ret = ui.setupReturn?.scene === name ? ui.setupReturn : { scene: name, scrollTop: 0, key: 'goto:setup', id: null };
    ui.setupReturn = null;
    detourReturn = null;
  }
  if (name === 'record' && from !== 'record') {
    ui.recordBack = from === 'win' && G.state.trail?.winner != null ? 'win' : from === 'results' && G.state.quiz?.done ? 'results' : 'title';
    ui.recordReturn = { scene: ui.recordBack, scrollTop: sceneEl(ui.recordBack)?.scrollTop || 0, key: 'goto:record', id: null };
    ui.allModes = false;
    detourReturn = null;
  }
  if (name === 'setup' && from !== 'setup') {
    ui.setupBack = from === 'results' && G.state.quiz?.done ? 'results' : 'title';
    ui.setupReturn = { scene: ui.setupBack, scrollTop: sceneEl(ui.setupBack)?.scrollTop || 0, key: 'goto:setup', id: null };
    detourReturn = null;
  }
  if (name === 'title') {
    ui.recordBack = 'title';
    ui.recordReturn = null;
    ui.setupBack = 'title';
    ui.setupReturn = null;
    detourReturn = null;
  }
  if (['help', 'settings'].includes(name)) {
    if (G.state.scene === 'settings' && name === 'help') flushTimerMixed();
    if (G.state.scene !== 'help' && G.state.scene !== 'settings') {
      prevScene = from;
      detourReturn = captureControl(from);
    }
  }
  scene(name);
  if (ret) restoreReturn(ret);
}
function flushTimerMixed() {
  const t = G.state.trail;
  if (underlyingScene() === 'game' && t && t.phase !== 'over' && t.winner === null && t.timerMixed && (!turnSnap?.trail?.timerMixed || G.save.pending.trail) && !ui.saveConflict) saveOnLeave();
}

// ---------- game hooks used by the rules engine ----------
G.hooks.syncPause = syncPause;
G.hooks.under = underlyingScene;
// The same-origin scores adapter owns this hold, after validating the parent.
G.hooks.hostHold = on => { hostHeld = !!on; syncPause(); };
G.hooks.update = () => {
  const st = G.state;
  if (st.mode !== 'trail' && st.quiz && st.question) scores.quizQuestion(st.quiz, st.question);
  UI.update();
  syncSoundscape();
};
G.hooks.markDirty = () => R.markDirty();
G.hooks.onRoll = () => R.onRoll();
G.hooks.focusDest = () => { R.clearManual(); R.markDirty(); };
G.hooks.setTravelOffer = (o, pan = false) => R.setTravelOffer(o, pan);
G.hooks.announce = (m) => UI.announce(m);
G.hooks.save = saveTrail;
G.hooks.finish = () => R.finishAnims();
G.hooks.say = (p, text) => R.say(p, text);
G.hooks.saveQuiz = saveQuiz;
G.hooks.dailyStart = (date) => {
  const claim = noted(G.save.commitDailyStart(date));
  scores.dailyStart(G.state.quiz, claim);
  return claim;
};
G.hooks.seen = () => noted(G.save.commitSeen(G.state.asked.slice(-SEEN_MAX)));
// The Trail record: a human's play (see record.js for the intents). Achievements earned show a toast; the result goes back to the rules engine.
G.hooks.record = (intent) => {
  const { toastDelayMs = 0, ...saveIntent } = intent || {};
  const r = noted(applyCommittedSettings(G.save.commitProgress({ ...saveIntent, today: G.today(), expected: G.save.expectedTrailGroup() })));
  if (!r.ok) return null;
  UI.toastAchievements(r.earned, { delayMs: toastDelayMs });
  if (r.earned.includes('journal-full')) ui.journalCeremony = true; // played when the journal is next opened
  if (G.state.scene === 'record' || G.state.scene === 'title') UI.update();
  return r;
};
G.hooks.cancelAnswer = () => {
  stampPending = null;
  cancelAnswerCues();
};
G.hooks.resultCadence = ({ scene: sc, kind, tier } = {}) => {
  const t = G.state.trail;
  const p = sc === 'win' && t ? Game.cur() : null;
  const n = p ? NODES[p.node] : null;
  const ambience = n && n.district ? n.district : 'valley';
  const wind = ambience === 'mountain' && n ? 1 : 0;
  beginResultCadence({ scene: sc, kind, tier, ambience, wind });
};
G.hooks.scene = (n) => scene(n);
// The journal's full-passport ceremony (C4-04): a bell and a burst of confetti behind the card, drawn only when motion is allowed (the line and the page stamps are drawn in CSS).
G.hooks.journalDone = () => { sfx('bell'); const n = R.towerTop(); R.burst(n.x, n.y, ['#D7263D', '#1D5BD6', '#F2A90C', '#14904A', '#FFFFFF'], 60, 'confetti'); };
const TRANSIT_CUE = {
  thermal: 'steam',
  coldSpring: 'ripple',
  trolley: 'trolley',
  express: 'express',
  warp: 'warp',
  summitReturn: 'descent',
};
// Each hop of a walk steps up the pentatonic scale on grounded contact; special transits fire once at visual departure.
G.hooks.moveToken = (p, path, done, kind = 'walk') => {
  let step = 0;
  const mode = kind === 'walk' ? 'walk' : 'jump';
  const cue = TRANSIT_CUE[kind];
  const panNow = () => {
    const tp = R.tokenPos(p); const sx = R.worldToScreen(tp.x, tp.y)[0];
    return Math.max(-0.6, Math.min(0.6, (sx / (R.view.w || 1) * 2 - 1) * 0.6));
  };
  R.moveAlong(p, path, () => { done(); }, {
    mode, kind, speed: p.kind === 'ai' ? Game.hopScale() : 1,
    onLaunch: cue ? () => sfx(cue, { pan: panNow(), kind }) : undefined,
    onHop: cue ? undefined : () => sfx('hop', { i: step++, pan: panNow() }),
  });
};
// A short pulse of the phone's motor on a wrong answer, a stamp and the win (S4-23): where the browser can vibrate, when the Vibration setting is on
// (it is, by default) and not when the player has asked for reduced motion. A person with a touch screen sees the switch in Settings.
const HAPTICS = { miss: 20, stamp: 20, win: [20, 50, 20, 50, 25] };
let pulsing = false;
function haptic(kind) {
  if (!HAPTICS[kind] || !G.state.settings.haptics || R.view.reduced || !canVibrate()) return;
  try { pulsing = navigator.vibrate(HAPTICS[kind]) !== false; } catch (e) { /* a device that refuses a pulse is not an error */ }
}
G.hooks.haptic = haptic;
// The printed seal makes contact at the start of the card's thump.
// A dismissed or redrawn receipt must not strike the next card, and AI turns stay silent to the phone's motor (W6-S5-05).
let stampPending = null;
on(document, 'animationstart', e => {
  if (e.animationName !== 'thump' || !e.target.matches('.qcard.slammed') || !stampPending) return;
  const { receipt, haptic: allowHaptic } = stampPending;
  stampPending = null;
  if (G.state.question === receipt && !G.paused) {
    if (allowHaptic) haptic('stamp');
    sfx('stamp', { group: 'answer' }, () => G.state.question === receipt);
  }
});
G.hooks.effect = (kind, p, purpose) => {
  if (HAPTICS[kind] && kind !== 'stamp' && p?.kind !== 'ai') haptic(kind);
  if (kind === 'miss') return R.slump(p, purpose === 'summit' || purpose === 'jury');
  const tp = R.tokenPos(p);
  if (kind === 'stamp') {
    const receipt = G.state.question;
    if (R.view.reduced) sfx('stamp', { at: Game.STAMP_REDUCED_S, group: 'answer' }, () => G.state.question === receipt);
    else stampPending = { receipt, haptic: p?.kind !== 'ai' };
    const ink = CAT[receipt?.category]?.color || '#D9A23A';
    R.burst(tp.x, tp.y - 10, [ink, '#D9A23A', '#FFFFFF'], 30);
  }
  if (kind === 'steam') R.burst(tp.x, tp.y - 10, ['rgba(255,255,255,0.9)', 'rgba(200,230,230,0.8)'], 20);
  if (kind === 'ripple') R.rippleBurst(tp.x, tp.y);
  if (kind === 'win') { const n = R.towerTop(); R.burst(n.x, n.y, ['#D7263D', '#1D5BD6', '#F2A90C', '#14904A', '#FFFFFF'], 90, 'confetti'); }
};

function newState() {
  return { v: 1, scene: 'title', mode: null, settings: validSettings({ ...baseSettings(), ...(G.save.data.settings || {}) }), asked: (G.save.data.seen || []).slice(-SEEN_MAX), trail: null, question: null, quiz: null, rngSeed: 1 }; // asked starts from the questions remembered from earlier visits (S3-06)
}

// ---------- actions (shared by clicks, keys and __game.act) ----------
function requestTrail(opts, kind, changed = false) {
  if (turnSnap?.finish) retryUnsavedTrail();
  const offer = G.save.inspectTrail();
  const trip = validTrail(offer.trip) && offer.trip.phase !== 'over' && offer.trip.winner == null ? offer.trip : null;
  const current = kind === 'restart' && Game.T()?.phase !== 'over' ? Game.T() : null;
  if (trip || current || changed) {
    const player = trip?.players[trip.turn];
    askConfirm({ kind, round: trip?.round ?? current?.round, traveler: player?.name, opts, offer, changed });
    sfx('click');
    UI.revealControl($('#modal [data-act=confirm-no]'));
  } else startTrail(opts, offer, kind, { click: true });
}
function startTrail(opts = {}, offer, kind, { click = false } = {}) {
  if (!offer && turnSnap?.finish) retryUnsavedTrail();
  const reserved = G.save.reserveTrail(offer);
  if (reserved.reason === 'changed-trip') return requestTrail(opts, kind, true);
  if (!reserved.ok && reserved.reason === 'trail-conflict') return;
  turnSnap = null;
  ui.saveConflict = false;
  ui.recoveryNote = null;
  cancelResultCadence();
  cancelCues();
  R.resetTokens();
  UI.resetGauge();
  Game.newTrail(opts);
  scores.beginTrip(G.state.trail, G.state.settings.timer);
  scene('game');
  if (click) sfx('click');
  UI.departure(G.state.trail);
}
function askConfirm(c) {
  ui.confirm = { ...c, caller: c.caller || document.activeElement?.dataset.key };
  UI.update();
}
function startQuiz(kind, opts) { cancelResultCadence(); cancelCues(); G.state.quiz = null; G.state.question = null; scene('quiz', { prepare: true }); ui.focusNext = 'scene'; Quiz.newQuiz(kind, opts); }

const panelBlocked = () => !!(ui.menuOpen || ui.modal === 'passport' || ui.modal === 'trolley' || ui.modal === 'routes' || G.state.trail?.phase === 'warp' || UI.blockingSheet());
const ACTIONS = {
  goto: (a) => {
    if (a === 'title' && underlyingScene() === 'quiz') { goto(a); return; }
    const changed = G.state.scene !== a;
    goto(a);
    if (changed) sfx('click');
  },
  back: () => {
    if (prevScene === 'game') flushTimerMixed();
    const target = G.state.trail && prevScene === 'game' ? 'game' : prevScene === 'game' ? 'title' : prevScene || 'title';
    const ret = detourReturn && detourReturn.scene === target ? detourReturn : null;
    detourReturn = null;
    scene(target, target === 'game' && detourCam ? { cam: detourCam } : {});
    sfx('click');
    if (ret && target !== 'game' && target !== 'quiz') restoreReturn(ret);
  },
  'page-back': () => { if (G.state.scene === 'record') act('goto', recordCaller()); else act('back'); },
  'continue-trail': () => {
    if (turnSnap?.finish) {
      retryUnsavedTrail();
      if (G.save.pending.trail) { UI.update(); return; }
    }
    turnSnap = null;
    ui.recoveryNote = null;
    const saved = G.save.adoptTrail();
    noted({ ok: G.save.ok });
    if (saved && (!validTrail(saved.trail) || saved.trail.phase === 'over' || saved.trail.winner != null || saved.trail.players.some(p => NODES[p.node].spur && stampCount(p) < saved.trail.target))) {
      G.save.discardTrail(); syncSavedSettings(); UI.update(); UI.notice('A saved trip could not be read, so it was set aside.'); return;
    } // never adopt a trip the game cannot draw
    if (!saved) { syncSavedSettings(); UI.update(); return; }
    const expected = JSON.parse(JSON.stringify(saved));
    const repairedCosmetics = repairTrailCosmetics(saved.trail);
    ui.saveConflict = false;
    G.lastRecord = null;
    G.state.trail = saved.trail; G.state.mode = 'trail'; G.state.asked = [...new Set([...(G.save.data.seen || []), ...(saved.asked || [])])].slice(-SEEN_MAX); // this trip's own history, after what other visits asked
    G.rng = makeRng((Date.now() ^ performance.now()) >>> 0); // new dice and questions, not a replay of the saved ones
    syncSavedSettings();
    R.resetTokens();
    UI.resetGauge();
    const restored = restoreDecision(saved.trail, Game);
    if (restored && ['choose', 'stuck'].includes(saved.trail.phase)) saved.trail.rollSeq = Game.nextRollSeq();
    G.state.question = restored?.question || null;
    if (restored?.question) Game.noteTrailTimer(saved.trail, restored.question.timeMax);
    scores.beginTrip(saved.trail, G.state.settings.timer, saved.trail.timerMixed || !Game.VALID_TIMERS.includes(saved.trail.timerStart));
    if (restored) {
      // Bind the verified fallback only after validation succeeds, tied to the exact adopted group.
      turnSnap = {
        trail: JSON.parse(JSON.stringify(restored.question ? { ...saved.trail, question: restored.question } : saved.trail)),
        asked: (saved.asked || []).slice(-300),
        rng: saved.rng,
        expected,
      };
      scene('game');
      sfx('click');
      if (repairedCosmetics) UI.notice('Traveler pieces were restored from the saved seat order.');
    } else {
      const recover = saved.trail.phase !== 'roll';
      Object.assign(saved.trail, { phase: 'roll', pending: null, dests: [], roll: null, rerolled: false, sel: 0 });
      turnSnap = {
        trail: JSON.parse(JSON.stringify(saved.trail)),
        asked: (saved.asked || []).slice(-300),
        rng: saved.rng,
        expected,
      };
      scene('game', { noResume: true }); sfx('click'); Game.beginTurn();
      if (recover) UI.notice('That saved choice is no longer available. Start this turn again.');
      else if (repairedCosmetics) UI.notice('Traveler pieces were restored from the saved seat order.');
    }
  },
  'start-trail': () => {
    const su = ui.setup;
    const opts = { players: su.seats.map((s) => ({ name: s.name, kind: s.kind, level: s.level })), target: su.target, qdiff: su.qdiff };
    requestTrail(opts, 'new-trail');
  },
  restart: () => {
    const t = G.state.trail; if (!t) return;
    const opts = { players: t.players.map((p) => ({ name: p.name, kind: p.kind, level: p.level, persona: p.persona })), target: t.target, qdiff: t.qdiff };
    requestTrail(opts, 'restart');
  },
  'quiz-quit': leaveQuiz,
  'confirm-yes': () => {
    const c = ui.confirm; ui.confirm = null;
    if (c && c.kind === 'quit-quiz') { clearQuiz(); scene('title'); sfx('click'); }
    else if (c && c.kind === 'quit-trail') { goto('title', { force: true }); sfx('click'); }
    else if (c) {
      startTrail(c.opts, c.offer, c.kind, { click: true });
      if (ui.confirm) ui.confirm.caller = c.caller;
    }
    UI.update();
  },
  'confirm-no': () => {
    const key = ui.confirm?.caller;
    if (!ui.confirm) return;
    ui.confirm = null; UI.update();
    sfx('click');
    const opener = key && $(`[data-key="${CSS.escape(key)}"]:enabled`);
    if (opener && opener.getClientRects().length) UI.revealControl(opener);
  },
  'crash-reload': () => window.location.reload(),
  'crash-quit': () => {
    // The live state may be what broke, so store the last good turn-start snapshot rather than the current state.
    let saved;
    try {
      if (turnSnap?.finish) {
        saved = (G.save.pending.trail || G.save.pending.reservation) ? commitSnapshot({ recovery: true }) : { ok: true };
      } else if (turnSnap?.trail) {
        saved = commitSnapshot({ recovery: true });
      } else {
        saved = { ok: false, reason: 'uncertain-recovery' };
      }
    } catch (e) { saved = { ok: false, reason: 'storage-unavailable' }; }
    const failed = !saved?.ok;
    if (failed && saved.reason === 'storage-unavailable' && turnSnap) {
      turnSnap = { ...turnSnap, recovery: true };
    } else {
      turnSnap = null;
    }
    G.state.trail = null; G.state.question = null; G.state.mode = null; // drop the broken live state so the title can draw
    ui.crash = false; scene('title');
    if (failed) reportRecoveryFailure(saved.reason);
  },
  'seat-add': () => { if (ui.setup.seats.length < 6) { ui.setup.seats.push({ name: '', kind: 'ai', level: 'medium' }); sfx('click'); } UI.update(); },
  'seat-remove': (a) => { const i = +a; if (ui.setup.seats.length > 1 && i >= 0 && i < ui.setup.seats.length) { ui.setup.seats.splice(i, 1); sfx('click'); } UI.update(); },
  target: (a) => { const next = +a; if (ui.setup.target !== next) { ui.setup.target = next; sfx('click'); } UI.update(); },
  qdiff: (a) => { if (Game.QDIFF[a] && ui.setup.qdiff !== a) { ui.setup.qdiff = a; sfx('click'); } UI.update(); },
  roll: () => { if (!panelBlocked() && Game.cur().kind === 'human') Game.roll(); },
  reroll: () => { if (!panelBlocked()) Game.reroll(); },
  'ai-speed': () => {
    const order = Object.keys(Game.AI_PACE); const next = order[(order.indexOf(G.state.settings.aiSpeed) + 1) % order.length];
    changeSettings({ aiSpeed: next }); sfx('click'); UI.announce(`AI speed: ${UI.AI_SPEED_LABEL[next]}.`); UI.update();
  },
  express: () => { if (!panelBlocked() && Game.cur().kind === 'human') Game.express(); },
  choose: (a) => { if (!panelBlocked() && Game.cur().kind === 'human') Game.choose(+a); },
  answer: (a) => {
    const q = G.state.question; if (!q || q.chosen !== null) return;
    if (G.state.mode === 'trail') { if (Game.cur().kind === 'human') Game.answer(+a); }
    else { Game.answer(+a); Quiz.settle(); }
  },
  lifeline: () => { ui.revealGuardAt = -1e9; Game.lifeline(); },
  proceed: () => {
    if (panelBlocked()) return;
    const t = G.state.trail, q = G.state.question, ph = t?.phase;
    const silentReturn = !!t && (
      (ph === 'feedback' && q?.purpose !== 'summit' && t.players.length === 1)
      || (ph === 'orderResult' && t.pending?.ok)
      || (['postcard', 'stuck', 'skipped', 'orderResult'].includes(ph) && t.players.length === 1)
      || ((ph === 'jury' || ph === 'summit') && Game.cur()?.kind === 'ai')
    );
    const res = Game.proceed();
    if (res !== false && silentReturn) sfx('click');
  },
  pass: () => { if (Game.pass()) sfx('click'); },
  vent: (a) => {
    const ride = a === '1' || a === true;
    const solo = G.state.trail?.players.length === 1;
    if (Game.vent(ride) && !ride && solo) sfx('click');
  },
  wager: (a) => Game.setWager(+a),
  'order-pick': (a) => Game.orderPick(+a),
  warp: (a) => { if (!ui.menuOpen && !ui.modal && !UI.blockingSheet()) Game.warp(+a); },
  route: a => {
    const t = G.state.trail, id = Number(a);
    if (ui.modal !== 'routes' || !ui.routes.includes(id) || ui.menuOpen || UI.blockingSheet()) return;
    const warp = t.phase === 'warp';
    if (!(warp ? t.pending.options.includes(id) : t.phase === 'choose' && t.dests.some(d => d.node === id))) return;
    ui.modal = null;
    syncPause();
    if (warp) Game.warp(id); else Game.choose(id);
  },
  'preview-stop': (a) => { if (UI.previewTravelStop(Number(a), { say: true })) sfx('click'); },
  'preview-dest': () => {
    const t = G.state.trail;
    if (!panelBlocked() && t?.phase === 'choose' && t.dests.length > 1 && previewDest((t.sel + 1) % t.dests.length, 1)) sfx('click');
  },
  'trolley-open': () => { if (!panelBlocked() && ui.modal !== 'trolley' && Game.canTrolley()) { ui.modal = 'trolley'; UI.update(); sfx('page'); } },
  trolley: (a) => { if (ui.modal !== 'trolley' || ui.menuOpen || UI.blockingSheet()) return; ui.modal = null; syncPause(); Game.trolley(+a); },
  passport: () => { if (ui.modal === 'passport' || ui.menuOpen || UI.blockingSheet() || UI.passportLocked()) return; ui.ppWho = null; ui.modal = 'passport'; UI.update(); sfx('page'); },
  'passport-who': (a) => { const t = G.state.trail, i = +a; if (ui.modal !== 'passport' || !t?.players[i] || (ui.ppWho ?? t.turn) === i) return; ui.ppWho = i; sfx('page'); UI.update(); },
  'close-modal': () => {
    if (!ui.modal && !ui.menuOpen) return;
    const wasPage = ui.modal === 'trolley' || ui.modal === 'passport';
    ui.modal = null; ui.ppWho = null; ui.menuOpen = false; UI.update();
    sfx(wasPage ? 'page' : 'click', { gate: 'close' });
  },
  menu: () => { if (ui.menuOpen || UI.blockingSheet()) return; ui.modal = null; ui.ppWho = null; ui.menuOpen = true; UI.update(); sfx('page'); },
  zoom: () => { if (!canZoom()) return; sfx('click'); R.setCameraMode(R.view.mode === 'follow' ? 'fit' : 'follow'); UI.update(); R.measureZoom(); },
  wear: (a) => {
    const [kind, id] = a.split(':'); const r = G.save.commitProgress({ kind: 'profile', title: kind === 'title' ? id || null : G.save.data.profile.title, cover: kind === 'cover' ? id || null : G.save.data.profile.cover });
    noted(r); sfx('click'); UI.update();
  },
  accuracy: (a) => {
    const next = a === 'all';
    if (!!ui.allModes === next) return;
    ui.allModes = next;
    sfx('click');
    UI.update();
  },
  'journal-facts': (a) => { ui.journalFacts[a] = !ui.journalFacts[a]; sfx('page'); UI.update(); },
  'record-jump': (a) => {
    const target = document.getElementById(a);
    if (!target) return;
    sfx('click');
    target.scrollIntoView({ behavior: G.view?.reduced ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  },
  'badge-note': (a) => { ui.badgeNotes[a] = !ui.badgeNotes[a]; sfx('click'); UI.update(); },
  'review-row': (a) => { ui.reviewOpen[a] = !ui.reviewOpen[a]; sfx('page'); UI.update(); },
  'summit-redraw': () => { if (Game.cur().kind === 'human') Game.summitRedraw(); },
  'coach-next': () => { UI.coachAction('next'); sfx('click'); },
  'coach-skip': () => { changeSettings({ seenCoach: true }); UI.coachAction('skip'); sfx('click'); UI.announce('Tips off. Turn them back on in Settings.'); },
  'coach-replay': () => { changeSettings({ seenCoach: false }); UI.coachAction('replay'); sfx('click'); UI.update(); },
  quick: () => startQuiz('quick'),
  'era-start': (a) => startQuiz('era', { era: a || 'gilded-spa' }),
  daily: () => {
    const date = G.today();
    const offered = ui.dailyOffer;
    const btn = $('#scene-title [data-act="daily"]');
    const btnDate = btn?.dataset.dailyDate || null;
    const btnPractice = btn ? btn.dataset.dailyPractice === '1' : null;
    const practiceNow = G.save.dailyUsed(date);
    const dateMismatch = !offered || offered.date !== date || (btn && btnDate !== date);
    const wouldUpgradeToCounted = (offered?.practice || btnPractice === true) && !practiceNow;
    if (dateMismatch || wouldUpgradeToCounted) {
      UI.update();
      const refreshed = $('#scene-title [data-act="daily"]:enabled');
      if (refreshed && refreshed.getClientRects().length) UI.revealControl(refreshed);
      UI.announce('The date changed. Check today’s Daily Challenge before starting.');
      sfx('click');
      return;
    }
    startQuiz('daily', { date });
  },
  'quiz-next': () => Quiz.next(),
  set: (a) => {
    const [k, v] = a.split('='); const s = G.state.settings;
    const value = v === 'true' ? true : v === 'false' ? false : isNaN(+v) ? v : +v;
    const changed = s[k] !== value;
    changeSettings({ [k]: value });
    if (k === 'softSteam' || changed) sfx(k === 'softSteam' ? 'steam' : 'click');
    UI.update(); // the Steam sound switch plays the steam it has just chosen
  },
  'save-conflict-dismiss': () => { if (!ui.saveConflict) return; ui.saveConflict = false; UI.update(); sfx('click'); },
  'save-conflict-title': () => { ui.saveConflict = false; turnSnap = null; G.state.trail = null; G.state.question = null; G.state.mode = null; scene('title'); sfx('click'); },
  // The text is selected either way. It is only said to be copied once the clipboard has taken it; without a clipboard (plain http) or if it refuses, the player is told to copy it themselves (P-N07).
  'copy-share': () => {
    const ta = $('#share'); if (!ta) return; ta.select();
    sfx('click');
    const say = (msg) => { UI.announce(msg); const note = $('#share-note'); if (note) note.textContent = msg; };
    const refused = () => say('Press Ctrl+C to copy.');
    try { navigator.clipboard.writeText(ta.value).then(() => say('Result copied.'), refused); } catch (e) { refused(); }
  },
};
const canZoom = () => !G.view.stageCovered && !$('#board-tools')?.inert;
const destIdx = (el) => { const t = G.state.trail; return el && t?.phase === 'choose' && Game.cur()?.kind === 'human' ? t.dests.findIndex((d) => d.node === +el.dataset.arg) : -1; };
function previewDest(i, say, scroll = true) {
  const t = G.state.trail, d = t?.dests[i];
  if (!d || t.phase !== 'choose' || Game.cur()?.kind !== 'human') return false;
  t.sel = i; R.clearManual(); UI.markDestination(i);
  if (scroll) $(`#panel .dest[data-arg="${d.node}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (say) UI.announce(`Previewing route ${i + 1} of ${t.dests.length}: ${NODES[d.node].name}.`);
  return true;
}
function act(name, arg) { const f = ACTIONS[name]; if (f) f(arg); }

// ---------- input ----------
function launchScores(button) {
  const st = G.state, sc = st.scene, action = button.dataset.act;
  if (hostHeld || ui.crash || ui.saveConflict || ui.confirm || !button.closest('#scene-' + sc)) return;
  const run = sc === 'results' ? st.quiz : sc === 'win' ? st.trail : null;
  if (action === 'high-scores' ? sc !== 'record' : !run) return;
  const sent = scores.launch(run, () => {
    G.hooks.hostHold(false);
    if (G.state.scene !== sc || ui.crash || ui.saveConflict || ui.confirm) return;
    const el = $('#scene-' + sc + ' [data-act="' + action + '"]');
    if (el && el.getClientRects().length) UI.revealControl(el);
  });
  if (sent) G.hooks.hostHold(true);
}

function wireInput() {
  let lastMouse = null, hold = null, skipDest = 0;
  const clearDestHold = () => { if (hold) { clearTimeout(hold.tm); hold = null; } };
  on(document, 'pointerdown', (e) => {
    document.body.classList.remove('pad-focus');
    ui.input = e.pointerType === 'touch' ? 'touch' : 'mouse';
    if (e.pointerType === 'mouse') { lastMouse = [e.clientX, e.clientY]; return; }
    clearDestHold();
    const i = e.isPrimary && !panelBlocked() ? destIdx(e.target.closest('#panel .dest:enabled')) : -1;
    if (i >= 0) hold = { id: e.pointerId, sx: e.clientX, sy: e.clientY, on: 0, tm: setTimeout(() => { if (!hold) return; hold.on = 1; skipDest = ms() + 700; if (previewDest(i, 1, false)) sfx('click'); }, 380) };
  }, true);
  on(document, 'pointerup', (e) => { if (hold?.id === e.pointerId) { if (hold.on) skipDest = ms() + 700; clearDestHold(); } }, true);
  on(document, 'pointercancel', (e) => { if (hold?.id === e.pointerId) clearDestHold(); }, true);
  on($('#panel'), 'scroll', clearDestHold, { passive: true });
  on(document, 'focusin', (e) => {
    // Tab and clicks also preview a stop. Leave the focused DOM node in place
    // until native activation completes (including pointerup on touch).
    const list = $m().querySelector('.map-list');
    if (list) {
      if (e.target.matches('[data-act=trolley], [data-act=warp], [data-act=preview-stop]')) {
        const id = Number(e.target.dataset.arg);
        UI.previewTravelStop(id, { pan: id !== ui.travelPreview || e.target.matches('[data-act=preview-stop]') });
      } else {
        for (const row of list.querySelectorAll('[data-act=route]')) {
          row.setAttribute('aria-current', String(row === e.target));
        }
        if (e.target.matches('[data-act=route]') && G.state.trail?.phase === 'warp') {
          const id = Number(e.target.dataset.arg);
          UI.previewTravelStop(id, { pan: id !== ui.travelPreview });
        } else {
          if (e.target.matches('[data-act=route]') && G.state.trail?.phase === 'choose') R.clearManual();
          R.markDirty();
        }
      }
    }
    if (!e.target.matches('.dest:enabled')) return;
    const t = G.state.trail, index = destIdx(e.target);
    if (index < 0 || index === t.sel) return;
    t.sel = index; R.clearManual(); R.markDirty();
    ui.listAt = -1e9;
    if (Game.cur().kind === 'human') saveTrail({ decision: true });
    UI.markDestination(index);
  });
  on(document, 'pointermove', (e) => {
    if (hold?.id === e.pointerId && Math.hypot(e.clientX - hold.sx, e.clientY - hold.sy) > 10) clearDestHold();
    if (e.pointerType !== 'mouse') return;
    if (lastMouse && lastMouse[0] === e.clientX && lastMouse[1] === e.clientY) return;
    lastMouse = [e.clientX, e.clientY];
    const b = e.target.closest('#modal .map-list [data-act="trolley"], #modal .map-list [data-act="warp"], #modal .map-list [data-act="route"]');
    if (b && !b.disabled && Number(b.dataset.arg) !== ui.travelPreview) UI.previewTravelStop(Number(b.dataset.arg));
    const i = !panelBlocked() ? destIdx(e.target.closest('#panel .dest:enabled')) : -1;
    if (i >= 0 && i !== G.state.trail.sel) previewDest(i, 0, false);
  });
  on(document, 'click', e => {
    if (skipDest > ms() && e.target.closest('#panel .dest')) { skipDest = 0; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (hostHeld || hidden() || e.target.closest('[inert]')) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  on(document, 'click', (e) => {
    unlockAudio();
    const b = e.target.closest('[data-act]');
    if (!b) { if (!UI.blockingSheet() && e.target.closest('#panel, #modal') && !ui.modal && !ui.menuOpen && !ui.confirm) Game.skipBeat(); return; } // a tap on an AI's card or the panel skips its beat
    if (b.disabled) return;
    // Some touch browsers activate buttons without giving them focus. Keep
    // the actual opener for dismissal without changing the P shortcut.
    if (['passport', 'quiz-quit', 'restart', 'start-trail', 'high-scores', 'share-score', 'daily'].includes(b.dataset.act)) b.focus({ preventScroll: true });
    e.preventDefault();
    if (b.dataset.act === 'high-scores' || b.dataset.act === 'share-score') return launchScores(b);
    act(b.dataset.act, b.dataset.arg);
  });
  on(document, 'input', (e) => {
    const el = e.target;
    if (el.dataset.seat !== undefined) { ui.setup.seats[+el.dataset.seat].name = el.value; }
    // While dragging, only the sound follows; the setting is saved once, on 'change'.
    if (el.dataset.setting === 'volume') { G.state.settings.volume = el.value / 100; setAudio({ on: G.state.settings.sound, volume: G.state.settings.volume }); const o = el.nextElementSibling; if (o) o.textContent = el.value + '%'; }
  });
  on(document, 'change', (e) => {
    const el = e.target;
    if (el.dataset.seatkind !== undefined) { const [k, l] = el.value.split(':'); const s = ui.setup.seats[+el.dataset.seatkind]; s.kind = k; s.level = l || 'medium'; sfx('click'); UI.update(); }
    if (el.dataset.setting === 'volume') { changeSettings({ volume: el.value / 100 }); sfx('click'); }
  });
  on($('#btn-home'), 'click', e => {
    e.currentTarget.focus({ preventScroll: true });
    if (G.state.scene === 'game') act('menu');
    else act('goto', 'title');
  });
  on($('#btn-help'), 'click', (e) => { e.currentTarget.focus({ preventScroll: true }); act(G.state.scene === 'help' ? 'back' : 'goto', 'help'); });
  on($('#btn-settings'), 'click', (e) => { e.currentTarget.focus({ preventScroll: true }); act(G.state.scene === 'settings' ? 'back' : 'goto', 'settings'); });
  on($('#btn-sound'), 'click', () => { changeSettings({ sound: !G.state.settings.sound }); UI.update(); sfx('click'); });
  on($('#btn-zoom'), 'click', () => act('zoom'));

  // Board pointer: tap a highlighted space; drag to pan when zoomed. Any space is named on hover (a mouse) or a long press (a finger).
  // A tap that moves less than TAP_SLOP px is still a tap; one that hits no destination pulses the nearest one (S1-07).
  const cv = $('#board');
  const TAP_SLOP = 10, LONG_PRESS_MS = 450, TIP_HOLD_MS = 2200;
  let down = null, tipTimer = 0;
  const here = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const clearTip = () => { clearTimeout(tipTimer); tipTimer = 0; R.setTip(null); };
  const showTip = (id, timed = false) => {
    clearTimeout(tipTimer); tipTimer = 0;
    R.setTip(id, UI.spaceLabel(id));
    if (timed) tipTimer = setTimeout(() => { tipTimer = 0; R.setTip(null); }, TIP_HOLD_MS);
  };
  const endPress = () => { if (down && down.timer) clearTimeout(down.timer); down = null; };
  cancelBoardPress = () => { clearDestHold(); endPress(); clearTip(); }; // a Back caught mid-drag ends the drag (see the Back guard)
  const available = () => G.state.scene === 'game' && !G.paused && !UI.blockingSheet() && !ui.menuOpen && (!ui.modal || ui.modal === 'trolley');
  const offer = t => R.view.travelOffer ? R.view.travelOffer.options : t.phase === 'warp' ? t.pending.options : t.dests;
  const inside = (x, y) => x >= R.view.gl && x < R.view.w - R.view.gr && y >= 0 && y < R.view.h;
  on(window, 'resize', () => {
    cancelBoardPress();
    UI.fitChoices(); UI.fitChoices(1);
    const el = document.activeElement;
    if (!el?.closest('#panel, .sheet, .page')) return;
    const card = el.closest('.qcard');
    if (card && el.matches('.ans') && G.state.question?.chosen === null) {
      const kbd = ui.input === 'keys' || el.matches(':focus-visible');
      if (!kbd || card.scrollTop <= 0) {
        if (card.scrollTop === 0 && !G.state.question.removed.length && el.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom - 5) {
          ui.revealGuardAt = -1e9;
          card.focus({ preventScroll: true });
        }
        return;
      }
    }
    if (el.matches(':focus-visible, input, select, .dest, .ans') || ui.input === 'keys') {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  if (window.visualViewport) on(window.visualViewport, 'resize', () => UI.fitChoices(1));
  on(window, 'blur', cancelBoardPress);
  on(window, 'focus', () => { refreshDailyOffer(); });
  let interruptedBy;
  on(document, 'pointerdown', e => {
    interruptedBy = down && e.pointerId !== down.id ? e : null;
    if (interruptedBy) cancelBoardPress();
  }, true);
  on(cv, 'lostpointercapture', e => { if (e.pointerId === down?.id) cancelBoardPress(); });
  on(cv, 'pointerdown', (e) => {
    if (e === interruptedBy || e.button !== 0 || !e.isPrimary || !available() || !inside(...here(e))) return;
    endPress(); clearTip();
    const t = G.state.trail;
    // A compatibility mouse press after pointerup would take the newly
    // focused choice back to the canvas on a touchscreen.
    if (t.phase === 'choose' || t.phase === 'warp' || ui.modal === 'trolley') e.preventDefault();
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY,
      t, turn: t.turn, phase: t.phase, modal: ui.modal, offer: offer(t), camera: R.view.mode,
      anchor: R.worldToScreen(0, 0), scale: R.view.cam.z, moved: false, long: false };
    cv.setPointerCapture(e.pointerId); unlockAudio();
    down.timer = setTimeout(() => {
      if (!down || down.moved) return;
      down.long = true;
      const id = R.spaceAt(...here(down.at || e));
      if (id !== null) showTip(id);
    }, LONG_PRESS_MS);
  });
  on(cv, 'pointermove', (e) => {
    if (!down) {
      if (e.pointerType === 'mouse' && G.state.scene === 'game' && !R.view.backdrop && !ui.saveConflict && !ui.menuOpen && (!ui.modal || ui.modal === 'trolley')) { const id = R.spaceAt(...here(e)); if (id === null) clearTip(); else showTip(id); }
      return;
    }
    if (down.id !== e.pointerId) return;
    down.at = e;
    if (!down.moved && Math.hypot(e.clientX - down.sx, e.clientY - down.sy) > TAP_SLOP) { down.moved = true; clearTimeout(down.timer); }
    if (down.moved && R.view.mode === 'follow') { R.panBy(e.clientX - down.x, e.clientY - down.y); down.x = e.clientX; down.y = e.clientY; }
  });
  on(cv, 'pointerleave', () => { if (!down) clearTip(); });
  on(cv, 'pointercancel', () => { endPress(); clearTip(); });
  on(cv, 'pointerup', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const press = down, { moved, long } = press;
    endPress();
    if (long) { clearTimeout(tipTimer); tipTimer = setTimeout(() => { tipTimer = 0; R.setTip(null); }, TIP_HOLD_MS); return; }
    if (moved || !available() || Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > TAP_SLOP) return;
    const t = G.state.trail; if (t && Game.cur().kind === 'ai' && !ui.modal && !ui.menuOpen && !ui.confirm) return void Game.skipBeat(); // a tap on the board skips an AI beat
    if (!t || Game.cur().kind !== 'human') return;
    const rollInspect = t.phase === 'roll' && !ui.modal && !ui.menuOpen && !ui.confirm;
    if (!rollInspect && !['choose', 'warp'].includes(t.phase) && ui.modal !== 'trolley') return;
    if (press.t !== t || press.turn !== t.turn || press.phase !== t.phase || press.modal !== ui.modal || press.offer !== offer(t)
      || press.camera !== R.view.mode || Math.abs(press.scale - R.view.cam.z) > 0.001
      || R.worldToScreen(0, 0).some((p, i) => Math.abs(p - press.anchor[i]) > 1)) return;
    const [x, y] = here(e);
    if (!inside(x, y) || document.elementFromPoint(e.clientX, e.clientY) !== cv) return;
    if (rollInspect) {
      const id = R.spaceAt(x, y);
      if (id !== null) showTip(id, true);
      return;
    }
    const hit = R.hitDest(x, y, t);
    if (!hit.ids.length) {
      const hitSpace = R.spaceAt(x, y), named = t.phase === 'choose' && !ui.modal && hitSpace !== null;
      if (named) showTip(hitSpace, true);
      const near = R.nearestDest(x, y, t);
      if (near !== null && R.nudgeDest(near, t)) {
        UI.announce(`${named ? `${NODES[hitSpace].name} is not in range for this roll` : 'No space there'}. Tap one of the lit spaces, or a numbered button.`);
      }
      return;
    }
    const start = R.hitDest(...here({ clientX: press.sx, clientY: press.sy }), t);
    const routes = [...new Set([...start.ids, ...hit.ids])];
    if (ui.modal === 'trolley') {
      if (routes.length === 1 && !start.conflict && !hit.conflict) act('trolley', String(routes[0]));
      else UI.previewTravelStop(routes[0], { say: true });
      return;
    }
    if (routes.length > 1 || start.conflict || hit.conflict) {
      ui.routes = routes;
      ui.modal = 'routes';
      UI.update();
      sfx('page');
    } else if (t.phase === 'choose') Game.choose(routes[0]);
    else Game.warp(routes[0]);
  });

  on(document, 'keydown', onKey);
  on(window, 'error', (e) => {
    if (!e?.error && /^ResizeObserver loop\b/.test(e?.message || '')) return;
    UI.showCrash();
  });
  on(window, 'unhandledrejection', () => UI.showCrash());
  on(window, 'pagehide', () => { pageAway = true; visibility(); });
  on(window, 'pageshow', () => { pageAway = false; visibility(); });
  on(document, 'visibilitychange', visibility);
}

let cancelBoardPress = () => {};

// S1-04: a habitual double press must not do two things. A held key does nothing after its first press, and Enter, Space or R (roll, confirm,
// re-roll, answer a focused button) is ignored for KEY_GUARD_MS after the last one in a game or quiz, so the second tap of a double tap cannot
// re-roll for a ticket, pick the first destination or answer the question that has just appeared.
const KEY_GUARD_MS = 250;
let lastActKey = -1e9, allInQ = null;
const keyGuardMs = () => (typeof window.__TEST_KEY_GUARD_MS === 'number' ? window.__TEST_KEY_GUARD_MS : KEY_GUARD_MS); // (a test widens the moment so that a slow machine cannot separate two presses)
const keyGuardLeft = () => Math.max(0, Math.round(keyGuardMs() - (ms() - lastActKey)));
function onKey(e) {
  if (hostHeld || hidden()) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  unlockAudio();
  if (/^(Arrow|Enter$|[a-zA-Z0-9 ]$)/.test(e.key)) ui.input = 'keys';
  const k = e.key; const ae = document.activeElement;
  const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA');
  if (typing && k !== 'Escape') return;
  if (e.repeat && !/^(Arrow|Tab$)/.test(k)) return e.preventDefault();
  const now = ms(), gm = keyGuardMs(), pOk = now - ui.promptAt >= gm;
  const inPlay = (G.state.scene === 'game' || G.state.scene === 'quiz') && !ui.crash && !ui.saveConflict;
  const isConfirm = k === 'Enter' || k === ' ';
  // S1-04 / W5-P-N01: the first answer of a question that has just appeared is focused, and so is the first place of a list: an Enter or Space meant
  // for the card or launch control before it must not answer or choose. Check this before updating lastActKey so a rejected key cannot extend keyGuard.
  if (isConfirm && !ui.modal && !ui.menuOpen && !ui.confirm && !ui.crash && !ui.saveConflict) {
    const ph = G.state.scene === 'game' ? G.state.trail?.phase : null;
    const autoAns = !!ae?.matches('[data-act=answer][data-autofocus]');
    const solo = G.state.scene === 'quiz' && G.state.question?.chosen === null && autoAns;
    const trailQ = ph === 'question' && G.state.question?.chosen === null && autoAns;
    const shown = solo || trailQ ? ui.revealGuardAt : ph === 'choose' ? ui.listAt : -1e9;
    if (now - shown < gm) return e.preventDefault();
  }
  if ((isConfirm || k.toLowerCase() === 'r') && inPlay) {
    if (keyGuardLeft() > 0) return e.preventDefault();
    lastActKey = now;
  }
  if (k === 'Tab' && inPlay) ui.revealGuardAt = -1e9; // an intentional focus move lifts the fresh-answer guard
  if (k.startsWith('Arrow') && G.state.scene === 'game') ui.listAt = ui.promptAt = -1e9; // a player who moves the choice knows what is under it
  // Let a focused button handle its own Enter/Space activation.
  if (isConfirm && ae && ae.tagName === 'BUTTON') return;
  const st = G.state; const sc = st.scene; const lower = k.toLowerCase();
  const done = () => e.preventDefault(), go = (a, b) => (act(a, b), done()), dir = /Left|Up/.test(k) ? -1 : 1;
  // Inside a radio group (the Settings choices, the length of a trip) the arrow keys move to the next option and choose it.
  if (ae && ae.getAttribute('role') === 'radio' && /^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(k) && !ui.saveConflict && !ui.crash && !ui.confirm) {
    const opts = [...ae.parentElement.querySelectorAll('[role="radio"]')]; const i = opts.indexOf(ae);
    const to = k === 'Home' ? 0 : k === 'End' ? opts.length - 1 : (i + dir + opts.length) % opts.length;
    opts[to].click(); ($(`[data-key="${CSS.escape(opts[to].dataset.key)}"]`) || opts[to]).focus({ preventScroll: true });
    return done();
  }
  if (ui.crash) { if (k === 'Tab') return trapFocus(e); return done(); }
  if (ui.saveConflict) {
    if (k === 'Tab') return trapFocus(e);
    if (k === 'Escape') act('save-conflict-dismiss');
    return done();
  }
  if (ui.confirm) {
    if (k === 'Tab') return trapFocus(e);
    if (k === 'Escape') act('confirm-no');
    return done();
  }
  if (UI.blockingSheet() && !['Enter', ' ', 'Tab'].includes(k)) return done();
  if (lower === 'm') { $('#btn-sound').click(); return done(); }
  if (k === '?') return go(sc === 'help' ? 'back' : 'goto', 'help');
  if (k === 'Tab') return trapFocus(e);
  if (sc === 'quiz') {
    const q = st.question; if (!q) return;
    if (q.chosen === null) { const i = answerKey(lower); if (i >= 0 && !q.removed.includes(i)) return go('answer', i); }
    else if (isConfirm) return go('quiz-next');
    if (k === 'Escape') return go('quiz-quit');
    return;
  }
  if (sc !== 'game') {
    if (k === 'Escape' && sc !== 'title') {
      if (sc === 'help' || sc === 'settings') return go('back');
      return go('goto', sc === 'record' ? recordCaller() : sc === 'setup' ? setupCaller() : 'title');
    }
    return;
  }
  // ---- game scene ----
  if (k === 'Escape') return go(ui.modal || ui.menuOpen ? 'close-modal' : 'menu');
  if (ui.menuOpen) return;
  if (!ui.modal && k.startsWith('Arrow') && ['vent', 'order', 'warp', 'summit'].includes(st.trail?.phase)
    && Game.cur().kind === 'human' && $m().contains(ae) && ae.matches('button')) {
    stepControl($m(), dir);
    return done();
  }
  if (ui.modal === 'routes') {
    const t = st.trail;
    if (lower === 'z') return go('zoom');
    if (k.startsWith('Arrow')) stepControl($m(), dir);
    if (/^[1-9]$/.test(k) && pOk) act('route', t.phase === 'warp' ? t.pending.options[+k - 1] : t.dests[+k - 1]?.node);
    return done();
  }
  if (ui.modal === 'trolley') {
    if (lower === 'z') return go('zoom');
    if (k.startsWith('Arrow')) { stepControl($m(), dir); return done(); }
    const n = +k; const opts = Game.trolleyOptions(); if (n >= 1 && n <= opts.length) { if (pOk) act('trolley', opts[n - 1]); return done(); }
    return;
  }
  if (ui.modal) return;
  if (lower === 'p') { if (!UI.passportLocked()) act('passport'); return done(); }
  if (lower === 'z') { if (canZoom()) act('zoom'); return done(); }
  const t = st.trail; const p = Game.cur(); if (!t || p.kind !== 'human') {
    if (isConfirm && ['feedback', 'postcard', 'orderResult', 'jury', 'summit'].includes(t?.phase)) return go('proceed');
    if (t && !/^(Shift|Control|Alt|Meta|CapsLock|Tab|Escape)$/.test(k) && Game.skipBeat()) return done(); // any other key skips the AI's next beat
    return;
  }
  switch (t.phase) {
    case 'pass': if (isConfirm) return go('pass'); break;
    case 'roll':
      if (isConfirm || lower === 'r') return go('roll');
      if (lower === 't') return go('trolley-open');
      if (lower === 'e') return go('express');
      break;
    case 'choose':
      if (k.startsWith('Arrow')) {
        Game.selectDest(dir);
        const row = $('#panel .dest.sel:enabled');
        if (row) UI.revealControl(row);
        return done();
      }
      if (isConfirm) { Game.choose(); return done(); }
      if (lower === 'r') return go('reroll');
      if (/^[1-9]$/.test(k) && +k <= t.dests.length) { if (now - ui.listAt >= gm) Game.choose(t.dests[+k - 1].node); return done(); }
      break;
    case 'question': {
      const q = st.question; const i = answerKey(lower);
      if (i >= 0 && !q.removed.includes(i)) {
        if ((/^[1-4]$/.test(k) || (lower === 'a' && allInQ === q)) && now - ui.revealGuardAt < gm) return done();
        return go('answer', i);
      }
      if (lower === 'f') return go('lifeline');
      break;
    }
    case 'feedback': case 'postcard': case 'orderResult': case 'jury': case 'summit': case 'stuck': case 'skipped':
      if (isConfirm) return go('proceed');
      if (lower === 's' && t.phase === 'summit') return go('summit-redraw');
      break;
    case 'vent': if (lower === 'y') return go('vent', '1'); if (lower === 'n') return go('vent', '0'); break;
    case 'wager':
      if (k.startsWith('Arrow')) { stepControl($m(), dir); return done(); }
      if (/^[0-9]$/.test(k) && +k <= Game.usualWagerCap(p)) return go('wager', k);
      if (lower === 'a' && Game.wagerCap(p) > Game.usualWagerCap(p)) { act('wager', String(Game.wagerCap(p))); allInQ = st.question; return done(); } // all in on a Grand Tour (S3-14)
      break;
    case 'order': if (/^[1-3]$/.test(k)) { if (pOk) act('order-pick', +k - 1); return done(); } break;
    case 'warp': if (/^[1-9]$/.test(k) && +k <= t.pending.options.length) { if (pOk) act('warp', t.pending.options[+k - 1]); return done(); } break;
    default:
  }
}
// S6-15: a gamepad (the standard layout) plays through the same keys. The D-pad is the arrow keys, A is Enter (or the focused button), B and Start
// are Escape, X is R (roll, re-roll), Select is P (passport), the shoulder buttons are F (50/50). While a question is open A, B, X, Y answer A to D.
// In a menu, a sheet or a page the D-pad moves the focus from button to button and A presses it. A press is acted on once, when the button goes down.
const PAD_KEYS = { 0: 'Enter', 1: 'Escape', 2: 'r', 4: 'f', 5: 'f', 8: 'p', 9: 'Escape', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' };
let padHeld = {}, padSteppedQ = null;
function stepControl(root, dir) {
  const skipPreview = !!root.querySelector('.map-list .preview-btn');
  const items = [...root.querySelectorAll('button:enabled, select:enabled, input[type=range]:enabled, a[href]')]
    .filter(b => b.offsetParent !== null && !b.closest('[inert]') && (!skipPreview || !b.classList.contains('preview-btn')));
  if (!items.length) return;
  const at = items.indexOf(document.activeElement);
  UI.revealControl(items[at < 0 ? (dir > 0 ? 0 : items.length - 1) : (at + dir + items.length) % items.length]);
}
// Up/down always moves on. Left/right operates the native field through
// the same input and change handlers as a pointer or keyboard edit.
function adjustControl(el, dir) {
  const before = el.value;
  if (el.matches('select')) el.selectedIndex = Math.max(0, Math.min(el.length - 1, el.selectedIndex + dir));
  else el.stepUp(dir * 5);
  if (before === el.value) return;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  if (document.activeElement.dataset.key === el.dataset.key) UI.revealControl(document.activeElement);
}
function padPress(i) {
  unlockAudio(); ui.input = 'keys';
  document.body.classList.add('pad-focus');
  const st = G.state, q = st.question;
  const over = ui.modal || ui.menuOpen || ui.confirm || ui.saveConflict || ui.crash;
  const asking = !over && q && q.chosen === null && (st.scene === 'quiz' || (st.scene === 'game' && st.trail?.phase === 'question' && Game.cur()?.kind === 'human'));
  if (!asking || padSteppedQ !== q) padSteppedQ = null;
  const qRoot = asking ? (!$m().hidden ? $m() : $('#scene-quiz')) : null;
  const ae = document.activeElement;
  const focusedQBtn = !!(asking && ae && (ae.tagName === 'BUTTON' || ae.tagName === 'A') && !ae.disabled && qRoot?.contains(ae) && !ae.closest('#topbar') && !ae.closest('[inert]'));
  const nonAnsQ = focusedQBtn && !ae.matches('[data-act="answer"]');
  // C4-14: the same moment the keys wait (S1-04) holds a face button back: an A that confirmed a place must not also answer the question it opened,
  // and a second A must not pick the first place of a list that has just appeared.
  const now = ms();
  const inPlay = (st.scene === 'game' || st.scene === 'quiz') && !ui.crash && !ui.saveConflict;
  if (asking && i <= 3 && !(i === 0 && (padSteppedQ === q || nonAnsQ)) && now - ui.revealGuardAt < keyGuardMs()) return;
  if (!over && i === 0 && st.scene === 'game' && st.trail && st.trail.phase === 'choose' && now - ui.listAt < keyGuardMs()) return;
  if (asking && i === 0 && focusedQBtn && (padSteppedQ === q || nonAnsQ)) return ae.click();
  if (asking && i <= 3) return onKey({ key: 'abcd'[i], preventDefault() {} });
  const menuLike = over || (st.scene !== 'game' && st.scene !== 'quiz');
  if (i >= 12 && i <= 15 && (menuLike || st.scene === 'quiz' || !$m().hidden || (st.scene === 'game' && st.trail?.phase !== 'choose'))) {
    const root = !$m().hidden ? $m() : $(st.scene === 'game' ? '#panel' : '#scene-' + st.scene);
    const field = document.activeElement;
    if (i >= 14 && root?.contains(field) && field.matches('select:enabled, input[type=range]:enabled')) {
      adjustControl(field, i === 14 ? -1 : 1);
    } else if (root) {
      stepControl(root, i === 12 || i === 14 ? -1 : 1);
      if (asking) padSteppedQ = q;
    }
    return;
  }
  if (i === 0 && ae && (ae.tagName === 'BUTTON' || ae.tagName === 'A') && !ae.disabled && (menuLike || !ae.closest('#topbar'))) {
    if (inPlay) {
      if (keyGuardLeft() > 0) return;
      lastActKey = now;
    }
    return ae.click();
  }
  if (PAD_KEYS[i]) onKey({ key: PAD_KEYS[i], preventDefault() {} });
}
const $m = () => $('#modal');
function pollPad() {
  let pads; try { pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : null; } catch (e) { return; }
  if (!pads) return;
  const now = {};
  for (const g of pads) if (g && g.connected) g.buttons.forEach((b, i) => { if (b && b.pressed) now[i] = true; });
  for (const i in now) if (!scores.pending && !padHeld[i]) padPress(+i);
  padHeld = now;
}

const answerKey = (l) => ({ a: 0, b: 1, c: 2, d: 3, 1: 0, 2: 1, 3: 2, 4: 3 }[l] ?? -1);

function trapFocus(e) {
  const modal = $('#modal');
  if (modal.hidden) return;
  const f = [...modal.querySelectorAll('.qcard, .vane-copy, button:not([disabled]), input, select, textarea')];
  if (modal.querySelector('.map-list')) f.push($('#btn-zoom'));
  if (!f.length) { e.preventDefault(); modal.tabIndex = -1; modal.focus(); return; }
  const i = f.indexOf(document.activeElement);
  if (modal.querySelector('.map-list')) {
    UI.revealControl(f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]);
    e.preventDefault();
  } else if (e.shiftKey && (i <= 0)) { f[f.length - 1].focus(); e.preventDefault(); }
  else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { f[0].focus(); e.preventDefault(); }
}

// ---------- loop ----------
let pageAway = false, checkpointed = false, hostHeld = false, frameId = null;
const hidden = () => pageAway || document.visibilityState === 'hidden';
function requestFrame() {
  if (!hidden() && frameId === null) frameId = requestAnimationFrame(loop);
}
function refreshDailyOffer() {
  if (hidden() || ui.crash || !G.state) return false;
  const sc = G.state.scene;
  const date = G.today();
  if (sc === 'title') {
    const practice = G.save.dailyUsed(date);
    const offer = ui.dailyOffer;
    if (!offer || offer.date !== date || offer.practice !== practice) {
      UI.update();
      return true;
    }
  } else if (sc === 'record' && ui.recordDate !== date) {
    UI.update();
    return true;
  }
  return false;
}
function visibility() {
  syncPause();
  if (hidden()) {
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    if (!checkpointed) { checkpointed = true; if (!ui.crash) saveOnLeave(); }
  } else {
    checkpointed = false;
    refreshDailyOffer();
    requestFrame();
  }
}
// Overlay entry and frame polling share this boundary. A release cannot charge time
// spent behind an earlier layer, or choose an AI response a second time.
function syncPause() {
  const detour = ['help', 'settings'].includes(G.state.scene) && ['game', 'quiz'].includes(prevScene);
  const modalBlocks = !!(ui.modal && !['trolley', 'routes'].includes(ui.modal));
  const localBlocked = !!(detour || ui.menuOpen || modalBlocks || ui.confirm || ui.saveConflict || ui.crash);
  const blocked = localBlocked || hostHeld;
  const on = hidden() || blocked;
  if (on && !G.paused) cancelBoardPress();
  if (on || R.view.reduced || stampPending?.receipt !== G.state.question) stampPending = null;
  if (G.paused !== on) lastT = null;
  Game.setPaused(on);
  setAudioPaused(localBlocked);
  setAudioHostHold(hostHeld);
  UI.syncLifecycle(on, hidden(), blocked);
  if (!ui.crash) syncSoundscape();
}

// Which music and which place the sound should be in: the title's rag in menus, the board's swing in play, the ticking piece
// under a question, the climbing piece on the spur and at the Summit question; the valley's ambience, and the district of the
// active token on the board. Cheap enough for every frame: it only speaks to the audio when the answer changes.
const SPUR_MAX_HOPS = Math.max(1, hops(SPUR_ENTRY, TOWER, true));
let soundKey = '';
function syncSoundscape() {
  const st = G.state; if (!st) return;
  const t = st.trail;
  let music = 'title', ambience = 'valley', wind = 0, tension = 0, clock = 0, clockRem = 0, musicFade;
  const cad = activeResultCadence();
  if (cad && st.scene === cad.scene) {
    music = null;
    ambience = cad.ambience || 'valley';
    wind = cad.wind || 0;
    musicFade = RESULT_OUTGOING_FADE;
  } else if (st.scene === 'quiz') {
    music = 'question';
  } else if (st.scene === 'game' && t) {
    const p = Game.cur(), n = NODES[p.node], q = st.question, asking = (t.phase === 'question' || t.phase === 'feedback') && q;
    const climbing = n.district === 'mountain' || (asking && q.purpose === 'summit');
    music = climbing ? 'summit' : asking ? 'question' : 'board';
    ambience = n.district && n.district !== 'mountain' ? n.district : n.district === 'mountain' ? 'mountain' : 'valley';
    if (ambience === 'mountain') {
      const rem = hops(n.id, TOWER, true);
      wind = Math.max(0, Math.min(1, 1 - rem / SPUR_MAX_HOPS));
    }
  }
  if (timerRunning()) {
    const q = st.question;
    clock = 1;
    clockRem = q ? Math.max(0, q.timeLeft) : 0;
    tension = q && q.timeLeft <= 5 ? 1 : 0;
  }
  const rawNight = R.view.theme === 'dark' ? 1 : R.view.duskOn ? Math.max(0, Math.min(1, R.view.duskA || 0)) : 0;
  const night = Math.round(rawNight * 20) / 20;
  const key = [music || 'none', ambience, wind.toFixed(2), night.toFixed(2), tension, clock, clock ? Math.ceil(clockRem) : 0].join('|');
  if (key !== soundKey) {
    soundKey = key;
    setSoundscape(musicFade !== undefined ? { music, ambience, wind, night, tension, clock, clockRem, musicFade } : { music, ambience, wind, night, tension, clock, clockRem });
  }
}
onResultCadenceEnd(syncSoundscape);
let lastT = null, fpsFrames = 0;
let clockCard = null, tickSec = -1, warned = new Set();
// One bad frame must not end the loop for good: the next frame is always scheduled, and the player gets a way out.
function loop(ts) {
  frameId = null;
  if (hidden()) return;
  try { frameStep(ts); } catch (e) { UI.showCrash(); } finally { requestFrame(); }
}
function frameStep(ts) {
  // Animation steps are capped at 50 ms so a stall never teleports tokens; the answer timer runs on wall-clock
  // time (capped at 0.5 s for a backgrounded tab), so a 10 s timer is 10 s even on a slow device.
  if (!hostHeld) pollPad();
  syncPause(); noteOverlay();
  const raw = lastT === null || G.paused ? 0 : Math.max(0, (ts - lastT) / 1000);
  const dt = Math.min(0.05, raw), tdt = Math.min(0.5, raw);
  lastT = G.paused ? null : ts;
  fpsFrames++;
  if (G.paused) {
    if ((R.view.dirty || (R.view.paintedRev | 0) < (R.view.rev | 0)) && !ui.crash) R.frame(0, G.state, true);
    return;
  }
  syncSoundscape(); UI.coachTick();
  const st = G.state;
  // question timer (humans only in the Trail Game)
  const q = st.question;
  if (timerRunning()) {
    // A bank entry can be drawn twice. Advice and pause retain the same question object.
    if (clockCard !== q) { clockCard = q; tickSec = -1; warned.clear(); }
    q.timeLeft -= tdt;
    const sec = Math.ceil(q.timeLeft);
    if (sec !== tickSec && sec <= 5 && sec > 0) { tickSec = sec; sfx('tick', { sec }); }
    if ((sec === 10 || sec === 5) && sec < q.timeMax && !warned.has(sec)) {
      warned.add(sec); UI.announce(`${sec} seconds left.`);
    }
    if (q.timeLeft <= 0) { q.timeLeft = 0; UI.announce('Time is up.'); Game.answer('timeout'); if (st.mode !== 'trail') Quiz.settle(); }
    UI.updateTimerBar();
  }
  R.frame(dt, st, G.paused);
}

// Whether a question's answer timer is counting down now.
function timerRunning() {
  const st = G.state, q = st.question;
  const human = st.mode !== 'trail' || (st.trail && Game.cur()?.kind === 'human');
  return !!(!G.paused && q && q.chosen === null && q.timeMax > 0 && human && !ui.modal && !ui.menuOpen && !ui.confirm && !ui.saveConflict && !ui.crash && (st.scene === 'quiz' || (st.scene === 'game' && st.trail.phase === 'question')));
}

// ---------- Android Back guard ----------
// Android's Back (an edge swipe or the Back key) leaves the page, and on a tab's first page it closes the tab, so a stray swipe would end a
// trip or a quiz in progress. While one is in progress the game keeps one extra history entry: the first Back lands on it, closes what is
// open over the play (the pause menu, the Passport, a confirm, the help or settings page) or pauses a running answer timer and says how to
// leave, and the next Back leaves as usual. The entry is pushed from a press (Chrome skips entries pushed without one) and is never put back
// on its own, so the guard costs at most one extra Back. Inside the site's player frame the entry is the frame's own.
const BG = { android: IS_ANDROID, armed: false, skip: 0, arms: 0, caught: 0 };
const onGuardEntry = () => { try { return !!(history.state && history.state.hsgGuard); } catch (e) { return false; } };
// In progress: a Trail Game that is not over, or a quiz that has not reached its results; also while its help or settings page is open over it.
function backGuardLive() {
  const st = G.state; if (!BG.android || !st || ui.crash) return false;
  const sc = st.scene === 'help' || st.scene === 'settings' ? prevScene : st.scene;
  if (sc === 'game') return st.mode === 'trail' && !!st.trail && st.trail.phase !== 'over';
  if (sc === 'quiz') return !!st.quiz && !st.quiz.done && st.mode !== 'trail';
  return false;
}
function armBackGuard() {
  if (BG.armed || !backGuardLive()) return;
  try { history.pushState({ hsgGuard: 1 }, ''); BG.armed = true; BG.arms++; } catch (e) { /* history locked (a sandboxed frame) */ }
}
function disarmBackGuard() {
  if (!BG.armed) return;
  BG.armed = false;
  // Step off the entry, so the next Back leaves at once instead of landing on a guard that no longer guards anything.
  if (onGuardEntry()) { BG.skip++; try { history.back(); } catch (e) { BG.skip--; } }
}
// Something open over the play that Back closes, the way Escape does.
const overlayOpen = () => !!(ui.saveConflict || ui.confirm || ui.menuOpen || ui.modal || G.state.scene === 'help' || G.state.scene === 'settings');
function closeOverlay() {
  if (ui.saveConflict) act('save-conflict-dismiss');
  else if (ui.confirm) act('confirm-no');
  else if (ui.menuOpen || ui.modal) act('close-modal');
  else if (G.state.scene === 'help' || G.state.scene === 'settings') act('back');
  else return false;
  return true;
}
let overlayWas = false, overlayClosedAt = -1e9;
function noteOverlay() { const up = overlayOpen(); if (overlayWas && !up) overlayClosedAt = ms(); overlayWas = up; }
for (const ev of ['pointerup', 'click', 'keydown']) on(document, ev, () => { if (BG.android && !BG.armed) setTimeout(armBackGuard, 0); }, { passive: true, capture: true }); // after the press's own handler, so the press that starts a trip arms it
on(window, 'popstate', () => {
  const was = BG.armed;
  BG.armed = onGuardEntry();
  if (BG.skip) { BG.skip--; return; }
  if (hostHeld) return;
  if (!was || BG.armed) return;
  BG.caught++;
  cancelBoardPress();
  noteOverlay();
  if (closeOverlay()) return;
  if (G.state.scene === 'quiz' && countedDaily(G.state.quiz)) return leaveQuiz();
  if (ms() - overlayClosedAt < 700) return; // a press just closed something: that press was the start of this Back swipe
  if (!backGuardLive()) return;
  const quiz = G.state.scene === 'quiz';
  if (!quiz) saveOnLeave(); // an open question is kept with its time left, as when the page is hidden
  if (timerRunning()) { if (quiz) ui.confirm = { kind: 'quit-quiz' }; else ui.menuOpen = true; UI.update(); } // the clock stops while the pause menu (or the quit question) is open
  UI.notice(quiz ? 'Go back again to leave the quiz.' : 'Go back again to leave the trail.');
});
on(window, 'pageshow', () => { BG.armed = onGuardEntry(); BG.skip = 0; });
// The CSS px kept clear at each side edge on Android (feel.css --edge-guard; 0 without the android class).
const edgeGuardPx = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--edge-guard')) || 0;
function setAndroid(on) {
  document.documentElement.classList.toggle('android', on); // keeps buttons out of the Back-gesture edge strips (feel.css)
  R.setEdgeGuard(on ? edgeGuardPx() : 0); // and the board's spaces (render.js)
}

// ---------- test hooks ----------
function publicState() {
  const st = G.state, t = st.trail, v = R.view, ae = document.activeElement, to = v.travelOffer;
  return JSON.parse(JSON.stringify({
    scene: st.scene, mode: st.mode, settings: st.settings, asked: st.asked,
    trail: t ? { target: t.target, qdiff: Game.qdiffOf(t), timerStart: t.timerStart ?? null, timerMixed: t.timerMixed === true, timer: Game.trailTimer(t), round: t.round, turn: t.turn, phase: t.phase, roll: t.roll, rollSeq: t.rollSeq || 0, rerolled: t.rerolled, sel: t.sel,
      dests: t.dests.map((d) => d.node), destPaths: t.dests.map((d) => d.path),
      players: t.players.map(({ id, name, persona, kind, level, node, stamps, tickets, rerolls, skill, skip, correct, answered, shape, color, lap, ascentSteep, ascentPrep }) => ({ id, name, persona, kind, level, node, stamps, tickets, rerolls, skill, skip, correct, answered, shape, color, lap: lap | 0, ascentSteep: !!ascentSteep, ascentPrep: !!ascentPrep })),
      pending: t.pending, winner: t.winner, runId: G.lastRecord?.runId, finishSnapshot: G.lastRecord?.snapshot || null, lapBell: !!t.lapBell, final: t.final || null, log: t.log.slice(0, 6) } : null,
    question: st.question, quiz: st.quiz,
    board: { nodes: NODES.length, start: START, tower: TOWER, trailhead: TRAILHEAD, spurEntry: SPUR_ENTRY, trolleys: TROLLEYS, landmarks: LANDMARK, vents: VENT_PAIRS,
      types: NODES.map((n) => n.type), cats: NODES.map((n) => n.cat || null), costs: NODES.map((n) => n.cost) },
    coach: { step: ui.coachStep, tip: ui.coachSaid, input: ui.input },
    say: G.say,
    ui: {
      held: G.paused, framePending: frameId !== null, waits: Game.waits(), aiPlan: Game.pendingPlan(), rng: G.rng.state,
      motion: { poses: v.tok, particles: v.particles.length, particleCap: R.MAX_PARTICLES, rings: v.particles.filter(p => p.kind === 'ring').length,
        animations: v.anims.length, moving: !!v.journey, dirty: !!v.dirty, rev: v.rev | 0, paintedRev: v.paintedRev | 0, cam: v.cam },
      ceremony: !!ui.journalCeremony, dailyOffer: ui.dailyOffer ? { ...ui.dailyOffer } : null, gaugeKey: ui.gaugeKey || null, rings: v.ringAlpha, ringFirst: v.ringFirst, choiceScrim: v.choiceScrim || 0, frames: fpsFrames, draws: v.draws | 0, cacheBuilds: v.cacheBuilds, cacheWidth: v.cache ? v.cache.width : 0, pathBuilds: R.pathStats().builds, keyGuard: keyGuardLeft(), keyGuardMs: keyGuardMs(), revealAt: ui.revealAt, revealGuard: Math.max(0, Math.round(keyGuardMs() - (ms() - ui.revealGuardAt))), listAt: ui.listAt, promptAt: ui.promptAt, tip: v.tip ? { id: v.tip.id, text: v.tip.text } : null, nudge: v.nudge ? v.nudge.id : null, fx: { ...v.fx }, bubble: v.bubble ? v.bubble.text : null, modal: ui.modal, menu: ui.menuOpen, crash: !!ui.crash, travelPreview: to ? { kind: to.kind, from: to.from, options: to.options.slice(), selected: to.selected } : null, camera: v.mode, reduced: v.reduced, theme: document.body.dataset.theme, dusk: v.duskA, duskGliding: v.duskGliding, focus: ae ? (ae.dataset.key || ae.id || ae.tagName) : null },
    bank: BANK.length, storage: G.save.ok, audio: { ...audioStats },
    art: { enabled: ART.enabled, pending: ART.pending, failed: ART.failed.slice(), loaded: Object.keys(ART.imgs).filter((k) => ART.imgs[k].ok), states: Object.fromEntries(Object.entries(ART.imgs).map(([k, r]) => [k, r.state])) },
  }));
}

window.__game = {
  seed(n) { G.state.rngSeed = n; G.rng = makeRng(n); return n; },
  getState: publicState,
  destAlpha: (age) => R.destAlpha(age), // test hook: how visible the rings of the places are at a given age after a roll (S1-09)
  resizeSettle(ms) { R.view.settleMs = ms; }, // test hook: how long a resize must be still before the board cache is rebuilt for a small change of size
  audioList,
  coachTexts: (input) => UI.coachTexts(input),
  voices: () => Game.AI_LINES,
  tripMinutes: (seats, target, speed) => Game.tripMinutes(seats, target, speed),
  audioRender,
  cue: sfx,
  audioState: audioInfo,
  setState(s) {
    const st = G.state;
    if (s.settings) changeSettings(s.settings);
    if (s.trail && st.trail) {
      const { players, ...rest } = s.trail;
      Object.assign(st.trail, rest);
      if (players) players.forEach((pp, i) => { if (pp && st.trail.players[i]) { Object.assign(st.trail.players[i], pp); if (pp.node !== undefined && NODES[pp.node]) { const n = NODES[pp.node]; const tp = R.tokenPos(st.trail.players[i]); tp.x = n.x; tp.y = n.y; } } });
      R.markDirty();
    }
    if (s.question !== undefined) st.question = s.question === null ? null : Object.assign(st.question || {}, s.question);
    if (s.asked) st.asked = s.asked.slice();
    UI.update(); syncSoundscape(); return true;
  },
  // Idle = no pending paint revision, no tween, camera settled, board art decoded, and the modal's 0.22 s rise transition has finished.
  isIdle() { const now = ms(), v = R.view, t = G.state.trail; return !v.dirty && (v.paintedRev | 0) >= (v.rev | 0) && !v.lost && !R.isAnimating() && R.camSettled() && !R.artBusy() && (v.reduced || ((G.paused || (!v.duskGliding && (v.backdrop || G.state.mode !== 'trail' || t?.phase !== 'choose' || !!v.travelOffer || t.players[t.turn]?.kind !== 'human' || v.ringAlpha >= 1))) && now - ui.modalAt > 300 && now - ui.revealAt > 760 && now - (ui.answerAt || 0) > 1000)); },
  scene(name) { scene(name); return G.state.scene; },
  newGame(opts = {}) {
    if (opts.seed !== undefined) this.seed(opts.seed);
    const mode = opts.mode || 'trail';
    if (mode === 'trail') startTrail({ players: opts.players, target: opts.target || 6, qdiff: opts.qdiff });
    else if (mode === 'daily') startQuiz('daily', { date: opts.date || G.today() });
    else startQuiz(mode, { era: opts.era });
    return publicState();
  },
  act(name, ...args) {
    const t = G.state.trail;
    switch (name) {
      case 'roll': return Game.roll(args[0]);
      case 'nearestStamp': { const n = Game.nearestStamp(); return n && { name: NODES[n.id].name, spaces: n.spaces }; }
      case 'choose': return Game.choose(args[0]);
      case 'chooseIndex': return t && t.dests[args[0]] ? Game.choose(t.dests[args[0]].node) : false;
      case 'answer': { const r = Game.answer(args[0]); if (r && G.state.mode !== 'trail') Quiz.settle(); return r; }
      case 'continue': if (G.state.scene === 'quiz') { Quiz.next(); return true; } return Game.proceed();
      case 'wager': return Game.setWager(args[0]);
      case 'order': return Game.order(args[0]);
      case 'orderCorrect': { const ev = t.pending.events; return Game.order([0, 1, 2].sort((a, b) => ev[a].y - ev[b].y)); }
      case 'vent': return Game.vent(args[0]);
      case 'warp': return Game.warp(args[0]);
      case 'trolley': return Game.trolley(args[0]);
      case 'reroll': return Game.reroll();
      case 'express': return Game.express();
      case 'lifeline': return Game.lifeline();
      case 'pass': Game.pass(); return true;
      case 'finishAnim': R.finishAnims(); return true;
      case 'ui': act(args[0], args[1]); return true;
      case 'stopAI': Game.stopAI(); return true;
      case 'hostHold': G.hooks.hostHold(args[0]); return true;
      case 'toastAchievements': UI.toastAchievements(args[0], args[1]); return true;
      case 'adj': return ADJ[args[0]].slice();
      case 'aiSample': return Game.aiAccuracySample(args[0], args[1], args[2]);
      // board geometry for tests: node positions and radii (board units), and a node's position on screen (CSS px)
      case 'geo': {
        const v = R.view, tm = v.travelMarks, cp = (a) => (a || []).map((m) => ({ ...m })), pb = v.plateBoxes || [];
        return { w: BOARD_W, h: BOARD_H, squash: BOARD_SQUASH, horizon: GEO_META?.horizon || 0, tracks: GEO_META?.tracks || [],
          edges: GEO_META?.edges, nodes: NODES.map((n) => ({ x: n.x, y: n.y, r: R.spaceR(n), drawR: R.drawSpaceR(n), type: n.type })),
          plates: cp(pb),
          plateRects: pb.map((b) => { const mx = b.key === 'credits' ? 2 : 5, my = b.key === 'credits' ? 2 : 3; const [l, tp] = R.worldToScreen(b.x - b.w / 2 - mx, b.y - b.h / 2 - my); const [r, bt] = R.worldToScreen(b.x + b.w / 2 + mx, b.y + b.h / 2 + my); return { key: b.key, text: b.text, l, t: tp, r, b: bt }; }),
          travelMarks: { tickets: cp(tm?.tickets), checks: cp(tm?.checks), uncollected: cp(tm?.uncollected), beacons: cp(tm?.beacons) },
          steamSources: R.STEAM_SRC(), thermalVents: THERMAL_VENTS.slice(), coldSpringPair: COLD_SPRING_PAIR.slice(), hasTrack: !!v.hasTrack, trailGate: v.trailGate ? { ...v.trailGate } : null, tip: v.tipBox || null, bubble: v.bubbleBox || null, stacks: v.stackCues || [] };
      }
      case 'tokenLayout': return t ? R.tokenLayout(t).map((it) => ({ id: it.p.id, seat: it.seat, shape: it.p.shape, act: it.act, x: it.x, y: it.y, scale: it.scale, lift: it.lift, lean: it.lean, sq: it.sq, warpScale: it.warpScale, owner: it.owner, travelKind: it.travelKind, groupSize: it.groupSize })) : [];
      case 'particles': return R.view.particles.map((q) => ({ x: q.x, y: q.y, vx: q.vx, vy: q.vy, life: q.life, max: q.max, kind: q.kind, c: q.c, s: q.s, g: q.g }));
      case 'nudge': { const nu = R.view.nudge; return nu && NODES[nu.id] ? { id: nu.id, age: R.view.time - nu.at, ...R.nudgeRadius(NODES[nu.id], R.view.time - nu.at) } : null; }
      case 'burst': R.burst(args[0] ?? 500, args[1] ?? 400, args[2] || ['#D7263D', '#1D5BD6', '#F2A90C'], args[3] ?? 26, args[4] || 'spark'); return R.view.particles.length;
      case 'streetcar': return R.streetcarPose(args[0] ?? (R.view.reduced ? 30 : R.view.time));
      case 'horse': return R.horsePose(args[0] ?? (R.view.reduced ? 0 : R.view.time));
      case 'railPoint': return R.railPoint(args[0]);
      case 'ambient': return R.ambientInfo();
      case 'ambientTime': R.view.time = Number(args[0]) || 0; R.markDirty(); R.frame(0, G.state); return R.view.time;
      case 'mapHit': {
        const r = $('#board').getBoundingClientRect();
        return R.hitDest(args[0] - r.left, args[1] - r.top, t);
      }
      case 'screenOf': { const n = NODES[args[0]]; const [x, y] = R.worldToScreen(n.x, n.y); const r = $('#board').getBoundingClientRect(); return [r.left + x, r.top + y]; }
      default: return false;
    }
  },
  fpsFrames: () => fpsFrames,
  // Android Back guard (see armBackGuard). {android: true|false} turns the Android behaviour (the guard and the edge insets) on or off; {arm: true} arms it now if play is live.
  backGuard(o) {
    if (o && typeof o.android === 'boolean') { BG.android = o.android; setAndroid(o.android); if (!o.android) disarmBackGuard(); }
    if (o && o.arm) armBackGuard();
    return { android: BG.android, armed: BG.armed, onEntry: onGuardEntry(), live: backGuardLive(), arms: BG.arms, caught: BG.caught };
  },
  // Canvas context-loss recovery (render.js watchContext): whether the board's context is lost, how many times it was recovered, whether the board cache exists.
  canvasLoss() { return { lost: R.view.lost, recoveries: R.view.recoveries, cache: !!R.view.cache }; },
};

// ---------- boot ----------
function boot() {
  noted(G.save.load());
  noted(G.save.settleJournal(G.today())); // C4-08, C4-04
  G.state = newState();
  G.rng = makeRng((Date.now() ^ 0x5eed) >>> 0);
  ui.finishCoach = () => changeSettings({ seenCoach: true });
  R.initView($('#board'));
  R.watchContext(); R.view.onRestore = () => UI.repaintIcons();
  setAndroid(IS_ANDROID);
  G.view = R.view;
  applySettings();
  if (window.matchMedia) {
    on(window.matchMedia('(prefers-color-scheme: dark)'), 'change', () => applySettings());
    on(window.matchMedia('(prefers-reduced-motion: reduce)'), 'change', () => applySettings());
  }
  on(window, 'resize', () => UI.syncToastHeight());
  wireInput();
  scores.connect(window, () => { if (['record', 'win', 'results'].includes(G.state.scene)) UI.update(); });
  scene('title');
  requestFrame();
}
boot();
