# QWEN.md — Qwen Code No-Telemetry Fork: Project Instructions

A **no-telemetry fork** of [QwenLM/qwen-code](https://github.com/QwenLM/qwen-code): maximum privacy, zero external data leakage, aligned with upstream `main`.

Fork policy and, per mandatory patch, only its NEVER-clause live here. Narrative, traps and ownership tables are path-gated in `.qwen/rules/` and in `NO_TELEMETRY_GUIDELINES.md` (NTG, **not loaded** — open it before a merge) at the same §.

Elsewhere: **`AGENTS.md`** (upstream-owned) for principles, commands, conventions; `.qwen/rules/web-shell.md`; `.qwen/rules/fork-release-versioning.md`; `.qwen/rules/fork-build-and-test.md`.

## No-Telemetry Policy (MANDATORY)

**Implementation strategy (dummy layer):** keep the file structure (deleting files broke merges) but neutralize it:

1. All `@opentelemetry/*` packages removed from dependencies.
2. Telemetry exports in `packages/core/src/telemetry/` replaced with no-op functions.
3. `InstallationManager.getInstallationId()` returns static UUID `00000000-0000-0000-0000-000000000000`.
4. Usage statistics and auto-updates disabled by default.

**Conflict resolution:** telemetry conflicts resolve by REMOVAL — never keep `@opentelemetry/*` or tracking code to match versions. Version strings match upstream; the policy overrides everything else.

## Fork Patches — MUST Survive Every Merge

Every merge from upstream `main` must re-apply these; never drop one. `npm run check:context` re-verifies them mechanically.

### Patch tripwires

NEVER-clauses only — read the § rule file before editing what it governs.

- **§11** never no-op the six `uiTelemetryService` forwarders or empty a body in `telemetry/loggers.ts`.
- **§12** never import `@opentelemetry/api` by package name — relative path to `dummy-otel.js`, because `tsconfig` `paths` do not rewrite `.js`.
- **§1.5** `web_search` stays SerpApi, never DashScope/Google/GLM/Tavily; never a `dashscope` word-gate.
- **§1.6** the vision bridge never rejects on a per-turn count; throttle and queue.
- **§1.7** remote artifact publishing stays locked off and always prompts a human, even under `yolo`/`auto_edit`; a publisher backend outside the collapse list is open egress.
- **§13** audit telemetry commits for `void` → `await` and callback reordering — span-only timing changes survive a merge and duplicate the live tool group.
- **§14** with `QWEN_MEMORY_APPEND_ONLY=1` no memory save or tool-turn reminder rewrites cached bytes; `refreshMemoryInstruction()` stays the single chokepoint; the fold never hides user text.
- **§15** UI code never reads the context window or model id from `getContentGeneratorConfig()` / `getModel()`; use `resolveMainModelContext()`.
- **§16** resumed prelude reuse compares rebuilt stable texts byte-for-byte and never skips the rebuild.
- **§19** `clearContextOnIdle` triggers default to `-1`; never restore 60 min / 500k.
- **§20** `setTools()` builds declarations via `runOutsideAgentContext`.
- **§21** never edit `LICENSE` or headers; each patch gets a `NOTICE` line.
- **§22** `packages/harness/**` stays out of both workspace lists, never `!`-negated, out of the `.pnpmfile.mjs` set, and unreachable by any `file:` edge; its `telemetry.ts` names no host.

### Gate

`check:context` greps every patch above; post-merge commands are in `.qwen/rules/fork-build-and-test.md` and NTG §3. Only `check:egress` observes the binary.
