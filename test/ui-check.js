// UI check: serves public/index.html with a fake /api/analyze and takes screenshots
// (desktop + mobile, result + error + empty input). Needs: npm i -D playwright (or global playwright).
// Usage: node test/ui-check.js [outDir]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'screenshots', 'local-mock');
fs.mkdirSync(out, { recursive: true });
const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const sample = {
  ok: true,
  topic: 'AI invoice SaaS for freelancers in India',
  report: {
    opportunityScore: 68,
    scoreReason: 'Clear demand and active open-source tools, but crowded; a GST-first angle for Indian freelancers is still open.',
    summary: 'Invoicing is crowded globally, yet the research shows few tools built around Indian GST rules and UPI payments for solo freelancers.',
    existingSolutions: [
      { name: 'invoiceninja/invoiceninja', kind: 'open source', note: 'Full invoicing and payments suite, self-hosted.', ref: 'S1' },
      { name: 'Zoho Invoice', kind: 'SaaS', note: 'Free plan, strong GST support, not AI-first.' },
    ],
    marketSignals: [
      { signal: 'Show HN invoice automation post drew 210 points and 80 comments', strength: 'strong', ref: 'S3' },
      { signal: 'Stack Overflow questions on parsing invoice PDFs keep coming', strength: 'medium', ref: 'S4' },
    ],
    githubLandscape: [{ repo: 'invoiceninja/invoiceninja', takeaway: 'Mature, but PHP and heavy for a solo freelancer.', ref: 'S1' }],
    gaps: [
      { problem: 'No AI that reads a client brief and drafts a GST-correct invoice', evidence: 'None of the found repos mention GST' },
      { problem: 'UPI payment links are rare in open-source tools', evidence: 'Not seen in GitHub or npm results' },
    ],
    mvp: [
      { feature: 'Invoice editor with GST (CGST/SGST/IGST) maths', why: 'The core legal need' },
      { feature: 'AI: paste a client chat, get line items', why: 'The AI differentiator' },
      { feature: 'UPI payment link + QR on the PDF', why: 'How Indian clients pay' },
      { feature: 'Overdue reminders by email', why: 'Gets freelancers paid' },
    ],
    techStack: [
      { layer: 'Frontend', choice: 'Next.js + Tailwind', why: 'Fast to ship, SEO for landing pages' },
      { layer: 'Backend', choice: 'Next.js API routes + Postgres', why: 'One deploy, relational data' },
      { layer: 'AI', choice: 'Gemini Flash with JSON schema', why: 'Cheap structured extraction' },
      { layer: 'Automation', choice: 'n8n', why: 'Reminders and payment webhooks' },
    ],
    architecture: { overview: 'Next.js app on Vercel, Postgres on Neon, n8n handles reminders and payment webhooks, Gemini extracts line items.', components: ['Web app', 'API routes', 'Postgres', 'n8n workflows', 'Gemini'] },
    aiFeatures: [{ feature: 'Chat to invoice', how: 'Gemini turns pasted text into line items with HSN/SAC codes for review' }],
    differentiation: ['GST-first, made for India', 'UPI built in', 'AI drafting, human approves'],
    roadmap: [
      { phase: 'MVP', duration: '4 weeks', goals: ['Editor + GST maths', 'PDF + UPI QR'] },
      { phase: 'AI drafting', duration: '2 weeks', goals: ['Chat to invoice', 'Review screen'] },
      { phase: 'Launch', duration: '2 weeks', goals: ['10 freelancer beta users', 'Pricing page'] },
    ],
    contentIdeas: [{ title: 'I built a GST invoice app with AI in 4 weeks', format: 'YouTube', why: 'Build-in-public story' }],
    seoKeywords: ['gst invoice generator', 'freelancer invoice india', 'upi invoice', 'ai invoice maker'],
    risks: ['GST rules change; keep tax logic in one tested module'],
    finalRecommendation: { verdict: 'build-with-changes', text: 'Build it, but only for Indian freelancers first: GST maths, UPI and AI drafting. Skip multi-currency until 20 paying users ask for it.' },
  },
  sources: [
    { ref: 'S1', source: 'GitHub', title: 'invoiceninja/invoiceninja', url: 'https://github.com/invoiceninja/invoiceninja', meta: '9000 stars · PHP' },
    { ref: 'S2', source: 'npm', title: 'invoice-pdf', url: 'https://www.npmjs.com/package/invoice-pdf', meta: '1,200 weekly downloads' },
    { ref: 'S3', source: 'Hacker News', title: 'Show HN: Invoice automation', url: 'https://news.ycombinator.com/item?id=123', meta: '210 points · 80 comments' },
    { ref: 'S4', source: 'Stack Overflow', title: "Parse PDF invoice in Node's pdf.js", url: 'https://stackoverflow.com/q/1', meta: 'score 12 · 3 answers' },
  ],
  research: { status: { github: 'ok', hackerNews: 'ok', stackOverflow: 'ok', devto: 'failed', npm: 'ok' }, counts: { GitHub: 1, 'Hacker News': 1, 'Stack Overflow': 1, npm: 1 }, total: 4, plannedBy: 'ai' },
  model: 'gemini-3.6-flash',
  durationMs: 31200,
  generatedAt: new Date().toISOString(),
};

let mode = 'ok';
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/analyze')) {
    let raw = '';
    req.on('data', (c) => (raw += c));
    return req.on('end', () =>
      setTimeout(() => {
        res.writeHead(mode === 'ok' ? 200 : 502, { 'content-type': 'application/json' });
        res.end(JSON.stringify(mode === 'ok' ? sample : { ok: false, error: 'ai_failed', message: 'The AI model could not produce a report right now. Please try again in a minute.' }));
      }, 2500),
    );
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(page);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const [name, vp] of [['desktop', { width: 1366, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const p = await browser.newPage({ viewport: vp, deviceScaleFactor: 1 });
    await p.goto(url);
    await p.screenshot({ path: `${out}/${name}-1-form.png` });
    await p.click('#aoa-submit');
    await p.waitForSelector('#aoa-error:not([hidden])');
    await p.screenshot({ path: `${out}/${name}-2-empty-input.png` });
    await p.click('#aoa-examples button');
    mode = 'ok';
    await p.click('#aoa-submit');
    await p.waitForTimeout(1600);
    await p.screenshot({ path: `${out}/${name}-3-progress.png` });
    await p.waitForSelector('#aoa-results:not([hidden])', { timeout: 10000 });
    await p.waitForTimeout(700);
    await p.screenshot({ path: `${out}/${name}-4-report.png`, fullPage: true });
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    console.log(name, 'horizontal overflow:', overflow);
    mode = 'fail';
    await p.click('#aoa-results .toolbar .btn');
    await p.fill('#aoa-topic', 'Hindi voice assistant for kirana store billing');
    await p.click('#aoa-submit');
    await p.waitForSelector('#aoa-error:not([hidden])', { timeout: 10000 });
    await p.screenshot({ path: `${out}/${name}-5-ai-error.png` });
    await p.close();
  }
  await browser.close();
  server.close();
  console.log('screenshots in', out);
})();
