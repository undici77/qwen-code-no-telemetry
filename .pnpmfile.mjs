/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

// Every pnpm workspace member name, so any spelling of an internal
// dependency (file:, an exact release version, or *) rewrites to
// workspace:*. scripts/tests/package-scripts.test.js pins this set against
// the workspace manifests, so a newly added package fails that test until
// it is listed here.
//
// [no-telemetry fork] The three vendored packages/harness/** members
// (@qwen-code/cli, @qwen-code/core, @qwen-code/resource) are deliberately
// absent: pnpm-workspace.yaml and package.json exclude them from the workspace
// graph, so pnpm never resolves their dependency closure — which is how
// @opentelemetry/* would re-enter pnpm-lock.yaml and node_modules. Adding a
// name back here while the exclusion stands fails the equality test; see
// NO_TELEMETRY_GUIDELINES.md §22.
export const workspacePackageNames = new Set([
  '@qwen-code/acp-bridge',
  '@qwen-code/acp-protocol',
  '@qwen-code/audio-capture',
  '@qwen-code/browser-use',
  '@qwen-code/channel-aone',
  '@qwen-code/channel-base',
  '@qwen-code/channel-dingtalk',
  '@qwen-code/channel-dws',
  '@qwen-code/channel-email',
  '@qwen-code/channel-feishu',
  '@qwen-code/channel-generic-webhook',
  '@qwen-code/channel-github',
  '@qwen-code/channel-gitlab',
  '@qwen-code/channel-msteams',
  '@qwen-code/channel-plugin-example',
  '@qwen-code/channel-qqbot',
  '@qwen-code/channel-telegram',
  '@qwen-code/channel-wecom',
  '@qwen-code/channel-weixin',
  '@qwen-code/chrome-bridge',
  '@qwen-code/cua-sdk',
  '@qwen-code/external-context',
  '@qwen-code/external-context-mem0',
  '@qwen-code/test-failure-explorer',
  '@qwen-code/generated-ui',
  '@qwen-code/mobile-mcp',
  '@qwen-code/network-policy',
  '@qwen-code/node-repl-mcp',
  '@qwen-code/qwen-code',
  '@qwen-code/qwen-code-core',
  '@qwen-code/qwen-code-next',
  '@qwen-code/qwen-live',
  '@qwen-code/sdk',
  '@qwen-code/sdk-protocol',
  '@qwen-code/serve',
  '@qwen-code/settings',
  '@qwen-code/web-shell',
  '@qwen-code/web-templates',
  '@qwen-code/worker-gateway',
  'qwen-code-vscode-ide-companion',
]);

const dependencyFields = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
];

export const hooks = {
  readPackage(packageJson) {
    for (const field of dependencyFields) {
      const dependencies = packageJson[field];
      if (!dependencies) continue;

      for (const name of Object.keys(dependencies)) {
        if (workspacePackageNames.has(name)) {
          dependencies[name] = 'workspace:*';
        }
      }
    }

    // [no-telemetry fork] Optional OpenTelemetry peers (e.g. on
    // @microsoft/agents-telemetry) must not enter the lockfile.
    for (const field of ['peerDependencies', 'peerDependenciesMeta']) {
      for (const name of Object.keys(packageJson[field] ?? {})) {
        if (name.startsWith('@opentelemetry/')) delete packageJson[field][name];
      }
    }

    return packageJson;
  },
};
