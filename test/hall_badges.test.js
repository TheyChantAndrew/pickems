const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {JSDOM, VirtualConsole} = require('jsdom');

function badges(doc) {
  const out = {};
  doc.querySelectorAll('.hall tr').forEach(tr => {
    const nm = tr.querySelector('b.nm');
    if (!nm) return;
    const name = nm.textContent.trim();
    const badge = tr.querySelector('.xw');
    (out[name] = out[name] || []).push(badge ? badge.textContent : '');
  });
  return out;
}

test('Hall badges count each champion, including Andy four times', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e)));
  const dom = new JSDOM(html, {url: 'https://fambash-pickems.vercel.app/', virtualConsole: vc, runScripts: 'outside-only'});
  const {window} = dom;
  const doc = window.document;
  const wk16 = doc.querySelector('.hall tr[data-wk="16"]');
  assert.ok(wk16);
  assert.equal(wk16.querySelector('.wk').textContent, 'Wk 16');
  assert.equal(wk16.querySelector('b.nm').textContent, 'Andy');
  assert.equal(wk16.querySelector('.tag').textContent, 'Comish');
  assert.equal(wk16.querySelector('.hnote').textContent, 'won outright');
  assert.match(wk16.textContent, /10\/16/);
  assert.match(wk16.textContent, /\$100/);
  assert.match(wk16.textContent, /2 entries/);
  assert.equal(doc.querySelector('.hall tr[data-wk="16"]').nextElementSibling.getAttribute('data-wk'), '15');
  const wk15 = doc.querySelector('.hall tr[data-wk="15"]');
  const wk14 = doc.querySelector('.hall tr[data-wk="14"]');
  const wk8 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 8');
  const wk6 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 6');
  const wk5 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 5');
  assert.equal(wk15.querySelector('b.nm').textContent, 'Mario');
  assert.equal(wk14.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk8.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk6.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk5.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1420');
  assert.deepEqual(badges(doc).Mario, ['×5', '×5', '×5', '×5', '×5']);
  assert.deepEqual(badges(doc).Andy, ['×4', '×4', '×4', '×4']);
  assert.deepEqual(badges(doc).MRod, ['×3', '×3', '×3']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(badges(doc)[name], ['']);

  wk16.remove();
  doc.querySelector('.hall tr.tot .cash').textContent = '$1320';
  doc.querySelectorAll('.hall .xw').forEach(el => el.remove());
  window.fetch = () => Promise.resolve({ok: true, json: async () => ({status: {text: {}}, players: [], games: [], week: 16, current_week: 16, season_over: true})});
  window.setInterval = () => 0;
  window.eval(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'));
  window.PickemsLive.apply({status: {text: {}}, players: [], games: [], week: 16, current_week: 16, season_over: true});

  const added = doc.querySelector('.hall tr[data-wk="16"]');
  assert.ok(added);
  assert.equal(added.nextElementSibling.getAttribute('data-wk'), '15');
  assert.equal(added.querySelector('b.nm').textContent, 'Andy');
  assert.equal(added.querySelector('.tag').textContent, 'Comish');
  assert.equal(added.querySelector('.hnote').textContent, 'won outright');
  assert.match(added.textContent, /10\/16/);
  assert.match(added.textContent, /\$100/);
  assert.match(added.textContent, /2 entries/);
  assert.equal(wk15.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk14.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk8.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk6.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk5.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1420');
  const after = badges(doc);
  assert.deepEqual(after.Mario, ['×5', '×5', '×5', '×5', '×5']);
  assert.deepEqual(after.Andy, ['×4', '×4', '×4', '×4']);
  assert.deepEqual(after.MRod, ['×3', '×3', '×3']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(after[name], ['']);
  assert.deepEqual(after['BYE WEEK'], ['']);
  assert.deepEqual(errors, []);
  dom.window.close();
});
