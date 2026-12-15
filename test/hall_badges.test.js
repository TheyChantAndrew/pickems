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

test('Hall badges count each champion, including Mario four times', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e)));
  const dom = new JSDOM(html, {url: 'https://fambash-pickems.vercel.app/', virtualConsole: vc, runScripts: 'outside-only'});
  const {window} = dom;
  const doc = window.document;
  const wk14 = doc.querySelector('.hall tr[data-wk="14"]');
  assert.ok(wk14);
  assert.equal(wk14.querySelector('.wk').textContent, 'Wk 14');
  assert.equal(wk14.querySelector('b.nm').textContent, 'Mario');
  assert.equal(wk14.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk14.querySelector('.hnote').textContent, 'won outright');
  assert.match(wk14.textContent, /12\/15/);
  assert.match(wk14.textContent, /\$80/);
  assert.match(wk14.textContent, /8 entries/);
  assert.equal(doc.querySelector('.hall tr[data-wk="14"]').nextElementSibling.getAttribute('data-wk'), '13');
  const wk8 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 8');
  const wk6 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 6');
  const wk5 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 5');
  assert.equal(wk8.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk6.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk5.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1180');
  assert.deepEqual(badges(doc).Mario, ['×4', '×4', '×4', '×4']);
  assert.deepEqual(badges(doc).Andy, ['×3', '×3', '×3']);
  assert.deepEqual(badges(doc).MRod, ['×3', '×3', '×3']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(badges(doc)[name], ['']);

  wk14.remove();
  doc.querySelector('.hall tr.tot .cash').textContent = '$1100';
  doc.querySelectorAll('.hall .xw').forEach(el => el.remove());
  window.fetch = () => Promise.resolve({ok: true, json: async () => ({status: {text: {}}, players: [], games: [], week: 14, current_week: 14})});
  window.setInterval = () => 0;
  window.eval(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'));
  window.PickemsLive.apply({status: {text: {}}, players: [], games: [], week: 14, current_week: 14});

  const added = doc.querySelector('.hall tr[data-wk="14"]');
  assert.ok(added);
  assert.equal(added.nextElementSibling.getAttribute('data-wk'), '13');
  assert.equal(added.querySelector('b.nm').textContent, 'Mario');
  assert.equal(added.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(added.querySelector('.hnote').textContent, 'won outright');
  assert.match(added.textContent, /12\/15/);
  assert.match(added.textContent, /\$80/);
  assert.match(added.textContent, /8 entries/);
  assert.equal(wk8.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk6.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(wk5.querySelector('.tag').textContent, 'Niños Bonitos');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1180');
  const after = badges(doc);
  assert.deepEqual(after.Mario, ['×4', '×4', '×4', '×4']);
  assert.deepEqual(after.Andy, ['×3', '×3', '×3']);
  assert.deepEqual(after.MRod, ['×3', '×3', '×3']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(after[name], ['']);
  assert.deepEqual(after['BYE WEEK'], ['']);
  assert.deepEqual(errors, []);
  dom.window.close();
});
