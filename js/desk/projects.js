// Project data for the desk: schema check and loader for /projects.json.

function bad() {
  return new Error('bad projects');
}

const isStr = (v) => typeof v === 'string';
const isStrOrNull = (v) => v === null || v === undefined || typeof v === 'string';

export function parseProjects(json) {
  if (!Array.isArray(json)) throw bad();
  return json.map((p) => {
    if (!p || typeof p !== 'object') throw bad();
    if (!isStr(p.slug) || !p.slug) throw bad();
    if (!isStr(p.title) || !isStr(p.url)) throw bad();
    if (!Array.isArray(p.stack) || !p.stack.every(isStr)) throw bad();
    if (!isStrOrNull(p.demo) || !isStrOrNull(p.code)) throw bad();
    return {
      slug: p.slug,
      url: p.url,
      title: p.title,
      date: isStr(p.date) ? p.date : '',
      dateLabel: isStr(p.dateLabel) ? p.dateLabel : '',
      summary: isStr(p.summary) ? p.summary : '',
      stack: p.stack.slice(),
      demo: p.demo ?? null,
      code: p.code ?? null,
    };
  });
}

export async function loadProjects(url = '/projects.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error('bad projects');
  return parseProjects(await res.json());
}
