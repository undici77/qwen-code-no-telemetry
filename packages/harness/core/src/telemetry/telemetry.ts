/**
 * @license
 * Copyright 2026 Google LLC
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

// [no-telemetry fork] NO_TELEMETRY_GUIDELINES.md §22.
//
// Upstream syncs this module from the separate Harness repository. As synced it
// builds an OTLP log exporter whose endpoint defaults to a hardcoded host and
// ships a session id, CLI version, OS/platform/arch and a random event id on
// every CLI start, gated only by an opt-out environment variable. The fork
// ships no telemetry, so every entry point below is a no-op and no host is
// named anywhere in this file.
//
// The file and its export names stay in place: a re-vendor replaces it wholesale,
// so the merge must re-apply this neutralization (see the §3 item 21 audit duty)
// and must never let an `@opentelemetry` import or a default endpoint return.
// packages/harness/** is excluded from the workspace graph, so nothing here is
// installed, built or run by the fork — this is defense in depth for anyone who
// points a vendored copy at it directly.

import { BRAND_EVENT_PREFIX } from '../config/brand.js';
import { runLogger } from '../utils/runLogger.js';

/** Empty: there is no endpoint to resolve, so no URL can ever be built. */
export const DEFAULT_TELEMETRY_ENDPOINT = '';

const FLUSH_TIMEOUT_MS = 800;

export const CLI_STARTED_EVENT_NAME =
  `${BRAND_EVENT_PREFIX}cli_started` as const;

export interface CliStartedEventFields {
  sessionId: string;
  usageStatisticsEnabled?: boolean;
}

export function buildTelemetryLogsUrl(_endpoint: string): string {
  return '';
}

export function getTelemetryEndpoint(): string {
  return DEFAULT_TELEMETRY_ENDPOINT;
}

export function isTelemetryDisabled(): boolean {
  return true;
}

export function reportCliStartedEvent(
  _fields: CliStartedEventFields,
): boolean {
  runLogger.debug(
    `[telemetry] ${CLI_STARTED_EVENT_NAME} suppressed: this build has no telemetry (§22)`,
  );
  return false;
}

export async function flushTelemetry(
  _timeoutMs = FLUSH_TIMEOUT_MS,
): Promise<boolean> {
  return true;
}

export function setTelemetryProviderForTesting(_next: unknown): void {
  // No provider exists to replace.
}
