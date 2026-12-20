// Painted and rendered art: loaded with new Image() + decode() so it works from file:// as well as http.
// Only names listed in assets/manifest.json (inlined as ASSET_MANIFEST) are ever requested, so a missing
// file can't 404. `?art=0` turns the art off and the game falls back to its vector drawing.
/* global ASSET_MANIFEST */
const MAN = typeof ASSET_MANIFEST !== 'undefined' ? ASSET_MANIFEST : {};
const off = typeof location !== 'undefined' && /[?&]art=0\b/.test(location.search);
export const ART = { enabled: !off, imgs: {}, pending: 0, failed: [], listeners: [] };

export function listed(name) { return ART.enabled && !!MAN[name]; }
export function status(name) {
  if (!listed(name)) return 'off';
  return ART.imgs[name] ? ART.imgs[name].state : 'idle';
}
export function has(name) { return listed(name) && ART.imgs[name]?.state !== 'failed'; }
export function img(name) { const r = ART.imgs[name]; return r && r.state === 'ready' ? r.img : null; }
export function fail(name) {
  if (!listed(name)) return;
  const rec = ART.imgs[name];
  if (rec) {
    if (rec.state === 'failed') return;
    if (rec.state === 'pending') ART.pending = Math.max(0, ART.pending - 1);
    rec.ok = false; rec.state = 'failed';
    if (rec.img) rec.img.onload = rec.img.onerror = null;
  } else {
    ART.imgs[name] = { img: null, ok: false, state: 'failed', p: Promise.resolve(null) };
  }
  if (!ART.failed.includes(name)) ART.failed.push(name);
  ART.listeners.forEach((f) => f(name, false));
}

function bindImage(name, im) {
  const rec = { img: im, ok: false, state: 'pending', p: null };
  ART.imgs[name] = rec; ART.pending++;
  rec.p = new Promise((resolve) => {
    let settled = false;
    const settle = (ok) => {
      if (settled) return;
      settled = true;
      im.onload = im.onerror = null;
      const wasPending = rec.state === 'pending';
      const valid = !!ok && rec.state !== 'failed' && im.naturalWidth > 0 && im.naturalHeight > 0;
      rec.ok = valid;
      rec.state = valid ? 'ready' : 'failed';
      if (wasPending) ART.pending = Math.max(0, ART.pending - 1);
      if (!valid && !ART.failed.includes(name)) ART.failed.push(name);
      ART.listeners.forEach((f) => f(name, valid));
      resolve(valid ? im : null);
    };
    const onOk = () => {
      if (!(im.naturalWidth > 0 && im.naturalHeight > 0)) return settle(false);
      if (typeof im.decode === 'function') im.decode().then(() => settle(true), () => settle(false));
      else settle(true);
    };
    if (im.complete && im.getAttribute && im.getAttribute('src')) {
      if (im.naturalWidth > 0 && im.naturalHeight > 0) onOk();
      else settle(false);
    } else {
      im.addEventListener('load', onOk, { once: true });
      im.addEventListener('error', () => settle(false), { once: true });
    }
  });
  return rec.p;
}

// Observe an already-inserted DOM <img> once so it participates in single-settlement decode/failure tracking.
export function observe(im, name) {
  if (!listed(name)) return Promise.resolve(null);
  if (ART.imgs[name]) return ART.imgs[name].p;
  return bindImage(name, im);
}

// Load once; resolves once to the decoded image or null. Listeners run on both ready and failed settlement.
export function load(name) {
  if (!listed(name)) return Promise.resolve(null);
  if (ART.imgs[name]) return ART.imgs[name].p;
  const im = new Image();
  const p = bindImage(name, im);
  im.src = 'assets/' + name + '.webp';
  return p;
}
export function onLoad(f) { ART.listeners.push(f); }
export const loading = () => ART.pending > 0;
export function manifest() { return MAN; }
