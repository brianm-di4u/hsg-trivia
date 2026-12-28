// DOM UI: scenes, side panel, modals, question card, keyboard map, live announcements.
// Rendering is "compute HTML → write only if changed" per region, preserving focus by data-key.
import { esc, hash32, canVibrate } from './util.js';
import { CATS, CAT, ERA, ERA_MODES, eraCount, BANK } from './data.js';
import { NODES, DISTRICTS, DISTRICT, TRAILHEAD, TRAIL_FORK, TOWER, hops, climbInfo, stampCount, ventPartner, isColdSpring } from './board.js';
import { drawIcon, drawLandmarkRim, drawStamp, shade, tokenPath, tokenFootOffset, THEMES, TOKEN_NAMES, TOKEN_ART_NAMES, TOKEN_SHAPES, TOKEN_COLORS } from './art.js';
import * as Game from './game.js';
import { G, ECON } from './game.js';
import * as Quiz from './quiz.js';
import { sfx } from './audio.js';
import * as Assets from './assets.js';
import { liveStreak, dailyHistory } from './save.js';
import { scores } from './scores.js';
import { ACHIEVEMENTS, ACH, JOURNAL_BEFORE, COVERS, TITLES, LEVELS, LEVEL_NAMES, TARGET_SIZES, TARGET_NAMES, coverOf, coverUnlocked, titleName } from './record.js';

const $ = (s) => document.querySelector(s);
const last = {};
export const ui = { input: (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? 'touch' : 'mouse', coachStep: 0, coachBits: 0, coachCur: -1, coachAt: 0, coachElapsed: 0, coachSeen: false, coachSaid: '', pageHidden: false, blocked: false, finishCoach() {}, modal: null, ppWho: null, setup: null, menuOpen: false, confirm: null, saveConflict: false, crash: false, recoveryNote: null, focusNext: null, modalAt: 0, revealAt: 0, revealGuardAt: -1e9, revealQ: null, listAt: 0, listSig: '', panelTaskSig: '', gaugeKey: null, gaugeDone: false, travelPreview: null, travelSig: '', journalFacts: {}, badgeNotes: {}, reviewOpen: {}, reviewQuiz: null, allModes: false, recordBack: 'title', recordReturn: null, setupBack: 'title', setupReturn: null, dailyOffer: null, recordDate: null };

// ---------- small render helpers ----------
// Painted art (assets/), tracked through Assets.observe() for single-settlement decode/failure fallback.
function readyArtSrc(name) {
  return Assets.has(name) ? `assets/${name}.webp` : null;
}
const ico = (icon, color, ink, size = 28, cls = '', landmark = false) => `<canvas class="ico ${cls}" width="${size * 2}" height="${size * 2}" style="width:${size}px;height:${size}px" data-icon="${icon}" data-color="${color || ''}" data-ink="${ink}"${landmark ? ' data-landmark="1"' : ''} aria-hidden="true"></canvas>`;
const tokenShape = (p) => {
  if (TOKEN_SHAPES.includes(p?.shape)) return p.shape;
  return TOKEN_SHAPES[(Number.isInteger(p?.id) && p.id >= 0 ? p.id : 0) % TOKEN_SHAPES.length];
};
const shapeLabel = (p) => {
  const shape = tokenShape(p);
  const idx = TOKEN_SHAPES.indexOf(shape);
  return Assets.has('pawn-' + shape) ? TOKEN_ART_NAMES[idx] : TOKEN_NAMES[idx];
};
const tokenIco = (p, size = 22) => {
  const shape = tokenShape(p);
  const idx = TOKEN_SHAPES.indexOf(shape);
  const color = typeof p?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : TOKEN_COLORS[idx];
  const key = 'pawn-' + shape;
  const src = readyArtSrc(key);
  return (src
    ? `<img class="tok pawn" data-art="${key}" data-shape="${shape}" data-tcolor="${color}" data-art-size="${size}" src="${src}" alt="" width="${Math.round(size * 0.87)}" height="${size}" aria-hidden="true">`
    : `<canvas class="tok" width="${size * 2}" height="${size * 2}" style="width:${size}px;height:${size}px" data-shape="${shape}" data-tcolor="${color}" aria-hidden="true"></canvas>`);
};
const btn = (act, label, { arg = '', cls = '', key = '', hint = '', dis = false, auto = false, attrs = '' } = {}) =>
  `<button class="btn ${cls}" data-act="${act}" data-arg="${esc(arg)}" data-key="${esc(key || act + ':' + arg)}"${dis ? ' disabled' : ''}${auto ? ' data-autofocus' : ''}${attrs ? ' ' + attrs : ''}>${label}${hint ? `<span class="kbd" aria-hidden="true">${hint}</span>` : ''}</button>`;
// A radio group is one Tab stop (the chosen option; the first when none matches) and the arrow keys move inside it (see main.js).
const stop = (on, i, any) => (on || (!any && i === 0) ? 0 : -1);
const TICKET = '<svg class="ticket" viewBox="0 0 24 16" aria-hidden="true"><path d="M2 2h20v4a2 2 0 0 0 0 4v4H2v-4a2 2 0 0 0 0-4z" fill="currentColor"/><path d="M15 3v10" stroke="var(--color-surface)" stroke-width="1.4" stroke-dasharray="1.6 1.4"/></svg>';
export const NEWER_SAVE_NOTE = 'This visit is not being saved, because the saved game comes from a newer version of Valley of Vapors.';
const saveWarn = () => (G.save.newer ? `<p class="save-warn" role="status">${NEWER_SAVE_NOTE}</p>` : G.save.ok ? '' : '<p class="save-warn" role="status">Progress is not being saved in this browser.</p>');
const savedTripNote = () => (G.save.saveQuarantined ? '<p class="save-warn" role="status">Saved data could not be read, so it was set aside.</p>'
  : G.save.trailDiscarded ? '<p class="save-warn" role="status">A saved trip could not be read, so it was set aside.</p>'
  : ui.recoveryNote ? `<p class="save-warn" role="status">${esc(ui.recoveryNote)}</p>`
  : G.save.walletRecovered ? '<p class="save-warn" role="status">A negative ticket balance was restored to zero. Your stamps and rides are safe.</p>' : '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const AI_SPEED_LABEL = { normal: 'Relaxed', brisk: 'Brisk', fast: 'Fast' };
const pts = (n) => Number(n).toLocaleString('en-US');
const timerWords = (s) => (s ? s + ' s timer' : 'no timer');
// A best score with what it was made of, for the results: "1,820 (8 of 10, 30 s timer)" (S3-12).
const bestWords = (n, m) => pts(n) + (m ? ` (${m.right} of ${m.total}, ${timerWords(m.timer)})` : '');
// A date for a person: "Nov 12" (the saved and shared forms stay 2026-11-12).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayWords = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m && MONTHS[+m[2] - 1] ? `${MONTHS[+m[2] - 1]} ${+m[3]}` : String(iso || ''); };
const DIFF_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const eraName = (id) => (ERA[id] ? ERA[id].name : 'Any era');
// The period lettered on a question's painting (S4-04): the era and its years, from the timeline data; a question of no one era has none.
const eraTag = (id) => (ERA[id] ? ERA[id].name + (ERA[id].start > 0 ? ` ${ERA[id].start}–${ERA[id].end}` : '') : '');
const DIST_OF = Object.fromEntries(DISTRICTS.map((d) => [d.cat, d]));
const SUBJECT_ART = [
  [/arlington/i, 'central', 'Central Avenue'], [/mountain tower|hot springs mountain/i, 'tower', 'Hot Springs Mountain'],
  [/oaklawn|racing|derby|thoroughbred|jockey/i, 'oaklawn', 'Oaklawn'], [/bathhouse|bath house|bathhouse row|fordyce|quapaw|buckstaff|maurice|superior|ozark|lamar|hale bath/i, 'row', 'Bathhouse Row'],
  [/lake (ouachita|hamilton|catherine)|garvan|\bdam\b|fishing|bass/i, 'lakes', 'The Lakes'], [/whittington|ballpark|spring training|baseball|majestic park|fogel|ban johnson/i, 'ballfields', 'The Ballfields'],
  [/happy hollow|mcleod/i, 'hollow', 'Happy Hollow'], [/park avenue|motor court|motel|velda rose/i, 'park', 'Park Avenue'], [/bridge street|parade/i, 'bridge', 'Bridge Street'],
];
function cardArt(q) {
  const text = q.text; // never the answer: the picture is shown before the player has chosen
  for (const [re, key, name] of SUBJECT_ART) if (re.test(text) && Assets.has('land-' + key)) return { key: 'land-' + key, src: readyArtSrc('land-' + key), name };
  const d = DIST_OF[q.category]; return d && Assets.has('land-' + d.key) ? { key: 'land-' + d.key, src: readyArtSrc('land-' + d.key), name: d.name } : null;
}
// Unified pre-answer metadata fairness guard (W6-P-N01 / W6-S1-01 / W6-S1-05 / CD-WF6-27): withhold spoiling/misdirecting metadata until answered.
const CHOICE_DATE_RE = /\b(?:1[4-9]\d{2}|20[012]\d|1[4-9]\d0s|20[012]0s)\b/;
const GENERIC_PLACE_TOKENS = new Set(['the', 'hot', 'springs', 'avenue', 'street']);
const placeTokens = (s) => (String(s || '').toLowerCase().match(/[a-z0-9]+/g) || []);
export function hasDateChoice(q) {
  return Array.isArray(q?.choices) && q.choices.some((c) => CHOICE_DATE_RE.test(String(c || '')));
}
export const isUndatedPresidentPrompt = (q) => /\bwhich\b[^?]*\bpresident\b/i.test(q?.text || '') && !CHOICE_DATE_RE.test(q?.text || '');
export function bannerSpoilsAnswer(q, art) {
  if (!art?.name || !Array.isArray(q?.choices)) return false;
  const answer = q.choices[q.correctIndex];
  if (typeof answer !== 'string' || !answer) return false;
  const artTokens = placeTokens(art.name).filter((t) => !GENERIC_PLACE_TOKENS.has(t));
  if (!artTokens.length) return false;
  const promptTokens = new Set(placeTokens(q.text));
  const answerTokens = new Set(placeTokens(answer));
  return artTokens.some((t) => answerTokens.has(t) && !promptTokens.has(t));
}
export function preAnswerMetadataGuard(q, art = null) {
  const answered = q?.chosen !== null && q?.chosen !== undefined;
  return {
    showPeriod: answered || (!hasDateChoice(q) && !isUndatedPresidentPrompt(q)),
    showBanner: answered || !bannerSpoilsAnswer(q, art),
  };
}
const STAMP_ROT = { row: -9, bridge: 6, central: -4, oaklawn: 8, lakes: -7, ballfields: 5, hollow: -11, park: 7 };
const stampImg = (d, have, size = 92) => {
  const key = 'stamp-' + d.key;
  const src = readyArtSrc(key);
  return src ? `<img class="stampimg" data-art="${key}" data-d="${d.key}" data-have="${have ? 1 : 0}" data-art-size="${size}" src="${src}" alt="" width="${size}" height="${size}" style="--rot:${STAMP_ROT[d.key] || 0}deg" aria-hidden="true">`
    : `<canvas class="stampc" width="${size * 2}" height="${size * 2}" data-d="${d.key}" data-have="${have ? 1 : 0}" style="width:${size}px;height:${size}px" aria-hidden="true"></canvas>`;
};

function paintCanvases(root) {
  root.querySelectorAll('img[data-art]').forEach((im) => {
    const key = im.dataset.art;
    if (Assets.status(key) === 'failed') replaceImgWithFallback(im);
    else Assets.observe(im, key);
  });
  const dark = document.body.dataset.theme === 'dark';
  root.querySelectorAll('canvas.ico').forEach((c) => {
    const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    const s = c.width / 2;
    const lm = c.dataset.landmark === '1';
    if (c.dataset.color) { g.fillStyle = c.dataset.color; g.beginPath(); g.arc(s, s, s * (lm ? 0.78 : 0.96), 0, 7); g.fill(); }
    if (lm) drawLandmarkRim(g, s, s, s * 0.84, { outerW: Math.max(2.6, s * 0.19), innerW: Math.max(1.5, s * 0.11), notch: 0.14, dark });
    const ink = c.dataset.ink === 'currentColor' ? getComputedStyle(c).color : c.dataset.ink;
    drawIcon(g, c.dataset.icon, s, s, s * (lm ? 0.52 : c.dataset.color ? 0.6 : 0.85), ink);
  });
  root.querySelectorAll('canvas.tok').forEach((c) => {
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); const s = c.width / 2;
    const r = s * 0.7, onPlinth = !!c.closest('.plinth');
    // On the winner plinth, seat every fallback shape's visible bottom flush on the brass top across scales.
    const cy = onPlinth ? c.height - s * 0.16 - tokenFootOffset(c.dataset.shape, r) : s;
    tokenPath(g, c.dataset.shape, s, cy, r); g.fillStyle = c.dataset.tcolor; g.fill(); g.lineWidth = s * 0.14; g.strokeStyle = '#141414'; g.stroke();
  });
  root.querySelectorAll('canvas.stampc').forEach((c) => {
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    const d = DISTRICTS.find((x) => x.key === c.dataset.d); const T = THEMES[dark ? 'dark' : 'light'];
    const cat = dark ? { ...CAT[d.cat], color: shade(CAT[d.cat].color, 0.42) } : CAT[d.cat];
    drawStamp(g, c.width / 2, c.height / 2, c.width * 0.42, cat, d, c.dataset.have === '1', T, c.dataset.have === '1' ? -0.15 : 0);
  });
}

// In-place DOM art hydration and error fallback: swaps only the individual image slot without rewriting regions, losing focus, or rebuilding terrain caches.
function invalidateRegionFor(el) {
  if (!el) return;
  if (el.closest('#panel')) last.panel = '';
  else if (el.closest('#modal')) last.modal = '';
  else {
    const sc = el.closest('[id^="scene-"]');
    if (sc) last[sc.id.slice(6)] = '';
  }
}
function replaceImgWithFallback(im) {
  const parent = im.parentElement;
  if (!parent) return;
  invalidateRegionFor(parent);
  if (im.classList.contains('pawn')) {
    const size = Math.max(12, Number(im.dataset.artSize) || Number(im.getAttribute('height')) || 22);
    const cv = document.createElement('canvas');
    cv.className = 'tok';
    cv.width = size * 2; cv.height = size * 2;
    cv.style.width = size + 'px'; cv.style.height = size + 'px';
    cv.dataset.shape = im.dataset.shape || TOKEN_SHAPES[0];
    cv.dataset.tcolor = im.dataset.tcolor || TOKEN_COLORS[0];
    cv.setAttribute('aria-hidden', 'true');
    im.replaceWith(cv);
    const shapeEl = parent.closest('.pass-who')?.querySelector('.pass-shape');
    if (shapeEl) shapeEl.textContent = shapeLabel({ shape: cv.dataset.shape });
    paintCanvases(parent);
    return;
  }
  if (im.classList.contains('stampimg')) {
    const size = Math.max(24, Number(im.dataset.artSize) || Number(im.getAttribute('width')) || 92);
    const cv = document.createElement('canvas');
    cv.className = 'stampc';
    cv.width = size * 2; cv.height = size * 2;
    cv.style.width = size + 'px'; cv.style.height = size + 'px';
    cv.dataset.d = im.dataset.d || 'row';
    cv.dataset.have = im.dataset.have || '1';
    cv.setAttribute('aria-hidden', 'true');
    im.replaceWith(cv);
    paintCanvases(parent);
    return;
  }
  const qbanner = im.closest('.qbanner');
  if (qbanner) { qbanner.closest('.qcard')?.classList.remove('has-art'); qbanner.remove(); return; }
  const wrap = im.closest('.title-art, .mbanner, .win-art');
  if (wrap) { wrap.remove(); return; }
  const here = im.closest('.here');
  if (here) { here.classList.add('no-art'); im.remove(); return; }
  im.remove();
}
function onDomArtSettle(name, ok) {
  if (ok || typeof document === 'undefined') return;
  for (const im of [...document.querySelectorAll(`img[data-art="${CSS.escape(name)}"]`)]) replaceImgWithFallback(im);
}
Assets.onLoad(onDomArtSettle);
if (typeof document !== 'undefined') {
  document.addEventListener('error', (e) => {
    const im = e.target;
    if (!(im instanceof HTMLImageElement) || !im.dataset.art) return;
    const key = im.dataset.art;
    Assets.fail(key);
    if (im.isConnected) replaceImgWithFallback(im);
  }, true);
}

// The DOM's small drawn icons, painted again after the browser lost and restored its canvases (main.js, render.js watchContext).
export const repaintIcons = () => paintCanvases(document.body);

// A native focus change must leave the pressed button mounted. Invalidate
// the cached HTML too, even when the next arrow returns to the original row.
export function markDestination(index) {
  last.panel = null;
  document.querySelectorAll('#panel .dest').forEach((row, i) => {
    row.classList.toggle('sel', i === index);
    row.setAttribute('aria-current', String(i === index));
  });
  G.hooks.markDirty?.();
}

const PIN_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';
function activeTravelOffer(t) {
  if (G.state.scene !== 'game' || !t || ui.menuOpen || ui.confirm || ui.saveConflict || ui.crash) return null;
  const p = Game.cur();
  if (!p) return null;
  if (ui.modal === 'trolley') {
    const options = Game.trolleyOptions(p);
    return options.length ? { kind: 'trolley', from: p.node, options } : null;
  }
  if ((!ui.modal || ui.modal === 'routes') && t.phase === 'warp' && t.pending?.options?.length) {
    return { kind: 'warp', from: p.node, options: t.pending.options };
  }
  return null;
}
function syncTravelOffer(t) {
  const offer = activeTravelOffer(t);
  if (!offer) {
    ui.travelSig = '';
    ui.travelPreview = null;
    ui.travelPanned = false;
    G.hooks.setTravelOffer?.(null, false);
    return null;
  }
  const sig = `${offer.kind}:${offer.from}:${offer.options.join(',')}`;
  const fresh = ui.travelSig !== sig;
  if (fresh || !offer.options.includes(ui.travelPreview)) {
    ui.travelSig = sig;
    ui.travelPreview = offer.options[0] ?? null;
    ui.travelPanned = ui.travelPreview != null;
  }
  G.hooks.setTravelOffer?.({ kind: offer.kind, from: offer.from, options: offer.options.slice(), selected: ui.travelPreview, panned: !!ui.travelPanned }, fresh);
  return { ...offer, selected: ui.travelPreview };
}
export function previewTravelStop(nodeId, { say = false, pan = true } = {}) {
  const offer = activeTravelOffer(Game.T());
  if (!offer || !offer.options.includes(nodeId)) return false;
  ui.travelPreview = nodeId;
  if (pan) ui.travelPanned = true;
  G.hooks.setTravelOffer?.({ kind: offer.kind, from: offer.from, options: offer.options.slice(), selected: nodeId, panned: !!ui.travelPanned }, !!pan);
  last.modal = '';
  const list = document.querySelector('#modal .map-list');
  if (list) {
    list.querySelectorAll('.travel-row').forEach((row) => {
      const main = row.querySelector('[data-act="trolley"], [data-act="warp"]');
      const prev = row.querySelector('[data-act="preview-stop"]');
      const on = Number(main?.dataset.arg) === nodeId;
      row.classList.toggle('sel', on);
      if (main) main.setAttribute('aria-current', String(on));
      if (prev) prev.setAttribute('aria-pressed', String(on));
    });
  }
  if (say && NODES[nodeId]) announce(`Previewing ${NODES[nodeId].name} on the map.`);
  return true;
}

export function resetGauge() {
  ui.gaugeKey = null;
  ui.gaugeDone = false;
}
export function settleGauge() {
  ui.gaugeDone = true;
  if (typeof document !== 'undefined') document.querySelector('#panel svg.gauge.spin')?.classList.remove('spin');
}
if (typeof document !== 'undefined') {
  document.addEventListener('animationend', (e) => {
    if (e.animationName !== 'needle') return;
    const svg = e.target?.closest?.('svg.gauge[data-roll-key]');
    if (!svg) return;
    if (svg.dataset.rollKey === ui.gaugeKey) ui.gaugeDone = true;
    svg.classList.remove('spin');
  });
}
function patchSiblings(liveParent, liveAnchor, nextParent, nextAnchor) {
  while (liveAnchor.previousSibling) liveAnchor.previousSibling.remove();
  while (liveAnchor.nextSibling) liveAnchor.nextSibling.remove();
  const before = document.createDocumentFragment();
  while (nextParent.firstChild && nextParent.firstChild !== nextAnchor) before.appendChild(nextParent.firstChild);
  liveParent.insertBefore(before, liveAnchor);
  const after = document.createDocumentFragment();
  while (nextAnchor.nextSibling) after.appendChild(nextAnchor.nextSibling);
  liveParent.appendChild(after);
}
function write(el, html, key) {
  if (!el) return false;
  if (last[key] === html) return false;
  const ae = document.activeElement;
  const fk = ae && el.contains(ae) ? ae.dataset.key : null;
  const fcls = !fk && ae && el.contains(ae) ? (ae.classList.contains('qcard') ? '.qcard' : ae.classList.contains('vane-copy') ? '.vane-copy' : null) : null;
  let patched = false;
  const lg = key === 'panel' ? el.querySelector('.action > .status.rolled > svg.gauge[data-roll-key]') : null;
  if (lg) {
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const ng = tpl.content.querySelector('.action > .status.rolled > svg.gauge[data-roll-key]');
    if (ng?.dataset.rollKey === lg.dataset.rollKey && lg.closest('.panel-fold')?.parentElement === el && ng.closest('.panel-fold')?.parentNode === tpl.content) {
      for (let l = lg, n = ng; l !== el; l = l.parentElement, n = n.parentNode) patchSiblings(l.parentElement, l, n.parentNode, n);
      if (!ng.classList.contains('spin')) lg.classList.remove('spin');
      patched = true;
    }
  }
  if (!patched) el.innerHTML = html;
  last[key] = html;
  paintCanvases(el);
  const again = fk ? (fk.startsWith('dest') ? el.querySelector('.dest.sel:enabled') : el.querySelector(`[data-key="${CSS.escape(fk)}"]:not(:disabled)`)) : fcls ? el.querySelector(fcls) : null;
  if (again) again.focus({ preventScroll: true });
  return true;
}

// A failed autosave can coincide with a roll or a landing. Keep its warning
// in the live region until recovery, independent of short gameplay messages.
export function announceStorageFailure(on) {
  const live = $('#live');
  if (!live) return;
  const warning = live.querySelector('[data-save]');
  if (!on) { warning?.remove(); return; }
  if (warning) return;
  const span = document.createElement('span');
  span.dataset.save = '';
  span.textContent = 'Progress is not being saved in this browser. ';
  live.prepend(span);
}
export function announceNewerSave(on) {
  const live = $('#live');
  if (!live) return;
  const warning = live.querySelector('[data-newer]');
  if (!on) { warning?.remove(); return; }
  if (warning) return;
  const span = document.createElement('span');
  span.dataset.newer = '';
  span.textContent = NEWER_SAVE_NOTE + ' ';
  live.prepend(span);
}
let announceTimer = 0;
const announceQueue = [];
export function announce(msg) {
  const live = $('#live');
  if (!live) return;
  const text = String(msg);
  const clear = () => { if (live.lastChild?.nodeType === Node.TEXT_NODE) live.lastChild.remove(); };
  if (!announceTimer) clear();
  if (announceQueue[announceQueue.length - 1] !== text) announceQueue.push(text);
  if (announceQueue.length > 8) announceQueue.shift();
  if (announceTimer) return;
  const flush = () => {
    announceTimer = 0;
    const next = announceQueue.shift();
    if (next === undefined) return;
    clear();
    live.append(next);
    if (announceQueue.length) announceTimer = setTimeout(flush, 30);
  };
  announceTimer = setTimeout(flush, 30);
}

// ---------- scenes ----------
const SCENES = ['title', 'setup', 'game', 'quiz', 'era', 'results', 'help', 'settings', 'win', 'record'];
export function showScene(name) {
  G.state.scene = name;
  document.body.className = document.body.className.replace(/\bscene-\S+/g, '').trim() + ' scene-' + name;
  for (const s of SCENES) { const el = $('#scene-' + s); if (el) el.hidden = s !== name; }
  const cur = $('#scene-' + name); if (cur) cur.scrollTop = 0;
  // Retire the abandoned card and its cached HTML together, including on a Help detour.
  if (name !== 'quiz') { $('#scene-quiz').replaceChildren(); last.quiz = ''; }
  if (name !== 'game') settleGauge();
  else setToastSpace(0);
  ui.modal = null; ui.ppWho = null; ui.menuOpen = false; ui.confirm = null;
  ui.focusNext = 'scene';
  update();
}

export function blockingSheet() {
  return !!(ui.crash || ui.saveConflict || ui.confirm || (G.state.scene === 'game' && G.state.trail?.phase === 'pass'));
}
export function passportLocked() {
  const t = G.state?.trail;
  return !!(G.state?.scene === 'game' && t && Game.cur()?.kind === 'human'
    && ((t.phase === 'question' && G.state.question?.chosen === null) || t.phase === 'order'));
}
const CENTERED_PHASES = new Set(['wager', 'order', 'orderResult', 'vent', 'postcard', 'jury', 'summit']);
function isolateSheet() {
  const on = blockingSheet();
  const ph = G.state.scene === 'game' ? G.state.trail?.phase : null;
  const centered = G.state.scene === 'game' && (ui.menuOpen || ui.modal === 'passport' || (!ui.modal && CENTERED_PHASES.has(ph)));
  const dockCard = G.state.scene === 'game' && !ui.menuOpen && (ui.modal === 'trolley' || ui.modal === 'routes' || (!ui.modal && (ph === 'question' || ph === 'feedback' || ph === 'warp')));
  const stageInert = on || centered;
  const panelInert = on || centered || dockCard;
  const stageEl = $('#stage'), panelEl = $('#panel');
  if (stageEl.inert !== stageInert) stageEl.inert = stageInert;
  if (panelEl.inert !== panelInert) panelEl.inert = panelInert;
  for (const id of ['#topbar', '#scenes']) {
    const el = $(id);
    if (el.inert !== on) el.inert = on;
  }
  if (G.view && G.view.stageCovered !== stageInert) { G.view.stageCovered = stageInert; G.hooks.markDirty?.(); }
  $('#modal').classList.toggle('blocking', on);
}
export function update() {
  G.hooks.syncPause?.();
  const st = G.state; const sc = st.scene;
  if (sc === 'game') { if (G.hooks.markDirty) G.hooks.markDirty(); else if (G.view) G.view.dirty = true; }
  syncToast();
  if (sc === 'title') { write($('#scene-title'), titleHTML(), 'title'); syncScrollCue($('#scene-title')); }
  if (sc === 'setup') { write($('#scene-setup'), setupHTML(), 'setup'); syncScrollCue($('#scene-setup')); }
  if (sc === 'era') { write($('#scene-era'), eraHTML(), 'era'); syncScrollCue($('#scene-era')); }
  if (sc === 'help') { write($('#scene-help'), helpHTML(), 'help'); syncScrollCue($('#scene-help')); }
  if (sc === 'settings') { write($('#scene-settings'), settingsHTML(), 'settings'); syncScrollCue($('#scene-settings')); }
  if (sc === 'results') { write($('#scene-results'), resultsHTML(), 'results'); syncScrollCue($('#scene-results')); }
  if (sc === 'win') { write($('#scene-win'), winHTML(), 'win'); syncScrollCue($('#scene-win')); }
  if (sc === 'record') { const ceremony = ui.journalCeremony; write($('#scene-record'), recordHTML(), 'record'); syncScrollCue($('#scene-record')); if (ceremony) { ui.journalCeremony = false; G.hooks.journalDone(); } }
  if (sc === 'quiz' && write($('#scene-quiz'), quizHTML(), 'quiz')) {
    fitChoices();
    if (st.question?.chosen != null && !ui.confirm) focusFirst($('#scene-quiz'));
  }
  const tr = sc === 'game' ? st.trail : null;
  const sig = tr ? `${tr.round}:${tr.turn}:${tr.phase}:${tr.rollSeq || 0}:${tr.roll ?? ''}:${tr.rerolled ? 1 : 0}:${tr.players?.[tr.turn]?.node ?? ''}` : '';
  const prevDS = sc === 'game' && sig === ui.panelTaskSig ? ($('#panel .dests')?.scrollTop || 0) : 0;
  const panelChanged = sc === 'game' && write($('#panel'), panelHTML(), 'panel');
  const dEl = sc === 'game' ? $('#panel .dests') : null;
  if (sig !== ui.panelTaskSig) {
    ui.panelTaskSig = sig;
    if (sc === 'game') { const pEl = $('#panel'); if (pEl) pEl.scrollTop = 0; if (dEl) dEl.scrollTop = 0; }
  }
  if (dEl) {
    syncDests();
    if (panelChanged && prevDS > 0) dEl.scrollTop = prevDS;
    if (panelChanged && dEl.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    syncScrollCue(dEl);
  }
  if (sc === 'game') syncScrollCue($('#panel'));
  syncTravelOffer(st.trail);
  const m = ui.crash ? crashHTML() : ui.saveConflict ? saveConflictHTML() : ui.confirm ? confirmHTML() : sc === 'game' ? modalHTML() : '';
  const modal = $('#modal');
  const was = !modal.hidden;
  const callerKey = m && !was && (ui.modal || ui.menuOpen) && $('#panel').contains(document.activeElement) ? document.activeElement.dataset.key : null;
  isolateSheet();
  if (m) {
    let sheet = modal.firstElementChild;
    if (!sheet) { modal.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="mtitle"></div>'; sheet = modal.firstElementChild; last.modal = ''; }
    if (!was) {
      ui.caller = callerKey;
      modal.hidden = false; sheet.classList.remove('enter'); void sheet.offsetWidth; sheet.classList.add('enter'); ui.modalAt = performance.now();
    }
    const changed = write(sheet, m, 'modal');
    sheet.setAttribute('aria-modal', String(!sheet.querySelector('.map-list')));
    // A question dialog is named by its category; the question itself is its description, so it is read on entering.
    if (sheet.querySelector('#qtext')) sheet.setAttribute('aria-describedby', 'qtext'); else if (sheet.querySelector('#jury-line')) sheet.setAttribute('aria-describedby', 'jury-rule jury-line'); else if (sheet.querySelector('#pass-who')) sheet.setAttribute('aria-describedby', 'pass-who'); else sheet.removeAttribute('aria-describedby');
    // S4-13: a question takes the panel's place, so the board and the token stay in view while it is open.
    modal.classList.toggle('dock', sc === 'game' && !!sheet.querySelector('.qcard, .map-list'));
    if (changed) {
      if (sheet.querySelector('.qcard, .map-list, .summit')) sheet.scrollTop = 0;
      if (sheet.querySelector('.qcard')) fitChoices();
      else if (sheet.querySelector('.mcard.passport, .mcard.map-list')) syncScrollCue(sheet);
      if (!modal.contains(document.activeElement) && !(sheet.querySelector('.map-list') && document.activeElement?.id === 'btn-zoom')) focusFirst(modal);
      if (document.activeElement.matches('.ev:enabled, .events + .order-key + .mfoot button')) revealControl(document.activeElement);
      if (st.question?.removed.length && document.activeElement.matches('.ans:enabled')) revealControl(document.activeElement);
    }
  } else if (was) {
    modal.classList.remove('dock'); modal.hidden = true; last.modal = ''; modal.innerHTML = '';
    const caller = sc === 'game' && ui.caller && $('#panel').querySelector(`[data-key="${CSS.escape(ui.caller)}"]:enabled`);
    ui.caller = null;
    if (caller) revealControl(caller);
    else focusFirst(sc === 'game' ? $('#panel') : $('#scene-' + sc));
  } else if (panelChanged && document.activeElement === document.body && Game.cur().kind === 'human') {
    // The temporary movement status disappears on arrival. A tool the player
    // deliberately focused survives write() and keeps its native activation.
    const next = $('#panel .action [data-autofocus], #panel .dest.sel:enabled');
    if (next) revealControl(next);
  }
  // Only a dock leaves the zoom tool uncovered and reachable.
  $('#board-tools').inert = !!m && !modal.classList.contains('dock');
  document.body.classList.toggle('modal-open', !!m);
  if (ui.focusNext === 'scene') { ui.focusNext = null; const root = m ? modal : sc === 'game' ? $('#panel') : $('#scene-' + sc); focusFirst(root); }
  updateTopbar();
}

export function revealControl(el) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const hasMore = (e) => e.clientHeight > 0 && e.scrollHeight - e.clientHeight - e.scrollTop > 2;
const px = (v) => parseFloat(v) || 0;
function updateDestsCue(d) {
  const more = hasMore(d);
  d.classList.toggle('has-more', more);
  const cue = d.parentElement?.querySelector('.dests-cue');
  if (!cue) return;
  if (!more) { cue.textContent = 'More below ↓'; return; }
  const dr = d.getBoundingClientRect();
  let hidden = 0, availStamps = 0;
  for (const li of d.children) {
    const r = li.getBoundingClientRect();
    if (r.bottom > dr.bottom + 2) {
      hidden++;
      if (li.querySelector('[data-stamp="available"]')) availStamps++;
    }
  }
  if (!hidden) { cue.textContent = 'More below ↓'; return; }
  const stopPart = `${hidden} more ${hidden === 1 ? 'stop' : 'stops'} below`;
  const stampPart = availStamps ? ` · ${availStamps} ${availStamps === 1 ? 'stamp' : 'stamps'}` : '';
  cue.textContent = `${stopPart}${stampPart} ↓`;
}
function syncDests() {
  if (typeof document === 'undefined') return;
  const p = $('#panel'), d = p?.querySelector('.dests');
  if (!d) return;
  const f = d.closest('.panel-fold'), rows = [...d.children], st = d.style;
  st.maxHeight = ''; st.removeProperty('--dest-min'); if (f) f.style.maxHeight = '';
  if (innerWidth > 760 || innerWidth > innerHeight && innerHeight <= 520 || !rows.length || p.clientHeight <= 0) return updateDestsCue(d);
  const a = d.parentElement, cs = getComputedStyle, g = px(cs(a).rowGap), dcs = cs(d), pT = px(dcs.paddingTop), pB = px(dcs.paddingBottom);
  if (f) f.style.maxHeight = 'none';
  const bot = p.getBoundingClientRect().top + p.clientTop - p.scrollTop + p.clientHeight - px(cs(p).paddingBottom) - (hasMore(p) ? 18 : 0);
  const c = a.querySelector('.coach'), av0 = Math.floor(bot - d.getBoundingClientRect().top - (c && px(cs(c).marginTop) < 50 ? c.offsetHeight + g : 0));
  const nat = d.scrollHeight;
  if (nat <= av0 + 1) { if (f) f.style.maxHeight = ''; return updateDestsCue(d); }
  d.classList.add('has-more');
  const cue = a.querySelector('.dests-cue'), av = Math.floor(av0 - (cue ? cue.offsetHeight + g : 0));
  const snap = (i) => i + 1 < rows.length ? Math.min(rows[i].offsetTop + rows[i].offsetHeight + pB, rows[i + 1].offsetTop - 1) : nat;
  let k = 0;
  for (let i = 0; i < rows.length - 1 && snap(i) <= av; i++) k = i + 1;
  if (k === 1) { const w = Math.min(Math.max(...rows.map((r) => r.offsetHeight)), av - pT - pB); if (w > rows[0].offsetHeight) st.setProperty('--dest-min', `${w}px`); }
  if (f) f.style.maxHeight = k >= 1 ? '' : 'none';
  st.maxHeight = `${snap(Math.max(0, k - 1))}px`;
  updateDestsCue(d);
}

const PAGE_SCROLL_CUES = [
  ['#scene-title', '.title-card'],
  ['#scene-era', '.era-page'],
  ['#scene-settings', '.settings-card'],
  ['#scene-setup', '.setup-card'],
  ['#scene-win', '.win-card'],
  ['#scene-results', '.results-card'],
  ['#scene-record', '.record-card'],
  ['#scene-help', '.help-card'],
];
const PAGE_SCROLL_SEL = PAGE_SCROLL_CUES.map(([id]) => id).join(',');
export function syncScrollCue(t) {
  if (typeof document === 'undefined') return;
  if (t?.classList?.contains('dests')) return updateDestsCue(t);
  if (!t) syncDests();
  if (!t || t.id === 'panel') {
    const p = $('#panel');
    if (p && G.state.scene === 'game') p.classList.toggle('has-more', hasMore(p));
  }
  if (!t || t.classList?.contains('qcard')) {
    for (const el of t?.classList?.contains('qcard') ? [t] : [...document.querySelectorAll('.qcard')]) el.classList.toggle('has-more', hasMore(el));
  }
  if (!t || t.classList?.contains('sheet')) {
    const sc = t?.classList?.contains('sheet') ? t : $('#modal .sheet');
    const card = sc?.querySelector('.mcard.passport, .mcard.map-list');
    if (card) card.classList.toggle('has-more', hasMore(sc));
  }
  if (!t || t.matches?.(PAGE_SCROLL_SEL)) {
    for (const [id, sel] of PAGE_SCROLL_CUES) {
      if (t && t.id !== id.slice(1)) continue;
      const pg = $(id);
      if (!pg || pg.hidden) continue;
      const more = hasMore(pg);
      pg.classList.toggle('has-more', more);
      pg.querySelector(sel)?.classList.toggle('has-more', more);
    }
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('scroll', (e) => {
    if (e.target instanceof Element && e.target.matches(`#panel,.qcard,.sheet,.dests,${PAGE_SCROLL_SEL}`)) syncScrollCue(e.target);
  }, { capture: true, passive: true });
}

// Measure the labels in the actual typeface and available columns. A word
// that cannot fit intact, or a third line, puts the whole set in one column.
export function fitChoices() {
  const grid = document.querySelector('.qcard .answers');
  if (grid && grid.clientWidth) {
    grid.classList.add('pairs');
    const fits = [...grid.querySelectorAll('.atext')].every(el =>
      el.scrollWidth <= el.clientWidth && el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1);
    grid.classList.toggle('pairs', fits);
  }
  syncScrollCue();
}

function focusFirst(root) {
  if (!root) return;
  const el = root.querySelector('[data-autofocus]:not(:disabled)') || root.querySelector('.dest.sel:enabled')
    || root.querySelector('button:enabled, input:enabled, select:enabled');
  if (el && (root.id === 'panel' || root.matches('#modal.blocking') || el.matches('.chip, .map-list button'))) revealControl(el);
  else if (el) {
    const card = el.closest('.qcard');
    // Do not jump past a long prompt. Tab moves from the paper to the first answer.
    const start = card && el.matches('.ans') && !G.state.question?.removed.length && el.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom - 5;
    if (start) ui.revealGuardAt = -1e9;
    (start ? card : el).focus({ preventScroll: true });
  }
}

function updateTopbar() {
  const s = G.state.settings;
  const b = $('#btn-sound'); if (b) { b.setAttribute('aria-pressed', String(!s.sound)); b.setAttribute('aria-label', s.sound ? 'Mute sound (M)' : 'Unmute sound (M)'); b.classList.toggle('off', !s.sound); }
  const z = $('#btn-zoom'); if (z) { const v = G.view; z.textContent = v && v.mode === 'follow' ? 'Whole map' : 'Close-up'; }
}

// Optional public boards stay separate from the stored Trail statistics.
const highScores = () => (scores.ready ? btn('high-scores', 'High Scores', { cls: 'ghost small' })
  : scores.direct ? '<a class="btn ghost small" data-key="high-scores:" href="/scores/?game=trivia" target="_blank" rel="noopener">High Scores</a>' : '');
const shareScore = (run) => (scores.eligible(run) ? btn('share-score', 'Share Score', { cls: 'ghost small' }) : '');

// ---------- title ----------
function titleHTML() {
  const sv = G.save.data; const has = G.save.data.trail && !G.save.trailDiscarded && G.save.data.trail.phase !== 'over' && G.save.data.trail.winner == null;
  const offerDate = G.today();
  const daily = sv.daily?.results?.[offerDate], taken = G.save.dailyUsed(offerDate);
  const practice = !!(daily || taken);
  ui.dailyOffer = { date: offerDate, practice };
  const hero = readyArtSrc('land-row');
  return `<div class="page-card title-card">
    ${hero ? `<div class="title-art"><img data-art="land-row" src="${hero}" alt="" aria-hidden="true"></div>` : ''}
    <p class="eyebrow">Hot Springs, Arkansas</p>
    <h1 class="logo">Valley of Vapors<span>Trivia Trail</span></h1>
    <p class="tag">Answer your way across the Spa City, fill your passport with landmark stamps, then race up to the Mountain Tower for the Summit question.</p>
    <div class="menu">
      ${has ? btn('continue-trail', 'Continue your trip', { cls: 'primary', auto: true }) : ''}
      ${btn('goto', 'Trail Game <small>board game · 1–6 players</small>', { arg: 'setup', cls: has ? '' : 'primary', auto: !has })}
      ${btn('quick', `Quick 10 <small>ten questions, solo${sv.best.quick ? ' · best ' + pts(sv.best.quick) : ''}</small>`)}
      ${btn('goto', 'Era Express <small>pick a period of history</small>', { arg: 'era' })}
      ${btn('daily', `Daily Challenge <small>${daily ? `done today · ${pts(daily.score)} pts · replay is practice` : taken ? 'started today · replay is practice' : '7 questions for today · Only your first try counts, even if you quit.'}</small>`, { attrs: `data-daily-date="${esc(offerDate)}" data-daily-practice="${practice ? '1' : '0'}"` })}
    </div>
    <div class="menu small">${btn('goto', 'How to play', { arg: 'help' })}${btn('goto', 'Settings', { arg: 'settings' })}${btn('goto', 'Trail Record', { arg: 'record' })}</div>
    <p class="foot">${BANK.length} sourced questions · Trail wins: ${sv.stats.wins} · Best Quick 10: ${sv.best.quick ? pts(sv.best.quick) : '—'} · Daily streak: ${liveStreak(sv.daily, offerDate)}</p>
    ${saveWarn()}${savedTripNote()}
  </div>`;
}

// ---------- setup ----------
function defaultSetup() { return { seats: [{ name: '', kind: 'human', level: 'medium' }, { name: '', kind: 'ai', level: 'medium' }], target: 6, qdiff: 'adaptive' }; }
const QDIFF_HINT = { relaxed: 'Relaxed: mostly easy and medium questions, however you are doing.', adaptive: 'Adaptive: harder as you win, easier as you miss.', expert: 'Expert: mostly medium and hard questions from the start.' };
function setupHTML() {
  const su = ui.setup || (ui.setup = defaultSetup());
  const names = Game.defaultNames(su.seats);
  const rows = su.seats.map((s, i) => `<li class="seat">
      ${tokenIco({ id: i, shape: TOKEN_SHAPES[i], color: TOKEN_COLORS[i] }, 26)}
      <label class="sr-only" for="seat-name-${i}">Seat ${i + 1} name (${shapeLabel({ shape: TOKEN_SHAPES[i] })} token)</label>
      <input id="seat-name-${i}" data-key="name${i}" data-seat="${i}" class="seat-name" maxlength="16" placeholder="${esc(names[i])}" value="${esc(s.name)}">
      <label class="sr-only" for="seat-kind-${i}">Seat ${i + 1} player type</label>
      <select id="seat-kind-${i}" data-key="kind${i}" data-seatkind="${i}">
        ${[['human', 'Human'], ['ai:easy', 'AI · Easy'], ['ai:medium', 'AI · Medium'], ['ai:hard', 'AI · Hard']].map(([v, l]) => `<option value="${v}"${(s.kind === 'human' ? 'human' : 'ai:' + s.level) === v ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
      ${su.seats.length > 1 ? btn('seat-remove', '<span aria-hidden="true">✕</span><span class="sr-only">Remove seat ' + (i + 1) + '</span>', { arg: String(i), cls: 'icon' }) : ''}
      ${s.kind === 'ai' && Game.personaTrait(names[i]) ? `<span class="trait">${esc(Game.personaTrait(names[i]))}</span>` : ''}
    </li>`).join('');
  return `<div class="page-card setup-card">
    <h2>Plan your trip</h2>
    <h3>Travelers <small>(${su.seats.length} of 6)</small></h3>
    <ol class="seats">${rows}</ol>
    ${su.seats.length < 6 ? btn('seat-add', '+ Add a traveler', { cls: 'ghost' }) : ''}
    <p class="goal-line"><strong>Goal:</strong> win district stamps at the gold-ring landmarks (the dots under each traveler’s name fill in), then climb to the Mountain Tower and answer the Summit question.</p>
    <h3>Stamps to collect</h3>
    <div class="seg" role="radiogroup" aria-label="Stamps to collect">${Game.TARGETS.map((x, i) => `<button class="seg-b${su.target === x.n ? ' on' : ''}" role="radio" aria-checked="${su.target === x.n}" tabindex="${stop(su.target === x.n, i, Game.TARGETS.some((y) => y.n === su.target))}" data-act="target" data-arg="${x.n}" data-key="target${x.n}">${x.label}<small>${x.n} stamps</small><small>about ${Math.max(1, Math.round(Game.tripMinutes(su.seats, x.n, G.state.settings.aiSpeed)))} min</small></button>`).join('')}</div>
    <h3>Questions</h3>
    <div class="seg" role="radiogroup" aria-label="Question difficulty">${Object.keys(Game.QDIFF).map((id, i) => `<button class="seg-b${su.qdiff === id ? ' on' : ''}" role="radio" aria-checked="${su.qdiff === id}" tabindex="${stop(su.qdiff === id, i, !!Game.QDIFF[su.qdiff])}" data-act="qdiff" data-arg="${id}" data-key="qdiff-${id}">${Game.QDIFF[id].label}</button>`).join('')}</div>
    <p class="hint" id="qdiff-hint">${QDIFF_HINT[su.qdiff] || QDIFF_HINT.adaptive}</p>
    <p class="hint">Answer timer: <strong>${G.state.settings.timer ? G.state.settings.timer + ' s' : 'Off'}</strong> · change it in Settings. Hot-seat: pass the device when the screen says so.</p>
    <div class="row"><div class="setup-bar-meta"><span class="setup-plan">${su.target} stamps · ${esc((Game.QDIFF[su.qdiff] || Game.QDIFF.adaptive).label)}</span><span class="scroll-more" aria-hidden="true">More below ↓</span></div>${btn('goto', 'Back', { arg: ui.setupBack === 'results' && G.state.quiz?.done ? 'results' : 'title', cls: 'ghost' })}${btn('start-trail', 'Start the trip', { cls: 'primary' })}</div>
  </div>`;
}

// ---------- game panel ----------
// The roll shows on a steam-pressure gauge: the needle swings once per accepted roll (matching the n + 2 brass ticks), then rests on the number.
function rollKey(t) {
  return t.rollSeq ? String(t.rollSeq) : `${t.round}:${t.turn}:${t.roll}:${t.rerolled ? 1 : 0}`;
}
function gaugeHTML(t) {
  const key = rollKey(t);
  const reduced = !!(G.view ? G.view.reduced : document.body.classList.contains('reduced'));
  if (ui.gaugeKey !== key) {
    ui.gaugeKey = key;
    ui.gaugeDone = reduced;
  } else if (reduced) {
    ui.gaugeDone = true;
  }
  const spin = !reduced && !ui.gaugeDone;
  const dur = (t.roll + 2) * 80;
  const ang = (i) => -135 + (i - 1) * 54;
  const marks = [1, 2, 3, 4, 5, 6].map((i) => {
    const a = ((ang(i) - 90) * Math.PI) / 180;
    return `<text x="${(30 + Math.cos(a) * 17).toFixed(1)}" y="${(31.6 + Math.sin(a) * 17).toFixed(1)}"${i === t.roll ? ' class="on"' : ''}>${i}</text>`;
  }).join('');
  return `<svg class="gauge${spin ? ' spin' : ''}" data-roll-key="${esc(key)}" data-roll="${t.roll}" data-reroll="${t.rerolled ? 1 : 0}" viewBox="0 0 60 60" style="--a:${ang(t.roll)}deg;--dur:${dur}ms" aria-hidden="true"><circle cx="30" cy="30" r="28" class="g-rim"/><circle cx="30" cy="30" r="24.5" class="g-face"/><path class="g-arc" d="M11.6 48.4 A26 26 0 1 1 48.4 48.4"/>${marks}<g class="g-needle"><path d="M30 32 L30 10"/><circle cx="30" cy="30" r="3.4"/></g></svg>`;
}
// One circle for each stamp the trip needs (the target: 4, 6 or 8): a stamp held fills one in, and a trip gone past its target shows the extra ones too.
function stampPips(p, target = null) {
  const podium = target === null;
  const held = DISTRICTS.filter((d) => p.stamps.includes(d.cat)).map((d) => {
    const c = CAT[d.cat];
    const name = d.name === d.stamp ? d.name : `${d.name} · ${d.stamp}`;
    return `<span class="earned" role="img" aria-label="${esc(name)}">${ico(c.icon, c.color, c.ink, podium ? 24 : 16, 'pip')}</span>`;
  });
  if (podium) return `<span class="pstamps">${held.join('')}</span>`;
  const empty = Array.from({ length: Math.max(0, target - held.length) }, () => '<span class="pip empty"></span>');
  return `<span class="pips" role="group" aria-label="${held.length} of ${target} stamps">${held.concat(empty).join('')}</span>`;
}

// The Express ticket, shown from the roll: nearest missing landmark before qualifying, or a leftover Final Lap free ride to Grand Promenade once qualified off the spur.
function expressOffer(p) {
  const to = Game.expressTarget(p); if (to === null) return '';
  const cost = Game.expressCost(p), free = cost === 0, locked = p.tickets < cost; // the Final Lap bell (S3-03 / W2-P-N02)
  const act = NODES[to].type === 'landmark' ? 'landmark question' : 'ends turn';
  const tail = locked
    ? `${plural(ECON.EXPRESS_COST, 'ticket')}<span class="sr-only"> · ${act}</span>`
    : `${free ? `free, Final Lap · ${p.lap} left<span class="sr-only"> (${plural(p.lap, 'free ride')})</span>` : plural(ECON.EXPRESS_COST, 'ticket')} · ${act}`;
  return btn('express', `<span>Express to ${esc(NODES[to].name)} · ${tail}</span>`, { cls: free ? '' : locked ? 'ghost compact-offer' : 'ghost', hint: locked ? '' : 'E', dis: locked });
}

// What a space is, and where: the destination list's second line, and the name label on the board (S1-07).
function spaceKind(n) {
  if (n.type === 'vent') {
    const to = ventPartner(n.id);
    const dest = to !== null ? NODES[to].name : '';
    const base = isColdSpring(n.id) ? 'Cold spring' : 'Steam vent';
    return dest ? `${base} · to ${dest}` : base;
  }
  const c = n.cat ? CAT[n.cat] : null;
  return n.type === 'landmark' ? `Landmark · ${c.short}` : n.type === 'cat' ? c.short : { wager: 'Post Time wager', warp: 'Time Warp', postcard: 'Postcard', jury: 'Grand Jury', trolley: 'Trolley stop', start: 'Start · trolley stop', trailhead: 'Trailhead', trail: 'Mountain trail', tower: 'Mountain Tower!' }[n.type];
}
const spaceDistrict = (n) => (n.district && DISTRICT[n.district] ? DISTRICT[n.district].name : n.district === 'mountain' ? 'Hot Springs Mountain' : 'Downtown');
// The kind is left out where the space's own name already says it ("Postcard", "Grand Jury", "Park Avenue trolley stop").
const kindOf = (n) => { const k = spaceKind(n); return k.toLowerCase().split(' · ').every((part) => n.name.toLowerCase().includes(part)) ? '' : k; };
function climbNote(p, t, id) {
  const n = NODES[id];
  const el = Game.eligible(p);
  if (!el) return id === TRAILHEAD ? `Trail locked (${stampCount(p)}/${t.target} stamps)` : '';
  if (id === TOWER) return 'Summit question · extra movement stops here';
  const onClimb = n.spur || id === TRAILHEAD || NODES[p.node].spur || p.node === TRAILHEAD;
  if (!onClimb) return '';
  const ci = climbInfo(p.node, id);
  const dirWord = ci.dir === 'up' ? (id === TRAILHEAD ? 'Trail open' : 'Uphill') : ci.dir === 'down' ? 'Return' : '';
  const remWord = `${plural(ci.rem, 'movement point')} left`;
  const prepCue = n.spur && !ci.steep && !p.ascentPrep ? ' · Summit prep: +1 ticket' : '';
  if (id === TRAIL_FORK) {
    return `${dirWord ? dirWord + ' · ' : ''}${remWord} · Short Cut 2/space, Peak 1/space${prepCue}`;
  }
  if (n.spur) {
    const costWord = ci.steep ? '2 pts/space' : '1 pt/space';
    const nextWord = ci.onlyRetreatOn1
      ? ` · roll 1 returns to ${NODES[ci.retreatTarget].name}`
      : ci.rem === 1
        ? ' · any roll reaches Tower'
        : ci.dir === 'up' && (p.node === TRAIL_FORK || id === 65 || id === 66) && ci.canAdvanceOn1
          ? ' · roll 1 can advance'
          : '';
    const steepCue = ci.steep && !p.ascentSteep ? (id === 63 ? ' · Hard check: +1 stride' : ' · Hard check: +1 ticket') : '';
    return `${dirWord ? dirWord + ' · ' : ''}${remWord} · ${costWord}${nextWord}${steepCue}${prepCue}`;
  }
  return `${dirWord ? dirWord + ' · ' : ''}${remWord}`;
}

function specialCue(n) {
  return {
    jury: 'Risk: miss = skip turn',
    warp: 'Order 3 events → warp',
    postcard: 'History card · +1 ticket',
    wager: 'Wager tickets on a question',
    trolley: 'Next turn: 2-ticket ride',
    start: 'Next turn: 2-ticket ride',
  }[n.type] || '';
}

export const spaceLabel = (id) => {
  const n = NODES[id]; const k = kindOf(n);
  const base = k ? `${n.name} · ${k}` : n.name;
  const cue = specialCue(n);
  const labeled = cue ? `${base} · ${cue}` : base;
  const t = Game.T();
  if (!t) return labeled;
  const p = Game.cur();
  if (id === TRAILHEAD) {
    return Game.eligible(p)
      ? `${base} · Trail open · ${plural(hops(TRAILHEAD, TOWER, true), 'movement point')} to Tower`
      : `${base} · Trail locked (${stampCount(p)}/${t.target} stamps)`;
  }
  if (n.spur) {
    if (id === TOWER) return `${base} · Summit · extra movement stops here`;
    if (!Game.eligible(p)) return `${base} · ${plural(hops(id, TOWER, true), 'movement point')} to Tower · ${n.steep ? '2 pts/space' : '1 pt/space'} · trail locked`;
    const cn = climbNote(p, t, id);
    return cn ? `${base} · ${cn}` : base;
  }
  if (n.type === 'landmark') {
    return `${base} · ${p.stamps.includes(n.cat) ? 'Stamp already held' : Game.eligible(p) ? 'Bonus stamp (optional)' : 'New stamp available'}`;
  }
  return labeled;
};

// Where a person stands in the hunt: the nearest landmark with no stamp yet and how far it is (S3-19). Nothing once the stamps needed are held.
function nearestLine(p) {
  if (p.kind === 'ai' || Game.eligible(p)) return '';
  const n = Game.nearestStamp(p); if (!n) return '';
  return `<p class="hint nearest">Nearest missing stamp: <strong>${esc(NODES[n.id].name)}</strong>, ${plural(n.spaces, 'space')} away.</p>`;
}
// W2-S5-03: During choose, separate exact current-roll stamp opportunities from future nearest-missing-stamp planning without recommending a move.
function chooseStampPlanHTML(t, p) {
  if (p.kind === 'ai' || Game.eligible(p)) return '';
  const opp = Game.rollOpportunities(t.dests, p);
  const joinNames = (ids) => ids.map((id) => `<strong>${esc(NODES[id].name)}</strong>`).join(', ');
  let onRoll = '';
  if (opp.available.length && opp.held.length) {
    onRoll = `On this roll (${t.roll}): new stamp available at ${joinNames(opp.available)}; stamp already held at ${joinNames(opp.held)}.`;
  } else if (opp.available.length) {
    onRoll = `On this roll (${t.roll}): new stamp available at ${joinNames(opp.available)}.`;
  } else if (opp.held.length) {
    onRoll = `On this roll (${t.roll}): no new stamp — ${joinNames(opp.held)} stamp already held.`;
  } else {
    const indirect = [];
    if (opp.hasVent) indirect.push('spring ride');
    if (opp.hasWarp) indirect.push('Time Warp');
    if (opp.hasTrolley) indirect.push('trolley stop');
    const note = indirect.length ? ` (${indirect.join(' / ')} is indirect, not a direct stamp)` : '';
    onRoll = `On this roll (${t.roll}): no stamp landmark reachable${note}.`;
  }
  const future = opp.nearest && !(opp.nearestReachable && opp.available.includes(opp.nearest.id))
    ? `<div class="future-plan${opp.nearestReachable ? ' reachable' : ''}">`
      + `<p class="hint plan-kicker">${opp.nearestReachable ? `Future planning (also reachable on this ${t.roll}):` : `Future planning (not reachable on a ${t.roll}):`}</p>`
      + `<p class="hint nearest">Nearest missing stamp: <strong>${esc(NODES[opp.nearest.id].name)}</strong>, ${plural(opp.nearest.spaces, 'space')} away.</p>`
      + '</div>'
    : '';
  return `<div class="stamp-plan" aria-label="Stamp opportunities"><p class="hint roll-stamps">${onRoll}</p>${future}</div>`;
}
// Pre-target: ahead on stamps, then tickets. Once any traveler qualifies for the climb, compare qualified climbers
// by minimum remaining weighted movement to the Mountain Tower (clearing the unique lead on equal distance).
export function leaderOf(t) {
  if (!t || t.players.length < 2) return null;
  const climbers = t.players.filter((q) => stampCount(q) >= t.target);
  if (climbers.length) {
    const dists = climbers.map((q) => hops(q.node, TOWER, true));
    const best = Math.min(...dists);
    const lead = climbers.filter((_, i) => dists[i] === best);
    return lead.length === 1 ? lead[0] : null;
  }
  const score = (q) => stampCount(q) * 1000 + q.tickets;
  const top = Math.max(...t.players.map(score)); const lead = t.players.filter((q) => score(q) === top);
  return lead.length === 1 ? lead[0] : null;
}
function panelHTML() {
  const t = Game.T(); if (!t) return '';
  const p = Game.cur(); const ai = p.kind === 'ai';
  let action = '', belowFold = '';
  const who = `<strong>${esc(p.name)}</strong>`;
  const panelCoach = coachHTML('panel');
  let coachPlaced = false;
  if (t.phase !== 'choose') ui.listSig = '';
  switch (t.phase) {
    case 'roll': {
      const exp = expressOffer(p);
      const expLocked = p.tickets < Game.expressCost(p);
      if (!ai && panelCoach) coachPlaced = true;
      action = ai ? `<p class="status">${who} is getting ready…</p>` :
        `${btn('roll', 'Roll the steam gauge', { cls: 'primary big', hint: 'Space', auto: true })}
         ${Game.canTrolley(p) ? btn('trolley-open', `Ride the trolley · ${plural(ECON.TROLLEY_COST, 'ticket')}`, { cls: 'ghost', hint: 'T' }) : ''}
         ${expLocked ? `${panelCoach}${exp}` : `${exp}${panelCoach}`}${nearestLine(p)}`;
      break;
    }
    case 'choose': {
      // The list is new when its places, the turn, the roll or the re-roll differ, and always after any other phase (C4-12): the same list twice running is held twice.
      const sig = [t.round, t.turn, t.rollSeq || 0, t.roll, t.rerolled ? 1 : 0, ...t.dests.map((d) => d.node)].join(','); if (ui.listSig !== sig) { ui.listSig = sig; ui.listAt = performance.now(); } // (S1-04: when the list of places appeared)
      const list = t.dests.map((d, i) => {
        const n = NODES[d.node]; const c = n.cat ? CAT[n.cat] : null;
        const kind = kindOf(n); const dn = spaceDistrict(n);
        const spIcon = n.type === 'vent' && isColdSpring(n.id) ? 'ripple' : n.type === 'tower' ? 'tower' : n.type === 'trail' ? 'trailhead' : ({ start: 'star' }[n.type] || n.type);
        const cn = climbNote(p, t, d.node);
        const sc = specialCue(n);
        const specialTag = sc ? `<strong class="dsub special-cue">${esc(sc)}</strong>` : '';
        const stampHeld = n.type === 'landmark' && p.stamps.includes(n.cat);
        const stampBonus = n.type === 'landmark' && !stampHeld && Game.eligible(p);
        const stampCls = stampHeld ? 'held' : stampBonus ? 'bonus' : 'avail';
        const stampAttr = stampHeld ? 'held' : stampBonus ? 'bonus' : 'available';
        const stampText = stampHeld
          ? `✔ Stamp held · +${ECON.LANDMARK_PAY} tickets`
          : stampBonus
            ? `Bonus stamp · +${ECON.LANDMARK_PAY} tickets`
            : `Stamp available · +${ECON.LANDMARK_PAY} tickets`;
        const stampTag = n.type === 'landmark'
          ? `<strong class="dsub stamp-state ${stampCls}" data-stamp="${stampAttr}">${stampText}</strong>`
          : '';
        return `<li><button class="dest${i === t.sel ? ' sel' : ''}${n.type === 'landmark' ? ' lm' : ''}" data-act="choose" data-arg="${d.node}" data-key="dest${d.node}"${ai ? ' disabled' : ''} aria-current="${i === t.sel}">
          <span class="num">${i + 1}</span>${c && (n.type === 'cat' || n.type === 'landmark') ? ico(c.icon, c.color, c.ink, 24, '', n.type === 'landmark') : ico(spIcon, '', 'currentColor', 24)}
          <span class="dtext"><span class="dname">${esc(n.name)}</span><span class="dsub">${kind ? esc(kind) + ' · ' : ''}${esc(dn)}</span>${stampTag}${specialTag}${cn ? `<strong class="dsub climb-note">${esc(cn)}</strong>` : ''}</span></button></li>`;
      }).join('');
      if (!ai && panelCoach) coachPlaced = true;
      action = `<p class="status rolled">${gaugeHTML(t)}<span>${who} ${t.rerolled ? 're-rolled' : 'rolled'} <span class="die" aria-label="${t.roll}">${t.roll}</span> ${ai ? 'and is choosing…' : '— pick where to stop:'}</span></p>
        <ol class="dests" aria-label="Destinations">${list}</ol><p class="dests-cue" aria-hidden="true">More below ↓</p>${!ai ? panelCoach : ''}`;
      belowFold = `${!ai && !t.rerolled ? btn('reroll', `Let the steam settle · re-roll · ${plural(Game.rerollCost(p), 'ticket')}`, { cls: 'ghost small', hint: 'R', dis: p.tickets < Game.rerollCost(p) }) : ''}${chooseStampPlanHTML(t, p)}`;
      break;
    }
    case 'moving': action = `<p class="status" tabindex="-1" data-key="moving" data-autofocus>${who} is on the move…</p>`; break;
    case 'skipped': action = `<p class="status">${who} sits out this turn.</p>${ai ? '' : btn('proceed', 'Continue', { cls: 'primary', hint: 'Enter', auto: true })}`; break;
    case 'stuck': action = `<p class="status">No space is exactly ${t.roll} away — ${who} waits in the steam.</p>${ai ? '' : btn('proceed', 'Continue', { cls: 'primary', hint: 'Enter', auto: true })}`; break;
    case 'landed': {
      const landedNode = NODES[p.node];
      const climbTail = Game.eligible(p) && (landedNode.spur || p.node === TRAILHEAD)
        ? ` — ${plural(hops(p.node, TOWER, true), 'movement point')} to the Mountain Tower`
        : '';
      action = `<p class="status">${who} stops at ${esc(landedNode.name)}${climbTail}.</p>`;
      break;
    }
    case 'over': action = `<p class="status">${who} wins!</p>`; break;
    default: {
      const statusText = ai ? 'is thinking…' : ({
        question: 'answers at ' + esc(NODES[p.node].name),
        feedback: 'answers at ' + esc(NODES[p.node].name),
        vent: isColdSpring(p.node) ? 'is at the cold spring' : 'is at the steam vent',
        wager: 'is at Post Time',
        order: 'is at Time Warp',
        orderResult: 'is at Time Warp',
        warp: 'is at Time Warp — choosing a stop',
        postcard: 'reads a postcard',
        jury: 'is before the Grand Jury',
        summit: 'is at the Mountain Tower',
        pass: 'is up next',
      }[t.phase] || '— your move');
      action = `<p class="status">${who} ${statusText}</p>`;
    }
  }
  const leader = leaderOf(t);
  const climbers = t.players.filter((q) => stampCount(q) >= t.target);
  const minClimb = climbers.length ? Math.min(...climbers.map((q) => hops(q.node, TOWER, true))) : null;
  const tiedClimbers = new Set(!leader && climbers.length > 1 ? climbers.filter((q) => hops(q.node, TOWER, true) === minClimb) : []);
  const mates = t.players.filter((q) => q.id !== p.id && q.node === p.node);
  const players = t.players.map((q, i) => {
    const qEl = stampCount(q) >= t.target;
    const qRem = qEl ? hops(q.node, TOWER, true) : null;
    const climbTag = qEl
      ? (q.node === TOWER
        ? ' <small class="climb-dist">at Tower</small>'
        : ` <small class="climb-dist">${plural(qRem, 'pt')} to Tower<span class="sr-only"> (${plural(qRem, 'movement point')} to the Mountain Tower)</span></small>`)
      : '';
    const lapTag = q.lap > 0 && (!qEl || (!NODES[q.node].spur && q.node !== TRAILHEAD)) ? ` <small class="lap-left">${plural(q.lap, 'free ride')}</small>` : '';
    return `<li class="pl${i === t.turn ? ' on' : ''}${q === leader ? ' ahead' : ''}" style="--pc:${q.color}">${tokenIco(q, 30)}
      <span class="pname">${esc(q.name)}<span class="sr-only"> (${shapeLabel(q)})</span>${q.kind === 'ai' ? ` <small>AI · ${q.level}</small>` : ''}${q === leader ? ' <small class="lead">ahead</small>' : ''}${tiedClimbers.has(q) ? ' <small class="climb-tie">tied</small>' : ''}${climbTag}${lapTag}${q.id !== p.id && q.node === p.node ? ' <small class="co">same space</small>' : ''}${q.skip ? ' <small class="warn">skips next</small>' : ''}${q.kind === 'ai' && Game.personaTrait(q.persona) ? `<small class="trait">${esc(Game.personaTrait(q.persona))}</small>` : ''}</span>
      ${stampPips(q, t.target)}<span class="pstat"><span>${stampCount(q)}/${t.target}</span><span class="tix" title="Bath tickets">${TICKET}<span class="sr-only">tickets:</span> ${q.tickets}</span></span></li>`;
  }).join('');
  const el = Game.eligible(p);
  // Where the active token stands: the district painting (when art is on), space name, and landmark blurb.
  const here = NODES[p.node]; const hd = here.district && DISTRICT[here.district];
  const hkey = hd ? 'land-' + hd.key : here.district === 'mountain' ? 'land-tower' : 'land-row';
  const hideHereTower = t.phase === 'summit' && hkey === 'land-tower' && !ui.menuOpen && !ui.modal;
  const hsrc = hideHereTower ? null : readyArtSrc(hkey);
  const hname = hd ? hd.name : here.district === 'mountain' ? 'Hot Springs Mountain' : 'Downtown';
  const herecard = `<figure class="here${hsrc ? '' : ' no-art'}">${hsrc ? `<img data-art="${hkey}" src="${hsrc}" alt="" aria-hidden="true">` : ''}<figcaption><strong>${esc(here.name)}</strong><span>${esc(hname)}${hd && here.type === 'landmark' ? ' · ' + esc(hd.blurb) : ''}</span></figcaption></figure>`;
  const sharedNote = mates.length ? ` · <span class="shared-count">${plural(mates.length, 'other')} here<span class="sr-only"> (sharing ${esc(here.name)} with ${mates.map((m) => `${esc(m.name)}, ${shapeLabel(m)}`).join('; ')})</span></span>` : '';
  const ppLock = passportLocked(), ch = t.phase === 'choose';
  const latestLog = t.log[0] || '';
  const dupRoll = ch && !ai && t.roll != null && latestLog === `${p.name} ${t.rerolled ? 're-rolled' : 'rolled'} a ${t.roll}.`;
  return `${ch ? '<div class="panel-fold">' : ''}<div class="turn" style="--pc:${p.color}">${tokenIco(p, 44)}<div><div class="tname">${esc(p.name)}’s turn<span class="sr-only"> (${shapeLabel(p)})</span></div><div class="tsub">Round ${t.round} · ${stampCount(p)}/${t.target} stamps · ${plural(p.tickets, 'ticket')}${sharedNote}${el ? ' · <strong class="ok">Trail open!</strong>' : ''}</div></div></div>
    ${saveWarn()}${dupRoll ? '' : `<p class="lastline" aria-hidden="true">${esc(latestLog)}</p>`}
    <div class="action">${action}${ai && t.phase !== 'over' ? '<p class="hint skip-hint">Tap or press a key to skip ahead.</p>' : ''}</div>${ch ? '</div>' : ''}${belowFold}
    ${coachPlaced ? '' : panelCoach}<p class="objective">${esc(objective(t))}</p>
    ${herecard}
    <ol class="players" aria-label="Travelers">${players}</ol>
    <div class="tools">${btn('passport', 'Passport', { cls: 'ghost small', hint: 'P', dis: ppLock, attrs: ppLock ? 'aria-disabled="true" title="Passport is closed during active questions and Time Warp"' : '' })}${btn('menu', 'Menu', { cls: 'ghost small', hint: 'Esc' })}${t.players.some((q) => q.kind === 'ai') ? btn('ai-speed', `AI speed: ${AI_SPEED_LABEL[G.state.settings.aiSpeed] || 'Brisk'}`, { cls: 'ghost small' }) : ''}</div>
    <ul class="log" aria-label="Recent events">${t.log.slice(0, 4).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

// What the card says after an answer: one of a few lines, fixed by the question so the card does not change when it redraws (S4-02).
const VERDICTS = { right: ['Correct!', 'That’s right!', 'Well done!', 'Right on the mark!', 'Spot on!'], wrong: ['Not quite.', 'Not this time.', 'Not that one.', 'Next one’s yours.', 'Close, but no.'] };
const verdict = (q) => (q.chosen === -1 ? 'Time’s up!' : VERDICTS[q.correct ? 'right' : 'wrong'][hash32('verdict:' + q.id) % VERDICTS.right.length]);
// Shared confidence qualification helpers used by both questionCardHTML and resultsHTML (W1-P-N05).
const CONFIDENCE_BADGE = {
  claim: { cls: 'claim', label: 'Local claim', note: 'This is how the place bills itself; not independently verified.' },
  summary: { cls: 'summary', label: 'Lightly verified', note: 'Supported by a search summary rather than a full source read.' },
};
export function confidenceBadgeHTML(confidence, { key = '', open = false } = {}) {
  const info = CONFIDENCE_BADGE[confidence];
  if (!info) return '';
  if (!key) return `<span class="badge ${info.cls}" title="${info.note}">${info.label}</span>`;
  const id = 'cnote-' + key;
  return `<button type="button" class="badge ${info.cls} badge-btn" data-act="badge-note" data-arg="${esc(key)}" data-key="badge-${esc(key)}" aria-expanded="${open}" aria-controls="${id}" title="${info.note}">${info.label}</button>`;
}
export function confidenceNoteHTML(confidence, key, open) {
  const info = CONFIDENCE_BADGE[confidence];
  if (!info || !open) return '';
  return `<p class="badge-note" id="cnote-${esc(key)}">${esc(info.label)}: ${esc(info.note)}</p>`;
}
export function reviewRowHTML(r, i, b, open = false) {
  const info = CONFIDENCE_BADGE[b.confidence];
  const badge = confidenceBadgeHTML(b.confidence);
  const detailId = 'rev-detail-' + i;
  return `<li class="${r.correct ? 'y' : 'n'}${open ? ' open' : ''}">
    <div class="rev-head"><span class="rmark" role="img" aria-label="${r.correct ? 'correct' : 'wrong'}">${r.correct ? '✔' : '✘'}</span><span class="rev-q">${esc(b.question)} <small>— ${esc(b.answer)}</small>${badge ? ' ' + badge : ''}</span></div>
    <button type="button" class="btn ghost small rev-btn" data-act="review-row" data-arg="${i}" data-key="rev-${i}" aria-expanded="${open}" aria-controls="${detailId}">${open ? 'Hide details' : 'Details'}<span class="sr-only"> for question ${i + 1}</span></button>
    ${open ? `<div class="rev-detail" id="${detailId}">${info ? `<p class="badge-note">${esc(info.label)}: ${esc(info.note)}</p>` : ''}<p class="expl">${esc(b.explanation)}</p><p class="src">Source: ${esc(b.source)}</p></div>` : ''}
  </li>`;
}
// ---------- question card ----------
export function questionCardHTML(q, { purposeLine = '', intro = '', notes = '', allowLifeline = false, tickets = 0, canAnswer = true } = {}) {
  const c = CAT[q.category];
  const answered = q.chosen !== null;
  const fresh = !answered && ui.revealQ !== q;
  if (fresh) { ui.revealQ = q; ui.revealAt = performance.now(); ui.revealGuardAt = ui.revealAt; ui.badgeNotes.live = false; }
  if (answered && ui.answeredQ !== q) { ui.answeredQ = q; ui.answerAt = performance.now(); }
  const noteOpen = !!ui.badgeNotes.live;
  const badge = confidenceBadgeHTML(q.confidence, { key: answered ? '' : 'live', open: noteOpen });
  const badgeNote = confidenceNoteHTML(q.confidence, 'live', answered || noteOpen);
  const answers = q.choices.map((txt, i) => {
    const gone = q.removed.includes(i);
    let cls = 'ans';
    if (answered) { if (i === q.correctIndex) cls += ' right'; else if (i === q.chosen) cls += ' wrong'; else cls += ' dim'; }
    if (gone) cls += ' gone';
    const mark = answered && i === q.correctIndex ? '<span class="mark" aria-label="correct answer">✔</span>' : answered && i === q.chosen ? '<span class="mark" aria-label="your answer">✘</span>' : '';
    if (answered && i === q.correctIndex && q.correct) cls += ' burst';
    return `<button class="${cls}" data-act="answer" data-arg="${i}" data-key="ans${i}"${answered || gone || !canAnswer ? ' disabled' : ''}${!answered && !gone && canAnswer && i === q.choices.findIndex((_, j) => !q.removed.includes(j)) ? ' data-autofocus' : ''}><span class="key">${'ABCD'[i]}</span><span class="atext">${esc(txt)}</span>${mark}</button>`;
  }).join('');
  const dist = DIST_OF[q.category];
  const art = cardArt(q);
  const { showPeriod, showBanner } = preAnswerMetadataGuard(q, art);
  const banner = showBanner && art && art.src ? art.src : null;
  const prefix = q.purpose === 'quiz' ? 'solo-' : '';
  const slam = answered && dist && (q.outcome || []).some((o) => o.startsWith('Stamp earned')) ? `<div class="slam" aria-hidden="true">${stampImg(dist, true, 104)}</div>` : '';
  const gain = answered && q.correct ? (q.outcome || []).find((o) => /^\+\d|^Won \d/.test(o)) : null;
  // Keep the stamp and payment together even on the last district.
  const lap = (q.outcome || []).find(o => o.startsWith('The Final Lap') || o.startsWith('Mountain Trail open'));
  const reward = (q.outcome || []).filter(o => o !== lap).map(o => o === gain ? `<span class="flyup">${esc(o)}</span>` : esc(o)).join(' · ');
  const journalNote = answered && q.journalOpened?.length
    ? `<p class="journal-note">Passport journal page opened${dist ? `: ${esc(dist.name)}` : ''}.</p>`
    : '';
  const fb = answered ? `<div class="fb ${q.correct ? 'ok' : 'bad'}" role="status">${slam}
      <p class="verdict">${verdict(q)} ${q.outcome && q.outcome.length ? `<span class="outcome">${reward}</span>` : ''}</p>
      ${!q.correct ? `<p class="ansline">Answer: <strong>${esc(q.choices[q.correctIndex])}</strong></p>` : ''}
      ${lap ? `<p class="lap">${esc(lap)}</p>` : ''}
      ${journalNote}
      <p class="expl">${esc(q.explanation)}</p>
      <p class="src">${badge} Source: ${esc(q.source)}</p>${badgeNote}</div>` : '';
  const restored = answered && q.removed.length ? `<p class="retired">Ruled out by the hint: ${q.removed.slice().sort().map(i => `<strong>${'ABCD'[i]}</strong> ${esc(q.choices[i])}`).join(' · ')}</p>` : '';
  const tix = plural(tickets, 'ticket'), used = q.removed.length > 0;
  const bal = !answered && allowLifeline ? `<span class="qbal" aria-label="${tix} available">${TICKET}${tix}</span>` : '';
  const ll = (q.purpose === 'summit' ? 'Summit hint' : used ? '50/50' : 'Ask the bellhop · 50/50') + (used ? ` used · ${tix} left` : ` · ${plural(Game.lifelineCost(q), 'ticket')}`);
  return `<div tabindex="0" role="region" aria-labelledby="${prefix}mtitle" class="qcard${banner ? ' has-art' : ''}${fresh ? ' reveal' : ''}${slam ? ' slammed' : ''}${answered && !q.correct ? ' missed' : ''}" style="--cat:${c.color};--catink:${c.ink}">
    ${fb}
    ${q.timeMax && !answered ? `<div class="timer" role="timer" aria-label="Time left: ${Math.ceil(q.timeLeft)} seconds"><div class="track"><div class="bar${q.timeLeft < 5 ? ' low' : ''}" style="width:${(100 * q.timeLeft / q.timeMax).toFixed(1)}%"></div></div><span class="tnum${q.timeLeft < 5 ? ' low' : ''}" aria-hidden="true">${Math.ceil(Math.max(0, q.timeLeft))} s</span></div>` : ''}
    ${intro}
    <div class="qhead">${ico(c.icon, c.color, c.ink, 40)}<div class="qh"><div class="qcat" id="${prefix}mtitle">${esc(q.category)}</div></div>${bal}${answered ? '' : badge}</div>
    ${answered ? '' : badgeNote}
    ${purposeLine ? `<p class="purpose">${purposeLine}</p>` : ''}
    <h2 class="qtext" id="${prefix}qtext">${esc(q.text)}</h2>
    <div class="answers">${answers}</div>
    ${!answered && allowLifeline ? `<div class="qtools">${btn('lifeline', ll, { cls: 'ghost small', hint: used ? '' : 'F', dis: used || tickets < Game.lifelineCost(q) })}</div>` : ''}
    ${restored}${notes}
    <div class="qmeta">${DIFF_LABEL[q.difficulty]} · ${showPeriod ? `<span class="qperiod">Question period: ${esc(eraTag(q.era) || eraName(q.era))}</span>` : 'Period shown after answer'}</div>
    ${banner ? `<div class="qbanner"><img class="qart" data-art="${art.key}" src="${banner}" alt="" aria-hidden="true"><span class="qcap">Illustration · ${esc(art.name)}</span></div>` : ''}
  </div>`;
}

// ---------- game modals ----------
function modalHTML() {
  const t = Game.T(); if (!t) return '';
  if (ui.menuOpen) return menuHTML();
  if (ui.modal === 'routes') {
    const ids = t.phase === 'warp' ? t.pending.options : t.dests.map(d => d.node);
    const curP = Game.cur();
    const list = ids.map((id, i) => {
      if (!ui.routes.includes(id)) return '';
      const cn = t.phase === 'choose' ? climbNote(curP, t, id) : '';
      return btn('route',
        `<span class="num">${i + 1}</span><span>${esc(NODES[id].name)}${cn ? `<small class="route-sub"> · ${esc(cn)}</small>` : ''}</span>`,
        { arg: String(id), cls: 'route-option', auto: id === ui.routes[0] });
    }).join('');
    return `<div class="mcard map-list"><div class="route-head"><h2 id="mtitle">Which stop?</h2>
      ${btn('close-modal', 'Cancel', { cls: 'ghost small', hint: 'Esc' })}</div><div class="list">${list}</div></div>`;
  }
  if (ui.modal === 'passport') return passportHTML();
  if (ui.modal === 'trolley') return trolleyHTML();
  const p = Game.cur(); const ai = p.kind === 'ai'; const q = G.state.question; const pd = t.pending;
  const humanLost = ai && t.players.some((x) => x.kind === 'human');
  const cont = (label = 'Continue', plain = false) => ai ? `<p class="hint ai-note">${esc(p.name)} will continue… Tap or press a key to skip.</p>` + btn('proceed', plain ? label : label + ' now', { cls: 'ghost small', hint: 'Enter' }) : btn('proceed', label, { cls: 'primary', hint: 'Enter', auto: true });
  switch (t.phase) {
    case 'pass': {
      const pShape = tokenShape(p);
      return `<div class="mcard center pass-card" style="--pc:${p.color}" data-shape="${pShape}"><h2 id="mtitle">Pass the device</h2><div class="pass-who" id="pass-who"><span class="pass-tok">${tokenIco(p, 56)}</span><p class="big pass-name">to <strong>${esc(p.name)}</strong><span class="pass-shape">${esc(shapeLabel(p))}</span></p></div><p class="hint">Others, look away from the next question!</p>${btn('pass', `I’m ${esc(p.name)} — let’s go`, { cls: 'primary', hint: 'Enter', auto: true })}</div>`;
    }
    case 'question': case 'feedback': {
      const n = NODES[p.node];
      const stampOf = () => (DISTRICT[n.district] ? DISTRICT[n.district].stamp : '');
      const purpose = ({
        district: () => `<span class="chip-pay">+${plural(ECON.DISTRICT_PAY[q.difficulty], 'ticket')}</span> ${esc(n.name)}`,
        landmark: () => q.hadStamp ? `${esc(n.name)} · you already hold this stamp — answer for 2 tickets` : `<strong>Landmark!</strong> Answer to win the <strong>${esc(stampOf())}</strong> stamp`,
        expressLandmark: () => `<strong>Express landmark!</strong> Answer to win the <strong>${esc(stampOf())}</strong> stamp`,
        warpLandmark: () => `<strong>Time-warp landmark!</strong> Answer to win the <strong>${esc(stampOf())}</strong> stamp`,
        wager: () => `<strong>Post Time</strong> · wager: ${plural(q.wager || 0, 'ticket')}${q.chosen === null ? ` reserved · ${Game.freeTickets(p, q)} free` : ''}${q.difficulty === 'hard' ? ' · hard question pays double' : ''}`,
        jury: () => '<strong>Grand Jury</strong> · miss it and you sit out your next turn',
        summit: () => humanLost
          ? `<strong>Summit question</strong> · ${esc(p.name)} wins if right`
          : '<strong>Summit question</strong> · answer correctly to win the game!',
        steepClimb: () => p.node === 63
          ? '<strong>Short Cut steep climb</strong> · hard question: right strides 1 space uphill; miss holds position'
          : '<strong>Short Cut steep climb</strong> · hard question: right earns +1 ticket; miss holds position',
        spurPrep: () => `<strong>Summit prep</strong> · ${esc(n.name)} · right earns +1 ticket; miss holds position`,
      }[q.purpose] || (() => ''))();
      const said = ai && q.chosen !== null && G.say && G.say.pid === p.id ? `<p class="ai-banner ai-quote">${esc(p.name)}: “${esc(G.say.text)}”</p>` : '';
      const intro = ai && q.chosen === null ? `<p class="ai-banner">${esc(p.name)} is answering…</p>` : '';
      const card = questionCardHTML(q, { purposeLine: purpose, intro, notes: said + coachHTML('modal'),
        allowLifeline: !ai, tickets: Game.freeTickets(p, q), canAnswer: !ai });
      const foot = q.purpose === 'summit' && q.correct ? (humanLost ? cont('See results', true) : cont('Celebrate')) : cont('Continue');
      return `${card}${q.chosen !== null ? `<div class="mfoot">${foot}</div>` : ''}`;
    }
    case 'vent': {
      const from = NODES[p.node];
      const to = NODES[pd.to];
      const cold = isColdSpring(p.node);
      const el = Game.eligible(p);
      const goalOf = (id) => {
        const near = !el ? Game.nearestStampFrom(id, p) : null;
        return near
          ? `${plural(near.spaces, 'space')} to ${NODES[near.id].name}`
          : `${plural(hops(id, TOWER, true), 'movement point')} to Mountain Tower`;
      };
      const compare = `<ul class="vent-compare" aria-label="Distance to your next objective">`
        + `<li data-side="ride"><strong>Ride to ${esc(to.name)}:</strong> ${esc(goalOf(pd.to))}</li>`
        + `<li data-side="stay"><strong>Stay at ${esc(from.name)}:</strong> ${esc(goalOf(p.node))}</li>`
        + `</ul>`;
      if (cold) {
        return `<div class="mcard"><div class="mhead">${ico('ripple', '#1D6F9A', '#FFFFFF', 44)}<h2 id="mtitle">Cold spring ride</h2></div>
          <p>Take the free spring ride across town to <strong>${esc(to.name)}</strong> in ${esc(DISTRICT[to.district].name)}?</p>
          ${compare}
          <p class="fact"><strong>Happy Hollow:</strong> ${esc(DISTRICT.hollow.blurb)}</p>
          <div class="row">${ai ? '<p class="hint">Deciding…</p>' : btn('vent', 'Ride the spring', { arg: '1', cls: 'primary', hint: 'Y', auto: true }) + btn('vent', 'Stay here', { arg: '0', cls: 'ghost', hint: 'N' })}</div></div>`;
      }
      return `<div class="mcard"><div class="mhead">${ico('vent', '#2A9D8F', '#FFFFFF', 44)}<h2 id="mtitle">Steam vent ride</h2></div>
        <p>Take the free steam ride across town to <strong>${esc(to.name)}</strong> in ${esc(DISTRICT[to.district].name)}?</p>
        ${compare}
        <p class="fact">Hot Springs’ thermal springs average about 143 °F. Hot Springs Creek runs in a tunnel under Bathhouse Row and empties into Lake Hamilton.</p>
        <div class="row">${ai ? '<p class="hint">Deciding…</p>' : btn('vent', 'Ride the steam', { arg: '1', cls: 'primary', hint: 'Y', auto: true }) + btn('vent', 'Stay here', { arg: '0', cls: 'ghost', hint: 'N' })}</div></div>`;
    }
    case 'wager': {
      const usual = Game.usualWagerCap(p), max = Game.wagerCap(p), allIn = max > usual; // a Grand Tour lets the whole hoard go in (S3-14)
      const opts = Array.from({ length: usual + 1 }, (_, i) => btn('wager', String(i), { arg: String(i), cls: 'chip' + (i === Math.min(2, usual) ? ' primary' : ''), hint: '', auto: i === Math.min(2, usual), dis: ai })).join('')
        + (allIn ? btn('wager', `All in · ${max}`, { arg: String(max), cls: 'chip', hint: '', dis: ai }) : '');
      return `<div class="mcard"><div class="mhead">${ico('wager', '#56B4E9', '#10233A', 44)}<h2 id="mtitle">Post Time at Oaklawn</h2></div>
        <p>Wager up to ${usual} of your ${plural(p.tickets, 'ticket')} on the next question (any category)${allIn ? `, or go all in with ${max} on this Grand Tour` : ''}. Right: win the wager — <strong>double</strong> on a hard question. Wrong: lose it. Only unreserved tickets can buy a hint.</p>
        <div class="chips" aria-label="Wager">${opts}</div>${ai ? '<p class="hint">Placing a bet…</p>' : `<p class="hint key-hint">${usual > 9 ? 'Keys 0–9, or tap 10' : `Keys 0–${usual}`}${allIn ? ', A for all in' : ''}</p>`}</div>`;
    }
    case 'order': case 'orderResult': {
      const done = t.phase === 'orderResult';
      const evs = pd.events;
      const right = [0, 1, 2].sort((a, b) => evs[a].y - evs[b].y);
      const warpOpts = Game.warpOptions(p);
      const onlyTrailhead = warpOpts.every((id) => NODES[id].type !== 'landmark');
      const hasTrailhead = warpOpts.some((id) => NODES[id].type !== 'landmark');
      const items = evs.map((e, i) => {
        const at = pd.picks.indexOf(i);
        return `<button class="ev${at >= 0 ? ' picked' : ''}" data-act="order-pick" data-arg="${i}" data-key="ev${i}"${!done ? ` aria-pressed="${at >= 0}"` : ''}${done || ai || pd.picks.length >= 3 ? ' disabled' : ''}${!done && i === 0 ? ' data-autofocus' : ''}>
          <span class="evn" aria-hidden="true">${at >= 0 ? at + 1 : '·'}</span>${at >= 0 ? `<span class="sr-only">Pick ${at + 1}. </span>` : ''}<span class="evt">${esc(e.e)}${done ? ` <strong class="yr">${e.y}</strong>` : ''}</span><span class="kbd" aria-hidden="true">${i + 1}</span></button>`;
      }).join('');
      const actLead = ui.input === 'keys' ? 'Press 1–3 to order' : `${tapWord()} the events`;
      const reward = onlyTrailhead ? 'warp to the Grand Promenade trailhead'
        : hasTrailhead ? 'warp to the Grand Promenade trailhead or a missing landmark'
          : 'warp to a missing landmark for its question';
      const askMsg = `${actLead} from <strong>oldest</strong> to <strong>newest</strong> to ${reward}; wrong order ends your turn.${pd.picks.length ? ' Pick again to undo.' : ''}`;
      const okMsg = onlyTrailhead
        ? '<strong class="ok">In order — the time warp opens!</strong> All eight stamps are held — next, warp to the Grand Promenade trailhead (your turn ends there).'
        : hasTrailhead
          ? '<strong class="ok">In order — the time warp opens!</strong> Your stamp target is met — next, warp to the Grand Promenade trailhead (your turn ends there) or an unstamped landmark.'
          : '<strong class="ok">In order — the time warp opens!</strong> Next, choose a landmark to warp to.';
      return `<div class="mcard"><div class="mhead">${ico('warp', '#5B4A8B', '#FFFFFF', 44)}<h2 id="mtitle">Time Warp</h2></div>
        <p>${done ? (pd.ok ? okMsg : '<strong class="bad">Not quite.</strong> The right order:') : askMsg}</p>
        <div class="events">${items}</div>
        ${done ? `<ol class="order-key">${right.map((i) => `<li><strong>${evs[i].y}</strong> ${esc(evs[i].e)} <small>(${esc(evs[i].s)})</small></li>`).join('')}</ol><div class="mfoot">${cont()}</div>` : ''}</div>`;
    }
    case 'warp': {
      const onlyTrailhead = pd.options.every((id) => NODES[id].type !== 'landmark');
      const hasTrailhead = pd.options.some((id) => NODES[id].type !== 'landmark');
      const selId = pd.options.includes(ui.travelPreview) ? ui.travelPreview : pd.options[0];
      const list = pd.options.map((id, i) => {
        const n = NODES[id];
        const c = n.type === 'landmark' && n.cat ? CAT[n.cat] : null;
        const badge = c ? ico(c.icon, c.color, c.ink, 22, '', true) : ico('trailhead', '', 'currentColor', 22);
        const sub = c ? `${DISTRICT[n.district] ? DISTRICT[n.district].name + ' · ' : ''}landmark question` : `${hops(id, TOWER, true)} movement points to Tower · ends turn`;
        const on = id === selId;
        const main = `<button class="btn listb" data-act="warp" data-arg="${id}" data-key="warp:${id}" aria-current="${on}"${ai ? ' disabled' : ''}${on ? ' data-autofocus' : ''}><span class="num">${i + 1}</span>${badge}<span class="dtext"><span class="dname">${esc(n.name)}</span><small class="dsub">${esc(sub)}</small></span></button>`;
        const prev = ai ? '' : `<button type="button" class="btn ghost icon preview-btn" data-act="preview-stop" data-arg="${id}" data-key="preview:${id}" aria-label="Preview ${esc(n.name)} on map" aria-pressed="${on}" title="Show on map">${PIN_SVG}</button>`;
        return `<div class="travel-row${on ? ' sel' : ''}">${main}${prev}</div>`;
      }).join('');
      const heading = onlyTrailhead ? 'Warp to the trailhead' : hasTrailhead ? 'Warp to the trailhead or a landmark' : 'Warp to a landmark';
      const lead = onlyTrailhead
        ? 'You hold all eight stamps. Warp to the Grand Promenade trailhead for the mountain climb — your turn ends there with no landmark question.'
        : hasTrailhead
          ? 'Your stamp target is met. Warp to the Grand Promenade trailhead for the mountain climb (your turn ends there with no landmark question), or pick an unstamped landmark for its question.'
          : 'Pick a landmark you don’t have yet. You’ll answer its question right away.';
      return `<div class="mcard map-list warp-list"><div class="mhead">${ico('warp', '#5B4A8B', '#FFFFFF', 44)}<h2 id="mtitle">${heading}</h2></div><p>${lead}</p><div class="list">${list}</div></div>`;
    }
    case 'postcard': {
      const ev = pd.ev; const era = ERA[ev.era];
      return `<div class="mcard postcard"><div class="pc-stamp" aria-hidden="true">${ev.y}</div><p class="pc-greet" id="mtitle">Greetings from Hot Springs</p>
        <p class="pc-year">${ev.y} · ${esc(era ? era.name : '')}</p><p class="pc-text">${esc(ev.e)}</p><p class="src">Source: ${esc(ev.s)}</p><p class="outcome">+1 ticket</p><div class="mfoot">${cont()}</div></div>`;
    }
    case 'jury': return `<div class="mcard"><div class="mhead">${ico('jury', '#9A2A1C', '#FFFFFF', 44)}<h2 id="mtitle">Grand Jury!</h2></div><p id="jury-rule">You’ve been called before the grand jury. Answer a <strong>${esc(Game.JURY_CAT)}</strong> question, or sit out your next turn.</p><p class="src" id="jury-line">In 1946 a federal judge threw out almost a quarter of the poll tax receipts used in the primary, after GI reform candidates sued.</p><div class="mfoot">${cont('Face the jury')}</div></div>`;
    case 'summit': {
      const c = CAT[pd.cat];
      const tw = readyArtSrc('land-tower');
      return `<div class="mcard center summit">
        <div class="vane-copy" tabindex="0" role="region" aria-labelledby="mtitle">
          <div class="mhead">${ico('tower', '#8C877C', '#FFFFFF', 44)}<h2 id="mtitle">The Summit question</h2></div>
          <p class="vane-lead">Atop the 216-ft Mountain Tower, the weather vane points to:</p>
          <p class="vane${(pd.redraws | 0) > 0 ? ' vane-flip' : ''}">${ico(c.icon, c.color, c.ink, 48)}<strong>${esc(c.id)}</strong></p>
          <p class="hint">Win with a hard question in this category. Miss and you return to the Grand Promenade trailhead (${plural(hops(TRAILHEAD, TOWER, true), 'movement point')} to the Tower), losing up to one ticket. You keep your stamps.</p>${tw ? `<div class="mbanner"><img data-art="land-tower" src="${tw}" alt="" aria-hidden="true"></div>` : ''}
        </div>
        <div class="mfoot">${!ai && Game.canRedraw() ? btn('summit-redraw', 'Spin the vane again · once', { cls: 'ghost small', hint: 'S' }) : ''}${cont('Take the question')}</div>
      </div>`;
    }
    default: return '';
  }
}

// The facts of an opened journal page sit behind a disclosure that starts closed; open state stays for this visit only (C4-06).
function factsHTML(x) {
  const n = (x.facts || []).length; if (!n) return '';
  const open = !!ui.journalFacts[x.key], id = 'jfacts-' + x.key;
  return `<button type="button" class="btn ghost small jfacts-btn" data-act="journal-facts" data-arg="${x.key}" data-key="jfacts-${x.key}" aria-expanded="${open}" aria-controls="${id}">${open ? 'Hide' : 'Show'} ${plural(n, 'fact')}</button>`
    + (open ? `<ol class="jfacts" id="${id}" aria-label="${esc(x.name)}: ${plural(n, 'fact')}">${x.facts.map((f) => `<li>${esc(f.text)}<span class="src">Source: ${esc(f.source)}</span></li>`).join('')}</ol>` : '');
}

function passportHTML() {
  const t = Game.T(), who = Number.isInteger(ui.ppWho) && t.players[ui.ppWho] ? ui.ppWho : t.turn, p = t.players[who];
  const rec = G.save.data; const human = p.kind === 'human';
  const cv = human ? coverOf(rec) : COVERS[0]; const worn = human ? titleName(rec.profile.title) : null;
  // The journal spans trips and belongs to the human player only. Never backfill from p.stamps or expose on AI turns (LEGACY-CD-WF0-08 / CD-WF6-17).
  const jr = rec.journal || {};
  const pages = human ? DISTRICTS.filter((d) => jr[d.key]).length : 0;
  const ordered = human
    ? [...DISTRICTS].sort((a, b) => {
        const ra = jr[a.key] ? (p.stamps.includes(a.cat) ? 0 : 1) : (p.stamps.includes(a.cat) ? 2 : 3);
        const rb = jr[b.key] ? (p.stamps.includes(b.cat) ? 0 : 1) : (p.stamps.includes(b.cat) ? 2 : 3);
        return ra - rb;
      })
    : DISTRICTS;
  const stamps = ordered.map((d) => {
    const have = p.stamps.includes(d.cat); const cs = p.catStats[d.cat] || [0, 0];
    const unlocked = human && Boolean(jr[d.key]);
    const open = unlocked && !!ui.journalFacts[d.key];
    const lockHint = human && !unlocked ? `<small class="pp-lock">Win the ${esc(d.stamp)} stamp to open its journal page.</small>` : '';
    return `<li class="stamp${have ? ' have' : ''}${open ? ' open' : ''}">${stampImg(d, have)}
      <div><strong>${esc(d.name)}</strong><small>${esc(d.cat)} · ${have ? 'stamped' : 'not yet'}</small><small>${d.name !== d.stamp ? esc(d.stamp) + ' · ' : ''}${esc(d.blurb)}</small><small>${cs[1] ? `${cs[0]}/${cs[1]} right` : 'no questions yet'}</small>${unlocked ? factsHTML(d) : lockHint}</div></li>`;
  }).join('');
  const tabs = t.players.length > 1 ? `<div class="seg pp-who" role="group" aria-label="Traveler passports">${t.players.map((x, i) => `<button type="button" class="seg-b${i === who ? ' on' : ''}" data-act="passport-who" data-arg="${i}" data-key="pp-who:${i}" aria-pressed="${i === who}">${esc(x.name)}</button>`).join('')}</div>` : '';
  return `<div class="mcard passport"><div class="pp-cover" style="--cv-from:${cv.from};--cv-to:${cv.to};--cv-ink:${cv.ink}"><span class="pp-seal" aria-hidden="true"><svg class="mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 2.8c-1.5 1.4 1.5 2.6 0 4.4M12 2c-1.5 1.5 1.5 2.9 0 4.9M17 2.8c-1.5 1.4 1.5 2.6 0 4.4"/><path d="M3 12h18c0 4.6-4 8-9 8s-9-3.4-9-8z"/></svg></span><h2 id="mtitle">${esc(p.name)}’s passport</h2><span class="pp-sub">${worn ? esc(worn) + ' · ' : ''}Valley of Vapors · Hot Springs</span></div>
    ${tabs}
    <p class="pp-stats">${stampCount(p)} of ${t.target} stamps needed · ${plural(p.tickets, 'ticket')} · ${p.answered ? Math.round((100 * p.correct) / p.answered) : 0}% right</p>
    ${pages ? `<p class="pp-journal">Read ${plural(pages, 'earned page')} below or in the <strong>Passport journal</strong> under <strong>Trail Record</strong> on the title screen.</p>` : ''}
    <ul class="stamps">${stamps}</ul>
    <p class="hint">Stamps come from answering correctly on a district’s gold-ringed landmark. ${Game.eligible(p)
      ? (p.node === TOWER
        ? 'At the Mountain Tower — answer the hard Summit question to win.'
        : (NODES[p.node].spur || p.node === TRAILHEAD)
          ? `Climbing to the Mountain Tower — ${plural(hops(p.node, TOWER, true), 'movement point')} left (Short Cut costs 2 per space, Peak Trail costs 1; extra movement stops at the Tower).`
          : `Your trail to the Mountain Tower is open — ${plural(hops(p.node, TOWER, true), 'movement point')} left (${plural(hops(p.node, TRAILHEAD, true), 'space')} to the Grand Promenade trailhead behind Bathhouse Row).`)
      : ''}</p>
    <div class="mfoot">${btn('close-modal', 'Close', { cls: 'primary', hint: 'Esc', auto: true })}</div></div>`;
}

function trolleyHTML() {
  const p = Game.cur();
  const el = Game.eligible(p);
  const opts = Game.trolleyOptions(p);
  const selId = opts.includes(ui.travelPreview) ? ui.travelPreview : opts[0];
  const list = opts.map((id, i) => {
    const n = NODES[id];
    const on = id === selId;
    const dist = n.district ? DISTRICT[n.district].name : 'Downtown';
    const near = !el ? Game.nearestStampFrom(id, p) : null;
    const goal = near ? `${plural(near.spaces, 'space')} to ${NODES[near.id].name}` : `${plural(hops(id, TOWER, true), 'movement point')} to Tower`;
    const main = `<button class="btn listb" data-act="trolley" data-arg="${id}" data-key="trolley:${id}" aria-current="${on}"${on ? ' data-autofocus' : ''}><span class="num">${i + 1}</span>${ico('trolley', '', 'currentColor', 22)}<span class="dtext"><span class="dname">${esc(n.name)}</span><span class="dsub">${esc(goal)}</span><span class="dsub"><small>${esc(dist)}</small> · ${plural(ECON.TROLLEY_COST, 'ticket')} · ends turn</span></span><span class="kbd" aria-hidden="true">${i + 1}</span></button>`;
    const prev = `<button type="button" class="btn ghost icon preview-btn" data-act="preview-stop" data-arg="${id}" data-key="preview:${id}" aria-label="Preview ${esc(n.name)} on map" aria-pressed="${on}" title="Show on map">${PIN_SVG}</button>`;
    return `<div class="travel-row${on ? ' sel' : ''}">${main}${prev}</div>`;
  }).join('');
  return `<div class="mcard map-list trolley-list"><div class="mhead">${ico('trolley', '#1F2F5C', '#FFFFFF', 44)}<h2 id="mtitle">Ride the trolley</h2></div><p>Pay 2 tickets to ride to another stop. Your turn ends there.</p><div class="list">${list}</div><div class="mfoot">${btn('close-modal', 'Cancel', { cls: 'ghost', hint: 'Esc' })}</div></div>`;
}

// Drawn straight into the dialog layer: update() may be the very thing that is failing.
export function showCrash() {
  if (ui.crash) return;
  ui.crash = true; last.modal = ''; G.hooks.syncPause?.(); isolateSheet();
  const modal = $('#modal');
  modal.innerHTML = `<div class="sheet enter" role="dialog" aria-modal="true" aria-labelledby="mtitle">${crashHTML()}</div>`;
  modal.hidden = false; document.body.classList.add('modal-open');
  focusFirst(modal);
}
function crashHTML() {
  return '<div class="mcard center"><h2 id="mtitle">Something went wrong</h2><p>The game hit an unexpected error. You can reload the page, or save your trip and go back to the title.</p><div class="menu">' + btn('crash-reload', 'Reload', { cls: 'primary', auto: true }) + btn('crash-quit', 'Save &amp; quit to title') + '</div></div>';
}

function saveConflictHTML() {
  if (!G.state.trail) {
    return '<div class="mcard center"><h2 id="mtitle">Saved trip changed</h2><p>Another tab changed the saved trip, so recovery could not save this trip. Continue the latest save from the title or deliberately start a new trip.</p><div class="menu">' + btn('save-conflict-title', 'Back to title', { cls: 'primary', auto: true }) + '</div></div>';
  }
  return '<div class="mcard center"><h2 id="mtitle">Saved trip changed</h2><p>Another tab changed the saved trip. This trip will not overwrite it. Return to the title to continue the latest save or deliberately start a new trip.</p><div class="menu">' + btn('save-conflict-title', 'Back to title', { cls: 'primary', auto: true }) + btn('save-conflict-dismiss', 'Keep this trip open without saving') + '</div></div>';
}

// Asked before anything that throws progress away. Cancel is the focused default.
function replacement(c) {
  const change = c.changed ? 'The saved trip changed. ' : '';
  if (c.traveler) return change + `You’ll lose the saved trip (round ${c.round}, ${c.traveler}’s turn).`;
  if (c.round) return change + `You’ll lose this trip (round ${c.round}).`;
  return change + 'Start a new trip?';
}
const CONFIRM = {
  restart: (c) => ['Restart this trip?', replacement(c), 'Restart and lose this trip'],
  'new-trail': (c) => ['Replace your saved trip?', replacement(c), 'Start a new trip'],
  'quit-trail': (c) => ['Leave without saving?', (c.newer ? 'This visit is not being saved (newer saved version). ' : 'Progress is not being saved in this browser. ') + `You’ll lose this trip${c.round ? ` (round ${c.round})` : ''}.`, 'Leave and lose this trip'],
  'quit-quiz': c => c.daily ? ['Leave today’s Daily?', 'You’ll lose this attempt. Return today for practice only. No score or streak credit.', 'Leave the Daily'] : ['Quit this quiz?', 'Your answers so far will be lost.', 'Quit the quiz'],
};
function confirmHTML() {
  const [title, body, yes] = CONFIRM[ui.confirm.kind](ui.confirm);
  return `<div class="mcard center"><h2 id="mtitle">${esc(title)}</h2><p>${esc(body)}</p><div class="menu">${btn('confirm-no', 'Cancel', { cls: 'primary', hint: 'Esc', auto: true })}${btn('confirm-yes', yes)}</div></div>`;
}

function menuHTML() {
  return `<div class="mcard center"><h2 id="mtitle">Paused</h2>${Game.T() ? `<p class="goal-line">${esc(objective(Game.T()))}</p>` : ''}<div class="menu">${btn('close-modal', 'Resume', { cls: 'primary', auto: true })}${btn('goto', 'How to play', { arg: 'help' })}${btn('goto', 'Settings', { arg: 'settings' })}${btn('restart', 'Restart this trip')}${btn('goto', 'Save &amp; quit to title', { arg: 'title' })}</div></div>`;
}

// ---------- quiz scene ----------
function quizHistory(qz) {
  const names = [];
  const marks = Array.from({ length: qz.total }, (_, i) => {
    const result = qz.results[i];
    const current = i === qz.idx;
    const state = result ? (result.correct ? 'correct' : 'wrong') : current ? 'current' : 'upcoming';
    names.push(`${i + 1} ${state}${current && result ? ', current' : ''}`);
    return `<span class="${state}${current ? ' cur' : ''}" aria-hidden="true">${result ? (result.correct ? '✔' : '✘') : ''}</span>`;
  });
  return `<div class="dots" role="img" aria-label="Questions · ${names.join(' · ')}">${marks.join('')}</div>`;
}

function quizHTML() {
  const qz = G.state.quiz; const q = G.state.question; if (!qz || !q) return '';
  const title = qz.kind === 'daily' ? `Daily Challenge · ${dayWords(qz.date)}` : qz.kind === 'era' ? `Era Express · ${esc((ERA_MODES.find((m) => m.id === qz.era) || {}).label || '')}` : 'Quick 10';
  const tint = qz.kind === 'era' ? qz.era : 'any';
  const top = `<div class="quiz-top"><span class="qt-title">${title}</span><span class="qt-prog" aria-label="Question ${qz.idx + 1} of ${qz.total}">${qz.idx + 1} / ${qz.total}</span><span class="qt-score">${pts(qz.score)} pts${qz.streak > 1 ? ` · streak ${qz.streak}` : ''}</span></div>`;
  const intro = `${qz.practice ? '<p class="practice">Practice (not counted)</p>' : ''}${quizHistory(qz)}${saveWarn()}`;
  return `<div class="quiz-wrap" data-era="${tint}">
    ${top}
    ${questionCardHTML(q, { intro })}
    ${q.chosen !== null ? `<div class="mfoot">${btn('quiz-next', qz.idx + 1 >= qz.total ? 'See results' : 'Next question', { cls: 'primary', hint: 'Enter', auto: true })}</div>` : `<div class="mfoot">${btn('quiz-quit', 'Quit', { cls: 'ghost small' })}</div>`}
  </div>`;
}

// A line for how a quiz went, on the postcard header of its results (S4-07).
export const quizTier = (right, total) => { const k = total ? right / total : 0; return k >= 0.9 ? 'Spa City local' : k >= 0.7 ? 'Bathhouse Row regular' : k >= 0.4 ? 'Getting to know the Row' : 'Visiting for the first time'; };
function quizEarnedHTML(qz) {
  const ids = (qz?.earned || []).filter((id) => ACH[id]);
  if (!ids.length) return '';
  const lines = ids.map((id) => {
    const a = ACH[id], unlock = achUnlocks(a);
    return `<li>${esc(`Achievement: ${a.name}. ${a.text}${unlock ? ` Unlocked ${unlock}.` : ''}`)}</li>`;
  });
  return `<div class="win-record results-earned"><h3>Trail record</h3><ul>${lines.join('')}</ul></div>`;
}
function resultsHTML() {
  const qz = G.state.quiz; if (!qz) return '';
  if (ui.reviewQuiz !== qz) { ui.reviewQuiz = qz; ui.reviewOpen = {}; }
  const right = qz.results.filter((r) => r.correct).length;
  const best = qz.kind === 'quick' ? G.save.data.best.quick : qz.kind === 'era' ? (G.save.data.best.era || {})[qz.era] : null;
  const bm = G.save.data.bestMeta; const bestMeta = bm ? (qz.kind === 'quick' ? bm.quick : bm.era && bm.era[qz.era]) : null;
  const rows = qz.results.map((r, i) => { const b = BANK.find((x) => x.id === r.id); return b ? reviewRowHTML(r, i, b, !!ui.reviewOpen[i]) : ''; }).join('');
  const title = qz.kind === 'daily' ? `Daily Challenge · ${dayWords(qz.date)}` : qz.kind === 'era' ? `Era Express · ${esc((ERA_MODES.find((m) => m.id === qz.era) || {}).label || '')}` : 'Quick 10';
  return `<div class="page-card results-card"><p class="eyebrow">${title}${qz.practice ? ' · Practice' : ''}</p>
    <div class="rc-head"><span class="pc-stamp" aria-hidden="true">${right}/${qz.total}</span><p class="pc-greet">Greetings from Hot Springs</p><p class="rc-tier">${esc(quizTier(right, qz.total))}</p></div>
    <h2>${right} of ${qz.total} right</h2>
    <p class="score">${pts(qz.score)} points (${right} of ${qz.total} right, ${timerWords(qz.timer)}) · best streak ${qz.bestStreak}${best ? ` · personal best ${bestWords(best, bestMeta)}` : ''}</p>
    ${qz.practice ? '<p class="practice">Practice (not counted): today’s Daily was already taken, so this run changes no result and no streak.</p>' : ''}
    ${qz.kind === 'daily' && !qz.practice ? `<p>Daily streak: <strong>${(G.save.data.daily && G.save.data.daily.streak) || 1}</strong></p><label for="share" class="sr-only">Share text</label><textarea id="share" readonly rows="3" data-key="share">${esc(Quiz.shareText(qz))}</textarea>${btn('copy-share', 'Copy result')}<p class="hint" id="share-note" aria-hidden="true"></p>` : ''}
    ${saveWarn()}
    <div class="row results-actions">${qz.kind === 'daily' ? '' : btn(qz.kind === 'era' ? 'era-start' : 'quick', 'Play again', { arg: qz.era || '', cls: 'primary', auto: true })}${btn('goto', 'Play Trail Game', { arg: 'setup', cls: qz.kind === 'daily' ? 'primary' : '', auto: qz.kind === 'daily' })}${shareScore(qz)}${btn('goto', 'Trail Record', { arg: 'record', cls: 'ghost' })}${btn('goto', 'Title', { arg: 'title', cls: 'ghost' })}</div>
    ${quizEarnedHTML(qz)}
    <ol class="review">${rows}</ol></div>`;
}

function eraHTML() {
  const bestEra = G.save.data.best.era || {};
  const cards = ERA_MODES.map((m, i) => { const e = ERA[m.eras[m.eras.length - 1]];
    const yrs = m.eras.length > 1 ? `before ${e.end + 1}` : `${e.start}–${e.end}`;
    return `<button class="era-card" data-era="${m.id}" data-act="era-start" data-arg="${m.id}" data-key="era${m.id}"${i === 0 ? ' data-autofocus' : ''}>
      <span class="era-name">${esc(m.label)}</span><span class="era-yrs">${yrs} · ${eraCount(m)} questions</span>${bestEra[m.id] ? `<span class="era-best">Best ${pts(bestEra[m.id])}</span>` : ''}<span class="era-sum">${esc(m.short)}</span></button>`; }).join('');
  return `<div class="page-card era-page"><h2>Era Express</h2><p>Ten questions from one chapter of Hot Springs history.</p><div class="eras">${cards}</div><div class="row">${btn('goto', 'Back', { arg: 'title', cls: 'ghost' })}</div></div>`;
}

export function winOrder(t) {
  const w = t?.players?.[t.winner]; if (!w) return [];
  return t.players.slice().sort((a, b) => (b === w) - (a === w) || stampCount(b) - stampCount(a) || b.tickets - a.tickets);
}

function winHTML() {
  const t = Game.T(); if (!t || t.winner === null) return '';
  const order = winOrder(t); const w = order[0]; if (!w) return '';
  const wShape = tokenShape(w);
  const line = winLine(t, order);
  const tw = readyArtSrc('land-tower');
  const podium = order.slice(0, 3).map((p, i) => `<li class="pod p${i + 1}"><span class="place">${['1st', '2nd', '3rd'][i]}</span>${tokenIco(p, 30)}<strong>${esc(p.name)}<span class="sr-only"> (${esc(shapeLabel(p))})</span></strong>${stampPips(p)}<small>${plural(stampCount(p), 'stamp')} · ${plural(p.tickets, 'ticket')}</small></li>`).join('');
  return `<div class="page-card win-card">${saveWarn()}${tw ? `<div class="win-art"><img data-art="land-tower" src="${tw}" alt="" aria-hidden="true"></div>` : ''}<p class="eyebrow">Summit reached · round ${t.round}</p><div class="plinth" data-shape="${wShape}" aria-hidden="true"><span class="plinth-top"></span><span class="plinth-shadow"></span><span class="plinth-slot">${tokenIco(w, 96)}</span></div><div class="win-stamps" aria-hidden="true">${DISTRICTS.filter((d) => w.stamps.includes(d.cat)).map((d, i) => `<span style="--i:${i}">${stampImg(d, true, 46)}</span>`).join('')}</div><h2>${esc(w.name)} ${w.kind === 'ai' && t.players.some((x) => x.kind === 'human') ? 'reached the Mountain Tower first!' : 'conquered the Mountain Tower!'}</h2>
    ${line ? `<p class="win-line">${esc(line)}</p>` : ''}
    <p>Three towers have stood on Hot Springs Mountain since 1877; today’s rises 216 feet.</p>
    <ol class="podium">${podium}</ol>
    <table class="standings"><thead><tr><th>Traveler</th><th>Stamps</th><th>Tickets</th><th>Right</th></tr></thead><tbody>
    ${order.map((p) => `<tr><td>${tokenIco(p, 18)} ${esc(p.name)}<span class="sr-only"> (${esc(shapeLabel(p))})</span></td><td>${stampCount(p)}</td><td>${p.tickets}</td><td>${p.correct}/${p.answered}</td></tr>`).join('')}</tbody></table>
    ${castHTML(t)}
    ${winRecordHTML()}
    <div class="row">${btn('goto', 'Title', { arg: 'title', cls: 'ghost' })}${shareScore(t)}${btn('restart', 'Play again', { cls: 'primary', auto: true })}</div></div>`;
}

// The line under the winner's name: who won, and by how much (S4-07). When a computer traveler wins, the people are told they were beaten to the summit.
const joinNames = (l) => (l.length < 3 ? l.join(' and ') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
export function winLine(t, order = winOrder(t)) {
  const w = order[0]; if (!w) return '';
  const humans = t.players.filter((p) => p.kind === 'human');
  if (w.kind === 'ai') return !humans.length ? '' : humans.length === 1 ? 'You were beaten to the summit. The mountain will wait.' : `${joinNames(humans.map((p) => p.name))} were beaten to the summit. The mountain will wait.`;
  const run = order[1];
  if (!run) return 'A quiet climb, all to yourself.';
  return stampCount(run) >= t.target ? `A close race: ${run.name} held all ${t.target} stamps too.` : `The next traveler, ${run.name}, held ${stampCount(run)} of ${t.target} stamps.`;
}

// The computer travelers' last words, in their own voices, under the podium.
function castHTML(t) {
  const f = (t.final || []).filter((x) => x.text); if (!f.length) return '';
  return `<ul class="cast" aria-label="What the other travelers say">${f.map((x) => `<li class="${x.event}"><strong>${esc(x.name)}</strong> <span>“${esc(x.text)}”</span></li>`).join('')}</ul>`;
}

// Format unlocked Title / Passport Cover rewards attached to an achievement (W6-S2-05).
function achUnlocks(a) {
  if (!a) return '';
  const parts = [];
  if (a.title) parts.push(`Title: ${a.title}`);
  if (a.cover) {
    const cv = COVERS.find((c) => c.id === a.cover);
    if (cv) parts.push(`Cover: ${cv.name}`);
  }
  return parts.join(' · ');
}
// What this trip did for the Trail record: new personal bests, new achievements, and the running totals.
function winRecordHTML() {
  const lr = G.lastRecord; const st = G.save.data.stats;
  if (!lr) return '';
  const lines = [];
  for (const b of lr.best || []) {
    if (b.kind === 'fastest') lines.push(b.prev ? `New personal best: fastest ${TARGET_NAMES[b.target]} win, ${plural(b.rounds, 'round')} (was ${b.prev}).` : `First ${TARGET_NAMES[b.target]} win on record: ${plural(b.rounds, 'round')}.`);
    if (b.kind === 'star') lines.push(`New Summit star: ${TARGET_NAMES[b.target]} against ${LEVEL_NAMES[b.level]} travelers.`);
  }
  for (const id of lr.earned || []) {
    const a = ACH[id];
    const unlock = achUnlocks(a);
    lines.push(`Achievement: ${a.name}. ${a.text}${unlock ? ` Unlocked ${unlock}.` : ''}`);
  }
  return `<div class="win-record"><h3>Trail record</h3>${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    <p>${plural(st.games, 'game')} played · ${plural(st.wins, 'win')}${st.games ? ` · ${Math.round((100 * st.wins) / st.games)}% win rate` : ''}</p>${btn('goto', 'Open the Trail record', { arg: 'record', cls: 'ghost small' })}</div>`;
}

// ---------- Trail record screen ----------
const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '—');
// The last 28 days of Daily Challenges (S3-13): a day played shows its date and how many were right; the bar under it is the share right.
function dailyCalendarHTML(dh) {
  if (!dh.calendar.length) return '';
  const cells = dh.calendar.map((c, i) => {
    const day = +c.date.slice(8), today = i === dh.calendar.length - 1;
    const status = c.started ? (today ? 'started, no result, practice only' : 'started, no result') : 'not played';
    const label = c.total ? `${dayWords(c.date)}: ${c.right} of ${c.total} right` : `${dayWords(c.date)}${today ? ' (today)' : ''}: ${status}`;
    return `<li class="${c.total ? 'on' : c.started ? 'started' : ''}${today ? ' today' : ''}" role="img" aria-label="${label}"><b>${day}</b>${c.total ? `<span>${c.right}</span><i style="width:${Math.round((100 * c.right) / c.total)}%"></i>` : c.started ? '<span>—</span>' : ''}</li>`;
  }).join('');
  return `<h3>Daily Challenge, last 28 days</h3>
    ${G.save.dailyRecovered ? '<p class="hint" role="status">Some saved Daily entries were invalid. Only usable dates and results count here.</p>' : ''}
    <ol class="daily-cal" aria-label="Daily Challenges, oldest first, today last">${cells}</ol>
    <p class="hint">A day played shows how many of its questions were right.${dh.calendar.some(c => c.started) ? ' A dash means you started without a result (practice only).' : ''}</p>`;
}
function recordHTML() {
  const d = G.save.data; const st = d.stats; const dr = d.daily || {};
  const today = G.today();
  ui.recordDate = today;
  const dh = dailyHistory(dr, today, G.save.dailyUsed);
  const earned = ACHIEVEMENTS.filter((a) => d.ach[a.id]);
  const tiles = [['Games', st.games], ['Wins', st.wins], ['Win rate', pct(st.wins, st.games)], ['Longest streak', st.bestStreak], ['Stamps earned', st.stamps], ['Summits reached', st.summits]]
    .map(([k, v]) => `<li><strong>${v}</strong><span>${k}</span></li>`).join('');
  const levels = LEVELS.map((l) => `<tr><th scope="row">${LEVEL_NAMES[l]}</th><td>${st.byLevel[l][0]}</td><td>${st.byLevel[l][1] - st.byLevel[l][0]}</td><td>${pct(st.byLevel[l][0], st.byLevel[l][1])}</td></tr>`).join('');
  const fastest = TARGET_SIZES.map((n) => `<li><span>${TARGET_NAMES[n]} <small>${n} stamps</small></span><strong>${st.fastest[n] ? plural(st.fastest[n], 'round') : '—'}</strong></li>`).join('');
  const star = (n, l) => (st.stars[n + ':' + l] ? `<span class="star on" role="img" aria-label="${TARGET_NAMES[n]} against ${LEVEL_NAMES[l]}: earned">★</span>` : `<span class="star" role="img" aria-label="${TARGET_NAMES[n]} against ${LEVEL_NAMES[l]}: not yet">☆</span>`);
  const stars = TARGET_SIZES.map((n) => `<tr><th scope="row">${TARGET_NAMES[n]}</th>${LEVELS.map((l) => `<td>${star(n, l)}</td>`).join('')}</tr>`).join('');
  const scope = [['all', 'All modes'], ['trail', 'Trail only']].map(([id, label]) => {
    const on = id === (ui.allModes ? 'all' : 'trail');
    return `<button class="btn ${on ? 'primary' : 'ghost'}" data-act="accuracy" data-key="accuracy-${id}" data-arg="${id}" aria-pressed="${on}">${label}</button>`;
  }).join('');
  const quizCats = G.save.quizCats ? G.save.quizCats() : (d.quizCat || {});
  const cats = CATS.map((c) => {
    const trip = st.cat[c.id] || [0, 0], quiz = ui.allModes && quizCats[c.id] || [0, 0];
    const a = [trip[0] + quiz[0], trip[1] + quiz[1]];
    return `<li><span class="cat-n">${ico(c.icon, c.color, c.ink, 22)} ${esc(c.id)}</span><span class="cat-bar" aria-hidden="true"><i style="width:${a[1] ? Math.round((100 * a[0]) / a[1]) : 0}%;background:${c.color}"></i></span><span class="cat-v">${a[1] ? `${pct(a[0], a[1])} <small>${a[0]}/${a[1]}</small>` : '<small>no answers yet</small>'}</span></li>`; }).join('');
  // The passport journal: one page per district, opened by the first stamp won there (S3-20).
  const jr = d.journal || {};
  const opened = DISTRICTS.filter((x) => jr[x.key]).length;
  const ceremony = ui.journalCeremony && opened === DISTRICTS.length; // the eighth page opened in this visit: the journal marks it once (C4-04)
  const jfacts = ui.journalFacts;
  const pages = DISTRICTS.map((x, i) => {
    const got = !!jr[x.key]; const key = 'land-' + x.key; const src = got ? readyArtSrc(key) : null;
    return got
      ? `<li class="jpage got${jfacts[x.key] ? ' open' : ''}"${ceremony ? ` style="--i:${i}"` : ''}>${src ? `<img data-art="${key}" src="${src}" alt="" aria-hidden="true">` : ''}<span><strong>${esc(x.name)}</strong><small>${esc(x.stamp)} stamp · ${jr[x.key] === JOURNAL_BEFORE ? 'won before the journal was kept' : 'won ' + esc(jr[x.key])}</small><em>${esc(x.blurb)}</em>${factsHTML(x)}</span></li>`
      : `<li class="jpage lock"><span><strong>${esc(x.name)}</strong><small>Win the ${esc(x.stamp)} stamp to open this page.</small></span></li>`;
  }).join('');
  const eraBest = Object.values(d.best.era || {}).filter((v) => v > 0).length;
  const ach = ACHIEVEMENTS.map((a) => `<li class="${d.ach[a.id] ? 'got' : 'lock'}"><span class="ach-mark" aria-hidden="true">${d.ach[a.id] ? '✔' : '·'}</span><span><strong>${esc(a.name)}</strong><small>${esc(a.text)}${d.ach[a.id] ? ' · earned ' + esc(d.ach[a.id]) : ' · not yet'}</small></span></li>`).join('');
  const wear = (kind, id, label, ok, cond, on) => (ok
    ? `<button class="btn ghost small${on ? ' worn' : ''}" aria-pressed="${on}" data-act="wear" data-arg="${kind}:${id}" data-key="wear-${kind}-${id || 'none'}">${esc(label)}</button>`
    : `<span class="locked-item"><strong>${esc(label)}</strong><small>Locked: ${esc(cond)}</small></span>`);
  const titles = wear('title', '', 'No title', true, '', !d.profile.title) + TITLES.map((x) => wear('title', x.id, x.name, !!d.ach[x.need], ACH[x.need].text, d.profile.title === x.id)).join('');
  const covers = COVERS.map((c) => `<span class="cover-opt"><i class="cover-sw" style="background:linear-gradient(180deg,${c.from},${c.to})" aria-hidden="true"></i>${wear('cover', c.id, c.name, coverUnlocked(d, c), c.need ? ACH[c.need].text : '', coverOf(d).id === c.id)}</span>`).join('');
  const backTo = ui.recordBack === 'win' && G.state.trail?.winner != null ? 'win' : ui.recordBack === 'results' && G.state.quiz?.done ? 'results' : 'title';
  const boardAction = highScores();
  const jump = (id, label) => `<button type="button" class="btn ghost small" data-act="record-jump" data-arg="${id}" data-key="jump-${id}">${label}</button>`;
  return `<div class="page-card record-card"><p class="eyebrow">${d.profile.title ? esc(titleName(d.profile.title)) : 'Valley of Vapors'}</p><h2>Trail record</h2>${saveWarn()}
    <p class="hint">Kept in this browser. Trail statistics count trips with a human traveler.</p>
    <nav class="rec-jump" aria-label="Jump to section">${jump('rec-accuracy', 'Accuracy')}${jump('rec-journal', `Journal (${opened}/${DISTRICTS.length})`)}${jump('rec-ach', `Achievements (${earned.length}/${ACHIEVEMENTS.length})`)}${jump('rec-titles', 'Titles')}${jump('rec-covers', 'Covers')}</nav>
    ${boardAction ? `<div class="record-scores">${boardAction}</div>` : ''}
    <ul class="rec-tiles">${tiles}</ul>
    <h3>Against the computer</h3><table class="rec-table"><thead><tr><th scope="col">Level</th><th scope="col">Won</th><th scope="col">Lost</th><th scope="col">Win rate</th></tr></thead><tbody>${levels}</tbody></table>
    <h3>Fastest wins</h3><ul class="rec-list">${fastest}</ul>
    <h3>Summit stars</h3><table class="rec-table stars"><thead><tr><th scope="col">Trip</th>${LEVELS.map((l) => `<th scope="col">vs ${LEVEL_NAMES[l]}</th>`).join('')}</tr></thead><tbody>${stars}</tbody></table>
    <h3 id="rec-accuracy" tabindex="-1">Accuracy by category</h3>
    <div class="rec-scope" role="group" aria-label="Accuracy by category">${scope}</div>
    ${ui.allModes ? '<p class="hint">Includes completed quizzes since tracking began. Practice is excluded.</p>' : ''}
    <ul class="rec-cats">${cats}</ul>
    <h3>Other modes</h3><ul class="rec-list"><li><span>Best Quick 10</span><strong>${d.best.quick ? pts(d.best.quick) : '—'}</strong></li><li><span>Era Express chapters scored</span><strong>${eraBest} of ${ERA_MODES.length}</strong></li><li><span>Daily Challenge streak</span><strong>${liveStreak(dr, today)}</strong></li><li><span>Best Daily streak</span><strong>${dh.best}</strong></li><li><span>Daily Challenges played</span><strong>${dh.played}</strong></li><li><span>Daily answers right</span><strong>${dh.total ? `${pct(dh.right, dh.total)} <small>${dh.right}/${dh.total}</small>` : '—'}</strong></li></ul>
    ${dailyCalendarHTML(dh)}
    <h3 id="rec-journal" tabindex="-1">Passport journal <small>${opened} of ${DISTRICTS.length} pages</small></h3>${opened === DISTRICTS.length ? `<p class="journal-done${ceremony ? ' ceremony' : ''}" role="status">All eight pages are open. Your passport journal is complete.</p>` : ''}<ul class="journal${ceremony ? ' ceremony' : ''}">${pages}</ul>
    <h3 id="rec-ach" tabindex="-1">Achievements <small>${earned.length} of ${ACHIEVEMENTS.length}</small></h3><ul class="ach-list">${ach}</ul>
    <h3 id="rec-titles" tabindex="-1">Titles</h3><div class="wear-row" role="group" aria-label="Title">${titles}</div>
    <h3 id="rec-covers" tabindex="-1">Passport covers</h3><div class="wear-row" role="group" aria-label="Passport cover">${covers}</div>
    <div class="row">${btn('goto', 'Back', { arg: backTo, cls: 'primary', auto: true })}</div></div>`;
}

// ---------- achievement & priority toasts ----------
// A short banner in a reserved top rail that never takes focus or blocks a tap.
// Urgent notices (Android Back guard, storage warnings) take immediate priority;
// departure retires on Roll or any sheet/scene change; achievements defer on
// protected surfaces (Passport, Warp, Choose, Summit, Record/Journal, Quiz, menus)
// and play one synchronized sound + live announcement on first display.
let toastQueue = [], toastBusy = false, toastExiting = false, toastTimer = 0, toastDelayTimer = 0, toastNow = null, toastShownAt = 0;
const ACH_SEEN_RETIRE_MS = 1200;

function docHidden() {
  return typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden');
}
function pageHidden() {
  return !!(ui.pageHidden || docHidden());
}
function toastTurnEpoch(st = G.state) {
  const t = st?.trail;
  if (!t) return null;
  return { trip: t, round: t.round | 0, turn: t.turn | 0, rollSeq: t.rollSeq | 0 };
}
function sameTurnEpoch(a, b) {
  return !!(a && b && a.trip === b.trip && a.round === b.round && a.turn === b.turn && a.rollSeq === b.rollSeq);
}
function isWrongFeedback(st = G.state) {
  return st?.scene === 'game' && st.trail?.phase === 'feedback' && st.question?.correct === false;
}
function isGameplayInterrupt(st = G.state) {
  const sc = st?.scene, ph = st?.trail?.phase;
  if (sc !== 'game') return false;
  if (['summit', 'warp', 'pass', 'choose', 'order', 'orderResult', 'wager', 'jury', 'vent', 'question', 'moving', 'over'].includes(ph)) return true;
  return isWrongFeedback(st);
}
function toastProtected() {
  if (pageHidden() || G.paused) return true;
  return toastOverlayBlocked();
}
function toastOverlayBlocked() {
  const st = G.state, sc = st.scene, ph = st.trail?.phase;
  if (docHidden() || ui.blocked) return true;
  if (ui.crash || ui.saveConflict || ui.confirm || ui.menuOpen) return true;
  if (ui.modal === 'passport' || ui.modal === 'trolley' || ui.modal === 'routes') return true;
  if (sc === 'quiz' || sc === 'record' || sc === 'settings' || sc === 'help') return true;
  if (sc === 'game' && ['summit', 'warp', 'pass', 'choose', 'order', 'orderResult', 'wager', 'jury', 'vent', 'question'].includes(ph)) return true;
  if (isWrongFeedback(st)) return true;
  return false;
}
function pruneStaleAchievements() {
  if (!toastQueue.length) return;
  const st = G.state, t = st?.trail, ep = toastTurnEpoch(st);
  const wrongFb = isWrongFeedback(st);
  const gameplayInt = isGameplayInterrupt(st);
  toastQueue = toastQueue.filter((item) => {
    if (item.kind !== 'achievement' || item.finish) return true;
    if (item.originTrip && t && item.originTrip !== t) return false;
    if (item.announced) {
      if ((item.seenMs || 0) >= ACH_SEEN_RETIRE_MS) return false;
      if (gameplayInt) return false;
      if (item.suspendEpoch && (!ep || !sameTurnEpoch(item.suspendEpoch, ep))) return false;
      return true;
    }
    if (item.originTrip && ep) {
      if (wrongFb && (ep.rollSeq !== item.originRollSeq || st.question?.purpose === 'summit')) return false;
      if (item.originRollSeq != null && ep.rollSeq > item.originRollSeq) return false;
      if (item.originRound != null && ep.round > item.originRound + 1) return false;
    }
    return true;
  });
}
function departureAllowed() {
  return !pageHidden() && !G.paused && G.state.scene === 'game' && G.state.trail?.phase === 'roll' && !ui.modal && !ui.menuOpen && !blockingSheet();
}
function setToastSpace(px) {
  if (typeof document === 'undefined' || !document.body) return;
  const v = px > 0 ? `${Math.ceil(px)}px` : '0px';
  if (document.body.style.getPropertyValue('--toast-h') !== v) document.body.style.setProperty('--toast-h', v);
}
export function syncToastHeight() {
  const el = $('#toast');
  if (G.state?.scene === 'game' || !el || (!el.classList.contains('on') && !toastExiting) || !el.firstElementChild) { setToastSpace(0); return; }
  const h = el.getBoundingClientRect().height;
  setToastSpace(h > 0 ? h + 8 : 0);
}
function clearToastEl() {
  const el = $('#toast');
  if (el) { el.classList.remove('on'); el.removeAttribute('data-kind'); el.replaceChildren(); }
  setToastSpace(0);
}
function scheduleToastHide(el, ms) {
  clearTimeout(toastTimer); toastTimer = 0;
  toastTimer = setTimeout(() => {
    toastExiting = true;
    el.classList.remove('on');
    const finish = () => {
      toastBusy = false; toastExiting = false; toastNow = null;
      if (!toastQueue.length) { el.removeAttribute('data-kind'); el.replaceChildren(); setToastSpace(0); }
      nextToast();
      if (!toastBusy) setToastSpace(0);
    };
    if (G.view?.reduced) { finish(); return; }
    toastTimer = setTimeout(finish, 350);
  }, ms);
}
export function toastAchievements(ids, { delayMs = 0, finish = false } = {}) {
  const ep = toastTurnEpoch();
  const list = ids
    .map((id) => (ACH[id] ? { id, ...ACH[id] } : null))
    .filter((a) => a && toastNow?.id !== a.id && !toastQueue.some((q) => q.id === a.id))
    .map((a) => {
      const unlock = achUnlocks(a);
      return {
        kind: 'achievement', id: a.id, k: 'Achievement', name: a.name,
        text: unlock ? `${unlock} · ${a.text}` : a.text, unlock, desc: a.text,
        ms: 4200, announced: false, seenMs: 0, delayLeft: Math.max(0, delayMs), readyAt: 0,
        finish: !!finish,
        originTrip: ep?.trip || null,
        originRollSeq: ep ? ep.rollSeq : null,
        originRound: ep ? ep.round : null,
        suspendEpoch: null,
      };
    });
  if (!list.length) return;
  toastQueue.push(...list);
  nextToast();
}
export function clearFinishToasts() {
  const had = toastQueue.some((item) => item.finish);
  if (had) {
    toastQueue = toastQueue.filter((item) => !item.finish);
    if (toastDelayTimer) { clearTimeout(toastDelayTimer); toastDelayTimer = 0; }
  }
  if (toastNow?.finish) {
    clearTimeout(toastTimer); toastTimer = 0;
    clearToastEl();
    toastBusy = false; toastExiting = false; toastNow = null;
  }
  if (had || !toastBusy) nextToast();
}
function nextToast() {
  pruneStaleAchievements();
  const el = $('#toast'); if (!el || toastBusy || !toastQueue.length) return;
  clearTimeout(toastDelayTimer); toastDelayTimer = 0;
  let idx = toastQueue.findIndex((item) => item.kind === 'notice');
  if (idx < 0) {
    if (toastProtected()) return;
    idx = 0;
    const now = performance.now();
    if (toastQueue[idx].delayLeft > 0) {
      toastQueue[idx].readyAt = now + toastQueue[idx].delayLeft;
      toastQueue[idx].delayLeft = 0;
    }
    const wait = (toastQueue[idx].readyAt || 0) - now;
    if (wait > 10) {
      toastDelayTimer = setTimeout(() => { toastDelayTimer = 0; nextToast(); }, wait);
      return;
    }
  }
  const [a] = toastQueue.splice(idx, 1);
  if (a.kind === 'departure' && !departureAllowed()) { nextToast(); return; }
  toastBusy = true; toastExiting = false; toastNow = a; toastShownAt = performance.now();
  el.dataset.kind = a.kind || 'notice';
  const body = a.unlock && a.desc
    ? `<span class="toast-body"><span class="toast-unlock">${esc(a.unlock)}</span><span class="toast-desc"> · ${esc(a.desc)}</span></span>`
    : a.text ? `<span class="toast-body">${esc(a.text)}</span>` : '';
  el.innerHTML = `<div class="toast-i">${a.k ? `<span class="toast-k">${esc(a.k)}</span>` : ''}<strong>${esc(a.name)}</strong>${body}</div>`;
  el.classList.add('on');
  syncToastHeight();
  if (a.kind === 'achievement' && !a.announced) {
    a.announced = true;
    sfx('achieve');
    announce(`Achievement earned: ${a.name}.${a.unlock ? ` Unlocked ${a.unlock}.` : ''}`);
  }
  if (a.kind === 'notice' && pageHidden()) {
    a.paused = true;
    return;
  }
  scheduleToastHide(el, a.ms || 4200);
}
// A one-line notice (the Android Back guard's "Go back again to leave…", save warning) goes up at once;
// an interrupted achievement resumes on the same turn only if briefly glimpsed (< 1200 ms) without repeating its sound or announcement.
export function notice(text, ms = 3200) {
  clearTimeout(toastTimer); toastTimer = 0;
  clearTimeout(toastDelayTimer); toastDelayTimer = 0;
  if (toastNow && toastNow.kind === 'achievement' && !toastExiting) {
    const elapsed = toastNow.paused ? 0 : Math.max(0, performance.now() - toastShownAt);
    const seenMs = (toastNow.seenMs || 0) + elapsed;
    const rem = (toastNow.ms || 4200) - elapsed;
    if (toastNow.finish || (seenMs < ACH_SEEN_RETIRE_MS && rem > 400 && !isGameplayInterrupt())) {
      toastQueue.unshift({ ...toastNow, seenMs, ms: Math.max(1200, rem), paused: false, delayLeft: 0, readyAt: 0, suspendEpoch: toastTurnEpoch() });
    }
  } else if (toastNow && toastNow.kind === 'departure' && !toastExiting && departureAllowed()) {
    toastQueue.unshift(toastNow);
  }
  toastBusy = false; toastExiting = false; toastNow = null;
  toastQueue.unshift({ kind: 'notice', k: '', name: text, text: '', ms, notice: true });
  announce(text);
  nextToast();
}
// The departure card (S4-07): a short banner as a new trip begins. It takes no focus and no taps, and retires on Roll or any sheet/scene change.
export const DEPARTURE_MS = 2600;
function retireDeparture() {
  if (toastQueue.length) toastQueue = toastQueue.filter((item) => item.kind !== 'departure' && item.k !== 'Departure');
  if (toastNow?.kind !== 'departure' && toastNow?.k !== 'Departure') return;
  clearTimeout(toastTimer); toastTimer = 0;
  clearToastEl();
  toastBusy = false; toastExiting = false; toastNow = null;
  nextToast();
}
export function syncToast() {
  if (!departureAllowed()) retireDeparture();
  pruneStaleAchievements();
  if (toastNow && toastNow.kind === 'achievement' && !toastNow.finish && toastNow.originTrip && G.state?.trail && toastNow.originTrip !== G.state.trail) {
    clearTimeout(toastTimer); toastTimer = 0;
    clearToastEl();
    toastBusy = false; toastExiting = false; toastNow = null;
  }
  if (toastProtected()) {
    if (toastDelayTimer) { clearTimeout(toastDelayTimer); toastDelayTimer = 0; }
    const now = performance.now();
    for (const item of toastQueue) {
      if (item.readyAt > 0) {
        item.delayLeft = Math.max(0, item.readyAt - now);
        item.readyAt = 0;
      }
    }
    if (toastBusy && toastExiting) {
      clearTimeout(toastTimer); toastTimer = 0;
      clearToastEl();
      toastBusy = false; toastExiting = false; toastNow = null;
    } else if (toastNow && toastNow.kind === 'achievement') {
      if (toastOverlayBlocked()) {
        clearTimeout(toastTimer); toastTimer = 0;
        const elapsed = toastNow.paused ? 0 : Math.max(0, now - toastShownAt);
        const seenMs = (toastNow.seenMs || 0) + elapsed;
        const rem = (toastNow.ms || 4200) - elapsed;
        const canResume = toastNow.finish || (seenMs < ACH_SEEN_RETIRE_MS && rem > 400 && !isGameplayInterrupt());
        if (canResume && rem > 400) {
          toastQueue.unshift({ ...toastNow, seenMs, ms: Math.max(1200, rem), paused: false, delayLeft: 0, readyAt: 0, suspendEpoch: toastTurnEpoch() });
        }
        clearToastEl();
        toastBusy = false; toastNow = null;
        nextToast();
      } else if (!toastNow.paused) {
        clearTimeout(toastTimer); toastTimer = 0;
        const elapsed = Math.max(0, now - toastShownAt);
        toastNow.seenMs = (toastNow.seenMs || 0) + elapsed;
        toastNow.ms = Math.max(1200, (toastNow.ms || 4200) - elapsed);
        toastNow.paused = true;
      }
    } else if (toastNow && toastNow.kind === 'notice' && pageHidden() && !toastNow.paused) {
      clearTimeout(toastTimer); toastTimer = 0;
      toastNow.ms = Math.max(800, (toastNow.ms || 3200) - (now - toastShownAt));
      toastNow.paused = true;
    } else if (toastBusy) {
      syncToastHeight();
    }
    return;
  }
  if (toastBusy && toastNow?.paused) {
    const el = $('#toast');
    toastNow.paused = false;
    toastShownAt = performance.now();
    if (el) scheduleToastHide(el, toastNow.ms || 3200);
  }
  if (!toastBusy && toastQueue.length) nextToast();
  else if (toastBusy) syncToastHeight();
}
export function departure(t) {
  if (!t || !departureAllowed()) return;
  toastQueue = toastQueue.filter((item) => item.kind !== 'departure' && item.k !== 'Departure');
  if (toastNow && toastNow.kind !== 'notice') {
    clearTimeout(toastTimer); toastTimer = 0;
    toastBusy = false; toastExiting = false; toastNow = null;
  }
  toastQueue.unshift({ kind: 'departure', k: 'Departure', name: 'All aboard at Arlington Lawn', text: `Collect ${t.target} stamps, then climb the Mountain Tower.`, ms: DEPARTURE_MS });
  nextToast();
}

// ---------- first-run tips (S2-01) ----------
// A newcomer's first Trail Game turn gets four short tips, one at a time, each where it matters: the goal at the roll, how to move at the
// choice, how to answer at the first question, what tickets are for at the next roll. A tip ends when the player does the thing it names,
// by "Got it", or after COACH_WAIT_MS; "Skip tips" ends them all. seenCoach (a saved setting) is false only for a brand-new profile.
const COACH_WAIT_MS = 20000;
const tapWord = () => (ui.input === 'touch' ? 'Tap' : 'Click');
const COACH = [
  { id: 'goal', at: 'panel', due: (ph) => ph === 'roll', text: (t) => `Goal: win ${t.target} stamps at gold-ring landmarks, then climb the Tower.` },
  { id: 'move', at: 'panel', due: (ph) => ph === 'choose', text: () => (ui.input === 'keys' ? 'Press a number, or use arrows and Enter, to move there.' : `${tapWord()} a lit space on the map, or a numbered button.`) },
  { id: 'answer', at: 'modal', due: (ph) => ph === 'question', text: () => (ui.input === 'keys' ? 'Press A to D to answer. Landmark answers also pay stamps.' : `${tapWord()} an answer. Landmark answers also pay stamps.`) },
  { id: 'tickets', at: 'panel', due: (ph) => ph === 'roll', text: () => 'Tickets buy re-rolls, 50/50 hints and trolley rides.' },
];
// Test hook: the words of every tip for an input kind ('touch', 'mouse' or 'keys').
export const coachTexts = (input = ui.input, target = 6) => { const was = ui.input; ui.input = input; try { return COACH.map((c) => c.text({ target })); } finally { ui.input = was; } };
export const objective = (t) => {
  const p = t.players[t.turn];
  if (stampCount(p) >= t.target) {
    const rem = hops(p.node, TOWER, true);
    if (p.node === TOWER) return 'At the Mountain Tower · answer the hard Summit question to win.';
    if (p.node === TRAILHEAD) return `Grand Promenade · ${plural(rem, 'movement point')} to the Mountain Tower.`;
    if (p.node === TRAIL_FORK) return `Trail fork · ${plural(rem, 'movement point')} to the Mountain Tower (Short Cut 2/space, Peak Trail 1/space).`;
    if (NODES[p.node].spur) {
      const ci = climbInfo(p.node, p.node);
      const extra = ci.onlyRetreatOn1 ? ' Roll 1 returns to Trail fork; 2+ climbs.' : rem === 1 ? ' Any roll reaches the Tower.' : '';
      return `Climb to the Mountain Tower · ${plural(rem, 'movement point')} left.${extra}`;
    }
    return `Trail open · ${plural(rem, 'movement point')} to the Mountain Tower (${plural(hops(p.node, TRAILHEAD, true), 'space')} to trailhead).`;
  }
  return `Collect ${t.target} stamps, then climb to the Mountain Tower.`;
};
// Moves the tips along with the game and returns the one to show now (or null). A tip that was shown is over once its moment has passed;
// one that never came is passed over if the next one's moment is here.
function coachInView(id) {
  if (typeof document === 'undefined') return false;
  const el = document.querySelector(`.coach[data-tip="${id}"]`);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const host = el.closest('#panel, .qcard, .sheet');
  const hr = host ? host.getBoundingClientRect() : { top: 0, bottom: innerHeight };
  const top = Math.max(0, hr.top), bot = Math.min(innerHeight, hr.bottom);
  return r.bottom > top + 8 && r.top < bot - 8;
}
function coachPaused() {
  const sc = G.state?.scene;
  return !!(pageHidden() || G.paused || sc !== 'game' || ui.menuOpen || blockingSheet());
}
const coachPop = (b) => (b & 1) + ((b >> 1) & 1) + ((b >> 2) & 1) + ((b >> 3) & 1);
function coachReset(all) {
  ui.coachCur = -1; ui.coachAt = 0; ui.coachElapsed = 0; ui.coachSeen = false;
  if (all) { ui.coachBits = 0; ui.coachStep = 0; ui.coachSaid = ''; ui.coachDone = false; }
}
function coachNow() {
  const t = G.state.trail;
  if (G.state.settings.seenCoach !== false || G.state.mode !== 'trail' || G.state.scene !== 'game' || !t || t.phase === 'over' || Game.cur().kind !== 'human') return null;
  const ph = t.phase, p = coachPaused();
  let c = ui.coachCur, b = ui.coachBits | 0;
  if (c >= 0) {
    if (b & (1 << c)) { coachReset(); c = -1; }
    else {
      if (!p && !ui.coachSeen && coachInView(COACH[c].id)) ui.coachSeen = true;
      if (COACH[c].due(ph)) {
        if (ui.coachSeen) {
          const now = Date.now();
          if (ui.coachAt) ui.coachElapsed += Math.max(0, now - ui.coachAt);
          ui.coachAt = p ? 0 : now;
          if (!p && ui.coachElapsed > COACH_WAIT_MS) { b |= 1 << c; coachReset(); c = -1; }
        }
      } else if (ui.coachSeen || c >= 2) {
        if (ui.coachSeen) b |= 1 << c;
        coachReset(); c = -1;
      } else { ui.coachAt = 0; return null; }
    }
  }
  if (c < 0) {
    if (b === 15) { ui.coachBits = b; ui.coachStep = 4; ui.coachDone = true; return null; }
    const nx = !(b & 1) ? 0 : !(b & 2) ? 1 : [2, 3].find((k) => !(b & (1 << k)) && COACH[k].due(ph));
    if (nx !== undefined && COACH[nx].due(ph)) { c = ui.coachCur = nx; ui.coachSeen = !p && coachInView(COACH[c].id); }
  }
  ui.coachBits = b; ui.coachStep = coachPop(b);
  return c >= 0 ? COACH[c] : null;
}
function coachHTML(where) {
  const c = coachNow(); if (!c || c.at !== where) return '';
  return `<div class="coach" role="note" data-tip="${c.id}"><p>${esc(c.text(G.state.trail))}</p><div class="coach-btns">${btn('coach-next', 'Got it', { cls: 'ghost small', key: 'coach-next' })}${btn('coach-skip', 'Skip tips', { cls: 'ghost small', key: 'coach-skip' })}</div></div>`;
}
// Called every frame by main.js: says a new tip once to screen readers, redraws when a tip comes or goes, and reports the end of the tips.
export function coachTick() {
  const c = coachNow();
  if (ui.coachDone) { coachReset(true); ui.finishCoach(); return; }
  const id = c ? c.id : '';
  // (not while saving has failed: that notice is read out and a tip must not replace it)
  if (id !== ui.coachSaid) { ui.coachSaid = id; if (c && G.save.ok) announce(c.text(G.state.trail)); update(); }
}
export function coachAction(kind) {
  if (kind === 'next') {
    const k = ui.coachCur >= 0 ? ui.coachCur : [0, 1, 2, 3].find((j) => !(ui.coachBits & (1 << j)));
    if (k !== undefined) ui.coachBits |= 1 << k;
    ui.coachStep = coachPop(ui.coachBits); coachReset();
  } else coachReset(true);
  update();
}
export function syncLifecycle(paused, hidden, blocked = false) {
  ui.pageHidden = !!hidden;
  ui.blocked = !!blocked;
  if (paused || hidden) {
    if (ui.coachAt) {
      ui.coachElapsed += Math.max(0, Date.now() - ui.coachAt);
      ui.coachAt = 0;
    }
  }
  syncToast();
}

// ---------- help & settings ----------
function helpHTML() {
  const legend = CATS.map((c) => { const d = DISTRICTS.find((x) => x.cat === c.id); return `<li>${ico(c.icon, c.color, c.ink, 30)}<span><strong>${esc(c.id)}</strong><small>${esc(d.name)} · stamp: ${esc(d.stamp)}</small></span></li>`; }).join('');
  const sp = [['landmark', 'landmark', 'Landmark (notched gold ring): answer correctly for the district stamp + 2 tickets'], ['start', 'star', 'Start (Arlington Lawn): starting star and trolley stop'], ['vent', 'vent', 'Steam vent: free ride between Display Spring and Creek mouth'], ['ripple', 'ripple', 'Cold spring: free ride between Bridge Street and Happy Hollow'], ['wager', 'wager', 'Post Time (Oaklawn): wager 5 tickets, or a quarter of your hoard (up to 10), on a question — right pays double on a Hard question, wrong loses it; on a Grand Tour you may stake the whole hoard'], ['warp', 'warp', 'Time Warp: put three events in order, then warp to an unstamped landmark (or to the Grand Promenade trailhead once you hold your stamp target)'], ['postcard', 'postcard', 'Postcard: a piece of history and 1 ticket'], ['jury', 'jury', `Grand Jury: miss a ${esc(Game.JURY_CAT)} question and lose a turn`], ['trolley', 'trolley', 'Trolley stop: next turn, pay 2 tickets to ride to another stop'], ['trail', 'trailhead', 'Mountain trail: opens once you hold your stamp target. Your first non-steep mountain trail step (Grand Promenade, Trail fork, or Peak Trail) triggers one Summit-prep check per climb for +1 ticket. Peak Trail costs 1 movement point per space, Short Cut costs 2 (one Hard steep-grade check per climb for a +1 uphill stride from lower Short Cut; both branches cost 5 from the Trail fork), and extra movement stops at the Mountain Tower']];
  return `<div class="page-card help-card"><h2>How to play</h2>
    <p><strong>Goal:</strong> collect your stamp target (4, 6 or 8 district stamps), climb from the Grand Promenade trailhead to the Mountain Tower, and answer the Summit question.</p>
    <ol class="rules"><li>Roll the steam gauge (1–6) and spend your movement along a path without doubling back — only the Mountain Tower absorbs extra movement. Highlighted spaces show where you can stop.</li>
    <li>Answer the question for the space. District spaces pay tickets (Easy 1, Medium 2, Hard 3). The Trail adjusts the questions to how you are doing; the trip plan can make them Relaxed or Expert instead.</li>
    <li>Spend tickets on a 50/50 from the bellhop (2), a re-roll to let the steam settle (1, then 2, 3 and 4 as you use them in a trip) or the trolley (2). Win more at Post Time. Set your wager aside before buying a hint.</li>
    <li>Two big buys: the <strong>Express ticket</strong> (6) jumps you to the nearest landmark you have no stamp for and asks its question; the <strong>Summit hint</strong> (4) is a 50/50 on the Summit question. When the first traveler reaches the stamp target, the <strong>Final Lap</strong> bell gives trailing players 3 free Express rides (including a jump to the Grand Promenade trailhead once qualified).</li>
    <li><strong>Summit stakes:</strong> atop the Mountain Tower, the weather vane picks a Hard question’s category, and you may spin the vane again once before answering. Miss and you return to the Grand Promenade trailhead, lose up to 1 ticket, and keep your stamps.</li>
    <li>After every answer you’ll see what’s true and where it comes from.</li>
    <li>When a computer traveler plays, tap the board or press any key to skip ahead. The <strong>AI speed</strong> button beside Passport and Menu (or Settings) picks Relaxed, Brisk or Fast.</li></ol>
    <h3>Solo modes &amp; Trail Record</h3><ul class="rules"><li><strong>Quick 10 &amp; Era Express:</strong> ten adaptive questions across all eras or one chapter. Scoring: 100 Easy, 150 Medium or 200 Hard base points, plus a streak bonus (+10% per consecutive right answer, up to +50%) and up to +50 speed points when the timer is on.</li><li><strong>Daily Challenge:</strong> seven date-seeded questions using the same scoring. Your first try counts toward today’s score and streak; later replays that day are practice only.</li><li><strong>Trail Record &amp; Passport Journal:</strong> tracks Trail and solo stats, a 28-day Daily calendar, category accuracy (Trail only or All modes), achievements, unlockable Titles and covers, and eight Passport journal pages opened by earning each district’s stamp.</li></ul>
    <h3>Districts and categories</h3><ul class="legend">${legend}</ul>
    <h3>Special spaces</h3><ul class="legend">${sp.map(([, i, t]) => `<li>${ico(i, '', 'currentColor', 26)}<span>${t}</span></li>`).join('')}</ul>
    <h3>Map controls</h3><p class="keys">Hover, tap, or hold any space on the board to see what it is · Drag to pan in Close-up view · Tap Whole map / Close-up (or press <kbd>Z</kbd>) to switch zoom</p>
    <h3>Keyboard</h3><p class="keys"><kbd>Space</kbd> roll · <kbd>←</kbd><kbd>→</kbd> or <kbd>1</kbd>–<kbd>9</kbd> pick a space · <kbd>Enter</kbd> confirm / continue · <kbd>A</kbd>–<kbd>D</kbd> or <kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>F</kbd> 50/50 or Summit hint · <kbd>R</kbd> re-roll · <kbd>T</kbd> trolley · <kbd>E</kbd> Express · <kbd>S</kbd> spin vane · <kbd>P</kbd> passport · <kbd>Z</kbd> zoom · <kbd>M</kbd> mute · <kbd>Esc</kbd> menu</p>
    <h3>Gamepad</h3><p class="keys">D-pad picks a space or moves between controls · Up and down move past player type and volume, left and right change them · A confirms, continues and rolls · the face buttons answer A to D · X re-roll · shoulder buttons 50/50 · Select passport · B or Start menu</p>
    <h3>About the facts</h3><p>Questions come from a sourced research corpus and were audited against their sources. “Local claim” marks how a place bills itself. Real Hot Springs places appear as setting only; no business, park or school endorses or is affiliated with this game. Characters are fictional.</p>
    <h3>About the map</h3><p>The board is a model of the real valley, seen from the west: Bathhouse Row’s eight bathhouses stand in their true north-to-south order (Superior, Hale, Maurice, Fordyce, Quapaw, Ozark, Buckstaff, Lamar), with Hot Springs Mountain and its tower behind. Downtown is magnified and Central Avenue is drawn wider so both sidewalks can carry spaces; directions from the Row are true. Oaklawn and the three lakes are moved closer and ringed with a dashed line, and their plates give the real distance. The paintings on question cards are illustrations, not photographs.</p>
    <p class="hint">Terrain: USGS 3DEP. Streets: US Census TIGER. Lakes and creeks: USGS National Hydrography Dataset (all public domain). Building footprints and trails: © OpenStreetMap contributors (ODbL).</p>
    <p class="hint" id="art-credit">Art: painted with AI image tools for this game.</p>
    <p class="hint" id="font-credit">Type: Old Standard TT for the title and headings, Rye and Kalam on the map, all under the SIL Open Font License.</p>
    <div class="row">${btn('back', 'Back', { cls: 'primary', auto: true })}</div></div>`;
}

// The Vibration switch shows only where there is a motor to switch: a touch screen in a browser that can vibrate (shared canVibrate in util.js).
function settingsHTML() {
  const s = G.state.settings;
  const SEG_LABEL = { sound: 'Sound', effects: 'Sound effects', music: 'Music', ambience: 'Ambience', softSteam: 'Steam sound', haptics: 'Vibration', timer: 'Answer timer', motion: 'Motion', textScale: 'Text size', theme: 'Theme', passScreen: 'Hot-seat pass screen', aiSpeed: 'AI speed' };
  const seg = (key, opts) => `<div class="seg" role="radiogroup" aria-label="${SEG_LABEL[key] || key}">${opts.map(([v, l], i) => `<button class="seg-b${String(s[key]) === String(v) ? ' on' : ''}" role="radio" aria-checked="${String(s[key]) === String(v)}" tabindex="${stop(String(s[key]) === String(v), i, opts.some(([w]) => String(s[key]) === String(w)))}" data-act="set" data-arg="${key}=${v}" data-key="set-${key}-${v}">${l}</button>`).join('')}</div>`;
  const under = G.hooks.under ? G.hooks.under() : G.state.scene;
  const activeQuiz = under === 'quiz' && G.state.mode && G.state.mode !== 'trail' && G.state.quiz && !G.state.quiz.done ? G.state.quiz : null;
  const activeTrail = under === 'game' && G.state.mode === 'trail' && G.state.trail && G.state.trail.phase !== 'over' ? G.state.trail : null;
  const timerNote = activeQuiz
    ? (s.timer !== activeQuiz.timer
      ? `This quiz keeps its starting ${timerWords(activeQuiz.timer)}. Your new choice (${timerWords(s.timer)}) applies to the next quiz.`
      : `This quiz stays on ${timerWords(activeQuiz.timer)}; changes apply to the next quiz.`)
    : activeTrail
      ? 'In Trail Game, timer changes apply to future questions (marking the trip as mixed). Quizzes keep their starting timer until the next quiz.'
      : 'Quizzes keep their starting timer; changes apply to the next quiz. In Trail Game, changes apply to future questions.';
  return `<div class="page-card settings-card"><h2>Settings</h2>${saveWarn()}
    <h3>Sound</h3>${seg('sound', [[true, 'On'], [false, 'Off']])}
    <label class="slider">Volume <input type="range" min="0" max="100" value="${Math.round(s.volume * 100)}" data-key="volume" data-setting="volume" aria-label="Volume"></label>
    <h3>Sound effects</h3>${seg('effects', [[true, 'On'], [false, 'Off']])}
    <h3>Music</h3>${seg('music', [[true, 'On'], [false, 'Off']])}
    <h3>Ambience</h3>${seg('ambience', [[true, 'On'], [false, 'Off']])}
    <h3>Steam sound</h3>${seg('softSteam', [[false, 'Classic'], [true, 'Softer']])}
    ${canVibrate() ? `<h3>Vibration</h3>${seg('haptics', [[true, 'On'], [false, 'Off']])}` : ''}
    <h3>Answer timer</h3>${seg('timer', [[0, 'Off'], [30, '30 s'], [20, '20 s'], [10, '10 s']])}<p class="hint" id="timer-note">${timerNote}</p>
    <h3>Motion</h3>${seg('motion', [['auto', 'System'], ['full', 'Full'], ['reduced', 'Reduced']])}
    <h3>Text size</h3>${seg('textScale', [[1, '100%'], [1.15, '115%'], [1.3, '130%']])}
    <h3>Theme</h3>${seg('theme', [['auto', 'System'], ['light', 'Day'], ['dark', 'Night'], ['dusk', 'Day to dusk']])}
    <h3>Hot-seat pass screen</h3>${seg('passScreen', [[true, 'On'], [false, 'Off']])}
    <h3>AI speed</h3>${seg('aiSpeed', [['normal', 'Relaxed'], ['brisk', 'Brisk'], ['fast', 'Fast']])}
    <h3>First-run tips</h3><p class="hint">${s.seenCoach === false ? 'Tips will show on your next Trail Game turn.' : 'Short hints for your first Trail Game turn.'}</p>${btn('coach-replay', 'Show tips again', { cls: 'ghost small' })}
    <div class="row">${btn('back', 'Done', { cls: 'primary' })}</div></div>`;
}

export function updateTimerBar() {
  const q = G.state.question;
  const root = G.state.scene === 'quiz' ? $('#scene-quiz') : $('#modal');
  const bar = !root.hidden && root.querySelector('.qcard .timer .bar');
  if (bar && q && q.timeMax) {
    const left = Math.ceil(Math.max(0, q.timeLeft)), label = `Time left: ${left} seconds`, timer = bar.closest('.timer'), num = timer.querySelector('.tnum');
    if (timer.getAttribute('aria-label') !== label) timer.setAttribute('aria-label', label);
    if (num) { const words = left + ' s'; if (num.textContent !== words) num.textContent = words; num.classList.toggle('low', q.timeLeft < 5); } // the number is there for the eyes: the timer's own label is what a screen reader says
    bar.style.width = (100 * Math.max(0, q.timeLeft) / q.timeMax).toFixed(1) + '%'; bar.classList.toggle('low', q.timeLeft < 5); }
}
