#!/usr/bin/env bash
# Extracts the sample Stop hook from the built guide and checks: blocks on failing tests, allows on pass, allows when stop_hook_active.
set -e
cd "$(dirname "$0")"
T=$(mktemp -d)
sed -n '/tests_must_pass.py  -/,/^sys.exit(0)/p' fix/stop-hook-infinite-loop/index.html \
  | sed 's/&quot;/"/g;s/&lt;/</g;s/&gt;/>/g;s/&amp;/\&/g;s/<[^>]*>//g' > "$T/h.py"
out=$(echo '{"stop_hook_active":false}' | STOP_TEST_CMD="exit 1" python "$T/h.py")
echo "$out" | grep -q '"decision": "block"' || { echo "FAIL: failing tests not blocked"; cat "$T/h.py"; exit 1; }
python -c "import json,sys;d=json.loads(sys.argv[1]);assert d['reason']" "$out"
out2=$(echo '{"stop_hook_active":false}' | STOP_TEST_CMD="exit 0" python "$T/h.py")
[ -z "$out2" ] || { echo "FAIL: passing tests produced output"; exit 1; }
out3=$(echo '{"stop_hook_active":true}' | STOP_TEST_CMD="exit 1" python "$T/h.py")
[ -z "$out3" ] || { echo "FAIL: stop_hook_active=true still blocked (loop)"; exit 1; }
rm -rf "$T"
echo "ok - guide Stop hook blocks failing tests once, allows pass, honours stop_hook_active"
