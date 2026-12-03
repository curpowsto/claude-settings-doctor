/* Claude Code Settings Doctor — pure linting core (browser + Node). No network, no dependencies. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SettingsDoctor = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var KNOWN_TOP_KEYS = [
    "$schema", "permissions", "hooks", "env", "model", "apiKeyHelper", "cleanupPeriodDays",
    "includeCoAuthoredBy", "statusLine", "outputStyle", "enableAllProjectMcpServers",
    "enabledMcpjsonServers", "disabledMcpjsonServers", "forceLoginMethod", "forceLoginOrgUUID",
    "awsAuthRefresh", "awsCredentialExport", "disableAllHooks", "spinnerTipsEnabled",
    "alwaysThinkingEnabled", "enabledPlugins", "extraKnownMarketplaces", "sandbox",
    "companyAnnouncements", "otelHeadersHelper", "respectGitignore", "attribution",
    "language", "fileSuggestion", "allowManagedHooksOnly", "theme", "autoUpdates",
    "allowedMcpServers", "deniedMcpServers", "managedMcpServers", "allowManagedMcpServersOnly"
  ];
  var KNOWN_PERMISSION_KEYS = ["allow", "deny", "ask", "defaultMode", "additionalDirectories", "disableBypassPermissionsMode"];
  var DEFAULT_MODES = ["default", "acceptEdits", "plan", "auto", "bypassPermissions", "dontAsk", "manual"];
  var HOOK_EVENTS = [
    "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "Notification",
    "UserPromptSubmit", "Stop", "SubagentStart", "SubagentStop", "PreCompact", "SessionStart", "SessionEnd"
  ];
  var HOOK_TYPES = ["command", "prompt", "agent", "http", "mcp_tool"];
  var TOOL_EVENTS = ["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest"];

  function closest(word, list) {
    var best = null, bestD = 3;
    var lw = word.toLowerCase();
    for (var i = 0; i < list.length; i++) {
      var d = lev(lw, list[i].toLowerCase());
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    return best;
  }
  function lev(a, b) {
    var m = [], i, j;
    for (i = 0; i <= a.length; i++) m[i] = [i];
    for (j = 0; j <= b.length; j++) m[0][j] = j;
    for (i = 1; i <= a.length; i++)
      for (j = 1; j <= b.length; j++)
        m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return m[a.length][b.length];
  }

  function lineCol(text, idx) {
    var line = 1, col = 1;
    for (var i = 0; i < idx && i < text.length; i++) {
      if (text[i] === "\n") { line++; col = 1; } else col++;
    }
    return { line: line, col: col };
  }

  // Pre-parse scan for JSON problems that JSON.parse reports poorly.
  function rawScan(text, out) {
    if (text.charCodeAt(0) === 0xfeff) {
      out.push(issue("error", "bom", "File starts with a UTF-8 BOM (byte order mark).",
        "Some JSON parsers reject a BOM, which can silently disable your whole settings file (and every hook and deny rule in it). Windows PowerShell 5.1 `Set-Content -Encoding utf8` / `Out-File` add one. Re-save as UTF-8 without BOM.", 1, 1));
    }
    var inStr = false, esc = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        else if (c === "\n") { var p0 = lineCol(text, i); out.push(issue("error", "newline-in-string", "Raw line break inside a string.", "Use \\n inside JSON strings.", p0.line, p0.col)); }
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
        var p = lineCol(text, i);
        out.push(issue("error", "comment", "Comments are not allowed in settings.json.", "JSON has no comments. Remove // or /* */ blocks.", p.line, p.col));
        continue;
      }
      if (c === ",") {
        var j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j++;
        if (text[j] === "}" || text[j] === "]") {
          var p2 = lineCol(text, i);
          out.push(issue("error", "trailing-comma", "Trailing comma before '" + text[j] + "'.", "Remove the comma; JSON forbids trailing commas.", p2.line, p2.col));
        }
      }
      if (c === "'") {
        var p3 = lineCol(text, i);
        out.push(issue("error", "single-quote", "Single quote found outside a string.", "JSON strings must use double quotes.", p3.line, p3.col));
      }
    }
  }

  function issue(level, code, message, fix, line, col) {
    return { level: level, code: code, message: message, fix: fix || "", line: line || null, col: col || null };
  }

  function parseRule(rule) {
    var m = /^([A-Za-z0-9_.\-*]+|mcp__[^()]+)(?:\((.*)\))?$/.exec(rule);
    if (!m) return null;
    return { tool: m[1], spec: m[2] === undefined ? null : m[2] };
  }

  /** Split a shell command on the separators Claude Code recognises (&&, ||, ;, |, |&, &, newline), outside quotes. Approximation. */
  function splitCompound(cmd) {
    var parts = [], cur = "", q = null;
    for (var i = 0; i < cmd.length; i++) {
      var c = cmd[i];
      if (q) { cur += c; if (c === q) q = null; continue; }
      if (c === "'" || c === '"') { q = c; cur += c; continue; }
      if (c === ";" || c === "\n" || c === "&" || c === "|") {
        parts.push(cur); cur = "";
        if ((c === "&" || c === "|") && (cmd[i + 1] === c || (c === "|" && cmd[i + 1] === "&"))) i++;
        continue;
      }
      cur += c;
    }
    parts.push(cur);
    return parts.map(function (x) { return x.trim(); }).filter(function (x) { return x; });
  }

  function globToRegex(spec, bash) {
    // "prefix:*" (only at the very end) is equivalent to "prefix *" for Bash.
    if (/:\*$/.test(spec)) spec = spec.slice(0, -2) + (bash ? " *" : "*");
    if (bash && / \*$/.test(spec) && spec.indexOf("*") === spec.length - 1) {
      // A trailing " *" that is the only wildcard also matches the bare command: `Bash(ls *)` matches `ls`, not `lsof`.
      return new RegExp("^" + spec.slice(0, -2).replace(/[.+?^${}()|[\]\\]/g, "\\$&") + "(?: .*)?$");
    }
    var re = spec.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, ".*").replace(/\u0000/g, ".*");
    return new RegExp("^" + re + "$");
  }

  /** Allow rules only accept tool-name globs after a literal `mcp__<server>__` prefix; `*`, `B*`, `mcp__*` are skipped (docs: permissions > Tool name wildcards). */
  function isUnanchoredAllowGlob(rule) {
    var r = parseRule(rule);
    if (!r || r.tool.indexOf("*") < 0) return false;
    if (r.tool.indexOf("mcp__") !== 0) return true;
    var rest = r.tool.slice(5), cut = rest.indexOf("__");
    return cut <= 0 || rest.slice(0, cut).indexOf("*") >= 0;
  }

  function ruleMatches(rule, tool, arg, isAllow) {
    var r = parseRule(rule);
    if (!r) return false;
    // mcp__ rules with parentheses are skipped when the settings file loads.
    if (r.tool.indexOf("mcp__") === 0 && r.spec !== null) return false;
    if (r.tool.indexOf("*") >= 0) {
      // Tool-name glob: must match the full tool name ("*" = every tool, "mcp__*" = every MCP tool).
      if (!new RegExp("^" + r.tool.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$").test(tool)) return false;
      return r.spec === null || r.spec === "*" ? true : ruleMatches(tool + "(" + r.spec + ")", tool, arg);
    }
    if (r.tool !== tool) {
      // mcp__server matches all tools of that server. As an ALLOW rule the bare name is read as server = first
      // segment, so `mcp__reports` does not cover tools of a server named `reports__v2` (docs: permissions > MCP);
      // as deny/ask it covers them.
      if (!(tool.indexOf("mcp__") === 0 && r.spec === null && (tool === r.tool || tool.indexOf(r.tool + "__") === 0))) return false;
      if (isAllow && tool !== r.tool && r.tool.slice(5).indexOf("__") < 0 && tool.slice(r.tool.length + 2).indexOf("__") >= 0) return false;
      if (isAllow && tool !== r.tool && r.tool.slice(5).indexOf("__") >= 0) return false;
    }
    if (r.spec === null || r.spec === "*") return true;
    if (arg == null) return false;
    if (r.tool === "Bash") return globToRegex(r.spec, true).test(String(arg).trim());
    var a = String(arg).replace(/\\/g, "/");
    var s = r.spec.replace(/\\/g, "/");
    return globToRegex(s).test(a);
  }

  /** Decide a tool call against a permissions block. Precedence: deny > ask > allow. Approximation of Claude Code behaviour. */
  function testPermission(settings, tool, arg) {
    var p = (settings && settings.permissions) || {};
    if (tool === "Bash" && arg != null) {
      var subs = splitCompound(String(arg));
      if (subs.length > 1) {
        // deny/ask apply if ANY subcommand matches; allow only if EVERY subcommand is allowed.
        var res = subs.map(function (c) { return testPermission(settings, "Bash", c); });
        var hit = res.filter(function (x) { return x.decision === "deny"; })[0] || res.filter(function (x) { return x.decision === "ask"; })[0];
        if (hit) return { decision: hit.decision, rule: hit.rule };
        if (res.every(function (x) { return x.decision === "allow"; })) return { decision: "allow", rule: res.map(function (x) { return x.rule; }).join(" + ") };
        var miss = subs.filter(function (c, i) { return res[i].decision !== "allow"; });
        return { decision: "prompt (compound command: every part must be allowed; not allowed: " + miss.join(" / ") + " — built-in read-only commands like ls/cat/grep are exempt)", rule: null };
      }
    }
    var order = ["deny", "ask", "allow"];
    for (var k = 0; k < order.length; k++) {
      var list = Array.isArray(p[order[k]]) ? p[order[k]] : [];
      for (var i = 0; i < list.length; i++) {
        if (typeof list[i] !== "string") continue;
        if (order[k] === "allow" && isUnanchoredAllowGlob(list[i])) continue;
        if (ruleMatches(list[i], tool, arg, order[k] === "allow")) return { decision: order[k], rule: list[i] };
      }
    }
    return { decision: "prompt (no rule matched; defaultMode=" + (p.defaultMode || "default") + ")", rule: null };
  }

  function lintPermissions(perm, out) {
    if (typeof perm !== "object" || perm === null || Array.isArray(perm)) {
      out.push(issue("error", "permissions-type", "`permissions` must be an object.", "Use { \"allow\": [], \"deny\": [] }."));
      return;
    }
    Object.keys(perm).forEach(function (k) {
      if (KNOWN_PERMISSION_KEYS.indexOf(k) < 0) {
        var s = closest(k, KNOWN_PERMISSION_KEYS);
        out.push(issue("warning", "unknown-permission-key", "Unknown key `permissions." + k + "`.", s ? "Did you mean `" + s + "`? Unknown keys are ignored." : "Unknown keys are ignored."));
      }
    });
    if (perm.defaultMode !== undefined && DEFAULT_MODES.indexOf(perm.defaultMode) < 0) {
      out.push(issue("warning", "bad-default-mode", "Unrecognised `permissions.defaultMode`: " + JSON.stringify(perm.defaultMode), "Known modes: " + DEFAULT_MODES.join(", ") + ". An unrecognised mode may be ignored."));
    }
    if (perm.additionalDirectories !== undefined && (!Array.isArray(perm.additionalDirectories) || perm.additionalDirectories.some(function (d) { return typeof d !== "string"; })))
      out.push(issue("error", "additional-dirs-type", "`permissions.additionalDirectories` must be an array of path strings.", "Example: \"additionalDirectories\": [\"../shared-lib/\"]."));
    var seen = {};
    ["allow", "deny", "ask"].forEach(function (list) {
      if (perm[list] === undefined) return;
      if (!Array.isArray(perm[list])) { out.push(issue("error", "rules-not-array", "`permissions." + list + "` must be an array of strings.")); return; }
      var local = {};
      perm[list].forEach(function (r) {
        if (typeof r !== "string") { out.push(issue("error", "rule-not-string", "Non-string rule in `permissions." + list + "`: " + JSON.stringify(r))); return; }
        if (local[r]) out.push(issue("warning", "duplicate-rule", "Duplicate rule in `" + list + "`: `" + r + "`.", "Remove the duplicate. Often a sign the file was rewritten by a script that replaced a different rule (e.g. `Write(...)` rules converted to `Edit(...)` without removing the existing `Edit(...)`)."));
        local[r] = true;
        var pr = parseRule(r);
        if (!pr) out.push(issue("error", "bad-rule-syntax", "Unparseable rule `" + r + "` in `" + list + "`.", "Format: `Tool` or `Tool(specifier)`, e.g. `Bash(npm run test:*)`, `Edit(src/**)`."));
        else if (/\(\s*\)$/.test(r)) out.push(issue("warning", "empty-specifier", "Empty specifier in `" + r + "`.", "Use `" + pr.tool + "` to match everything, or add a pattern."));
        if (pr && pr.tool.indexOf("mcp__") === 0 && pr.spec !== null) out.push(issue("error", "mcp-rule-parens", "`" + r + "` is skipped: Claude Code ignores any `mcp__` rule that has parentheses.", "MCP tools take no specifier. Use `mcp__<server>__<tool>`, `mcp__<server>__*` or `mcp__<server>`."));
        if (pr && list === "allow" && isUnanchoredAllowGlob(r)) out.push(issue("warning", "allow-unanchored-glob", "Allow rule `" + r + "` is skipped and approves nothing.", "Allow rules accept tool-name globs only after a literal `mcp__<server>__` prefix (e.g. `mcp__github__*`, `mcp__github__get_*`). `*`, `B*` and `mcp__*` work only as deny/ask rules."));
        if (pr && pr.tool === "Bash" && pr.spec) {
          var sp = pr.spec;
          if (/:\*./.test(sp)) out.push(issue("warning", "bash-colon-star-middle", "`" + r + "`: `:*` is only recognised at the END of a pattern.", "Here the colon is a literal character, so the rule matches nothing useful. Use a space-separated `*`, e.g. `Bash(git push *)`."));
          if (/^command:/.test(sp)) out.push(issue("warning", "bash-command-param", "`" + r + "` is ignored by Claude Code (bypassable via compound commands).", "Write the pattern directly: `Bash(rm *)`."));
          if (list === "allow" && /^[^\s*]+ \*\s+\S/.test(sp)) out.push(issue("warning", "bash-star-before-subcommand", "`" + r + "` puts `*` before the subcommand.", "Everything before the first `*` is what limits the rule, so `" + r + "` allows far more than it looks (e.g. `git -c core.fsmonitor=<script> diff main` matches `Bash(git * main)`). Put the `*` after the subcommand: `Bash(git log *)`."));
          if (/^[A-Za-z0-9_.\-]+\*$/.test(sp)) out.push(issue("info", "bash-no-space-star", "`" + r + "` has no space before `*`, so it also matches longer command names (`Bash(ls*)` matches `lsof`).", "If you meant the command and its arguments, write `Bash(" + sp.slice(0, -1) + " *)`."));
        }
        if (pr && /^(Read|Edit)$/.test(pr.tool) && pr.spec) {
          var ps = pr.spec;
          if (/^\/(Users|home|etc|var|tmp|opt|root|usr|private|mnt|srv|Volumes)(\/|$)/.test(ps)) out.push(issue("warning", "path-single-slash-absolute", "`" + r + "` looks like an absolute path, but a single leading `/` is NOT filesystem-absolute.",
            "In Read/Edit rules `/path` is relative to the settings source (the project root for project settings, ~/.claude for user settings). For an absolute path use a double slash: `" + pr.tool + "(/" + ps + ")`. Use `~/` for your home directory."));
          if (/^[A-Za-z]:[\\\/]/.test(ps) || ps.indexOf("\\") >= 0) out.push(issue("warning", "path-windows-style", "`" + r + "` uses a Windows drive letter or backslashes.",
            "Path rules use gitignore-style forward-slash paths. Write absolute Windows paths as `//c/Users/me/**` (drive letter after `//`), or use `~/` / project-relative paths."));
        }
        if (seen[r] && seen[r] !== list) out.push(issue("warning", "conflicting-rule", "Rule `" + r + "` appears in both `" + seen[r] + "` and `" + list + "`.", "deny wins over ask, ask wins over allow. Keep it in one list."));
        seen[r] = seen[r] || list;
      });
    });
    var allow = Array.isArray(perm.allow) ? perm.allow : [];
    var deny = Array.isArray(perm.deny) ? perm.deny : [];
    if (allow.indexOf("Bash") >= 0 && !deny.some(function (r) { return typeof r === "string" && r.indexOf("Bash(") === 0; })) {
      out.push(issue("warning", "bash-allow-all", "`Bash` is allowed unconditionally with no Bash deny rules.", "Add deny rules for destructive commands, e.g. `Bash(rm -rf /*)`, `Bash(git push --force*)`."));
    }
    ["allow", "deny", "ask"].forEach(function (list) {
      (Array.isArray(perm[list]) ? perm[list] : []).forEach(function (r) {
        var m = typeof r === "string" && /^(Write|MultiEdit|NotebookEdit)\((.+)\)$/.exec(r);
        if (!m || m[2].trim() === "*") return;
        var e = "Edit(" + m[2] + ")";
        var covered = (perm[list] || []).indexOf(e) >= 0;
        out.push(issue(list === "deny" && !covered ? "error" : "warning", "write-rule-noop",
          "`" + r + "` in `" + list + "` never matches anything." + (list === "deny" && !covered ? " The file is NOT protected." : ""),
          "Claude Code applies path rules for file-editing tools through `Edit(...)` only: \"Edit rules apply to all built-in tools that edit files\". Use `" + e + "`" + (covered ? " (already present) and delete this rule." : " instead.")));
      });
    });
    if (perm.defaultMode === "bypassPermissions") out.push(issue("warning", "bypass-mode", "`defaultMode` is bypassPermissions: allow/ask rules are skipped.", "Only deny rules and hooks protect you in this mode. Make sure critical files are covered by deny rules AND a PreToolUse hook."));
  }

  function lintHooks(hooks, out) {
    if (typeof hooks !== "object" || hooks === null || Array.isArray(hooks)) {
      out.push(issue("error", "hooks-type", "`hooks` must be an object keyed by event name.", "e.g. { \"PreToolUse\": [ { \"matcher\": \"Bash\", \"hooks\": [ { \"type\": \"command\", \"command\": \"...\" } ] } ] }"));
      return;
    }
    Object.keys(hooks).forEach(function (ev) {
      if (HOOK_EVENTS.indexOf(ev) < 0) {
        var s = closest(ev, HOOK_EVENTS);
        out.push(issue("error", "unknown-hook-event", "Unknown hook event `" + ev + "` — these hooks will never fire.", s ? "Did you mean `" + s + "`? (event names are case-sensitive)" : "Valid events: " + HOOK_EVENTS.join(", ")));
      }
      var groups = hooks[ev];
      if (!Array.isArray(groups)) { out.push(issue("error", "hook-groups-not-array", "`hooks." + ev + "` must be an array of matcher groups.")); return; }
      groups.forEach(function (g, gi) {
        var path = "hooks." + ev + "[" + gi + "]";
        if (typeof g !== "object" || g === null) { out.push(issue("error", "hook-group-type", "`" + path + "` must be an object.")); return; }
        if (g.type || g.command) out.push(issue("error", "missing-hooks-wrapper", "`" + path + "` has `type`/`command` directly — it must be wrapped in a `hooks` array.", "Use { \"matcher\": \"...\", \"hooks\": [ { \"type\": \"command\", \"command\": \"...\" } ] }"));
        if (g.matcher !== undefined && typeof g.matcher !== "string") out.push(issue("error", "matcher-type", "`" + path + ".matcher` must be a string.", "Use a regex string like \"Edit|Write\"."));
        if (typeof g.matcher === "string") {
          try { new RegExp(g.matcher); } catch (e) { out.push(issue("error", "matcher-regex", "`" + path + ".matcher` is not a valid regex: " + e.message)); }
          if (HOOK_EVENTS.indexOf(ev) >= 0 && TOOL_EVENTS.indexOf(ev) < 0 && g.matcher && ["SessionStart", "PreCompact", "Notification", "SessionEnd", "SubagentStart"].indexOf(ev) < 0)
            out.push(issue("info", "matcher-ignored", "`" + path + ".matcher` is ignored for `" + ev + "`.", "Matchers only filter tool events (PreToolUse/PostToolUse/...) and a few others."));
          if (/^(edit|write|bash|read)$/i.test(g.matcher) && !/^(Edit|Write|Bash|Read)$/.test(g.matcher))
            out.push(issue("error", "matcher-case", "`" + path + ".matcher` = \"" + g.matcher + "\" — tool names are case-sensitive.", "Use `" + g.matcher[0].toUpperCase() + g.matcher.slice(1).toLowerCase() + "`."));
        }
        if (!Array.isArray(g.hooks)) { if (!g.type) out.push(issue("error", "hooks-array-missing", "`" + path + ".hooks` must be an array.")); return; }
        if (g.hooks.length === 0) out.push(issue("warning", "empty-hooks", "`" + path + ".hooks` is empty."));
        g.hooks.forEach(function (h, hi) {
          var hp = path + ".hooks[" + hi + "]";
          if (typeof h !== "object" || h === null) { out.push(issue("error", "hook-type", "`" + hp + "` must be an object.")); return; }
          if (HOOK_TYPES.indexOf(h.type) < 0) out.push(issue("error", "hook-type-invalid", "`" + hp + ".type` is " + JSON.stringify(h.type) + ".", "Use one of: " + HOOK_TYPES.join(", ")));
          if (h.type === "command") {
            if (typeof h.command !== "string" || !h.command.trim()) out.push(issue("error", "hook-command-missing", "`" + hp + "` has no `command`."));
            else {
              if (/^\.?\.?\//.test(h.command) && h.command.indexOf("$CLAUDE_PROJECT_DIR") < 0)
                out.push(issue("warning", "relative-command", "`" + hp + ".command` uses a relative path.", "Hooks run from the current working directory, which can change. Use \"$CLAUDE_PROJECT_DIR\"/path/to/script."));
              if (/^[A-Za-z]:\\/.test(h.command) || /\\(?![\\"$])/.test(h.command)) out.push(issue("info", "windows-path", "`" + hp + ".command` contains backslashes.", "On Windows, hooks often run under Git Bash; prefer forward slashes and quote paths with spaces."));
              if (/ (?!")[A-Za-z]:\/[^"]* [^"]*/.test(h.command)) out.push(issue("warning", "unquoted-space-path", "`" + hp + ".command` may contain an unquoted path with spaces."));
            }
          }
          if (h.shell !== undefined && ["bash", "powershell"].indexOf(h.shell) < 0)
            out.push(issue("error", "bad-shell", "`" + hp + ".shell` is " + JSON.stringify(h.shell) + ".", "Use \"bash\" or \"powershell\" (lowercase). Default: bash, or powershell on Windows without Git Bash."));
          if (h.timeout !== undefined && (typeof h.timeout !== "number" || h.timeout <= 0)) out.push(issue("error", "bad-timeout", "`" + hp + ".timeout` must be a positive number (seconds)."));
          if (typeof h.timeout === "number" && h.timeout > 600) out.push(issue("info", "long-timeout", "`" + hp + ".timeout` is " + h.timeout + "s.", "Timeouts are in seconds, not milliseconds."));
        });
      });
    });
  }

  var MCP_TYPES = ["stdio", "http", "sse", "ws", "streamable-http"];
  function isStrMap(o) { return o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every(function (k) { return typeof o[k] === "string"; }); }
  /** Lints a project .mcp.json ({ "mcpServers": { name: entry } }). Rules follow code.claude.com/docs/en/mcp. */
  function lintMcpJson(cfg, out) {
    var servers = cfg.mcpServers;
    if (!servers || typeof servers !== "object" || Array.isArray(servers)) { out.push(issue("error", "mcp-servers-type", "`mcpServers` must be an object keyed by server name.", "e.g. { \"mcpServers\": { \"memory\": { \"command\": \"npx\", \"args\": [\"-y\", \"@modelcontextprotocol/server-memory\"] } } }")); return; }
    var names = Object.keys(servers);
    if (!names.length) out.push(issue("info", "mcp-no-servers", "`mcpServers` is empty — no servers will load."));
    names.forEach(function (n) {
      var e = servers[n], S = "Server `" + n + "`";
      if (!e || typeof e !== "object" || Array.isArray(e)) { out.push(issue("error", "mcp-entry-type", S + " must be an object.")); return; }
      var badType = false;
      var t = e.type;
      if (t !== undefined && (typeof t !== "string" || MCP_TYPES.indexOf(t) < 0)) {
        if (t === "sdk") out.push(issue("warning", "mcp-type-sdk", S + " has type `sdk`, which is reserved for SDK hosts and skipped in .mcp.json."));
        else { var sg = typeof t === "string" ? closest(t.toLowerCase(), MCP_TYPES) : null; out.push(issue("error", "mcp-bad-type", S + " has unknown type `" + t + "`.", (sg ? "Did you mean `" + sg + "`? " : "") + "Valid types: stdio, http, sse, ws (`streamable-http` is an alias for http).")); }
        badType = true;
      }
      var remote = t === "http" || t === "sse" || t === "ws" || t === "streamable-http";
      if (badType) { /* transport unknown: skip transport checks */ } else if (!remote) {
        if (e.url !== undefined && t === undefined) { out.push(issue("error", "mcp-url-no-type", S + " has `url` but no `type`, so it is read as a stdio server and skipped with a configuration error.", "Add \"type\": \"http\" (or \"sse\" / \"ws\").")); return; }
        if (typeof e.command !== "string" || !e.command.trim()) out.push(issue("error", "mcp-no-command", S + " is a stdio server (no `type` or `type: stdio`) but has no `command`.", "Add \"command\" (the executable) and \"args\" (its arguments), or set \"type\": \"http\" with a \"url\" for a remote server."));
        if (e.args !== undefined && (!Array.isArray(e.args) || e.args.some(function (a) { return typeof a !== "string"; }))) out.push(issue("error", "mcp-args-type", S + ": `args` must be an array of strings.", "e.g. \"args\": [\"-y\", \"@modelcontextprotocol/server-memory\"]"));
        if (e.env !== undefined && !isStrMap(e.env)) out.push(issue("error", "mcp-env-type", S + ": `env` must be an object of string values.", "Numbers and booleans must be quoted, e.g. \"PORT\": \"3000\"."));
        var cmdArgs = [e.command].concat(Array.isArray(e.args) ? e.args : []).filter(function (x) { return typeof x === "string"; }).join(" ");
        if (/\$\{CLAUDE_PROJECT_DIR\}/.test(cmdArgs)) out.push(issue("warning", "mcp-project-dir-no-default", S + " uses `${CLAUDE_PROJECT_DIR}` without a default in command/args.", "In .mcp.json this variable needs a default: write `${CLAUDE_PROJECT_DIR:-.}`. Unset variables stay as literal `${VAR}` text."));
        if (e.command === "npx") out.push(issue("info", "mcp-npx-slow", S + " starts via `npx`, which can be slow on first run.", "If it fails to connect, install the package and point `command` at the installed program, or raise the startup timeout: `MCP_TIMEOUT=10000 claude`."));
      } else {
        if (typeof e.url !== "string" || !/^(https?|wss?):\/\//.test(e.url.replace(/^\$\{[^}]+\}/, "http://"))) out.push(issue("error", "mcp-no-url", S + " has type `" + t + "` but no valid `url`.", "Add \"url\": \"https://…\" (ws servers use wss://)."));
        if (e.headers !== undefined && !isStrMap(e.headers)) out.push(issue("error", "mcp-headers-type", S + ": `headers` must be an object of string values.", "e.g. \"headers\": { \"Authorization\": \"Bearer ${API_TOKEN}\" }"));
        if (e.command !== undefined) out.push(issue("warning", "mcp-remote-with-command", S + " has type `" + t + "` and also a `command`; the command is not used for remote servers."));
      }
      [["env", e.env], ["headers", e.headers]].forEach(function (p) {
        if (!isStrMap(p[1])) return;
        Object.keys(p[1]).forEach(function (k) {
          var v = p[1][k];
          if (v.indexOf("${") < 0 && (/(KEY|TOKEN|SECRET|PASSWORD|AUTHORIZATION)/i.test(k) && v.length > 12)) out.push(issue("warning", "mcp-secret-literal", S + ": `" + p[0] + "." + k + "` looks like a hard-coded secret in .mcp.json (usually committed).", "Use environment-variable expansion instead, e.g. \"" + k + "\": \"" + (/auth/i.test(k) ? "Bearer " : "") + "${" + (/auth/i.test(k) ? "API_TOKEN" : k) + "}\", and export the value in your shell."));
        });
      });
    });
  }

  function lint(text) {
    var out = [];
    if (typeof text !== "string" || !text.trim()) return { ok: false, issues: [issue("error", "empty", "Input is empty.")], settings: null };
    rawScan(text, out);
    var clean = text.replace(/^﻿/, "");
    var settings = null;
    try { settings = JSON.parse(clean); }
    catch (e) {
      var m = /position (\d+)/.exec(e.message);
      var lc = m ? lineCol(clean, +m[1]) : {};
      if (!out.some(function (i) { return i.level === "error" && i.code !== "bom"; }))
        out.push(issue("error", "json-parse", "Invalid JSON: " + e.message, "Fix the syntax error — Claude Code will ignore an unparseable settings file entirely.", lc.line, lc.col));
      return finish(out, null);
    }
    if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
      out.push(issue("error", "root-type", "Root must be a JSON object."));
      return finish(out, null);
    }
    var rootKeys = Object.keys(settings).filter(function (k) { return k !== "$schema"; });
    if (rootKeys.length === 1 && rootKeys[0] === "mcpServers") {
      out.push(issue("info", "mcp-json-mode", "Detected a .mcp.json file (only `mcpServers` at the root) — checked as MCP server config.", "Keep it at the project root next to .git, not inside .claude/."));
      lintMcpJson(settings, out);
      return finish(out, settings, "mcp.json");
    }
    Object.keys(settings).forEach(function (k) {
      if (k === "additionalDirectories" || k === "defaultMode") {
        out.push(issue("warning", "perm-key-at-root", "`" + k + "` is at the top level — it belongs inside `permissions`.", "Move it to { \"permissions\": { \"" + k + "\": ... } }. At the top level it is ignored."));
      } else if (KNOWN_TOP_KEYS.indexOf(k) < 0) {
        var s = closest(k, KNOWN_TOP_KEYS.concat(HOOK_EVENTS));
        var isEvent = HOOK_EVENTS.indexOf(k) >= 0 || HOOK_EVENTS.indexOf(s) >= 0;
        out.push(issue(isEvent ? "error" : "info", isEvent ? "event-at-root" : "unknown-key",
          isEvent ? "Hook event `" + k + "` is at the top level — it must be inside `hooks`." : "Unrecognised top-level key `" + k + "`.",
          isEvent ? "Move it under { \"hooks\": { \"" + (HOOK_EVENTS.indexOf(k) >= 0 ? k : s) + "\": [...] } }." : (s ? "Did you mean `" + s + "`? " : "") + "Unknown keys are usually ignored (may be a newer setting)."));
      }
    });
    if (settings.mcpServers !== undefined) out.push(issue("warning", "mcp-servers-in-settings", "`mcpServers` in settings.json: this is not where Claude Code loads MCP servers from.",
      "Define project servers in `.mcp.json` at the project root (`{ \"mcpServers\": { ... } }`) or run `claude mcp add` (local/user scope is stored in ~/.claude.json). Settings files only hold approval keys like `enabledMcpjsonServers`."));
    ["enabledMcpjsonServers", "disabledMcpjsonServers"].forEach(function (k) {
      if (settings[k] !== undefined && (!Array.isArray(settings[k]) || settings[k].some(function (x) { return typeof x !== "string"; })))
        out.push(issue("error", "mcpjson-list-type", "`" + k + "` must be an array of server names (strings).", "e.g. [\"github\", \"memory\"] — the names used as keys under `mcpServers` in .mcp.json."));
    });
    if (settings.enableAllProjectMcpServers !== undefined && typeof settings.enableAllProjectMcpServers !== "boolean")
      out.push(issue("error", "mcp-enable-all-type", "`enableAllProjectMcpServers` must be true or false (not a string).", "Use true without quotes."));
    if (Array.isArray(settings.enabledMcpjsonServers) && Array.isArray(settings.disabledMcpjsonServers))
      settings.enabledMcpjsonServers.forEach(function (n) { if (settings.disabledMcpjsonServers.indexOf(n) >= 0) out.push(issue("warning", "mcpjson-enabled-and-disabled", "MCP server `" + n + "` is in both enabledMcpjsonServers and disabledMcpjsonServers.", "A disabledMcpjsonServers entry in any settings file still rejects the server.")); });
    if (settings.permissions !== undefined) lintPermissions(settings.permissions, out);
    if (settings.hooks !== undefined) lintHooks(settings.hooks, out);
    if (settings.disableAllHooks === true && settings.hooks) out.push(issue("warning", "hooks-disabled", "`disableAllHooks` is true — none of your hooks will run."));
    if (settings.env !== undefined) {
      if (typeof settings.env !== "object" || settings.env === null || Array.isArray(settings.env)) out.push(issue("error", "env-type", "`env` must be an object of string values."));
      else Object.keys(settings.env).forEach(function (k) {
        var v = settings.env[k];
        if (typeof v !== "string") out.push(issue("warning", "env-non-string", "`env." + k + "` is not a string.", "Environment values should be strings, e.g. \"1\"."));
        if (/(KEY|TOKEN|SECRET|PASSWORD)/i.test(k) && typeof v === "string" && v.length > 8) out.push(issue("warning", "secret-in-settings", "`env." + k + "` looks like a secret stored in settings.", "Don't commit secrets in .claude/settings.json — use settings.local.json (gitignored) or your shell environment."));
      });
    }
    return finish(out, settings);
  }

  function finish(out, settings, kind) {
    var rank = { error: 0, warning: 1, info: 2 };
    out.sort(function (a, b) { return rank[a.level] - rank[b.level]; });
    return { ok: !out.some(function (i) { return i.level === "error"; }), issues: out, settings: settings, kind: kind || "settings" };
  }

  return { lint: lint, testPermission: testPermission, ruleMatches: ruleMatches, HOOK_EVENTS: HOOK_EVENTS };
});
