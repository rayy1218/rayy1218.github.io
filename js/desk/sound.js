// STUB (Task 1): no-op sound. The login/windows stream replaces this file.

export function createSound(storage) {
  let muted = false;
  return {
    async unlock() {},
    play(name) {},
    setMuted(m) { muted = !!m; },
    get muted() { return muted; },
  };
}
