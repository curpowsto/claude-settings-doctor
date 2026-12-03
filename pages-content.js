// Content for SEO fix pages. Keep claims conservative and verifiable against official docs.
"use strict";
const pre = (s) => `<pre><code>${s.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</code></pre>`;

module.exports = [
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
    related: ["write-permission-rule-ignored", "settings-file-precedence"],
    html: `<p>Claude Code evaluates <b>deny first, then ask, then allow</b>. The first list with a matching rule decides; if nothing matches, the current permission mode decides (usually: prompt you).</p>
${pre(`"permissions": {
  "allow": ["Bash(npm run test:*)", "Bash(git status)", "Read"],
  "ask":   ["Bash(git push:*)"],
  "deny":  ["Bash(git push --force:*)", "Edit(.env)", "Read(./secrets/**)"]
}`)}
<ul>
<li><code>git push --force origin main</code> → <b>deny</b> (deny is checked before ask).</li>
<li><code>git push origin main</code> → <b>ask</b>.</li>
<li><code>npm run test:unit</code> → <b>allow</b>.</li>
</ul>
<p>Putting the same rule in two lists is a common mistake — the stricter list silently wins. Try any tool call against your own rules in the <a href="../../">rule tester</a>.</p>`,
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
];
