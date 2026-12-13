#!/usr/bin/env node
// Read-only report over what compact-adviser already wrote to disk. No model calls, no network,
// no writes, and no secrets: it opens request logs, settings (only `mode` and `logRequests`) and
// host transcripts, and prints counts, timestamps and paths.
//
//   node scripts/outcomes.mjs summary [--days 7] [--json]   hint outcomes per host
//   node scripts/outcomes.mjs check [--json]                are advice logs present and fresh per host
//
// A shown hint is a logged judgment with `qualifies: true` on a host in hint mode. It is "accepted"
// when a compaction is recorded in the host's own transcript within WINDOW_MS after it, else "ignored".
// In auto mode the adviser compacts itself, so those hosts report "auto: N checks, N compactions".
// Hosts: Claude accounts (COMPACT_ADVISER_CLAUDE_DIRS, colon separated; default ~/.claude and
// ~/.claude-second), Pi (~/.pi/agent), Antigravity (COMPACT_ADVISER_AGY_HOME or its default).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export const WINDOW_MS = 5 * 60 * 1000;
export const FRESH_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function safeRead(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

function safeDir(path) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    return [];
  }
}

function jsonLines(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

function settings(path, key) {
  try {
    let raw = JSON.parse(readFileSync(path, "utf8"));
    if (key) raw = raw?.pluginConfigs?.[key]?.options ?? {};
    const { mode, logRequests } = raw;
    return {
      mode: typeof mode === "string" ? mode : "hint",
      logRequests: logRequests === true,
    };
  } catch {
    return { mode: "unknown", logRequests: false };
  }
}

function timeOf(value) {
  const t = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(t) ? t : null;
}

function requestLogs(dir) {
  return safeDir(dir)
    .filter((e) => e.isFile() && /^compact-adviser-requests.*\.jsonl$/.test(e.name))
    .map((e) => join(dir, e.name));
}

/** Compaction times in a Claude transcript (`compact_boundary`) or Pi session (`compaction` entry). */
function compactionTimes(text) {
  const times = [];
  for (const row of jsonLines(text)) {
    if (row.subtype === "compact_boundary" || row.type === "compaction") {
      const t = timeOf(row.timestamp);
      if (t !== null) times.push(t);
    }
  }
  return times;
}

export function hosts(home = homedir(), env = process.env) {
  const claudeHome = join(home, ".claude");
  const claudeDirs = (
    env.COMPACT_ADVISER_CLAUDE_DIRS ?? `${join(home, ".claude")}:${join(home, ".claude-second")}`
  )
    .split(":")
    .filter(Boolean);
  const agyDir =
    env.COMPACT_ADVISER_AGY_HOME?.trim() ||
    join(home, ".gemini", "antigravity-cli", "compact-adviser");
  const piDir = join(home, ".pi", "agent");
  return [
    ...claudeDirs.map((dir) => {
      /** The plugin logs under $HOME/.claude whatever CLAUDE_CONFIG_DIR is; a log belongs to the account holding its transcript. */
      const transcripts = (log) => {
        const id = basename(log, ".jsonl").replace(/^compact-adviser-requests-/, "");
        return safeDir(join(dir, "projects"))
          .filter((p) => p.isDirectory())
          .map((p) => join(dir, "projects", p.name, `${id}.jsonl`))
          .filter((f) => existsSync(f));
      };
      return {
        name: `claude (${basename(dir)})`,
        dir: claudeHome,
        logs: requestLogs(claudeHome).filter((log) => transcripts(log).length),
        settings: join(dir, "settings.json"),
        settingsKey: "compact-adviser@compact-adviser",
        configured: existsSync(dir),
        /** Compactions of the session a per-session log belongs to. */
        compactions: (log) => transcripts(log).flatMap((f) => compactionTimes(safeRead(f))),
      };
    }),
    {
      name: "pi",
      dir: piDir,
      logs: requestLogs(piDir),
      settings: join(piDir, "compact-adviser.json"),
      configured: existsSync(piDir),
      /** The Pi log is not per session, so any Pi session's compaction counts. */
      compactions() {
        const times = [];
        for (const project of safeDir(join(piDir, "sessions"))) {
          if (!project.isDirectory()) continue;
          for (const f of safeDir(join(piDir, "sessions", project.name))) {
            if (f.name.endsWith(".jsonl"))
              times.push(
                ...compactionTimes(safeRead(join(piDir, "sessions", project.name, f.name))),
              );
          }
        }
        return times;
      },
    },
    {
      name: "antigravity",
      dir: agyDir,
      logs: requestLogs(agyDir),
      settings: join(agyDir, "settings.json"),
      configured: existsSync(agyDir),
      /** Antigravity transcripts carry no compaction marker we can read: outcomes stay unknown. */
      compactions: null,
    },
  ];
}

function judgments(log) {
  return jsonLines(safeRead(log)).filter((r) => r.kind === "response" && timeOf(r.at) !== null);
}

/**
 * Auto mode shows no hint: count qualifying checks and the distinct compactions that followed one.
 * One compaction after several checks counts once. null: the host's transcripts cannot show them.
 */
function autoSummary(host, since) {
  let checks = 0;
  const followed = new Set();
  for (const log of host.logs) {
    const qualified = judgments(log).filter((r) => r.qualifies === true && timeOf(r.at) >= since);
    if (!qualified.length) continue;
    checks += qualified.length;
    const times = host.compactions?.(log) ?? [];
    for (const r of qualified) {
      const at = timeOf(r.at);
      for (const t of times) if (t >= at && t - at <= WINDOW_MS) followed.add(t);
    }
  }
  return host.compactions
    ? { host: host.name, auto: true, checks, compactions: followed.size, note: "" }
    : {
        host: host.name,
        auto: true,
        checks,
        compactions: null,
        note: "compactions not observable on this host",
      };
}

export function summary(home, now, days = 7, env = process.env) {
  const since = now - days * DAY_MS;
  return hosts(home, env).map((host) => {
    const out = { host: host.name, shown: 0, accepted: 0, ignored: 0, unknown: 0, note: "" };
    const cfg = settings(host.settings, host.settingsKey);
    if (!host.logs.length) {
      out.note = cfg.logRequests ? "no advice logs" : "request logging is off";
      return out;
    }
    if (cfg.mode === "auto") return autoSummary(host, since);
    if (cfg.mode === "off") out.note = "off mode: hints are not shown, nothing to count";
    else if (cfg.mode === "unknown") out.note = "mode unknown: hints not counted";
    else {
      for (const log of host.logs) {
        const shown = judgments(log).filter((r) => r.qualifies === true && timeOf(r.at) >= since);
        if (!shown.length) continue;
        const times = host.compactions ? host.compactions(log) : null;
        for (const r of shown) {
          const at = timeOf(r.at);
          out.shown++;
          if (!times) out.unknown++;
          else if (times.some((t) => t >= at && t - at <= WINDOW_MS)) out.accepted++;
          else out.ignored++;
        }
      }
      if (host.compactions === null && out.shown)
        out.note = "compactions not observable on this host";
    }
    return out;
  });
}

export function check(home, now, env = process.env) {
  return hosts(home, env).map((host) => {
    const cfg = settings(host.settings, host.settingsKey);
    let newest = 0;
    for (const log of host.logs) {
      const rows = judgments(log);
      const last = rows.length ? Math.max(...rows.map((r) => timeOf(r.at))) : 0;
      newest = Math.max(newest, last || statSync(log).mtimeMs);
    }
    let status;
    let detail;
    if (!host.configured) [status, detail] = ["missing", `host directory not found: ${host.dir}`];
    else if (!host.logs.length)
      [status, detail] = [
        "missing",
        cfg.logRequests
          ? `no advice logs in ${host.dir}`
          : `request logging is off in ${host.settings}`,
      ];
    else if (now - newest > FRESH_MS)
      [status, detail] = ["stale", `newest entry ${new Date(newest).toISOString()}`];
    else [status, detail] = ["fresh", `newest entry ${new Date(newest).toISOString()}`];
    return { host: host.name, status, logs: host.logs.length, mode: cfg.mode, detail };
  });
}

export function render(kind, rows) {
  if (kind === "check")
    return rows
      .map(
        (r) =>
          `${r.status.toUpperCase().padEnd(7)} ${r.host}: ${r.detail} (logs: ${r.logs}, mode: ${r.mode})`,
      )
      .join("\n");
  return rows
    .map((r) =>
      r.auto
        ? `${r.host}: auto: ${r.checks} checks${r.compactions === null ? "" : `, ${r.compactions} compactions`}${r.note ? ` (${r.note})` : ""}`
        :
        `${r.host}: ${r.shown} shown, ${r.accepted} accepted, ${r.ignored} ignored${r.unknown ? `, ${r.unknown} unknown` : ""}${r.note ? ` (${r.note})` : ""}`,
    )
    .join("\n");
}

if (import.meta.main ?? process.argv[1]?.endsWith("outcomes.mjs")) {
  const [command = "summary", ...rest] = process.argv.slice(2);
  const dayArg = rest.indexOf("--days");
  const days = dayArg >= 0 ? Number(rest[dayArg + 1]) : 7;
  if (!["summary", "check"].includes(command) || !(days > 0)) {
    console.error("usage: outcomes.mjs summary [--days N] [--json] | check [--json]");
    process.exit(2);
  }
  const rows =
    command === "check" ? check(homedir(), Date.now()) : summary(homedir(), Date.now(), days);
  console.log(rest.includes("--json") ? JSON.stringify(rows, null, 2) : render(command, rows));
}
