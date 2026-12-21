# AI Developer Opportunity Agent

Type a product idea. The agent researches it live on **GitHub, Hacker News, Stack Overflow, DEV and npm**, removes duplicates, and **Gemini** turns the findings into a scored opportunity report: what already exists, market signals, gaps, an MVP, a tech stack, architecture, roadmap, content ideas and a final verdict. Every fact about an existing project links back to the source it came from.

**Live:** https://ambujsharma.com/ai-opportunity-agent/ · **API:** https://ai-opportunity-agent-vert.vercel.app/api/health

![Report on desktop](docs/screenshots/live-report-udhaar-bot.jpg)

## Why this exists

Before building anything, a developer should know: who already built it, whether people are asking for it, and what a realistic first version looks like. Doing that by hand means 30+ minutes across five sites. This agent does it in about a minute, with sources, and shows the work.

## Two backends, same result

| Backend | When it runs | Cost |
|---|---|---|
| **Vercel** (default, live on the site) | `ANTHROPIC_API_KEY` and/or `GEMINI_API_KEY` set on Vercel. Research + AI run inside `/api/analyze` ([lib/agent.js](lib/agent.js)). Claude writes the report when its key is set; Gemini is the backup. | Vercel Hobby free; Gemini free; Claude pay-per-use |
| **n8n** | `N8N_WEBHOOK_URL` + `N8N_WEBHOOK_SECRET` set and no Gemini key, or `AGENT_BACKEND=n8n`. | n8n Cloud plan or your own server |

Both run the same steps with the same prompts and return the same JSON, so the website does not care which one answered. `/api/health` shows which backend is active.

## How it works (n8n backend; the Vercel backend runs the same steps in one function)

```
Browser (ambujsharma.com)
   │  POST {topic, context}
   ▼
Vercel function /api/analyze      validation · CORS · rate limit · timeout · secret header
   │  POST + X-Agent-Key
   ▼
n8n Cloud webhook (production)    Header Auth
   ├─ Validate input (again)      → 400 if bad
   ├─ Gemini: plan search queries → keyword fallback if it fails
   ├─ 5 sources in parallel       GitHub · Hacker News · Stack Overflow · DEV · npm
   │    (each may fail; the run continues and reports its status)
   ├─ Normalize + dedupe + rank
   ├─ Gemini analysis (JSON schema)
   │    └─ invalid/failed → fallback model → still failing → 502 ai_failed
   ├─ Build response (report + numbered sources + status)
   └─ Respond to webhook
   ▼
Vercel → browser renders cards, score, sources, Markdown download
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Repository

| Path | What |
|---|---|
| `api/analyze.js` | Vercel serverless function: the only public entry point |
| `api/health.js` | Health check (`configured: true/false`, never secrets) |
| `lib/agent.js` | The research + AI pipeline for the Vercel backend (Claude, Gemini, relevance filter) |
| `lib/shared-limit.js` | Optional shared rate limit + daily cap with Upstash Redis |
| `lib/` | Also: input validation, rate limiter, CORS helpers, backend switch |
| `public/index.html` | Standalone page on the Vercel domain (built from the embed) |
| `embed/opportunity-agent.html` | The UI used on ambujsharma.com (WordPress) |
| `n8n/opportunity-agent.workflow.json` | **Importable n8n workflow** |
| `n8n/code/*.js` | Source of every Code node (the workflow is built from these) |
| `scripts/build-workflow.py` | Builds the workflow JSON from `n8n/code` |
| `test/` | API tests, n8n workflow tests with mock APIs, UI screenshot check |
| `docs/` | Architecture, API, deployment, testing report, screenshots |

## Quick start

```bash
git clone https://github.com/ambuj90/ai-opportunity-agent
cd ai-opportunity-agent
npm test                      # 33 tests (API, Vercel backend, Claude, filter, shared rate limit) with mock APIs, no network needed
python3 scripts/build-workflow.py
node scripts/build-public.js
```

Then follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): import the workflow into n8n, add two credentials, publish it, deploy this repo to Vercel with the environment variables below, and paste the embed into your site.

## Environment variables (Vercel)

| Name | Required | What |
|---|---|---|
| `N8N_WEBHOOK_URL` | yes | Production webhook URL, `https://<you>.app.n8n.cloud/webhook/opportunity-agent` |
| `N8N_WEBHOOK_SECRET` | yes | Random string; same value as the n8n Header Auth credential |
| `ALLOWED_ORIGINS` | yes | Comma-separated sites that may call the API |
| `RATE_LIMIT_PER_10_MIN` | no | Per visitor, default 5 |
| `RATE_LIMIT_GLOBAL_PER_HOUR` | no | Per function instance, default 60 |
| `N8N_TIMEOUT_MS` | no | Default 110000 |

## Credentials in n8n

| Credential | Used by | Value |
|---|---|---|
| Header Auth, name `X-Agent-Key` | Webhook | Same secret as `N8N_WEBHOOK_SECRET` |
| Google Gemini(PaLM) API | 3 Gemini nodes | Free key from Google AI Studio |

The research APIs need no keys. No key or secret is in this repository or in the browser.

## API

`POST /api/analyze` with `{"topic": "AI invoice SaaS for freelancers", "context": "optional"}` → `200` report, or an error with a stable `error` code. Full contract: [docs/API.md](docs/API.md).

## Security

Input validated twice (Vercel and n8n) · CORS allow-list · per-visitor and global rate limit · honeypot field · 8 KB body limit · 110 s timeout · webhook protected by a secret header that lives only in Vercel and n8n · user text is treated as data in prompts · the UI renders with `textContent` only (no HTML injection) and only opens `http(s)` links.

## Testing

See [docs/TESTING.md](docs/TESTING.md) for the full report, including the production run on ambujsharma.com.

## License

MIT © Ambuj Sharma · [ambujsharma.com](https://ambujsharma.com) · [YouTube](https://www.youtube.com/@ambujsharma7642)
