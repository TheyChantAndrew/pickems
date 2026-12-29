const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {JSDOM, VirtualConsole} = require('jsdom');

const TOKEN = 'entry-fee-portal-token';
process.env.PORTAL_TOKEN_SHA256 = crypto.createHash('sha256').update(TOKEN, 'utf8').digest('hex');

const {setClockForTests} = require('../lib/handler');
setClockForTests(() => Date.parse('2026-12-15T18:00:00Z'));
const {setDbForTests} = require('../lib/db');
const {entryFee, parseEspn} = require('../lib/schedule');
const data = require('../lib/data');

function slate(week, storedFee) {
  return JSON.stringify({
    week, year: 2026, entry_fee: storedFee, open: true, sunday_final: false,
    games: [{
      matchup: 'SEA @ SF', away: 'SEA', home: 'SF',
      away_team: 'Seattle', home_team: 'San Francisco',
      kickoff: '2026-12-20T01:15:00Z', kickoff_label: 'Fri 12/19 5:15PM PT', is_monday: false
    }]
  });
}

// Already-stored rows keep the old entry_fee. Week 14 even has a nonsense 99, which the rule must ignore.
const stored = {
  14: slate(14, 99),
  15: slate(15, 10),
  16: slate(16, 20),
  18: slate(18, 10)
};

function person(week, id, name, paid) {
  return {
    id, week, name, name_key: name.toLowerCase(), tag: 'Fam',
    picks: JSON.stringify({'SEA @ SF': 'San Francisco'}),
    tiebreaker: 41, edit_code_hash: 'ab'.repeat(32),
    paid, paid_at: null, void: 0, void_at: null, source: 'web', notes: '', version: 1,
    created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z'
  };
}
const entries = [14, 15, 18].flatMap(week => [
  person(week, week * 10 + 1, 'Andy', 1),
  person(week, week * 10 + 2, 'Mario', 0)
]).concat([
  person(16, 161, 'Andy', 1),
  person(16, 162, 'Mario', 1)
]);

const db = {
  async execute(q) {
    const sql = String(q && q.sql || '');
    const arg = q && q.args && q.args[0];
    if (sql.includes('pragma_table_info')) return {rows: [{n: 1}]};
    if (sql.includes('rate_limits')) return {rows: []};
    if (sql.includes('FROM meta') && arg === 'current_week') return {rows: [{value: '15'}]};
    if (sql.includes('FROM meta') && arg === 'paid_db_from_week') return {rows: []};
    if (sql.includes('FROM meta') && String(arg || '').startsWith('picks_lock:')) return {rows: []};
    if (sql.includes('FROM meta') && String(arg || '').startsWith('week_data:')) {
      const n = String(arg).slice('week_data:'.length);
      return stored[n] ? {rows: [{value: stored[n]}]} : {rows: []};
    }
    if (sql.includes('week_data:%')) return {rows: Object.keys(stored).map(n => ({key: 'week_data:' + n}))};
    if (sql.includes('deleted_entries')) return {rows: []};
    if (sql.includes('COUNT(*)') && sql.includes('FROM entries')) {
      return {rows: [{n: entries.filter(e => e.week === Number(arg)).length}]};
    }
    if (sql.includes('FROM entries')) return {rows: entries.filter(e => e.week === Number(arg))};
    return {rows: []};
  },
  async batch(stmts) {
    const out = [];
    for (const s of stmts || []) out.push(typeof s === 'string' ? {rows: []} : await this.execute(s));
    return out;
  }
};
setDbForTests(db);
global.fetch = async () => { throw new Error('espn down'); };

const board = require('../api/games');
const paid = require('../api/admin/paid');

function call(handler, url, headers) {
  const res = {statusCode: 0, setHeader() {}, end(body) { this.body = body; }};
  return handler({method: 'GET', url, headers: headers || {}}, res).then(() => ({status: res.statusCode, body: JSON.parse(res.body)}));
}

const espnWeek = {
  events: [{
    date: '2026-12-20T01:15:00Z',
    competitions: [{
      date: '2026-12-20T01:15:00Z',
      competitors: [
        {homeAway: 'away', team: {abbreviation: 'SEA', shortDisplayName: 'Seattle'}},
        {homeAway: 'home', team: {abbreviation: 'SF', shortDisplayName: 'San Francisco'}}
      ]
    }]
  }]
};

test('entry fee is $10 through Week 14, $20 in Week 15, and $50 from Week 16', () => {
  assert.equal(entryFee(1), 10);
  assert.equal(entryFee(14), 10);
  assert.equal(entryFee(15), 20);
  assert.equal(entryFee(16), 50);
  assert.equal(entryFee(18), 50);
  assert.equal(entryFee('16'), 50);
  assert.equal(entryFee(0), 10);
  assert.equal(entryFee(null), 10);
  assert.equal(parseEspn(espnWeek, 14, 2026).entry_fee, 10);
  assert.equal(parseEspn(espnWeek, 15, 2026).entry_fee, 20);
  assert.equal(parseEspn(espnWeek, 16, 2026).entry_fee, 50);
  assert.equal(parseEspn(espnWeek, 18, 2026).entry_fee, 50);
  assert.equal(data.loadWeek(8).entry_fee, 10);
  assert.equal(data.loadWeek(9).entry_fee, 10);
});

test('a stored entry_fee of 10 does not keep Week 15 at $10', async () => {
  const loaded = await data.loadWeekAsync(db, 15);
  assert.equal(loaded.entry_fee, 20);
  assert.match(stored[15], /"entry_fee":10/);
  const old = await data.loadWeekAsync(db, 14);
  assert.equal(old.entry_fee, 10);
  assert.match(stored[14], /"entry_fee":99/);

  const cur = await call(board, '/api/games?board=1');
  assert.equal(cur.status, 200, JSON.stringify(cur.body));
  assert.equal(cur.body.week, 15);
  assert.equal(cur.body.fee, 20);
  assert.equal(cur.body.status.pot, 20);
  assert.equal(cur.body.status.payout, 20);
  assert.equal(cur.body.status.text.pot, '$20');
  assert.equal(cur.body.status.text.payout, '$20');
  assert.equal(cur.body.players.length, 2);
  assert.equal(cur.body.players.find(p => p.name === 'Mario').paid, false);

  const week16 = await call(board, '/api/games?board=1&week=16');
  assert.equal(week16.status, 200, JSON.stringify(week16.body));
  assert.equal(week16.body.fee, 50);
  assert.equal(week16.body.season_over, true);
  assert.equal(week16.body.status.submit_open, false);
  assert.equal(week16.body.status.pot, 100);
  assert.equal(week16.body.status.payout, 100);
  assert.equal(week16.body.status.text.pot, '$100');
  assert.equal(week16.body.players.find(p => p.name === 'Mario').paid, true);
  assert.match(stored[16], /"entry_fee":20/);

  const later = await call(board, '/api/games?board=1&week=18');
  assert.equal(later.status, 200, JSON.stringify(later.body));
  assert.equal(later.body.fee, 50);
  assert.equal(later.body.status.pot, 50);
  assert.equal(later.body.status.payout, 50);

  const past = await call(board, '/api/games?board=1&week=14');
  assert.equal(past.status, 200, JSON.stringify(past.body));
  assert.equal(past.body.fee, 10);
  assert.equal(past.body.status.pot, 10);
  assert.equal(past.body.status.payout, 10);
  assert.equal(past.body.status.text.pot, '$10');
  assert.equal(past.body.status.text.payout, '$10');

  const slate15 = await call(board, '/api/games?week=15');
  assert.equal(slate15.status, 200, JSON.stringify(slate15.body));
  assert.equal(slate15.body.fee, 20);
  const slate14 = await call(board, '/api/games?week=14');
  assert.equal(slate14.body.fee, 10);
});

test('admin paid view uses $20 from Week 15, including a week that is not stored yet', async () => {
  const headers = {authorization: 'Bearer ' + TOKEN};
  const now = await call(paid, '/api/admin/paid?week=15', headers);
  assert.equal(now.status, 200, JSON.stringify(now.body));
  assert.equal(now.body.fee, 20);
  assert.equal(now.body.entries.length, 2);

  const past = await call(paid, '/api/admin/paid?week=14', headers);
  assert.equal(past.status, 200, JSON.stringify(past.body));
  assert.equal(past.body.fee, 10);

  const week16 = await call(paid, '/api/admin/paid?week=16', headers);
  assert.equal(week16.status, 200, JSON.stringify(week16.body));
  assert.equal(week16.body.fee, 50);

  const later = await call(paid, '/api/admin/paid?week=18', headers);
  assert.equal(later.status, 200, JSON.stringify(later.body));
  assert.equal(later.body.fee, 50);

  const missingPast = await call(paid, '/api/admin/paid?week=13', headers);
  assert.equal(missingPast.status, 200, JSON.stringify(missingPast.body));
  assert.equal(missingPast.body.missing, true);
  assert.equal(missingPast.body.fee, 10);
});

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

function boardPayload(week, fee) {
  const body = {
    week, current_week: 15, year: 2026, season_over: false,
    status: {
      week, state: 'open', text: {payout: '$' + (fee || 0), pot: '$' + (fee || 0), entries: '2 entries', leader: '—', leader_short: '—', lock: 'Picks open', updated: ''},
      games_final: 0, games_total: 1, submit_open: week === 15, picks_locked: false, payout: fee || 0, pot: fee || 0, entries: 2, leaders: []
    },
    players: [
      {key: 'andy-fam', name: 'Andy', tag: 'Fam', paid: true, score: 0, rank: 1, picks: {}},
      {key: 'mario-fam', name: 'Mario', tag: 'Fam', paid: false, score: 0, rank: 2, picks: {}}
    ],
    games: []
  };
  if (fee != null) body.fee = fee;
  return body;
}

test('the live board says owes $20 and $20 entry from Week 15, and $10 before that', async () => {
  let payload = boardPayload(15, 20);
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e)));
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8'), {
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
  await waitFor(() => /owes \$20/.test(doc.getElementById('standings').textContent) && /\$20 entry/.test(doc.querySelector('.cta').textContent));
  assert.match(doc.querySelector('.cta span').textContent, /^\$20 entry/);
  assert.match(doc.querySelector('[data-hook="payout"]').textContent, /^\$20$/);
  assert.equal(doc.querySelector('[data-wk="14"] .cash').textContent, '$808 entries');
  assert.equal(doc.querySelector('tr.tot .cash').textContent, '$1420');
  assert.doesNotMatch(doc.getElementById('standings').textContent, /owes \$10/);

  payload = boardPayload(14, 10);
  dom.window.PickemsLive.refresh();
  await waitFor(() => /owes \$10/.test(doc.getElementById('standings').textContent));
  assert.match(doc.querySelector('.cta span').textContent, /^\$10 entry/);
  assert.match(doc.querySelector('[data-hook="payout"]').textContent, /^\$10$/);
  assert.equal(doc.querySelector('[data-wk="14"] .cash').textContent, '$808 entries');
  assert.equal(doc.querySelector('tr.tot .cash').textContent, '$1420');

  payload = boardPayload(16, 50);
  payload.season_over = false;
  payload.current_week = 16;
  payload.status.submit_open = true;
  dom.window.PickemsLive.refresh();
  await waitFor(() => /owes \$50/.test(doc.getElementById('standings').textContent));
  assert.match(doc.querySelector('.cta span').textContent, /^\$50 entry/);
  assert.match(doc.querySelector('[data-hook="payout"]').textContent, /^\$50$/);

  payload = boardPayload(15, null);
  dom.window.PickemsLive.refresh();
  await waitFor(() => /owes \$20/.test(doc.getElementById('standings').textContent));
  assert.match(doc.querySelector('.cta span').textContent, /^\$20 entry/);
  assert.deepEqual(errors, []);
  dom.window.close();
});

test('submit copy states $20 and follows the fee the server sends', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/submit.html'), 'utf8');
  assert.match(html, /season is complete/);
  assert.match(html, /data-fee-amt>20</);
  assert.doesNotMatch(html, /\$10 entry/);
  assert.doesNotMatch(html, /Pay Andy \$10/);
  assert.match(html, /"fee":20/);

  async function open(fee, week) {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', (e) => errors.push(String(e)));
    const dom = new JSDOM(html, {
      url: 'https://fambash-pickems.vercel.app/submit',
      runScripts: 'dangerously',
      virtualConsole: vc,
      beforeParse(window) {
        window.setInterval = () => 0;
        window.fetch = () => Promise.resolve({ok: true, json: async () => ({
          ok: true, week, current_week: week, fee, season_over: false, open: true, locked: false,
          now: '2026-12-15T18:00:00.000Z', games: [{
            matchup: 'SEA @ SF', away: 'SEA', home: 'SF', away_team: 'Seattle', home_team: 'San Francisco',
            kickoff: '2026-12-20T01:15:00Z', kickoff_label: 'Fri 12/19 5:15PM PT', is_monday: false, locked: false
          }]
        })});
      }
    });
    const doc = dom.window.document;
    await waitFor(() => doc.querySelector('[data-fee-amt]').textContent === String(fee));
    assert.equal(doc.querySelector('header .meta').textContent, 'Fam Bash Pickems 2026 · $' + fee + ' entry');
    assert.match(doc.querySelector('footer').textContent, new RegExp('Pay Andy \\$' + fee));
    assert.equal(dom.window.PICKEMS.fee, fee);
    assert.deepEqual(errors, []);
    dom.window.close();
  }
  await open(20, 15);
  await open(10, 14);
  await open(50, 16);
});

test('the admin page prices a Week 15 entry at $20', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/admin.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e)));
  const dom = new JSDOM(html, {
    url: 'https://fambash-pickems.vercel.app/admin#k=test-token-value',
    runScripts: 'outside-only',
    virtualConsole: vc,
    beforeParse(window) {
      window.fetch = (url) => {
        if (String(url).includes('/api/admin/paid')) {
          return Promise.resolve({ok: true, json: async () => ({
            ok: true, week: 15, current_week: 15, weeks: [14, 15], fee: 20, paid_live: true,
            board_names: [], delete_state: {blocked: false}, picks_locked: false,
            lock_source: 'open', first_started: false, games_count: 1,
            entries: [
              {name: 'Andy', tag: 'Comish', paid: true, created_at: '2026-12-10T00:00:00Z'},
              {name: 'Mario', tag: 'Fam', paid: false, created_at: '2026-12-10T00:00:00Z'}
            ]
          })});
        }
        return Promise.resolve({ok: false, json: async () => ({})});
      };
    }
  });
  dom.window.eval(fs.readFileSync(path.join(__dirname, '../public/admin.js'), 'utf8'));
  const doc = dom.window.document;
  await waitFor(() => /\$20 entry/.test(doc.getElementById('adm-sub').textContent) && /OWES \$20/.test(doc.getElementById('adm-list').textContent));
  assert.equal(doc.getElementById('adm-pot').textContent, '$40');
  assert.equal(doc.getElementById('adm-collected').textContent, '$20');
  assert.equal(doc.getElementById('adm-owed').textContent, '$20');
  assert.match(doc.getElementById('adm-owes').textContent, /Mario/);
  assert.deepEqual(errors, []);
  dom.window.close();
});
