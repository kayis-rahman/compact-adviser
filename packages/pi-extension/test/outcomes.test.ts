import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { check, render, summary } from "../../../scripts/outcomes.mjs";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const response = (minutesAgo: number, qualifies: boolean) =>
  `${JSON.stringify({ at: at(minutesAgo), kind: "response", id: "x", qualifies })}\n`;

function writeSettings(dir: string, options: object) {
  writeFileSync(
    join(dir, "settings.json"),
    JSON.stringify({ pluginConfigs: { "compact-adviser@compact-adviser": { options } } }),
  );
}

test("counts shown hints as accepted only when a compaction follows within 5 minutes", (t) => {
  const home = mkdtempSync(join(tmpdir(), "outcomes-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".claude");
  mkdirSync(join(dir, "projects", "p"), { recursive: true });
  writeFileSync(
    join(dir, "compact-adviser-requests-s1.jsonl"),
    response(60, true) + response(40, true) + response(30, false) + response(20, true),
  );
  writeFileSync(
    join(dir, "projects", "p", "s1.jsonl"),
    `${JSON.stringify({ type: "system", subtype: "compact_boundary", timestamp: at(57) })}\n${JSON.stringify({ type: "system", subtype: "compact_boundary", timestamp: at(10) })}\n`,
  );
  writeSettings(dir, { mode: "hint" });
  const env = { COMPACT_ADVISER_CLAUDE_DIRS: dir };
  const [claude] = summary(home, NOW, 7, env);
  assert.ok(claude && !("auto" in claude));
  assert.deepEqual([claude.shown, claude.accepted, claude.ignored], [3, 1, 2]);
  assert.equal(render("summary", [claude]), "claude (.claude): 3 shown, 1 accepted, 2 ignored");
  writeSettings(dir, { logRequests: true });
  const [defaulted] = summary(home, NOW, 7, env);
  assert.ok(defaulted && !("auto" in defaulted));
  assert.equal(defaulted.shown, 3);
});

test("auto mode counts checks and each following compaction once, apart from hint counts", (t) => {
  const home = mkdtempSync(join(tmpdir(), "outcomes-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const pi = join(home, ".pi", "agent");
  mkdirSync(join(pi, "sessions", "p"), { recursive: true });
  writeFileSync(join(pi, "compact-adviser.json"), JSON.stringify({ mode: "auto" }));
  writeFileSync(
    join(pi, "compact-adviser-requests.jsonl"),
    response(60, true) + response(59, true) + response(40, false) + response(20, true),
  );
  writeFileSync(
    join(pi, "sessions", "p", "s.jsonl"),
    `${JSON.stringify({ type: "compaction", timestamp: at(57) })}\n`,
  );
  const agy = join(home, "agy");
  mkdirSync(agy, { recursive: true });
  writeFileSync(join(agy, "settings.json"), JSON.stringify({ mode: "auto" }));
  writeFileSync(join(agy, "compact-adviser-requests-c.jsonl"), response(60, true));
  const env = { COMPACT_ADVISER_CLAUDE_DIRS: join(home, "absent"), COMPACT_ADVISER_AGY_HOME: agy };
  const rows = summary(home, NOW, 7, env).slice(1);
  assert.equal(
    render("summary", rows),
    "pi: auto: 3 checks, 1 compactions\nantigravity: auto: 1 checks (compactions not observable on this host)",
  );
  assert.ok(rows.every((r) => !("shown" in r)));
});

test("off and unreadable Claude mode count no hints", (t) => {
  const home = mkdtempSync(join(tmpdir(), "outcomes-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".claude");
  mkdirSync(join(dir, "projects", "p"), { recursive: true });
  writeFileSync(join(dir, "compact-adviser-requests-s1.jsonl"), response(60, true));
  writeFileSync(join(dir, "projects", "p", "s1.jsonl"), "");
  const env = { COMPACT_ADVISER_CLAUDE_DIRS: dir };
  for (const options of [{ mode: "off" }, undefined]) {
    if (options) writeSettings(dir, options);
    else rmSync(join(dir, "settings.json"), { force: true });
    const [claude] = summary(home, NOW, 7, env);
    assert.ok(claude && !("auto" in claude));
    assert.equal(claude.shown, 0, JSON.stringify(options));
  }
});

test("second account logs under $HOME/.claude are found by transcript, and logging off is distinct", (t) => {
  const home = mkdtempSync(join(tmpdir(), "outcomes-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const second = join(home, ".claude-second");
  mkdirSync(join(second, "projects", "p"), { recursive: true });
  mkdirSync(join(home, ".claude"), { recursive: true });
  writeFileSync(join(home, ".claude", "compact-adviser-requests-s2.jsonl"), response(60, true));
  writeFileSync(join(second, "projects", "p", "s2.jsonl"), "");
  writeSettings(second, { mode: "hint" });
  const env = { COMPACT_ADVISER_CLAUDE_DIRS: `${join(home, ".claude")}:${second}` };
  const byHost = (rows: { host: string; status: string; detail: string }[]) =>
    Object.fromEntries(rows.map((r) => [r.host, r]));
  let rows = byHost(check(home, NOW, env));
  assert.equal(rows["claude (.claude-second)"]?.status, "fresh");
  assert.equal(rows["claude (.claude)"]?.status, "missing");
  rmSync(join(home, ".claude", "compact-adviser-requests-s2.jsonl"));
  writeSettings(second, { mode: "hint", logRequests: false });
  rows = byHost(check(home, NOW, env));
  assert.match(rows["claude (.claude-second)"]?.detail ?? "", /request logging is off/);
});

test("check says plainly which hosts have no logs, and never prints settings secrets", (t) => {
  const home = mkdtempSync(join(tmpdir(), "outcomes-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const agy = join(home, "agy");
  mkdirSync(agy, { recursive: true });
  writeFileSync(
    join(agy, "settings.json"),
    JSON.stringify({ mode: "hint", logRequests: false, typesafeApiKey: "SECRET-KEY" }),
  );
  mkdirSync(join(home, ".pi", "agent"), { recursive: true });
  writeFileSync(
    join(home, ".pi", "agent", "compact-adviser-requests.jsonl"),
    response(60 * 24 * 30, true),
  );
  const env = { COMPACT_ADVISER_CLAUDE_DIRS: join(home, "absent"), COMPACT_ADVISER_AGY_HOME: agy };
  const rows = check(home, NOW, env);
  const byHost = Object.fromEntries(
    rows.map((r: { host: string; status: string }) => [r.host, r.status]),
  );
  assert.equal(byHost["claude (absent)"], "missing");
  assert.equal(byHost.pi, "stale");
  assert.equal(byHost.antigravity, "missing");
  assert.ok(!JSON.stringify(rows).includes("SECRET-KEY"));
});
