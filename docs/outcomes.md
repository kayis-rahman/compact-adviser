# Hint outcomes and log check

Read-only reports over what the adviser already wrote. They make no model calls, never write, and print no keys. Nothing appears in a session; you run them.

```sh
npm run outcomes -- --days 7     # per host: hints shown, accepted, ignored
npm run outcomes:check           # per host: advice logs fresh, stale or missing
```

A hint counts as shown when a logged judgment has `qualifies: true` on a host in hint mode, and as accepted when a compaction appears in that host's own transcript within 5 minutes after it (otherwise ignored). Claude is matched per session; Pi's log is not per session, so any Pi session's compaction counts; Antigravity transcripts carry no compaction marker, so its outcomes are reported as unknown. Auto and off modes show no hints and are not counted; a mode missing from the settings file is read as the host default, hint, and an unreadable settings file as unknown (not counted).

Hosts: Claude accounts from `COMPACT_ADVISER_CLAUDE_DIRS` (colon separated, default `~/.claude:~/.claude-second`), Pi at `~/.pi/agent`, Antigravity at `COMPACT_ADVISER_AGY_HOME` or its default. `check` reports a log as fresh when its newest entry is under 7 days old, and says plainly when a host has none, including when request logging is off in its settings.
