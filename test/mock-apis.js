// Local stand-in for Gemini, GitHub, Hacker News, Stack Overflow, DEV and npm.
// Used by the local n8n workflow tests (test/run-n8n-local.sh) and the Vercel backend tests (test/agent.test.js).
// Special words in the topic switch on failures:
//   FAILSOURCES -> every research API returns 503
//   FAILPRIMARY -> the primary Gemini model returns 500 (fallback should answer)
//   FAILAI      -> both Gemini models return 429
//   BADJSON     -> primary model returns text that is not JSON
const http = require('http');
const PORT = Number(process.env.MOCK_PORT || 5799);

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const report = {
  opportunityScore: 72,
  scoreReason: 'Real demand from small businesses; several open-source tools exist but few target Indian GST.',
  summary: 'Invoice tools are crowded, but AI extraction plus GST compliance for small Indian firms is a gap.',
  existingSolutions: [{ name: 'invoiceninja/invoiceninja', kind: 'open source', note: 'Full invoicing suite', ref: 'S1' }],
  marketSignals: [{ signal: 'HN thread on invoice automation got 200+ points', strength: 'strong', ref: 'S3' }],
  githubLandscape: [{ repo: 'invoiceninja/invoiceninja', takeaway: 'Mature but heavy PHP stack', ref: 'S1' }],
  gaps: [{ problem: 'No GST-aware AI extraction', evidence: 'None of the repos mention GST' }],
  mvp: [
    { feature: 'Upload PDF invoice', why: 'Main input' },
    { feature: 'AI field extraction', why: 'Core value' },
    { feature: 'GST check', why: 'Differentiator' },
    { feature: 'Export to CSV', why: 'Accounting handoff' },
  ],
  techStack: [{ layer: 'Frontend', choice: 'Next.js', why: 'Fast to ship' }],
  architecture: { overview: 'Next.js app, API routes, Postgres, Gemini for extraction.', components: ['Web app', 'API', 'DB'] },
  aiFeatures: [{ feature: 'Field extraction', how: 'Gemini with JSON schema' }],
  differentiation: ['GST-first', 'Hindi UI'],
  roadmap: [{ phase: 'MVP', duration: '4 weeks', goals: ['Upload', 'Extract'] }],
  contentIdeas: [{ title: 'I built an AI invoice reader', format: 'YouTube', why: 'Shows the build' }],
  seoKeywords: ['ai invoice extraction', 'gst invoice software'],
  risks: ['Accuracy on scanned PDFs'],
  finalRecommendation: { verdict: 'build-with-changes', text: 'Build it, but focus on GST extraction for small firms.' },
};

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', async () => {
    const url = new URL(req.url, 'http://x');
    const text = decodeURIComponent(url.search) + raw;
    const flag = (w) => text.toLowerCase().includes(w.toLowerCase());
    const [, host, ...rest] = url.pathname.split('/');
    const path = '/' + rest.join('/');

    if (host === 'generativelanguage.googleapis.com') {
      if (!url.searchParams.get('key') && !req.headers['x-goog-api-key']) return json(res, 403, { error: { message: 'API key not valid' } });
      const model = path.split('/').pop().split(':')[0];
      const isPlan = raw.includes('You plan web searches');
      if (flag('SLOW')) await new Promise((r) => setTimeout(r, 4000));
      if (flag('FAILAI') && !isPlan) return json(res, 429, { error: { code: 429, message: 'Resource exhausted' } });
      if (flag('FAILPRIMARY') && !isPlan && model === 'gemini-3.6-flash') return json(res, 500, { error: { message: 'Internal' } });
      const out = isPlan
        ? flag('FAILSOURCES')
          ? { github_query: 'failsources', hn_query: 'failsources', stackoverflow_query: 'failsources', npm_query: 'failsources', devto_tag: 'failsources' }
          : { github_query: 'ai invoice', hn_query: 'invoice automation', stackoverflow_query: 'invoice pdf parse', npm_query: 'invoice pdf', devto_tag: 'invoice' }
        : flag('BADJSON') && model === 'gemini-3.6-flash'
          ? 'Sure! Here is your report: ...'
          : report;
      return json(res, 200, {
        candidates: [{ content: { parts: [{ text: typeof out === 'string' ? out : JSON.stringify(out) }] }, finishReason: 'STOP' }],
        modelVersion: model,
        usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 800 },
      });
    }
    if (host === 'api.anthropic.com') {
      if (!req.headers['x-api-key'] || !req.headers['anthropic-version']) return json(res, 401, { error: { message: 'missing key' } });
      const b = JSON.parse(raw);
      const isPlan = JSON.stringify(b.messages).includes('You plan web searches');
      if (flag('FAILCLAUDE') && !isPlan) return json(res, 529, { error: { type: 'overloaded_error', message: 'Overloaded' } });
      if (b.tool_choice?.name !== 'answer' || b.tools?.[0]?.input_schema?.type !== 'object') return json(res, 400, { error: { message: 'bad tool schema' } });
      const input = isPlan
        ? { github_query: 'ai invoice', hn_query: 'invoice automation', stackoverflow_query: 'invoice pdf parse', npm_query: 'invoice pdf', devto_tag: 'invoice' }
        : { ...report, opportunityScore: 81 };
      return json(res, 200, { model: b.model, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'answer', input }] });
    }
    if (flag('FAILSOURCES')) return json(res, 503, { message: 'down' });
    if (host === 'api.github.com')
      return json(res, 200, {
        total_count: 2,
        items: [
          { full_name: 'invoiceninja/invoiceninja', html_url: 'https://github.com/invoiceninja/invoiceninja', description: 'Invoices &amp; payments', stargazers_count: 9000, language: 'PHP', pushed_at: '2026-12-01T00:00:00Z', topics: ['invoice'] },
          { full_name: 'invoiceninja/invoiceninja', html_url: 'https://github.com/invoiceninja/invoiceninja/', description: 'dup', stargazers_count: 9000 },
        ],
      });
    if (host === 'hn.algolia.com')
      return json(res, 200, { hits: [{ objectID: '123', title: 'Show HN: Invoice automation', url: 'https://example.com/inv', points: 210, num_comments: 80, created_at: '2026-10-01T00:00:00Z' }] });
    if (host === 'api.stackexchange.com')
      return json(res, 200, { items: [{ title: 'Parse PDF invoice in Node&#39;s pdf.js', link: 'https://stackoverflow.com/q/1', score: 12, answer_count: 3, tags: ['node.js', 'pdf'], creation_date: 1700000000 }] });
    if (host === 'dev.to')
      return json(res, 200, [{ title: 'Automating invoices with AI', url: 'https://dev.to/x/inv', public_reactions_count: 40, comments_count: 5, tag_list: ['ai'], published_at: '2026-09-01T00:00:00Z' }]);
    if (host === 'registry.npmjs.org')
      return json(res, 200, { objects: [{ package: { name: 'invoice-pdf', description: 'Make invoice PDFs', date: '2026-01-01', links: { npm: 'https://www.npmjs.com/package/invoice-pdf' } }, downloads: { weekly: 1200 } }] });
    json(res, 404, { error: 'unknown mock path ' + url.pathname });
  });
});
if (require.main === module) server.listen(PORT, () => console.log('mock APIs on', PORT));
module.exports = server;
