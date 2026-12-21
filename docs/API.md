# API

Base URL: `https://ai-opportunity-agent-vert.vercel.app`

## `POST /api/analyze`

Request (JSON, at most 8 KB):

```json
{ "topic": "AI invoice SaaS for freelancers in India", "context": "solo dev, knows Next.js" }
```

| Field | Rules |
|---|---|
| `topic` | required, 8–300 characters, must contain words (not only a link) |
| `context` | optional, up to 1000 characters |
| `website` | honeypot; must be empty |

Only origins in `ALLOWED_ORIGINS` (and the Vercel domain itself) may call it from a browser.

### 200 OK

```json
{
  "ok": true,
  "requestId": "req_mabc12xyz",
  "topic": "AI invoice SaaS for freelancers in India",
  "report": {
    "opportunityScore": 68,
    "scoreReason": "…",
    "summary": "…",
    "existingSolutions": [{ "name": "…", "kind": "open source", "note": "…", "ref": "S1" }],
    "marketSignals": [{ "signal": "…", "strength": "strong|medium|weak", "ref": "S3" }],
    "githubLandscape": [{ "repo": "…", "takeaway": "…", "ref": "S1" }],
    "gaps": [{ "problem": "…", "evidence": "…" }],
    "mvp": [{ "feature": "…", "why": "…" }],
    "techStack": [{ "layer": "Frontend", "choice": "Next.js", "why": "…" }],
    "architecture": { "overview": "…", "components": ["…"] },
    "aiFeatures": [{ "feature": "…", "how": "…" }],
    "differentiation": ["…"],
    "roadmap": [{ "phase": "MVP", "duration": "4 weeks", "goals": ["…"] }],
    "contentIdeas": [{ "title": "…", "format": "YouTube", "why": "…" }],
    "seoKeywords": ["…"],
    "risks": ["…"],
    "finalRecommendation": { "verdict": "build|build-with-changes|niche-down|skip", "text": "…" }
  },
  "sources": [{ "ref": "S1", "source": "GitHub", "title": "owner/repo", "url": "https://github.com/…", "meta": "9000 stars · PHP" }],
  "research": {
    "status": { "github": "ok", "hackerNews": "ok", "stackOverflow": "empty", "devto": "failed", "npm": "ok" },
    "counts": { "GitHub": 8, "Hacker News": 6 },
    "total": 23,
    "queries": { "github": "…", "hn": "…", "stackoverflow": "…", "npm": "…", "devto": "…" },
    "plannedBy": "ai|keywords"
  },
  "model": "gemini-…",
  "durationMs": 41230,
  "generatedAt": "2026-12-21T10:00:00.000Z"
}
```

### Errors

All errors are JSON: `{ "ok": false, "error": "<code>", "message": "<for people>" }`.

| Status | `error` | When |
|---|---|---|
| 400 | `invalid_input` | Rules above (also returned by n8n if it gets bad input) |
| 400 | `bad_json` | Body is not JSON |
| 403 | `origin_not_allowed` | Browser call from another site |
| 405 | `method_not_allowed` | Not POST |
| 413 | `too_large` | Body over 8 KB |
| 429 | `rate_limited` | Too many requests; see `Retry-After` |
| 502 | `ai_failed` | Both Gemini models failed |
| 502 | `workflow_failed` | n8n run failed unexpectedly |
| 502 | `workflow_unreachable` | n8n could not be reached |
| 503 | `workflow_inactive` | n8n workflow not published |
| 503 | `not_configured` | Missing env vars or wrong secret |
| 504 | `timeout` | No answer within `N8N_TIMEOUT_MS` |

## `GET /api/health`

```json
{ "ok": true, "service": "ai-opportunity-agent", "configured": true, "time": "…" }
```

## n8n webhook (internal)

`POST https://<instance>.app.n8n.cloud/webhook/opportunity-agent`, header `X-Agent-Key: <secret>`, body `{ topic, context, requestId }`. Returns the same JSON as above. Do not call it from a browser.
