import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractArticle, extractContent, extractTitle } from '../../js/desk/windows.js';

const built = new URL('../../_site/blog/wallet/index.html', import.meta.url);
const skip = fs.existsSync(built) ? false : 'build the site first (_site/blog/wallet/index.html)';

test('extractArticle returns the inner HTML of article.prose from a built post', { skip }, () => {
  const html = fs.readFileSync(built, 'utf8');
  const body = extractArticle(html);
  assert.match(body, /<h2 id="why-i-built-it">Why I built it<\/h2>/);
  assert.doesNotMatch(body, /<article/);
  assert.doesNotMatch(body, /site-bar/);
});

test('extractArticle throws when there is no article.prose', () => {
  assert.throws(() => extractArticle('<html><body><main><p>x</p></main></body></html>'), /article/);
  assert.throws(() => extractArticle(''), /article/);
});

test('extractArticle keeps nested articles balanced', () => {
  const out = extractArticle('<article class="prose"><p>a</p><article><p>b</p></article><p>c</p></article><p>after</p>');
  assert.equal(out, '<p>a</p><article><p>b</p></article><p>c</p>');
});

test('extractContent falls back to <main> for pages without article.prose', () => {
  const out = extractContent('<body><header>nav</header><main class="x"><h1>Hi</h1></main><footer>f</footer></body>');
  assert.equal(out, '<h1>Hi</h1>');
  assert.equal(extractContent('<article class="prose"><p>z</p></article>'), '<p>z</p>');
  assert.throws(() => extractContent('<p>none</p>'), /content/);
});

test('extractTitle reads the first h1 as plain text', { skip }, () => {
  assert.equal(extractTitle(fs.readFileSync(built, 'utf8')), 'Wallet');
  assert.equal(extractTitle('<h1 class="a">A <em>b</em> &amp; c</h1>'), 'A b & c');
  assert.equal(extractTitle('<p>none</p>'), '');
});

import { fragmentSelector } from '../../js/desk/windows.js';

test('fragmentSelector: bare # gives null, ids with quotes, colons, leading digits and percent escapes stay valid', () => {
  assert.equal(fragmentSelector('#'), null);
  const saved = globalThis.CSS;
  try {
    globalThis.CSS = undefined; // no CSS.escape: attribute form
    assert.equal(fragmentSelector('#fn:1'), '[id="fn:1"]');
    assert.equal(fragmentSelector('#1x'), '[id="1x"]');
    assert.equal(fragmentSelector('#a"b\\c'), '[id="a\\"b\\\\c"]');
    assert.equal(fragmentSelector('#caf%C3%A9'), '[id="café"]');
    assert.equal(fragmentSelector('#bad%'), '[id="bad%"]', 'malformed escape is kept raw, not thrown');
    globalThis.CSS = { escape: (s) => `ESC(${s})` };
    assert.equal(fragmentSelector('#fn:1'), '#ESC(fn:1)');
  } finally { globalThis.CSS = saved; }
});
