// n8n Code node: "Parse AI report" (Run Once for All Items)
// The same code runs after the primary and the fallback Gemini call.
// It checks the JSON shape so the website never receives half a report.
const r = $input.first().json || {};
const MODEL = r.modelVersion || null;

const fail = (reason) => [{ json: { ok: false, aiError: reason } }];

if (r.error !== undefined) {
  const msg = typeof r.error === 'string' ? r.error : r.error?.message || JSON.stringify(r.error);
  return fail(`Gemini request failed: ${String(msg).slice(0, 300)}`);
}

const cand = r.candidates?.[0];
if (!cand) return fail(`Gemini returned no answer${r.promptFeedback?.blockReason ? ` (blocked: ${r.promptFeedback.blockReason})` : ''}`);
if (cand.finishReason && !['STOP', 'MAX_TOKENS'].includes(cand.finishReason)) {
  return fail(`Gemini stopped early: ${cand.finishReason}`);
}

const text = (cand.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
let rep;
try {
  rep = JSON.parse(text);
} catch (e) {
  return fail(cand.finishReason === 'MAX_TOKENS' ? 'Gemini answer was cut off (too long)' : 'Gemini answer was not valid JSON');
}

const list = (x, n) => (Array.isArray(x) ? x.filter(Boolean).slice(0, n) : []);
const str = (x, n = 1200) => (typeof x === 'string' ? x.trim().slice(0, n) : '');

const score = Math.max(0, Math.min(100, Math.round(Number(rep.opportunityScore))));
const verdicts = ['build', 'build-with-changes', 'niche-down', 'skip'];

const report = {
  opportunityScore: Number.isFinite(score) ? score : null,
  scoreReason: str(rep.scoreReason, 400),
  summary: str(rep.summary, 1200),
  existingSolutions: list(rep.existingSolutions, 10),
  marketSignals: list(rep.marketSignals, 10),
  githubLandscape: list(rep.githubLandscape, 10),
  gaps: list(rep.gaps, 10),
  mvp: list(rep.mvp, 10),
  techStack: list(rep.techStack, 12),
  architecture: {
    overview: str(rep.architecture?.overview, 1200),
    components: list(rep.architecture?.components, 12),
  },
  aiFeatures: list(rep.aiFeatures, 10),
  differentiation: list(rep.differentiation, 10),
  roadmap: list(rep.roadmap, 6),
  contentIdeas: list(rep.contentIdeas, 8),
  seoKeywords: list(rep.seoKeywords, 12),
  risks: list(rep.risks, 8),
  finalRecommendation: {
    verdict: verdicts.includes(rep.finalRecommendation?.verdict) ? rep.finalRecommendation.verdict : 'build-with-changes',
    text: str(rep.finalRecommendation?.text, 1500),
  },
};

const missing = [];
if (report.opportunityScore === null) missing.push('opportunityScore');
if (!report.summary) missing.push('summary');
if (!report.mvp.length) missing.push('mvp');
if (!report.finalRecommendation.text) missing.push('finalRecommendation');
if (missing.length) return fail(`Gemini answer was missing: ${missing.join(', ')}`);

return [{ json: { ok: true, report, model: MODEL, usage: r.usageMetadata || null } }];
