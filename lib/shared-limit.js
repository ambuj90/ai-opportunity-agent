// Shared rate limit across all Vercel instances, using Upstash Redis over HTTPS (free tier is enough).
// Turned on when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set (the Vercel Upstash
// integration adds both). Without them, or if Upstash does not answer, it returns null and the
// in-memory limiter in lib/rate-limit.js is used instead.
//
// Limits (env, optional): RATE_LIMIT_PER_10_MIN (per IP, default 5), DAILY_REPORT_LIMIT (whole site, default 150).
// The daily cap keeps a paid AI key (Claude) from running up a bill if the page gets hammered.
const crypto = require('node:crypto');

const configured = () => Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);

async function pipeline(cmds, timeoutMs = 2500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${process.env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds),
      signal: ctrl.signal,
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Returns { allowed, retryAfter, scope } or null when Upstash is not available.
async function checkShared(ip, now = Date.now()) {
  if (!configured()) return null;
  const perIp = Number(process.env.RATE_LIMIT_PER_10_MIN || 5);
  const daily = Number(process.env.DAILY_REPORT_LIMIT || 150);
  const win = Math.floor(now / 600000);
  const day = new Date(now).toISOString().slice(0, 10);
  // IPs are stored hashed, never in plain text.
  const ipKey = `aoa:ip:${crypto.createHash('sha256').update(String(ip)).digest('hex').slice(0, 24)}:${win}`;
  const dayKey = `aoa:day:${day}`;
  const out = await pipeline([
    ['INCR', ipKey],
    ['EXPIRE', ipKey, 660],
    ['INCR', dayKey],
    ['EXPIRE', dayKey, 90000],
  ]);
  if (!Array.isArray(out) || out.some((x) => x && x.error)) return null;
  const ipCount = Number(out[0].result);
  const dayCount = Number(out[2].result);
  if (ipCount > perIp) return { allowed: false, scope: 'ip', retryAfter: Math.ceil(((win + 1) * 600000 - now) / 1000) };
  if (dayCount > daily) {
    const tomorrow = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
    return { allowed: false, scope: 'day', retryAfter: Math.ceil((tomorrow - now) / 1000) };
  }
  return { allowed: true, scope: 'ok', retryAfter: 0 };
}

module.exports = { checkShared, configured };
