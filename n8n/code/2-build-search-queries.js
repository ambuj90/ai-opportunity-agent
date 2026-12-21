// n8n Code node: "Build search queries" (Run Once for All Items)
// Reads the AI search plan. If the AI call failed or returned bad JSON,
// falls back to keywords taken from the topic, so research still runs.
const v = $('Validate input').first().json;
const r = $input.first().json || {};

let plan = null;
try {
  const text = (r.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  plan = JSON.parse(text);
} catch (e) {
  plan = null;
}

const STOP = new Set(
  ('a an the i we you my our to for of in on at by with and or but is are be want build make create ' +
    'app application tool platform idea using use that this which who what how can will would should ' +
    'like new simple small based some any about from into it its me need help')
    .split(' '),
);

const words = v.topic
  .toLowerCase()
  .replace(/[^\p{L}\p{N}\s.+#-]/gu, ' ')
  .split(/\s+/)
  .filter((w) => w.length > 1 && !STOP.has(w));

const fallback = words.slice(0, 4).join(' ') || v.topic.slice(0, 60);
const pick = (s, max) => (typeof s === 'string' && s.trim() ? s.replace(/["']/g, '').trim().slice(0, max) : null);

const queries = {
  github: pick(plan?.github_query, 80) || fallback,
  hn: pick(plan?.hn_query, 80) || fallback,
  stackoverflow: pick(plan?.stackoverflow_query, 80) || fallback,
  npm: pick(plan?.npm_query, 60) || fallback,
  devto:
    (pick(plan?.devto_tag, 30) || words.find((w) => /^[a-z0-9]+$/.test(w)) || 'webdev')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') || 'webdev',
};

return [{ json: { ...v, planRequest: undefined, queries, plannedBy: plan ? 'ai' : 'keywords' } }];
