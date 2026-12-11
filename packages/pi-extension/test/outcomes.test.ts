import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { check, summary } from "../../../scripts/outcomes.mjs";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const response = (minutesAgo: number, qualifies: boolean) =>
  `${JSON.stringify({ at: at(minutesAgo), kind: "response", id: "x", qualifies })}\n`;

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
  const env = { COMPACT_ADVISER_CLAUDE_DIRS: dir };
  const [claude] = summary(home, NOW, 7, env);
  assert.deepEqual([claude?.shown, claude?.accepted, claude?.ignored], [3, 1, 2]);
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
