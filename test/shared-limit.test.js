// Shared (Upstash) rate limit, against a tiny fake Upstash REST server.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

const store = new Map();
let down = false;
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (down) {
      res.writeHead(500);
      return res.end();
    }
    if (req.headers.authorization !== 'Bearer tok') {
      res.writeHead(401);
      return res.end('{"error":"unauthorized"}');
    }
    const out = JSON.parse(raw).map(([cmd, key]) => {
      if (cmd === 'INCR') store.set(key, (store.get(key) || 0) + 1);
      return { result: cmd === 'INCR' ? store.get(key) : 1 };
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
  });
});

test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.UPSTASH_REDIS_REST_URL = `http://127.0.0.1:${fake.address().port}`;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
  process.env.RATE_LIMIT_PER_10_MIN = '3';
  process.env.DAILY_REPORT_LIMIT = '5';
});
test.after(() => fake.close());

test('per-IP limit is shared and IPs are stored hashed', async () => {
  const { checkShared } = require('../lib/shared-limit');
  const t = Date.UTC(2026, 11, 21, 10, 0, 0);
  for (let i = 0; i < 3; i++) assert.equal((await checkShared('1.2.3.4', t)).allowed, true);
  const r = await checkShared('1.2.3.4', t);
  assert.equal(r.allowed, false);
  assert.equal(r.scope, 'ip');
  assert.ok(r.retryAfter > 0 && r.retryAfter <= 600);
  assert.ok(![...store.keys()].some((k) => k.includes('1.2.3.4')));
});

test('daily site cap stops everyone after DAILY_REPORT_LIMIT', async () => {
  const { checkShared } = require('../lib/shared-limit');
  const t = Date.UTC(2026, 11, 22, 10, 0, 0);
  for (let i = 0; i < 5; i++) assert.equal((await checkShared('ip' + i, t)).allowed, true);
  const r = await checkShared('another', t);
  assert.equal(r.allowed, false);
  assert.equal(r.scope, 'day');
});

test('Upstash down: returns null so the memory limiter takes over', async () => {
  const { checkShared } = require('../lib/shared-limit');
  down = true;
  assert.equal(await checkShared('9.9.9.9'), null);
  down = false;
});
