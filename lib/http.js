// CORS + small helpers shared by the API routes.
function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || 'https://ambujsharma.com,https://www.ambujsharma.com')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  const list = allowedOrigins();
  const sameSite = !origin; // server-to-server or same-origin GET
  const allowed = sameSite || list.includes(origin) || isOwnDeployment(origin);
  if (origin && allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  return allowed;
}

// The Vercel deployment can call itself (the standalone page in /public).
function isOwnDeployment(origin) {
  const hosts = [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL].filter(Boolean);
  return hosts.some((h) => origin === `https://${h}`);
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

async function readJson(req, maxBytes = 8 * 1024) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) throw Object.assign(new Error('too_large'), { code: 'too_large' });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = { applyCors, send, clientIp, readJson, allowedOrigins };
