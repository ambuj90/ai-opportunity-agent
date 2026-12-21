// n8n Code node: "Build response" (Run Once for All Items)
// Joins the report with the research list that the website shows as sources.
const res = $('Normalize + dedupe research').first().json;
const ai = $input.first().json;

const sources = res.research.items.map((it) => ({
  ref: it.ref,
  source: it.source,
  title: it.title,
  url: it.url,
  meta:
    it.source === 'GitHub'
      ? `${it.stars ?? 0} stars${it.language ? ' · ' + it.language : ''}`
      : it.source === 'Hacker News'
        ? `${it.points} points · ${it.comments} comments`
        : it.source === 'Stack Overflow'
          ? `score ${it.score} · ${it.answers} answers`
          : it.source === 'DEV'
            ? `${it.reactions} reactions`
            : it.source === 'npm'
              ? it.weeklyDownloads != null
                ? `${it.weeklyDownloads.toLocaleString('en-US')} weekly downloads`
                : 'npm package'
              : '',
}));

const durationMs = Date.now() - res.startedAt;
$execution.customData.set('status', 'ok');
$execution.customData.set('score', String(ai.report.opportunityScore));
$execution.customData.set('durationMs', String(durationMs));

return [
  {
    json: {
      ok: true,
      requestId: res.requestId,
      topic: res.topic,
      report: ai.report,
      sources,
      research: {
        status: res.research.status,
        counts: res.research.counts,
        total: res.research.total,
        queries: res.queries,
        plannedBy: res.plannedBy,
      },
      model: ai.model,
      durationMs,
      generatedAt: new Date().toISOString(),
    },
  },
];
