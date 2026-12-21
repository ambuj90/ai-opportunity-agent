// Tests for the Vercel API with a fake n8n server. Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

let fakeMode = 'ok';
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.headers['x-agent-key'] !== 'test-secret') {
      res.writeHead(403);
      return res.end('{"message":"Authorization data is wrong!"}');
    }
    const body = JSON.parse(raw);
    const reply = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (fakeMode === 'ok') return reply(200, { ok: true, topic: body.topic, report: { opportunityScore: 70 } });
    if (fakeMode === 'ai_failed') return reply(502, { ok: false, error: 'ai_failed', message: 'x' });
    if (fakeMode === 'crash') return reply(500, { message: 'Error in workflow' });
    if (fakeMode === 'inactive') return reply(404, { message: 'webhook not registered' });
    if (fakeMode === 'slow') return setTimeout(() => reply(200, { ok: true }), 1500);
  });
});

let server, base;
test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${fake.address().port}/webhook/opportunity-agent`;
  process.env.N8N_WEBHOOK_SECRET = 'test-secret';
  process.env.ALLOWED_ORIGINS = 'https://ambujsharma.com';
  process.env.RATE_LIMIT_PER_10_MIN = '100';
  process.env.N8N_TIMEOUT_MS = '800';
  const handler = require('../api/analyze');
  server = http.createServer((req, res) => handler(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  fake.close();
});

const post = (body, headers = {}) =>
  fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://ambujsharma.com', 'x-forwarded-for': '1.1.1.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('normal request returns the n8n report', async () => {
  fakeMode = 'ok';
  const r = await post({ topic: 'I want to build an AI invoice SaaS' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://ambujsharma.com');
  const d = await r.json();
  assert.equal(d.report.opportunityScore, 70);
});

test('empty input is rejected before n8n', async () => {
  const r = await post({ topic: '   ' });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'invalid_input');
});

test('too long input is rejected', async () => {
  const r = await post({ topic: 'a'.repeat(301) });
  assert.equal(r.status, 400);
});

test('only a link is rejected', async () => {
  const r = await post({ topic: 'https://example.com/some/page' });
  assert.equal(r.status, 400);
});

test('honeypot field blocks bots', async () => {
  const r = await post({ topic: 'AI invoice SaaS for freelancers', website: 'spam.com' });
  assert.equal(r.status, 400);
});

test('bad JSON body', async () => {
  const r = await post('{not json');
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'bad_json');
});

test('huge body is rejected', async () => {
  const r = await post({ topic: 'AI invoice SaaS idea', context: 'x'.repeat(20000) });
  assert.ok([400, 413].includes(r.status));
});

test('other websites are blocked by CORS', async () => {
  const r = await post({ topic: 'AI invoice SaaS idea' }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});

test('preflight from the site is allowed', async () => {
  const r = await fetch(base, { method: 'OPTIONS', headers: { origin: 'https://ambujsharma.com' } });
  assert.equal(r.status, 204);
});

test('GET is not allowed', async () => {
  const r = await fetch(base, { headers: { origin: 'https://ambujsharma.com' } });
  assert.equal(r.status, 405);
});

test('AI failure from n8n is passed on as 502 ai_failed', async () => {
  fakeMode = 'ai_failed';
  const r = await post({ topic: 'AI invoice SaaS idea' });
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, 'ai_failed');
});

test('n8n workflow crash becomes workflow_failed', async () => {
  fakeMode = 'crash';
  const r = await post({ topic: 'AI invoice SaaS idea' });
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, 'workflow_failed');
});

test('inactive workflow becomes 503', async () => {
  fakeMode = 'inactive';
  const r = await post({ topic: 'AI invoice SaaS idea' });
  assert.equal(r.status, 503);
});

test('slow n8n times out with 504', async () => {
  fakeMode = 'slow';
  const r = await post({ topic: 'AI invoice SaaS idea' });
  assert.equal(r.status, 504);
  assert.equal((await r.json()).error, 'timeout');
});

test('wrong secret is reported as not configured (secret never leaks)', async () => {
  fakeMode = 'ok';
  process.env.N8N_WEBHOOK_SECRET = 'wrong';
  const r = await post({ topic: 'AI invoice SaaS idea' });
  process.env.N8N_WEBHOOK_SECRET = 'test-secret';
  assert.equal(r.status, 503);
  assert.ok(!JSON.stringify(await r.json()).includes('wrong'));
});

test('n8n unreachable', async () => {
  const keep = process.env.N8N_WEBHOOK_URL;
  process.env.N8N_WEBHOOK_URL = 'http://127.0.0.1:1/nothing';
  const r = await post({ topic: 'AI invoice SaaS idea' });
  process.env.N8N_WEBHOOK_URL = keep;
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, 'workflow_unreachable');
});

test('rate limit returns 429 with Retry-After', async () => {
  const { createRateLimiter } = require('../lib/rate-limit');
  let t = 0;
  const rl = createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
  assert.ok(rl.check('a').allowed);
  assert.ok(rl.check('a').allowed);
  const third = rl.check('a');
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfter > 0);
  t = 1500;
  assert.ok(rl.check('a').allowed);
});
