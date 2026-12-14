// Window manager: one window at a time over the scene (post bodies and the About/Contact/Resume dock pages).
// Content is fetched from the standalone pages, so the HTML on disk stays the single source of truth.
import { pathFor } from './router.js';

const DOCK = {
  about: { title: 'About', url: '/about.html' },
  contact: { title: 'Contact', url: '/contact.html' },
  resume: { title: 'Resume', url: '/resume.html' },
};
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FADE_MS = 200;
const DOCK_TITLES = new Set(Object.values(DOCK).map((d) => d.title));

// Inner HTML of the first element matching `openRe`, balancing nested <tag> elements. null when absent.
function innerOf(html, openRe, tag) {
  const open = openRe.exec(String(html ?? ''));
  if (!open) return null;
  const start = open.index + open[0].length;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = start;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index);
  }
  return null;
}

const ARTICLE_RE = /<article\b[^>]*\bclass\s*=\s*["'][^"']*\bprose\b[^"']*["'][^>]*>/i;
const MAIN_RE = /<main\b[^>]*>/i;

export function extractArticle(html) {
  const out = innerOf(html, ARTICLE_RE, 'article');
  if (out === null) throw new Error('no article.prose in page');
  return out;
}

// Posts and the About page carry article.prose; Contact and Resume only have <main>.
export function extractContent(html) {
  const out = innerOf(html, ARTICLE_RE, 'article') ?? innerOf(html, MAIN_RE, 'main');
  if (out === null) throw new Error('no content in page');
  return out;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

// Selector for a footnote-style "#id" link, or null for a bare "#". Ids may hold quotes, colons, digits first, percent escapes.
export function fragmentSelector(href) {
  let id = String(href ?? '').slice(1);
  try { id = decodeURIComponent(id); } catch { /* keep the raw id */ }
  if (!id) return null;
  if (typeof CSS !== 'undefined' && CSS.escape) return `#${CSS.escape(id)}`;
  return `[id="${id.replace(/["\\]/g, '\\$&')}"]`; // attribute form is valid for any id
}

// First <h1> as plain text, '' when missing.
export function extractTitle(html) {
  const m = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(String(html ?? ''));
  if (!m) return '';
  return m[1].replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();
}

export function createWindows({ root } = {}) {
  const doc = root?.ownerDocument ?? globalThis.document;
  const cache = new Map();
  let current = null;
  let token = 0;
  let el = null;
  let opener = null;
  let uid = 0;
  const baseTitle = doc?.title; // restored on close; a post window sets '<Title> | Ray Tham' so history entries and bookmarks are named

  async function page(url) {
    if (cache.has(url)) return cache.get(url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    cache.set(url, text);
    return text;
  }

  function build(title) {
    const id = `win-title-${++uid}`;
    const win = doc.createElement('section');
    win.className = 'win';
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-labelledby', id);
    win.tabIndex = -1;
    win.innerHTML =
      '<header class="win-bar"><h2 class="win-title"></h2>' +
      '<button type="button" class="win-close" aria-label="Close window"><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></header>' +
      '<div class="win-body" tabindex="0" aria-busy="true"><p class="win-note">Loading</p></div>';
    const h = win.querySelector('.win-title');
    h.id = id;
    h.textContent = title;
    win.querySelector('.win-close').addEventListener('click', () => api.close());
    win.querySelector('.win-body').addEventListener('click', fragmentClick);
    return win;
  }

  // The window is non-modal (the dock stays usable), so Tab cycles through the window and then the dock.
  function trap(e) {
    if (e.key !== 'Tab' || !el || !current) return;
    const dock = doc.getElementById('dock');
    const visible = (n) => !n.hidden && n.getClientRects().length;
    const items = [...el.querySelectorAll(FOCUSABLE), ...(dock ? dock.querySelectorAll(FOCUSABLE) : [])].filter(visible);
    if (!items.length) { e.preventDefault(); el.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const at = doc.activeElement;
    if (e.shiftKey && (at === first || at === el)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    else if (!items.includes(at) && at !== el) { e.preventDefault(); first.focus(); }
  }

  // In-page links (footnotes) scroll inside the window; they must not change the URL or the history model.
  function fragmentClick(e) {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    const sel = fragmentSelector(a.getAttribute('href'));
    if (sel) el?.querySelector(sel)?.scrollIntoView?.({ block: 'start' });
  }

  function onKey(e) {
    if (e.key === 'Escape' && current && !e.defaultPrevented) { e.preventDefault(); api.close(); }
    else trap(e);
  }

  function show(title, loadingKey) {
    const prev = el;
    const active = doc.activeElement;
    if (!prev && active && active !== doc.body && !root.contains(active)) opener = active;
    else if (prev && active && active !== doc.body && !prev.contains(active) && !root.contains(active)) opener = active;
    prev?.remove();
    el = build(title);
    el.dataset.window = loadingKey;
    root.appendChild(el);
    void el.offsetWidth; // let the opacity transition start from 0
    el.classList.add('in');
    if (!prev) doc.addEventListener('keydown', onKey);
    el.focus();
    return el;
  }

  function fill(win, title, html) {
    const body = win.querySelector('.win-body');
    const tpl = doc.createElement('template');
    tpl.innerHTML = html;
    tpl.content.querySelectorAll('script, style, link, base, meta, iframe, object, embed').forEach((n) => n.remove());
    for (const n of tpl.content.querySelectorAll('*')) {
      for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
      if (n.id) n.id = `win-${n.id}`; // kramdown heading ids must not collide with #login, #scene, #dock...
      const h = n.getAttribute('href');
      if (h && h.startsWith('#') && h.length > 1) n.setAttribute('href', `#win-${h.slice(1)}`);
    }
    // The title bar already names a dock window: drop a leading <h1> that repeats it.
    const h1 = tpl.content.querySelector('h1');
    if (h1 && title && h1.textContent.trim().toLowerCase() === title.toLowerCase() && DOCK_TITLES.has(title)) h1.remove();
    body.textContent = '';
    const wrap = doc.createElement('div');
    wrap.className = 'prose win-prose';
    wrap.appendChild(tpl.content);
    body.appendChild(wrap);
    body.removeAttribute('aria-busy');
    body.scrollTop = 0;
    if (title) win.querySelector('.win-title').textContent = title;
  }

  function failed(win, url) {
    const body = win.querySelector('.win-body');
    body.removeAttribute('aria-busy');
    body.textContent = '';
    const p = doc.createElement('p');
    p.className = 'win-note';
    p.append('This page could not be loaded. ');
    const a = doc.createElement('a');
    a.href = url;
    a.textContent = 'Open it on its own page.';
    p.appendChild(a);
    body.appendChild(p);
  }

  async function load(kind, slug, url, title, pick) {
    const mine = ++token;
    current = slug ? { kind, slug } : { kind };
    const win = show(title || 'Loading', slug ?? kind);
    try {
      const html = await page(url);
      if (mine !== token || !current) return;
      fill(win, title || extractTitle(html) || slug, pick(html));
      if (kind === 'post' && doc && typeof baseTitle === 'string') doc.title = `${title || extractTitle(html) || slug} | Ray Tham`;
    } catch (err) {
      if (mine !== token || !current) return;
      console.warn('desk: window content failed', url, err?.message ?? err);
      failed(win, url);
    }
  }

  const api = {
    openPost(slug) {
      return load('post', slug, pathFor(slug), '', extractArticle);
    },
    openDock(name) {
      const d = DOCK[name];
      if (!d) return Promise.resolve();
      return load(name, null, d.url, d.title, extractContent);
    },
    close() {
      if (!current) return;
      current = null;
      token++;
      if (doc && typeof baseTitle === 'string') doc.title = baseTitle;
      doc.removeEventListener('keydown', onKey);
      const gone = el;
      el = null;
      if (gone) {
        gone.classList.remove('in');
        gone.classList.add('out');
        gone.setAttribute('aria-hidden', 'true');
        setTimeout(() => gone.remove(), FADE_MS);
      }
      const back = opener;
      opener = null;
      if (back && back.isConnected && typeof back.focus === 'function') back.focus();
      root?.dispatchEvent(new CustomEvent('desk:window-closed'));
    },
    get current() { return current; },
  };
  return api;
}
