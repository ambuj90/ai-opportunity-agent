// GET /api/health  -> is the API up and configured? (never returns secret values)
const { applyCors, send } = require('../lib/http');

module.exports = function handler(req, res) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  send(res, 200, {
    ok: true,
    service: 'ai-opportunity-agent',
    configured: Boolean(process.env.N8N_WEBHOOK_URL && process.env.N8N_WEBHOOK_SECRET),
    time: new Date().toISOString(),
  });
};
