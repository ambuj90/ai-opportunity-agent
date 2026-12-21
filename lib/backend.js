// Which backend answers /api/analyze. See api/analyze.js.
function pickBackend(env = process.env) {
  const hasVercel = Boolean(env.GEMINI_API_KEY || env.ANTHROPIC_API_KEY);
  const hasN8n = Boolean(env.N8N_WEBHOOK_URL && env.N8N_WEBHOOK_SECRET);
  const forced = String(env.AGENT_BACKEND || '').toLowerCase();
  if (forced === 'n8n') return hasN8n ? 'n8n' : null;
  if (forced === 'vercel') return hasVercel ? 'vercel' : null;
  if (hasVercel) return 'vercel';
  if (hasN8n) return 'n8n';
  return null;
}
module.exports = { pickBackend };
