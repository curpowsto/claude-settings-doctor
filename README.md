# Claude Code Settings Doctor

**Live tool → https://curpowsto.github.io/claude-settings-doctor/**

Free, browser-only linter for Claude Code `settings.json` (nothing is uploaded). It finds:

- **Broken JSON** — UTF-8 BOM (PowerShell `Set-Content`/`Out-File`), trailing commas, comments, single quotes — with line numbers. An unparseable file silently drops every hook and deny rule in it.
- **Hooks that never fire** — misspelled/wrong-case events, events outside `hooks`, missing inner `hooks: [...]`, lowercase matchers (`bash`), bad regex, relative script paths, timeouts in ms, `disableAllHooks`.
- **Permission rules that do nothing** — `Write(path)` rules (path rules for file tools are written as `Edit(path)`), duplicates, rules in both allow and deny, invalid `defaultMode`, `Bash` allowed with no deny guard, risky Bash wildcards (`Bash(git * main)`, `Bash(ls*)`, `:*` mid-pattern, `Bash(command:...)`).
- **Secrets** in committed `env`.

Plus a **permission rule tester** (deny → ask → allow; Bash wildcards and compound commands like `a && b` handled as documented — [guide](https://curpowsto.github.io/claude-settings-doctor/fix/claude-code-bash-permission-wildcards/)), MCP rule checks (`mcp__server__*`, skipped allow globs, `mcpServers` in the wrong file), a **`.mcp.json` checker** (paste it in, auto-detected: `url` without `type`, unknown transport types, missing `command`, `${CLAUDE_PROJECT_DIR}` without default, hard-coded tokens — [MCP not loading guide](https://curpowsto.github.io/claude-settings-doctor/fix/claude-code-mcp-server-not-loading/)) and [troubleshooting guides](https://curpowsto.github.io/claude-settings-doctor/fix/).

## Free guardrails for unattended runs

Running Claude Code from cron / `claude -p` with nobody watching? Minimum safe setup:

1. Valid settings files (run the Doctor) — one JSON error silently drops every deny rule and hook in that file.
2. Explicit `allow` rules or `--allowedTools` instead of bypassing permissions — [guide](https://curpowsto.github.io/claude-settings-doctor/fix/headless-p-mode-permission-denied/).
3. A `PreToolUse` hook that blocks shell writes to `.claude/settings*` and `.claude/hooks/`, because `Edit()` deny rules don't cover `Bash` — [copy-paste hook](https://curpowsto.github.io/claude-settings-doctor/fix/deny-rules-shell-bypass/).
4. A loop with a lock file, a STOP file and a spend cap — [walkthrough](https://curpowsto.github.io/claude-settings-doctor/fix/run-claude-code-unattended/).
5. A `Stop` hook that can't loop forever (`stop_hook_active`) — [tested example](https://curpowsto.github.io/claude-settings-doctor/fix/stop-hook-infinite-loop/); on Windows, check [which shell runs your hooks](https://curpowsto.github.io/claude-settings-doctor/fix/hooks-windows-git-bash-powershell/).

More tested hook recipes (PreToolUse, PostToolUse, Stop, UserPromptSubmit): **[Claude Code hooks examples](https://curpowsto.github.io/claude-settings-doctor/fix/claude-code-hooks-examples/)**.

A packaged, tested version (hooks + heartbeat scripts + templates) is available as the **[Guardrail Kit ($9)](https://3831154629179.gumroad.com/l/kubetz)** — everything above stays free.

## CLI / CI usage

```bash
node -e 'const d=require("./lint.js");const r=d.lint(require("fs").readFileSync(".claude/settings.json","utf8"));r.issues.forEach(i=>console.log(i.level,i.code,i.message));process.exit(r.issues.some(i=>i.level==="error")?1:0)'
```

## Develop

- `node test.js` — tests
- `node build-pages.js && node check-links.js` — rebuild `fix/` guides, sitemap, robots.txt and verify links

Found a false positive or a missing check? Open an issue — corrections are very welcome.

Unofficial; not affiliated with Anthropic. MIT licensed.
