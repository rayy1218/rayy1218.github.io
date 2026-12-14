// STUB (Task 1): window manager placeholder. The login/windows stream replaces this file.

export function extractArticle(html) {
  throw new Error('not implemented');
}

export function createWindows({ root } = {}) {
  let current = null;
  return {
    async openPost(slug) { current = { kind: 'post', slug }; },
    openDock(name) { current = { kind: name }; },
    close() { current = null; },
    get current() { return current; },
  };
}
