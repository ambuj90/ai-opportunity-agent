# Testing report

## Automated (local, no network)

| Suite | Command | Result |
|---|---|---|
| API (Vercel function) | `npm test` | 17/17 pass |
| n8n workflow on a real n8n 2.50 with mock APIs | `npm run test:n8n` | 11/11 pass |
| UI (desktop 1366 px, mobile 390 px) | `node test/ui-check.js` | no horizontal overflow; form, empty-input error, progress, report, AI error screens |

API tests: normal request, empty input, too long, link only, honeypot, bad JSON, huge body, CORS block, preflight, GET 405, AI failure passthrough, workflow crash, workflow inactive, slow n8n timeout (504), wrong secret (never echoed), n8n unreachable, rate limit window.

n8n tests: normal request, duplicate removal, empty input 400, link-only 400, too long 400, all research APIs down (run continues), primary AI 500 → fallback, primary AI bad JSON → fallback, both AI fail → 502, slow AI, wrong webhook secret → 403.

## Production (21 Dec 2026, live on ambujsharma.com)

Setup: n8n Cloud workflow published as "v1.0 production", Vercel `/api/health` returns `configured: true`, WordPress page https://ambujsharma.com/ai-opportunity-agent/ published, GoDaddy cache flushed.

| # | Test | How | Result |
|---|------|-----|--------|
| 1 | Normal request (API) | POST from ambujsharma.com: "AI tool that turns n8n workflows into documentation for small teams" | 200, score 74, 27 sources (GitHub 8, HN 7, DEV 6, npm 6), queries planned by AI, 42 s |
| 2 | Normal request (real UI) | Typed "WhatsApp bot that reminds small Indian shop owners about pending udhaar payments" and pressed Analyze | Report shown on the page, score 82, verdict "Build with changes", cited refs |
| 3 | Normal request (UI, narrow window) | "Open-source n8n alternative for small teams" | Report shown, score 62, verdict "Niche down", no horizontal scroll |
| 4 | Empty input (UI) | Analyze with an empty box | Inline message "Describe your idea in at least 8 characters", no request sent |
| 5 | Empty topic (API) | `{"topic":""}` | 400 invalid_input |
| 6 | Too short | `abc` | 400 invalid_input |
| 7 | Too long | 301 characters | 400 invalid_input |
| 8 | Link only | `https://example.com/some-page` | 400 invalid_input |
| 9 | Broken JSON | `{oops` | 400 bad_json |
| 10 | Body over 8 KB | 9000-char context | 413 too_large |
| 11 | Honeypot filled | `website` field set | 400 invalid_input |
| 12 | Wrong method | GET | 405 |
| 13 | CORS preflight | OPTIONS | 204 |
| 14 | Other website calling the API | fetch from https://ambujsharma.app.n8n.cloud | Blocked by the browser (server answers 403 origin_not_allowed without CORS headers) |
| 15 | Webhook without the key | POST straight to the n8n production URL with no `X-Agent-Key` | 403 "Authorization data is wrong!" |
| 16 | n8n execution log | n8n → Executions | 3 production runs "Succeeded" (44 s, 1 m 23 s, 20 s), tagged v1.0 production |

Failure paths (AI down, n8n down, slow, API fail) are covered by the local mock suite above (11/11) and the API tests (17/17), because they cannot be forced safely on the live system. One real failure did happen live: Gemini returned 503 "high demand" on the primary model during the first cloud run; the fallback model produced the report. After that, retries (2 tries) were added to all three Gemini nodes.

Bug found in production and fixed: the WordPress theme has its own `.progress` class (a 2 px reading bar), which collapsed the progress card. The card class is now `aoa-progress`. Verified live after the fix (screenshot below).

Live screenshots (admin bar cropped):

- `docs/screenshots/live-report-udhaar-bot.jpg`
- `docs/screenshots/live-report-n8n-alternative.jpg`
- `docs/screenshots/live-progress.jpg`

The PNGs in `docs/screenshots/local-mock/` come from the local mock run (sample data), used for layout checks at 1280 px and 390 px. Everything else in `docs/screenshots/` is from the live site.

## Production, Vercel backend (21 Dec 2026, 16:55 IST)

`GEMINI_API_KEY` added on Vercel and redeployed. `/api/health` → `"configured":true,"backend":"vercel"`.

| Test | Result |
|---|---|
| Real UI on ambujsharma.com: "Hindi voice assistant for kirana store billing" | Report shown, score 74, 47 s |
| n8n Executions after that run | No new execution, so the report came from the Vercel backend only |
| Vercel backend with mock APIs (`test/agent.test.js`) | 8/8: normal, dedupe, all sources down, primary model fails, broken JSON, both models fail (502), slow AI, backend switch |
| Full suite `npm test` | 25/25 |

The n8n workflow stays importable and tested (11/11 local checks). Set `AGENT_BACKEND=n8n` on Vercel to route traffic back to n8n.

## Fixes round (21 Dec 2026, 18:10–18:25 IST)

Tested in a clean cloud browser (not logged in) at 500 px wide, plus the 390 px Playwright check.

| Change | Live result |
|---|---|
| Single H1 on the WordPress page (built-in title removed from the WordPress copy) | Page has one H1 |
| UI wording: no longer says "n8n workflow"; flow shows Claude with Gemini as backup | Shown on both pages |
| Relevance filter (idea word, or two search words) | Same idea "Open-source n8n alternative for small teams": first run 27 sources incl. off-topic DEV posts; after the filter 16 sources, 18 off-topic results removed, DEV junk gone |
| Gemini model chain (3.6 Flash → 3.5 Flash → 3.5 Flash-Lite → 3.1 Flash-Lite) | One run before the chain: both models busy → clear "AI model is busy" message (`live-mobile-ai-busy.jpg`). After: three models busy, the fourth answered in 12 s (`live-mobile-report.jpg`); the footer lists the skipped models |
| Claude as main AI | Code live and tested with mocks (4 tests). Waiting for `ANTHROPIC_API_KEY` on Vercel |
| Shared rate limit + daily cap (Upstash) | Code live and tested with a fake Upstash (3 tests). Uses memory limits until the Upstash env vars are added |
| Mobile | `live-mobile-form.jpg`, `live-mobile-progress.jpg`, `live-mobile-report.jpg`: no sideways scroll, progress card visible |

Known limit: the relevance filter matches words, not meaning, so a borderline result can still slip through (for example a 2014 Stack Overflow question that mentions "workflow automation").
