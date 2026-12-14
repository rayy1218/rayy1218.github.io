// STUB (Task 1): login is never shown yet. The login/windows stream replaces this file.

export function shouldShowLogin(storage) {
  return false;
}

export function createLogin({ root, onUnlock } = {}) {
  return {
    setProgress(p) {},
    setReady() {},
    setFailed() {},
    unlock() {},
    isShown: false,
  };
}
