// Builds public/index.html (standalone page on the Vercel domain) from embed/opportunity-agent.html.
// The standalone page calls the API on the same domain, so data-api becomes "/api/analyze".
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const embed = fs
  .readFileSync(path.join(root, 'embed', 'opportunity-agent.html'), 'utf8')
  .replace(/data-api="[^"]*"/, 'data-api="/api/analyze"');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AI Developer Opportunity Agent · Ambuj Sharma</title>
<meta name="description" content="Enter a product idea. An n8n workflow researches GitHub, Hacker News, Stack Overflow, DEV and npm, and Gemini writes a scored opportunity report with MVP, stack and roadmap.">
<link rel="canonical" href="https://ambujsharma.com/ai-opportunity-agent/">
<meta name="robots" content="noindex">
<style>html,body{margin:0;background:#07090c}a.back{display:block;max-width:1080px;margin:0 auto;padding:18px 24px 0;color:#9aa4af;font:14px Geist,system-ui,sans-serif;text-decoration:none}a.back:hover{color:#7ee2b8}</style>
</head>
<body>
<a class="back" href="https://ambujsharma.com/">← ambujsharma.com</a>
${embed}
</body>
</html>
`;
fs.writeFileSync(path.join(root, 'public', 'index.html'), html);
console.log('wrote public/index.html');
