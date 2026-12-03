// Content for SEO fix pages. Keep claims conservative and verifiable against official docs.
"use strict";
const pre = (s) => `<pre><code>${s.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</code></pre>`;

module.exports = [
  {
    slug: "deny-rules-shell-bypass",
    title: "Claude Code deny rules don't stop shell writes — protect settings.json with a PreToolUse hook",
    h1: "Your Edit() deny rule doesn't stop `echo > .claude/settings.json`",
    desc: "Permission deny rules like Edit(.claude/settings.json) apply to the file-editing tools. A shell command can still overwrite the file. Close the gap with a small PreToolUse hook.",
    related: ["write-permission-rule-ignored", "permission-rule-precedence", "hooks-not-firing", "run-claude-code-unattended"],
    html: `<p>A rule such as <code>"deny": ["Edit(.claude/settings.json)"]</code> stops the <b>Edit/Write tools</b> from touching that file. It is a rule about a <em>tool</em>, not about the file system: if <code>Bash</code> (or <code>PowerShell</code>) is allowed, a command like <code>echo '{}' &gt; .claude/settings.json</code>, <code>sed -i</code>, <code>rm</code> or <code>git checkout -- .claude/</code> is a different tool call and is matched against <code>Bash(...)</code> rules instead.</p>
<p>Bash deny rules are prefix/glob patterns over the command string, so trying to list every way to write a file (<code>Bash(echo *)</code>, <code>Bash(sed *)</code>…) is endless and blocks harmless commands too. A <b>PreToolUse hook</b> can look at the whole command and decide.</p>
<h2>Minimal hook (Python)</h2>
${pre(`# .claude/hooks/protect.py  - exit code 2 blocks the call; stderr is shown to Claude
import json, re, sys
p = json.load(sys.stdin)
ti = p.get("tool_input") or {}
text = (ti.get("file_path") or ti.get("command") or "").replace("\\\\", "/")
if ".claude/settings" in text or ".claude/hooks" in text:
    tool = p.get("tool_name")
    writes = re.search(r"(>|\\b(rm|mv|cp|sed|tee|Set-Content|Out-File|Remove-Item)\\b)", text)
    if tool in ("Edit", "Write", "MultiEdit") or writes:
        print("Protected guardrail file - ask the human instead.", file=sys.stderr)
        sys.exit(2)
sys.exit(0)`)}
<h2>Register it</h2>
${pre(`{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit|Bash|PowerShell",
        "hooks": [
          { "type": "command", "command": "python \\"$CLAUDE_PROJECT_DIR/.claude/hooks/protect.py\\"", "timeout": 10 }
        ]
      }
    ]
  }
}`)}
<p>Keep the deny rules as well — two independent layers. Test it: ask Claude to run <code>echo x &gt;&gt; .claude/settings.json</code> and confirm the call is blocked, then check <code>/hooks</code> to see the hook registered.</p>
<h2>Limits</h2>
<p>Pattern matching is not a sandbox: an obfuscated command (variables, base64, a script that writes the file) can still get through. For hard guarantees, run the agent in a container or as an OS user without write permission on those files.</p>`,
    faq: [
      ["Does a Claude Code Edit() deny rule block Bash from writing the file?", "No. Edit(path) rules apply to the file-editing tools. A Bash or PowerShell command is a separate tool call matched against Bash(...) rules, so a shell redirect can still write the file unless a hook or OS permissions stop it."],
      ["How do I block a tool call with a PreToolUse hook?", "Exit with code 2 from the hook command. Claude Code blocks the tool call and shows the hook's stderr message to Claude."],
    ],
  },
  {
    slug: "run-claude-code-unattended",
    title: "Running Claude Code unattended (cron, Task Scheduler, claude -p): a safety checklist",
    h1: "Running Claude Code unattended — a safety checklist",
    desc: "Before you put claude -p on a cron job or a loop: turn limits, kill switches, budget caps, protected config and checkpoints.",
    related: ["deny-rules-shell-bypass", "hooks-not-firing", "permission-rule-precedence", "settings-json-bom"],
    html: `<p>Headless mode (<code>claude -p "prompt"</code>) makes it easy to run an agent from cron or a loop. These are the things that tend to go wrong when nobody is watching, and a cheap guard for each.</p>
<ol>
<li><b>Bound every run.</b> Pass <code>--max-turns</code> so one run can't loop forever, and back off (e.g. one hour) when the command exits non-zero — that's usually a rate limit or a network error.</li>
<li><b>Kill switch.</b> Have the runner check for a <code>STOP</code> file before each run. It's easier than finding and killing a scheduled task at 2 a.m.</li>
<li><b>Don't overlap.</b> If a run can take longer than the interval, use a lock (a <code>mkdir</code> lock directory is portable) so cron doesn't start a second agent on the same repo.</li>
<li><b>Prefer allow lists over skipping permissions.</b> In <code>-p</code> mode, tools not allowed are refused. Allow what the agent needs; if you do use <code>--dangerously-skip-permissions</code>, remember only deny rules and hooks still protect you.</li>
<li><b>Protect the guardrails themselves.</b> Deny <code>Edit(.claude/settings.json)</code> and <code>Edit(.claude/hooks/**)</code>, <em>and</em> add a PreToolUse hook for shell writes — see <a href="../deny-rules-shell-bypass/">why deny rules aren't enough</a>.</li>
<li><b>Hard money cap outside the model.</b> Keep spending in a ledger file and let a Stop hook compare it with a cap the agent cannot edit; on breach, write a <code>HALT</code> file the runner refuses to pass. Real payments should go through a human.</li>
<li><b>Persist memory, then commit.</b> Each run should end by writing a state file (what was done, what's next) and committing, so the next run resumes instead of restarting. Let the runner commit anything left over as a fallback.</li>
<li><b>Lint the config after every edit.</b> A BOM or trailing comma silently disables every hook and deny rule in the file — <a href="../settings-json-bom/">BOM</a>, <a href="../trailing-comma-comments/">commas</a>.</li>
</ol>`,
    faq: [
      ["How do I stop a Claude Code agent running from cron?", "Make the runner script check for a STOP (or HALT) file before each run and exit if it exists; then creating that file stops the loop without killing processes."],
      ["Is --dangerously-skip-permissions safe for cron jobs?", "It skips permission prompts and allow/ask rules; deny rules and hooks still apply. Prefer an explicit allow list in headless mode, and protect your settings and hooks with deny rules plus a PreToolUse hook."],
    ],
  },
  {
    slug: "hooks-not-firing",
    title: "Claude Code hooks not firing? 8-point checklist (settings.json)",
    h1: "Claude Code hooks not firing — an 8-point checklist",
    desc: "Why your Claude Code PreToolUse / PostToolUse / Stop hook never runs, and how to fix each cause in settings.json.",
    related: ["hooks-wrong-structure", "hook-matcher-case-sensitive", "settings-json-bom", "hook-relative-path", "hook-timeout-seconds"],
    html: `<p>A hook that silently never runs is almost always one of these. Work top to bottom — the first ones disable <em>everything</em>.</p>
<ol>
<li><b>The file doesn't parse.</b> A UTF-8 BOM, a trailing comma or a <code>// comment</code> makes the whole settings file invalid. See <a href="../settings-json-bom/">BOM</a> and <a href="../trailing-comma-comments/">trailing commas &amp; comments</a>.</li>
<li><b>Wrong nesting.</b> Events must live under a top-level <code>"hooks"</code> object, and each matcher group needs its own inner <code>"hooks": [ ... ]</code> array. See <a href="../hooks-wrong-structure/">correct structure</a>.</li>
<li><b>Misspelled event name.</b> Event names are case-sensitive: <code>PreToolUse</code>, not <code>PretoolUse</code> or <code>preToolUse</code>.</li>
<li><b>Matcher doesn't match.</b> Matchers are case-sensitive tool names / regexes: <code>Bash</code>, not <code>bash</code>. See <a href="../hook-matcher-case-sensitive/">matcher casing</a>.</li>
<li><b>Script path is relative.</b> Hooks don't necessarily run from the directory you expect. Use <code>"$CLAUDE_PROJECT_DIR"/.claude/hooks/x.sh</code>. See <a href="../hook-relative-path/">relative paths</a>.</li>
<li><b>Timeout in milliseconds.</b> <code>timeout</code> is in seconds; <code>30000</code> means over 8 hours, not 30 s. See <a href="../hook-timeout-seconds/">timeouts</a>.</li>
<li><b>Hooks were edited mid-session.</b> Claude Code snapshots hook configuration at startup; review the change in the <code>/hooks</code> menu or restart the session.</li>
<li><b>Overridden or disabled.</b> <code>"disableAllHooks": true</code> in any settings layer, or a managed policy, turns hooks off. See <a href="../settings-file-precedence/">which settings file wins</a>.</li>
</ol>
<h2>Debug it</h2>
<p>Run <code>claude --debug</code> to see hook matching and execution, and make your script log to a file (<code>echo "fired" &gt;&gt; /tmp/hook.log</code>) to prove whether it is invoked at all.</p>`,
    faq: [
      ["Why is my Claude Code hook not running?", "Most often the settings file fails to parse (BOM, trailing comma, comment), the event is not nested under the top-level hooks key with an inner hooks array, or the matcher has the wrong case (bash instead of Bash)."],
      ["Do I need to restart Claude Code after editing hooks?", "Claude Code snapshots hooks at startup. Review changes in the /hooks menu or start a new session for edits to take effect."],
    ],
  },
  {
    slug: "settings-json-bom",
    title: "Claude Code settings.json BOM from PowerShell — fix 'Unexpected token'",
    h1: "settings.json starts with a BOM (PowerShell Set-Content / Out-File)",
    desc: "Windows PowerShell 5.1 writes a UTF-8 byte order mark that can break Claude Code settings.json. How to detect and remove it.",
    related: ["trailing-comma-comments", "hooks-not-firing", "write-permission-rule-ignored"],
    html: `<p>Windows PowerShell 5.1's <code>Set-Content -Encoding utf8</code>, <code>Out-File</code> and <code>&gt;</code> write a <b>UTF-8 BOM</b> (bytes <code>EF BB BF</code>) at the start of the file. It's invisible in most editors, but strict JSON parsers reject it — and when a settings file is rejected, <b>every hook and permission rule in it is gone</b>, including your deny rules.</p>
<h2>Detect</h2>
${pre(`# PowerShell
[System.IO.File]::ReadAllBytes(".claude\\settings.json")[0..2]   # 239 187 191 = BOM
# Git Bash / macOS / Linux
head -c 3 .claude/settings.json | od -An -tx1                     # ef bb bf = BOM`)}
<h2>Fix</h2>
${pre(`# PowerShell 5.1 — rewrite without BOM
$p = Resolve-Path .claude\\settings.json
$t = [System.IO.File]::ReadAllText($p)
[System.IO.File]::WriteAllText($p, $t.TrimStart([char]0xFEFF), (New-Object System.Text.UTF8Encoding $false))`)}
<p>In VS Code: click the encoding in the status bar → <i>Save with Encoding</i> → <i>UTF-8</i> (not "UTF-8 with BOM"). PowerShell 7+ defaults to BOM-less UTF-8.</p>
<h2>Prevent</h2>
<p>If a script or agent edits your settings, write files with <code>[System.IO.File]::WriteAllText</code> and a BOM-less encoder, and lint the result before trusting it. Also watch for <code>-replace</code> rewrites that accidentally duplicate rules.</p>`,
    faq: [["Does a BOM break Claude Code settings.json?", "A UTF-8 BOM makes the file invalid for strict JSON parsers. Remove it by re-saving as UTF-8 without BOM, e.g. [System.IO.File]::WriteAllText with New-Object System.Text.UTF8Encoding $false."]],
  },
  {
    slug: "write-permission-rule-ignored",
    title: "Claude Code Write(path) permission rule not working? Use Edit(path)",
    h1: "Write(path) deny rule doesn't protect the file — use Edit(path)",
    desc: "In Claude Code, path-based permission rules for file-writing tools are expressed with Edit(...). A Write(path) rule is accepted but matches nothing.",
    related: ["permission-rule-precedence", "settings-file-precedence", "settings-json-bom"],
    html: `<p>A very common guardrail looks like this:</p>
${pre(`"deny": [
  "Write(.env)",
  "Write(.claude/settings.json)"
]`)}
<p>It looks right, but per the official permissions docs, <b>"Edit rules apply to all built-in tools that edit files"</b>, and a path rule written for other file tools is accepted but doesn't match an edit. In practice that means the rules above <b>block nothing</b> — Claude can still create or overwrite those files with the Write tool.</p>
<h2>Fix</h2>
${pre(`"deny": [
  "Edit(.env)",
  "Edit(.claude/settings.json)",
  "Edit(.claude/hooks/**)"
]`)}
<p>One <code>Edit(path)</code> rule covers edits <em>and</em> full-file writes. Keep a bare <code>Write</code> (no parentheses) if you want to block the tool entirely.</p>
<h2>Path patterns</h2>
<ul>
<li><code>Edit(docs/**)</code> / <code>Edit(./.env)</code> — relative to the current directory.</li>
<li><code>Edit(~/.ssh/**)</code> — relative to your home directory.</li>
<li><code>Edit(//etc/hosts)</code> — absolute path (note the double slash). A single leading <code>/</code> is <em>not</em> filesystem-absolute.</li>
<li><code>Edit(/src/**)</code> — relative to the settings source: the project root for project settings, <code>~/.claude</code> for user settings. So <code>Read(/Users/me/.ssh/**)</code> protects <code>&lt;project&gt;/Users/me/.ssh</code>, not your real SSH keys.</li>
<li>Windows: use forward slashes and the drive letter after <code>//</code>, e.g. <code>Read(//c/**/.env)</code>. <code>C:\…</code> paths with backslashes are not gitignore-style patterns.</li>
</ul>
<p>Also protect critical files with a <code>PreToolUse</code> hook that exits with code 2 — defence in depth if a rule is ever mistyped. The Settings Doctor flags every <code>Write(path)</code> / <code>MultiEdit(path)</code> rule automatically.</p>`,
    faq: [["Why doesn't my Write() deny rule work in Claude Code?", "Claude Code applies path-based rules for file-editing tools through Edit(...). Replace Write(path) with Edit(path); it covers both edits and full-file writes."]],
  },
  {
    slug: "trailing-comma-comments",
    title: "Claude Code settings.json: trailing comma & comments break parsing",
    h1: "Trailing commas and comments in settings.json",
    desc: "settings.json is strict JSON: no trailing commas, no // or /* */ comments, no single quotes. How to find and fix them.",
    related: ["settings-json-bom", "hooks-not-firing"],
    html: `<p>Claude Code's <code>settings.json</code> is plain JSON, not JSONC or JSON5. These all make the file invalid:</p>
${pre(`{
  // my rules              <- comment: not allowed
  "permissions": {
    "allow": ['Read'],      <- single quotes: not allowed
    "deny": ["Bash(rm -rf*)",]   <- trailing comma: not allowed
  },
}`)}
<p>Valid version:</p>
${pre(`{
  "permissions": {
    "allow": ["Read"],
    "deny": ["Bash(rm -rf*)"]
  }
}`)}
<p>If you want notes, keep them in a README next to the file, or in a key Claude Code doesn't read. Paste the file into the <a href="../../">Settings Doctor</a> to get the exact line and column of each problem.</p>`,
  },
  {
    slug: "hooks-wrong-structure",
    title: "Claude Code hooks settings.json structure — correct nesting example",
    h1: "Correct hooks structure in settings.json (with copy-paste example)",
    desc: "The exact nesting Claude Code expects for hooks: hooks → event → matcher group → hooks array → command. Common wrong shapes and fixes.",
    related: ["hooks-not-firing", "hook-matcher-case-sensitive", "hook-timeout-seconds"],
    html: `<p>Three levels, all required:</p>
${pre(`{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "\\"$CLAUDE_PROJECT_DIR\\"/.claude/hooks/guard.sh", "timeout": 30 }
        ]
      }
    ],
    "Stop": [
      { "hooks": [ { "type": "command", "command": "python \\"$CLAUDE_PROJECT_DIR\\"/.claude/hooks/budget.py" } ] }
    ]
  }
}`)}
<h2>Wrong shapes we see most</h2>
<ul>
<li><b>Event at the root</b>: <code>{ "PreToolUse": [...] }</code> without the outer <code>"hooks"</code> key — ignored.</li>
<li><b>Missing inner array</b>: <code>{ "matcher": "Bash", "type": "command", "command": "..." }</code> — the command must be inside <code>"hooks": [ ... ]</code>.</li>
<li><b>Object instead of array</b>: <code>"PreToolUse": { ... }</code> — each event takes an array of matcher groups.</li>
</ul>
<p><code>matcher</code> applies to tool events such as <code>PreToolUse</code> and <code>PostToolUse</code>; events like <code>Stop</code> or <code>UserPromptSubmit</code> don't need one.</p>`,
  },
  {
    slug: "hook-matcher-case-sensitive",
    title: "Claude Code hook matcher not matching — matchers are case-sensitive",
    h1: "Hook matcher not matching: \"bash\" vs \"Bash\"",
    desc: "Claude Code hook matchers are case-sensitive tool names or regexes. Use Bash, Edit|Write, mcp__server__.* — not bash or edit.",
    related: ["hooks-wrong-structure", "hooks-not-firing"],
    html: `<p>The <code>matcher</code> is compared against the tool name, case-sensitively. <code>"bash"</code> never matches the <code>Bash</code> tool.</p>
${pre(`"matcher": "Bash"                 // one tool
"matcher": "Edit|Write"           // regex alternation
"matcher": "mcp__github__.*"      // all tools from one MCP server
"matcher": "*"                    // everything (or omit / "")`)}
<p>Built-in tool names are PascalCase: <code>Bash</code>, <code>Read</code>, <code>Edit</code>, <code>Write</code>, <code>Glob</code>, <code>Grep</code>, <code>WebFetch</code>, <code>WebSearch</code>. MCP tools are named <code>mcp__&lt;server&gt;__&lt;tool&gt;</code>. Also make sure the regex compiles — an unbalanced <code>(</code> or <code>[</code> matches nothing.</p>`,
  },
  {
    slug: "hook-timeout-seconds",
    title: "Claude Code hook timeout is in seconds, not milliseconds",
    h1: "Hook \"timeout\" is in seconds, not milliseconds",
    desc: "A Claude Code hook timeout of 30000 means 30000 seconds. Use 30 for thirty seconds.",
    related: ["hooks-wrong-structure", "hooks-not-firing"],
    html: `<p>Many people coming from JavaScript write <code>"timeout": 30000</code> expecting 30 seconds. Claude Code hook timeouts are in <b>seconds</b>, so that's over eight hours — a hung hook will block the session effectively forever.</p>
${pre(`{ "type": "command", "command": "...", "timeout": 30 }`)}
<p>Keep hooks fast: they run on every matching event. For slow work, have the hook enqueue a job and return immediately.</p>`,
  },
  {
    slug: "hook-relative-path",
    title: "Claude Code hook script not found — use $CLAUDE_PROJECT_DIR",
    h1: "Hook script \"not found\": use $CLAUDE_PROJECT_DIR instead of relative paths",
    desc: "Relative hook command paths like ./hooks/guard.sh break when the working directory changes. Anchor them with $CLAUDE_PROJECT_DIR.",
    related: ["hooks-not-firing", "hooks-wrong-structure"],
    html: `<p><code>"command": "./.claude/hooks/guard.sh"</code> works only if the hook happens to run from the project root. After Claude <code>cd</code>s into a subdirectory, or in a monorepo, it fails — and a failing non-blocking hook is easy to miss.</p>
${pre(`"command": "\\"$CLAUDE_PROJECT_DIR\\"/.claude/hooks/guard.sh"`)}
<p>Quote the variable (paths with spaces — e.g. <code>E:\\My Projects</code> — are common on Windows). On Windows, also call the interpreter explicitly: <code>python "$CLAUDE_PROJECT_DIR/.claude/hooks/guard.py"</code> or <code>powershell -NoProfile -File ...</code>.</p>`,
  },
  {
    slug: "permission-rule-precedence",
    title: "Claude Code permissions: deny vs ask vs allow — which rule wins?",
    h1: "Which permission rule wins? deny → ask → allow",
    desc: "How Claude Code resolves allow, ask and deny rules, with Bash prefix examples and a free in-browser rule tester.",
    related: ["write-permission-rule-ignored", "settings-file-precedence", "claude-code-bash-permission-wildcards"],
    html: `<p>Claude Code evaluates <b>deny first, then ask, then allow</b>. The first list with a matching rule decides; if nothing matches, the current permission mode decides (usually: prompt you).</p>
${pre(`"permissions": {
  "allow": ["Bash(npm run test:*)", "Bash(git status)", "Read"],
  "ask":   ["Bash(git push:*)"],
  "deny":  ["Bash(git push --force:*)", "Edit(.env)", "Read(./secrets/**)"]
}`)}
<ul>
<li><code>git push --force origin main</code> → <b>deny</b> (deny is checked before ask).</li>
<li><code>git push origin main</code> → <b>ask</b>.</li>
<li><code>npm run test -- --watch</code> → <b>allow</b>. But <code>npm run test:unit</code> is <b>not</b> matched: <code>:*</code> means “space, then anything”, exactly like <code>Bash(npm run test *)</code> — see <a href="../claude-code-bash-permission-wildcards/">Bash wildcards</a>.</li>
</ul>
<p>Specificity doesn’t matter: a broad deny such as <code>Bash(aws *)</code> also blocks <code>aws s3 ls</code> even if <code>Bash(aws s3 ls)</code> is allowed — an allow rule can’t carve an exception out of a deny. Putting the same rule in two lists is a common mistake — the stricter list silently wins. Try any tool call against your own rules in the <a href="../../">rule tester</a>.</p>`,
  },
  {
    slug: "settings-file-precedence",
    title: "Claude Code settings.json locations & precedence (user, project, local)",
    h1: "Which settings.json wins? Locations and precedence",
    desc: "Claude Code reads managed, user, project and local settings files. Where each lives and which one overrides the others.",
    related: ["permission-rule-precedence", "hooks-not-firing"],
    html: `<p>From highest to lowest precedence:</p>
<ol>
<li><b>Managed / enterprise policy settings</b> — can't be overridden.</li>
<li><b>Command-line arguments</b> for the current session.</li>
<li><b><code>.claude/settings.local.json</code></b> — per-project, personal, should be git-ignored.</li>
<li><b><code>.claude/settings.json</code></b> — per-project, shared with the team via git.</li>
<li><b><code>~/.claude/settings.json</code></b> — your user defaults for every project.</li>
</ol>
<p>Permission rules from the layers are combined, and a deny anywhere still beats an allow. Scalar values (like <code>model</code>) come from the highest layer that sets them. So if a setting "does nothing", check whether a higher layer overrides it — and whether any one of the files fails to parse.</p>
<p>Run <code>/status</code> or <code>/permissions</code> inside Claude Code to see what's in effect.</p>`,
  },
  {
    slug: "headless-p-mode-permission-denied",
    title: "Claude Code -p (headless) mode: tool calls denied? Pre-approve with --allowedTools",
    h1: "Tool calls get denied in `claude -p` — how to pre-approve them",
    desc: "In non-interactive claude -p runs nobody can click Approve, so a call that needs permission is denied. Fix it with --allowedTools, settings allow rules or --permission-mode.",
    related: ["permission-rule-precedence", "run-claude-code-unattended", "settings-file-precedence", "deny-rules-shell-bypass"],
    html: `<p>In a <code>claude -p</code> (print / headless) run there is no human to answer the permission prompt. Per the official headless docs, in Manual mode <b>a call that needs approval is denied</b> unless something approves it (an allow rule, a <code>PermissionRequest</code> hook, or <code>--permission-prompt-tool</code>). It is not reported as a crash — Claude just tells you it couldn't run the command, which is why scripts and cron jobs "do nothing".</p>
<h2>Fix 1: pre-approve exactly the tools the job needs</h2>
${pre(`claude -p "Run the test suite and fix any failures" --allowedTools "Bash,Read,Edit"

# narrower: only specific git commands
claude -p "Create a commit for the staged changes" \\
  --allowedTools "Bash(git diff *),Bash(git status *),Bash(git commit *)"`)}
<p><code>--allowedTools</code> takes a comma-separated list using normal permission-rule syntax.</p>
<h2>Fix 2: put the rules in settings so every run gets them</h2>
${pre(`// .claude/settings.json
{
  "permissions": {
    "allow": ["Read", "Edit", "Bash(npm run test *)", "Bash(git status *)"],
    "deny":  ["Bash(git push *)", "Read(./.env)"]
  }
}`)}
<p>Deny still wins over allow, so you can allow broadly and carve out the dangerous parts. If the file has a JSON error (BOM, trailing comma) <b>all</b> of these rules are silently dropped — paste it into the <a href="../../">Settings Doctor</a> first.</p>
<h2>Fix 3: choose a permission mode</h2>
${pre(`claude -p "Apply the lint fixes" --permission-mode acceptEdits

# unattended: deny anything that would prompt, and tell Claude nobody can approve
claude -p "Update dependency pins and run tests" --permission-mode auto --permission-prompts none`)}
<p><code>acceptEdits</code> auto-approves file edits; <code>dontAsk</code> denies every call that would otherwise prompt. Prefer explicit allow rules over bypassing permissions entirely, especially for jobs that run with no one watching.</p>
<h2>See what was denied</h2>
<p>With <code>--output-format stream-json</code>, denials appear as <code>permission_denied</code> messages and in <code>permission_denials</code> on the final result — log them, then add the missing allow rule.</p>`,
    faq: [
      ["Why does Claude Code do nothing in -p mode?", "In a non-interactive claude -p run there is nobody to approve a permission prompt, so tool calls that need approval are denied. Pre-approve them with --allowedTools, allow rules in settings.json, or a permission mode."],
      ["What is the syntax of --allowedTools?", "A comma-separated list of tools or permission rules, for example --allowedTools \"Bash(git diff *),Read,Edit\"."],
    ],
  },
  {
    slug: "posttooluse-format-on-save",
    title: "Claude Code hook: auto-format files after every edit (PostToolUse + Prettier)",
    h1: "Auto-format every file Claude edits with a PostToolUse hook",
    desc: "Working PostToolUse hook config that runs Prettier (or any formatter) on the file Claude just edited, plus the common reasons it doesn't fire on Windows.",
    related: ["claude-code-hooks-examples", "hooks-not-firing", "hooks-wrong-structure", "hook-matcher-case-sensitive", "hook-relative-path"],
    html: `<p>Hooks get the tool call as JSON on <b>stdin</b>. For <code>Edit</code> and <code>Write</code> the edited path is <code>tool_input.file_path</code>, so a <code>PostToolUse</code> hook can format exactly that file. This is the pattern from the official hooks guide:</p>
${pre(`{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "f=$(jq -r '.tool_input.file_path') && npx prettier --write --ignore-unknown \\"$f\\""
          }
        ]
      }
    ]
  }
}`)}
<h2>Why it doesn't run</h2>
<ul>
<li><b>Matcher case:</b> <code>edit|write</code> matches nothing — tool names are case-sensitive.</li>
<li><b>Structure:</b> the event must sit inside <code>"hooks"</code>, and each matcher group needs its own inner <code>"hooks": [...]</code> array.</li>
<li><b><code>jq</code> not installed</b> (common on Windows). Use a script instead (below).</li>
<li><b>Shell:</b> on Windows command hooks run through Git Bash, or PowerShell if Git Bash isn't installed — <code>$(...)</code> only works in a POSIX shell.</li>
</ul>
<h2>No-jq version (Node, cross-platform)</h2>
${pre(`// .claude/hooks/format.js
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const f = (JSON.parse(s).tool_input || {}).file_path;
  if (!f || !/\\.(js|ts|tsx|json|css|md)$/.test(f)) return;
  require("child_process").spawnSync("npx", ["prettier", "--write", f], { stdio: "inherit", shell: true });
});`)}
${pre(`"command": "node \\"$CLAUDE_PROJECT_DIR/.claude/hooks/format.js\\""`)}
<p>Use <code>$CLAUDE_PROJECT_DIR</code> rather than a relative path — hooks don't necessarily run from the project root. A <code>PostToolUse</code> hook can't undo the edit (the tool already ran); its stderr is shown to Claude, so print formatter errors there.</p>`,
    faq: [
      ["How do I run Prettier after Claude Code edits a file?", "Add a PostToolUse hook with matcher \"Edit|Write\" whose command reads tool_input.file_path from the JSON on stdin and runs prettier --write on it."],
      ["Can a PostToolUse hook block the edit?", "No. PostToolUse runs after the tool has already succeeded; the hook can report problems back to Claude via stderr but cannot undo the call."],
    ],
  },
  {
    slug: "settings-local-json-vs-settings-json",
    title: "settings.local.json vs settings.json in Claude Code — what goes where",
    h1: "`settings.local.json` vs `settings.json`: which one should you edit?",
    desc: "Claude Code's .claude/settings.local.json is personal and git-ignored; .claude/settings.json is shared. How they merge, which wins, and where 'don't ask again' rules are saved.",
    related: ["settings-file-precedence", "permission-rule-precedence", "headless-p-mode-permission-denied"],
    html: `<table>
<tr><th align="left">File</th><th align="left">Scope</th><th align="left">In git?</th></tr>
<tr><td><code>~/.claude/settings.json</code></td><td>you, every project</td><td>no</td></tr>
<tr><td><code>.claude/settings.json</code></td><td>everyone on this repo</td><td>yes — commit it</td></tr>
<tr><td><code>.claude/settings.local.json</code></td><td>you, this repo</td><td>no</td></tr>
</table>
<p><b>Rule of thumb:</b> team guardrails (deny rules, formatting hooks) → <code>settings.json</code>. Personal conveniences (extra allow rules, your own env vars, experiments) → <code>settings.local.json</code>.</p>
<h2>How they combine</h2>
<ul>
<li><b>Single values</b> (e.g. <code>model</code>): the higher level wins — local over project over user (managed policy and <code>--settings</code> sit above all of them).</li>
<li><b>Lists</b> like <code>permissions.allow</code> / <code>deny</code> are <b>merged</b> across files, not replaced. Hook entries merge too. So a hook in your user file and one in the project file both run.</li>
<li>Deny beats allow wherever it's defined — a local <code>allow</code> does not override a project <code>deny</code>, and doesn't outrank a project <code>ask</code>.</li>
</ul>
<h2>Where do "Yes, and don't ask again" rules go?</h2>
<p>In the CLI, answering <b>"Yes, and don't ask again"</b> writes an <code>allow</code> rule into <code>.claude/settings.local.json</code>. That's why the file grows over time — review it occasionally and move rules the whole team needs into <code>settings.json</code>.</p>
<h2>Is it really git-ignored?</h2>
<p>When Claude Code creates the file itself, it keeps it out of git (via your global git excludes). If you create <code>settings.local.json</code> by hand, add it to <code>.gitignore</code> yourself — otherwise personal rules and any <code>env</code> secrets get committed.</p>
<p>Both files must be valid JSON; a single trailing comma or BOM makes Claude Code ignore that file. Check each one in the <a href="../../">Settings Doctor</a>.</p>`,
    faq: [
      ["What is .claude/settings.local.json?", "A per-project, personal Claude Code settings file that is not shared via git. It overrides .claude/settings.json for single values, and its permission lists are merged with the other settings files."],
      ["Where does Claude Code save 'don't ask again' permissions?", "In the CLI, choosing 'Yes, and don't ask again' saves an allow rule to .claude/settings.local.json."],
    ],
  },
  {
    slug: "pretooluse-hook-permissiondecision",
    title: "Claude Code PreToolUse hook: block or allow with permissionDecision (JSON output)",
    h1: "PreToolUse hook not blocking? Use `permissionDecision`, not `decision`",
    desc: "How a Claude Code PreToolUse hook denies, asks or allows a tool call: hookSpecificOutput.permissionDecision, exit code 2 vs 1, stderr reasons, and why extra stdout breaks the JSON.",
    related: ["claude-code-hooks-examples", "deny-rules-shell-bypass", "hooks-not-firing", "hook-matcher-case-sensitive"],
    html: `<p>A <code>PreToolUse</code> hook can stop a tool call in two ways: <b>exit code 2</b> (stderr becomes the reason), or <b>exit 0 with a JSON object</b> on stdout. The current JSON shape is:</p>
${pre(`{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "rm -rf is not allowed in this repo"
  }
}`)}
<ul>
<li><code>permissionDecision</code>: <code>"allow"</code>, <code>"deny"</code>, <code>"ask"</code> (or <code>"defer"</code>, only in <code>-p</code> mode).</li>
<li>The reason is shown to <b>Claude</b> for <code>deny</code> and to <b>you</b> in the prompt for <code>ask</code>.</li>
<li>If several hooks disagree: <code>deny</code> &gt; <code>defer</code> &gt; <code>ask</code> &gt; <code>allow</code>.</li>
<li>A hook's <code>allow</code> does <b>not</b> override your <code>deny</code>/<code>ask</code> permission rules — those are still evaluated.</li>
</ul>
<h2>Common reasons it "doesn't block"</h2>
<ul>
<li><b>Old format:</b> top-level <code>"decision": "block"</code> / <code>"reason"</code> is deprecated for PreToolUse (<code>approve</code>/<code>block</code> map to <code>allow</code>/<code>deny</code>). Move to <code>hookSpecificOutput.permissionDecision</code>.</li>
<li><b>Exit 1 instead of 2:</b> exit codes other than 0 and 2 are non-blocking errors — you'll see a <code>PreToolUse:&lt;tool&gt; hook failed</code> notice and the tool still runs. (Exception: on Windows without Git Bash, any other non-zero code counts as a failure that can block.)</li>
<li><b><code>continue: false</code></b> does not deny a PreToolUse call — use <code>permissionDecision: "deny"</code>.</li>
<li><b>Dirty stdout:</b> stdout is parsed as JSON only if it contains <i>one JSON object and nothing else but whitespace</i>. A line echoed by your shell profile, or a debug <code>print()</code>, turns it into plain text. Log to stderr instead.</li>
<li><b>Wrong matcher / structure:</b> the hook never ran at all — see the related guides below.</li>
</ul>
<h2>Minimal Python hook (blocks <code>rm -rf</code>)</h2>
${pre(`# .claude/hooks/no_rm_rf.py
import json, re, sys
data = json.load(sys.stdin)
cmd = (data.get("tool_input") or {}).get("command", "")
if re.search(r"\\brm\\s+-[a-zA-Z]*r[a-zA-Z]*f|\\brm\\s+-[a-zA-Z]*f[a-zA-Z]*r", cmd):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": "Blocked by no_rm_rf.py: recursive force delete"}}))
sys.exit(0)`)}
${pre(`"PreToolUse": [
  { "matcher": "Bash",
    "hooks": [ { "type": "command",
      "command": "python \\"$CLAUDE_PROJECT_DIR/.claude/hooks/no_rm_rf.py\\"" } ] }
]`)}
<p>Exit 2 also blocks, and with exit 2 the call stays blocked even if your JSON says <code>"allow"</code>. Pattern matching on shell strings is easy to bypass, so treat this as a seatbelt, not a sandbox. Paste your settings into the <a href="../../">Settings Doctor</a> to check the hook structure.</p>`,
    faq: [
      ["How does a Claude Code PreToolUse hook block a tool call?", "Either exit with code 2 (stderr becomes the reason shown to Claude) or exit 0 and print a JSON object with hookSpecificOutput.permissionDecision set to \"deny\" plus a permissionDecisionReason."],
      ["Why does my PreToolUse hook with exit 1 not block?", "Exit codes other than 0 and 2 are non-blocking errors: Claude Code shows a 'hook failed' notice and the tool call still proceeds. Use exit 2 or permissionDecision \"deny\"."],
      ["Is \"decision\": \"block\" still supported in PreToolUse?", "It is deprecated for PreToolUse. Use hookSpecificOutput.permissionDecision (\"allow\", \"deny\", \"ask\") and permissionDecisionReason instead."],
    ],
  },
  {
    slug: "stop-hook-infinite-loop",
    title: "Claude Code Stop hook keeps Claude running forever? Check stop_hook_active",
    h1: "Stop hook loop: Claude never finishes because your hook keeps blocking",
    desc: "A Claude Code Stop hook that blocks (exit 2 or decision: block) sends Claude back to work. If the condition never resolves, it loops. Use stop_hook_active, an attempt counter, and a tested 'tests must pass' example.",
    related: ["claude-code-hooks-examples", "pretooluse-hook-permissiondecision", "hooks-not-firing", "run-claude-code-unattended", "hook-timeout-seconds"],
    html: `<p>A <code>Stop</code> hook runs when Claude is about to end its turn. If it <b>blocks</b> — exit code 2 (stderr is the reason) or exit 0 with <code>{"decision": "block", "reason": "..."}</code> — Claude does not stop; it receives the reason and keeps working. That is great for "don't finish until the tests pass", and a trap when the condition can never become true (flaky test, missing tool, a check Claude can't fix).</p>
<h2>The guard: <code>stop_hook_active</code></h2>
<p>The hook input includes <code>stop_hook_active</code>. It is <code>true</code> when Claude is <i>already continuing because a Stop hook blocked</i>. The official advice is to check it (or inspect the transcript) so you don't block on a condition that will never resolve. Simplest rule: if it's <code>true</code>, let Claude stop.</p>
${pre(`# .claude/hooks/tests_must_pass.py  - Stop hook: block once if tests fail
import json, os, subprocess, sys
data = json.load(sys.stdin)
if data.get("stop_hook_active"):
    sys.exit(0)  # we already sent Claude back once - let it stop now
cmd = os.environ.get("STOP_TEST_CMD", "npm test --silent")
r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
if r.returncode != 0:
    tail = (r.stdout + r.stderr)[-1500:]
    print(json.dumps({"decision": "block",
                      "reason": "Tests are failing (" + cmd + "). Fix them before finishing:\\n" + tail}))
sys.exit(0)`)}
${pre(`{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command",
          "command": "python \\"$CLAUDE_PROJECT_DIR/.claude/hooks/tests_must_pass.py\\"",
          "timeout": 300 } ] }
    ]
  }
}`)}
<h2>Want more than one retry?</h2>
<p>Checking <code>stop_hook_active</code> gives Claude exactly one extra attempt. For N attempts, keep a small counter file keyed by the <code>session_id</code> from the hook input, and allow the stop once it reaches N. Recent Claude Code versions also cap consecutive Stop-hook continuations on their own (see the hooks reference), but don't rely on that as your only brake — each loop burns tokens.</p>
<h2>Other gotchas</h2>
<ul>
<li><b>No matcher:</b> <code>Stop</code> does not support matchers; a <code>matcher</code> field there is silently ignored. (<code>SubagentStop</code> matches on agent type.)</li>
<li><b>Exit 1 doesn't block:</b> only exit 2 or <code>"decision": "block"</code> keeps Claude working.</li>
<li><b>Timeout:</b> the default command-hook timeout may be too short for a full test suite — set <code>timeout</code> (in seconds).</li>
<li><b>Dirty stdout:</b> JSON is only parsed if stdout is a single JSON object; log debugging output to stderr.</li>
<li><b>Interrupts:</b> Stop hooks don't run when you interrupt Claude yourself.</li>
</ul>
<p>Paste your settings into the <a href="../../">Settings Doctor</a> to check the hook structure and catch a misplaced <code>matcher</code>.</p>`,
    faq: [
      ["Why does my Claude Code Stop hook cause an infinite loop?", "A Stop hook that blocks (exit 2 or decision: block) sends Claude back to work. If the blocking condition never resolves, it keeps blocking. Check the stop_hook_active input field and allow the stop when it is true, or count attempts per session_id."],
      ["What is stop_hook_active in Claude Code?", "A boolean in the Stop/SubagentStop hook input. It is true when Claude is already continuing because a Stop hook blocked it earlier."],
      ["Do Stop hooks support matchers?", "No. Stop has no matcher support and a matcher field on it is silently ignored; SubagentStop matches on agent type."],
    ],
  },
  {
    slug: "hooks-windows-git-bash-powershell",
    title: "Claude Code hooks not working on Windows: Git Bash vs PowerShell, the shell field, paths",
    h1: "Claude Code hook works on Mac/Linux but fails on Windows",
    desc: "On Windows, Claude Code runs hook commands in Git Bash, or in PowerShell when Git Bash isn't installed. Fix bash-only hooks with the shell field, CLAUDE_CODE_GIT_BASH_PATH, quoting and path tips.",
    related: ["hooks-not-firing", "hook-relative-path", "settings-json-bom", "pretooluse-hook-permissiondecision"],
    html: `<p>A hook's <code>command</code> string is handed to a shell: <code>sh -c</code> on macOS/Linux, <b>Git Bash on Windows</b>, or <b>PowerShell when Git Bash isn't installed</b>. Most hook examples online are written for bash, so on a Windows machine without Git for Windows they run in PowerShell and fail (or silently do nothing).</p>
<h2>Fix 1: install Git for Windows (or point Claude Code at it)</h2>
<p>With Git Bash present, bash-style hooks run as written. If it's installed somewhere Claude Code doesn't find, set the <code>CLAUDE_CODE_GIT_BASH_PATH</code> environment variable to your <code>bash.exe</code>.</p>
<h2>Fix 2: say which shell you mean</h2>
<p>Each command hook accepts a <code>shell</code> field: <code>"bash"</code> or <code>"powershell"</code>. Default is <code>"bash"</code> (or <code>"powershell"</code> on Windows without Git Bash). Writing a PowerShell hook? Say so explicitly:</p>
${pre(`{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash",
        "hooks": [ { "type": "command", "shell": "powershell",
          "command": "& \\"$env:CLAUDE_PROJECT_DIR\\\\.claude\\\\hooks\\\\check.ps1\\"" } ] }
    ]
  }
}`)}
<h2>Fix 3: make the hook shell-agnostic</h2>
<p>The most portable option is a script in a real language, invoked the same way everywhere: <code>"command": "python \\"$CLAUDE_PROJECT_DIR/.claude/hooks/check.py\\""</code> (bash form) or <code>node</code>. Keep the logic in the script, not in a one-line shell pipeline with <code>jq</code>, <code>grep</code> or <code>sed</code> that may not exist on Windows.</p>
<h2>Windows-specific gotchas</h2>
<ul>
<li><b>Backslash paths:</b> paths in the hook input (e.g. <code>tool_input.file_path</code>) arrive with backslashes on Windows, even when the hook runs under Git Bash. Normalise them (<code>.replace("\\\\", "/")</code>) before matching patterns like <code>.claude/settings</code>.</li>
<li><b><code>python3</code> vs <code>python</code>:</b> on Windows, <code>python3</code> may be missing or resolve to the Microsoft Store stub. Use the command that actually runs in your shell — test it in a terminal first.</li>
<li><b>JSON escaping:</b> every backslash and inner double quote in <code>command</code> must be escaped in settings.json (<code>\\\\</code>, <code>\\"</code>); one mistake makes the whole file invalid and Claude Code ignores it.</li>
<li><b>BOM:</b> files saved by older PowerShell (<code>Set-Content</code>, <code>Out-File</code> in Windows PowerShell 5.1) can start with a UTF-8 BOM — see the BOM guide below.</li>
<li><b>Exit codes:</b> exit 2 blocks everywhere. On Windows <i>without</i> Git Bash, other non-zero exit codes can also count as a failure that blocks — so a crashing PowerShell hook may block every tool call.</li>
</ul>
<p>Paste your settings into the <a href="../../">Settings Doctor</a> to catch escaping errors, BOMs and wrong hook structure before Claude Code silently ignores the file.</p>`,
    faq: [
      ["Which shell runs Claude Code hooks on Windows?", "Git Bash when it is installed; otherwise PowerShell. You can choose per hook with the shell field (\"bash\" or \"powershell\"), and set CLAUDE_CODE_GIT_BASH_PATH if Git Bash is installed somewhere Claude Code does not find it."],
      ["Why do file paths in my Claude Code hook input have backslashes?", "On Windows the paths arrive with backslash separators even when the hook runs under Git Bash. Normalise them before pattern matching."],
    ],
  },
  {
    slug: "userpromptsubmit-hook-add-context-block-prompt",
    title: "Claude Code UserPromptSubmit hook: add context or block a prompt (tested example)",
    h1: "UserPromptSubmit hook: inject context into every prompt, or block one",
    desc: "How a Claude Code UserPromptSubmit hook adds context (plain stdout or additionalContext) or blocks a prompt (exit 2 or decision: block). Includes a tested Python hook that stops pasted API keys and adds the git branch.",
    related: ["claude-code-hooks-examples", "stop-hook-infinite-loop", "pretooluse-hook-permissiondecision", "hooks-not-firing", "hooks-windows-git-bash-powershell"],
    html: `<p><code>UserPromptSubmit</code> runs when you submit a prompt, <b>before Claude sees it</b>. The hook gets JSON on stdin with the prompt text in the <code>prompt</code> field (plus <code>session_id</code>, <code>cwd</code>, <code>hook_event_name</code> and the other common fields). It can do two useful things: <b>add context</b> for Claude, or <b>block</b> the prompt.</p>
<h2>Add context</h2>
<ul>
<li><b>Plain stdout, exit 0:</b> whatever the hook prints is added as context Claude can see. Simplest option.</li>
<li><b>JSON, exit 0:</b> print a single JSON object: <code>{"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": "..."}}</code>. Use this when you also want other JSON fields; any debug output must then go to stderr.</li>
</ul>
<p>Write context as plain facts ("Current git branch: main"), not as commands to the model. Keep it short: large outputs get truncated.</p>
<h2>Block the prompt</h2>
<ul>
<li><b>Exit 2:</b> the prompt is blocked; your stderr is the message shown to the user.</li>
<li><b>JSON, exit 0:</b> <code>{"decision": "block", "reason": "..."}</code> at the top level (not inside <code>hookSpecificOutput</code>). The <code>reason</code> is shown to the user — it is not added to Claude's context.</li>
<li><b>Exit 1 (or any other code)</b> is a non-blocking error: the prompt goes through.</li>
</ul>
<h2>Tested example: stop pasted secrets, add the branch</h2>
${pre(`# .claude/hooks/prompt_guard.py  - UserPromptSubmit hook
import json, re, subprocess, sys
data = json.load(sys.stdin)
prompt = data.get("prompt", "")
SECRET = re.compile(r"(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16})")
if SECRET.search(prompt):
    print(json.dumps({"decision": "block",
                      "reason": "Prompt blocked: it looks like it contains an API key or token. Remove it and use an env var instead."}))
    sys.exit(0)
try:
    branch = subprocess.run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=data.get("cwd") or None,
                            capture_output=True, text=True, timeout=5).stdout.strip()
except Exception:
    branch = ""
if branch:
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit",
                                             "additionalContext": "Current git branch: " + branch}}))
sys.exit(0)`)}
${pre(`{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [ { "type": "command",
          "command": "python \\"$CLAUDE_PROJECT_DIR/.claude/hooks/prompt_guard.py\\"",
          "timeout": 10 } ] }
    ]
  }
}`)}
<p>Caveat: blocking stops the prompt from reaching Claude, but the official docs note a blocked prompt can still end up in the local transcript/history — it is a guard against <i>sending</i> secrets, not a way to keep them off disk.</p>
<h2>Gotchas</h2>
<ul>
<li><b>No matcher:</b> <code>UserPromptSubmit</code> fires on every prompt; a <code>matcher</code> field on it is silently ignored. Filter inside the script.</li>
<li><b>Keep it fast:</b> the hook runs before every single prompt. If it times out, it is cancelled and its output (including <code>additionalContext</code>) is discarded. Set an explicit <code>timeout</code> (seconds).</li>
<li><b>One JSON object only:</b> JSON output is only parsed when stdout is exactly one JSON object. A stray <code>print()</code> turns it into plain-text context instead.</li>
<li><b>Windows:</b> the command runs in Git Bash (or PowerShell without it) — see the Windows guide.</li>
</ul>
<p>Paste your settings into the <a href="../../">Settings Doctor</a> to check the hook structure and catch a misplaced <code>matcher</code>.</p>`,
    faq: [
      ["How do I add context to every prompt in Claude Code?", "Use a UserPromptSubmit hook. On exit 0, plain stdout is added as context, or print {\"hookSpecificOutput\": {\"hookEventName\": \"UserPromptSubmit\", \"additionalContext\": \"...\"}}."],
      ["How do I block a prompt with a Claude Code hook?", "In a UserPromptSubmit hook, exit with code 2 (stderr is shown to the user) or print {\"decision\": \"block\", \"reason\": \"...\"} and exit 0. The reason is shown to the user, not added to Claude's context."],
      ["Does UserPromptSubmit support a matcher?", "No. It fires on every prompt and a matcher field is silently ignored; filter on the prompt field inside your script."],
    ],
  },
  {
    slug: "sessionstart-hook-load-context-env-vars",
    title: "Claude Code SessionStart hook: load context and set env vars (tested example)",
    h1: "SessionStart hook: load project context and persist env vars with CLAUDE_ENV_FILE",
    desc: "How a Claude Code SessionStart hook adds context at session start (plain stdout or additionalContext), which matchers exist (startup, resume, clear, compact, fork), how CLAUDE_ENV_FILE persists env vars, and why exit 2 can't block. Tested bash example.",
    related: ["claude-code-hooks-examples", "userpromptsubmit-hook-add-context-block-prompt", "hooks-not-firing", "hooks-windows-git-bash-powershell", "hook-relative-path"],
    html: `<p><code>SessionStart</code> runs when Claude Code starts a new session or resumes one. It is the right place to load <b>project context</b> (current branch, open TODOs, recent commits) and to <b>set environment variables</b> for the shell commands Claude runs later. It is <i>context only</i>: it cannot block anything.</p>
<h2>Matchers: when it fires</h2>
<table>
<tr><th>Matcher</th><th>Fires on</th></tr>
<tr><td><code>startup</code></td><td>a new session</td></tr>
<tr><td><code>resume</code></td><td><code>--resume</code>, <code>--continue</code> or <code>/resume</code></td></tr>
<tr><td><code>clear</code></td><td><code>/clear</code></td></tr>
<tr><td><code>compact</code></td><td>auto or manual compaction</td></tr>
<tr><td><code>fork</code></td><td>a session forked from an existing one</td></tr>
</table>
<p>The same value arrives on stdin as <code>source</code>. Re-adding context after <code>compact</code> is the classic use: compaction can drop details you loaded at startup. Matchers are case-sensitive (<code>Startup</code> matches nothing).</p>
<h2>Adding context</h2>
<ul>
<li><b>Plain stdout, exit 0:</b> Claude Code adds a SessionStart hook's plain-text stdout to Claude's context. Simplest option.</li>
<li><b>JSON, exit 0:</b> <code>{"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": "..."}}</code> — use it when you also want fields like <code>sessionTitle</code>.</li>
<li>Output is capped at <b>10,000 characters</b>; keep it to facts Claude actually needs.</li>
</ul>
<h2>Persisting env vars: CLAUDE_ENV_FILE</h2>
<p>A hook runs in its own process, so <code>export FOO=bar</code> inside the script does nothing for later Bash tool calls. Instead, SessionStart hooks get a <code>CLAUDE_ENV_FILE</code> path: append <code>export</code> lines to it (use <code>&gt;&gt;</code>, not <code>&gt;</code>, so you don't wipe variables written by other hooks).</p>
<h2>Tested example: branch + TODO count + env vars</h2>
${pre(`#!/usr/bin/env bash
# .claude/hooks/session_context.sh  - SessionStart hook
input=$(cat)
source=$(printf '%s' "$input" | grep -o '"source" *: *"[a-z]*"' | grep -o '[a-z]*"$' | tr -d '"')
if [ -n "$CLAUDE_ENV_FILE" ] && [ "$source" = "startup" ]; then
  echo 'export NODE_ENV=development' >> "$CLAUDE_ENV_FILE"
  echo 'export PATH="$PATH:./node_modules/.bin"' >> "$CLAUDE_ENV_FILE"
fi
cd "$CLAUDE_PROJECT_DIR" 2>/dev/null || exit 0
branch=$(git rev-parse --abbrev-ref HEAD 2>/dev/null) || exit 0
echo "Session source: $source"
echo "Current git branch: $branch"
echo "Uncommitted files: $(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
echo "Recent commits:"
git log --oneline -n 3 2>/dev/null
exit 0`)}
${pre(`{
  "hooks": {
    "SessionStart": [
      { "matcher": "startup|resume|compact",
        "hooks": [ { "type": "command",
          "command": "bash \\"$CLAUDE_PROJECT_DIR/.claude/hooks/session_context.sh\\"",
          "timeout": 15 } ] }
    ]
  }
}`)}
<p>It writes env vars only on <code>startup</code> (so they are not appended again on every resume), prints plain-text context, and prints nothing outside a git repo. No <code>jq</code> needed.</p>
<h2>Gotchas</h2>
<ul>
<li><b>Exit 2 does not block.</b> For SessionStart the session proceeds and stderr is only shown to you. Don't use it as a guard.</li>
<li><b>Only <code>command</code> and <code>mcp_tool</code> hooks</b> are supported. At launch (including <code>--continue</code>/<code>--resume</code>) MCP servers are not ready yet, so <code>mcp_tool</code> hooks are skipped — use a <code>command</code> hook for anything needed at startup.</li>
<li><b>It delays your first prompt:</b> Claude Code waits for synchronous SessionStart hooks before sending it. Keep the hook fast and set a <code>timeout</code> (seconds; the default for command hooks is 600).</li>
<li><b><code>model</code> can be missing</b> from the input (e.g. after <code>/clear</code>) — check before reading it.</li>
<li><b>Windows / PowerShell:</b> PowerShell commands only read a restricted subset of <code>CLAUDE_ENV_FILE</code>; a line like <code>export PATH="$PATH:..."</code> makes them receive <i>none</i> of the variables (bash commands still get all). See the <a href="../hooks-windows-git-bash-powershell/">Windows hooks guide</a>.</li>
<li><b>Don't confuse it with SessionEnd:</b> SessionEnd runs at exit, can't block either, and has a very short shared time budget (1.5 s by default).</li>
</ul>
<p>Paste your settings into the <a href="../../">Settings Doctor</a> to check the hook nesting, matcher case and script paths.</p>`,
    faq: [
      ["How do I add context when a Claude Code session starts?", "Use a SessionStart hook. On exit 0 its plain-text stdout is added to Claude's context, or print {\"hookSpecificOutput\": {\"hookEventName\": \"SessionStart\", \"additionalContext\": \"...\"}}. Output is capped at 10,000 characters."],
      ["How do I set environment variables from a Claude Code hook?", "In a SessionStart hook, append export lines to the file in $CLAUDE_ENV_FILE (echo 'export FOO=bar' >> \"$CLAUDE_ENV_FILE\"). Exporting inside the hook script itself does not affect later commands."],
      ["Can a SessionStart hook block a session?", "No. SessionStart has no decision control; if it exits with code 2 the session still proceeds and stderr is only shown to the user."],
      ["What matchers does SessionStart support?", "startup, resume, clear, compact and fork. The same value is passed on stdin as the source field."],
    ],
  },
  {
    slug: "claude-code-bash-permission-wildcards",
    title: "Claude Code Bash permission wildcards: Bash(npm run *), :*, compound commands (tested)",
    h1: "Claude Code Bash permission rules: how * actually matches",
    desc: "Why Bash(npm run test:*) doesn't allow npm run test:unit, why Bash(ls*) also allows lsof, why Bash(git * main) allows too much, and how && / | commands are checked. Examples from the docs, checked by tests.",
    related: ["permission-rule-precedence", "deny-rules-shell-bypass", "headless-p-mode-permission-denied", "write-permission-rule-ignored"],
    html: `<p>Claude Code matches a <code>Bash(...)</code> rule against the <b>command text</b>. A <code>*</code> matches any text (spaces included) and can go anywhere. A rule with no <code>*</code> matches only that exact command. Most surprises come from <b>where the space goes</b> and from <b>where you put the <code>*</code></b>.</p>
<h2>Quick reference</h2>
<table>
<tr><th>Rule</th><th>Matches</th><th>Does not match</th></tr>
<tr><td><code>Bash(npm run build)</code></td><td><code>npm run build</code></td><td><code>npm run build --watch</code></td></tr>
<tr><td><code>Bash(npm run *)</code></td><td><code>npm run build</code>, <code>npm run test --watch</code>, <code>npm run</code></td><td><code>npm install</code></td></tr>
<tr><td><code>Bash(ls *)</code> = <code>Bash(ls:*)</code></td><td><code>ls</code>, <code>ls -la</code></td><td><code>lsof</code></td></tr>
<tr><td><code>Bash(ls*)</code></td><td><code>ls -la</code>, <code>lsof</code></td><td></td></tr>
<tr><td><code>Bash(npm run test:*)</code></td><td><code>npm run test</code>, <code>npm run test -- --watch</code></td><td><code>npm run test:unit</code></td></tr>
<tr><td><code>Bash(git log * main)</code></td><td><code>git log -5 main</code></td><td><code>git log main</code></td></tr>
<tr><td><code>Bash(* --version)</code></td><td><code>node --version</code></td><td><code>node -v</code></td></tr>
</table>
<h2>1. The space before <code>*</code> is part of the rule</h2>
<p><code>Bash(ls *)</code> requires a space after <code>ls</code>, so it allows <code>ls -la</code> but not <code>lsof</code>. <code>Bash(ls*)</code> has no space and allows any command that <em>starts with</em> <code>ls</code>. A trailing <code> *</code> that is the rule's only wildcard also matches the bare command, so <code>Bash(git log *)</code> covers plain <code>git log</code>.</p>
<h2>2. <code>:*</code> is just another way to write <code> *</code></h2>
<p><code>Bash(npm run test:*)</code> means exactly <code>Bash(npm run test *)</code>. That's why it does <b>not</b> allow <code>npm run test:unit</code>: there's no space after <code>test</code>. To allow every <code>test:*</code> script, write <code>Bash(npm run test:unit)</code> per script, or <code>Bash(npm run *)</code>. Also, <code>:*</code> only works at the very <b>end</b>. In <code>Bash(git:* push)</code> the colon is a literal character and the rule matches no git command.</p>
<h2>3. Put the <code>*</code> after the subcommand</h2>
<p>Everything before the first <code>*</code> is what limits the rule. <code>Bash(git log *)</code> allows only <code>git log</code>. <code>Bash(git * main)</code> looks narrow, but it allows <code>git push origin main</code>, <code>git merge main</code> and even <code>git -c core.fsmonitor=&lt;script&gt; diff main</code>. Claude Code warns at startup about allow rules like this.</p>
<h2>4. Compound commands are split</h2>
<p>Claude Code understands <code>&amp;&amp;</code>, <code>||</code>, <code>;</code>, <code>|</code>, <code>|&amp;</code>, <code>&amp;</code> and newlines:</p>
<ul>
<li><b>allow</b> applies only if <em>every</em> subcommand is allowed (by a rule or because it's a built-in read-only command like <code>ls</code>, <code>cat</code>, <code>grep</code>). <code>Bash(npm *)</code> does <b>not</b> approve <code>npm test &amp;&amp; curl … | sh</code>.</li>
<li><b>deny</b> and <b>ask</b> apply if <em>any</em> subcommand matches, including inside <code>$( )</code>, subshells and loops. <code>Bash(git clean *)</code> in <code>ask</code> still prompts for <code>cd /tmp &amp;&amp; git clean -f</code>.</li>
<li>A dangling operator (<code>npm test &amp;&amp;</code>) makes the command unparseable, so allow rules don't approve it.</li>
</ul>
${pre(`{
  "permissions": {
    "allow": ["Bash(npm run *)", "Bash(git status)", "Bash(git log *)", "Bash(git diff *)"],
    "ask":   ["Bash(git push *)"],
    "deny":  ["Bash(rm -rf *)", "Bash(git push --force *)"]
  }
}`)}
<p>Against these rules, <code>git status &amp;&amp; npm run lint</code> → allow, <code>npm run build; rm -rf dist</code> → deny, <code>git push --force origin main</code> → deny (deny is checked before ask).</p>
<h2>5. What a Bash rule can't stop</h2>
<p>A rule matches the text Claude writes, not the program. <code>Bash(rm *)</code> in <code>deny</code> doesn't stop <code>/bin/rm -rf build/</code> or <code>bash -c 'rm -rf build/'</code>. <code>Bash(git push *)</code> doesn't stop <code>git -C . push</code>. Patterns that try to limit <em>arguments</em> (e.g. <code>Bash(curl http://github.com/ *)</code>) are fragile too. Treat deny rules as a speed bump, and add a <a href="../pretooluse-hook-permissiondecision/">PreToolUse hook</a> or a sandbox/container for anything that matters. See also <a href="../deny-rules-shell-bypass/">why Edit() deny rules don't stop shell writes</a>.</p>
<p>Check your rules: the <a href="../../">Settings Doctor</a> flags <code>Bash(git * main)</code>-style allow rules, <code>Bash(ls*)</code> without a space, mid-pattern <code>:*</code> and ignored <code>Bash(command:…)</code> rules. Its rule tester splits <code>&amp;&amp;</code> / <code>|</code> commands the same way (it doesn't model the built-in read-only list or wrapper stripping like <code>timeout</code>).</p>`,
    faq: [
      ["Why doesn't Bash(npm run test:*) allow npm run test:unit?", "Because :* is equivalent to a space followed by *. Bash(npm run test:*) is the same rule as Bash(npm run test *), which requires a space after test. Allow the script by its exact name or use Bash(npm run *)."],
      ["What is the difference between Bash(ls *) and Bash(ls*)?", "The space is part of the rule. Bash(ls *) matches ls and ls -la but not lsof; Bash(ls*) matches any command starting with ls, including lsof."],
      ["Does a Claude Code allow rule cover commands joined with &&?", "Only if every subcommand is allowed. Claude Code splits on &&, ||, ;, |, |&, & and newlines; deny and ask rules apply if any one subcommand matches."],
      ["Is Bash(*) the same as Bash?", "Yes. Both match every Bash command, and as a deny rule both remove the Bash tool from Claude's context."],
    ],
  },
  {
    slug: "claude-code-mcp-server-not-loading",
    title: "Claude Code MCP server not showing up? .mcp.json, approval & permission fixes",
    h1: "Claude Code MCP server not loading: 8 causes and fixes",
    desc: "Why an MCP server is missing from /mcp or claude mcp list: mcpServers in the wrong file, url without type, pending .mcp.json approval, untrusted folder, -- and --env order, slow npx start, and mcp__ permission rules that are silently skipped.",
    related: ["settings-file-precedence", "permission-rule-precedence", "settings-local-json-vs-settings-json", "headless-p-mode-permission-denied"],
    html: `<p>Start with <code>claude mcp list</code> (or <code>/mcp</code> inside a session). Each server shows a status such as <code>✔ Connected</code>, <code>! Needs authentication</code>, <code>✘ Failed to connect</code>, <code>⏸ Pending approval</code> or <code>✘ Rejected</code>. If your server isn't listed at all, it's a <b>config location</b> problem (causes 1–3). If it's listed but not usable, see causes 4–8.</p>
<h2>1. <code>mcpServers</code> is in <code>settings.json</code></h2>
<p>The docs describe two places for MCP servers: <code>.mcp.json</code> at the project root (project scope, meant to be committed) and <code>~/.claude.json</code>, which is where <code>claude mcp add</code> stores <b>local</b> (default: only you, this project) and <b>user</b> (you, every project) servers. An <code>mcpServers</code> block in <code>.claude/settings.json</code> isn't a documented location. Settings files only hold the <em>approval</em> keys (cause 4).</p>
${pre(`// .mcp.json  (project root, next to .git — not inside .claude/)
{
  "mcpServers": {
    "notion": { "type": "http", "url": "https://mcp.notion.com/mcp" },
    "memory": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-memory"] }
  }
}`)}
<h2>2. A remote server has <code>url</code> but no <code>type</code></h2>
<p>Claude Code reads an entry with no <code>type</code> as a <b>stdio</b> server, so <code>{"url": "https://…"}</code> alone fails. Add <code>"type": "http"</code> (or <code>"sse"</code> / <code>"ws"</code>; <code>"streamable-http"</code> is an alias for <code>http</code>).</p>
<h2>3. The <code>claude mcp add</code> arguments are in the wrong order</h2>
<p>Everything before <code>--</code> is for Claude; everything after it is the command that starts the server:</p>
${pre(`claude mcp add --transport stdio --env AIRTABLE_API_KEY=YOUR_KEY airtable -- npx -y airtable-mcp-server
claude mcp add --transport http notion https://mcp.notion.com/mcp
claude mcp add --scope project --transport http notion https://mcp.notion.com/mcp`)}
<p><code>--env</code> takes several <code>KEY=value</code> pairs, so if the server name comes right after it, the CLI reads the name as another pair and rejects it. Put another option between them or put <code>--env</code> later. Without <code>--scope</code> the server is <b>local</b>: it won't appear in other projects or for teammates.</p>
<h2>4. The <code>.mcp.json</code> server is waiting for approval (or was rejected)</h2>
<p>For security, Claude Code asks before using project-scoped servers from <code>.mcp.json</code> in interactive sessions. Until you answer, the status is <code>⏸ Pending approval (run claude to approve)</code>. If you once said no, run <code>claude mcp reset-project-choices</code> to be asked again. To approve without the prompt, use these settings keys:</p>
<table>
<tr><th>Key</th><th>Effect</th></tr>
<tr><td><code>enableAllProjectMcpServers: true</code></td><td>approve every server in the project's <code>.mcp.json</code></td></tr>
<tr><td><code>enabledMcpjsonServers: ["github"]</code></td><td>approve only these names</td></tr>
<tr><td><code>disabledMcpjsonServers: ["memory"]</code></td><td>reject these. An entry in <b>any</b> settings file wins (<code>✘ Rejected</code>)</td></tr>
</table>
<p><b>Gotcha:</b> a cloned repo can't approve its own servers. <code>enableAllProjectMcpServers</code> or <code>enabledMcpjsonServers</code> committed to the project's <code>.claude/settings.json</code> is <b>ignored until you trust the folder</b>. Approvals still apply from your user <code>~/.claude/settings.json</code>, managed settings, and <code>--settings</code>. That's usually why <code>claude -p</code> in CI or a fresh clone doesn't see the servers. Also note: <code>enabledMcpServers</code>/<code>disabledMcpServers</code> in <code>~/.claude.json</code> are different keys, unrelated to the <code>…Mcpjson…</code> ones.</p>
<h2>5. The server starts too slowly (<code>npx</code>)</h2>
<p>If a stdio server takes over 3 seconds to start, the docs suggest changing its <code>command</code> from <code>npx</code> to the installed program, then selecting <b>Reconnect</b> in <code>/mcp</code>. You can also raise the startup timeout: <code>MCP_TIMEOUT=10000 claude</code> sets a 10-second timeout.</p>
<h2>6. <code>${"$"}{CLAUDE_PROJECT_DIR}</code> without a default</h2>
<p>In the <code>command</code> or <code>args</code> of a project, local or user server, <code>${"$"}{CLAUDE_PROJECT_DIR}</code> needs a default, e.g. <code>${"$"}{CLAUDE_PROJECT_DIR:-.}</code>. If a variable you reference isn't set, the entry keeps the literal <code>${"$"}{VAR}</code> text; <code>claude mcp list</code> shows a warning.</p>
<h2>7. Your MCP permission rule is silently skipped</h2>
<p>The server is connected but Claude keeps asking (or a deny rule doesn't block). MCP tools are named <code>mcp__&lt;server&gt;__&lt;tool&gt;</code>:</p>
<table>
<tr><th>Rule</th><th>Effect</th></tr>
<tr><td><code>mcp__puppeteer</code></td><td>any tool from the <code>puppeteer</code> server</td></tr>
<tr><td><code>mcp__puppeteer__*</code></td><td>every tool from that server</td></tr>
<tr><td><code>mcp__github__get_*</code></td><td>only its <code>get_</code> tools</td></tr>
<tr><td><code>mcp__*</code> in <code>deny</code></td><td>denies every MCP tool</td></tr>
<tr><td><code>mcp__*</code>, <code>*</code>, <code>mcp__git*__get_issue</code> in <code>allow</code></td><td><b>skipped</b>: allow globs need a literal <code>mcp__&lt;server&gt;__</code> prefix</td></tr>
<tr><td><code>mcp__github__create_issue(*)</code></td><td><b>skipped</b>: any <code>mcp__</code> rule with parentheses is ignored</td></tr>
<tr><td><code>mcp__reports</code> / <code>mcp__reports__v2</code> in <code>allow</code>, server named <code>reports__v2</code></td><td><b>no match</b>: allow reads them as server <code>reports</code>. Use <code>mcp__reports__v2__*</code>. (As deny/ask they do cover that server.)</td></tr>
</table>
${pre(`{
  "permissions": {
    "allow": ["mcp__github__get_*", "mcp__memory__*"],
    "ask":   ["mcp__github__create_*"],
    "deny":  ["mcp__github__delete_*"]
  },
  "enabledMcpjsonServers": ["github", "memory"]
}`)}
<h2>8. Tool output is cut off</h2>
<p>The default maximum MCP tool output is 25,000 tokens. Set <code>MAX_MCP_OUTPUT_TOKENS</code> in your shell before starting Claude Code, e.g. <code>export MAX_MCP_OUTPUT_TOKENS=50000</code>.</p>
<p>Check your files: paste your <code>.mcp.json</code> into the <a href="../../">Settings Doctor</a> (detected automatically) to catch causes 2 and 6, unknown <code>type</code> values, stdio entries without <code>command</code> and hard-coded tokens. For settings.json it flags <code>mcpServers</code> in the wrong file, <code>mcp__</code> rules with parentheses, allow globs that are skipped, and malformed <code>enabledMcpjsonServers</code>. Its rule tester handles <code>mcp__server__*</code> globs. Source: <a href="https://code.claude.com/docs/en/mcp" rel="nofollow">MCP docs</a>.</p>`,
    faq: [
      ["Where do I put mcpServers for Claude Code?", "In .mcp.json at the project root for project-scoped servers, or add them with claude mcp add (local scope by default, or --scope user), which stores them in ~/.claude.json. settings.json only holds approval keys such as enabledMcpjsonServers."],
      ["Why does my .mcp.json server say Pending approval?", "Claude Code asks before using project-scoped servers from .mcp.json. Approve it when prompted, or set enableAllProjectMcpServers / enabledMcpjsonServers in your user settings. The same keys committed in the project's .claude/settings.json are ignored until the folder is trusted. Run claude mcp reset-project-choices to reset earlier choices."],
      ["Why doesn't allow: [\"mcp__*\"] auto-approve MCP tools?", "Allow rules accept tool-name globs only after a literal mcp__<server>__ prefix. An unanchored allow glob such as *, B* or mcp__* is skipped. Use mcp__<server>__* per server. mcp__* does work as a deny rule."],
      ["How do I allow all tools from one MCP server?", "Add mcp__<server>__* (for example mcp__puppeteer__*) to permissions.allow. Do not add parentheses: any mcp__ rule with parentheses is skipped."],
    ],
  },
  {
    slug: "claude-code-hooks-examples",
    title: "Claude Code hooks examples: 4 tested recipes (PreToolUse, PostToolUse, Stop, UserPromptSubmit)",
    h1: "Claude Code hooks examples: 4 tested, copy-paste recipes",
    desc: "Working Claude Code hook examples with tests: block rm -rf (PreToolUse), auto-format on edit (PostToolUse), don't stop until tests pass (Stop), block pasted secrets (UserPromptSubmit). Which events can block and how.",
    related: ["pretooluse-hook-permissiondecision", "posttooluse-format-on-save", "stop-hook-infinite-loop", "userpromptsubmit-hook-add-context-block-prompt", "sessionstart-hook-load-context-env-vars", "hooks-not-firing", "hooks-windows-git-bash-powershell"],
    html: `<p>Each recipe below has its own guide with the full script, the <code>settings.json</code> snippet and the gotchas. The scripts for the PreToolUse, Stop and UserPromptSubmit recipes are extracted from the published pages and run by a test script in the <a href="https://github.com/curpowsto/claude-settings-doctor">public repo</a> on every update.</p>
<h2>The recipes</h2>
<ul class="rel">
<li><a href="../pretooluse-hook-permissiondecision/"><b>PreToolUse</b>: deny <code>rm -rf</code> before it runs</a> — prints <code>permissionDecision: "deny"</code> with a reason; harmless commands pass through.</li>
<li><a href="../posttooluse-format-on-save/"><b>PostToolUse</b>: run Prettier on every file Claude edits</a> — reads <code>tool_input.file_path</code>; includes a no-<code>jq</code> Node version for Windows.</li>
<li><a href="../stop-hook-infinite-loop/"><b>Stop</b>: don't finish until tests pass</a> — blocks once, then respects <code>stop_hook_active</code> so it can't loop forever.</li>
<li><a href="../userpromptsubmit-hook-add-context-block-prompt/"><b>UserPromptSubmit</b>: block pasted API keys, add the git branch</a> — <code>decision: "block"</code> plus <code>additionalContext</code>.</li>
<li><a href="../sessionstart-hook-load-context-env-vars/"><b>SessionStart</b>: load branch/commit context, set env vars</a> — plain stdout as context, <code>CLAUDE_ENV_FILE</code> for env vars (context only, can't block).</li>
</ul>
<h2>Which event can stop what?</h2>
<table>
<tr><th>Event</th><th>When</th><th>Blocking effect</th></tr>
<tr><td><code>PreToolUse</code></td><td>before a tool call</td><td>exit 2, or <code>permissionDecision: "deny"</code> &rarr; the tool call doesn't run</td></tr>
<tr><td><code>PostToolUse</code></td><td>after a tool succeeded</td><td>can't undo the call; feedback goes back to Claude</td></tr>
<tr><td><code>Stop</code></td><td>Claude is about to end its turn</td><td>exit 2, or <code>decision: "block"</code> &rarr; Claude keeps working</td></tr>
<tr><td><code>UserPromptSubmit</code></td><td>you submit a prompt</td><td>exit 2, or <code>decision: "block"</code> &rarr; prompt never reaches Claude</td></tr>
<tr><td><code>SessionStart</code></td><td>session starts/resumes</td><td>none &mdash; context only; exit 2 just shows stderr</td></tr>
</table>
<p>Exit code 1 (or any code other than 0 and 2) is a <b>non-blocking</b> error for these events — a common reason a "guard" hook silently lets everything through.</p>
<h2>Three mistakes that break every recipe</h2>
<ul>
<li><b>Wrong nesting:</b> each matcher group needs its own inner <code>"hooks": [ ... ]</code> array — see <a href="../hooks-wrong-structure/">hooks structure</a>.</li>
<li><b>Relative script paths:</b> use <code>"$CLAUDE_PROJECT_DIR/.claude/hooks/..."</code> — see <a href="../hook-relative-path/">relative paths</a>.</li>
<li><b>Case-sensitive matchers:</b> <code>bash</code> matches nothing, <code>Bash</code> does — see <a href="../hook-matcher-case-sensitive/">matcher case</a>.</li>
</ul>
<p>Paste your config into the <a href="../../">Settings Doctor</a> to catch these before you wonder why a hook never fired.</p>`,
    faq: [
      ["Which Claude Code hooks can block an action?", "PreToolUse can stop a tool call (exit 2 or permissionDecision deny), Stop can keep Claude working (exit 2 or decision block), and UserPromptSubmit can block a prompt (exit 2 or decision block). PostToolUse runs after the tool already succeeded and cannot undo it."],
      ["Why does my Claude Code guard hook let everything through?", "Usually because it exits with code 1. Only exit code 2 (or the JSON decision fields with exit 0) blocks; other non-zero codes are treated as non-blocking errors."],
    ],
  },
];
