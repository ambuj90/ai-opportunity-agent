// Small in-memory rate limiter (sliding window per key).
// On Vercel each warm function instance keeps its own memory, so this is basic abuse
// protection, not a hard global quota. n8n Cloud's execution limit is the second guard.
// For a strict global limit, swap this for a Redis/Upstash counter (see docs/ARCHITECTURE.md).
function createRateLimiter({ windowMs, max, now = () => Date.now() }) {
  const hits = new Map();

  function check(key) {
    const t = now();
    const list = (hits.get(key) || []).filter((ts) => t - ts < windowMs);
    if (list.length >= max) {
      hits.set(key, list);
      const retryAfter = Math.ceil((windowMs - (t - list[0])) / 1000);
      return { allowed: false, remaining: 0, retryAfter };
    }
    list.push(t);
    hits.set(key, list);
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] > windowMs) hits.delete(k);
    }
    return { allowed: true, remaining: max - list.length, retryAfter: 0 };
  }

  return { check };
}

module.exports = { createRateLimiter };
