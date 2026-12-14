// Navigation controller: serialises scene insert/eject, keeps the URL and history in step with the open window,
// and lets a later action (close, Esc, Back, another open) cancel an open that is still running.
// All collaborators are injected so the orders can be unit-tested against a slow scene.
//
// Sounds: nav owns the insert and eject sounds. A swap (open B while A is loaded) is an explicit eject (sound, then scene.eject) followed by
// an insert (scene.insert, then sound), so each swap makes exactly one of each; the scene never ejects on its own.
// Focus: the post window's opener is the cassette that started it. When the window closes (or the open is cancelled) focus goes to that
// cassette's proxy button via scene.focusCassette(slug, {ring}); the 3D focus ring shows only when the open came from the keyboard.
import { parsePath, pathFor } from './router.js';

export function createNav({ scene, projects, windows, sound, hist, loc }) {
  let nav = 0; // bumped by every close and every new open; async steps compare it after each await
  let opening = null; // {slug, my} while an open is running
  let ejecting = null;
  let pushed = false; // the current history entry was pushed by us (so Back undoes it)
  let selfPops = 0; // popstates caused by our own history.back()
  let dockTok = 0; // a later open or dock click cancels a dock open that is still waiting for an eject
  let from = null; // {slug, keyboard}: the cassette whose proxy button gets focus back when the post closes
  let busy = Promise.resolve(); // every scene.insert/eject runs through here, one at a time
  const run = (fn) => { const p = busy.then(fn); busy = p.catch(() => {}); return p; };
  const onPost = () => parsePath(loc.pathname).view === 'post';

  // Back to '/': undo our own pushState with history.back(), otherwise replace (so Back never reopens the post).
  function resetUrl() {
    if (!onPost()) { pushed = false; return; }
    if (selfPops > 0) return; // our history.back() is still pending: the location has not moved yet
    if (pushed) { pushed = false; selfPops++; hist.back(); } else hist.replaceState(null, '', pathFor(null));
  }

  // Runs on every window close (the desk:window-closed event) and from close(). Cancels a running open.
  // The eject starts, and its sound plays, in exactly one place: here.
  function afterClose() {
    nav++;
    const pending = !!opening;
    opening = null;
    resetUrl();
    const s = scene();
    const back = from;
    from = null;
    if (back && s?.focusCassette) s.focusCassette(back.slug, { ring: back.keyboard });
    if (!s) return Promise.resolve();
    if (ejecting) return ejecting;
    if (!s.loaded && !pending) return busy;
    ejecting = run(async () => {
      if (!s.loaded) return; // the insert was cancelled before it started
      sound?.play('eject');
      await s.eject();
    }).finally(() => { ejecting = null; });
    return ejecting;
  }

  // No-op in fallback mode and for unknown slugs.
  async function open(slug, { fromPop = false, restore = false, source = null } = {}) {
    const s = scene();
    if (!s || !projects().some((p) => p.slug === slug)) return;
    dockTok++;
    if (opening?.slug === slug) return; // double click
    if (!opening && windows.current?.slug === slug && s.loaded === slug) return;
    if (windows.current && windows.current.kind !== 'post') windows.close(); // before the token: its event bumps nav
    const my = ++nav;
    opening = { slug, my };
    from = { slug, keyboard: source === 'keyboard' };
    try {
      await run(async () => { // waits for a running eject or insert
        if (my !== nav) return;
        if (s.loaded && s.loaded !== slug) { sound?.play('eject'); await s.eject(); } // swap: eject A ourselves so its sound plays
        if (my === nav) await s.insert(slug);
      });
      if (my !== nav) return;
      sound?.play('insert');
      await windows.openPost(slug);
      if (my !== nav) return;
      const path = pathFor(slug);
      if (restore) { hist.replaceState({ slug }, '', path); return; } // entry was ours but not pushed: close replaces
      if (fromPop) { pushed = true; return; }
      if (loc.pathname === path) return;
      if (pushed && onPost()) hist.replaceState({ slug }, '', path); // post to post: one entry
      else { hist.pushState({ slug }, '', path); pushed = true; }
    } finally {
      if (opening?.my === my) opening = null;
    }
  }

  async function close() {
    const had = !!windows.current;
    windows.close(); // fires desk:window-closed, which runs afterClose()
    if (!had) await afterClose(); // a loaded or still-loading cassette with no open window
    else await ejecting;
  }

  async function openDock(name, button) {
    const d = ++dockTok;
    if (windows.current?.kind === 'post' || opening) await close(); // a dock window replaces the post
    if (d !== dockTok) return; // another dock click or a post open came in meanwhile
    button?.focus?.(); // close() returned focus to the post's opener; the dock window should return to its own button
    await windows.openDock(name);
  }

  function popstate() {
    if (selfPops > 0) { selfPops--; return; } // our own history.back(): already handled
    const r = parsePath(loc.pathname);
    if (r.view === 'post') return open(r.slug, { fromPop: true });
    pushed = false; // we are now before our own entry
    // Only a post (or a loaded or loading tape) belongs to history; a dock window opened meanwhile stays.
    if (windows.current?.kind === 'post' || opening || scene()?.loaded) return close();
  }

  // Esc while an open is running (no window yet to catch it).
  function escape() {
    if (!windows.current && (opening || scene()?.loaded)) return close();
  }

  return { open, close, openDock, afterClose, popstate, escape, get opening() { return !!opening; } };
}
