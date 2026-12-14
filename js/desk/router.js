// Path <-> view mapping for the desk. Only /blog/<slug>/ is a deep link into a post window.

export function parsePath(pathname) {
  const m = /^\/blog\/([^/]+)\/?(?:index\.html)?$/.exec(pathname || '/');
  if (m) {
    try {
      return { view: 'post', slug: decodeURIComponent(m[1]) };
    } catch {
      return { view: 'home' };
    }
  }
  return { view: 'home' };
}

export function pathFor(slug) {
  return slug ? `/blog/${slug}/` : '/';
}
