# Architecture

## Request path

```
User → ambujsharma.com (WordPress page with the embed)
     → Vercel /api/analyze   (Node serverless function)
     → n8n Cloud webhook     (production URL, Header Auth)
     → GitHub · Hacker News · Stack Overflow · DEV · npm   (public APIs, parallel)
     → Gemini (Google AI Studio API)
     → n8n → Vercel → User
```

## Backends

`api/analyze.js` picks a backend with `lib/backend.js`:

- **vercel**: `lib/agent.js` runs the pipeline inside the function. The whole run is capped at about 115 s (the website gives up at 125 s): planner 20 s, sources 12 s each in parallel, then primary and fallback Gemini models share what is left. Each Gemini call retries once on 429, 5xx or timeout.
- **n8n**: the request goes to the n8n production webhook with the `X-Agent-Key` header (below).

AI order in the Vercel backend: Claude (`claude-sonnet-5-5`, answer forced through one tool call so it is always JSON) → Gemini 3.6 Flash → 3.5 Flash → 3.5 Flash-Lite → 3.1 Flash-Lite (`GEMINI_MODELS`). On the free Gemini tier, 3.6 Flash often answers "high demand"; the next model usually works. Every skipped model is listed in `attempts` and in the report footer. With only a Claude key, Claude Haiku is the fallback. Query planning uses Claude Haiku or Gemini Flash-Lite.

Relevance filter: after the 5 searches, a result is kept only if it contains a real word from the idea or at least two different words from the AI search queries; very common words such as open, source, self, hosted never count (DEV is matched on its title, because its tags always contain the searched tag). A source whose results were all off-topic is shown as empty. The n8n workflow uses the same rule.

Rate limit: with `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, one shared counter covers every instance (5 per IP per 10 minutes, `DAILY_REPORT_LIMIT` per day for the whole site; IPs are stored hashed). Without them, or if Upstash is down, each instance keeps its own memory limit.

The live site uses the Vercel backend because it needs no paid plan and no always-on server. The n8n workflow stays in the repo as an importable, tested alternative.

## Why each piece

| Piece | Job | Why here |
|---|---|---|
| WordPress page | UI on the real portfolio domain | The site is WordPress on GoDaddy; the UI is one self-contained HTML/CSS/JS block, so the theme, SEO and other pages are untouched |
| Vercel function | Public API in front of n8n | Keeps the n8n URL and secret off the browser; validation, CORS, rate limit and timeout happen before any n8n execution is used |
| n8n Cloud | Orchestration | Parallel research, retries/fallbacks, branching on errors, execution log with custom data, editable without a deploy |
| Gemini | Planning + analysis | Free tier, JSON schema output, fast Flash models |
| No database | — | Reports are not stored. n8n's execution log is the audit trail. Add Postgres only if saved reports or user accounts are needed |

## The n8n workflow (27 nodes incl. notes)

1. **Webhook** `POST /webhook/opportunity-agent`, Header Auth (`X-Agent-Key`), response from a Respond node.
2. **Settings**: model names in one place (`primaryModel`, `fallbackModel`, `plannerModel`).
3. **Validate input**: same rules as the API (8–300 chars, context ≤ 1000, words not only a link). Saves `topic`, `requestId` as custom execution data. Invalid → **Respond 400**.
4. **Plan search queries (Gemini)**: small model returns 5 short queries as JSON. On any failure the next node uses keywords from the topic, so research still happens (`plannedBy: "keywords"`).
5. **GitHub repositories · Hacker News · Stack Overflow · DEV articles · npm packages** run in parallel. Each has a 12 s timeout, `On Error: continue` and `Always output data`, so one broken source never stops the run.
6. **Wait for all sources** (Merge, 5 inputs).
7. **Normalize + dedupe research**: one shape for all sources, HTML entities decoded, duplicates removed by link and title, numbered `S1…Sn`, status per source (`ok / empty / failed`), prompt and JSON schema built (research text capped at ~9,000 chars).
8. **Gemini analysis**: `responseMimeType: application/json` + `responseSchema`. The prompt tells the model to cite refs and never invent repos or numbers; the user's text is wrapped in tags and treated as data.
9. **Parse AI report**: checks the JSON (score 0–100, required sections, allowed verdicts). Bad or missing → **Gemini analysis (fallback model)** → **Parse fallback report** → still bad → **AI failed response** → **Respond 502**.
10. **Build response**: report + sources with readable meta + research status + model + duration. Saves `status`, `score`, `durationMs` as custom execution data → **Respond 200**.

Workflow settings: execution timeout 150 s, all executions saved.

## Failure handling

| Failure | What happens | User sees |
|---|---|---|
| Bad input | 400 from Vercel (n8n never runs) | "Please check your idea" + reason |
| Too many requests | 429 + `Retry-After` from Vercel | Wait time |
| One or more sources down | Run continues; status sent to AI and UI | Red dot on that source |
| All sources down | AI is told research is empty; lowers confidence | Report + note about missing sources |
| Planner AI fails | Keyword queries | Report, "Search plan: keywords" |
| Analysis AI fails / bad JSON | Fallback model | Report (model name shows fallback) |
| Both AI models fail | 502 `ai_failed` | "The AI model is busy" |
| Workflow error / crash | Vercel maps to 502 `workflow_failed` | Retry message |
| Workflow not published | n8n 404 → 503 `workflow_inactive` | "Research workflow is offline" |
| Wrong secret | n8n 403 → 503 `not_configured` (secret never echoed) | "Service not ready" |
| Slow n8n | Vercel aborts at 110 s → 504 `timeout` | "Took too long" |

## Limits and honest trade-offs

- **Rate limiting** is in memory per Vercel instance: good basic abuse protection, not a hard global quota. For a strict limit, use a Redis counter (Upstash) keyed by IP.
- **n8n Cloud** plan limits executions per month; failed validation never reaches n8n, so it does not use executions.
- **GitHub search** without a token allows 10 searches per minute per IP; heavy traffic will show GitHub as `failed` until the window resets. Add a GitHub token credential to the GitHub node to raise it.
- **Gemini free tier** has per-minute and per-day limits; the fallback model and the 502 path cover quota errors.
- Reports are generated by an AI from live but partial data. The UI shows every source so a reader can check.

## Turning it into a SaaS later

Accounts + saved reports (Postgres), paid quota per user, a Redis rate limit, more sources (Product Hunt, Reddit with an app token, Google Trends), PDF export, and weekly "watch this idea" re-runs on an n8n schedule.
