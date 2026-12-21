#!/usr/bin/env bash
# Runs the real workflow on a local n8n with the outside APIs replaced by test/mock-apis.js.
# Needs: n8n installed (N8N_BIN), node, curl, python3. Usage: test/run-n8n-local.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
N8N_BIN="${N8N_BIN:-n8n}"
WORK="$(mktemp -d)"
export N8N_USER_FOLDER="$WORK" N8N_PORT=5788 N8N_LISTEN_ADDRESS=127.0.0.1 N8N_DIAGNOSTICS_ENABLED=false N8N_RUNNERS_ENABLED=true \
  N8N_SECURE_COOKIE=false N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=false DB_SQLITE_POOL_SIZE=1 \
  N8N_BLOCK_ENV_ACCESS_IN_NODE=true WEBHOOK_URL=http://localhost:5788/
SECRET="local-test-secret-$(date +%s)"

node "$ROOT/test/mock-apis.js" & MOCK=$!
trap 'kill $MOCK $N8N 2>/dev/null || true' EXIT

python3 "$ROOT/scripts/build-workflow.py" --mock http://localhost:5799 >/dev/null
python3 - "$ROOT" "$WORK" "$SECRET" <<'PY'
import json, sys
root, work, secret = sys.argv[1:]
creds = [
  {"id": "hdr1", "name": "Opportunity Agent webhook key", "type": "httpHeaderAuth", "data": {"name": "X-Agent-Key", "value": secret}},
  {"id": "gem1", "name": "Gemini", "type": "googlePalmApi", "data": {"host": "http://localhost:5799", "apiKey": "test-key"}},
]
json.dump(creds, open(f"{work}/creds.json", "w"))
wf = json.load(open(f"{root}/n8n/mock.workflow.json"))
wf["id"] = "aoaLocalTest01"
for n in wf["nodes"]:
    if n["type"].endswith(".webhook"):
        n["credentials"] = {"httpHeaderAuth": {"id": "hdr1", "name": "Opportunity Agent webhook key"}}
    if n["parameters"].get("nodeCredentialType") == "googlePalmApi":
        n["credentials"] = {"googlePalmApi": {"id": "gem1", "name": "Gemini"}}
json.dump([wf], open(f"{work}/wf.json", "w"))
PY
"$N8N_BIN" import:credentials --input="$WORK/creds.json" >/dev/null 2>&1
"$N8N_BIN" import:workflow --input="$WORK/wf.json" >/dev/null 2>&1
"$N8N_BIN" publish:workflow --id=aoaLocalTest01 >/dev/null 2>&1 || true
"$N8N_BIN" start > "$WORK/n8n.log" 2>&1 & N8N=$!
for i in $(seq 1 90); do curl -sf http://localhost:5788/healthz >/dev/null && break; sleep 1; done
URL=http://localhost:5788/webhook/opportunity-agent
# wait until the published webhook is registered (not 404)
for i in $(seq 1 30); do c=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL" -H 'content-type: application/json' -d '{}'); [ "$c" != 404 ] && break; sleep 1; done
call() { curl -s -o "$WORK/out.json" -w '%{http_code}' -X POST "$URL" -H 'content-type: application/json' -H "X-Agent-Key: $1" -d "$2"; }
pass=0; fail=0
check() { # name, expected code, actual code, jq-ish python check
  local name="$1" want="$2" got="$3" expr="$4"
  if [ "$got" = "$want" ] && python3 -c "import json,sys; d=json.load(open('$WORK/out.json')); sys.exit(0 if ($expr) else 1)" 2>/dev/null; then
    echo "PASS  $name ($got)"; pass=$((pass+1))
  else
    echo "FAIL  $name (got $got)"; head -c 600 "$WORK/out.json"; echo; fail=$((fail+1))
  fi
}
check "normal request" 200 "$(call "$SECRET" '{"topic":"I want to build an AI invoice SaaS","context":"for Indian small businesses"}')" \
  "d['ok'] and d['report']['opportunityScore']==72 and len(d['sources'])==5 and d['research']['plannedBy']=='ai' and d['research']['status']['github']=='ok'"
check "dedupe (GitHub duplicate removed)" 200 "$(call "$SECRET" '{"topic":"AI invoice SaaS for freelancers"}')" \
  "sum(1 for s in d['sources'] if s['source']=='GitHub')==1 and d['sources'][0]['title']=='invoiceninja/invoiceninja'"
check "empty input" 400 "$(call "$SECRET" '{"topic":""}')" "d['error']=='invalid_input' and 'topic is required' in d['details']"
check "invalid input (only a link)" 400 "$(call "$SECRET" '{"topic":"https://example.com/x"}')" "d['error']=='invalid_input'"
check "too long input" 400 "$(call "$SECRET" "{\"topic\":\"$(python3 -c 'print("a"*400)')\"}")" "'at most 300' in d['message']"
check "all research APIs down" 200 "$(call "$SECRET" '{"topic":"FAILSOURCES ai invoice tool"}')" \
  "d['ok'] and d['research']['total']==0 and d['research']['status']['github']=='failed'"
check "primary AI model fails, fallback answers" 200 "$(call "$SECRET" '{"topic":"FAILPRIMARY ai invoice tool"}')" \
  "d['ok'] and d['model']=='gemini-3.5-flash-lite'"
check "primary AI returns bad JSON, fallback answers" 200 "$(call "$SECRET" '{"topic":"BADJSON ai invoice tool"}')" \
  "d['ok'] and d['model']=='gemini-3.5-flash-lite'"
check "both AI models fail" 502 "$(call "$SECRET" '{"topic":"FAILAI ai invoice tool"}')" "d['error']=='ai_failed' and len(d['details'])==2"
check "slow AI still answers" 200 "$(call "$SECRET" '{"topic":"SLOW ai invoice tool"}')" "d['ok']"
code=$(curl -s -o "$WORK/out.json" -w '%{http_code}' -X POST "$URL" -H 'content-type: application/json' -H 'X-Agent-Key: wrong' -d '{"topic":"AI invoice SaaS idea"}')
if [ "$code" = 403 ] || [ "$code" = 401 ]; then echo "PASS  wrong secret rejected ($code)"; pass=$((pass+1)); else echo "FAIL  wrong secret ($code)"; fail=$((fail+1)); fi
echo "--- $pass passed, $fail failed"
[ "$fail" = 0 ]
