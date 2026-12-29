const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {JSDOM, VirtualConsole} = require('jsdom');

const TEXT = /Heads up: starting Week 15 \(next week\), the buy-in goes up to \$20\./;
const STILL = /Week 14 is still \$10\./;

function page(file) {
  return fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
}

function board(week) {
  return {
    week, current_week: week, year: 2026, season_over: false,
    status: {
      week, state: 'open', text: {}, games_final: 0, games_total: 16,
      submit_open: true, picks_locked: false, payout: 0, entries: 0, leaders: []
    },
    players: [], games: []
  };
}

function gamesPayload(week, {current} = {}) {
  const games = [];
  for (let i = 0; i < 4; i++) {
    const away = 'A' + i, home = 'H' + i;
    games.push({
      matchup: away + ' @ ' + home, away, home, away_team: 'Away ' + i, home_team: 'Home ' + i,
      kickoff: '2026-12-13T18:00:00Z', kickoff_label: 'Sun 12/13 10:00AM PT', is_monday: false,
      locked: false, lock_at: '2026-12-13T18:00:00Z'
    });
  }
  return {
    ok: true, week, current_week: current === undefined ? week : current, season_over: false, open: true, locked: false,
    now: '2026-12-09T18:00:00.000Z', lock_at: games[0].lock_at,
    tiebreaker_game: games[3].matchup, tiebreaker_lock_at: games[3].lock_at, tiebreaker_locked: false,
    games
  };
}

function waitFor(fn, ms = 2000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      let ok = false;
      try { ok = fn(); } catch (e) { ok = false; }
      if (ok) { clearInterval(timer); resolve(); }
      else if (Date.now() - start > ms) {
        clearInterval(timer);
        reject(new Error('timed out'));
      }
    }, 15);
  });
}

function load(file, fetchImpl) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e)));
  const dom = new JSDOM(page(file), {
    url: 'https://fambash-pickems.vercel.app/' + (file === 'index.html' ? '' : 'submit'),
    runScripts: file === 'index.html' ? 'outside-only' : 'dangerously',
    virtualConsole: vc,
    beforeParse(window) {
      window.setInterval = () => 0;
      window.fetch = fetchImpl;
    }
  });
  if (file === 'index.html') {
    dom.window.eval(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'));
  }
  return {dom, errors};
}

test('both pages carry a reusable Week 15 buy-in announcement', () => {
  for (const file of ['index.html', 'submit.html']) {
    const html = page(file);
    assert.match(html, /class="announce"/, file);
    assert.match(html, /data-until-week="15"/, file);
    assert.match(html, /role="status"/, file);
    assert.match(html, TEXT, file);
    assert.match(html, STILL, file);
    assert.match(html, /\.announce\[hidden\]\{display:none!important\}/, file);
    assert.match(html, /html\.theme-thanksgiving \.announce\{/, file);
    assert.match(html, /html\.theme-christmas \.announce\{[^}]*#e4c15a/, file);
    assert.match(html, /html\.theme-christmas \.announce\{[^}]*#c4273a/, file);
    assert.match(html, /@media \(max-width:440px\)\{\.announce\{/, file);
    assert.doesNotMatch(html, /@keyframes announce/, file);
  }
  const home = page('index.html');
  const submit = page('submit.html');
  assert.ok(home.indexOf('class="announce"') < home.indexOf('id="sec-champs"'));
  assert.ok(home.indexOf('id="sec-champs"') < home.indexOf('id="status-card"'));
  assert.ok(submit.indexOf('class="announce"') < submit.indexOf('id="topnote"'));
  assert.match(home, /That's a wrap on the 2026 Fam Bash Pickems season/);
  assert.match(submit, /That's a wrap on the 2026 Fam Bash Pickems season/);
  assert.match(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'), /syncAnnounce\(b\.current_week\)/);
  assert.match(submit, /syncAnnounce\(s\.current_week\)/);
});

test('the home banner shows while the live week is 14 and hides at week 15', async () => {
  let payload = board(14);
  const {dom, errors} = load('index.html', () => Promise.resolve({ok: true, json: async () => payload}));
  const doc = dom.window.document;
  const banner = doc.querySelector('.announce');
  assert.equal(banner.getAttribute('role'), 'status');
  assert.equal(banner.getAttribute('data-until-week'), '15');
  assert.equal(banner.parentElement.tagName, 'MAIN');
  assert.equal(banner.nextElementSibling.classList.contains('wrapup'), true);
  assert.match(banner.textContent, TEXT);
  assert.match(banner.textContent, STILL);

  await waitFor(() => /Week 14/.test(doc.querySelector('.meta').textContent));
  assert.equal(banner.hidden, false);
  assert.notEqual(dom.window.getComputedStyle(banner).display, 'none');

  const later = banner.cloneNode(true);
  later.setAttribute('data-until-week', '20');
  banner.after(later);

  payload = board(15);
  dom.window.PickemsLive.refresh();
  await waitFor(() => banner.hidden === true && /Week 15/.test(doc.querySelector('.meta').textContent));
  assert.equal(dom.window.getComputedStyle(banner).display, 'none');
  assert.equal(later.hidden, false, 'a later until-week stays up');
  assert.match(banner.textContent, /\$20/);

  payload = board(14);
  dom.window.PickemsLive.refresh();
  await waitFor(() => banner.hidden === false);
  assert.notEqual(dom.window.getComputedStyle(banner).display, 'none');
  assert.deepEqual(errors, []);
  dom.window.close();
});

test('a failed home-page load leaves the wrap-up up and the old $20 banner hidden', async () => {
  const {dom, errors} = load('index.html', () => Promise.reject(new Error('offline')));
  const doc = dom.window.document;
  const banner = doc.querySelector('.announce');
  const wrap = doc.querySelector('.announce.wrapup');
  await waitFor(() => doc.getElementById('board-error') && !doc.getElementById('board-error').hidden);
  assert.equal(banner.hidden, true);
  assert.equal(wrap.hidden, false);
  assert.match(wrap.textContent, /That's a wrap on the 2026 Fam Bash Pickems season/);
  assert.equal(banner.isConnected, true);
  assert.deepEqual(errors, []);
  dom.window.close();
});

test('the submit banner follows current_week and survives a failed load', async () => {
  async function open(impl) {
    const {dom, errors} = load('submit.html', impl);
    const doc = dom.window.document;
    const banner = doc.querySelector('.announce');
    assert.equal(banner.parentElement.tagName, 'MAIN');
    assert.equal(banner.nextElementSibling.classList.contains('wrapup'), true);
    assert.match(banner.textContent, TEXT);
    assert.match(banner.textContent, STILL);
    return {dom, doc, banner, errors};
  }

  const shown = await open(() => Promise.resolve({ok: true, json: async () => gamesPayload(14)}));
  await waitFor(() => /Week 14/.test(shown.doc.querySelector('header h1').textContent));
  assert.equal(shown.banner.hidden, false);
  assert.notEqual(shown.dom.window.getComputedStyle(shown.banner).display, 'none');
  assert.deepEqual(shown.errors, []);
  shown.dom.window.close();

  const hidden = await open(() => Promise.resolve({ok: true, json: async () => gamesPayload(15)}));
  await waitFor(() => hidden.banner.hidden === true);
  assert.equal(hidden.dom.window.getComputedStyle(hidden.banner).display, 'none');
  assert.match(hidden.doc.querySelector('header h1').textContent, /Week 15/);
  assert.deepEqual(hidden.errors, []);
  hidden.dom.window.close();

  const unknown = await open(() => Promise.resolve({
    ok: true, json: async () => gamesPayload(15, {current: null})
  }));
  await waitFor(() => /Week 15/.test(unknown.doc.querySelector('header h1').textContent));
  assert.equal(unknown.banner.hidden, false);
  unknown.dom.window.close();

  const failed = await open(() => Promise.reject(new Error('offline')));
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(failed.banner.hidden, true);
  assert.equal(failed.doc.querySelector('.announce.wrapup').hidden, false);
  assert.equal(failed.banner.isConnected, true);
  assert.deepEqual(failed.errors, []);
  failed.dom.window.close();
});
