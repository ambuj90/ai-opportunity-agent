// Shared input rules. The n8n workflow checks the same rules again (never trust one layer).
const LIMITS = { minTopic: 8, maxTopic: 300, maxContext: 1000 };

function clean(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateInput(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: ['body must be a JSON object'] };
  }
  const topic = clean(body.topic);
  const context = clean(body.context);

  if (!topic) errors.push('topic is required');
  else if (topic.length < LIMITS.minTopic) errors.push(`topic must be at least ${LIMITS.minTopic} characters`);
  else if (topic.length > LIMITS.maxTopic) errors.push(`topic must be at most ${LIMITS.maxTopic} characters`);
  if (context.length > LIMITS.maxContext) errors.push(`context must be at most ${LIMITS.maxContext} characters`);

  const letters = (topic.match(/\p{L}/gu) || []).length;
  if (topic && letters < 4) errors.push('topic must describe an idea in words');
  const withoutLinks = topic.replace(/https?:\/\/\S+|www\.\S+/gi, '').trim();
  if (topic && withoutLinks.length < LIMITS.minTopic) errors.push('describe the idea in words, not only a link');

  // Honeypot field: real users never fill it (it is hidden in the form)
  if (clean(body.website)) errors.push('request rejected');

  return { ok: errors.length === 0, errors, topic, context };
}

module.exports = { validateInput, LIMITS, clean };
