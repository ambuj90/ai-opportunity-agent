# Testing report

## Automated (local, no network)

| Suite | Command | Result |
|---|---|---|
| API (Vercel function) | `npm test` | 17/17 pass |
| n8n workflow on a real n8n 2.50 with mock APIs | `npm run test:n8n` | 11/11 pass |
| UI (desktop 1366 px, mobile 390 px) | `node test/ui-check.js` | no horizontal overflow; form, empty-input error, progress, report, AI error screens |

API tests: normal request, empty input, too long, link only, honeypot, bad JSON, huge body, CORS block, preflight, GET 405, AI failure passthrough, workflow crash, workflow inactive, slow n8n timeout (504), wrong secret (never echoed), n8n unreachable, rate limit window.

n8n tests: normal request, duplicate removal, empty input 400, link-only 400, too long 400, all research APIs down (run continues), primary AI 500 → fallback, primary AI bad JSON → fallback, both AI fail → 502, slow AI, wrong webhook secret → 403.

## Production

Filled in after the live run on ambujsharma.com (see below).
