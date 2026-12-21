// n8n Code node: "AI failed response" (Run Once for All Items)
// Both Gemini models failed. Return a clear error; research status helps debugging.
const res = $('Normalize + dedupe research').first().json;
const primary = $('Parse AI report').first().json;
const fallback = $input.first().json;

$execution.customData.set('status', 'ai_failed');

return [
  {
    json: {
      ok: false,
      error: 'ai_failed',
      message: 'The AI model could not produce a report right now. Please try again in a minute.',
      requestId: res.requestId,
      details: [primary.aiError, fallback.aiError].filter(Boolean),
      research: { status: res.research.status, total: res.research.total },
    },
  },
];
