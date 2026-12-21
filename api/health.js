// GET /api/health  -> is the API up and configured? (never returns secret values)
const { applyCors, send } = require('../lib/http');
const { pickBackend } = require('../lib/backend');

module.exports = function handler(req, res) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  send(res, 200, {
    ok: true,
    service: 'ai-opportunity-agent',
    configured: Boolean(pickBackend()),
    backend: pickBackend() || 'none',
    ai: [process.env.ANTHROPIC_API_KEY && 'claude', process.env.GEMINI_API_KEY && 'gemini'].filter(Boolean),
    time: new Date().toISOString(),
  });
};
