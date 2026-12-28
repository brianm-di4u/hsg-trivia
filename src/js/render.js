// Board renderer. The base layer is the painted map of the valley (assets/board-day|night: Blender passes from
// USGS, Census, NHD and OSM data, painted by tools/map/illustrate.mjs, with the real landmarks painted from
// photographs). Spaces and plates are drawn crisply on top into a cache once per size/theme; each frame adds
// highlights, steam, tokens and effects. A camera fits the board or follows the active token. Without the art
// (?art=0, or a failed load) the same layers sit on a plain parchment board, so the game is never blank.
import { THEMES, TOKEN_SHAPES, TOKEN_COLORS, drawIcon, drawLandmarkRim, roundRect, SPECIAL_ICON, drawToken as drawVectorToken } from './art.js';
import { NODES, ADJ, TOWER, TRAILHEAD, SPUR_ENTRY, VENT_PAIRS, THERMAL_VENTS, COLD_SPRING_PAIR, isColdSpring, START, LANDMARK, BOARD_W, BOARD_H, BOARD_SQUASH, GEO_META, DISTRICT, distinctStamps, stampCount } from './board.js';
import { CAT } from './data.js';
import { easeInOut, lerp, makeRng } from './util.js';
import * as Assets from './assets.js';

const BW = BOARD_W, BH = BOARD_H;
const GEO = GEO_META || { nodes: [], edges: [], labels: [], steam: [] };
const SQ = BOARD_SQUASH;
// Token sprites (tools/map/tokens.py, art-src/tokens/tokens.json): 208×240, foot at (104, 169.5), 66.67 px per token-base radius.
export const TOK = { w: 208, h: 240, fx: 104, fy: 169.5, unit: 66.67, r: 20 };

export const view = {
  canvas: null, ctx: null, w: 0, h: 0, dpr: 1, theme: 'light', T: THEMES.light, fontsReady: false,
  cache: null, cacheKey: '', cacheBase: '', cacheBuilds: 0, resizedAt: -1e9, settleMs: 150, settleTimer: 0, cam: { x: BW / 2, y: BH / 2, z: 1 }, camTarget: { x: BW / 2, y: BH / 2, z: 1 },
  duskOn: false, duskA: 0, duskStep: 0, duskGliding: false, mode: 'fit', backdrop: true, reduced: false, tok: {}, anims: [], particles: [], fx: { slump: 0, chill: 0 }, drag: null, manual: false, time: 0,
  edge: 0, gl: 0, gr: 0, lost: false, recoveries: 0, onRestore: null, travelOffer: null, rev: 0, paintedRev: 0, dirty: true,
};
export function markDirty() { view.rev = (view.rev | 0) + 1; view.dirty = true; }

// Edge polylines by node pair, for path previews that follow the baked route.
const EDGE_PTS = new Map();
for (const e of GEO.edges || []) { EDGE_PTS.set(e.a + ',' + e.b, e.pts); EDGE_PTS.set(e.b + ',' + e.a, e.pts.slice().reverse()); }
const edgePts = (a, b) => EDGE_PTS.get(a + ',' + b) || [[NODES[a].x, NODES[a].y], [NODES[b].x, NODES[b].y]];

export function initView(canvas) {
  view.canvas = canvas; view.ctx = canvas.getContext('2d', { alpha: false });
  const ro = new ResizeObserver(() => { view.resizedAt = performance.now(); resize(); }); ro.observe(canvas.parentElement);
  // Zoom's label changes width with the view, the font and the text size.
  const tools = new ResizeObserver(measureZoom);
  tools.observe(document.querySelector('#btn-zoom'));
  Assets.onLoad((name) => {
    if (name.startsWith('board-') || name.startsWith('token-') || name.startsWith('doodle-')) markDirty();
  });
  // Canvas text never starts a font load: ask for the board's faces (inlined in the CSS) before the first bake.
  Promise.allSettled(['700 16px Kalam', '400 16px Kalam', '16px Rye'].map((f) => document.fonts.load(f)))
    .then(() => { view.fontsReady = true; view.cacheKey = ''; markDirty(); });
  resize();
}

export function measureZoom() {
  const stage = view.canvas.parentElement.getBoundingClientRect();
  const box = document.querySelector('#btn-zoom').getBoundingClientRect();
  const next = box.width ? {
    l: box.left - stage.left - 4, r: box.right - stage.left + 4,
    t: box.top - stage.top - 4, b: box.bottom - stage.top + 4, weight: 1000,
  } : null;
  const prev = view.zoomBox;
  const same = (!prev && !next) || (prev && next && prev.l === next.l && prev.r === next.r && prev.t === next.t && prev.b === next.b);
  view.zoomBox = next;
  if (!same) markDirty();
}

export function resize() {
  const el = view.canvas.parentElement; const r = el.getBoundingClientRect();
  const tb = document.querySelector('#topbar')?.getBoundingClientRect();
  view.dpr = Math.min(2, window.devicePixelRatio || 1);
  view.w = Math.max(1, r.width); view.h = Math.max(1, r.height);
  view.toastH = !view.backdrop && tb ? Math.max(0, r.top - tb.bottom) : 0;
  view.canvas.width = Math.round(view.w * view.dpr); view.canvas.height = Math.round(view.h * view.dpr);
  view.canvas.style.width = view.w + 'px'; view.canvas.style.height = view.h + 'px';
  // Android edge guard (setEdgeGuard): the board's own spaces stay view.edge CSS px clear of a side of the screen. Only the sides of the
  // stage that touch the screen's edge need it (on a wide screen the side panel is on the right).
  const vw = document.documentElement.clientWidth || window.innerWidth || view.w;
  view.gl = Math.max(0, view.edge - r.left); view.gr = Math.max(0, view.edge - (vw - r.right));
  measureZoom();
  const old = view.manual && !view.backdrop && isZoomed() ? { x: view.cam.x, y: view.cam.y } : null;
  snapCamera();
  // Resize can change the zoom factor. Keep the player's chosen world center.
  if (old) { Object.assign(view.cam, old); Object.assign(view.camTarget, old); }
  // Rotating or widening a Trail stage past the low-tier board threshold fetches the hi-res map on demand.
  if (!view.backdrop && wantRes() > 1700) requestArt();
}
// Android reads a swipe in from either side edge (~24 dp, a dp is a CSS px there) as Back. On Android the board in play keeps its
// spaces this far in from the screen's side edges: the fitted board is a little narrower and a followed one stops short of the edge.
export function setEdgeGuard(px) { if (view.edge !== px) { view.edge = px; if (view.canvas) resize(); } }

export function setTheme(name) {
  if (view.theme === name && view.T === THEMES[name]) return;
  view.theme = name; view.T = THEMES[name]; view.cacheKey = ''; markDirty();
}

// S4-08 / W3-P-N03 / W6-S6-01: the 'Day to dusk' theme lets the painted night come in over the day board as the trip goes on:
// the leader's stamps as a share of the target take it to DUSK_AT_STAMPS (golden hour when the last stamp lands),
// and a qualified occupant standing on the Mountain Tower (TOWER, node 69) takes it to DUSK_AT_SUMMIT.
// While view.duskA glides or pawn motion is active, drawDuskGlide() renders a lightweight viewport-sized twilight/lantern
// pass and defers the single view.cache rebake until settled (avoiding 7-9 stepped synchronous cache rebuilds).
export const DUSK_AT_STAMPS = 0.55, DUSK_AT_SUMMIT = 0.85, DUSK_SPEED = 0.25; // per second: a stamp's step takes a couple of seconds to arrive
const DUSK_SETTLE_EPS = 0.005;
export function setDusk(on) {
  const next = !!on;
  if (view.duskOn !== next) {
    view.duskOn = next;
    if (!next) { view.duskA = 0; view.duskStep = 0; view.duskGliding = false; }
    view.cacheKey = ''; markDirty();
  }
}
export function duskGoal(st) {
  const t = st && st.scene === 'game' && st.mode === 'trail' ? st.trail : null;
  if (!view.duskOn || !t) return 0;
  const target = Math.max(1, t.target);
  const most = Math.max(0, ...t.players.map((p) => stampCount(p)));
  const atTower = t.players.some((p) => p.node === TOWER && stampCount(p) >= target);
  return atTower ? DUSK_AT_SUMMIT : DUSK_AT_STAMPS * Math.min(1, most / target);
}
function stepDusk(st, dt) {
  if (!view.duskOn) { view.duskGliding = false; return; }
  const goal = duskGoal(st);
  view.duskA = view.reduced ? goal : view.duskA + Math.max(-DUSK_SPEED * dt, Math.min(DUSK_SPEED * dt, goal - view.duskA));
  const targetStep = Math.round(goal * 10) / 10;
  const atGoal = Math.abs(view.duskA - goal) <= DUSK_SETTLE_EPS;
  const needsBake = targetStep !== view.duskStep;
  if (atGoal && !needsBake) {
    if (view.duskGliding) { view.duskGliding = false; markDirty(); }
    return;
  }
  const moving = !view.reduced && isAnimating();
  if (atGoal && !moving) {
    view.duskGliding = false;
    view.duskStep = targetStep;
    markDirty();
  } else {
    view.duskGliding = true;
  }
}

// The edge guard applies in play only: the title backdrop is not touched.
const guardL = () => (view.backdrop ? 0 : view.gl), guardR = () => (view.backdrop ? 0 : view.gr);
const midX = () => view.w / 2 + (guardL() - guardR()) / 2; // the screen x the camera looks at: the middle of the stage, less the guarded strips
const baseScale = () => (view.backdrop ? Math.max(view.w / BW, view.h / BH) * 1.08 : Math.min((view.w - view.gl - view.gr) / BW, view.h / BH) * 0.985);
const followZoom = () => (view.w < 600 ? 1.9 : 1.6);
export const isZoomed = () => view.mode === 'follow';

// ---------- art selection ----------
function boardArt() {
  const base = view.theme === 'dark' && Assets.listed('board-night') ? 'board-night' : 'board-day';
  return { lo: base + '-lo', hi: base };
}
// Pixels the cache needs across the board width at the most zoomed camera we use.
function wantRes() {
  // The title/menu backdrop sits under a scrim, so it never needs more than the 1600 px copy.
  const z = view.backdrop ? 1 : followZoom();
  const cap = view.backdrop ? 1600 : view.w < 700 ? 2400 : 3200;
  // Transient top-rail toasts shrink #stage vertically without changing the viewport; size the cache for the un-toasted stage.
  const scale = view.backdrop
    ? baseScale()
    : Math.min((view.w - view.gl - view.gr) / BW, (view.h + (view.toastH || 0)) / BH) * 0.985;
  return Math.max(800, Math.min(cap, Math.ceil(BW * scale * view.dpr * z)));
}
export function requestArt() {
  if (!Assets.ART.enabled) return;
  const a = boardArt();
  if (view.backdrop) { if (!Assets.img(a.hi)) Assets.load(a.lo); return; }
  const hi = wantRes() > 1700;
  const pickBoard = (lo, hiName) => (hi || Assets.img(hiName)) && Assets.has(hiName) ? hiName : lo;
  Assets.load(pickBoard(a.lo, a.hi));
  if (view.duskOn) Assets.load(pickBoard('board-night-lo', 'board-night'));
  for (const s of TOKEN_SHAPES) Assets.load('token-' + s);
  for (const d of Object.keys(DISTRICT)) { Assets.load('land-' + d); Assets.load('stamp-' + d); }
  Assets.load('land-tower');
  for (const f of ['horse', 'sailboat', 'fishing-boat', 'streetcar']) if (Assets.listed('doodle-' + f)) Assets.load('doodle-' + f);
}
export const artBusy = () => Assets.loading() || !view.fontsReady;

const RESIZE_KEEP = 0.25; // a resize-driven change of resolution up to this share of the cache is waited out
const mixRgb = (a, b, t) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
const mixRgba = (a, b, t) => `rgba(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)},${(a[3] + (b[3] - a[3]) * t).toFixed(3)})`;
const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mixHex = (a, b, t) => mixRgb(hexRgb(a), hexRgb(b), t);
export function platePalette(grade) {
  const g = Math.max(0, Math.min(1, grade || 0));
  return {
    stockLo: mixRgb([228, 204, 152], [166, 162, 156], g), // shaded upper-left parchment
    stockHi: mixRgb([248, 234, 198], [192, 188, 180], g), // sunlit lower-right parchment
    roll:    mixRgb([205, 176, 122], [126, 123, 120], g), // rolled scroll outer
    core:    mixRgb([158, 125,  71], [ 88,  86,  84], g), // rolled scroll inner
    ink:     mixRgb([ 58,  42,  26], [ 27,  24,  36], g), // Rye title & border ink (>= 6.92:1 across all grades)
    sub:     mixRgb([ 87,  55,  27], [ 48,  36,  48], g), // Kalam subtitle ink (>= 5.86:1 across all grades)
    shadow:  mixRgba([40,  28,  12, 0.30], [12, 10, 24, 0.46], g),
    credit:  mixRgba([244, 230, 194, 0.92], [180, 176, 168, 0.92], g),
    halo:    mixRgba([248, 238, 212, 0.85], [192, 188, 180, 0.85], g),
    rule:    mixRgba([ 58,  42,  26, 0.85], [ 27,  24,  36, 0.88], g),
    border:  mixRgba([ 58,  42,  26, 0.70], [ 27,  24,  36, 0.78], g),
  };
}
function fitZoomBoardRect() {
  const z = view.zoomBox;
  if (!z || view.backdrop || !view.w || !view.h) return null;
  const s = Math.min((view.w - view.gl - view.gr) / BW, view.h / BH) * 0.985;
  if (!(s > 0)) return null;
  const mx = view.w / 2 + (view.gl - view.gr) / 2, my = view.h / 2;
  return { l: (z.l - mx) / s + BW / 2, r: (z.r - mx) / s + BW / 2, t: (z.t - my) / s + BH / 2, b: (z.b - my) / s + BH / 2 };
}
function ensureCache() {
  const a = boardArt();
  const hi = Assets.img(a.hi), lo = Assets.img(a.lo);
  const art = wantRes() > 1700 && hi ? hi : lo || hi;
  const res = Math.round(wantRes() / 100) * 100;
  const hiN = Assets.img('board-night'), loN = Assets.img('board-night-lo');
  const grade = view.theme === 'dark' ? 1 : view.duskOn ? view.duskStep : 0;
  const dusk = view.duskOn && view.duskStep > 0 ? (wantRes() > 1700 && hiN ? hiN : loN || hiN) : null; // the painted night, to fade in
  const hasTrack = !!(art && Assets.img('doodle-streetcar') && RAIL);
  const zb = fitZoomBoardRect();
  const zSlot = zb && zb.b > BH - 90 ? `${Math.round(zb.l / 8)},${Math.round(zb.t / 8)}` : '0';
  const key = `${view.theme}:${res}:${art ? art.width : 0}:${view.fontsReady}:${grade}:${dusk ? dusk.width : 0}:${hasTrack ? 1 : 0}:${zSlot}`;
  if (key === view.cacheKey && view.cache) return;
  // S6-13: while the window is being dragged the resolution key steps every few pixels. A small step in size, with nothing else changed, keeps the cache
  // it has (drawn scaled, which costs nothing) until the resize has been still for view.settleMs, then rebuilds once. A big step, or any other change, rebuilds at once.
  const base = `${view.theme}:${art ? art.width : 0}:${view.fontsReady}:${grade}:${dusk ? dusk.width : 0}:${hasTrack ? 1 : 0}:${zSlot}`;
  const wait = view.settleMs - (performance.now() - view.resizedAt);
  if (view.cache && view.cacheBase === base && wait > 0 && res !== view.cache.width && Math.abs(res - view.cache.width) <= view.cache.width * RESIZE_KEEP) {
    if (!view.settleTimer) view.settleTimer = setTimeout(() => { view.settleTimer = 0; markDirty(); }, wait + 5);
    return;
  }
  const c = view.cache && view.cache.width === res ? view.cache : document.createElement('canvas');
  c.width = res; c.height = Math.round(res * BH / BW);
  const g = c.getContext('2d', { alpha: false }); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
  g.scale(res / BW, res / BW);
  const T = view.T;
  if (art) { g.imageSmoothingQuality = 'high'; g.drawImage(art, 0, 0, BW, BH); }
  else drawVectorBoard(g, T, grade);
  if (dusk && art) {
    g.globalAlpha = view.duskStep; g.drawImage(dusk, 0, 0, BW, BH);
    g.globalAlpha = 1;
  }
  if (view.duskOn && view.duskStep > 0) {
    // Directional golden-hour light from the lower-right sun (tools/map/build_board.py, tokens.py):
    // upper-left ridge shadows cool first while lower-right fronts catch the last low sun (no flat orange wash).
    const golden = 1 - Math.abs(2 * view.duskStep - 1);
    if (golden > 0.01) {
      const skyLight = g.createLinearGradient(0, 0, BW, BH);
      skyLight.addColorStop(0, `rgba(26,38,78,${(0.20 * golden).toFixed(3)})`);
      skyLight.addColorStop(0.45, 'rgba(34,40,74,0)');
      skyLight.addColorStop(0.76, `rgba(255,194,104,${(0.11 * golden).toFixed(3)})`);
      skyLight.addColorStop(1, `rgba(255,222,148,${(0.17 * golden).toFixed(3)})`);
      g.fillStyle = skyLight; g.fillRect(0, 0, BW, BH);
    }
  }
  if (view.theme === 'dark' && art && !Assets.img('board-night') && !Assets.img('board-night-lo')) {
    g.fillStyle = 'rgba(10,12,30,0.55)'; g.fillRect(0, 0, BW, BH);
  }
  const tt = towerTopY();
  if (tt && grade >= 0.4) {
    // Localized lantern warmth around the Mountain Tower peak as twilight gathers (painted and fallback).
    const lantern = Math.min(1, (grade - 0.35) / 0.65);
    const [tx, ty] = tt;
    const lg = g.createRadialGradient(tx, ty, 3, tx, ty, 78);
    lg.addColorStop(0, `rgba(255,214,132,${(0.24 * lantern).toFixed(3)})`);
    lg.addColorStop(0.45, `rgba(255,176,84,${(0.09 * lantern).toFixed(3)})`);
    lg.addColorStop(1, 'rgba(255,176,84,0)');
    g.fillStyle = lg; g.beginPath(); g.arc(tx, ty, 78, 0, Math.PI * 2); g.fill();
  }
  drawRouteRelief(g, !!art, grade);
  view.hasTrack = hasTrack;
  if (hasTrack) drawRails(g, grade);
  drawPlates(g, T, !!art, grade);
  drawSpaces(g, T, grade, !!art);
  view.cache = c; view.cacheKey = key; view.cacheBase = base; view.cacheBuilds++;
}

// The Mountain Tower's top (the goal's glow, plate and win focus): measured on the painting by the illustrator.
export const towerTopY = () => (GEO.tower ? GEO.tower.top : null);

// ---------- route relief (static cache, zero per-frame cost) ----------
// Give the route a readable raised edge, soft contact where it meets the map, and a consistent
// lower-right light-facing side matching the terrain and tabletop pieces (GRAPHICS-ACCEPTANCE W2-B03).
function traceRouteEdges(g, dx = 0, dy = 0) {
  g.beginPath();
  for (const e of GEO.edges || []) {
    e.pts.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)));
  }
}
function drawRouteRelief(g, art, grade = 0) {
  if (!(GEO.edges || []).length) return;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // Soft contact shadow along upper-left edge (away from lower-right sun).
  g.lineWidth = art ? 11.2 : 12.2;
  g.strokeStyle = mixRgba([38, 26, 14, art ? 0.20 : 0.24], [10, 8, 22, art ? 0.34 : 0.38], grade);
  traceRouteEdges(g, -1.2, -0.9); g.stroke();
  // Shaded upper-left raised rim.
  g.lineWidth = 1.5;
  g.strokeStyle = mixRgba([88, 64, 38, art ? 0.36 : 0.45], [26, 24, 44, art ? 0.46 : 0.52], grade);
  traceRouteEdges(g, -3.9, -2.8); g.stroke();
  // Consistent lower-right light-facing edge (warm sun by day/dusk, cool moonlight at night).
  g.lineWidth = 1.35;
  g.strokeStyle = mixRgba([255, 246, 220, art ? 0.48 : 0.58], [186, 198, 224, art ? 0.28 : 0.34], grade);
  traceRouteEdges(g, 3.8, 2.7); g.stroke();
  g.restore();
}

// ---------- plain parchment board (no art) ----------
// Distinct non-reward Mountain Tower endpoint for the vector (?art=0) board:
// stone terrace + tapered steel lattice + observation deck + railing + spire meeting GEO.tower.top.
function drawVectorTower(g, grade = 0) {
  const tw = GEO.tower;
  const n69 = NODES[TOWER];
  if (!tw || !tw.top || !n69) return;
  const [tx, ty] = tw.top;
  const bx = tw.base ? tw.base[0] : n69.x;
  const by = tw.base ? tw.base[1] : n69.y;
  const h = Math.max(24, by - ty);
  const deckY = ty + Math.max(9, h * 0.16);
  const deckH = Math.max(6, h * 0.11);
  const steel = mixRgb([56, 62, 74], [186, 198, 218], grade);
  const steelHi = mixRgb([124, 134, 150], [228, 236, 248], grade);
  const glass = mixRgb([152, 186, 212], [255, 218, 132], grade);
  const roof = mixRgb([76, 54, 38], [138, 128, 118], grade);
  const shadow = mixRgba([38, 28, 16, 0.28], [10, 10, 24, 0.44], grade);
  g.save();
  // Upper-left cast shadow matching lower-right key light.
  g.fillStyle = shadow;
  g.beginPath();
  g.moveTo(bx - 10, by); g.lineTo(bx + 8, by); g.lineTo(tx - 16, ty + 6); g.lineTo(tx - 24, ty + 14);
  g.closePath(); g.fill();
  // Tapered lattice legs + cross-bracing from base terrace to observation deck.
  const legBot = 7.5, legTop = 3.8, baseY = by - 5;
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = steel; g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(bx - legBot, baseY); g.lineTo(tx - legTop, deckY + deckH);
  g.moveTo(bx + legBot, baseY); g.lineTo(tx + legTop, deckY + deckH);
  g.stroke();
  g.lineWidth = 1.05;
  const bays = 4;
  for (let i = 0; i < bays; i++) {
    const t0 = i / bays, t1 = (i + 1) / bays;
    const y0 = lerp(baseY, deckY + deckH, t0), y1 = lerp(baseY, deckY + deckH, t1);
    const w0 = lerp(legBot, legTop, t0), w1 = lerp(legBot, legTop, t1);
    const x0 = lerp(bx, tx, t0), x1 = lerp(bx, tx, t1);
    g.beginPath();
    g.moveTo(x0 - w0, y0); g.lineTo(x1 + w1, y1);
    g.moveTo(x0 + w0, y0); g.lineTo(x1 - w1, y1);
    g.moveTo(x1 - w1, y1); g.lineTo(x1 + w1, y1);
    g.stroke();
  }
  // Sunlit lower-right lattice edge.
  g.strokeStyle = steelHi; g.lineWidth = 0.85;
  g.beginPath(); g.moveTo(bx + legBot, baseY); g.lineTo(tx + legTop, deckY + deckH); g.stroke();
  // Observation deck cab + glass gallery.
  g.fillStyle = glass; g.strokeStyle = steel; g.lineWidth = 1.25;
  g.beginPath();
  g.moveTo(tx - 6.8, deckY); g.lineTo(tx + 6.8, deckY);
  g.lineTo(tx + 5.6, deckY + deckH); g.lineTo(tx - 5.6, deckY + deckH);
  g.closePath(); g.fill(); g.stroke();
  // Roof cap, open top observation railing, and central spire meeting GEO.tower.top.
  g.fillStyle = roof;
  g.beginPath();
  g.moveTo(tx - 7.6, deckY); g.lineTo(tx + 7.6, deckY);
  g.lineTo(tx + 5.8, deckY - 2.6); g.lineTo(tx - 5.8, deckY - 2.6);
  g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = steelHi; g.lineWidth = 1.05;
  g.beginPath();
  g.moveTo(tx - 5.2, deckY - 2.6); g.lineTo(tx - 5.2, deckY - 5.2);
  g.lineTo(tx + 5.2, deckY - 5.2); g.lineTo(tx + 5.2, deckY - 2.6);
  g.moveTo(tx, deckY - 5.2); g.lineTo(tx, ty);
  g.stroke();
  g.restore();
}
function drawVectorBoard(g, T, grade = 0) {
  g.fillStyle = mixRgb([233, 220, 182], [28, 32, 48], grade); g.fillRect(0, 0, BW, BH);
  // Directional valley gradient: shaded upper-left ridge -> lit lower-right valley across Day, Dusk, and Night.
  const grd = g.createLinearGradient(0, 0, BW * 0.45, BH);
  grd.addColorStop(0, mixRgba([150, 185, 115, 0.35], [18, 24, 46, 0.58], grade));
  grd.addColorStop(1, mixRgba([110, 150, 85, 0.50], [42, 48, 68, 0.42], grade));
  g.fillStyle = grd; g.fillRect(0, 0, BW, BH);
  // W6-S4-01: fill clipped GEO.ambient.lakes water bodies before roads so animated glints sit on actual water.
  const lakes = AMB && AMB.lakes;
  if (lakes && lakes.length) {
    const water = mixHex(THEMES.light.water, THEMES.dark.water, grade);
    const waterDeep = mixHex(THEMES.light.waterDeep, THEMES.dark.waterDeep, grade);
    const waterLine = mixHex(THEMES.light.waterLine, THEMES.dark.waterLine, grade);
    const bankLine = mixRgba([31, 95, 107, 0.72], [10, 26, 36, 0.85], grade);
    for (const L of lakes) {
      if (!L.pts || L.pts.length < 3) continue;
      const [x0, y0, x1, y1] = L.box || [0, 0, BW, BH];
      g.save();
      g.beginPath();
      L.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      const lg = g.createLinearGradient(x0, y0, x1, y1);
      lg.addColorStop(0, waterDeep); lg.addColorStop(0.6, water); lg.addColorStop(1, water);
      g.fillStyle = lg; g.fill();
      g.save(); g.clip(); g.strokeStyle = waterLine; g.lineWidth = 1.6; g.lineJoin = 'round'; g.stroke(); g.restore();
      g.strokeStyle = bankLine; g.lineWidth = 1.15; g.lineJoin = 'round'; g.stroke();
      g.restore();
    }
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  const roadEdge = mixRgb([58, 42, 26], [18, 16, 28], grade);
  const roadFill = mixRgb([245, 232, 201], [156, 149, 134], grade);
  for (const [w, col] of [[11, roadEdge], [8.4, roadFill]]) {
    g.lineWidth = w; g.strokeStyle = col;
    for (const e of GEO.edges || []) { g.beginPath(); e.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
  }
  drawVectorTower(g, grade);
}

// ---------- plates, rings, the credits (static) ----------
// The painting's own hand: sepia ink, parchment scrolls, Rye display capitals and Kalam lettering (src/styles/fonts.css).
const INK = '#3a2a1a', DISPLAY = 'Rye, Georgia, serif', HAND = 'Kalam, "Segoe Print", cursive';
// A parchment scroll with rolled ends: the title in Rye, an optional Kalam sub-line, and a category pip.
function plateSize(g, text, sub, accent, size = 14) {
  const ss = Math.max(8.5, size * 0.66);
  if (!g || typeof g.measureText !== 'function') {
    return { w: Math.max(text.length * 9.5 + (accent ? 10 : 0), sub ? sub.length * 4.8 : 0) + 20, h: size + (sub ? ss * 1.15 : 0) + 9, tw: text.length * 9.5, ss };
  }
  g.save();
  g.font = `${size}px ${DISPLAY}`; const tw = g.measureText(text).width;
  g.font = `700 ${ss}px ${HAND}`; const sw = sub ? g.measureText(sub).width : 0;
  g.restore();
  return { w: Math.max(tw + (accent ? 10 : 0), sw) + 20, h: size + (sub ? ss * 1.15 : 0) + 9, tw, ss };
}
function plate(g, x, y, text, sub, accent, size = 13, pal = platePalette(0)) {
  const { w, h, tw, ss } = plateSize(g, text, sub, accent, size);
  const sheet = (dx, dy) => {
    g.beginPath(); g.moveTo(x - w / 2 + dx, y - h / 2 + dy); g.quadraticCurveTo(x + dx, y - h / 2 - 2.4 + dy, x + w / 2 + dx, y - h / 2 + dy);
    g.lineTo(x + w / 2 + dx, y + h / 2 + dy); g.quadraticCurveTo(x + dx, y + h / 2 - 2.4 + dy, x - w / 2 + dx, y + h / 2 + dy); g.closePath();
  };
  g.save();
  // Cast shadow toward upper-left, matching the lower-right key light.
  g.fillStyle = pal.shadow; sheet(-1.6, -1.2); g.fill();
  for (const s of [-1, 1]) {   // the rolled ends, tucked behind the sheet
    g.beginPath(); g.ellipse(x + s * (w / 2), y + 1, 4.2, h / 2 + 1.5, 0, 0, Math.PI * 2);
    g.fillStyle = pal.roll; g.fill(); g.strokeStyle = pal.ink; g.lineWidth = 1.2; g.stroke();
    g.beginPath(); g.ellipse(x + s * (w / 2), y + 1, 1.8, h / 2 - 2, 0, 0, Math.PI * 2); g.fillStyle = pal.core; g.fill();
  }
  // Gradient from shaded upper-left to sunlit lower-right; both ends keep >= 6.8:1 contrast with ink/sub.
  const pg = g.createLinearGradient(x - w / 2, y - h / 2, x + w / 2, y + h / 2); pg.addColorStop(0, pal.stockLo); pg.addColorStop(1, pal.stockHi);
  g.fillStyle = pg; sheet(0, 0); g.fill(); g.strokeStyle = pal.ink; g.lineWidth = 1.4; g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const ty = y - (sub ? ss * 0.55 : 0) + 0.6;
  if (accent) { g.fillStyle = accent; g.beginPath(); g.arc(x - tw / 2 - 2, ty, 3, 0, Math.PI * 2); g.fill(); g.strokeStyle = pal.ink; g.lineWidth = 0.9; g.stroke(); }
  g.fillStyle = pal.ink; g.font = `${size}px ${DISPLAY}`; g.fillText(text, x + (accent ? 5 : 0), ty);
  if (sub) { g.font = `700 ${ss}px ${HAND}`; g.fillStyle = pal.sub; g.fillText(sub, x, y + size * 0.5 + 0.4); }
  g.restore();
  return { w, h };
}
function drawPlates(g, T, art, grade = 0) {
  const pal = platePalette(grade);
  const leaderCol = !art && grade >= 0.45 ? mixRgba([58, 42, 26, 0.85], [210, 206, 198, 0.82], grade) : pal.rule;
  const baked = new Set(art ? GEO.baked || [] : []);
  const boxes = [];
  const compPos = GEO.slots?.compass || [40, BH - 44];
  const tt = towerTopY();
  const placed = [{ x: compPos[0], y: compPos[1], hw: 30, hh: 30 }, { x: BW / 2, y: BH - 21, hw: BW / 2 - 12, hh: 13 }];
  const addPlaced = (x, y, sz) => placed.push({ x, y, hw: sz.w / 2 + 6, hh: sz.h / 2 + 4 });
  if (AMB?.title) { const tr = AMB.title; placed.push({ x: (tr[0] + tr[2]) / 2, y: (tr[1] + tr[3]) / 2, hw: (tr[2] - tr[0]) / 2, hh: (tr[3] - tr[1]) / 2 }); }
  if (tt) addPlaced(tt[0] + 92, Math.max(tt[1], 30) + 26, plateSize(g, '★ Mountain Tower', 'the Summit · Hot Springs Mountain', true, 12.5));
  for (const L of GEO.labels || []) {
    if ((L.kind === 'vignette' || L.kind === 'ring') && L.ring) {   // the insets drawn closer than they are
      g.save(); g.setLineDash([3, 4]); g.lineWidth = 1.3; g.strokeStyle = pal.border;
      g.beginPath(); L.ring.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke(); g.restore();
    }
    if (L.kind === 'vignette' && L.at && !baked.has(L.kind)) addPlaced(L.at[0], L.at[1], plateSize(g, L.text, L.truth ? `${L.truth} · moved closer` : null, false, 12.5));
  }
  for (const L of GEO.labels || []) {
    if (!L.at || baked.has(L.kind)) continue;
    let [x, y] = L.at;
    if (L.kind === 'district') {
      const d = DISTRICT[L.key]; const cat = d && CAT[d.cat];
      if (L.key === 'row') {
        const r = rowPlate(g, 14, L.text, !!(cat && cat.color));
        if (r) {
          // Short leader drops through the open green corridor west of the Hospital toward the Bathhouse Row roofline,
          // clearing Node 60, Node 61, edge (6,60), and the 6->60 trail gate.
          const lx1 = r[0] - 59, ly1 = r[1] + 10, lx2 = 566, ly2 = 449;
          g.strokeStyle = leaderCol; g.lineWidth = 1.3; g.beginPath(); g.moveTo(lx1, ly1); g.lineTo(lx2, ly2); g.stroke();
          const sz = plate(g, r[0], r[1], L.text, null, cat ? cat.color : null, 14, pal);
          addPlaced(r[0], r[1], sz);
          boxes.push({ key: 'row', text: L.text, x: r[0], y: r[1], w: sz.w, h: sz.h, grade, leader: [[lx1, ly1], [lx2, ly2]] });
          continue;
        }
      }
      const res = districtPlate(L.key, g, L, !!(cat && cat.color), placed);
      x = res.x; y = res.y;
      const leader = res.anchor ? [[x, y], res.anchor] : null;
      if (leader) { g.strokeStyle = leaderCol; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x, y); g.lineTo(res.anchor[0], res.anchor[1]); g.stroke(); }
      const sz = plate(g, x, y, L.text, L.sub || null, cat ? cat.color : null, 14, pal);
      addPlaced(x, y, sz);
      boxes.push({ key: L.key, text: L.text, x, y, w: sz.w, h: sz.h, grade, ...(leader ? { leader } : {}) });
    } else if (L.kind === 'vignette') {
      const sz = plate(g, x, y, L.text, L.truth ? `${L.truth} · moved closer` : null, null, 12.5, pal);
      boxes.push({ key: L.text, text: L.text, x, y, w: sz.w, h: sz.h, grade });
    } else if (L.kind === 'mountain') {
      if (GEO.tower && L.text === 'Hot Springs Mountain') continue;   // named on the tower plate
      if (!art && L.text === 'North Mountain') { x = 122; y = 212; }
      if (!art && L.text === 'West Mountain') { x = 744; y = 792; }
      g.font = `12px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 3.4; g.strokeStyle = pal.halo; g.strokeText(L.text, x, y); g.fillStyle = pal.ink; g.fillText(L.text, x, y);
    } else if (L.kind === 'street') {
      g.save(); g.translate(x, y); const a = L.dir ? Math.atan2(L.dir[1], L.dir[0]) : 0; g.rotate(Math.abs(a) > Math.PI / 2 ? a + Math.PI : a);
      g.font = `700 8.5px ${HAND}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = leaderCol; g.fillText(L.text.toUpperCase().split('').join(' '), 0, 0); g.restore();
    }
  }
  // the goal: a plate on a leader line beside the painted (or vector fallback) Mountain Tower
  if (tt) {
    const [tx, ty0] = tt; const ty = Math.max(ty0, 30); const px = tx + 92, py = ty + 26;
    g.strokeStyle = leaderCol; g.lineWidth = 1.3; g.beginPath(); g.moveTo(tx + 2, ty - 2); g.lineTo(px - 30, py + 4); g.stroke();
    g.fillStyle = '#c9a14a'; g.beginPath(); g.arc(tx, ty, 2.6, 0, 7); g.fill(); g.strokeStyle = pal.ink; g.lineWidth = 0.9; g.stroke();
    const sz = plate(g, px, py, '★ Mountain Tower', 'the Summit · Hot Springs Mountain', '#c9a14a', 12.5, pal);
    boxes.push({ key: 'tower', text: '★ Mountain Tower', x: px, y: py, w: sz.w, h: sz.h, grade });
  }
  // legend and credits on a parchment strip (OSM data is ODbL: attribution must be visible with the map), in the
  // bottom corner the spaces, compass and controls leave clearest
  const CREDITS = ['Downtown true to layout · directions true · far places moved closer · landmarks drawn larger than life',
    'Map data © OpenStreetMap contributors, USGS, US Census · landmarks painted from public-domain photographs'];
  const zb = fitZoomBoardRect();
  const maxW = zb && zb.b > BH - 90 && zb.l > 600 ? Math.min(472, Math.max(260, zb.l - 504)) : 472;
  let fs = 7.6;
  g.font = `700 ${fs}px ${HAND}`;
  let tw = Math.max(...CREDITS.map((t) => g.measureText(t).width));
  if (tw + 14 > maxW) { fs = +(fs * (maxW - 14) / tw).toFixed(2); g.font = `700 ${fs}px ${HAND}`; tw = Math.max(...CREDITS.map((t) => g.measureText(t).width)); }
  const cw = tw + 14, ch = 22;
  const clampSpot = ([sx, sy]) => [Math.min(Math.max(sx, 8 + cw / 2), BW - 8 - cw / 2), Math.min(Math.max(sy, 6 + ch / 2), BH - 6 - ch / 2)];
  // the painting keeps a clear strip for it (GEO.slots.credits); without art, prefer bottom-right clear of nodes, compass & zoom
  const spots = [[BW - 16 - cw / 2, BH - 21], [BW / 2, BH - 21], [16 + cw / 2 + (baked.has('compass') ? 0 : 70), BH - 21]];
  if (zb && zb.b > BH - 90) spots.push([zb.l - 8 - cw / 2, BH - 21], [zb.r + 8 + cw / 2, BH - 21]);
  const hit = ([sx, sy]) => {
    const nodeClear = NODES.reduce((m, n) => Math.min(m, Math.max(Math.abs(n.x - sx) - cw / 2, Math.abs(n.y - sy) - ch / 2) - spaceR(n)), 1e9);
    const compClear = Math.max(Math.abs(compPos[0] - sx) - cw / 2, Math.abs(compPos[1] - sy) - ch / 2) - 30;
    const zoomClear = zb ? Math.max(zb.l - (sx + cw / 2), (sx - cw / 2) - zb.r, zb.t - (sy + ch / 2), (sy - ch / 2) - zb.b) : 1e9;
    const edgeClear = Math.min(sx - cw / 2 - 4, BW - 4 - (sx + cw / 2), sy - ch / 2 - 4, BH - 4 - (sy + ch / 2));
    return Math.min(nodeClear, compClear, zoomClear, edgeClear);
  };
  const slot = art && GEO.slots && GEO.slots.credits ? clampSpot(GEO.slots.credits) : null;
  const [cx0, cy0] = slot && hit(slot) >= 2 ? slot : spots.map(clampSpot).sort((a, b) => hit(b) - hit(a))[0];
  g.save(); g.fillStyle = pal.credit; roundRect(g, cx0 - cw / 2, cy0 - ch / 2, cw, ch, 3); g.fill();
  g.strokeStyle = pal.border; g.lineWidth = 0.9; g.stroke();
  g.fillStyle = pal.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  CREDITS.forEach((t, i) => g.fillText(t, cx0, cy0 - 4.6 + i * 9.4)); g.restore();
  boxes.push({ key: 'credits', text: 'credits', x: cx0, y: cy0, w: cw, h: ch, grade });
  if ((!art || grade > 0) && AMB && AMB.title) {
    const tr = AMB.title, sc = art ? 1 : 0.88;
    const tw0 = 356 * sc, th0 = 108 * sc;
    const tx = art ? (tr[0] + tr[2]) / 2 : tr[0] + tw0 / 2 + 2;
    const ty = (tr[1] + tr[3]) / 2;
    drawNightTitle(g, tx, ty, pal, grade, sc);
    boxes.push({ key: 'title', text: 'HOT SPRINGS', x: tx, y: ty, w: tw0, h: th0, grade });
  }
  view.plateBoxes = boxes;
  if (!baked.has('compass')) drawCompass(g, compPos[0], compPos[1], pal);
}
// Opaque Dusk/Night and ?art=0 title cartouche over AMB.title matching platePalette(grade).
function drawNightTitle(g, cx, cy, pal, grade, scale = 1) {
  const W = 336, H = 92;
  const topCol = mixRgb([246, 231, 193], [204, 199, 190], grade);
  const midCol = mixRgb([236, 215, 164], [194, 190, 181], grade);
  const botCol = mixRgb([217, 189, 132], [178, 173, 165], grade);
  const stateCol = mixRgb([125, 42, 28], [94, 24, 18], grade);
  g.save();
  g.translate(cx, cy);
  if (scale !== 1) g.scale(scale, scale);
  for (const s of [-1, 1]) {
    const x0 = s * (W / 2) - 9, rh = H + 16, y0 = -rh / 2 + 4;
    const cyl = g.createLinearGradient(x0, 0, x0 + 18, 0);
    cyl.addColorStop(0, mixRgb([167, 133, 78], [116, 113, 110], grade));
    cyl.addColorStop(0.35, midCol);
    cyl.addColorStop(0.7, mixRgb([217, 189, 132], [156, 152, 146], grade));
    cyl.addColorStop(1, mixRgb([148, 114, 63], [100, 98, 96], grade));
    roundRect(g, x0, y0, 18, rh, 7); g.fillStyle = cyl; g.fill();
    g.strokeStyle = pal.ink; g.lineWidth = 1.15; g.stroke();
    for (const yy of [y0 + 3, y0 + rh - 3]) {
      g.beginPath(); g.ellipse(x0 + 9, yy, 9, 3.4, 0, 0, Math.PI * 2);
      g.fillStyle = pal.roll; g.fill(); g.lineWidth = 0.85; g.stroke();
      g.beginPath(); g.ellipse(x0 + 9 + s * 1.5, yy, 4.2, 1.6, 0, 0, Math.PI * 2);
      g.fillStyle = pal.core; g.fill();
    }
  }
  g.beginPath(); g.moveTo(-W / 2, -H / 2 + 4);
  g.bezierCurveTo(-W / 4, -H / 2 - 8, W / 4, -H / 2 + 10, W / 2, -H / 2 + 2);
  g.lineTo(W / 2, H / 2 + 6); g.bezierCurveTo(W / 4, H / 2 - 4, -W / 4, H / 2 + 14, -W / 2, H / 2 + 4); g.closePath();
  const gr = g.createLinearGradient(0, -H / 2, 0, H / 2);
  gr.addColorStop(0, topCol); gr.addColorStop(0.55, midCol); gr.addColorStop(1, botCol);
  g.fillStyle = gr; g.fill(); g.strokeStyle = pal.ink; g.lineWidth = 1.35; g.stroke();
  g.strokeStyle = 'rgba(70,66,78,0.16)'; g.lineWidth = 0.5;
  for (let k = 0; k < 4; k++) {
    g.beginPath(); g.moveTo(-W / 2 + 14, -H / 2 + 18 + k * 18);
    g.bezierCurveTo(-W / 6, -H / 2 + 10 + k * 18, W / 6, -H / 2 + 26 + k * 18, W / 2 - 14, -H / 2 + 16 + k * 18);
    g.stroke();
  }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `46px ${DISPLAY}`; g.lineWidth = 2.8; g.strokeStyle = topCol; g.strokeText('HOT SPRINGS', 0, -10);
  g.fillStyle = pal.ink; g.fillText('HOT SPRINGS', 0, -10);
  g.font = `15px ${DISPLAY}`; g.fillStyle = stateCol; g.fillText('A R K A N S A S', 0, 22);
  g.font = `700 9px ${HAND}`; g.fillStyle = pal.sub; g.fillText('~ the Valley of Vapors ~', 0, 37);
  g.restore();
}
// A plain compass rose for the board without art (the painting carries its own); north points where GEO.north says.
function drawCompass(g, cx, cy, pal = platePalette(0)) {
  const n = GEO.north || [-1, 0]; const a = Math.atan2(n[1], n[0]);
  g.save(); g.translate(cx, cy);
  g.fillStyle = pal.credit; g.strokeStyle = pal.ink; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, 20, 0, 7); g.fill(); g.stroke();
  for (let k = 0; k < 4; k++) { g.save(); g.rotate(a + k * Math.PI / 2); g.fillStyle = k ? '#b9a27a' : '#8e2f1c'; g.beginPath(); g.moveTo(k ? 12 : 17, 0); g.lineTo(0, -3.6); g.lineTo(0, 3.6); g.closePath(); g.fill(); g.stroke(); g.restore(); }
  g.font = `10px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = pal.ink;
  g.fillText('N', Math.cos(a) * 27, Math.sin(a) * 27 + 0.5);
  g.restore();
}

// Clearance from a plate rect (rolled ends & cast shadow) to inset, all 70 nodes (+ choose-ring pad), roads, and placed plates.
export function plateRectClearance(cx, cy, hw, hh, placed = [], nodePad = 0) {
  const ptD = (x, y) => Math.hypot(Math.max(0, Math.abs(x - cx) - hw), Math.max(0, Math.abs(y - cy) - hh));
  let minD = Math.min(cx - hw - 12, BW - 12 - (cx + hw), cy - hh - 12, BH - 12 - (cy + hh));
  for (const n of NODES) minD = Math.min(minD, ptD(n.x, n.y) - (spaceR(n) + nodePad));
  for (const e of GEO.edges || []) {
    const pts = e.pts || [];
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      minD = Math.min(minD, ptD(px, py) - 5.5);
      if (i + 1 < pts.length) {
        const [qx, qy] = pts[i + 1];
        for (const f of [0.25, 0.5, 0.75]) minD = Math.min(minD, ptD(px + (qx - px) * f, py + (qy - py) * f) - 5.5);
      }
    }
  }
  for (const b of placed) {
    const dx = Math.abs(b.x - cx) - hw - b.hw, dy = Math.abs(b.y - cy) - hh - b.hh;
    minD = Math.min(minD, dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy));
  }
  return minD;
}
const DISTRICT_PLATES = {
  row: { pts: [[625, 365], [625, 354], [642, 362], [524, 588]] },
  bridge: { pts: [[856, 447], [858, 443], [862, 434], [860, 422]] },
  central: { pts: [[452, 578], [444, 586], [438, 600], [164, 440]], anchor: [466.93, 526.15] },
  oaklawn: { pts: [[786, 580], [782, 580], [778, 586], [904, 442]], anchor: [871.96, 529.4] },
  lakes: { pts: [[638, 794], [644, 794], [652, 794], [585, 791]] },
  ballfields: { pts: [[282, 793], [278, 792], [270, 790], [222, 777]] },
  hollow: { pts: [[136, 368], [136, 372], [140, 372], [132, 358]] },
  park: { pts: [[160, 410], [162, 414], [156, 404], [164, 438]] },
};
export function districtPlate(key, g = null, L = null, accent = true, placed = [], size = 14) {
  const lbl = L || (GEO.labels || []).find((x) => x.kind === 'district' && x.key === key) || { text: key, at: [BW / 2, BH / 2] };
  const sz = plateSize(g, lbl.text, lbl.sub || null, accent, size);
  const hw = sz.w / 2 + 6, hh = sz.h / 2 + 4;
  const cfg = DISTRICT_PLATES[key];
  const cands = cfg ? cfg.pts : (lbl.at ? [lbl.at] : []);
  const want = key === 'row' ? 19 : 3.5;
  let pick = cands[0] || lbl.at || [BW / 2, BH / 2], bestD = -Infinity;
  for (const c of cands) {
    if (plateRectClearance(c[0], c[1], hw, hh, placed, 5) >= want) { pick = c; break; }
    const d = plateRectClearance(c[0], c[1], hw, hh, placed, 0);
    if (d > bestD) { bestD = d; pick = c; }
  }
  const [x, y] = pick;
  const da = lbl.anchor ? Math.hypot(lbl.anchor[0] - x, lbl.anchor[1] - y) : Infinity;
  const anchor = cfg?.anchor && Math.hypot(cfg.anchor[0] - x, cfg.anchor[1] - y) < da ? cfg.anchor : (lbl.anchor || null);
  return { x, y, w: sz.w, h: sz.h, anchor };
}
export function rowPlate(g = null, size = 14, text = 'Bathhouse Row', accent = true) {
  if (!NODES.some((n) => n.district === 'row' && n.type !== 'trailhead')) return null;
  const r = districtPlate('row', g, { text, sub: null }, accent, [], size);
  return [r.x, r.y];
}

// ---------- spaces (static): colour medallions on the painted path's stone seats ----------
const RADIUS = { landmark: 19, start: 16.5, trail: 7 };   // the painted seats are ~3 u wider (tools/map/illustrate/page.js)
export const spaceR = (n) => RADIUS[n.type] || 15.2;
export const drawSpaceR = (n) => spaceR(n) + (n && n.steep ? 2.2 : 0);
function ell(g, x, y, r) { g.beginPath(); g.ellipse(x, y, r, r * SQ, 0, 0, Math.PI * 2); }
function icon(g, kind, x, y, s, ink) { g.save(); g.translate(x, y); g.scale(1, SQ); drawIcon(g, kind, 0, 0, s, ink); g.restore(); }
function drawSpaces(g, T, grade = 0, art = true) {
  const dark = view.theme === 'dark' || grade >= 0.7;
  const shCol = mixRgba([40, 28, 12, 0.32], [12, 10, 24, 0.46], grade);
  const softCol = mixRgba([34, 24, 12, 0.16], [10, 8, 22, 0.24], grade);
  const rimLight = mixRgba([255, 248, 224, 0.45], [190, 206, 232, 0.26], grade);
  for (const n of NODES) {
    if (n.type === 'tower') {
      if (art) continue;
      // Fallback (?art=0) summit endpoint: distinct non-reward plinth (reserves notched brass rims strictly for the 8 stamp landmarks).
      const tr = 16.5;
      const plinth = mixRgb([31, 47, 92], [148, 174, 214], grade);
      const face = mixRgb([251, 246, 234], [218, 214, 204], grade);
      g.fillStyle = softCol; ell(g, n.x - 0.5, n.y - 0.35, tr + 1.1); g.fill();
      g.fillStyle = shCol; ell(g, n.x - 1.6, n.y - 1.2, tr + 0.4); g.fill();
      g.fillStyle = face; ell(g, n.x, n.y, tr); g.fill();
      g.strokeStyle = plinth; g.lineWidth = 2.6; ell(g, n.x, n.y, tr - 2.2); g.stroke();
      g.strokeStyle = mixRgb([58, 42, 26], [27, 24, 36], grade); g.lineWidth = 1.4; ell(g, n.x, n.y, tr); g.stroke();
      icon(g, 'tower', n.x, n.y, tr * 0.62, '#1F2F5C');
      continue;
    }
    const r = drawSpaceR(n);
    // Soft contact shadow where each stone seat meets the map + upper-left cast shadow matching lower-right sun.
    g.fillStyle = softCol; ell(g, n.x - 0.5, n.y - 0.35, r + 1.1); g.fill();
    g.fillStyle = shCol; ell(g, n.x - 1.6, n.y - 1.2, r + 0.4); g.fill();
    if (n.type === 'trail') {
      if (n.steep) {
        // W6-S4-02 / LEGACY-CD-WF2-06: high-contrast dual-coded steep '2' badge (r = 9.2u < 10.5u) legible at Fit scale & grayscale.
        g.fillStyle = mixRgb([251, 246, 234], [238, 233, 220], grade); ell(g, n.x, n.y, r); g.fill();
        g.strokeStyle = '#8E3622'; g.lineWidth = 1.25; ell(g, n.x, n.y, r - 1.9); g.stroke();
        g.strokeStyle = '#132039'; g.lineWidth = 2.2; ell(g, n.x, n.y, r); g.stroke();
        g.fillStyle = '#132039'; g.font = '800 10px system-ui, -apple-system, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('2', n.x, n.y + 0.5);
        continue;
      }
      g.fillStyle = '#6b5139'; ell(g, n.x, n.y, r); g.fill();
      g.strokeStyle = '#f4e6c4'; g.lineWidth = 1.1; ell(g, n.x, n.y, r - 1.4); g.stroke();
      g.strokeStyle = INK; g.lineWidth = 1.1; ell(g, n.x, n.y, r); g.stroke();
      continue;
    }
    const cat = n.cat && CAT[n.cat];
    const face = n.type === 'cat' || n.type === 'landmark';
    const cold = n.type === 'vent' && isColdSpring(n.id);
    // Reserve brass/gold rims exclusively for the eight stamp landmarks; Start uses navy like trolley stops.
    const ring = cold ? '#1D6F9A' : n.type === 'vent' ? '#2A9D8F' : n.type === 'jury' ? '#9A2A1C' : '#1F2F5C';
    g.fillStyle = face ? cat.color : '#fbf6ea'; ell(g, n.x, n.y, r); g.fill();
    // a cream ring inside the ink edge; special spaces keep their coloured ring
    g.strokeStyle = face ? '#fbf3dd' : ring; g.lineWidth = face ? 1.5 : 2.2; ell(g, n.x, n.y, r - 2.3); g.stroke();
    if (n.type === 'landmark') {
      // Static high-contrast outer silhouette collar + four-notched brass rim so uncollected landmarks stand out
      // against warm roads, yellow Sports medallions, and Night streets at whole-map fit scale (W6-S2-09).
      g.save();
      g.translate(n.x, n.y); g.scale(1, SQ);
      if (dark) {
        g.strokeStyle = 'rgba(245,217,138,0.85)'; g.lineWidth = 1.2;
        g.beginPath(); g.arc(0, 0, r + 2.5, 0, Math.PI * 2); g.stroke();
      }
      g.strokeStyle = '#132039'; g.lineWidth = 2.8;
      g.beginPath(); g.arc(0, 0, r + 1.0, 0, Math.PI * 2); g.stroke();
      drawLandmarkRim(g, 0, 0, r - 2.4, { outerW: 5.0, innerW: 3.4, notch: 0.10, dark });
      g.strokeStyle = '#fbf3dd'; g.lineWidth = 1.1;
      g.beginPath(); g.arc(0, 0, r - 4.9, 0, Math.PI * 2); g.stroke();
      g.restore();
    } else {
      // Subtle lower-right light-facing bevel catch-light on non-landmark medallions.
      g.save();
      g.translate(n.x, n.y); g.scale(1, SQ);
      g.strokeStyle = rimLight; g.lineWidth = 1.15;
      g.beginPath(); g.arc(0, 0, r - 0.8, 0.08 * Math.PI, 0.56 * Math.PI); g.stroke();
      g.restore();
    }
    g.strokeStyle = INK; g.lineWidth = 1.5; ell(g, n.x, n.y, r); g.stroke();
    if (face) icon(g, cat.icon, n.x, n.y, r * 0.7, cat.ink);
    else icon(g, cold ? 'ripple' : (SPECIAL_ICON[n.type] || 'dot'), n.x, n.y, r * 0.6, cold ? '#1A5E84' : n.type === 'vent' ? '#1F7F74' : n.type === 'jury' ? '#9A2A1C' : '#1F2F5C');
  }
}

// ---------- camera ----------
// Backdrop centre: the board middle, or a focus point placed at `at` (0–1) of the screen height, clamped so
// the board (plus the ambient drift) always covers the screen.
function backdropCenter() {
  const f = view.backdropFocus; if (!f) return { x: BW / 2, y: BH / 2 };
  const s = baseScale(); const hw = view.w / 2 / s + 18, hh = view.h / 2 / s + 12;
  const cl = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(Math.max(v, lo), hi));
  return { x: cl(f.x, hw, BW - hw), y: cl(f.y - ((f.at ?? 0.5) - 0.5) * view.h / s, hh, BH - hh) };
}
export function setCameraMode(mode) { markDirty(); view.mode = mode; view.manual = false; }
export function clearManual() { if (view.manual) { view.manual = false; markDirty(); } }
export function setTravelOffer(offer, pan = false) {
  const prev = view.travelOffer;
  const offerChanged = (!prev && !!offer) || (!!prev && !offer) || (prev && offer && (
    prev.kind !== offer.kind || prev.from !== offer.from
    || prev.options.length !== offer.options.length
    || !prev.options.every((id, i) => id === offer.options[i])
  ));
  const same = !offerChanged && (!prev || (prev.selected === offer.selected && !!prev.panned === !!offer.panned));
  if (offerChanged && view.nudge) view.nudge = null;
  if (pan && offer) view.manual = false;
  if (!same) { view.travelOffer = offer; markDirty(); }
  else if (pan && offer) markDirty();
}
function followBiasY(focus, s) {
  if (!focus || focus.exact || view.backdrop || view.mode !== 'follow') return 0;
  // W6-S4-06: On shallow portrait phone viewports in Follow mode, bias target center slightly upward
  // in world space (8% of canvas height) near downtown/summit so Bathhouse Row plates clear #btn-zoom.
  if (view.w >= 600 || view.h >= 420 || (window.innerHeight || view.h) <= (window.innerWidth || view.w)) return 0;
  return focus.y <= 560 ? 0.08 * view.h / s : 0;
}
function camGoal(focus) {
  if (view.backdrop) return { ...backdropCenter(), z: 1 };
  if (view.mode === 'follow' && focus) {
    const z = followZoom();
    const s = baseScale() * z; const hw = (view.w - guardL() - guardR()) / 2 / s, hh = view.h / 2 / s;
    const cx = hw * 2 >= BW ? BW / 2 : Math.min(Math.max(focus.x, hw), BW - hw);
    const cy = hh * 2 >= BH ? BH / 2 : Math.min(Math.max(focus.y - followBiasY(focus, s), hh), BH - hh);
    return { x: cx, y: cy, z };
  }
  return { x: BW / 2, y: BH / 2, z: 1 };
}
// W6-S2-02: In Close-up ('follow') mode during a human's choose phase, if the focused/selected destination falls near
// or outside the visible canvas bounds when centered on the active traveler, bias view.focus smoothly just enough to
// bring that destination cleanly into view (zero edge arrows/markers, honoring LEGACY-CD-WF2-04).
function chooseFocus(active, trail) {
  const base = tokenPos(active);
  if (view.mode !== 'follow' || trail?.phase !== 'choose' || active.kind !== 'human' || !trail.dests?.length) return base;
  const d = trail.dests[previewIndex(trail)];
  const n = d ? NODES[d.node] : null;
  if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) return base;
  const s = baseScale() * followZoom();
  if (!(s > 0)) return base;
  const hw = (view.w - guardL() - guardR()) / 2 / s;
  const hh = view.h / 2 / s;
  const bc = camGoal(base);
  const r = spaceR(n);
  const tX = Math.min(hw * 0.3, Math.max(r + 8 / s, 18 / s));
  const tY = Math.min(hh * 0.3, Math.max(r * SQ + 8 / s, 18 / s));
  const offX = Math.abs(n.x - bc.x) > Math.max(0, hw - tX);
  const offY = Math.abs(n.y - bc.y) > Math.max(0, hh - tY);
  if (!offX && !offY) return base;
  const pX = Math.min(hw * 0.45, Math.max(r + 22 / s, 36 / s));
  const pY = Math.min(hh * 0.45, Math.max(r * SQ + 22 / s, 36 / s));
  const mx = Math.max(0, hw - pX), my = Math.max(0, hh - pY);
  const fx = offX ? Math.min(Math.max(bc.x, n.x - mx), n.x + mx) : bc.x;
  const fy = offY ? Math.min(Math.max(bc.y, n.y - my), n.y + my) : bc.y;
  return { x: fx, y: fy, exact: true };
}
export function snapCamera(focus) { markDirty(); const g = camGoal(focus || view.focus); Object.assign(view.cam, g); Object.assign(view.camTarget, g); }
export const camSettled = () => view.backdrop || Math.abs(view.cam.x - view.camTarget.x) < 0.5 && Math.abs(view.cam.y - view.camTarget.y) < 0.5 && Math.abs(view.cam.z - view.camTarget.z) < 0.003;

export function worldToScreen(x, y) { const s = baseScale() * view.cam.z; return [(x - view.cam.x) * s + midX(), (y - view.cam.y) * s + view.h / 2]; }
export function screenToWorld(x, y) { const s = baseScale() * view.cam.z; return [(x - midX()) / s + view.cam.x, (y - view.h / 2) / s + view.cam.y]; }

export function panBy(dx, dy) {
  const s = baseScale() * view.cam.z; view.manual = true; markDirty();
  view.camTarget.x = view.cam.x = Math.min(BW, Math.max(0, view.cam.x - dx / s));
  view.camTarget.y = view.cam.y = Math.min(BH, Math.max(0, view.cam.y - dy / s));
}

// ---------- tokens and animation ----------
export const MAX_PARTICLES = 120;
const DRAG_K = -60 * Math.log(0.98); // elapsed-time horizontal damping matching 0.98/frame at 60 Hz
const PARTICLE_POOL = Array.from({ length: MAX_PARTICLES }, () => ({
  _live: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 0, c: '', kind: 'spark', s: 2, rot: 0, g: 260, tag: 0, step: -1,
}));
let poolCursor = 0, moveTagSeq = 0;
function clearParticles() {
  for (let i = 0; i < view.particles.length; i++) view.particles[i]._live = false;
  view.particles.length = 0;
}
function retireObsolete(tag, keepStep = -999) {
  let w = 0;
  for (let i = 0; i < view.particles.length; i++) {
    const q = view.particles[i];
    if (q.tag === tag && q.step !== keepStep) { q._live = false; continue; }
    view.particles[w++] = q;
  }
  view.particles.length = w;
}
function spawnParticle(x, y, vx, vy, life, max, c, kind, s, rot = 0, g = 260, tag = 0, step = -1) {
  if (view.reduced) return null;
  let slot = null;
  if (view.particles.length < MAX_PARTICLES) {
    for (let n = 0; n < MAX_PARTICLES; n++) {
      const idx = (poolCursor + n) % MAX_PARTICLES;
      if (!PARTICLE_POOL[idx]._live) { slot = PARTICLE_POOL[idx]; slot._live = true; poolCursor = (idx + 1) % MAX_PARTICLES; break; }
    }
    if (slot) view.particles.push(slot);
  } else {
    let idx = view.particles.findIndex((p) => p.kind !== 'ring' && p.kind !== 'puff');
    if (idx < 0) idx = view.particles.findIndex((p) => p.kind !== 'ring');
    if (idx < 0) idx = 0;
    slot = view.particles.splice(idx, 1)[0];
    view.particles.push(slot);
  }
  if (!slot) return null;
  slot.x = x; slot.y = y; slot.vx = vx; slot.vy = vy; slot.life = life; slot.max = max;
  slot.c = c; slot.kind = kind; slot.s = s; slot.rot = rot; slot.g = g; slot.tag = tag; slot.step = step;
  markDirty();
  return slot;
}

export function tokenPos(p) {
  const id = Number.isInteger(p?.id) ? p.id : 0;
  if (!view.tok[id]) {
    const n = NODES[p?.node] || NODES[START];
    view.tok[id] = { x: n.x, y: n.y, lift: 0, sq: 0, lean: 0, warpScale: 1, owner: null, travelKind: null, poseSeq: 0 };
  }
  return view.tok[id];
}
function cancelActorAnims(id) {
  view.anims = view.anims.filter((a) => a.owner !== id);
  const tp = view.tok[id];
  if (tp) { tp.owner = null; tp.travelKind = null; tp.warpScale = 1; }
}
export function resetTokens() {
  view.tok = {}; view.anims = []; view.journey = null; clearParticles();
  view.bubble = null; view.nudge = null; view.tip = null; markDirty();
}
function plant(tp, node) {
  tp.lift = 0; tp.sq = 0; tp.lean = 0; tp.warpScale = 1;
  if (node) { tp.x = node.x; tp.y = node.y; }
  markDirty();
}
export function setReduced(on) {
  if (view.reduced === on) return;
  view.reduced = on; markDirty();
  if (!on) return;
  clearParticles(); view.anims = [];
  for (const tp of Object.values(view.tok)) { tp.owner = null; tp.travelKind = null; plant(tp); }
  // Keep just the contracted arrival. Held moves must wait for the next active frame.
  if (view.journey) view.journey.settle = true;
}
export function animate(dur, update, done, owner) {
  if (view.reduced || dur <= 0) { update(1); done && done(); return; }
  view.anims.push({ t: 0, dur, update, done, owner });
  markDirty();
}
export function finishAnims() {
  view.anims = [];
  for (const tp of Object.values(view.tok)) { tp.owner = null; tp.travelKind = null; plant(tp); }
  view.journey?.finish(true);
  Object.assign(view.cam, view.camTarget);
  markDirty();
}
export const isAnimating = () => !!view.journey || view.anims.length > 0;

// Distinct motion signatures per travel reason (W3-S5-04 / W4-S1-02):
// trolley stays low, Express travels briskly and directly, thermal rises high with steam,
// coldSpring skims low with water ripples (zero heat plume), warp contracts/reappears in ink,
// and summitReturn descends steadily to a weighted settle at the Grand Promenade trailhead.
const TRANSIT_PROFILE = {
  thermal: { dur: 680, height: 64, lean: 0.22, settleSq: 0.32 },
  coldSpring: { dur: 540, height: 14, lean: 0.12, settleSq: 0.26 },
  trolley: { dur: 520, height: 5, lean: 0.10, settleSq: 0.24 },
  express: { dur: 420, height: 24, lean: 0.20, settleSq: 0.30 },
  warp: { dur: 520, height: 18, lean: 0.14, settleSq: 0.28 },
  summitReturn: { dur: 620, height: 46, lean: 0.18, settleSq: 0.42 },
};
// Hop along the baked route (following each edge's curve), or one distinct transit matched to its cause.
export function moveAlong(p, path, done, { mode = 'walk', kind = mode, onHop, onLaunch, speed = 1 } = {}) {
  const tp = tokenPos(p);
  cancelActorAnims(p.id);
  const seq = (tp.poseSeq = (tp.poseSeq | 0) + 1);
  const journeyTag = ++moveTagSeq;
  tp.owner = 'move';
  tp.travelKind = kind;
  plant(tp, NODES[path[0]]);
  const steps = mode === 'jump' ? [path[path.length - 1]] : path.slice(1);
  let i = 0, prev = path[0], landed = -1, launched = false;
  function launch() {
    if (launched || !steps.length) return;
    launched = true;
    onLaunch?.(steps[0]);
  }
  function contact(index) {
    if (landed === index) return;
    landed = index;
    if (kind === 'coldSpring') rippleBurst(tp.x, tp.y, journeyTag, index);
    else if (kind === 'thermal') {
      dust(tp.x, tp.y, journeyTag, index); ring(tp.x, tp.y, 'rgba(235,248,248,0.95)', journeyTag, index);
      for (let m = 0; m < 6; m++) spawnParticle(tp.x + (m - 2.5) * 2.5, tp.y - 6, (m - 2.5) * 6, -24 - (m % 3) * 8, 0, 0.55, 'rgba(242,248,248,0.85)', 'puff', 2.4, 0, -25, journeyTag, index);
    } else {
      dust(tp.x, tp.y, journeyTag, index); ring(tp.x, tp.y, kind === 'warp' ? 'rgba(91,74,139,0.92)' : undefined, journeyTag, index);
    }
    onHop?.(steps[index]);
  }
  const journey = view.journey = {
    owner: p.id,
    kind,
    finish(skipped = false) {
      if (view.journey !== journey) return;
      view.journey = null;
      if (tp.poseSeq === seq) { tp.owner = null; tp.travelKind = null; }
      plant(tp, NODES[path[path.length - 1]]);
      if (skipped) retireObsolete(journeyTag, steps.length - 1);
      launch();
      if (steps.length) contact(steps.length - 1);
      done();
    },
  };
  if (view.reduced) return journey.finish();
  if (kind === 'warp') ring(tp.x, tp.y, 'rgba(91,74,139,0.92)', journeyTag, -1);
  else if (kind === 'coldSpring') rippleBurst(tp.x, tp.y, journeyTag, -1);
  launch();
  const hop = () => {
    if (i >= steps.length) return journey.finish();
    const to = steps[i]; const from = { x: tp.x, y: tp.y };
    const pts = mode === 'jump' ? [[from.x, from.y], [NODES[to].x, NODES[to].y]] : edgePts(prev, to);
    const seg = []; let L = 0; for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); seg.push(d); L += d; }
    const prof = TRANSIT_PROFILE[kind];
    const dur = (prof ? prof.dur : mode === 'jump' ? 700 : Math.max(170, Math.min(320, L * 4.2))) * speed;
    const height = prof ? prof.height : mode === 'jump' ? 64 : 8 + Math.min(10, L * 0.12);
    const leanMax = Math.min(0.22, prof ? prof.lean : mode === 'jump' ? 0.22 : 0.14);
    const settleSq = prof ? prof.settleSq : 0.3;
    const dir = Math.sign(NODES[to].x - from.x) || 1;
    animate(dur, (phase) => {
      if (tp.poseSeq !== seq) return;
      // Load (phase < 0.1) and release (phase >= 0.88) only on support. A planted foot owns the contact cue.
      const k = Math.max(0, Math.min(1, (phase - 0.1) / 0.78));
      let e = easeInOut(k);
      let warpScale = 1;
      if (kind === 'express') {
        e = 1 - (1 - k) * (1 - k); // brisk, committed direct flight
      } else if (kind === 'warp') {
        if (k < 0.45) {
          const u = k / 0.45;
          e = 0.08 * u;
          warpScale = lerp(1, 0.22, u * u);
        } else if (k <= 0.55) {
          e = lerp(0.08, 0.92, (k - 0.45) / 0.10);
          warpScale = 0.22;
        } else {
          const u = (k - 0.55) / 0.45;
          e = 0.92 + 0.08 * u;
          warpScale = lerp(0.22, 1, 1 - (1 - u) * (1 - u));
        }
      }
      let s = e * L, j = 0;
      while (j < seg.length - 1 && s > seg[j]) { s -= seg[j]; j++; }
      const f = seg[j] ? Math.min(1, s / seg[j]) : 1;
      tp.x = lerp(pts[j][0], pts[j + 1][0], f); tp.y = lerp(pts[j][1], pts[j + 1][1], f);
      let air = 0;
      if (k > 0 && k < 1) {
        const base = Math.sin(Math.PI * k);
        if (kind === 'thermal') air = Math.pow(base, 0.8);
        else if (kind === 'summitReturn') air = Math.min(1.08, base * (1.18 - 0.36 * k));
        else air = base;
      }
      tp.lift = Math.max(0, air * height);
      tp.warpScale = k > 0 && k < 1 ? warpScale : 1;
      // Positive compression strictly on grounded support (k === 0 or k === 1); stretch/neutral only while airborne.
      tp.sq = k === 0 ? 0.4 * Math.sin(Math.PI * phase / 0.1)
        : k === 1 ? settleSq * Math.sin(Math.PI * (1 - phase) / 0.12)
          : -Math.min(1, air) * (kind === 'trolley' ? 0.12 : 0.45);
      tp.lean = Math.max(-0.22, Math.min(0.22, Math.min(1, air) * dir * leanMax));
      if (k === 1) contact(i);
    }, () => {
      if (tp.poseSeq !== seq) return;
      plant(tp, NODES[to]); prev = to; i++; hop();
    }, p.id);
  };
  hop();
}

// a ring that spreads across the stone seat where a token lands
function ring(x, y, c = 'rgba(255,248,226,0.95)', tag = 0, step = -1) { spawnParticle(x, y, 0, 0, 0, 0.45, c, 'ring', 9, 0, 0, tag, step); }

function dust(x, y, tag = 0, step = -1) {
  if (view.reduced) return;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    spawnParticle(x + Math.cos(a) * 6, y + Math.sin(a) * 6 * SQ, Math.cos(a) * 26, Math.sin(a) * 12 - 6, 0, 0.35, 'rgba(235,225,200,0.8)', 'puff', 2.2, 0, 0, tag, step);
  }
}

// S1-08 / W3-S5-04: a missed answer. The token leans on its planted foot (lift === 0, |lean| <= 0.20, skipped under reduced motion).
// Any subsequent travel immediately supersedes this pose owner without firing stale resets.
export function slump(p, cold = false) {
  view.fx.slump++; if (cold) view.fx.chill++;
  if (view.reduced) return;
  const tp = tokenPos(p);
  cancelActorAnims(p.id);
  const seq = (tp.poseSeq = (tp.poseSeq | 0) + 1);
  tp.owner = 'slump';
  tp.travelKind = null;
  tp.lift = 0;
  tp.warpScale = 1;
  animate(420, (k) => {
    if (tp.poseSeq !== seq) return;
    const w = Math.sin(Math.PI * k);
    tp.lift = 0;
    tp.sq = 0.8 * w;
    tp.lean = -0.2 * w;
  }, () => {
    if (tp.poseSeq !== seq) return;
    tp.owner = null;
    plant(tp);
  }, p.id);
  if (!cold) return;
  for (let i = 0; i < 9; i++) spawnParticle(tp.x + (i - 4) * 2.2, tp.y - 8, (i - 4) * 5, -22 - (i % 3) * 8, 0, 0.8 + (i % 3) * 0.15, i % 2 ? 'rgba(176,206,232,0.9)' : 'rgba(214,228,240,0.85)', 'puff', 2.6, 0, -30);
}

export function rippleBurst(x, y, tag = 0, step = -1) {
  if (view.reduced) return;
  for (let i = 0; i < 2; i++) {
    spawnParticle(x, y, 0, 0, -i * 0.12, 0.55, i ? 'rgba(158,216,232,0.92)' : 'rgba(29,111,154,0.92)', 'ring', 10 + i * 3, 0, 0, tag, step);
  }
}

export function burst(x, y, colors, n = 26, kind = 'spark') {
  if (view.reduced) return;
  const r = makeRng((x * 31 + y * 17 + view.time) | 0);
  for (let i = 0; i < n; i++) {
    const a = r.next() * Math.PI * 2, sp = 60 + r.next() * 160;
    spawnParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - (kind === 'confetti' ? 120 : 40), 0, 0.9 + r.next() * 0.8, colors[i % colors.length], kind, 2 + r.next() * 3, r.next() * 6, 260);
  }
}

// ---------- frame ----------
// S6-11: with reduced motion nothing on the board moves by itself, so an idle screen is not redrawn every other frame. It is redrawn at once when anything
// animates, is shown or changes (busy, dirty, stale revision), and otherwise every IDLE_REDRAW_S as a safety net for a change that did not say so.
export const IDLE_REDRAW_S = 0.5;
export function frame(dt, st, held = false) {
  if (document.hidden || view.lost) return;
  if (!held && view.journey?.settle) view.journey.finish();
  if (!held) view.time += dt;
  if (!held) for (const a of view.anims.slice()) {
    if (!view.anims.includes(a)) continue;
    a.t += dt * 1000;
    const k = Math.min(1, a.t / a.dur);
    a.update(k);
    if (k >= 1) {
      const idx = view.anims.indexOf(a);
      if (idx < 0) continue;
      view.anims.splice(idx, 1);
      a.done && a.done();
    }
  }
  stepDusk(st, held ? 0 : dt);
  const trail = st && st.trail;
  const active = trail && st.mode === 'trail' && !view.backdrop ? trail.players[trail.turn] : null;
  const previewNode = view.travelOffer && !view.backdrop && view.travelOffer.selected != null ? NODES[view.travelOffer.selected] : null;
  view.focus = previewNode || (active ? chooseFocus(active, trail) : null);
  if (!view.manual) Object.assign(view.camTarget, camGoal(view.focus));
  const k = view.reduced ? 1 : (held && !view.travelOffer) ? 0 : Math.min(1, dt * 5);
  view.cam.x = lerp(view.cam.x, view.camTarget.x, k); view.cam.y = lerp(view.cam.y, view.camTarget.y, k); view.cam.z = lerp(view.cam.z, view.camTarget.z, k);
  if (view.backdrop && !view.reduced) { const f = backdropCenter(); view.cam.x = f.x + Math.sin(view.time * 0.05) * 16; view.cam.y = f.y + Math.cos(view.time * 0.04) * 10; }
  // With only ambient motion (steam, backdrop drift, the active token's bob) a 30 fps redraw is enough;
  // tweens, particles, camera moves, pending revisions and destination pulses draw every frame.
  const t = st && st.trail;
  const liveTrail = t && st.mode === 'trail' && !view.backdrop ? t : null;
  if (view.nudge && !nudgeValid(view.nudge, liveTrail)) { view.nudge = null; markDirty(); }
  const pulsing = !!liveTrail && (['choose', 'warp'].includes(t.phase) || !!view.travelOffer);
  const stale = view.dirty || (view.paintedRev | 0) < (view.rev | 0);
  const busy = view.anims.length || view.particles.length || !camSettled() || (pulsing && !view.reduced && !held) || stale || view.bubble || view.tip || view.nudge;
  view.odd = !view.odd;
  if (view.reduced && !busy) { view.idleFor = (view.idleFor || 0) + dt; if (view.idleFor < IDLE_REDRAW_S) return; }
  view.idleFor = 0;
  if (busy || view.odd || view.reduced) {
    const paintRev = view.rev | 0;
    view.draws = (view.draws | 0) + 1;
    draw(st, dt + (busy ? 0 : view.lastSkip || 0), held);
    view.lastSkip = 0;
    view.paintedRev = paintRev;
    view.dirty = (view.paintedRev | 0) < (view.rev | 0);
  } else view.lastSkip = dt;
}

// W6-S6-01: lightweight viewport-sized directional twilight/lantern pass during Dusk transitions while
// ensureCache() rebakes are coalesced until settle (zero offscreen allocations, zero shadowBlur,
// honoring LEGACY-CD-WF3-02 and LEGACY-CD-WF3-04). Uses non-overlapping directional bands (1.0x pixel fill)
// rather than a full-viewport per-pixel linearGradient shader so software 2x rendering stays smooth.
function drawDuskGlide(ctx, liveGrade, bakedGrade) {
  const delta = liveGrade - bakedGrade;
  if (Math.abs(delta) < 0.004) return;
  const [wx0, wy0] = screenToWorld(0, 0);
  const [wx1, wy1] = screenToWorld(view.w, view.h);
  const x0 = Math.max(0, Math.min(BW, wx0)), y0 = Math.max(0, Math.min(BH, wy0));
  const x1 = Math.max(0, Math.min(BW, wx1)), y1 = Math.max(0, Math.min(BH, wy1));
  if (x1 <= x0 || y1 <= y0) return;
  const bands = 16;
  const stepY = (y1 - y0) / bands;
  ctx.save();
  if (delta > 0) {
    const d = Math.min(1, delta);
    const golden = Math.max(0, 1 - Math.abs(2 * liveGrade - 1));
    const nightMix = Math.max(0, Math.min(1, (liveGrade - 0.50) / 0.35));
    const topStop = [14, 20, 52, 0.54 * d + 0.10 * golden * d];
    const midStop = [20, 26, 56, 0.38 * d];
    const botStop = [
      48 + (24 - 48) * nightMix,
      46 + (32 - 46) * nightMix,
      62 + (64 - 62) * nightMix,
      (0.16 * d) * (1 - nightMix) + (0.34 * d) * nightMix,
    ];
    for (let i = 0; i < bands; i++) {
      const sy0 = y0 + i * stepY;
      const sy1 = i === bands - 1 ? y1 : y0 + (i + 1) * stepY;
      const u = Math.max(0, Math.min(1, ((sy0 + sy1) * 0.5) / BH));
      ctx.fillStyle = u <= 0.55 ? mixRgba(topStop, midStop, u / 0.55) : mixRgba(midStop, botStop, (u - 0.55) / 0.45);
      ctx.fillRect(x0, sy0, x1 - x0, sy1 - sy0);
    }
  } else {
    const lift = Math.min(0.45, -delta);
    const topStop = [232, 216, 184, 0.12 * lift];
    const botStop = [255, 232, 176, 0.28 * lift];
    for (let i = 0; i < bands; i++) {
      const sy0 = y0 + i * stepY;
      const sy1 = i === bands - 1 ? y1 : y0 + (i + 1) * stepY;
      const u = Math.max(0, Math.min(1, ((sy0 + sy1) * 0.5) / BH));
      ctx.fillStyle = mixRgba(topStop, botStop, u);
      ctx.fillRect(x0, sy0, x1 - x0, sy1 - sy0);
    }
  }
  const tt = towerTopY();
  if (tt && liveGrade >= 0.4) {
    const liveLantern = Math.min(1, (liveGrade - 0.35) / 0.65);
    const bakedLantern = bakedGrade >= 0.4 ? Math.min(1, (bakedGrade - 0.35) / 0.65) : 0;
    const addLantern = Math.max(0, liveLantern - bakedLantern);
    if (addLantern > 0.02) {
      const [tx, ty] = tt;
      if (tx + 78 >= x0 && tx - 78 <= x1 && ty + 78 >= y0 && ty - 78 <= y1) {
        ctx.beginPath();
        ctx.rect(x0, y0, x1 - x0, y1 - y0);
        ctx.clip();
        const lg = ctx.createRadialGradient(tx, ty, 3, tx, ty, 78);
        lg.addColorStop(0, `rgba(255,214,132,${(0.24 * addLantern).toFixed(3)})`);
        lg.addColorStop(0.45, `rgba(255,176,84,${(0.09 * addLantern).toFixed(3)})`);
        lg.addColorStop(1, 'rgba(255,176,84,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(tx, ty, 78, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

// Fill the visible portion of rect [rx, ry, rw, rh] outside the opaque board cutout [ix0, iy0, ix1, iy1]
// so software 2x rendering skips millions of occluded pixels behind view.cache every frame.
function fillOutside(ctx, rx, ry, rw, rh, ix0, iy0, ix1, iy1) {
  const r1 = rx + rw, b1 = ry + rh;
  const cx0 = Math.max(rx, ix0), cy0 = Math.max(ry, iy0);
  const cx1 = Math.min(r1, ix1), cy1 = Math.min(b1, iy1);
  if (cx1 <= cx0 || cy1 <= cy0) { ctx.fillRect(rx, ry, rw, rh); return; }
  if (cy0 > ry) ctx.fillRect(rx, ry, rw, cy0 - ry);
  if (b1 > cy1) ctx.fillRect(rx, cy1, rw, b1 - cy1);
  if (cx0 > rx) ctx.fillRect(rx, cy0, cx0 - rx, cy1 - cy0);
  if (r1 > cx1) ctx.fillRect(cx1, cy0, r1 - cx1, cy1 - cy0);
}

export const PRINT_INSET = 12;
function draw(st, dt, held = false) {
  const { ctx, dpr } = view; const T = view.T;
  ensureCache();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = baseScale() * view.cam.z;
  const [x0, y0] = worldToScreen(0, 0), [x1, y1] = worldToScreen(BW, BH);
  const ix0 = x0 + 1, iy0 = y0 + 1, ix1 = x1 - 1, iy1 = y1 - 1;
  ctx.fillStyle = table(ctx);
  if (ix0 <= 0 && iy0 <= 0 && ix1 > 0 && iy1 > 0) ctx.fillRect(0, 0, 0, 0);
  fillOutside(ctx, 0, 0, view.w, view.h, ix0, iy0, ix1, iy1);
  if (!view.backdrop) {   // board edge: thickness, a drop shadow, then a thin brass bevel
    // soft shadow from stacked translucent rects (shadowBlur on a full-screen rect costs ~15 fps)
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 4; i >= 1; i--) fillOutside(ctx, x0 - i * 2, y0 - i * 1.5 + 6, x1 - x0 + i * 4, y1 - y0 + i * 3 + 4, ix0, iy0, ix1, iy1);
    ctx.fillStyle = view.theme === 'dark' ? '#1d1a14' : '#5a4630';
    fillOutside(ctx, x0 - 4, y0 - 4, x1 - x0 + 8, y1 - y0 + 12, ix0, iy0, ix1, iy1);
  }
  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (midX() - view.cam.x * s), dpr * (view.h / 2 - view.cam.y * s));
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(view.cache, 0, 0, BW, BH);
  if (view.duskOn && view.theme !== 'dark' && view.duskGliding) drawDuskGlide(ctx, view.duskA, view.duskStep);
  const trail = st && st.mode === 'trail' && !view.backdrop ? st.trail : null;
  const active = trail ? trail.players[trail.turn] : null;
  const el = active && stampCount(active) >= trail.target;
  const tt = towerTopY();
  if (el && tt) towerGlow(ctx, tt, view.reduced ? 0.8 : 0.6 + 0.4 * Math.sin(view.time * 4));
  // Clip all ambient scenery (sky, clouds, birds, lakes, figures) strictly inside the inner printed border (x/y = 10).
  ctx.save(); ctx.beginPath(); ctx.rect(PRINT_INSET, PRINT_INSET, BW - PRINT_INSET * 2, BH - PRINT_INSET * 2); ctx.clip();
  drawAmbient(ctx, dt);
  ctx.restore();
  drawSteam(ctx);
  stepParticles(held ? 0 : dt);
  if (trail) {
    const grade = view.theme === 'dark' ? 1 : view.duskOn ? Math.max(view.duskStep, view.duskA) : 0;
    const chooseOpen = trail.phase === 'choose' && !view.travelOffer;
    const chooseAlpha = chooseOpen ? syncDestAlpha(trail) : 0;
    if (!chooseOpen) { view.destSig = ''; view.ringFirst = null; view.ringAlpha = 0; }
    const offerAlpha = view.travelOffer || (trail.phase === 'warp' && trail.pending) ? 1 : chooseAlpha;
    const scrimAlpha = grade < 0.35 && offerAlpha > 0 ? +(0.14 * offerAlpha).toFixed(4) : 0;
    view.choiceScrim = scrimAlpha;
    if (scrimAlpha > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(PRINT_INSET, PRINT_INSET, BW - PRINT_INSET * 2, BH - PRINT_INSET * 2);
      for (const pb of view.plateBoxes || []) ctx.rect(pb.x - pb.w / 2, pb.y - pb.h / 2, pb.w, pb.h);
      ctx.clip('evenodd');
      ctx.fillStyle = `rgba(28,22,14,${scrimAlpha})`;
      ctx.fillRect(PRINT_INSET, PRINT_INSET, BW - PRINT_INSET * 2, BH - PRINT_INSET * 2);
      ctx.restore();
    }
    drawTrailGate(ctx, !!el);
    if (chooseOpen) drawDests(ctx, trail, chooseAlpha);
    if (view.travelOffer) drawTravelOffer(ctx, view.travelOffer, active);
    else if (trail.phase === 'warp' && trail.pending) drawTargets(ctx, trail.pending.options);
    if (view.nudge) { if (nudgeValid(view.nudge, trail)) drawNudge(ctx); else view.nudge = null; }
    drawParticleLayer(ctx, 'ground');
    drawTokens(ctx, trail, T);
    drawParticleLayer(ctx, 'air');
    drawTravelMarks(ctx, trail, active, s);
  } else {
    view.choiceScrim = 0; view.ringAlpha = 0; view.destSig = ''; view.ringFirst = null;
    view.nudge = null; view.trailGate = null;
    drawParticleLayer(ctx, 'ground');
    drawParticleLayer(ctx, 'air');
  }
  if (view.bubble && trail) drawBubble(ctx, dpr, trail, T); else view.bubbleBox = null;
  if (view.tip && !view.backdrop) drawTip(ctx, dpr); else view.tipBox = null;
}

const cl = (v, a, b) => v < a ? a : v > b ? b : v;
function paintCall(c, dpr, txt, sx, sy, o) {
  const { gl, gr, w: vw, h: vh, zoomBox: z } = view, fs = o.fs, lh = fs + 3, pd = o.pd, dk = view.theme === 'dark';
  c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.textAlign = 'left'; c.textBaseline = 'top';
  c.font = `600 ${fs}px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`;
  const mt = s => c.measureText(s).width, iw = Math.max(120, Math.min(o.mw, vw - gl - gr - 16)) - pd * 2;
  const ls = []; let u = '';
  const ad = (w, d) => { const n = u ? u + d + w : w; if (u && mt(n) > iw) { ls.push(u); u = w; } else u = n; };
  for (const t of txt.split(' · ')) {
    if (mt(t) <= iw) ad(t, ' · ');
    else { if (u) { ls.push(u); u = ''; } for (const w of t.split(' ')) ad(w, ' '); }
  }
  if (u) ls.push(u);
  const w = Math.ceil(Math.max(...ls.map(mt))) + pd * 2, h = ls.length * lh + o.py;
  const lx = gl + 8, rx = Math.max(lx, vw - gr - 8 - w), by = Math.max(8, vh - 8 - h), cx = cl(sx - w / 2, lx, rx);
  const av = o.av, cs = [[cx, sy - o.up - h, 0], [cx, sy + o.dn, 8]];
  if (z) { const l = z.l - w - 2, b = z.b + 2; cs.push([l, sy - o.up - h, 4], [l, sy + o.dn, 12], [cx, Math.max(b, sy + o.dn), 10], [cx, b, 14], [l, 8, 16]); }
  if (av) cs.push([av.l - w - 4, sy - h / 2, 18], [av.r + 4, sy - h / 2, 18]);
  const ov = (x, y, q) => q ? Math.max(0, Math.min(x + w, q.r) - Math.max(x, q.l)) * Math.max(0, Math.min(y + h, q.b) - Math.max(y, q.t)) : 0;
  let x = lx, y = 8, lo = 1e18;
  for (const [a, b, p] of cs) {
    const px = cl(a, lx, rx), py = cl(b, 8, by), k = ov(px, py, z) * 1e6 + ov(px, py, av) * 1e3 + p + Math.abs(px + w / 2 - sx) * .05 + Math.abs(py - b) * 2;
    if (k < lo) { lo = k; x = Math.round(px); y = Math.round(py); }
  }
  if (o.a != null) c.globalAlpha = o.a;
  c.fillStyle = dk ? '#2a2433' : '#FBF6EA'; c.strokeStyle = o.st || (dk ? '#E8DFCC' : '#1F2F5C'); c.lineWidth = o.lw;
  roundRect(c, x, y, w, h, o.r); c.fill(); c.stroke();
  let tl = 'none';
  if (o.tail) {
    const tx = cl(sx, x + 12, x + w - 12);
    if (y + h <= sy - 4) tl = 'down'; else if (y >= sy + 4) tl = 'up';
    if (tl !== 'none') {
      const y0 = tl === 'down' ? y + h : y, d = tl === 'down' ? 1 : -1;
      c.beginPath(); c.moveTo(tx - 6, y0 - d); c.lineTo(tx, y0 + 7 * d); c.lineTo(tx + 6, y0 - d); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(tx - 6, y0); c.lineTo(tx, y0 + 7 * d); c.lineTo(tx + 6, y0); c.stroke();
    }
  }
  c.fillStyle = dk ? '#E8DFCC' : '#1F2F5C';
  ls.forEach((l, i) => c.fillText(l, x + pd, y + o.py / 2 + 1 + i * lh));
  c.restore();
  return { x, y, w, h, lines: ls, innerW: w - pd * 2, fontSize: fs, tail: tl };
}

// A speech bubble over a pawn (S4-01): one at a time, a few seconds, then gone. It is words, so reduced motion keeps it but skips the fade.
const BUBBLE_S = 3.6;
export function say(p, text) { view.bubble = { id: p.id, text, at: view.time }; markDirty(); }
function drawBubble(ctx, dpr, trail, T) {
  const b = view.bubble; const age = view.time - b.at;
  const p = trail.players.find((x) => x.id === b.id);
  if (age > BUBBLE_S || !p) { view.bubble = null; return; }
  if (view.stageCovered) return;
  const tp = tokenPos(p); const [sx, sy] = worldToScreen(tp.x, tp.y - (tp.lift || 0));
  const s = baseScale() * view.cam.z;
  ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.textAlign = 'left';
  ctx.font = '600 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const maxW = Math.min(210, view.w - 28); const words = b.text.split(' '); const lines = []; let cur = '';
  for (const w of words) { const next = cur ? cur + ' ' + w : w; if (cur && ctx.measureText(next).width > maxW - 16) { lines.push(cur); cur = w; } else cur = next; }
  lines.push(cur);
  const lw = Math.max(...lines.map((l) => ctx.measureText(l).width)); const w = Math.ceil(lw) + 16, h = lines.length * 16 + 12;
  const lift = Math.max(30, TOK.r * s * 2.6);
  const x = Math.max(8, Math.min(view.w - 8 - w, sx - w / 2)); const y = Math.max(8, sy - lift - h);
  ctx.globalAlpha = view.reduced ? 1 : Math.max(0, Math.min(1, age / 0.15, (BUBBLE_S - age) / 0.4));
  const dark = view.theme === 'dark';
  ctx.fillStyle = dark ? '#2a2433' : '#FBF6EA'; ctx.strokeStyle = p.color === '#F4F1EA' ? '#8C877C' : p.color; ctx.lineWidth = 2.5;
  roundRect(ctx, x, y, w, h, 9); ctx.fill(); ctx.stroke();
  const tx = Math.max(x + 12, Math.min(x + w - 12, sx));
  ctx.beginPath(); ctx.moveTo(tx - 6, y + h - 1); ctx.lineTo(tx, y + h + 7); ctx.lineTo(tx + 6, y + h - 1); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(tx - 6, y + h); ctx.lineTo(tx, y + h + 7); ctx.lineTo(tx + 6, y + h); ctx.stroke();
  ctx.fillStyle = dark ? '#E8DFCC' : '#1F2F5C'; ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, x + 8, y + 7 + i * 16));
  ctx.restore();
}

let TABLE = null;
function table(ctx) {
  const dark = view.theme === 'dark'; const key = dark ? 'd' : 'l';
  if (TABLE && TABLE.key === key) return TABLE.pat;
  const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d');
  g.fillStyle = dark ? '#121019' : '#4a3a28'; g.fillRect(0, 0, 96, 96);
  const r = makeRng(5);
  for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(${dark ? '255,255,255' : '255,230,190'},${0.02 + r.next() * 0.05})`; g.lineWidth = 0.6 + r.next(); const y = r.next() * 96; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(32, y + (r.next() - 0.5) * 6, 64, y + (r.next() - 0.5) * 6, 96, y); g.stroke(); }
  TABLE = { key, pat: ctx.createPattern(c, 'repeat') }; return TABLE.pat;
}
function towerGlow(ctx, [x, y], k) {
  const g = ctx.createRadialGradient(x, y, 2, x, y, 34);
  g.addColorStop(0, `rgba(255,226,140,${0.75 * k})`); g.addColorStop(1, 'rgba(255,226,140,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 34, 0, 7); ctx.fill();
}

// Static mountain-threshold emblem at the 6->60 gate: closed padlock when locked, open brass gate/chevron when qualified.
function drawTrailGate(ctx, open) {
  const pts = edgePts(TRAILHEAD, SPUR_ENTRY);
  if (!pts.length) return;
  const mid = pts[Math.floor(pts.length / 2)];
  const x = mid[0], y = mid[1];
  view.trailGate = { x, y, open: !!open, promoted: !!open };
  const dark = view.theme === 'dark';
  ctx.save();
  ctx.translate(x, y);
  if (open) {
    ctx.strokeStyle = dark ? 'rgba(245,214,128,0.62)' : 'rgba(196,139,34,0.55)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, 0, 11.2, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = open ? (dark ? '#2B2316' : '#FBF6EA') : (dark ? '#252736' : '#EAE4D6');
  ctx.strokeStyle = open ? (dark ? '#E5B44A' : '#8A5A14') : (dark ? '#9CA6BC' : '#3B4458');
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(0, 0, open ? 8.8 : 8.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  const ink = open ? (dark ? '#F5D680' : '#5A3808') : (dark ? '#E4E8F2' : '#1F2F5C');
  ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (open) {
    // Open arch/chevron pointing uphill from 6 toward 60
    ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.moveTo(-3.6, 1.4); ctx.lineTo(0, -3.2); ctx.lineTo(3.6, 1.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-3.6, 4.4); ctx.lineTo(0, 0.2); ctx.lineTo(3.6, 4.4); ctx.stroke();
  } else {
    // Closed padlock silhouette (shackle + body + keyhole)
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, -1.6, 2.5, Math.PI, 0); ctx.stroke();
    ctx.fillRect(-3.6, -1.2, 7.2, 5.4);
    ctx.fillStyle = dark ? '#252736' : '#EAE4D6';
    ctx.beginPath(); ctx.arc(0, 1.4, 1.0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function strokePath(ctx, path) {
  ctx.beginPath(); let first = true;
  for (let i = 1; i < path.length; i++) {
    for (const [x, y] of edgePts(path[i - 1], path[i])) { if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y); }
  }
  ctx.stroke();
}

// S1-09: a person's roll has a beat of suspense: the rings of the places to stop show after DEST_DELAY_S, fading in over DEST_FADE_S, so the needle and the
// roll sound land first. The list is in the panel at once and a tap, key or click works at once: only the rings on the board wait. Not for a computer's roll,
// and not with reduced motion. (Was: the rings were there in the same frame as the roll.)
export const DEST_DELAY_S = 0.25, DEST_FADE_S = 0.15;
export const destAlpha = (age) => Math.max(0, Math.min(1, (age - DEST_DELAY_S) / DEST_FADE_S));
function syncDestAlpha(trail) {
  const sig = [trail.round, trail.turn, trail.rollSeq || 0, trail.roll, trail.rerolled ? 1 : 0, ...trail.dests.map((d) => d.node)].join(',');
  if (view.destSig !== sig) { view.destSig = sig; view.destAt = view.time; view.ringFirst = null; }
  const waits = !view.reduced && trail.players[trail.turn].kind === 'human';
  const alpha = waits ? destAlpha(view.time - view.destAt) : 1;
  view.ringAlpha = alpha; if (view.ringFirst === null) view.ringFirst = alpha;
  return alpha;
}
function drawDests(ctx, trail, alpha = syncDestAlpha(trail)) {
  if (alpha <= 0) return;
  ctx.save(); ctx.globalAlpha *= alpha;
  drawDestRings(ctx, trail);
  ctx.restore();
}
function drawDestRings(ctx, trail) {
  const p = trail.players[trail.turn];
  const index = previewIndex(trail);
  const sel = trail.dests[index];
  const pc = p.color === '#F4F1EA' ? '#1F2A24' : p.color;
  if (sel) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 6.5; strokePath(ctx, sel.path);
    ctx.strokeStyle = pc; ctx.lineWidth = 3.6; ctx.setLineDash([1.5, 6.5]); ctx.lineDashOffset = view.reduced ? 0 : -view.time * 18; strokePath(ctx, sel.path);
    ctx.restore();
  }
  trail.dests.forEach((d, i) => { const n = NODES[d.node]; if (n) choiceRing(ctx, n, i === index); });
}

const CHOICE_INK = '#132039', CHOICE_PAPER = '#fffaf0';
function choiceRing(ctx, n, selected) {
  const s = baseScale() * view.cam.z;
  const pulse = view.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(view.time * 6);
  // Reserve the medallion face. Only the perimeter moves, never its number.
  const r = spaceR(n) + (4.5 + pulse * 1.8 + (selected ? 2 : 0)) / s;
  ell(ctx, n.x, n.y, r);
  ctx.strokeStyle = CHOICE_INK; ctx.lineWidth = (selected ? 6.5 : 5) / s; ctx.stroke();
  ctx.strokeStyle = CHOICE_PAPER; ctx.lineWidth = (selected ? 3 : 1.8) / s; ctx.stroke();
}
function previewIndex(trail) {
  const focus = document.activeElement;
  return focus?.dataset.act === 'route' ? trail.dests.findIndex(d => d.node === +focus.dataset.arg) : trail.sel;
}
function drawTargets(ctx, ids) {
  const focus = document.activeElement;
  const selected = focus?.matches('[data-act=warp],[data-act=route]') ? Number(focus.dataset.arg) : -1;
  for (const id of ids) { const n = NODES[id]; if (n) choiceRing(ctx, n, id === selected); }
}
// One temporary curved link from the active traveler to the single inspected Trolley/Warp stop (no idle web).
function drawTravelOffer(ctx, offer, active) {
  const from = NODES[offer.from];
  const sel = offer.selected != null ? NODES[offer.selected] : null;
  if (from && sel && from !== sel) {
    const mx = (from.x + sel.x) / 2;
    const my = (from.y + sel.y) / 2 - Math.min(72, Math.max(24, Math.hypot(sel.x - from.x, sel.y - from.y) * 0.18));
    const linkCol = offer.kind === 'warp' ? '#5B4A8B' : (active && active.color !== '#F4F1EA' ? active.color : '#1F2F5C');
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo(mx, my, sel.x, sel.y);
    ctx.strokeStyle = 'rgba(255,250,240,0.92)'; ctx.lineWidth = 6.2; ctx.stroke();
    ctx.strokeStyle = linkCol; ctx.lineWidth = 3.2; ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = view.reduced ? 0 : -view.time * 20;
    ctx.stroke();
    ctx.restore();
  }
  for (const id of offer.options) { const n = NODES[id]; if (n) choiceRing(ctx, n, id === offer.selected); }
}

// Screen-space tickets and earned ticks share one set of occupied rectangles.
// Use the near edge of the rim first, then try the other quadrants around a pawn.
const SLOT_DIRS = [[1,-1],[-1,-1],[1,1],[-1,1],[1,0],[-1,0],[0,-1],[0,1]];
function fitTicket(center, size, extent) {
  if (center <= -size || center >= extent + size) return center;
  return Math.min(Math.max(size, center), extent - size);
}
function markSlot(x, y, rx, size, boxes) {
  let best, least = Infinity;
  const consider = (a, b, extra = 0) => {
    let cost = a < size || b < size || a > view.w - size || b > view.h - size ? 1e5 : 0;
    for (const box of boxes) {
      const w = Math.max(0, Math.min(a + size, box.r) - Math.max(a - size, box.l));
      const h = Math.max(0, Math.min(b + size, box.b) - Math.max(b - size, box.t));
      cost += w * h * box.weight;
    }
    cost += extra;
    if (cost < least) { best = [a, b]; least = cost; }
  };
  for (const [dx, dy] of SLOT_DIRS) {
    const u = dx && dy ? 0.77 : 1;
    // Keep a partly visible rim's ticket whole. Do not pin faraway stops
    // to the edge while the player pans past them.
    consider(fitTicket(Math.round(x + dx * u * (rx + size + 2)), size, view.w),
      fitTicket(Math.round(y + dy * u * (rx * SQ + size + 2)), size, view.h));
    if (!least) break;
  }
  // On a shallow map or near a wide scroll plate, all eight rim positions can touch the zoom control, a plate, or another mark.
  // Try the nearest clear edges/corners around any colliding zoom box, scroll plate, or placed mark.
  const pushBoxes = view.zoomBox ? [view.zoomBox, ...boxes.filter((b) => b.plate || b.mark)] : boxes.filter((b) => b.plate || b.mark);
  for (const z of pushBoxes) {
    if (best[0] + size > z.l && best[0] - size < z.r && best[1] + size > z.t && best[1] - size < z.b) {
      const l = Math.floor(z.l - size), r = Math.ceil(z.r + size), t = Math.floor(z.t - size), b2 = Math.ceil(z.b + size);
      for (const [a, b] of [[r, y], [x, t], [l, y], [x, b2], [r, t], [l, t], [r, b2], [l, b2]]) {
        if (!z.plate && (a < size + view.gl || a > view.w - view.gr - size || b < size || b > view.h - size)) continue;
        consider(Math.round(a), Math.round(b), Math.hypot(a - x, b - y));
      }
    }
  }
  const [a, b] = best;
  boxes.push({ l: a - size, r: a + size, t: b - size, b: b + size, weight: 50, mark: true });
  return best;
}
function drawStar(ctx, x, y, rOut, rIn) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? rIn : rOut;
    if (k) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
}
function drawTravelMarks(ctx, trail, active, s) {
  const ids = destIds(trail);
  view.offsetTickets = [];
  view.travelMarks = { tickets: [], checks: [], uncollected: [], beacons: [] };
  const earnedCats = active ? new Set(distinctStamps(active.stamps)) : new Set();
  const landmarks = Object.entries(LANDMARK)
    .map(([cat, id]) => ({ cat, n: NODES[id] }))
    .filter(({ n }) => n && Number.isFinite(n.x) && Number.isFinite(n.y));
  const earned = active ? landmarks.filter(({ cat }) => earnedCats.has(cat)).map(({ n }) => n) : [];
  const uncollected = active ? landmarks.filter(({ cat }) => !earnedCats.has(cat)).map(({ n }) => n) : [];
  const el = !!(active && stampCount(active) >= trail.target);
  const beacons = [];
  if (el) {
    const here = NODES[active.node];
    if (!here?.spur && active.node !== TRAILHEAD && NODES[TRAILHEAD]) {
      beacons.push({ kind: 'trailhead', n: NODES[TRAILHEAD] });
    }
    if (active.node !== TOWER && NODES[TOWER]) {
      beacons.push({ kind: 'tower', n: NODES[TOWER] });
    }
  }
  if (!ids.length && !earned.length && !uncollected.length && !beacons.length) return;
  const boxes = tokenLayout(trail).map(it => {
    const [x, y] = worldToScreen(it.x, it.y);
    const k = s * TOK.r * it.scale / TOK.unit;
    return { l: x - TOK.fx * k, r: x + (TOK.w - TOK.fx) * k,
      t: y - TOK.fy * k, b: y + (TOK.h - TOK.fy) * k, weight: 15 };
  });
  if (view.zoomBox) boxes.push(view.zoomBox);
  for (const pb of view.plateBoxes || []) {
    const mx = pb.key === 'credits' ? 2 : 5, my = pb.key === 'credits' ? 2 : 3;
    const [pl, pt] = worldToScreen(pb.x - pb.w / 2 - mx, pb.y - pb.h / 2 - my);
    const [pr, pb2] = worldToScreen(pb.x + pb.w / 2 + mx, pb.y + pb.h / 2 + my);
    boxes.push({ l: pl - 2, r: pr + 2, t: pt - 2, b: pb2 + 2, weight: 25, plate: true });
  }
  const targets = ids.map(id => NODES[id]).filter(n => n && Number.isFinite(n.x) && Number.isFinite(n.y));
  const targetIds = new Set(targets.map((n) => n.id));
  const uncIds = new Set(uncollected.map((n) => n.id));
  const floatingUncollected = uncollected.filter((n) => !targetIds.has(n.id));
  const seenSpace = new Set();
  for (const n of [...targets, ...beacons.map(b => b.n), ...earned, ...floatingUncollected]) {
    if (seenSpace.has(n.id)) continue;
    seenSpace.add(n.id);
    const [x, y] = worldToScreen(n.x, n.y), r = spaceR(n) * s;
    boxes.push({ l: x - r, r: x + r, t: y - r * SQ, b: y + r * SQ, weight: 1 });
  }
  const dark = view.theme === 'dark';
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.font = 'bold 13px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const focus = document.activeElement;
  const index = view.travelOffer
    ? ids.indexOf(view.travelOffer.selected)
    : trail.phase === 'choose' ? previewIndex(trail) : focus?.matches('[data-act=warp],[data-act=route]') ? ids.indexOf(+focus.dataset.arg) : -1;
  ctx.globalAlpha = !view.travelOffer && trail.phase === 'choose' ? view.ringAlpha : 1;
  const offerRef = view.travelOffer ? view.travelOffer.options : trail.phase === 'warp' ? trail.pending.options : trail.dests;
  targets.forEach((n, i) => {
    const [cx, cy] = worldToScreen(n.x, n.y);
    const [x, y] = markSlot(cx, cy, spaceR(n) * s, 11, boxes);
    const isUnc = uncIds.has(n.id);
    view.travelMarks.tickets.push({ id: n.id, num: i + 1, x, y, r: 10, ...(isUnc ? { star: true, demoted: el } : {}) });
    if (ctx.globalAlpha && Math.max(Math.abs(cx - x), Math.abs(cy - y)) + 10 > Math.max(22, spaceR(n) * s)) {
      view.offsetTickets.push({ x, y, id: n.id, offer: offerRef });
    }
    const selected = i === index;
    if (selected) roundRect(ctx, x - 9, y - 9, 18, 18, 4);
    else { ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); }
    ctx.fillStyle = selected ? CHOICE_INK : CHOICE_PAPER; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = selected ? CHOICE_PAPER : CHOICE_INK; ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle; ctx.fillText(String(i + 1), x, y);
    if (isUnc) {
      // W6-S4-03: integrate gold corner star accent on active uncollected landmark tickets instead of stacking a second floating pip.
      const sx = x + 7.2, sy = y - 7.2;
      ctx.fillStyle = el ? (dark ? '#2D3447' : '#DFD6C3') : CHOICE_INK;
      ctx.beginPath(); ctx.arc(sx, sy, el ? 3.4 : 4.0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = el ? (dark ? '#8D96AA' : '#6E6557') : CHOICE_PAPER; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = el ? (dark ? '#B59A5A' : '#9A7B3C') : '#F4C852';
      drawStar(ctx, sx, sy, el ? 2.2 : 3.0, el ? 1.0 : 1.35);
    }
  });
  ctx.globalAlpha = 1;
  // W6-S2-04: once active stamps reach target, promote static high-contrast beacons on Grand Promenade (trailhead) and Mountain Tower.
  for (const { kind, n } of beacons) {
    const [x, y] = markSlot(...worldToScreen(n.x, n.y), spaceR(n) * s, 10, boxes);
    view.travelMarks.beacons.push({ id: n.id, kind, x, y, r: 9.5 });
    ctx.strokeStyle = '#F4C852'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 8.8, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = CHOICE_INK; ctx.beginPath(); ctx.arc(x, y, 8.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = CHOICE_PAPER; ctx.lineWidth = 1.6; ctx.stroke();
    if (kind === 'trailhead') {
      ctx.strokeStyle = '#F4C852'; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x - 3.6, y + 0.6); ctx.lineTo(x, y - 3.4); ctx.lineTo(x + 3.6, y + 0.6);
      ctx.moveTo(x - 3.6, y + 3.8); ctx.lineTo(x, y - 0.2); ctx.lineTo(x + 3.6, y + 3.8);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#F4C852'; drawStar(ctx, x, y, 4.9, 2.1);
    }
  }
  for (const n of earned) {
    const [x, y] = markSlot(...worldToScreen(n.x, n.y), spaceR(n) * s, 8, boxes);
    view.travelMarks.checks.push({ id: n.id, x, y, r: 7.5 });
    ctx.fillStyle = '#205537'; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 7); ctx.fill();
    ctx.strokeStyle = CHOICE_PAPER; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 3.5, y); ctx.lineTo(x - 0.6, y + 2.4); ctx.lineTo(x + 3.2, y - 2.6); ctx.stroke();
  }
  // Static non-pulsing stamp-star pip on non-targeted uncollected landmarks (LEGACY-CD-WF2-03, W6-S2-09, W6-S4-03).
  // Post-target (W6-S2-04, CD-WF0-15): visually demote optional valley landmarks rather than erasing them.
  for (const n of floatingUncollected) {
    if (el) {
      const [x, y] = markSlot(...worldToScreen(n.x, n.y), spaceR(n) * s, 6, boxes);
      view.travelMarks.uncollected.push({ id: n.id, cat: n.cat, x, y, r: 5.5, demoted: true });
      ctx.fillStyle = dark ? '#2D3447' : '#DFD6C3'; ctx.beginPath(); ctx.arc(x, y, 4.6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = dark ? '#8D96AA' : '#6E6557'; ctx.lineWidth = 1.1; ctx.stroke();
      ctx.fillStyle = dark ? '#B59A5A' : '#9A7B3C'; drawStar(ctx, x, y, 2.8, 1.25);
    } else {
      const [x, y] = markSlot(...worldToScreen(n.x, n.y), spaceR(n) * s, 8, boxes);
      view.travelMarks.uncollected.push({ id: n.id, cat: n.cat, x, y, r: 7.5, demoted: false });
      ctx.fillStyle = CHOICE_INK; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = CHOICE_PAPER; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#F4C852'; drawStar(ctx, x, y, 4.2, 1.85);
    }
  }
  ctx.restore();
}

// Per-shape shadow footprint scale so narrower bases (square parasol, triangle trailpost, hexagon bell) sit cleanly inside one grounded shadow.
const TOKEN_SHADOW_SCALE = { circle: 0.96, square: 0.80, triangle: 0.86, diamond: 0.92, star: 0.94, hexagon: 0.78 };

// Compute shared-space grouping with active priority in front (W1-S1-11): solo tokens keep exact center and scale 1;
// grouped stops place companions in a compact back arc (rx <= 9.5, clear of adjacent stops like Arlington Hotel N21)
// and keep the active traveler at full 1.0 scale in front so its silhouette is 100% unobstructed even at 5–6 seats.
export function tokenLayout(trail) {
  const activePlayer = trail.players[trail.turn];
  const groups = {};
  trail.players.forEach((p, seat) => {
    const tp = tokenPos(p);
    const key = Math.round(tp.x) + ',' + Math.round(tp.y);
    (groups[key] = groups[key] || []).push({ p, seat, tp });
  });
  const mk = (p, seat, act, x, y, scale, tp, groupSize) => ({
    p, seat, act, x, y, scale,
    lift: tp.lift || 0, sq: tp.sq || 0, lean: tp.lean || 0,
    warpScale: tp.warpScale ?? 1, owner: tp.owner || null, travelKind: tp.travelKind || null,
    groupSize,
  });
  const list = [];
  for (const key in groups) {
    const g = groups[key];
    if (g.length === 1) {
      const { p, seat, tp } = g[0];
      list.push(mk(p, seat, p === activePlayer, tp.x, tp.y, 1, tp, 1));
      continue;
    }
    const actIdx = g.findIndex((x) => x.p === activePlayer);
    if (actIdx >= 0) {
      const actItem = g[actIdx];
      const others = g.filter((_, idx) => idx !== actIdx);
      if (others.length === 1) {
        const c = others[0];
        list.push(mk(c.p, c.seat, false, c.tp.x - 7.5, c.tp.y - 8.5 * SQ, 0.86, c.tp, g.length));
        list.push(mk(actItem.p, actItem.seat, true, actItem.tp.x + 4.0, actItem.tp.y + 4.2 * SQ, 1, actItem.tp, g.length));
      } else if (others.length === 2) {
        others.forEach((c, j) => {
          list.push(mk(c.p, c.seat, false, c.tp.x + (j === 0 ? -8.5 : 8.5), c.tp.y - 10.0 * SQ, 0.86, c.tp, g.length));
        });
        list.push(mk(actItem.p, actItem.seat, true, actItem.tp.x, actItem.tp.y + 4.2 * SQ, 1, actItem.tp, g.length));
      } else {
        const compScale = 0.80;
        others.forEach((c, j) => {
          const frac = others.length > 1 ? j / (others.length - 1) : 0.5;
          const a = -0.92 * Math.PI + frac * 0.84 * Math.PI;
          list.push(mk(c.p, c.seat, false, c.tp.x + Math.cos(a) * 9.5, c.tp.y - 1.8 * SQ + Math.sin(a) * 7.5 * SQ, compScale, c.tp, g.length));
        });
        list.push(mk(actItem.p, actItem.seat, true, actItem.tp.x, actItem.tp.y + 4.6 * SQ, 1, actItem.tp, g.length));
      }
    } else {
      const compScale = g.length >= 4 ? 0.82 : 0.88;
      g.forEach(({ p, seat, tp }, i) => {
        const a = (i / g.length) * Math.PI * 2 - Math.PI / 2;
        list.push(mk(p, seat, false, tp.x + Math.cos(a) * 8.5, tp.y + Math.sin(a) * 7.5 * SQ, compScale, tp, g.length));
      });
    }
  }
  list.sort((a, b) => a.y - b.y || (a.act ? 1 : 0) - (b.act ? 1 : 0) || a.seat - b.seat);
  return list;
}

function drawTokens(ctx, trail, T) {
  const list = tokenLayout(trail);
  for (const it of list) {
    const act = it.act;
    const fallbackIdx = it.seat % TOKEN_SHAPES.length;
    const shape = TOKEN_SHAPES.includes(it.p.shape) ? it.p.shape : TOKEN_SHAPES[fallbackIdx];
    const color = typeof it.p.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(it.p.color) ? it.p.color : TOKEN_COLORS[fallbackIdx];
    // Gentle non-negative idle lift only when the active piece has no active pose owner (hop, transit, or slump).
    const idle = act && !view.reduced && !it.owner && !view.anims.some(a => a.owner === it.p.id) && view.journey?.owner !== it.p.id;
    const bob = idle ? 0.9 * (1 - Math.cos(view.time * 4.5)) : 0;
    const lift = Math.max(0, it.lift + bob);
    const lean = Math.max(-0.22, Math.min(0.22, it.lean || 0));
    const ws = it.warpScale ?? 1;
    // Single grounded directional shadow away from the lower-right key light (tools/map/tokens.py az=225°, el=38°);
    // calibrated to each piece's base width and shrunk/shifted upper-left as the piece rises.
    const sh = Math.max(0.45, 1 - lift / 70) * ws;
    const baseSh = TOKEN_SHADOW_SCALE[shape] || 0.92;
    const cast = (2.6 + Math.min(12, 0.55 * lift)) * it.scale;
    ctx.fillStyle = `rgba(20,15,28,${(0.38 * sh).toFixed(3)})`;
    ell(ctx, it.x - cast, it.y - cast * SQ, TOK.r * baseSh * it.scale * sh); ctx.fill();
    const spr = Assets.img('token-' + shape);
    if (act) {
      // Two-tone grayscale-safe active base halo + front brass-ivory turn chevron, drawn above companions and beneath the active piece.
      const pc = color === '#F4F1EA' ? '#FFFFFF' : color;
      const pulse = view.reduced ? 0.92 : 0.72 + 0.28 * Math.sin(view.time * 4);
      const ringR = TOK.r * it.scale + 4.5;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 4.2; ctx.strokeStyle = CHOICE_INK; ell(ctx, it.x, it.y, ringR); ctx.stroke();
      ctx.lineWidth = 2.2; ctx.strokeStyle = pc; ell(ctx, it.x, it.y, ringR); ctx.stroke();
      // Distinct non-color front turn chevron below the active base.
      const cy = it.y + ringR * SQ + 1.2;
      ctx.beginPath(); ctx.moveTo(it.x - 4.6, cy - 0.6); ctx.lineTo(it.x + 4.6, cy - 0.6); ctx.lineTo(it.x, cy + 4.4); ctx.closePath();
      ctx.fillStyle = CHOICE_PAPER; ctx.fill();
      ctx.lineWidth = 1.4; ctx.strokeStyle = CHOICE_INK; ctx.stroke();
      ctx.restore();
    } else {
      // Subtle dark-ink/parchment base plinth collar so inactive pieces (especially green pine) separate cleanly from Day foliage (W6-S4-03).
      const rimR = (spr ? TOK.r * baseSh + 1.2 : 11.2) * it.scale * ws;
      ctx.save();
      ctx.lineWidth = 3.0; ctx.strokeStyle = 'rgba(20,15,28,0.74)'; ell(ctx, it.x, it.y, rimR); ctx.stroke();
      ctx.lineWidth = 1.6; ctx.strokeStyle = view.theme === 'dark' ? 'rgba(226,210,170,0.74)' : 'rgba(246,232,196,0.9)'; ell(ctx, it.x, it.y, rimR); ctx.stroke();
      ctx.restore();
    }
    if (spr) {
      const k = (TOK.r * it.scale * ws) / TOK.unit; const sx = 1 + it.sq * 0.12, sy = 1 - it.sq * 0.14;
      const w = TOK.w * k * sx, h = TOK.h * k * sy;
      ctx.save(); ctx.translate(it.x, it.y - lift); ctx.rotate(lean);   // leans into the hop, about its planted foot
      ctx.drawImage(spr, -TOK.fx * k * sx, -TOK.fy * k * sy, w, h); ctx.restore();
    } else {
      ctx.save(); ctx.translate(it.x, it.y - lift); ctx.rotate(lean);
      ctx.scale((1 + it.sq * 0.12) * it.scale * ws, (1 - it.sq * 0.14) * it.scale * ws);
      drawVectorToken(ctx, shape, color, 0, 0, 8.5, { lift: 0, shadow: false, grounded: true, T });
      ctx.restore();
    }
  }
}

// ---------- ambient life (not part of isIdle, off under reduced motion) ----------
// Clouds drift across the painted sky, a few birds cross now and then, light glints on the lakes, and some painted
// figures go about their day where they really would: a racehorse round Oaklawn's oval, boats on the lakes, a
// streetcar up and down Central Avenue. Places come from the painting (GEO.ambient, tools/map/illustrate/page.js).
const AMB = GEO.ambient || null;
// Precompute cumulative arc lengths once per static polyline (Central Avenue open rail, Oaklawn closed oval)
// so steady animated draws perform zero segment-table allocations or Math.hypot loops (W3-S4-03 / W4-S1-04).
const PATH_TABLES = new WeakMap();
let pathTableBuilds = 0;
export function pathTable(pts) {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  let tbl = PATH_TABLES.get(pts);
  if (tbl) return tbl;
  const cum = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    cum[i] = cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  tbl = { pts, cum, total: cum[cum.length - 1] };
  PATH_TABLES.set(pts, tbl);
  pathTableBuilds++;
  return tbl;
}
export function samplePath(tbl, s, closed = false) {
  if (!tbl || !(tbl.total > 0)) return null;
  const { pts, cum, total } = tbl;
  const d = closed ? ((s % total) + total) % total : Math.max(0, Math.min(total, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] < d) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi], span = cum[hi] - cum[lo];
  const f = span > 0 ? (d - cum[lo]) / span : 0;
  return { x: lerp(a[0], b[0], f), y: lerp(a[1], b[1], f), dx: b[0] - a[0], dy: b[1] - a[1], L: total, s: d };
}
export const pathStats = () => ({ builds: pathTableBuilds, centralL: RAIL_TABLE ? RAIL_TABLE.total : 0, trackL: TRACK_TABLE ? TRACK_TABLE.total : 0 });
const RAIL_TABLE = AMB && AMB.central ? pathTable(AMB.central) : null;
const TRACK_TABLE = AMB && AMB.track ? pathTable(AMB.track) : null;
const RAIL = RAIL_TABLE ? RAIL_TABLE.cum : null;
const RAIL_Y = 3;
function drawRails(g, grade = 0) {
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  const baseCol = mixRgba([43, 33, 27, 0.72], [18, 16, 28, 0.80], grade);
  const gleamCol = mixRgba([244, 218, 165, 0.80], [184, 198, 224, 0.56], grade);
  for (const offset of [RAIL_Y - 1.8, RAIL_Y]) {
    g.beginPath();
    AMB.central.forEach(([x, y], i) => (i ? g.lineTo(x, y + offset) : g.moveTo(x, y + offset)));
    g.lineWidth = 1.05; g.strokeStyle = baseCol; g.stroke();
    g.lineWidth = 0.38; g.strokeStyle = gleamCol; g.stroke();
  }
  g.restore();
}
export function railPoint(s) {
  const p = samplePath(RAIL_TABLE, s, false);
  return p ? { x: p.x, y: p.y + RAIL_Y, s: p.s, L: p.L } : null;
}
export function streetcarPose(t) {
  if (!RAIL_TABLE) return null;
  // In the 180 × 157 trackless car (W1-S1-10) the two wheel contacts sit at (52, 152.5) and (104, 156.5).
  const px = 15 / 180, gap = 52 * px, run = RAIL_TABLE.total - gap;
  const phase = (((t * 7 / run) % 2) + 2) % 2, forward = phase < 1;
  const s = run * (1 - Math.cos(Math.PI * phase)) / 2;
  const rear = railPoint(forward ? s : s + gap), front = railPoint(forward ? s + gap : s);
  return { px, gap, run, L: RAIL_TABLE.total, phase, s, forward, rear, front };
}
export function horsePose(t) {
  const p = samplePath(TRACK_TABLE, t * 26, true);
  if (!p) return null;
  const bob = Math.abs(Math.sin(t * 9)) * -0.8;
  return { x: p.x, y: p.y, drawY: p.y + bob, bob, dx: p.dx, L: p.L, s: p.s, flip: p.dx < 0 };
}
function streetcar(ctx, t, grade = 0) {
  const im = Assets.img('doodle-streetcar'); if (!im || !RAIL) return;
  const pose = streetcarPose(t);
  const { px, gap, run, s, rear, front } = pose;
  ctx.save();
  // Pass cleanly behind the three stone seats at the crossings; fixed rails sit underneath in the board cache.
  if (s < 66 || s > run - 90) {
    ctx.beginPath(); ctx.rect(0, 0, BW, BH);
    for (const id of [12, 20, 57]) {
      const n = NODES[id], r = spaceR(n) + 0.75;
      ctx.moveTo(n.x + r, n.y); ctx.ellipse(n.x, n.y, r, r * SQ, 0, 0, Math.PI * 2);
    }
    ctx.clip('evenodd');
  }
  // Project the wheelbase onto the open near rail, keeping cabin verticals upright around every bend.
  // Cast shadow shifts gently upper-left away from the lower-right sun while staying grounded on the rails.
  ctx.transform((front.x - rear.x) / gap, (front.y - rear.y - 4 * px) / gap, 0, 1, rear.x, rear.y);
  ctx.fillStyle = mixRgba([27, 16, 10, 0.42], [12, 10, 24, 0.54], grade);
  ctx.beginPath(); ctx.ellipse(gap / 2 - 1.1, -0.45, 4.2, 0.85, 0, 0, 7); ctx.fill();
  ctx.drawImage(im, -52 * px, -152.5 * px, 15, 157 * px);
  ctx.restore();
}
let SKY = null;
export function cloudSprite(seed) {
  const r = makeRng(seed), W = 200, H = 80, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const puffs = []; const n = 5 + Math.floor(r.next() * 3);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const rr = 13 + Math.sin(t * Math.PI) * (10 + r.next() * 6);
    const y0 = 52 - Math.sin(t * Math.PI) * (12 + r.next() * 8);
    const y = Math.max(rr + 6, Math.min(H - rr - 8, y0));
    puffs.push([24 + t * 152, y, rr]);
  }
  // Lit from the lower-right sun: layered radial-gradient translucent puffs feather softly into the painted sky (W6-S4-06).
  // Soft continuous rounded base contour without rectangular cuts or heavy outlines (W2-P-N03 / LEGACY-CD-WF2-05).
  const hasRadial = typeof g.createRadialGradient === 'function';
  const clampR = (x, y, rad) => Math.max(4, Math.min(rad, x - 5, W - 5 - x, y - 5, H - 5 - y));
  const softPuff = (x, y, rad, ox, oy, stops) => {
    const rr = clampR(x, y, rad);
    let fill;
    if (hasRadial) {
      fill = g.createRadialGradient(x + ox * rr, y + oy * rr, rr * 0.08, x, y, rr);
      for (const [t, col] of stops) fill.addColorStop(t, col);
    } else {
      fill = g.createLinearGradient(x - rr, y - rr, x + rr, y + rr);
      fill.addColorStop(0, stops[0][1]); fill.addColorStop(1, stops[stops.length - 1][1]);
    }
    g.fillStyle = fill; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
  };
  // 1. Soft translucent rounded underside mist (concentric low-alpha ellipses + feathered radial base wisps).
  for (const [rx, ry, a] of [[74, 12.5, 0.045], [64, 10.5, 0.075], [52, 8.5, 0.105], [38, 6.5, 0.11]]) {
    const base = g.createLinearGradient(100 - rx, 55 - ry, 100 + rx, 55 + ry);
    base.addColorStop(0, `rgba(182,198,214,${(a * 0.85).toFixed(3)})`);
    base.addColorStop(0.55, `rgba(238,240,235,${a.toFixed(3)})`);
    base.addColorStop(1, `rgba(255,253,246,${(a * 1.15).toFixed(3)})`);
    g.fillStyle = base; g.beginPath(); g.ellipse(100, 55, rx, ry, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 5; i++) {
    const t = (i + 0.5) / 5;
    const bx = 38 + t * 124, by = 54 + Math.sin(t * Math.PI) * 2;
    const br = 14 + Math.sin(t * Math.PI) * 5;
    softPuff(bx, by, br, 0.14, 0.10, [[0, 'rgba(246,246,240,0.34)'], [0.5, 'rgba(236,240,238,0.16)'], [1, 'rgba(236,240,238,0)']]);
  }
  // 2. Outer atmospheric mist halo around each billow (cool shaded upper-left crest fading to alpha 0).
  for (const [x, y, rr] of puffs) {
    softPuff(x, y, rr * 1.32, -0.14, -0.14, [[0, 'rgba(198,212,226,0.32)'], [0.48, 'rgba(222,229,235,0.18)'], [0.80, 'rgba(236,240,242,0.06)'], [1, 'rgba(236,240,242,0)']]);
  }
  // 3. Warm sunlit cloud body + lower-right highlight core (feathered to alpha 0 at perimeter).
  for (const [x, y, rr] of puffs) {
    softPuff(x, y, rr * 1.08, 0.16, 0.12, [[0, 'rgba(255,253,246,0.62)'], [0.44, 'rgba(248,247,241,0.38)'], [0.76, 'rgba(240,242,238,0.12)'], [1, 'rgba(240,242,238,0)']]);
    softPuff(x, y, rr * 0.72, 0.24, 0.16, [[0, 'rgba(255,254,249,0.38)'], [0.55, 'rgba(255,253,246,0.14)'], [1, 'rgba(255,253,246,0)']]);
  }
  return c;
}
function sky() {
  if (SKY) return SKY;
  const r = makeRng(41), top = PRINT_INSET + 3, bot = Math.max(30, (AMB && AMB.horizon || 140) - 40);
  SKY = { clouds: Array.from({ length: 5 }, (_, i) => ({ img: cloudSprite(11 + i * 7), x: r.next() * (BW + 200) - 100, y: top + r.next() * (bot - top), w: 50 + r.next() * 40, v: 2 + r.next() * 2.5 })),
    glints: [] };
  if (AMB && Array.isArray(AMB.glints) && AMB.glints.length) {
    for (const q of AMB.glints) {
      const sx = q.s * 1.2, sy = q.s * 1.2 * 0.7;
      if (q.x - sx >= PRINT_INSET && q.x + sx <= BW - PRINT_INSET && q.y - sy >= PRINT_INSET && q.y + sy <= BH - PRINT_INSET) {
        SKY.glints.push(q);
      }
    }
    return SKY;
  }
  for (const L of (AMB && AMB.lakes) || []) {
    const [x0, y0, x1, y1] = L.box; const P = new Path2D(); L.pts.forEach(([x, y], i) => (i ? P.lineTo(x, y) : P.moveTo(x, y))); P.closePath();
    const tst = document.createElement('canvas').getContext('2d');
    for (let k = 0, tries = 0; k < Math.min(14, L.n) && tries < 200; tries++) {
      const x = x0 + r.next() * (x1 - x0), y = y0 + r.next() * (y1 - y0);
      const ph = r.next() * 6.3, sp = 0.6 + r.next() * 0.9, s = 1.2 + r.next() * 1.6;
      const sx = s * 1.2, sy = s * 1.2 * 0.7;
      if (x - sx < PRINT_INSET || x + sx > BW - PRINT_INSET || y - sy < PRINT_INSET || y + sy > BH - PRINT_INSET) continue;
      if (tst.isPointInPath(P, x, y) && tst.isPointInPath(P, x - sx, y) && tst.isPointInPath(P, x + sx, y) && tst.isPointInPath(P, x, y - sy) && tst.isPointInPath(P, x, y + sy)) {
        SKY.glints.push({ x, y, ph, sp, s }); k++;
      }
    }
  }
  return SKY;
}
export function ambientInfo() {
  const S = sky();
  return {
    printInset: PRINT_INSET,
    lakes: (AMB && AMB.lakes) || [],
    boats: (AMB && AMB.boats) || [],
    glints: S.glints.slice(),
    clouds: S.clouds.map(({ x, y, w, v }) => ({ x, y, w, v })),
    paths: pathStats(),
  };
}
function figure(ctx, name, x, y, w, flip, rot = 0, alpha = 1, grade = 0) {
  const im = Assets.img(name); if (!im) return;
  const h = (w * im.height) / im.width;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(rot);
  // Draw ground/water contact before horizontal flip so directional shade always points upper-left away from the lower-right key light.
  if (name === 'doodle-horse') {
    ctx.fillStyle = mixRgba([30, 24, 12, 0.25], [14, 12, 26, 0.36], grade);
    ctx.beginPath(); ctx.ellipse(-1.4, -0.6, w * 0.42, w * 0.08, 0, 0, 7); ctx.fill();
  } else {
    // Waterborne craft: cool blue-slate waterline reflection (never a brown land shadow) + trailing wake.
    ctx.fillStyle = mixRgba([18, 56, 94, 0.24], [10, 24, 52, 0.34], grade);
    ctx.beginPath(); ctx.ellipse(-0.8, 0.45, w * 0.40, w * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = mixRgba([215, 238, 250, 0.72], [168, 198, 228, 0.54], grade); ctx.lineWidth = 0.65;
    const d = flip ? -1 : 1;
    ctx.beginPath(); ctx.moveTo(-d * w * 0.58, 0.9); ctx.quadraticCurveTo(-d * w * 0.18, -0.6, d * w * 0.42, 0.2); ctx.stroke();
  }
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(im, -w / 2, -h, w, h); ctx.restore();
}
function drawAmbient(ctx, dt) {
  if (!AMB) return;
  const grade = view.theme === 'dark' ? 1 : view.duskOn ? view.duskA : 0;
  if (view.hasTrack) streetcar(ctx, view.reduced ? 30 : view.time, grade);
  if (view.reduced) return;
  const t = view.time, S = sky();
  // clouds (they fade smoothly with twilight grade and where they pass behind the title scroll)
  const tr = AMB.title;
  const cloudBase = lerp(0.85, 0.35, grade);
  for (const c of S.clouds) {
    const x = ((c.x + t * c.v + 150) % (BW + 300)) - 150, h = c.w * 0.4;
    let a = cloudBase;
    if (tr && x + c.w / 2 > tr[0] && x - c.w / 2 < tr[2] && c.y + h > tr[1] && c.y < tr[3]) a *= 0.15;
    ctx.globalAlpha = a; ctx.drawImage(c.img, x - c.w / 2, c.y, c.w, h);
  }
  ctx.globalAlpha = 1;
  // a small flock crossing the sky every 24 seconds (fades out into deep dusk and night)
  const cyc = 24, ft = t % cyc;
  if (grade < 0.7 && ft < 14) {
    const dir = Math.floor(t / cyc) % 2 ? -1 : 1, x0 = dir > 0 ? -30 : BW + 30, y0 = 40 + (Math.floor(t / cyc) % 3) * 22;
    ctx.strokeStyle = mixRgba([58, 42, 26, 0.85], [34, 28, 42, 0.15], Math.min(1, grade / 0.7)); ctx.lineWidth = 1.1; ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const bx = x0 + dir * (ft * 80 - i * 9 - (i % 2) * 4), by = y0 + i * 3.4 + Math.sin(t * 1.3 + i) * 2, f = Math.sin(t * 11 + i * 1.7) * 2.2;
      ctx.beginPath(); ctx.moveTo(bx - 4, by - f); ctx.quadraticCurveTo(bx - 2, by - 1.5, bx, by); ctx.quadraticCurveTo(bx + 2, by - 1.5, bx + 4, by - f); ctx.stroke();
    }
  }
  // glints of light on the lakes: white by day, warm gold at golden hour, cool moonlight at night
  const glintCol = grade <= 0.5 ? mixRgb([255, 255, 255], [255, 232, 176], grade * 2) : mixRgb([255, 232, 176], [223, 232, 255], (grade - 0.5) * 2);
  const glintAlpha = lerp(0.95, 0.60, grade);
  for (const q of S.glints) {
    const k = Math.max(0, Math.sin(t * q.sp + q.ph)) ** 6; if (k < 0.05) continue;
    const s = q.s * (0.6 + k * 0.6);
    ctx.globalAlpha = k * glintAlpha; ctx.strokeStyle = glintCol; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(q.x - s, q.y); ctx.lineTo(q.x + s, q.y); ctx.moveTo(q.x, q.y - s * 0.7); ctx.lineTo(q.x, q.y + s * 0.7); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // a racehorse round the oval, boats on the lakes
  if (TRACK_TABLE) { const p = horsePose(t); if (p) figure(ctx, 'doodle-horse', p.x, p.drawY, 15, p.flip, 0, 1, grade); }
  for (const b of AMB.boats || []) {
    const x = b.x + Math.sin(t * 0.12 + b.x) * b.r, y = b.y + Math.sin(t * 0.09 + b.y) * b.r * 0.4 + Math.sin(t * 1.6 + b.x) * 0.5;
    figure(ctx, 'doodle-' + b.kind, x, y, b.w, Math.cos(t * 0.12 + b.x) < 0, Math.sin(t * 1.3 + b.y) * 0.05, 1, grade);
  }
}

// Steam: soft puffs rising from the bathhouse roofs and thermal vents only (3–30; never Happy Hollow's cold spring 13–47).
const STEAM_SOURCES = (GEO.steam || []).concat(THERMAL_VENTS.map((id) => [NODES[id].x, NODES[id].y]));
export const STEAM_SRC = () => STEAM_SOURCES;
const PUFFS = new Map();
function puff(color = 'rgba(255,255,255,1)') {
  let c = PUFFS.get(color);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  if (color === 'rgba(255,255,255,1)') {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  } else {
    g.fillStyle = color; g.fillRect(0, 0, 64, 64);
    g.globalCompositeOperation = 'destination-in';
    const m = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.55, 'rgba(0,0,0,0.45)'); m.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = m; g.fillRect(0, 0, 64, 64);
  }
  PUFFS.set(color, c); return c;
}
function drawSteam(ctx) {
  if (view.reduced) return;
  const t = view.time; const srcs = STEAM_SRC(); const img = puff();
  for (let si = 0; si < srcs.length; si++) {
    const [x, y] = srcs[si];
    for (let k = 0; k < 4; k++) {
      const ph = (t * 0.22 + k / 4 + si * 0.37) % 1;
      const yy = y - 4 - ph * 38; const xx = x + Math.sin(t * 0.9 + k * 1.7 + si) * (3 + ph * 7);
      const r = 3.5 + ph * 11;
      ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.46;
      ctx.drawImage(img, xx - r, yy - r, r * 2, r * 2);
    }
  }
  // Subtle concentric water ripples on the cold spring pair (13–47), never rising steam.
  ctx.strokeStyle = view.theme === 'dark' ? '#9ED8E8' : '#1D6F9A';
  ctx.lineWidth = 1.4;
  for (let ci = 0; ci < COLD_SPRING_PAIR.length; ci++) {
    const n = NODES[COLD_SPRING_PAIR[ci]]; if (!n) continue;
    for (let k = 0; k < 2; k++) {
      const ph = (t * 0.35 + k * 0.5 + ci * 0.25) % 1;
      ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.42;
      ell(ctx, n.x, n.y, spaceR(n) * (0.45 + ph * 0.55));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function stepParticles(dt) {
  const stepDt = dt == null ? 1 / 60 : Math.min(0.05, Math.max(0, dt));
  const list = view.particles;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (stepDt > 0) {
      const prev = q.life;
      q.life = prev + stepDt;
      if (q.life >= q.max) { q._live = false; continue; }
      list[w++] = q;
      if (q.life < 0) continue;
      const step = prev < 0 ? q.life : stepDt;
      const g = q.g ?? 260;
      const decay = Math.exp(-DRAG_K * step);
      q.x += q.vx * (1 - decay) / DRAG_K;
      q.vx *= decay;
      q.y += q.vy * step + 0.5 * g * step * step;
      q.vy += g * step;
      q.rot += step * 6;
    } else if (q.life < q.max) {
      list[w++] = q;
    } else {
      q._live = false;
    }
  }
  list.length = w;
}
function drawParticleLayer(ctx, layer) {
  const list = view.particles;
  const wantGround = layer === 'ground';
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (q.life < 0) continue;
    const isGround = q.kind === 'ring' || (q.kind === 'puff' && (q.g ?? 260) === 0);
    if (isGround !== wantGround) continue;
    const u = Math.max(0, Math.min(1, q.life / q.max));
    const easeOut = 1 - (1 - u) * (1 - u);
    ctx.globalAlpha = 1 - u; ctx.fillStyle = q.c;
    if (q.kind === 'confetti') { ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot); ctx.fillRect(-q.s, -q.s / 2, q.s * 2, q.s); ctx.restore(); }
    else if (q.kind === 'ring') { const r = q.s * (1 + easeOut * 1.6); ctx.strokeStyle = q.c; ctx.lineWidth = 2; ell(ctx, q.x, q.y, r); ctx.stroke(); }
    else if (q.kind === 'puff') { const r = q.s * (1 + easeOut * 2.4); ctx.drawImage(puff(q.c), q.x - r, q.y - r, r * 2, r * 2); }
    else { ctx.beginPath(); ctx.arc(q.x, q.y, q.s, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

// Ground ellipses locate the inspection label. Travel uses CSS pixels below.
const hitRadius = () => Math.max(26, 24 / (baseScale() * view.cam.z));
const destIds = (trail) => (view.travelOffer ? view.travelOffer.options : trail.phase === 'choose' ? trail.dests.map((d) => d.node) : trail.phase === 'warp' ? trail.pending.options : []);
function nearestOf(ids, sx, sy, limit) {
  const [x, y] = screenToWorld(sx, sy);
  let best = null, bd = limit * limit;
  for (const id of ids) { const n = NODES[id]; const d = (n.x - x) ** 2 + ((n.y - y) / SQ) ** 2; if (d < bd) { bd = d; best = id; } }
  return best;
}
// Decide in the same coordinate system as pointer input, after projection.
export function hitDest(sx, sy, trail) {
  const scale = baseScale() * view.cam.z;
  const ids = destIds(trail).filter(id => {
    const n = NODES[id], [x, y] = worldToScreen(n.x, n.y);
    const reach = Math.max(22, spaceR(n) * scale);
    return Math.abs(x - sx) <= reach && Math.abs(y - sy) <= reach;
  });
  // A single legal box can cover the printed center of another stop.
  // Protect its inner face (including rounding at tiny scales), leaving
  // room for a slipping finger to graze a decorative outer rim.
  const conflict = ids.length === 1 && NODES.some(n => {
    if (ids.includes(n.id)) return false;
    const [x, y] = worldToScreen(n.x, n.y);
    return Math.hypot(x - sx, (y - sy) / SQ) <= Math.max(3, spaceR(n) * scale * 0.65);
  });
  // A displaced number may extend beyond the stop's own square. Offer
  // the printed name there too, never silently travel to a neighbor.
  const offer = view.travelOffer ? view.travelOffer.options : trail.phase === 'warp' ? trail.pending.options : trail.dests;
  for (const mark of view.offsetTickets || []) {
    if (mark.offer === offer && Math.abs(mark.x - sx) <= 10 && Math.abs(mark.y - sy) <= 10 && !ids.includes(mark.id)) {
      ids.push(mark.id);
      return { ids, conflict: true };
    }
  }
  return { ids, conflict };
}
// The destination nearest a tap that hit none, wherever it is (null when there is none).
export const nearestDest = (sx, sy, trail) => nearestOf(destIds(trail), sx, sy, Infinity);
// Any space under the pointer, for the name label (including the trailGate padlock/open-gate emblem between 6 and 60).
export function spaceAt(sx, sy) {
  const id = nearestOf(NODES.map((n) => n.id), sx, sy, hitRadius() * 0.85);
  if (id !== null) return id;
  if (view.trailGate) {
    const [x, y] = screenToWorld(sx, sy);
    const r = Math.max(12, 16 / (baseScale() * view.cam.z));
    if (Math.hypot(x - view.trailGate.x, y - view.trailGate.y) <= r) return TRAILHEAD;
  }
  return null;
}
// A tap that missed: the nearest destination's ring pulses once (it stays lit for the same moment under reduced motion),
// scoped to the exact choice occurrence so rerolls, traveler/phase changes or replaced Warp options clear it immediately.
const NUDGE_S = 0.8;
function choiceToken(trail) {
  if (!trail) return null;
  if (view.travelOffer) {
    const o = view.travelOffer;
    return {
      trail,
      turn: trail.turn,
      round: trail.round,
      phase: trail.phase,
      kind: o.kind,
      from: o.from,
      rollSeq: trail.rollSeq || 0,
      pending: o.kind === 'warp' ? trail.pending : null,
      offer: o.options,
      sig: `${o.kind}:${trail.round}:${trail.turn}:${trail.phase}:${o.from}:${o.options.join(',')}`,
    };
  }
  if (trail.phase === 'choose') {
    const ids = trail.dests.map((d) => d.node);
    return {
      trail,
      turn: trail.turn,
      round: trail.round,
      phase: 'choose',
      kind: 'choose',
      rollSeq: trail.rollSeq || 0,
      pending: null,
      offer: trail.dests,
      sig: `choose:${trail.round}:${trail.turn}:${trail.rollSeq || 0}:${trail.roll}:${trail.rerolled ? 1 : 0}:${ids.join(',')}`,
    };
  }
  if (trail.phase === 'warp' && trail.pending?.options) {
    const ids = trail.pending.options;
    return {
      trail,
      turn: trail.turn,
      round: trail.round,
      phase: 'warp',
      kind: 'warp',
      rollSeq: trail.rollSeq || 0,
      pending: trail.pending,
      offer: trail.pending.options,
      sig: `warp:${trail.round}:${trail.turn}:${ids.join(',')}`,
    };
  }
  return null;
}
function sameChoice(a, b) {
  if (!a || !b) return false;
  if (a.trail !== b.trail || a.turn !== b.turn || a.round !== b.round || a.phase !== b.phase || a.kind !== b.kind || a.rollSeq !== b.rollSeq || a.sig !== b.sig) return false;
  if (a.kind === 'choose') return a.offer === b.offer;
  if (a.kind === 'warp') return a.from === b.from && a.pending === b.pending;
  return a.from === b.from;
}
function nudgeValid(nu, trail) {
  if (!nu || !trail) return false;
  if (view.time - nu.at > NUDGE_S) return false;
  if (!nu.choice) return false;
  const cur = choiceToken(trail);
  if (!cur || !sameChoice(nu.choice, cur)) return false;
  return destIds(trail).includes(nu.id);
}
export function clearNudge() {
  if (view.nudge) { view.nudge = null; markDirty(); }
}
export function onRoll() {
  view.manual = false;
  view.nudge = null;
  view.tip = null;
  view.destSig = '';
  view.ringFirst = null;
  view.ringAlpha = 0;
  markDirty();
}
export function nudgeDest(id, trail = null) {
  const choice = trail ? choiceToken(trail) : null;
  if (!choice || !NODES[id] || !destIds(trail).includes(id)) { clearNudge(); return false; }
  view.nudge = { id, at: view.time, choice };
  markDirty();
  return true;
}
export function nudgeRadius(n, age) {
  const k = Math.max(0, Math.min(1, age / NUDGE_S));
  const ease = 1 - (1 - k) * (1 - k);
  return { k, ease, rad: spaceR(n) + (view.reduced ? 6 : 4 + ease * 12), alpha: view.reduced ? 1 : 1 - k };
}
function drawNudge(ctx) {
  const nu = view.nudge; const age = view.time - nu.at;
  if (age > NUDGE_S) { view.nudge = null; return; }
  const n = NODES[nu.id]; if (!n) { view.nudge = null; return; }
  const { rad, alpha } = nudgeRadius(n, age);
  ctx.save(); ctx.globalAlpha = alpha; ctx.lineWidth = 4.2; ctx.strokeStyle = '#FFFFFF'; ell(ctx, n.x, n.y, rad); ctx.stroke();
  ctx.lineWidth = 2.0; ctx.strokeStyle = '#1F2A24'; ell(ctx, n.x, n.y, rad + 2.2); ctx.stroke(); ctx.restore();
}
// The name of a space, on hover or a long press: view.tip = { id, text }.
export function setTip(id, text) { if (id == null) { if (view.tip) { view.tip = view.tipBox = null; markDirty(); } return; } if (!view.tip || view.tip.id !== id || view.tip.text !== text) { view.tip = { id, text }; markDirty(); } }
function drawTip(ctx, dpr) {
  const tp = view.tip, n = NODES[tp.id]; if (!n) { view.tipBox = null; return; }
  const [sx, sy] = worldToScreen(n.x, n.y), nr = spaceR(n) * baseScale() * view.cam.z;
  view.tipBox = { id: tp.id, text: tp.text, ...paintCall(ctx, dpr, tp.text, sx, sy, { fs: view.w <= 420 ? 12 : 13, pd: 9, py: 10, mw: 360, lw: 1.8, r: 8, up: nr * SQ + 10, dn: nr * SQ + 10, av: { l: sx - nr, r: sx + nr, t: sy - nr * SQ, b: sy + nr * SQ } }) };
}
export const towerTop = () => { const t = towerTopY(); return t ? { x: t[0], y: t[1] } : { x: NODES[TOWER].x, y: NODES[TOWER].y - 40 }; };
export { START, ADJ };

// ---------- canvas context loss ----------
// When the browser's GPU process restarts (memory pressure, a driver reset, a long stay in the background) an accelerated canvas comes back
// blank, and so do the cached ones drawn into it: the board cache, the table pattern, the cloud and steam sprites. Nothing redrew the board
// cache until the theme or the size changed. While the context is lost nothing is drawn; once it is back every cache is thrown away and the
// next frame rebuilds them from the source art.
let recoverTimer = 0;
function recoverCanvas() {
  recoverTimer = 0;
  if (view.ctx && view.ctx.isContextLost && view.ctx.isContextLost()) return; // still lost: contextrestored brings us back here
  view.lost = false; view.recoveries++;
  view.cache = null; view.cacheKey = ''; TABLE = null; SKY = null; PUFFS.clear();
  markDirty();
  if (view.onRestore) view.onRestore();
}
const queueRecover = () => { if (!recoverTimer) recoverTimer = setTimeout(recoverCanvas, 0); };
export function watchContext() {
  const c = view.canvas;
  c.addEventListener('contextlost', () => { view.lost = true; });
  c.addEventListener('contextrestored', queueRecover);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (view.lost || (view.ctx.isContextLost && view.ctx.isContextLost()))) { view.lost = true; queueRecover(); }
  });
}
