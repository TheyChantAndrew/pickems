const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {JSDOM, VirtualConsole} = require('jsdom');
const {THEME_T, THEME_D, theme_for} = require('../lib/core');

const PAGES = ['index.html', 'submit.html', 'week6.html', 'week7.html'];
const SCHEDULE = '[["2026-11-01T07:00:00Z","thanksgiving","#24110a"],["2026-12-01T08:00:00Z","christmas","#0c2419"]]';

function page(file) {
  return fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
}

test('theme_for follows the Thanksgiving then Christmas schedule', () => {
  assert.deepEqual(THEME_D, ['halloween', '#1a0b08']);
  assert.deepEqual(THEME_T, [
    ['2026-11-01T07:00:00Z', 'thanksgiving', '#24110a'],
    ['2026-12-01T08:00:00Z', 'christmas', '#0c2419'],
  ]);
  assert.deepEqual(theme_for(Date.parse('2026-10-31T06:59:59Z')), {name: 'halloween', color: '#1a0b08'});
  assert.deepEqual(theme_for(Date.parse('2026-11-01T07:00:00Z')), {name: 'thanksgiving', color: '#24110a'});
  assert.deepEqual(theme_for(Date.parse('2026-12-01T07:59:59Z')), {name: 'thanksgiving', color: '#24110a'});
  assert.deepEqual(theme_for(Date.parse('2026-12-01T08:00:00Z')), {name: 'christmas', color: '#0c2419'});
  assert.deepEqual(theme_for(Date.parse('2026-12-25T20:00:00Z')), {name: 'christmas', color: '#0c2419'});
});

test('every inline theme switch agrees with theme_for and defaults to Christmas', () => {
  for (const file of PAGES) {
    const html = page(file);
    assert.match(html, new RegExp('var T=' + SCHEDULE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ',D=\\["halloween","#1a0b08"\\]'), file);
    assert.equal(JSON.stringify(THEME_T), SCHEDULE, file);
    assert.match(html, /<html lang="en" class="theme-christmas">/, file);
    assert.match(html, /<meta name="theme-color" content="#0c2419">/, file);
    assert.match(html, /<span class="ti-halloween">🎃<\/span><span class="ti-thanksgiving">🦃<\/span><span class="ti-christmas">🎄<\/span>/, file);
    assert.match(html, /\.theme-christmas \.ti-christmas\{display:inline\}/, file);
    assert.match(html, /html\.theme-christmas body\{background-color:#081910/, file);
    assert.match(html, /@keyframes xmas-snow/, file);
    assert.match(html, /@media \(prefers-reduced-motion:reduce\)\{html\.theme-christmas body::before\{animation:none\}/, file);
    assert.match(html, /pointer-events:none/, file);
  }
  for (const file of ['index.html', 'week6.html', 'week7.html']) {
    const html = page(file);
    assert.match(html, /@keyframes unpaid-pulse-who-xm/, file);
    assert.match(html, /@media \(prefers-reduced-motion:reduce\)\{html\.theme-christmas \.picks tr\.unpaid td\.who\{animation:none\}/, file);
    assert.match(html, /html\.theme-christmas tr\.lead td:not\(\[class\*="pick-"\]\)/, file);
  }
  assert.match(page('submit.html'), /html\.theme-christmas \.team\.on\{background:#15803d/);
  assert.match(page('index.html'), /class="theme-christmas"/);
  assert.match(page('submit.html'), /<body class="live theme-christmas season-over">/);
  assert.match(page('week6.html'), /<body class="theme-christmas">/);
  assert.match(page('week7.html'), /<body class="theme-christmas">/);
});

function load(file, {search = '', now} = {}) {
  const html = page(file);
  const vc = new VirtualConsole();
  vc.on('jsdomError', () => {});
  return new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://fambash-pickems.vercel.app/' + file.replace('index.html', '') + search,
    virtualConsole: vc,
    beforeParse(window) {
      if (now != null) window.Date.now = () => now;
      window.fetch = () => Promise.resolve({ok: false, json: async () => ({ok: false})});
      window.setInterval = () => 0;
    },
  });
}

function shown(dom) {
  const doc = dom.window.document;
  const display = (sel) => dom.window.getComputedStyle(doc.querySelector(sel)).display;
  const out = {
    theme: doc.documentElement.getAttribute('data-theme'),
    html: doc.documentElement.className,
    body: doc.body.className,
    color: doc.querySelector('meta[name="theme-color"]').getAttribute('content'),
    halloween: display('.ti-halloween'),
    thanksgiving: display('.ti-thanksgiving'),
    christmas: display('.ti-christmas'),
  };
  dom.window.close();
  return out;
}

test('the page script applies Christmas after Dec 1 PT and still previews the other themes', () => {
  const dec = Date.parse('2026-12-08T18:00:00Z');
  const nov = Date.parse('2026-11-15T18:00:00Z');
  const oct = Date.parse('2026-10-15T18:00:00Z');

  for (const file of ['index.html', 'submit.html']) {
    const on = shown(load(file, {now: dec}));
    assert.equal(on.theme, 'christmas', file);
    assert.match(on.html, /theme-christmas/, file);
    assert.match(on.body, /theme-christmas/, file);
    assert.equal(on.color, '#0c2419', file);
    assert.equal(on.christmas, 'inline', file);
    assert.equal(on.halloween, 'none', file);
    assert.equal(on.thanksgiving, 'none', file);

    const turkey = shown(load(file, {search: '?theme=thanksgiving', now: dec}));
    assert.equal(turkey.theme, 'thanksgiving', file);
    assert.equal(turkey.color, '#24110a', file);
    assert.equal(turkey.thanksgiving, 'inline', file);
    assert.equal(turkey.christmas, 'none', file);
    assert.equal(turkey.halloween, 'none', file);

    const pumpkin = shown(load(file, {search: '?theme=halloween', now: dec}));
    assert.equal(pumpkin.theme, 'halloween', file);
    assert.equal(pumpkin.color, '#1a0b08', file);
    assert.equal(pumpkin.halloween, 'inline', file);
    assert.equal(pumpkin.christmas, 'none', file);
    assert.equal(pumpkin.thanksgiving, 'none', file);

    const tree = shown(load(file, {search: '?theme=christmas', now: oct}));
    assert.equal(tree.theme, 'christmas', file);
    assert.equal(tree.color, '#0c2419', file);
    assert.equal(tree.christmas, 'inline', file);

    assert.equal(shown(load(file, {now: nov})).theme, 'thanksgiving', file);
    assert.equal(shown(load(file, {now: oct})).theme, 'halloween', file);
    assert.equal(shown(load(file, {search: '?theme=nope', now: dec})).theme, 'christmas', file);
  }
});

test('a pinned theme beats the date and loses to ?theme=', () => {
  const html = page('index.html').replace(
    '<html lang="en" class="theme-christmas">',
    '<html lang="en" class="theme-christmas" data-theme-pin="thanksgiving">');
  const vc = new VirtualConsole();
  vc.on('jsdomError', () => {});
  const pinned = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://fambash-pickems.vercel.app/',
    virtualConsole: vc,
    beforeParse(window) {
      window.Date.now = () => Date.parse('2026-12-08T18:00:00Z');
      window.fetch = () => Promise.resolve({ok: false, json: async () => ({ok: false})});
      window.setInterval = () => 0;
    },
  });
  assert.equal(pinned.window.document.documentElement.getAttribute('data-theme'), 'thanksgiving');

  const query = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://fambash-pickems.vercel.app/?theme=christmas',
    virtualConsole: vc,
    beforeParse(window) {
      window.Date.now = () => Date.parse('2026-12-08T18:00:00Z');
      window.fetch = () => Promise.resolve({ok: false, json: async () => ({ok: false})});
      window.setInterval = () => 0;
    },
  });
  assert.equal(query.window.document.documentElement.getAttribute('data-theme'), 'christmas');
  pinned.window.close();
  query.window.close();
});
