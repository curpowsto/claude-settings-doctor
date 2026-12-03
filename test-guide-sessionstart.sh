#!/usr/bin/env bash
# Extracts the sample SessionStart hook from the built guide and checks: context printed in a git repo, env vars appended on startup only, silent outside git.
set -e
cd "$(dirname "$0")"
T=$(mktemp -d)
sed -n '/session_context.sh  - SessionStart hook/,/^exit 0/p' fix/sessionstart-hook-load-context-env-vars/index.html \
  | sed 's/<[^>]*>//g;s/&quot;/"/g;s/&lt;/</g;s/&gt;/>/g;s/&amp;/\&/g' > "$T/h.sh"
REPO=$(git rev-parse --show-toplevel)
out=$(echo '{"session_id":"x","hook_event_name":"SessionStart","source":"startup"}' | CLAUDE_ENV_FILE="$T/env" CLAUDE_PROJECT_DIR="$REPO" bash "$T/h.sh")
echo "$out" | grep -q '^Session source: startup$' || { echo "FAIL: source: $out"; cat "$T/h.sh"; exit 1; }
echo "$out" | grep -q '^Current git branch: ' || { echo "FAIL: branch: $out"; exit 1; }
echo "$out" | grep -q '^Recent commits:' || { echo "FAIL: commits"; exit 1; }
grep -qx 'export NODE_ENV=development' "$T/env" || { echo "FAIL: env file"; exit 1; }
grep -qx 'export PATH="$PATH:./node_modules/.bin"' "$T/env" || { echo "FAIL: PATH line"; cat "$T/env"; exit 1; }
n=$(wc -l < "$T/env")
echo '{"source": "resume"}' | CLAUDE_ENV_FILE="$T/env" CLAUDE_PROJECT_DIR="$REPO" bash "$T/h.sh" | grep -q '^Session source: resume$' || { echo "FAIL: resume"; exit 1; }
[ "$(wc -l < "$T/env")" = "$n" ] || { echo "FAIL: env appended on resume"; exit 1; }
mkdir "$T/nogit"
out3=$(echo '{"source":"startup"}' | GIT_CEILING_DIRECTORIES="$T" CLAUDE_PROJECT_DIR="$T/nogit" bash "$T/h.sh")
[ -z "$out3" ] || { echo "FAIL: output outside git: $out3"; exit 1; }
# eval the env file like bash would
( . "$T/env"; [ "$NODE_ENV" = development ] ) || { echo "FAIL: env file not sourceable"; exit 1; }
rm -rf "$T"
echo "ok - guide SessionStart hook prints context, writes env on startup only, silent outside git"
