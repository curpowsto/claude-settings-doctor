#!/usr/bin/env bash
# Extracts the sample UserPromptSubmit hook from the built guide and checks: blocks pasted secrets, adds branch context in a git repo, silent outside git.
set -e
cd "$(dirname "$0")"
T=$(mktemp -d)
sed -n '/prompt_guard.py  -/,/^sys.exit(0)/p' fix/userpromptsubmit-hook-add-context-block-prompt/index.html \
  | sed 's/<[^>]*>//g;s/&quot;/"/g;s/&lt;/</g;s/&gt;/>/g;s/&amp;/\&/g' > "$T/h.py"
KEY="sk-$(printf 'a%.0s' $(seq 1 30))"
out=$(printf '{"prompt":"use key %s please","cwd":"."}' "$KEY" | python "$T/h.py")
python -c "import json,sys;d=json.loads(sys.argv[1]);assert d['decision']=='block' and d['reason']" "$out" || { echo "FAIL: secret not blocked"; cat "$T/h.py"; exit 1; }
out2=$(printf '{"prompt":"fix the bug","cwd":"%s"}' "$(pwd -W 2>/dev/null || pwd)" | python "$T/h.py")
python -c "import json,sys;d=json.loads(sys.argv[1])['hookSpecificOutput'];assert d['hookEventName']=='UserPromptSubmit' and d['additionalContext'].startswith('Current git branch: ')" "$out2" || { echo "FAIL: no branch context: $out2"; exit 1; }
mkdir "$T/nogit"
out3=$(printf '{"prompt":"hello","cwd":"%s"}' "$(cd "$T/nogit" && (pwd -W 2>/dev/null || pwd))" | GIT_CEILING_DIRECTORIES="$T" python "$T/h.py")
[ -z "$out3" ] || { echo "FAIL: output outside git repo: $out3"; exit 1; }
rm -rf "$T"
echo "ok - guide UserPromptSubmit hook blocks secrets, adds branch context, silent outside git"
