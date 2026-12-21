// Tests for the Vercel backend (lib/agent.js) through /api/analyze, with every outside API mocked.
// Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

let server, base;
const mock = require('./mock-apis');

test.before(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  process.env.AGENT_MOCK_BASE = `http://127.0.0.1:${mock.address().port}`;
  process.env.GEMINI_API_KEY = 'test-key';
  delete process.env.N8N_WEBHOOK_URL;
  delete process.env.N8N_WEBHOOK_SECRET;
  delete process.env.AGENT_BACKEND;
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

test('health reports the vercel backend', async () => {
  const h = require('../api/health');
  const s = http.createServer((req, res) => h(req, res));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const j = await (await fetch(`http://127.0.0.1:${s.address().port}/`)).json();
  s.close();
  assert.equal(j.configured, true);
  assert.equal(j.backend, 'vercel');
});

test('normal request: AI-planned queries, deduped sources, full report', async () => {
  const { status, body } = await post('AI invoice SaaS for freelancers in India');
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.backend, 'vercel');
  assert.equal(body.research.plannedBy, 'ai');
  assert.equal(body.research.counts.GitHub, 1, 'duplicate GitHub repo removed');
  assert.equal(body.research.total, 5);
  assert.deepEqual(body.sources.map((s) => s.ref), ['S1', 'S2', 'S3', 'S4', 'S5']);
  assert.equal(body.sources[0].meta, '9000 stars · PHP');
  assert.equal(body.report.opportunityScore, 72);
  assert.equal(body.model, 'gemini-3.6-flash');
  assert.equal(body.research.status.github, 'ok');
});

test('all research sources down: report still made, sources marked failed', async () => {
  const { status, body } = await post('AI invoice tool failsources test');
  assert.equal(status, 200);
  assert.equal(body.research.total, 0);
  assert.deepEqual(Object.values(body.research.status), ['failed', 'failed', 'failed', 'failed', 'failed']);
});

test('primary model fails: fallback model answers', async () => {
  const { status, body } = await post('AI invoice tool failprimary test');
  assert.equal(status, 200);
  assert.equal(body.model, 'gemini-3.5-flash-lite');
});

test('primary returns broken JSON: fallback model answers', async () => {
  const { status, body } = await post('AI invoice tool badjson test');
  assert.equal(status, 200);
  assert.equal(body.model, 'gemini-3.5-flash-lite');
});

test('both models fail: clear 502 ai_failed', async () => {
  const { status, body } = await post('AI invoice tool failai test');
  assert.equal(status, 502);
  assert.equal(body.error, 'ai_failed');
  assert.equal(body.details.length, 2);
});

test('slow AI still finishes inside the budget', async () => {
  const t = Date.now();
  const { status } = await post('AI invoice tool slow test');
  assert.equal(status, 200);
  assert.ok(Date.now() - t < 20000);
});

test('AGENT_BACKEND=n8n without n8n settings is reported as not configured', () => {
  const { pickBackend } = require('../lib/backend');
  assert.equal(pickBackend({ GEMINI_API_KEY: 'x', AGENT_BACKEND: 'n8n' }), null);
  assert.equal(pickBackend({ GEMINI_API_KEY: 'x' }), 'vercel');
  assert.equal(pickBackend({ N8N_WEBHOOK_URL: 'u', N8N_WEBHOOK_SECRET: 's' }), 'n8n');
  assert.equal(pickBackend({ GEMINI_API_KEY: 'x', N8N_WEBHOOK_URL: 'u', N8N_WEBHOOK_SECRET: 's', AGENT_BACKEND: 'n8n' }), 'n8n');
});

test('relevance filter: keeps on-topic, drops junk seen in live reports', () => {
  const { keywordsFor, isRelevant } = require('../lib/agent');
  const keys = keywordsFor('Open-source n8n alternative for small teams', {
    github: 'open source workflow automation',
    hn: 'self-hosted n8n alternative',
    stackoverflow: 'workflow automation nodejs',
    npm: 'workflow engine',
    devto: 'workflow',
  });
  const keep = [
    { source: 'GitHub', title: 'kestra-io/kestra', description: 'Event Driven Orchestration Platform', topics: ['workflow', 'automation', 'orchestration'] },
    { source: 'GitHub', title: 'automatisch/automatisch', description: 'The open source Zapier alternative. Build workflow automation without spending time and money.' },
    { source: 'Hacker News', title: 'Show HN: Sim – Apache-2.0 n8n alternative' },
    { source: 'Hacker News', title: 'Show HN: Terse, TypeScript First Workflow Builder', description: '' , topics: ['automation'] },
    { source: 'npm', title: 'n8n', description: 'n8n Workflow Automation Tool' },
    { source: 'npm', title: '@sanity/workflow-engine', description: 'Workflow engine for Sanity' },
  ];
  const drop = [
    { source: 'DEV', title: 'Our Looping Factory Cut DEV Page Load Time by 75% and Counting', tags: ['workflow'] },
    { source: 'DEV', title: 'Setting up a public URL that flashes my office lights', tags: ['workflow'] },
    { source: 'Hacker News', title: 'Show HN: Vince – A self hosted alternative to Google Analytics' },
    { source: 'Hacker News', title: 'Ask HN: Self-hosted Alternatives to Dropbox?' },
    { source: 'Hacker News', title: 'Show HN: Tymeslot – Open-source cal.com alternative built with Elixir/Phoenix' },
    { source: 'npm', title: 'readable-stream', description: 'Node.js Streams, a user-land copy of the stream library from Node.js' },
    { source: 'npm', title: 'playwright', description: 'A high-level API to automate web browsers' },
    { source: 'GitHub', title: 'droidrun/mobilerun', description: 'Automate your mobile devices with natural language commands' },
    { source: 'Stack Overflow', title: 'ask for user input for selenium', tags: ['python', 'selenium'] },
  ];
  for (const it of keep) assert.ok(isRelevant(it, keys), 'should keep: ' + it.title);
  for (const it of drop) assert.ok(!isRelevant(it, keys), 'should drop: ' + it.title);
});
