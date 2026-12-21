// POST /api/analyze
// Browser -> this function -> report. Two interchangeable backends:
//   vercel (default when GEMINI_API_KEY is set): research + Gemini run inside this function (lib/agent.js). Free, no n8n.
//   n8n: forwards to the n8n production webhook with the secret header (N8N_WEBHOOK_URL + N8N_WEBHOOK_SECRET).
// AGENT_BACKEND=n8n or AGENT_BACKEND=vercel forces one. Secrets live only in Vercel environment variables.
const { validateInput } = require('../lib/validate');
const { runAgent } = require('../lib/agent');
const { pickBackend } = require('../lib/backend');
const { checkShared } = require('../lib/shared-limit');
const { createRateLimiter } = require('../lib/rate-limit');
const { applyCors, send, clientIp, readJson } = require('../lib/http');

const perIp = createRateLimiter({ windowMs: 10 * 60 * 1000, max: Number(process.env.RATE_LIMIT_PER_10_MIN || 5) });
const global = createRateLimiter({ windowMs: 60 * 60 * 1000, max: Number(process.env.RATE_LIMIT_GLOBAL_PER_HOUR || 60) });
const TIMEOUT_MS = Number(process.env.N8N_TIMEOUT_MS || 110000);

module.exports = async function handler(req, res) {
  const allowed = applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = allowed ? 204 : 403;
    return res.end();
  }
  if (!allowed) return send(res, 403, { ok: false, error: 'origin_not_allowed', message: 'This site may not use the API.' });
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return send(res, 405, { ok: false, error: 'method_not_allowed', message: 'Use POST.' });
  }

  const backend = pickBackend();
  const url = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!backend) {
    console.error('analyze: no backend configured (GEMINI_API_KEY or N8N_WEBHOOK_URL + N8N_WEBHOOK_SECRET)');
    return send(res, 503, { ok: false, error: 'not_configured', message: 'The service is not configured yet.' });
  }

  let body;
  try {
    body = await readJson(req);
    if (JSON.stringify(body).length > 8 * 1024) throw Object.assign(new Error('too_large'), { code: 'too_large' });
  } catch (e) {
    return send(res, e.code === 'too_large' ? 413 : 400, {
      ok: false,
      error: e.code === 'too_large' ? 'too_large' : 'bad_json',
      message: e.code === 'too_large' ? 'Request is too large.' : 'Send a JSON body.',
    });
  }

  const v = validateInput(body);
  if (!v.ok) return send(res, 400, { ok: false, error: 'invalid_input', message: v.errors.join('; '), details: v.errors });

  const ip = clientIp(req);
  // Shared limit (Upstash) when configured; otherwise the per-instance memory limit.
  const shared = await checkShared(ip);
  let blocked = null;
  if (shared) {
    if (!shared.allowed) blocked = shared;
  } else {
    const a = perIp.check(ip);
    const g = a.allowed ? global.check('all') : { allowed: true };
    if (!a.allowed) blocked = { retryAfter: a.retryAfter, scope: 'ip' };
    else if (!g.allowed) blocked = { retryAfter: g.retryAfter, scope: 'site' };
  }
  if (blocked) {
    const retry = blocked.retryAfter;
    res.setHeader('Retry-After', String(retry));
    return send(res, 429, {
      ok: false,
      error: 'rate_limited',
      message:
        blocked.scope === 'day'
          ? 'The free daily limit for this tool is used up. Please try again tomorrow.'
          : `Too many requests. Please try again in ${Math.ceil(retry / 60)} minute(s).`,
      retryAfter: retry,
    });
  }

  const requestId = `req_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  if (backend === 'vercel') {
    try {
      const out = await runAgent({ topic: v.topic, context: v.context, requestId });
      return send(res, out.status, out.body);
    } catch (e) {
      console.error('analyze: agent crashed', e);
      return send(res, 502, { ok: false, error: 'workflow_failed', message: 'The research failed. Please try again.', requestId });
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();

  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Agent-Key': secret },
      body: JSON.stringify({ topic: v.topic, context: v.context, requestId }),
      signal: controller.signal,
    });
    const text = await r.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    console.log(JSON.stringify({ requestId, status: r.status, ms: Date.now() - started }));

    if (r.ok && data && data.ok) return send(res, 200, data);
    if (r.status === 400 && data) return send(res, 400, data);
    if (r.status === 502 && data && data.error === 'ai_failed') return send(res, 502, data);
    if (r.status === 404) {
      return send(res, 503, { ok: false, error: 'workflow_inactive', message: 'The research workflow is offline right now.', requestId });
    }
    if (r.status === 401 || r.status === 403) {
      console.error('analyze: n8n rejected the webhook secret');
      return send(res, 503, { ok: false, error: 'not_configured', message: 'The service is not configured correctly.', requestId });
    }
    return send(res, 502, { ok: false, error: 'workflow_failed', message: 'The research workflow failed. Please try again.', requestId });
  } catch (e) {
    if (e.name === 'AbortError') {
      return send(res, 504, { ok: false, error: 'timeout', message: 'Research took too long. Please try again with a shorter idea.', requestId });
    }
    console.error('analyze: n8n unreachable', e.message);
    return send(res, 502, { ok: false, error: 'workflow_unreachable', message: 'Could not reach the research workflow.', requestId });
  } finally {
    clearTimeout(timer);
  }
};
