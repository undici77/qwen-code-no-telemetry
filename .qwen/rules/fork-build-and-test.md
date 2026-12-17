---
paths:
  - "package.json"
  - "packages/*/package.json"
  - "scripts/**"
  - "**/*.test.ts"
  - "**/*.test.tsx"
description: Fork build and test gotchas — workspace-scoped test runs and stale committed artifacts
---

## Build & Test Notes

Never run `npm run test` from the project root — it launches every package and times out. Target one workspace (`npm run test --workspace=packages/core`, or `cd packages/<p> && npx vitest run src/path/to/file.test.ts`); `packages/cli` mutation-testing harnesses take 3+ minutes, so use `--reporter=verbose`. Stale `.js` beside a `.ts` breaks esbuild with "No matching export" — and a `rm` on a _tracked_ one only dirties the tree, so untrack it.

Node ≥ 22, the stale-artifact cleanup command and the `run_shell_command` **timeout table** are in **NTG §3**; Express param casts, vitest version drift, the WebUI `.d.ts` pattern, the root-user pre-existing failure baseline and the tests fixed for no-telemetry are in **NTG §10**. Do not re-derive them, and re-baseline failure counts on a clean `dev` branch before quoting a number.

## Post-merge gates

`check:context` greps every fork patch, rejects padded tables in fork docs (fix: `check:tables`), enforces the always-on token budget, requires each § to have a path-gated rule file, and refuses `@opentelemetry` in manifests, lockfile and `node_modules`. `check:egress` alone observes the binary. Run all of these after every merge:

```bash
npm run check:context
npm run check:merge-drivers
npm run check:tables
npm run check:egress
cd packages/core && npx vitest run src/tools/serpapi-web-search.test.ts src/tools/web-search.test.ts
npx vitest run src/tools/artifact/
```

### Test growth limits (upstream, moved from AGENTS.md at v0.30.6 for the always-on budget)

Across `packages/`, PRs adding >=2,000 net test lines trigger a growth warning and >4,000 net test lines block CI unless labeled `large-test-approved` (test files outside `packages/`, such as under `integration-tests/`, `scripts/tests/`, and `.github/scripts/`, remain guarded by the per-file size check); Linux unit test shards also warn on PR-touched test files exceeding 15s or individual test cases exceeding 3s.
