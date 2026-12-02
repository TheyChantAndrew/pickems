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

test('Hall badges count each champion, including Mario three times', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e)));
  const dom = new JSDOM(html, {url: 'https://fambash-pickems.vercel.app/', virtualConsole: vc, runScripts: 'outside-only'});
  const {window} = dom;
  const doc = window.document;
  const wk12 = doc.querySelector('.hall tr[data-wk="12"]');
  assert.ok(wk12);
  assert.equal(wk12.querySelector('.wk').textContent, 'Wk 12');
  assert.equal(wk12.querySelector('b.nm').textContent, 'Andy');
  assert.equal(wk12.querySelector('.tag').textContent, 'Comish');
  assert.equal(wk12.querySelector('.hnote').textContent, 'won outright');
  assert.match(wk12.textContent, /10\/16/);
  assert.match(wk12.textContent, /\$70/);
  assert.match(wk12.textContent, /7 entries/);
  assert.equal(doc.querySelector('.hall tr[data-wk="12"]').nextElementSibling.getAttribute('data-wk'), '11');
  const wk4 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 4');
  const wk1 = [...doc.querySelectorAll('.hall tr')].find(tr => tr.querySelector('.wk') && tr.querySelector('.wk').textContent === 'Wk 1');
  assert.equal(wk4.querySelector('.tag').textContent, 'Comish');
  assert.equal(wk1.querySelector('.tag').textContent, 'Comish');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1020');
  assert.deepEqual(badges(doc).Mario, ['×3', '×3', '×3']);
  assert.deepEqual(badges(doc).Andy, ['×3', '×3', '×3']);
  assert.deepEqual(badges(doc).MRod, ['×2', '×2']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(badges(doc)[name], ['']);

  wk12.remove();
  doc.querySelector('.hall tr.tot .cash').textContent = '$950';
  doc.querySelectorAll('.hall .xw').forEach(el => el.remove());
  window.fetch = () => Promise.resolve({ok: true, json: async () => ({status: {text: {}}, players: [], games: [], week: 12, current_week: 12})});
  window.setInterval = () => 0;
  window.eval(fs.readFileSync(path.join(__dirname, '../public/live.js'), 'utf8'));
  window.PickemsLive.apply({status: {text: {}}, players: [], games: [], week: 12, current_week: 12});

  const added = doc.querySelector('.hall tr[data-wk="12"]');
  assert.ok(added);
  assert.equal(added.nextElementSibling.getAttribute('data-wk'), '11');
  assert.equal(added.querySelector('b.nm').textContent, 'Andy');
  assert.equal(added.querySelector('.tag').textContent, 'Comish');
  assert.equal(wk4.querySelector('.tag').textContent, 'Comish');
  assert.equal(wk1.querySelector('.tag').textContent, 'Comish');
  assert.equal(doc.querySelector('.hall tr.tot .cash').textContent, '$1020');
  const after = badges(doc);
  assert.deepEqual(after.Mario, ['×3', '×3', '×3']);
  assert.deepEqual(after.Andy, ['×3', '×3', '×3']);
  assert.deepEqual(after.MRod, ['×2', '×2']);
  for (const name of ['Nick', 'GC', 'Chantal']) assert.deepEqual(after[name], ['']);
  assert.deepEqual(after['BYE WEEK'], ['']);
  assert.deepEqual(errors, []);
  dom.window.close();
});
