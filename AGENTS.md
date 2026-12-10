# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Organization standards

Before planning, implementing, or reviewing changes, read and follow the [organization Engineering Quality Standard](https://github.com/agent-teams-ai/.github/blob/main/docs/engineering-quality-standard.md).

For new or materially changed finite external-command launches in maintained JavaScript/TypeScript code, follow the [central node-or-bun process execution rule](https://github.com/agent-teams-ai/.github/blob/main/docs/development-tools.md#node-or-bun-process-execution):

- Use `node-or-bun` directly or an existing qualified runner that delegates the actual finite-command launch to it, only when this repository's pinned/runtime-supported Bun version is within the package's current published support matrix.
- Select the Node/Bun adapter explicitly at the existing composition boundary; never autodetect. A qualified runner preserves bounded stdout/stderr, timeout/cancellation and direct-child cleanup semantics, has real-process consumer tests on the target runtime, and does not reimplement the library's mechanisms.
- This repository pins Bun `1.4.2` and declares Bun `>=1.4.2`; at this writing, `node-or-bun` 0.3.0 requires Bun `>=1.4.3`. Re-check both manifests on each task. Until the supported matrices overlap, do not add the dependency, raise the Bun baseline, alter runtime pins, or migrate existing `Bun.spawn` paths just to satisfy the standard. Record the exact compatibility exception for any new finite-command work and keep any interim mechanism narrow and consumer-owned; do not create another shared generic runner.
- `node-or-bun` does not replace long-lived agent/provider sessions, interactive stdin, PTY, live streaming, terminal UI, supervision, detached descendants/process-tree custody, or OS-specific lifecycle. Preserve the existing Bun/Host/provider owners and their contracts; record the exact gap and owner for any exception.
- Changes limited to output parsing/handling do not require migrating an unchanged launcher. Do not migrate unrelated code; develop reusable supported gaps upstream.

The probe for retired extra pipes lost owned descriptors during garbage collection on Bun `1.3.11` and preserved them on `1.4.2`; [upstream issue #47561](https://github.com/oven-sh/bun/issues/47561) separately reports the double close on `1.3.14`. Linux source qualification and packaged OpenCode delivery share the `1.4.2` baseline.

## Common commands

```bash
# Install dependencies
bun install

# Standard build (./cli)
bun run build

# Dev build (./cli-dev)
bun run build:dev

# Dev build with all experimental features (./cli-dev)
bun run build:dev:full

# Compiled build (./dist/cli)
bun run compile

# Run from source without compiling
bun run dev

# Source launcher used by app live/dev smoke tests
./cli-source
```

Run from source with `./cli-source` for live/dev smoke loops; it executes `src/entrypoints/cli.tsx` directly through Bun and cannot go stale behind source edits. This is the default launcher the desktop app live tests should use unless a test explicitly validates packaged output. The source launcher normalizes an inherited `NODE_ENV=production` to `NODE_ENV=development` so source smoke does not accidentally exercise production-only runtime behavior. Set `CLAUDE_TEAM_SOURCE_LAUNCHER_PRESERVE_NODE_ENV=1` only when intentionally debugging that edge. Source-mode teammate startup can be slower than bundled startup, so source smoke harnesses may raise `CLAUDE_TEAM_PROCESS_RUNTIME_READY_TIMEOUT_MS` and `CLAUDE_TEAM_PROCESS_INBOX_POLLER_READY_TIMEOUT_MS` when validating source behavior instead of watchdog latency.

For release or production-like app smoke checks, build first with `bun run build`, then point the app or test at `./cli` via `CLAUDE_AGENT_TEAMS_ORCHESTRATOR_CLI_PATH`. `./cli` reads `dist/local-cli/cli.js`; `./cli-dev` reads `dist/local-cli-dev/cli.js` and is not the production wrapper. Set `ANTHROPIC_API_KEY` in the environment or use OAuth via `./cli /login`.

## High-level architecture

- **Entry point/UI loop**: src/entrypoints/cli.tsx bootstraps the CLI, with the main interactive UI in src/screens/REPL.tsx (Ink/React).
- **Command/tool registries**: src/commands.ts registers slash commands; src/tools.ts registers tool implementations. Implementations live in src/commands/ and src/tools/.
- **LLM query pipeline**: src/QueryEngine.ts coordinates message flow, tool use, and model invocation.
- **Core subsystems**:
  - src/services/: API clients, OAuth/MCP integration, analytics stubs
  - src/state/: app state store
  - src/hooks/: React hooks used by UI/flows
  - src/components/: terminal UI components (Ink)
  - src/skills/: skill system
  - src/plugins/: plugin system
  - src/bridge/: IDE bridge
  - src/voice/: voice input
  - src/tasks/: background task management

## Build system

- scripts/build.ts is the build script and feature-flag bundler. Feature flags are set via build arguments (e.g., `--feature=ULTRAPLAN`) or presets like `--feature-set=dev-full` (see README for details).
