// STUB (Task 1): contract-conforming placeholder. The 3D scene stream replaces this file.

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function createDeskScene({ container, projects = [], quality, reducedMotion, onProgress = () => {} } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'desk-stub-canvas';
  canvas.style.cssText = 'display:block;width:100%;height:100%;background:#0b0b10';
  container.appendChild(canvas);

  const listeners = { hover: [], select: [] };
  let loaded = null;
  let hover = null;

  for (const p of [0.25, 0.5, 1]) {
    await tick();
    onProgress(p);
  }

  return {
    on(evt, cb) { (listeners[evt] ||= []).push(cb); },
    setHover(slug) { hover = slug ?? null; },
    async insert(slug) { loaded = slug; },
    async eject() { loaded = null; },
    get loaded() { return loaded; },
    get hover() { return hover; },
    dispose() {},
  };
}
