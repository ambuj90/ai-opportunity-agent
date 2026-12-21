# Deployment

Order: secret → n8n → Vercel → website. Takes about 20 minutes.

## 0. Free setup (Vercel backend, no n8n)

1. Get a free Gemini key at https://aistudio.google.com/apikey
2. Vercel → Project → Settings → Environment Variables → add `GEMINI_API_KEY` (Production + Preview) and `ALLOWED_ORIGINS`.
3. Redeploy. `/api/health` must show `"configured":true,"backend":"vercel"`.

That is all. Steps 1 and 2 below are only for the n8n backend. If both are configured, Vercel is used unless `AGENT_BACKEND=n8n`.

## 1. Make a secret

Any long random string, for example from a terminal:

```bash
openssl rand -hex 32
```

Keep it in your password manager. It goes in two places only: the n8n credential and the Vercel variable.

## 2. n8n (n8n Cloud or self-hosted)

1. **Workflows → Import from URL** and paste
   `https://raw.githubusercontent.com/ambuj90/ai-opportunity-agent/main/n8n/opportunity-agent.workflow.json`
   (or *Import from File*).
2. Open **Webhook** → *Credential for Header Auth* → *Create new*: **Name** `X-Agent-Key`, **Value** = the secret.
3. Open **Plan search queries (Gemini)** → *Credential* → *Create new* → *Google Gemini(PaLM) API*: paste your key from https://aistudio.google.com/apikey (host stays `https://generativelanguage.googleapis.com`). Select the same credential in **Gemini analysis** and **Gemini analysis (fallback model)**.
4. Optional: change model names in **Settings**.
5. **Save**, then **Publish** (activate). Copy the **Production URL** from the Webhook node: it contains `/webhook/`, not `/webhook-test/`.

Test it:

```bash
curl -s -X POST "https://<you>.app.n8n.cloud/webhook/opportunity-agent" \
  -H "Content-Type: application/json" -H "X-Agent-Key: <secret>" \
  -d '{"topic":"AI invoice SaaS for freelancers in India"}' | head -c 400
```

## 3. Vercel

1. **Add New → Project → Import** `ambuj90/ai-opportunity-agent`. Framework: *Other*. No build command, output directory `public` is detected automatically.
2. **Environment Variables** (Production):
   - `N8N_WEBHOOK_URL` = the production URL from step 2
   - `N8N_WEBHOOK_SECRET` = the secret
   - `ALLOWED_ORIGINS` = `https://ambujsharma.com,https://www.ambujsharma.com`
3. **Deploy**. Check `https://<project>.vercel.app/api/health` shows `"configured": true`.
4. If you change a variable later, redeploy (Deployments → ⋯ → Redeploy).

## 4. Website (WordPress)

1. Copy `embed/opportunity-agent.html`. Make sure `data-api` points to your Vercel URL.
2. WPCode → *Add Snippet* → *HTML Snippet*, paste, *Insert Method: Shortcode*, activate. Note the shortcode, e.g. `[wpcode id="123"]`.
3. Pages → Add New → title "AI Developer Opportunity Agent", slug `ai-opportunity-agent`, add a **Shortcode** block with the shortcode, publish.
4. Flush the host cache (GoDaddy: Quick Links → Flush Cache).

Any other site: paste the same HTML block anywhere; add its domain to `ALLOWED_ORIGINS`.

## 5. Production check

Open the page, run a real idea, and confirm in n8n → *Executions* that a run with your topic in its custom data succeeded.

## Updating the workflow

Edit `n8n/code/*.js` → `python3 scripts/build-workflow.py` → re-import in n8n (or paste the changed Code node). Run `npm run test:n8n` first (needs a local n8n, Node 24).
