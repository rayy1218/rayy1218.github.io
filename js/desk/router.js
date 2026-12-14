// Path <-> view mapping for the desk. Only /blog/<slug>/ is a deep link into a post window.

export function parsePath(pathname) {
  const m = /^\/blog\/([^/]+)\/?$/.exec(pathname || '/');
  if (m) return { view: 'post', slug: decodeURIComponent(m[1]) };
  return { view: 'home' };
}

export function pathFor(slug) {
  return slug ? `/blog/${slug}/` : '/';
}
