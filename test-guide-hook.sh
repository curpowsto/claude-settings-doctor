#!/usr/bin/env bash
# Extracts the sample PreToolUse hook from the built guide and checks it blocks rm -rf and allows ls.
set -e
cd "$(dirname "$0")"
T=$(mktemp -d)
sed -n '/no_rm_rf.py$/,/sys.exit(0)/p' fix/pretooluse-hook-permissiondecision/index.html \
  | sed 's/&quot;/"/g;s/&lt;/</g;s/&gt;/>/g;s/&amp;/\&/g;s/<[^>]*>//g' > "$T/h.py"
out=$(echo '{"tool_input":{"command":"rm -rf /tmp/x"}}' | python "$T/h.py")
echo "$out" | grep -q '"permissionDecision": "deny"' || { echo "FAIL: rm -rf not denied"; exit 1; }
out2=$(echo '{"tool_input":{"command":"ls -la"}}' | python "$T/h.py")
[ -z "$out2" ] || { echo "FAIL: ls produced output"; exit 1; }
python -c "import json,sys;json.loads(sys.argv[1])" "$out"
rm -rf "$T"
echo "ok - guide sample hook denies rm -rf, allows ls, emits valid JSON"
