const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');
const { MemoryStore } = require('../src/store');

let server;
let base;

test.before(async () => {
  const app = createApp(new MemoryStore());
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('health endpoint reports ok', async () => {
  const r = await fetch(`${base}/health`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await r.json()).status, 'ok');
});

test('home page renders both choices', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /Vote Cats/);
  assert.match(html, /Vote Dogs/);
});

test('voting updates the totals', async () => {
  await fetch(`${base}/vote/cats`, { method: 'POST', headers: { accept: 'application/json' } });
  await fetch(`${base}/vote/dogs`, { method: 'POST', headers: { accept: 'application/json' } });
  await fetch(`${base}/vote/dogs`, { method: 'POST', headers: { accept: 'application/json' } });
  const v = await (await fetch(`${base}/api/votes`)).json();
  assert.strictEqual(v.cats, 1);
  assert.strictEqual(v.dogs, 2);
});

test('invalid animal is rejected', async () => {
  const r = await fetch(`${base}/vote/hamsters`, { method: 'POST', headers: { accept: 'application/json' } });
  assert.strictEqual(r.status, 400);
});

test('metrics endpoint exposes prometheus metrics', async () => {
  const body = await (await fetch(`${base}/metrics`)).text();
  assert.match(body, /http_requests_total/);
  assert.match(body, /catsdogs_votes_total/);
});

test('home page shows who is leading', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /Dogs are winning!/);
});
