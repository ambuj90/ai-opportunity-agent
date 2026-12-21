// Claude as the main AI (ANTHROPIC_API_KEY), Gemini as backup. All outside APIs mocked.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const mock = require('./mock-apis');

let server, base;
test.before(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  process.env.AGENT_MOCK_BASE = `http://127.0.0.1:${mock.address().port}`;
  process.env.ANTHROPIC_API_KEY = 'test-claude';
  process.env.GEMINI_API_KEY = 'test-gemini';
  delete process.env.N8N_WEBHOOK_URL;
  process.env.ALLOWED_ORIGINS = 'https://ambujsharma.com';
  process.env.RATE_LIMIT_PER_10_MIN = '100';
  process.env.AGENT_BUDGET_MS = '20000';
  const handler = require('../api/analyze');
  server = http.createServer((req, res) => handler(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  mock.close();
});
const post = async (topic) => {
  const r = await fetch(base + '/api/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://ambujsharma.com' },
    body: JSON.stringify({ topic }),
  });
  return { status: r.status, body: await r.json() };
};

test('Claude writes the report when its key is set', async () => {
  const { status, body } = await post('AI invoice SaaS for freelancers in India');
  assert.equal(status, 200);
  assert.equal(body.model, 'claude-sonnet-5-5');
  assert.equal(body.report.opportunityScore, 81);
  assert.equal(body.research.plannedBy, 'ai');
});

test('Claude overloaded: Gemini backup writes the report', async () => {
  const { status, body } = await post('AI invoice tool failclaude test');
  assert.equal(status, 200);
  assert.equal(body.model, 'gemini-3.6-flash');
});

test('Claude only (no Gemini key): Claude fallback model is used after the main one fails', async () => {
  delete process.env.GEMINI_API_KEY;
  try {
    const ok = await post('AI invoice SaaS for freelancers in India');
    assert.equal(ok.body.model, 'claude-sonnet-5-5');
    const bad = await post('AI invoice tool failclaude test');
    assert.equal(bad.status, 502);
    assert.equal(bad.body.error, 'ai_failed');
  } finally {
    process.env.GEMINI_API_KEY = 'test-gemini';
  }
});

test('Gemini schema converts to JSON Schema for Claude tools', () => {
  const { toJsonSchema } = require('../lib/agent');
  const out = toJsonSchema({ type: 'OBJECT', properties: { a: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['a'] });
  assert.deepEqual(out, { type: 'object', properties: { a: { type: 'array', items: { type: 'string' } } }, required: ['a'] });
});
