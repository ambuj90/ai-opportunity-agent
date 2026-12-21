#!/usr/bin/env python3
"""Builds n8n/opportunity-agent.workflow.json from the Code node files in n8n/code/.

Usage:
  python3 scripts/build-workflow.py            # production workflow
  python3 scripts/build-workflow.py --mock URL # same workflow, every outside API pointed at URL (local tests)
"""
import json, sys, uuid, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
CODE = ROOT / 'n8n' / 'code'
mock = sys.argv[sys.argv.index('--mock') + 1] if '--mock' in sys.argv else None

def base(real):
    return mock + '/' + real.split('://', 1)[1].split('/', 1)[0] if mock else real

GEMINI = base('https://generativelanguage.googleapis.com')
GITHUB = base('https://api.github.com')
HN = base('https://hn.algolia.com')
SO = base('https://api.stackexchange.com')
DEV = base('https://dev.to')
NPM = base('https://registry.npmjs.org')

def code(name):
    return (CODE / name).read_text()

def nid(name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'ai-opportunity-agent/' + name))

nodes = []
def add(name, type_, version, params, pos, **extra):
    n = {'parameters': params, 'id': nid(name), 'name': name, 'type': type_, 'typeVersion': version, 'position': pos}
    n.update(extra)
    nodes.append(n)

def http_get(name, url, query, pos, headers=None):
    p = {
        'url': url,
        'sendQuery': True,
        'queryParameters': {'parameters': [{'name': k, 'value': v} for k, v in query]},
        'options': {'timeout': 12000},
    }
    if headers:
        p['sendHeaders'] = True
        p['headerParameters'] = {'parameters': [{'name': k, 'value': v} for k, v in headers]}
    add(name, 'n8n-nodes-base.httpRequest', 4.2, p, pos, onError='continueRegularOutput', alwaysOutputData=True)

def gemini(name, model_expr, body_expr, timeout, pos, wait=2000):
    add(name, 'n8n-nodes-base.httpRequest', 4.2, {
        'method': 'POST',
        'url': '=' + GEMINI + '/v1beta/models/{{ ' + model_expr + ' }}:generateContent',
        'authentication': 'predefinedCredentialType',
        'nodeCredentialType': 'googlePalmApi',
        'sendBody': True,
        'specifyBody': 'json',
        'jsonBody': '={{ JSON.stringify(' + body_expr + ') }}',
        'options': {'timeout': timeout},
    }, pos, onError='continueRegularOutput', alwaysOutputData=True,
       retryOnFail=True, maxTries=2, waitBetweenTries=wait)

add('Webhook', 'n8n-nodes-base.webhook', 2, {
    'httpMethod': 'POST',
    'path': 'opportunity-agent',
    'authentication': 'headerAuth',
    'responseMode': 'responseNode',
    'options': {},
}, [0, 300], webhookId='4f1c2a8e-6b3d-4e7a-9c55-0a8d2f6e1b7c')

add('Settings', 'n8n-nodes-base.set', 3.4, {
    'mode': 'manual',
    'assignments': {'assignments': [
        {'id': nid('s1'), 'name': 'primaryModel', 'value': 'gemini-3.6-flash', 'type': 'string'},
        {'id': nid('s2'), 'name': 'fallbackModel', 'value': 'gemini-3.5-flash-lite', 'type': 'string'},
        {'id': nid('s3'), 'name': 'plannerModel', 'value': 'gemini-3.5-flash-lite', 'type': 'string'},
    ]},
    'includeOtherFields': True,
    'options': {},
}, [220, 300])

add('Validate input', 'n8n-nodes-base.code', 2, {'jsCode': code('1-validate-input.js')}, [440, 300])

def if_true(name, expr, pos):
    add(name, 'n8n-nodes-base.if', 2.2, {
        'conditions': {
            'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'loose', 'version': 2},
            'conditions': [{'id': nid(name + 'c'), 'leftValue': expr, 'rightValue': '',
                            'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}],
            'combinator': 'and',
        },
        'options': {},
    }, pos)

if_true('Input valid?', '={{ $json.ok }}', [660, 300])

add('Respond 400 (invalid input)', 'n8n-nodes-base.respondToWebhook', 1.4, {
    'respondWith': 'json',
    'responseBody': "={{ JSON.stringify({ ok: false, error: 'invalid_input', message: $json.errors.join('; '), details: $json.errors, requestId: $json.requestId }) }}",
    'options': {'responseCode': 400},
}, [880, 520])

gemini('Plan search queries (Gemini)', "$('Settings').first().json.plannerModel", '$json.planRequest', 20000, [880, 200], wait=1500)
add('Build search queries', 'n8n-nodes-base.code', 2, {'jsCode': code('2-build-search-queries.js')}, [1100, 200])

ua = [('User-Agent', 'ai-opportunity-agent (github.com/ambuj90/ai-opportunity-agent)')]
http_get('GitHub repositories', GITHUB + '/search/repositories',
         [('q', '={{ $json.queries.github }}'), ('sort', 'stars'), ('order', 'desc'), ('per_page', '8')],
         [1360, -100], headers=ua + [('Accept', 'application/vnd.github+json')])
http_get('Hacker News', HN + '/api/v1/search',
         [('query', '={{ $json.queries.hn }}'), ('tags', 'story'), ('hitsPerPage', '8')], [1360, 60], headers=ua)
http_get('Stack Overflow', SO + '/2.3/search/advanced',
         [('q', '={{ $json.queries.stackoverflow }}'), ('order', 'desc'), ('sort', 'relevance'),
          ('site', 'stackoverflow'), ('pagesize', '6')], [1360, 220], headers=ua)
http_get('DEV articles', DEV + '/api/articles',
         [('tag', '={{ $json.queries.devto }}'), ('per_page', '6'), ('top', '365')], [1360, 380], headers=ua)
http_get('npm packages', NPM + '/-/v1/search',
         [('text', '={{ $json.queries.npm }}'), ('size', '6')], [1360, 540], headers=ua)

add('Wait for all sources', 'n8n-nodes-base.merge', 3.2, {'numberInputs': 5}, [1620, 200])
add('Normalize + dedupe research', 'n8n-nodes-base.code', 2, {'jsCode': code('3-normalize-research.js')}, [1840, 200])

gemini('Gemini analysis', "$('Settings').first().json.primaryModel", '$json.analysisRequest', 75000, [2060, 200])
add('Parse AI report', 'n8n-nodes-base.code', 2, {'jsCode': code('4-parse-ai-report.js')}, [2280, 200])
if_true('Report OK?', '={{ $json.ok }}', [2500, 200])

gemini('Gemini analysis (fallback model)', "$('Settings').first().json.fallbackModel",
       "$('Normalize + dedupe research').first().json.analysisRequest", 60000, [2720, 400])
add('Parse fallback report', 'n8n-nodes-base.code', 2, {'jsCode': code('4-parse-ai-report.js')}, [2940, 400])
if_true('Fallback OK?', '={{ $json.ok }}', [3160, 400])

add('Build response', 'n8n-nodes-base.code', 2, {'jsCode': code('5-build-response.js')}, [3380, 120])
add('Respond 200 (report)', 'n8n-nodes-base.respondToWebhook', 1.4, {
    'respondWith': 'json',
    'responseBody': '={{ JSON.stringify($json) }}',
    'options': {'responseCode': 200},
}, [3600, 120])

add('AI failed response', 'n8n-nodes-base.code', 2, {'jsCode': code('6-ai-failed-response.js')}, [3380, 520])
add('Respond 502 (AI failed)', 'n8n-nodes-base.respondToWebhook', 1.4, {
    'respondWith': 'json',
    'responseBody': '={{ JSON.stringify($json) }}',
    'options': {'responseCode': 502},
}, [3600, 520])

def link(a, b, out=0, inp=0):
    conns.setdefault(a, {'main': []})
    m = conns[a]['main']
    while len(m) <= out:
        m.append([])
    m[out].append({'node': b, 'type': 'main', 'index': inp})

conns = {}
link('Webhook', 'Settings')
link('Settings', 'Validate input')
link('Validate input', 'Input valid?')
link('Input valid?', 'Plan search queries (Gemini)', 0)
link('Input valid?', 'Respond 400 (invalid input)', 1)
link('Plan search queries (Gemini)', 'Build search queries')
for i, n in enumerate(['GitHub repositories', 'Hacker News', 'Stack Overflow', 'DEV articles', 'npm packages']):
    link('Build search queries', n)
    link(n, 'Wait for all sources', 0, i)
link('Wait for all sources', 'Normalize + dedupe research')
link('Normalize + dedupe research', 'Gemini analysis')
link('Gemini analysis', 'Parse AI report')
link('Parse AI report', 'Report OK?')
link('Report OK?', 'Build response', 0)
link('Report OK?', 'Gemini analysis (fallback model)', 1)
link('Gemini analysis (fallback model)', 'Parse fallback report')
link('Parse fallback report', 'Fallback OK?')
link('Fallback OK?', 'Build response', 0)
link('Fallback OK?', 'AI failed response', 1)
link('Build response', 'Respond 200 (report)')
link('AI failed response', 'Respond 502 (AI failed)')

notes = [
    ('Note: how it works', [-40, -360], 640, 300,
     '## AI Developer Opportunity Agent\n\nVercel API → this webhook → research 5 sources in parallel → normalize + dedupe → Gemini (JSON schema) → response.\n\n**Credentials to add after import:**\n1. Webhook → Header Auth: name `X-Agent-Key`, value = same secret as `N8N_WEBHOOK_SECRET` on Vercel\n2. The 3 Gemini nodes → Google Gemini(PaLM) API key\n\nModels are in **Settings**. Every run saves topic, status, score and duration as custom execution data.'),
    ('Note: research', [1300, -300], 300, 160,
     '### Research (no API keys)\nGitHub search, Hacker News (Algolia), Stack Overflow, DEV.to, npm. A failed source never stops the run; its status goes to the AI and the website.'),
    ('Note: AI', [2040, -40], 860, 180,
     '### AI with fallback\nPrimary model → strict JSON check → if it fails (quota, timeout, bad JSON) the fallback model runs → if that fails too, the site gets a clear 502 instead of a broken report.'),
]
for name, pos, w, h, text in notes:
    nodes.append({'parameters': {'content': text, 'height': h, 'width': w}, 'id': nid(name), 'name': name,
                  'type': 'n8n-nodes-base.stickyNote', 'typeVersion': 1, 'position': pos})

wf = {
    'name': 'AI Developer Opportunity Agent',
    'nodes': nodes,
    'connections': conns,
    'settings': {
        'executionOrder': 'v1',
        'executionTimeout': 150,
        'saveDataSuccessExecution': 'all',
        'saveDataErrorExecution': 'all',
        'saveManualExecutions': True,
    },
    'pinData': {},
    'tags': [],
}
out = ROOT / 'n8n' / ('opportunity-agent.workflow.json' if not mock else 'mock.workflow.json')
out.write_text(json.dumps(wf, indent=2, ensure_ascii=False) + '\n')
print('wrote', out, len(nodes), 'nodes')
