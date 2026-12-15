// Drive only the game's frame callback. The browser and Playwright keep their native frames.
export function controlledFrames() {
  const raf = window.requestAnimationFrame.bind(window);
  let now = 100, next;
  window.requestAnimationFrame = fn => {
    if (fn.name !== 'loop') return raf(fn);
    if (next) throw Error('duplicate game frame');
    next = fn;
    return 731;
  };
  const cancel = window.cancelAnimationFrame.bind(window);
  window.cancelAnimationFrame = id => { if (id === 731) next = null; else cancel(id); };
  window.advance = (ms = 16) => {
    now += ms;
    const f = next; next = null;
    f?.(now);
    return window.__game.getState();
  };
  window.pulses = [];
  navigator.vibrate = p => { window.pulses.push(p); return true; };
}
export const press = (t, action, arg) => {
  const el = t.page.locator('[data-act="' + action + '"]' + (arg == null ? '' : '[data-arg="' + arg + '"]') + ':visible').first();
  return t.viewport === 'mobile' ? el.tap({ timeout: 4000 }) : el.click({ timeout: 4000 });
};
export const step = (t, ms) => t.page.evaluate(dt => advance(dt), ms);
export const shot = (t, label) => t.shot('w1b03-' + label, { wait: false });
