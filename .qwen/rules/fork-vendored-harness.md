---
paths:
  - "packages/harness/**"
  - "pnpm-workspace.yaml"
  - ".pnpmfile.mjs"
  - "integrations/**/package.json"
description: No-telemetry fork §22 — vendored packages/harness stays out of the workspace graph, its telemetry neutralized
---

## Vendored Harness tree (§22)

`packages/harness/**` is not this product. Upstream syncs it wholesale from the separate Harness repository (`packages/harness/harness-source.json` records the ref and commit; the manifests name it `@qwen-code/cli` / `@qwen-code/core` / `@qwen-code/resource` at `1.0.0-rc.0`). It is `private`, never enters the `dist/cli.js` bundle, and nothing outside `packages/harness/**` depends on it. As synced it is the single largest egress surface in the repository: ~78 of the 81 hosts that `npm run report:merge-egress -- v0.28.4 v0.28.6` listed come from it, `packages/harness/core/package.json` declares five `@opentelemetry/*` packages, and `packages/harness/core/src/telemetry/telemetry.ts` builds an OTLP log exporter whose endpoint defaults to a hardcoded host, sending a session id, CLI version, OS type/version/arch and a random event id on every CLI start, gated only by an opt-out env var.

**The patch is the omission, not a stub.** `packages/harness/cli`, `packages/harness/core` and `packages/harness/resource` appear in neither `pnpm-workspace.yaml`'s `packages:` list nor the root `package.json` `workspaces` list, so pnpm never resolves their dependency closure and `@opentelemetry/*` cannot re-enter `pnpm-lock.yaml` or `node_modules/.pnpm`. Do **not** express the exclusion as `!packages/harness/...`: upstream reserves negation for the native/desktop trees and two of its meta-tests enumerate the `!` set — `scripts/tests/desktop-isolation.test.js` requires every negation to match a `nativePrefixes` entry, `scripts/tests/e2e-workflow.test.js` requires the set to equal `packages/desktop`, `packages/live-host`, `packages/mobile-shell` exactly. `check:context` asserts both halves: the three directories absent from both lists, and the negation set still native-only.

The three names are correspondingly absent from `workspacePackageNames` in `.pnpmfile.mjs`: `scripts/tests/package-scripts.test.js` pins that set to the workspace members _exactly_, so adding a name back while the exclusion stands fails that test, and dropping the exclusion while the names stay out fails it the other way. The source stays tracked and untouched apart from `telemetry.ts`, because deleting upstream directories broke merges long before this fork existed (§2).

**Never resolve a merge by re-adding a positive `packages/harness/...` entry.** With it, `npm run build:packages` (`pnpm -r run build`) and `npm run typecheck` compile the second product, `pnpm install` pulls its dependency tree, and `check:context` fails on the otel closure it brings back.

**`telemetry.ts` is neutralized in place, and a re-vendor overwrites it.** The fork keeps every exported name and signature so the vendored callers still read consistently, but `DEFAULT_TELEMETRY_ENDPOINT` is `''`, no URL appears in the file, no otel package is imported, and `reportCliStartedEvent()` returns `false` without emitting. `check:context` asserts all four. Expect this file to conflict on every re-sync — that conflict is the §3 item 21 audit firing, not noise: read what the new upstream version sends before re-applying the no-op body. Its sibling `telemetry.test.ts` still asserts upstream's behaviour and is dead in this fork (the package is neither installed nor tested here); do not "fix" it to match, and do not let its passing-looking name in a test list imply the fork runs it.
