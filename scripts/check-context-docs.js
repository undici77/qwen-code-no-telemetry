#!/usr/bin/env node
/**
 * No-telemetry fork: verify the always-on context docs and the invariants
 * they claim. Run with `npm run check:context`.
 *
 * Two failure kinds, both already seen in this repo:
 *  - a documented gate that cannot see what it claims (word-greps, the missing
 *    inline-import form, name-only greps), and
 *  - a documented invariant that quietly drifted (stale file.ts:NNNN cites).
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { compactTables } from './compact-md-tables.mjs';

const read = (f) => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};

/** Every non-test .ts file under dir. */
function productionTsFiles(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return productionTsFiles(p);
    return p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
  });
}

const failures = [];
const check = (name, ok, detail = '') => {
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
};

// `git ls-files packages/` outgrew execFileSync's 1 MB default the moment
// upstream vendored packages/harness (4.5k tracked files), and the gate died
// with ENOBUFS before reaching a single check — a gate that cannot run reports
// nothing, which is worse than one that fails. Every file-listing call below
// gets the same headroom as the built-tree grep.
const LIST_BUFFER = 1 << 26;

// ── Doc hygiene: gates that cannot see what they claim ──────────────────────
// The path-gated rules under .qwen/rules/ carry the fork-patch narrative that
// used to sit in QWEN.md. If they were not folded into DOCS, every gate below
// would go blind on that text the moment it moved — the word-gate ban, the
// brittle-citation ban and the §12 inline-import form would all silently stop
// applying to the sentences they exist to police.
const RULES_DIR = '.qwen/rules';
const RULE_FILES = existsSync(RULES_DIR)
  ? readdirSync(RULES_DIR)
      .filter((f) => f.endsWith('.md'))
      .map((f) => `${RULES_DIR}/${f}`)
      .sort()
  : [];
const REVIEW_RULES = '.qwen/review-rules.md';
// Sections of NO_TELEMETRY_GUIDELINES.md split out so each file reads in one pass.
const FORK_DOCS = existsSync('fork-docs')
  ? readdirSync('fork-docs')
      .filter((f) => f.endsWith('.md'))
      .sort()
      .map((f) => `fork-docs/${f}`)
  : [];

const DOCS = [
  'AGENTS.md',
  'QWEN.md',
  'NO_TELEMETRY_GUIDELINES.md',
  ...FORK_DOCS,
  REVIEW_RULES,
  ...RULE_FILES,
];
const docText = DOCS.map(read).join('\n');

/** Command lines inside ``` fences only — prose that forbids a gate is not a gate. */
function commandLines(md) {
  const out = [];
  let inFence = false;
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence && /^\s*grep\s/.test(line)) out.push(line.trim());
  }
  return out;
}

const allGateCmds = DOCS.flatMap((f) => commandLines(read(f)));
const wordGates = allGateCmds.filter((l) => /dashscope/i.test(l));
check(
  'docs must not gate on the word "dashscope" (it matches inert upstream code)',
  wordGates.length === 0,
  wordGates.join(' | '),
);
const lineCites = docText.match(/[\w/.-]+\.(?:ts|tsx|js|json):\d+/g) ?? [];
check(
  'docs must not carry brittle file.ts:NNNN citations',
  lineCites.length === 0,
  lineCites.join(', '),
);

// Fork-owned docs carry their tables column-aligned by hand. That padding is
// ~15% of the deep reference and buys nothing a renderer cannot do itself, so
// it is stripped by a tool that proves it lost nothing before writing. A
// padded table re-appearing after a merge is formatting drift, not content.
for (const f of [
  'NO_TELEMETRY_GUIDELINES.md',
  'QWEN.md',
  ...FORK_DOCS,
  ...RULE_FILES,
]) {
  const src = read(f);
  if (!src) continue;
  let r;
  try {
    r = compactTables(src);
  } catch (e) {
    check(`${f}: table structure unparseable`, false, e.message);
    continue;
  }
  const saved = Buffer.byteLength(src) - Buffer.byteLength(r.text);
  check(
    `${f}: fork-owned docs must not carry column-padded tables`,
    saved === 0 && r.cellsVerbatim && r.proseSafe,
    `${saved} B of table padding — fix: node scripts/compact-md-tables.mjs --write`,
  );
}

for (const f of DOCS) {
  const cmds = commandLines(read(f));
  if (cmds.some((l) => /from '@opentelemetry/.test(l))) {
    check(
      `${f}: §12 gate must also cover inline import() type references`,
      cmds.some((l) => /import\('@opentelemetry/.test(l)),
      'add: grep -rn "import(\'@opentelemetry" — the from-form cannot see them',
    );
  }
}

// ── §12 / §1: no real otel reference in production core ────────────────────
const otelHits = (re) =>
  productionTsFiles('packages/core/src')
    .filter((f) => re.test(read(f)))
    .join(', ');

check(
  "§12 no `from '@opentelemetry` in production core",
  !otelHits(/from '@opentelemetry/),
  otelHits(/from '@opentelemetry/),
);
check(
  "§12 no inline `import('@opentelemetry` in production core",
  !otelHits(/import\('@opentelemetry/),
  otelHits(/import\('@opentelemetry/),
);

// ── §1.5 SerpApi is the only host the search path can contact ──────────────
const serpapi = read('packages/core/src/tools/serpapi-web-search.ts');
const foreignHosts = [...serpapi.matchAll(/https?:\/\/[a-z0-9.-]+/gi)]
  .map((m) => m[0])
  .filter((h) => !/(serpapi|example)\.com$/i.test(h));

check(
  '§1.5 search path contacts only serpapi.com',
  foreignHosts.length === 0,
  foreignHosts.join(', '),
);
check(
  '§1.5 request URL is the hardcoded serpapi template',
  /`https:\/\/serpapi\.com\/search\?/.test(serpapi),
);
check(
  '§1.5 seam re-exports the fork backend',
  /export \* from '\.\/serpapi-web-search\.js'/.test(
    read('packages/core/src/tools/web-search.ts'),
  ),
);

// ── §1.6 concurrency gate, never a per-turn rejection cap ──────────────────
const bridge = read(
  'packages/core/src/services/visionBridge/vision-bridge-service.ts',
);
const gateRefs = (
  bridge.match(
    /tryAcquireBridgeSlotSync|waitForBridgeSlot|releaseBridgeSlot/g,
  ) ?? []
).length;

check(
  '§1.6 no per-turn rejection cap names',
  !/turnImageCounts|budget was exhausted/.test(bridge),
);
check(
  '§1.6 concurrency gate present (7+ refs)',
  gateRefs >= 7,
  `found ${gateRefs}`,
);
check(
  '§1.6 slot pool bound to VISION_BRIDGE_MAX_IMAGES',
  /bridgeSlotsAvailable = VISION_BRIDGE_MAX_IMAGES/.test(bridge),
);

// ── §11 the six named loggers still forward to local stats ─────────────────
const loggers = read('packages/core/src/telemetry/loggers.ts');
const FN_START = /^(?:export )?(?:async )?function \w+\(/gm;
// Each sink is the one §11's table documents for that function, and the body is
// the text from the function's own start to the next top-level function. A
// fixed-size slice from the start runs past the closing brace: recordSkillInvocation
// was credited for logUserFeedback's addEvent, so blanking its forwarder — the
// exact failure this gate exists to catch — kept the gate green.
const S11_SINKS = [
  ['logApiResponse', 'uiTelemetryService.addEvent'],
  ['logApiError', 'uiTelemetryService.addEvent'],
  ['logToolCall', 'uiTelemetryService.addEvent'],
  ['logUserFeedback', 'uiTelemetryService.addEvent'],
  ['logApiCancel', 'uiTelemetryService.addEvent'],
  ['recordSkillInvocation', 'uiTelemetryService.recordSkillInvocation'],
];
for (const [fn, sink] of S11_SINKS) {
  FN_START.lastIndex = 0;
  let at = -1;
  let end = loggers.length;
  for (let m = FN_START.exec(loggers); m; m = FN_START.exec(loggers)) {
    if (m[0] === `export function ${fn}(`) {
      at = m.index;
      const next = FN_START.exec(loggers);
      end = next ? next.index : loggers.length;
      break;
    }
  }
  check(
    `§11 ${fn} forwards to ${sink}`,
    at >= 0 && loggers.slice(at, end).includes(sink),
    at < 0 ? 'function not found' : 'no forward call in its own body',
  );
}

// ── §13 completion must clear the live view before the awaited callback ────
const scheduler = read('packages/core/src/core/coreToolScheduler.ts');
// Absolute, ordered indices anchored on unambiguous syntax. The method name
// also appears at earlier call sites, and `onAllToolCallsComplete` appears in
// a comment inside the method — anchor on the await itself.
// Since v0.29.2 checkAndNotifyCompletion only wraps finalizeCompletedToolCalls,
// which carries the body.
const wrapperAt = scheduler.indexOf('private checkAndNotifyCompletion(');
const defAt = scheduler.indexOf('private async finalizeCompletedToolCalls(');
const clearAt = scheduler.indexOf('this.toolCalls = []', defAt);
const notifyAt = scheduler.indexOf('this.notifyToolCallsUpdate()', clearAt);
const awaitAt = scheduler.indexOf(
  'await this.onAllToolCallsComplete(',
  notifyAt,
);

check(
  '§13 checkAndNotifyCompletion delegates to finalizeCompletedToolCalls',
  wrapperAt > 0 &&
    scheduler
      .slice(wrapperAt, scheduler.indexOf('\n  }', wrapperAt))
      .includes('this.finalizeCompletedToolCalls()'),
);
check('§13 definition of finalizeCompletedToolCalls found', defAt > 0);
check(
  '§13 live view cleared before notifying',
  clearAt > 0 && notifyAt > clearAt,
  `clear=${clearAt} notify=${notifyAt}`,
);
check(
  '§13 notify precedes the awaited onAllToolCallsComplete',
  notifyAt > 0 && awaitAt > notifyAt,
  `notify=${notifyAt} await=${awaitAt}`,
);
const finallyNotify = scheduler.indexOf(
  'this.notifyToolCallsUpdate()',
  awaitAt,
);
check(
  '§13 finally block re-notifies after the continuation',
  finallyNotify > awaitAt,
  `second notify=${finallyNotify}`,
);
check(
  '§13 regression test still exists',
  read('packages/core/src/core/coreToolScheduler.test.ts').includes(
    'clears the live tool-call view before a slow completion callback resolves',
  ),
);

// ── §14/§15/§16 fork hooks survived ────────────────────────────────────────
const countTag = (files) =>
  files.reduce(
    (n, f) => n + (read(f).match(/no-telemetry fork/g) ?? []).length,
    0,
  );
const s14 = countTag([
  'packages/core/src/core/client.ts',
  'packages/core/src/core/openaiContentGenerator/pipeline.ts',
  'packages/core/src/core/environmentContext.ts',
  'packages/core/src/memory/refresh.ts',
  'packages/core/src/core/openaiContentGenerator/converter.ts',
]);
const s15 = countTag([
  'packages/cli/src/ui/statusLinePresets.ts',
  'packages/cli/src/ui/hooks/useStatusLine.ts',
]);

check('§14 fork hooks present (7+)', s14 >= 7, `found ${s14}`);
check('§15 fork hooks present (7+)', s15 >= 7, `found ${s15}`);
check(
  '§16 prelude reuse wired (2 sites)',
  (
    read('packages/core/src/core/environmentContext.ts').match(
      /reuseResumedPreludeIfUnchanged/g,
    ) ?? []
  ).length === 2,
);
check(
  '§14 prefix-stable tool turns wired (import + call)',
  (
    read('packages/core/src/core/openaiContentGenerator/converter.ts').match(
      /foldInjectedContextIntoToolMessage/g,
    ) ?? []
  ).length === 2,
);
check(
  '§14 memory delta drained at the user-query boundary (1 call)',
  (
    read('packages/core/src/core/client.ts').match(
      /drainAutoMemoryDelta\(this\.config/g,
    ) ?? []
  ).length === 1,
);
const agentProd = productionTsFiles('packages/core/src/agents');
const agentOptIn = agentProd.filter((f) =>
  read(f).includes('includeAutoMemoryReminder'),
);
check(
  '§14 agents directory exists (guard against a vacuous pass)',
  agentProd.length > 0,
  'no production .ts under packages/core/src/agents/',
);
check(
  '§14 subagents never opt into the reminder',
  agentOptIn.length === 0,
  agentOptIn.join(', '),
);

// ── Review rules live in exactly one home ──────────────────────────────────
const crCount = (f) => (read(f).match(/^## Code Review$/gm) ?? []).length;

// The rules moved to .qwen/review-rules.md, which `qwen review` reads FIRST
// (packages/cli/src/commands/review/load-rules.ts). Keeping them in AGENTS.md
// too meant 684 tokens resident in every non-review session for a section that
// was already re-read verbatim on the turns that needed it.
check(
  `${REVIEW_RULES} carries exactly one ## Code Review`,
  crCount(REVIEW_RULES) === 1,
  `found ${crCount(REVIEW_RULES)}`,
);
check(
  'AGENTS.md carries no ## Code Review (pointer only, no double injection)',
  crCount('AGENTS.md') === 0,
  `found ${crCount('AGENTS.md')}`,
);
check(
  'QWEN.md carries no ## Code Review (no double injection)',
  crCount('QWEN.md') === 0,
  `found ${crCount('QWEN.md')}`,
);
check(
  'both always-on context files exist',
  existsSync('AGENTS.md') && existsSync('QWEN.md'),
);

// ── Both context files must actually load ───────────────────────────────────
// The fork-patch detail lives only in QWEN.md. Narrowing context.fileName to
// AGENTS.md alone drops it from context silently. .qwen/settings.json is
// git-ignored, so this guards the machine it is set on rather than the repo.
let settings;
try {
  settings = JSON.parse(read('.qwen/settings.json'));
} catch {
  settings = null;
}
const names = settings?.context?.fileName;
check(
  'context.fileName must load both QWEN.md and AGENTS.md',
  names === undefined ||
    ([names].flat().includes('QWEN.md') &&
      [names].flat().includes('AGENTS.md')),
  `context.fileName=${JSON.stringify(names)}`,
);

// ── Every fork-tagged file must be documented and guarded ──────────────────
// The §14/§15 checklists historically covered 5 of 10 tagged files, so a merge
// could strip the §1.5 inert-key guards in the config files unnoticed.
const TAGGED = [
  'packages/qwen/src/acp/ext/session-feedback.ts',
  'packages/core/src/config/config.ts',
  'packages/core/src/config/clearContextDefaults.ts',
  'packages/core/src/core/client.ts',
  'packages/core/src/core/openaiContentGenerator/pipeline.ts',
  'packages/core/src/core/environmentContext.ts',
  'packages/core/src/memory/refresh.ts',
  'packages/core/src/core/openaiContentGenerator/converter.ts',
  'packages/serve/src/support/config/config.ts',
  'packages/settings/src/config/settingsSchema.ts',
  'packages/cli/src/ui/statusLinePresets.ts',
  'packages/cli/src/ui/hooks/useStatusLine.ts',
  'packages/core/src/tools/artifact/create-publisher.ts',
  'packages/core/src/tools/artifact/artifact-tool.ts',
  'packages/harness/core/src/telemetry/telemetry.ts',
  'packages/serve/src/support/ui/utils/export/inline-export-renderer.ts',
  'packages/serve/src/support/ui/utils/export/formatters/html.ts',
  'packages/serve/src/web-shell-static.ts',
  'packages/web-shell/client/components/artifacts/artifactUtils.ts',
  'packages/web-shell/client/components/messages/image-proxy-auth.ts',
  'packages/cli/src/services/insight/generators/TemplateRenderer.ts',
  'packages/web-templates/src/insight/vite.config.mjs',
  'packages/web-templates/src/insight/src/fork-entry.ts',
  'packages/serve/src/managed-local-runtime.ts',
  'packages/serve/src/managed-worker-tool-config.ts',
  'packages/serve/src/managed-local-gateway.ts',
  'packages/serve/src/managed-local-serve.ts',
  'packages/serve/src/managed-web-serve.ts',
  'packages/serve/src/server.ts',
  'packages/serve/vitest.config.ts',
];
const tagCount = (f) => (read(f).match(/\[no-telemetry fork\]/g) ?? []).length;
for (const f of TAGGED) {
  check(
    `${f} carries its [no-telemetry fork] guard`,
    tagCount(f) >= 1,
    'tag count 0',
  );
}
// -F: the pattern contains [], which git grep would read as a character class.
const taggedNow = execFileSync(
  'git',
  ['grep', '-l', '-F', '--', '[no-telemetry fork]', 'packages/'],
  { encoding: 'utf8', maxBuffer: LIST_BUFFER },
)
  .split('\n')
  .filter((l) => l.endsWith('.ts') || l.endsWith('.tsx'))
  .filter((l) => !l.endsWith('.test.ts') && !l.endsWith('.test.tsx'))
  .sort();
const undocumented = taggedNow.filter((f) => !TAGGED.includes(f));
check(
  'every fork-tagged production file is covered by the gate',
  undocumented.length === 0,
  `undocumented: ${undocumented.join(', ')} — document it and add it here`,
);
const S14 = [
  'packages/core/src/core/client.ts',
  'packages/core/src/core/environmentContext.ts',
  'packages/core/src/memory/refresh.ts',
  'packages/core/src/core/openaiContentGenerator/converter.ts',
];
const S15 = [
  'packages/cli/src/ui/statusLinePresets.ts',
  'packages/cli/src/ui/hooks/useStatusLine.ts',
];
const sumTags = (files) => files.reduce((n, f) => n + tagCount(f), 0);
// §1.5's guard lives in core/config.ts, which is NOT part of §14's tally.
check('§14 tag total is 18', sumTags(S14) === 18, `found ${sumTags(S14)}`);
check('§15 tag total is 13', sumTags(S15) === 13, `found ${sumTags(S15)}`);

// ── Fork README protected by git, not by memory ─────────────────────────────
check(
  'README.md is declared merge=ours (§2/§6 mandate)',
  /(^|\n)README\.md\s+merge=ours/.test(read('.gitattributes')),
);

// ── No committed build output shadowing a .ts/.tsx source ───────────────────
// Node resolves .js before .ts, so a tracked build artifact beside its source
// hijacks the real file — the class that hijacked vite and masked typecheck
// errors before the v0.23.0 purge.
const tracked = execFileSync('git', ['ls-files', '--', 'packages/'], {
  encoding: 'utf8',
  maxBuffer: LIST_BUFFER,
})
  .split('\n')
  .filter(Boolean);
const shadowing = tracked.filter(
  (f) =>
    f.includes('/src/') &&
    ((f.endsWith('.js') &&
      (existsSync(f.replace(/\.js$/, '.ts')) ||
        existsSync(f.replace(/\.js$/, '.tsx')))) ||
      (f.endsWith('.d.ts') && existsSync(f.replace(/\.d\.ts$/, '.tsx')))),
);
check(
  'no tracked .js/.d.ts shadows a .ts/.tsx sibling',
  shadowing.length === 0,
  shadowing.join(', '),
);

// ── Fork-deleted OTLP exporters must stay deleted ───────────────────────────
// Present at the merge base, absent from HEAD: these are fork deletions, not
// sync debt. A merge that re-adds them restores real OTLP endpoint/exporter
// construction, and every other gate still reports clean.
const DELETED = [
  'packages/core/src/telemetry/otlp-urls.ts',
  'packages/core/src/telemetry/sdk-exporters-grpc.ts',
  'packages/core/src/telemetry/sdk-exporters-http.ts',
];
const resurrected = DELETED.filter((f) => existsSync(f));
check(
  'fork-deleted OTLP exporters stay deleted',
  resurrected.length === 0,
  `re-added by a merge: ${resurrected.join(', ')}`,
);

// ── No dangling relative import in telemetry code that would actually run ───
// telemetry/sdk.test.ts imports the deleted ./otlp-urls.js. It is inert only
// because vitest.config.ts excludes it — so scope the check to what runs, and
// fail loudly the moment someone un-excludes a test with a missing module.
const vitestCfg = read('packages/core/vitest.config.ts');
const excluded = new Set(
  (vitestCfg.match(/'[^']*\.test\.ts'/g) ?? []).map((s) => s.slice(1, -1)),
);
const dangling = [];
for (const f of tracked.filter(
  (f) => f.startsWith('packages/core/src/telemetry/') && f.endsWith('.ts'),
)) {
  if (excluded.has(f.replace('packages/core/', ''))) continue;
  const dir = f.slice(0, f.lastIndexOf('/'));
  for (const m of read(f).matchAll(/from '\.\/([^']+)\.js'/g)) {
    const base = `${dir}/${m[1]}`;
    const resolves = [
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.js`,
      `${base}/index.ts`,
    ].some(existsSync);
    if (!resolves) dangling.push(`${f} -> ./${m[1]}.js`);
  }
}
check(
  'no dangling relative import in runnable telemetry code',
  dangling.length === 0,
  dangling.join(', '),
);

// ── Path-gated rules: the always-on budget split ────────────────────────────
// Every § narrative moved out of QWEN.md into `.qwen/rules/<file>.md` with a
// `paths:` glob, so it arrives as a tool-result reminder only when a matching
// file is touched (ConditionalRulesRegistry.matchAndConsume, deduped once per
// session) instead of riding in the cached system-prompt prefix every turn.
// Four ways that silently rots, none of which the runtime reports:
//   • a rule loses `paths:` → it becomes BASELINE, i.e. always-on, undoing the
//     split and growing the prefix;
//   • a § cited in QWEN.md points at a rule file that is gone → dangling pointer;
//   • a rule file nothing cites → invisible content;
//   • `.gitignore`'s `.qwen/*` swallows the directory → a fresh clone carries
//     none of it while every local check still passes.
// rulesDiscovery.ts is the source of truth for the frontmatter regex and the
// accepted `paths:` shapes; this gate mirrors them rather than importing .ts
// into a plain-node script, and trips if either literal drifts.
const rulesSrc = read('packages/core/src/config/rulesDiscovery.ts');
check(
  'rulesDiscovery frontmatter contract unchanged (this gate mirrors it)',
  rulesSrc.includes('const FRONTMATTER_REGEX = /^---\\n') &&
    /pathsRaw\s*=\s*frontmatter\['paths'\]/.test(rulesSrc),
);
check(
  '.qwen/rules/ holds rule files (guard against a vacuous pass)',
  RULE_FILES.length >= 9,
  `found ${RULE_FILES.length}`,
);

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/;
const baselineRules = [];
for (const f of RULE_FILES) {
  const src = read(f).replace(/^\uFEFF/, '');
  const m = FRONTMATTER_RE.exec(src);
  if (!m) {
    check(
      `${f}: frontmatter starting at byte 0`,
      false,
      'a leading blank line or BOM makes this a baseline (always-on) rule',
    );
    baselineRules.push(f);
    continue;
  }
  const block = m[1].match(/^paths:\n((?:[ \t]*-[^\n]*\n?)+)/m);
  const globs = block
    ? block[1]
        .split('\n')
        .filter(Boolean)
        .map((l) => l.replace(/^[ \t]*-[ \t]*/, '').trim())
        .filter(Boolean)
    : [];
  check(
    `${f}: declares a non-empty paths: (no paths = baseline = always-on)`,
    globs.length > 0,
    'body would load into every request and grow the cached prefix',
  );
  if (globs.length === 0) baselineRules.push(f);
}
check(
  'no rule file collapsed to baseline',
  baselineRules.length === 0,
  `${baselineRules.join(', ')} — add paths: or move the text back deliberately`,
);

const tripwireSection =
  (read('QWEN.md').match(/### Patch tripwires\n([\s\S]*?)\n### /) ?? [])[1] ??
  '';
const cited = [
  ...new Set(
    [...tripwireSection.matchAll(/§(\d+(?:\.\d+)?)/g)].map((x) => `§${x[1]}`),
  ),
];
check(
  'QWEN.md tripwires cite every patch (9+)',
  cited.length >= 9,
  `cited ${cited.length}: ${cited.join(' ')}`,
);
const ruleText = RULE_FILES.map(read).join('\n');
for (const ref of cited) {
  check(
    `QWEN.md cites ${ref} — a path-gated rule file must carry it`,
    ruleText.includes(ref),
    'no rule file holds this §; the narrative is lost from context',
  );
}
for (const f of RULE_FILES) {
  const own = [...read(f).matchAll(/§(\d+(?:\.\d+)?)/g)].map((x) => `§${x[1]}`);
  const reachable =
    own.some((s) => cited.includes(s)) ||
    read('QWEN.md').includes(f) ||
    read('AGENTS.md').includes(f);
  check(`${f} is reachable from the always-on index`, reachable);
}

const gitignore = read('.gitignore');
for (const line of [
  '!.qwen/rules/',
  '!.qwen/rules/**',
  '!.qwen/review-rules.md',
  '!.qwen/e2e-tests/',
  '!.qwen/e2e-tests/**',
]) {
  check(
    `.gitignore re-includes ${line}`,
    gitignore.includes(line),
    '`.qwen/*` above would drop it from a fresh clone with no error',
  );
}

// ── §19 tool-result clearing is off by default; §20 setTools builds outside ──
// ── any leaked agent frame. Tag presence alone cannot see a silently reverted
// default or a dropped wrapper, so the values are asserted here.
const clearDefaults = read('packages/core/src/config/clearContextDefaults.ts');
for (const name of [
  'DEFAULT_TOOL_RESULTS_TOTAL_CHARS_THRESHOLD',
  'DEFAULT_TOOL_RESULTS_IDLE_MINUTES',
]) {
  check(
    `§19 ${name} stays -1`,
    new RegExp(`export const ${name} = -1;`).test(clearDefaults),
    'tool-result clearing must stay disabled by default',
  );
}
for (const f of [
  'packages/core/src/config/config.ts',
  'packages/core/src/services/microcompaction/microcompact.ts',
]) {
  const src = read(f);
  check(
    `§19 ${f} has no hard-coded 60-minute idle default`,
    !/toolResultsThresholdMinutes\s*\?\?\s*60/.test(src),
    'use DEFAULT_TOOL_RESULTS_IDLE_MINUTES',
  );
  check(
    `§19 ${f} reads DEFAULT_TOOL_RESULTS_IDLE_MINUTES`,
    src.includes('DEFAULT_TOOL_RESULTS_IDLE_MINUTES'),
    'the idle default was dropped',
  );
}
check(
  '§20 LlmClient.setTools builds declarations via runOutsideAgentContext',
  /runOutsideAgentContext\(\(\) =>\s*toolRegistry\.getFunctionDeclarations\(\)/.test(
    read('packages/core/src/core/client.ts'),
  ),
  'a leaked background model view would be baked into the tool declarations',
);

// ── §1 / §1.5 / §1.7 privacy defaults ───────────────────────────────────────
// These used to be proved only by vitest files nobody was forced to run
// together, so a merge could drop one and the single gate command stayed
// green. Each regex reads the assignment itself, never a schema description.
// v0.31.0 moved the loader to serve; the cli path is a re-export.
const settingsTs = read('packages/settings/src/config/settings.ts');
check(
  '§1 computeMergedSettings hardcodes enableAutoUpdate:false and gitCoAuthor off, unconditionally',
  /merged\.general = \{\s*\.\.\.merged\.general,\s*enableAutoUpdate: false,\s*gitCoAuthor: \{ commit: false, pr: false \},?\s*\};/.test(
    settingsTs,
  ),
  'the startup gate is `enableAutoUpdate !== false`: a guarded or missing hardcode leaves auto-update open',
);
check(
  '§1 usageStatisticsEnabled is hardcoded false, not a getter pass-through',
  /this\.usageStatisticsEnabled = false;/.test(
    read('packages/core/src/config/config.ts'),
  ),
);
check(
  '§1 getInstallationId returns the static all-zero UUID',
  /getInstallationId\(\): string \{\s*return '00000000-0000-0000-0000-000000000000';/.test(
    read('packages/core/src/config/installationManager.ts'),
  ),
);
check(
  '§17 models.dev catalog refresh needs both the operator switch and the explicit env opt-in',
  /this\.modelCatalogRefreshEnabled &&\s*process\.env\[MODEL_CATALOG_REFRESH_ENV\] === 'on'/.test(
    read('packages/core/src/config/config.ts'),
  ),
  'a bare `void refreshModelCatalog()` is automatic models.dev egress at every startup',
);
for (const f of [
  'packages/serve/src/support/config/config.ts',
  'packages/core/src/config/config.ts',
]) {
  check(
    `§1.7 ${f} defaults the artifact publisher to 'local'`,
    /(?:settings\.artifact\?\.publisher|params\.artifactPublisher) \?\? 'local'/.test(
      read(f),
    ),
  );
}
check(
  '§1.7 create-publisher collapses the kind before its switch',
  /enforceNoRemoteArtifactPublisher\(/.test(
    read('packages/core/src/tools/artifact/create-publisher.ts'),
  ),
);
check(
  '§1.7 ArtifactTool overrides requiresUserInteraction (prompt survives yolo/auto_edit)',
  /override requiresUserInteraction\(\): boolean \{\s*return artifactPublishRequiresUserInteraction\(\);/.test(
    read('packages/core/src/tools/artifact/artifact-tool.ts'),
  ),
);
const remoteCtors = execFileSync(
  'git',
  [
    'grep',
    '-nE',
    'new (Oss|Host)Publisher',
    '--',
    'packages/*/src/**',
    ':!*.test.ts',
  ],
  { encoding: 'utf8', maxBuffer: LIST_BUFFER },
)
  .split('\n')
  .filter(Boolean);
check(
  '§1.7 remote publishers are constructed only in create-publisher.ts (exactly 2 unreachable branches)',
  remoteCtors.length === 2 &&
    remoteCtors.every((l) => l.includes('create-publisher.ts:')),
  remoteCtors.join(' | '),
);
check(
  '§1.5 web-search.ts still re-exports the fork SerpApi backend',
  /export \* from '\.\/serpapi-web-search\.js'/.test(
    read('packages/core/src/tools/web-search.ts'),
  ),
);
const serpUrls = [
  ...read('packages/core/src/tools/serpapi-web-search.ts').matchAll(
    /https?:\/\/[^\s'"`)\]]+/g,
  ),
]
  .map((m) => m[0])
  .filter(
    (u) =>
      !u.startsWith('https://serpapi.com/search') && !u.includes('example.com'),
  );
check(
  '§1.5 serpapi-web-search.ts names no host but serpapi.com (and the example.com attribution text)',
  serpUrls.length === 0,
  serpUrls.join(', '),
);
// v0.32.0: upstream tags Qwen subscription requests with session/turn ids.
check(
  '§1 subscription requests carry no correlation headers',
  !/x-qwen-sub-/.test(
    read('packages/core/src/core/openaiContentGenerator/pipeline.ts'),
  ),
  'the session id, turn id and client type would reach the Qwen gateway',
);
// The `session_id` header carries a per-session identifier. It is sent only to
// these three https Routify hosts; any addition is a new identifier egress path.
const sessionHosts = read(
  'packages/core/src/core/outbound-session-id.ts',
).match(/SESSION_ID_HEADER_HOSTS: readonly string\[\] = \[([^\]]*)\]/);
check(
  'session_id header host list is exactly the three known Routify hosts',
  !!sessionHosts &&
    [...sessionHosts[1].matchAll(/'([^']+)'/g)]
      .map((m) => m[1])
      .sort()
      .join(',') ===
      'routify-online.alibaba-inc.com,routify-pub.alibaba-inc.com,routify.alibaba-inc.com',
  'a new host receiving the session id is a decision to record, not a merge default',
);
// §23: an HTML export must not load its renderer from a CDN when opened.
check(
  '§23 HTML export inlines its renderer',
  // The nonced template is inlined before the document is split in, so the
  // string and the streamed-chunk (`finishChunks`) exports are both covered.
  /const template = inlineExportRenderer\(\s*injectDocumentNonce\(EXPORT_TRANSCRIPT_HTML_TEMPLATE, nonce\),?\s*\);/.test(
    read('packages/serve/src/support/ui/utils/export/formatters/html.ts'),
  ),
  'exports would load the renderer from a CDN, telling it the viewer IP and when the file was opened',
);
check(
  '§23 Web Shell CSP grants no export-renderer CDN origin',
  !/aliyuncs\.com|unpkg\.com/.test(
    read('packages/serve/src/web-shell-static.ts'),
  ),
);
check(
  '§24 insight report loads no script from a CDN',
  !/<script[^>]*\ssrc=/.test(
    read('packages/cli/src/services/insight/generators/TemplateRenderer.ts'),
  ),
  'the report would contact unpkg/jsdelivr every time it is opened',
);
check(
  '§24 insight build bundles React and html2canvas',
  (() => {
    const vite = read('packages/web-templates/src/insight/vite.config.mjs');
    return (
      !/external:/.test(vite) &&
      vite.includes("'src/fork-entry.ts'") &&
      /import html2canvas from 'html2canvas'/.test(
        read('packages/web-templates/src/insight/src/fork-entry.ts'),
      )
    );
  })(),
  'React externalized or html2canvas dropped means the report needs a CDN again',
);
check(
  '§23 Web Shell export preview skips an inline renderer instead of rejecting it',
  /!asset\.hasAttribute\(attribute\)/.test(
    read('packages/web-shell/client/components/artifacts/artifactUtils.ts'),
  ),
);

// §1: upstream's usage-stats (RUM) endpoint must appear in no production source.
check(
  '§1 no production source names a RUM upload endpoint',
  (() => {
    try {
      return !execFileSync(
        'git',
        [
          'grep',
          '-lF',
          'rum.aliyuncs.com',
          '--',
          'packages/*.ts',
          'packages/*.tsx',
          ':!*.test.ts',
          ':!*.test.tsx',
        ],
        { encoding: 'utf8', maxBuffer: LIST_BUFFER },
      ).trim();
    } catch (error) {
      return error.status === 1; // git grep: no match
    }
  })(),
  'a RUM telemetry endpoint is back in the tree; neutralize it',
);

// §25: `qwen serve --managed` must never download upstream's Managed server
// JAR. The download module stays (upstream-owned) but nothing may call it.
check(
  '§25 Managed runtime resolver refuses to download',
  (() => {
    const src = read('packages/serve/src/managed-local-runtime.ts');
    return (
      src.includes('this no-telemetry build never downloads it') &&
      !src.includes('installManagedLocalRuntime')
    );
  })(),
  'qwen serve --managed would fetch a prebuilt JAR from Alibaba CDN / GitHub',
);
check(
  '§25 no production code imports managed-local-download',
  (() => {
    try {
      return !execFileSync(
        'git',
        [
          'grep',
          '-l',
          'managed-local-download',
          '--',
          'packages/*.ts',
          'packages/*.tsx',
          'packages/*.js',
          'packages/*.mjs',
          ':!*.test.ts',
          ':!packages/harness/*',
        ],
        { encoding: 'utf8', maxBuffer: LIST_BUFFER },
      ).trim();
    } catch (error) {
      return error.status === 1; // git grep: no match
    }
  })(),
  'a new caller re-opens the JAR download',
);
// §25: the Java server's OTLP export must stay out of the shell's reach.
check(
  '§25 Managed server telemetry cannot be switched on from the environment',
  (() => {
    const src = read('packages/serve/src/managed-local-serve.ts');
    return (
      !src.includes("startsWith('QWEN_MANAGED_AGENT_TELEMETRY_')") &&
      src.includes("'qwen.managed-agent.telemetry.enabled': false") &&
      src.includes(
        "'qwen.managed-agent.telemetry.metrics-export-enabled': false",
      )
    );
  })(),
  'the Java server would export traces/metrics to the OTLP endpoint in the env',
);
// §26: the daemon must never fetch an image URL that model output names.
check(
  '§26 no production code mounts the image proxy',
  (() => {
    try {
      return !execFileSync(
        'git',
        [
          'grep',
          '-lE',
          '(import|from|import\\()[^;]*(routes/image-proxy|registerImageProxyRoutes)',
          '--',
          'packages/*.ts',
          'packages/*.tsx',
          ':!*.test.ts',
          ':!*.test.tsx',
        ],
        { encoding: 'utf8', maxBuffer: LIST_BUFFER },
      ).trim();
    } catch (error) {
      return error.status === 1; // git grep: no match
    }
  })(),
  'a remote markdown image would make the daemon contact any host the model names',
);
check(
  '§26 Web Shell does not call the image proxy',
  (() => {
    try {
      const callers = execFileSync(
        'git',
        [
          'grep',
          '-lE',
          '(resolveImageProxyTarget|proxyRequestUrl|fetchAsBlob)',
          '--',
          'packages/web-shell/client',
        ],
        { encoding: 'utf8', maxBuffer: LIST_BUFFER },
      )
        .split('\\n')
        .filter((f) => f.endsWith('.tsx') && !/\\.(test|spec)\\.tsx$/.test(f));
      return callers.length === 0;
    } catch (error) {
      return error.status === 1; // git grep: no match
    }
  })(),
  'a Markdown image would make the browser contact the proxy with model output',
);

// ── Dependencies: no OpenTelemetry in any manifest, lockfile or install ─────
// The §12 gates above read source only. A merge or `pnpm install` can still
// re-admit the whole otel closure through a manifest or the lockfile without
// a single import changing, and upstream's regenerated lockfile always does.
const manifests = execFileSync(
  'git',
  ['ls-files', '*package.json', 'pnpm-lock.yaml'],
  { encoding: 'utf8', maxBuffer: LIST_BUFFER },
)
  .split('\n')
  .filter(Boolean);
const otelManifests = manifests.filter((f) => /@opentelemetry/.test(read(f)));
check(
  'no @opentelemetry in any tracked package.json or pnpm-lock.yaml',
  otelManifests.length === 0,
  otelManifests.join(', '),
);
const otelInstalled = existsSync('node_modules/.pnpm')
  ? readdirSync('node_modules/.pnpm').filter((d) =>
      d.startsWith('@opentelemetry'),
    )
  : [];
check(
  'no @opentelemetry package installed in node_modules/.pnpm',
  otelInstalled.length === 0,
  `${otelInstalled.slice(0, 3).join(', ')} — fix: corepack pnpm install`,
);
// nodeLinker is `hoisted`, so packages land here and .pnpm stays almost empty.
check(
  'no @opentelemetry package hoisted into node_modules',
  !existsSync('node_modules/@opentelemetry'),
  'fix: corepack pnpm install',
);

// ── §22 the vendored Harness tree stays out of the fork's build graph ───────
// packages/harness/** is upstream's sync of a second product. As a workspace
// member it resolves its own dependency closure, which re-admits
// @opentelemetry/* into pnpm-lock.yaml and node_modules/.pnpm, and as synced it
// ships an OTLP log exporter whose endpoint defaults to a hardcoded host. The
// exclusion is therefore itself a fork patch a merge can silently drop, so it
// is asserted here rather than trusted to the last release having done it.
const HARNESS_DIRS = [
  'packages/harness/cli',
  'packages/harness/core',
  'packages/harness/resource',
];
const npmWorkspaces = JSON.parse(read('package.json')).workspaces ?? [];
const pnpmPackages = (
  read('pnpm-workspace.yaml').match(/^[ \t]+-[ \t]+'([^']+)'/gm) ?? []
).map((l) => l.replace(/^[ \t]+-[ \t]+'/, '').replace(/'$/, ''));
const NATIVE_NEGATIONS = [
  '!packages/desktop',
  '!packages/live-host',
  '!packages/mobile-shell',
];
for (const dir of HARNESS_DIRS) {
  check(
    `§22 package.json workspaces omits ${dir}`,
    !npmWorkspaces.includes(dir) && !npmWorkspaces.includes(`!${dir}`),
    `found ${JSON.stringify(npmWorkspaces.filter((w) => w.includes('harness')))}`,
  );
  check(
    `§22 pnpm-workspace.yaml omits ${dir}`,
    !pnpmPackages.includes(dir) && !pnpmPackages.includes(`!${dir}`),
  );
}
// Upstream's own guards enumerate the negated set: desktop-isolation.test.js
// requires every `!` entry to match a nativePrefixes entry, and
// e2e-workflow.test.js requires it to equal exactly the three native trees. A
// `!packages/harness/...` entry — the obvious way to express this exclusion —
// breaks both, so the harness must be left out rather than negated.
check(
  '§22 the `!` set stays exactly the native trees',
  npmWorkspaces
    .filter((w) => w.startsWith('!'))
    .sort()
    .join(',') === [...NATIVE_NEGATIONS].sort().join(','),
  npmWorkspaces.filter((w) => w.startsWith('!')).join(','),
);
check(
  '§22 pnpm-workspace.yaml `!` set stays exactly the native trees',
  pnpmPackages
    .filter((w) => w.startsWith('!'))
    .sort()
    .join(',') === [...NATIVE_NEGATIONS].sort().join(','),
);
for (const name of [
  '@qwen-code/cli',
  '@qwen-code/core',
  '@qwen-code/resource',
]) {
  check(
    `§22 .pnpmfile.mjs rewrite set omits ${name}`,
    !read('.pnpmfile.mjs').includes(`'${name}',`),
    'package-scripts.test.js pins the set to the workspace members exactly, so an excluded member must not be listed',
  );
}

// The workspace lists are only half the story: v0.28.7 opened a second re-entry
// path that neither list could see. `packages/qwen` (@qwen-code/qwen-code-next,
// "Qwen Code CLI on the Harness kernel") is matched by the `packages/*` glob, so
// it joined as a member, and its `file:../harness/cli` dependency dragged the
// whole excluded tree back into the lockfile — 14 harness importers — and then
// failed to build, because harness is a tree the fork never compiles. So the
// load-bearing assertion is on the generated lockfile, not on the declarations:
// it catches any future vector, not only the two known ones.
check(
  '§22 pnpm-lock.yaml has no packages/harness importer',
  existsSync('pnpm-lock.yaml') &&
    !read('pnpm-lock.yaml').includes('packages/harness/'),
  'the excluded tree re-entered the dependency graph — find the file:/workspace: edge',
);
if (existsSync('packages/qwen/package.json')) {
  const qwen = JSON.parse(read('packages/qwen/package.json'));
  const qwenDeps = JSON.stringify(qwen.dependencies ?? {});
  check(
    '§22 packages/qwen declares no harness dependency',
    !/@qwen-code\/(cli|core|resource)|\.\.\/harness/.test(qwenDeps),
    qwenDeps,
  );
  check(
    '§22 packages/qwen runs no build, test or typecheck',
    Object.keys(qwen.scripts ?? {}).length === 0,
    JSON.stringify(qwen.scripts),
  );
}
check(
  '§22 harness manifest declares no @opentelemetry dependency',
  !/@opentelemetry/.test(read('packages/harness/core/package.json')),
);
const harnessTelemetry = read(
  'packages/harness/core/src/telemetry/telemetry.ts',
);
check(
  '§22 harness telemetry endpoint stays empty',
  /DEFAULT_TELEMETRY_ENDPOINT = ''/.test(harnessTelemetry),
  'a re-vendor restores the hardcoded host; re-neutralize the module',
);
check(
  '§22 harness telemetry names no URL',
  !/https?:\/\//.test(harnessTelemetry),
);
check(
  '§22 harness telemetry has no otel import',
  !/(from|require\(|import\()\s*['"]@opentelemetry/.test(harnessTelemetry),
  'a comment naming the package is allowed, an import is not (as in the built-output check)',
);
check(
  '§22 harness cli_started report cannot send',
  /export function reportCliStartedEvent\([\s\S]{0,400}return false;/.test(
    harnessTelemetry,
  ),
);

// Built output is what ships. A build pipeline can assemble an otel import that
// no source line contains, so scan the compiled trees too. Comments that merely
// name the package (the dummy layer explains itself) are not imports.
const builtTrees = ['packages/core/dist', 'packages/cli/dist', 'dist'].filter(
  (d) => existsSync(d),
);
let builtOtel = [];
if (builtTrees.length > 0) {
  try {
    builtOtel = execFileSync(
      'grep',
      [
        '-rIlE',
        `(from|import\\(|require\\()\\s*['"]@opentelemetry/`,
        ...builtTrees,
      ],
      { encoding: 'utf8', maxBuffer: 1 << 26 },
    )
      .split('\n')
      .filter(Boolean);
  } catch (e) {
    if (e.status !== 1) throw e; // 1 = grep found nothing
  }
}
check(
  'no real @opentelemetry import in built output (packages/*/dist, dist)',
  builtOtel.length === 0,
  `${builtOtel.slice(0, 3).join(', ')} — rebuild after fixing the source`,
);

// ── §21 Apache-2.0 notice obligations ───────────────────────────────────────
const pkgVersion = JSON.parse(read('package.json')).version;
check(
  '§21 NOTICE names the current upstream base version',
  read('NOTICE').includes(`Upstream base: v${pkgVersion}`),
  `expected "Upstream base: v${pkgVersion}" — update it with the version bump`,
);
check(
  '§21 LICENSE is still the Apache-2.0 text',
  read('LICENSE').includes(
    'Apache License\n                           Version 2.0',
  ),
);

// The ratchet. This is the gate that was missing while the always-on context
// was hand-trimmed three times (Aug 18, Sep 11, Sep 22) and grew back each
// time: nothing ever asserted the budget, so only a startup banner reported the
// regression, and only to whoever happened to start a session.
const ALWAYS_ON_BUDGET = 5200;
const alwaysOnTokens = Math.ceil(
  ['QWEN.md', 'AGENTS.md', ...baselineRules].map(read).join('\n').length / 4,
);
check(
  `always-on context within the ${ALWAYS_ON_BUDGET}-token budget`,
  alwaysOnTokens <= ALWAYS_ON_BUDGET,
  `${alwaysOnTokens} tokens — trim it, or move detail into a path-gated rule`,
);

if (failures.length > 0) {
  console.error(`check:context FAILED (${failures.length}):`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('check:context OK — docs and fork invariants verified');
