// STUB (Task 1): window manager placeholder. The login/windows stream replaces this file.
// Contract: `desk:window-closed` (CustomEvent on `root`) fires once on EVERY close, user or programmatic,
// after `current` is null and only when a window was open. close() must not be re-entered from the listener.

export function extractArticle(html) {
  throw new Error('not implemented');
}

export function createWindows({ root } = {}) {
  let current = null;
  return {
    async openPost(slug) { current = { kind: 'post', slug }; },
    openDock(name) { current = { kind: name }; },
    close() {
      if (!current) return;
      current = null;
      root?.dispatchEvent(new CustomEvent('desk:window-closed'));
    },
    get current() { return current; },
  };
}
