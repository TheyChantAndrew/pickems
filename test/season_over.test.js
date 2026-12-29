const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {JSDOM, VirtualConsole} = require('jsdom');
const {seasonOver, setSeasonOverForTests} = require('../lib/schedule');
const {submit} = require('../lib/core');

function page(file) {
  return fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');
}

function waitFor(fn, ms = 2000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      let ok = false;
      try { ok = fn(); } catch (e) { ok = false; }
      if (ok) { clearInterval(timer); resolve(); }
      else if (Date.now() - start > ms) { clearInterval(timer); reject(new Error('timed out')); }
    }, 15);
  });
}

test('submit is refused while the season is over', async () => {
  setSeasonOverForTests(null);
  await assert.rejects(
    () => submit({}, {week: 16, open: true, games: []}, 16, {week: 16, name: 'Andy', tag: 'Comish', picks: {}}, Date.now(), 'ip'),
    err => err && err.code === 'SEASON'
  );
});

test('the season-over flag is on and the wrap-up copy is on both pages', () => {
  assert.equal(seasonOver(), true);
  const home = page('index.html');
  const submit = page('submit.html');
  assert.match(home, /class="theme-christmas season-over"/);
  assert.match(submit, /class="live theme-christmas season-over"/);
  assert.match(home, /That's a wrap on the 2026 Fam Bash Pickems season/);
  assert.match(submit, /That's a wrap on the 2026 Fam Bash Pickems season/);
  assert.match(home, /Mario, our season leader with 5 weekly wins \(\$510\)/);
  assert.match(home, /id="season-recap"/);
  assert.match(home, /5 wins · \$510/);
  assert.match(home, /Total paid out/);
  assert.match(home, /\$1420/);
  assert.match(home, /id="season-donors"/);
  assert.match(home, /Top Donators/);
  assert.match(home, /Most paid in without a weekly win\. Thanks for funding the pot!/);
  const donors = [...home.matchAll(/<li data-rank="(\d+)"><span class="who"><span class="rk">([^<]+)<\/span><span class="nm">([^<]+)<\/span><\/span><span class="sub">([^<]+)<\/span><\/li>/g)]
    .map(m => ({rank: m[1], label: m[2], name: m[3], paid: m[4]}));
  assert.deepEqual(donors, [
    {rank: '1', label: 'T1', name: 'David (Cool Cats)', paid: '$130 · 12 weeks'},
    {rank: '1', label: 'T1', name: 'Oscar Garcia (Cool Cats)', paid: '$130 · 12 weeks'},
    {rank: '3', label: 'T3', name: 'Wablo', paid: '$60 · 6 weeks'},
    {rank: '3', label: 'T3', name: 'Nick G (Da Unc)', paid: '$60 · 5 weeks'},
    {rank: '5', label: '5', name: 'Cristian', paid: '$40 · 4 weeks'},
    {rank: '6', label: '6', name: 'El Cookie', paid: '$30 · 3 weeks'}
  ]);
  assert.ok(home.indexOf('id="season-recap"') < home.indexOf('id="season-donors"'));
  assert.ok(home.indexOf('id="season-donors"') < home.indexOf('id="sec-champs"'));
  assert.doesNotMatch(home, /Your name could be next/);
  assert.match(home, /That's a wrap on the 2026 season/);
  assert.ok(home.indexOf('announce wrapup') < home.indexOf('id="sec-champs"'));
  assert.ok(home.indexOf('id="sec-champs"') < home.indexOf('id="sec-standings"'));
  assert.match(submit, /Picks are closed for the season/);
  assert.match(fs.readFileSync(path.join(__dirname, '../lib/schedule.js'), 'utf8'), /const SEASON_OVER = true/);
});

test('the home page features the Hall under the wrap-up and hides pick invites', async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e)));
  const payload = {
    week: 16, current_week: 16, year: 2026, season_over: true, fee: 50,
    status: {
      week: 16, state: 'final', text: {payout: '$100', pot: '$100', entries: '3 entries', leader: 'Andy · 10', leader_short: 'Andy', lock: 'All picks locked', updated: ''},
      games_final: 16, games_total: 16, submit_open: false, picks_locked: true, payout: 100, pot: 100, entries: 3, leaders: []
    },
    players: [
      {key: 'andy-comish', name: 'Andy', tag: 'Comish', paid: true, score: 10, rank: 1, picks: {}},
      {key: 'mario', name: 'Mario Ibarra', tag: 'Niños Bonitos', paid: true, score: 9, rank: 2, picks: {}},
      {key: 'oscar', name: 'Oscar Garcia', tag: 'Cool cats', paid: false, void: true, score: 10, rank: 3, picks: {}}
    ],
    games: []
  };
  const dom = new JSDOM(page('index.html'), {
    url: 'https://fambash-pickems.vercel.app/',
    runScripts: 'outside-only',
    virtualConsole: vc,
    beforeParse(window) {
      window.setInterval = () => 0;
      window.fetch = () => Promise.resolve({ok: true, json: async () => payload});
    }
  });
  dom.window.eval(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'));
  const doc = dom.window.document;
  await waitFor(() => /Andy/.test(doc.getElementById('standings').textContent) && /season complete/.test(doc.querySelector('.meta').textContent));
  const wrap = doc.querySelector('.announce.wrapup');
  const hall = doc.getElementById('sec-champs');
  const standings = doc.getElementById('sec-standings');
  assert.equal(wrap.hidden, false);
  assert.equal(doc.querySelector('.announce[data-until-week]').hidden, true);
  assert.equal(doc.getElementById('season-recap').hidden, false);
  assert.equal(doc.getElementById('season-donors').hidden, false);
  assert.deepEqual([...doc.querySelectorAll('#season-donors .nm')].map(el => el.textContent), [
    'David (Cool Cats)', 'Oscar Garcia (Cool Cats)', 'Wablo', 'Nick G (Da Unc)', 'Cristian', 'El Cookie'
  ]);
  assert.ok(wrap.compareDocumentPosition(hall) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(hall.compareDocumentPosition(standings) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.match(doc.querySelector('.hype').textContent, /wrap on the 2026 season/);
  assert.doesNotMatch(doc.querySelector('.hype').textContent, /could be next/);
  const cta = doc.querySelector('.cta');
  if (cta) assert.equal(cta.hidden || dom.window.getComputedStyle(cta).display === 'none', true);
  assert.match(doc.getElementById('standings').textContent, /Andy/);
  assert.equal(doc.querySelector('[data-hook="payout"]').textContent, '$100');
  assert.deepEqual(errors, []);
  dom.window.close();
});

test('the submit page stays closed for the season', async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e)));
  const games = [{
    matchup: 'NYG @ DET', away: 'NYG', home: 'DET', away_team: 'Giants', home_team: 'Lions',
    kickoff: '2026-12-29T01:15:00Z', kickoff_label: 'Mon 12/28 5:15PM PT', is_monday: true,
    locked: true, lock_at: '2026-12-25T01:15:00Z'
  }];
  const dom = new JSDOM(page('submit.html'), {
    url: 'https://fambash-pickems.vercel.app/submit',
    runScripts: 'dangerously',
    virtualConsole: vc,
    beforeParse(window) {
      window.setInterval = () => 0;
      window.fetch = () => Promise.resolve({ok: true, json: async () => ({
        ok: true, week: 16, current_week: 16, season_over: true, fee: 50, open: false, locked: true,
        games
      })});
    }
  });
  const doc = dom.window.document;
  await waitFor(() => /Season complete/.test(doc.querySelector('header h1').textContent));
  assert.equal(doc.body.classList.contains('season-over'), true);
  assert.equal(doc.querySelector('.announce.wrapup').hidden, false);
  assert.equal(doc.querySelector('.announce[data-until-week]').hidden, true);
  assert.match(doc.getElementById('season-closed').textContent, /Picks are closed for the season/);
  assert.equal(dom.window.getComputedStyle(doc.getElementById('f')).display, 'none');
  assert.doesNotMatch(doc.body.textContent, /Make your picks/);
  assert.deepEqual(errors, []);
  dom.window.close();
});
