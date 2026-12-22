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

test('Hall badges count each champion, including Mario five times', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e)));
  const dom = new JSDOM(html, {url: 'https://fambash-pickems.vercel.app/', virtualConsole: vc, runScripts: 'outside-only'});
  const {window} = dom;
  const doc = window.document;
  const wk15 = doc.querySelector('.hall tr[data-wk="15"]');
  assert.ok(wk15);
  assert.equal(wk15.querySelector('.wk').textContent, 'Wk 15');
  assert.equal(wk15.querySelector('b.nm').textContent, 'Mario');
  assert.equal(wk15.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk15.querySelector('.hnote').textContent, 'won outright');
  assert.match(wk15.textContent, /10\/16/);
  assert.match(wk15.textContent, /\$140/);
  assert.match(wk15.textContent, /7 entries/);
  assert.equal(doc.querySelector('.hall tr[data-wk="15"]').nextElementSibling.getAttribute('data-wk'), '14');
  const wk14 = doc.querySelector('.hall tr[data-wk="14"]');
  const wk8 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 8');
  const wk6 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 6');
  const wk5 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 5');
  assert.equal(wk14.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk8.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk6.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk5.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1320');
  assert.deepEqual(badges(doc).Mario, ['×5', '×5', '×5', '×5', '×5']);
  assert.deepEqual(badges(doc).Andy, ['×3', '×3', '×3']);
  assert.deepEqual(badges(doc).MRod, ['×3', '×3', '×3']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(badges(doc)[name], ['']);

  wk15.remove();
  doc.querySelector('.hall tr.tot .cash').textContent = '$1180';
  doc.querySelectorAll('.hall .xw').forEach(el => el.remove());
  window.fetch = () => Promise.resolve({ok: true, json: async () => ({status: {text: {}}, players: [], games: [], week: 15, current_week: 15})});
  window.setInterval = () => 0;
  window.eval(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'));
  window.PickemsLive.apply({status: {text: {}}, players: [], games: [], week: 15, current_week: 15});

  const added = doc.querySelector('.hall tr[data-wk="15"]');
  assert.ok(added);
  assert.equal(added.nextElementSibling.getAttribute('data-wk'), '14');
  assert.equal(added.querySelector('b.nm').textContent, 'Mario');
  assert.equal(added.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(added.querySelector('.hnote').textContent, 'won outright');
  assert.match(added.textContent, /10\/16/);
  assert.match(added.textContent, /\$140/);
  assert.match(added.textContent, /7 entries/);
  assert.equal(wk14.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk8.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk6.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk5.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1320');
  const after = badges(doc);
  assert.deepEqual(after.Mario, ['×5', '×5', '×5', '×5', '×5']);
  assert.deepEqual(after.Andy, ['×3', '×3', '×3']);
  assert.deepEqual(after.MRod, ['×3', '×3', '×3']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(after[name], ['']);
  assert.deepEqual(after['BYE WEEK'], ['']);
  assert.deepEqual(errors, []);
  dom.window.close();
});
