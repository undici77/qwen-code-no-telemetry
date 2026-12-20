/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncompleteReason } from '../core/turn-critical-path.js';
import type {
  TurnTimingMilestones,
  TurnTimingSnapshot,
  TurnTimingStatus,
} from '../core/turn-timing-tracker.js';
import { SERVICE_NAME } from './constants.js';

export const TURN_TIMING_REQUEST_META_KEY = 'qwen.includeTurnTiming';
export const TURN_TIMING_META_KEY = 'qwen.turnTiming';

export const TURN_CRITICAL_PATH_CAPTURE = `${SERVICE_NAME}.turn.critical_path.capture`;
export const TURN_CRITICAL_PATH_DURATION = `${SERVICE_NAME}.turn.critical_path.duration`;
export const TURN_CRITICAL_PATH_COMPONENT = `${SERVICE_NAME}.turn.critical_path.component`;
export const TURN_MILESTONE_LATENCY = `${SERVICE_NAME}.turn.milestone`;

const MAX_TURN_TIMING_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_INCOMPLETE_REASONS = 8;

const VALID_OUTCOMES: ReadonlySet<TurnTimingStatus> = new Set([
  'ok',
  'error',
  'cancelled',
]);

const VALID_INCOMPLETE_REASONS: ReadonlySet<IncompleteReason> = new Set([
  'missing_turn_start',
  'unattributed_tool_batch',
  'streaming_dispatch_unattributed',
  'code_mode_nested_concurrency',
  'forced_teardown',
]);

export interface TurnTimingComponentDurationsMeta {
  readonly samplingMs: number;
  readonly retryBackoffMs: number;
  readonly compactionMs: number;
  readonly autoReviewMs: number;
  readonly userWaitMs: number;
  readonly toolsMs: number;
  readonly overheadMs: number;
  readonly unknownMs: number;
}

/**
 * Bounded, wire-safe turn critical-path timing summary carried on
 * `PromptResponse._meta['qwen.turnTiming']` between ACP child and daemon host.
 */
export interface TurnTimingMetaSummary {
  readonly status: 'complete' | 'incomplete';
  readonly outcome: TurnTimingStatus;
  readonly durationMs: number;
  readonly durations?: TurnTimingComponentDurationsMeta;
  readonly incompleteReasons?: readonly IncompleteReason[];
  readonly milestones?: TurnTimingMilestones;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function readBoundedMs(value: unknown): number | undefined {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > MAX_TURN_TIMING_MS
  ) {
    return undefined;
  }
  return Math.trunc(value);
}

/**
 * Converts a finalized {@link TurnTimingSnapshot} into a bounded wire payload.
 * Returns `undefined` when reporting is disabled.
 */
export function serializeTurnTimingSnapshot(
  snapshot: TurnTimingSnapshot,
): TurnTimingMetaSummary | undefined {
  if (snapshot.report.status === 'disabled') {
    return undefined;
  }
  const milestones: TurnTimingMilestones | undefined =
    snapshot.milestones.ttftMs !== undefined ||
    snapshot.milestones.firstVisibleTextMs !== undefined ||
    snapshot.milestones.firstToolStartMs !== undefined
      ? {
          ...(snapshot.milestones.ttftMs !== undefined
            ? { ttftMs: snapshot.milestones.ttftMs }
            : {}),
          ...(snapshot.milestones.firstVisibleTextMs !== undefined
            ? { firstVisibleTextMs: snapshot.milestones.firstVisibleTextMs }
            : {}),
          ...(snapshot.milestones.firstToolStartMs !== undefined
            ? { firstToolStartMs: snapshot.milestones.firstToolStartMs }
            : {}),
        }
      : undefined;

  if (snapshot.report.status === 'incomplete') {
    return {
      status: 'incomplete',
      outcome: snapshot.status,
      durationMs: snapshot.report.durationMs,
      incompleteReasons: [...snapshot.report.reasons].slice(
        0,
        MAX_INCOMPLETE_REASONS,
      ),
      ...(milestones ? { milestones } : {}),
    };
  }

  const d = snapshot.report.durations;
  return {
    status: 'complete',
    outcome: snapshot.status,
    durationMs: d.durationMs,
    durations: {
      samplingMs: d.samplingMs,
      retryBackoffMs: d.retryBackoffMs,
      compactionMs: d.compactionMs,
      autoReviewMs: d.autoReviewMs,
      userWaitMs: d.userWaitMs,
      toolsMs: d.toolsMs,
      overheadMs: d.overheadMs,
      unknownMs: d.unknownMs,
    },
    ...(milestones ? { milestones } : {}),
  };
}

/**
 * Strictly validates an untrusted `_meta['qwen.turnTiming']` payload.
 * Returns a clean copy or `undefined` if any field is invalid or out of bounds.
 */
export function parseTurnTimingMeta(
  raw: unknown,
): TurnTimingMetaSummary | undefined {
  if (!isPlainObject(raw)) return undefined;

  const status = raw['status'];
  if (status !== 'complete' && status !== 'incomplete') return undefined;

  const outcome = raw['outcome'];
  if (
    typeof outcome !== 'string' ||
    !VALID_OUTCOMES.has(outcome as TurnTimingStatus)
  ) {
    return undefined;
  }

  const durationMs = readBoundedMs(raw['durationMs']);
  if (durationMs === undefined) return undefined;

  let milestones: TurnTimingMilestones | undefined;
  if (raw['milestones'] !== undefined) {
    if (!isPlainObject(raw['milestones'])) return undefined;
    const rawM = raw['milestones'];
    const parsedM: {
      ttftMs?: number;
      firstVisibleTextMs?: number;
      firstToolStartMs?: number;
    } = {};
    if (rawM['ttftMs'] !== undefined) {
      const v = readBoundedMs(rawM['ttftMs']);
      if (v === undefined || v > durationMs) return undefined;
      parsedM.ttftMs = v;
    }
    if (rawM['firstVisibleTextMs'] !== undefined) {
      const v = readBoundedMs(rawM['firstVisibleTextMs']);
      if (v === undefined || v > durationMs) return undefined;
      parsedM.firstVisibleTextMs = v;
    }
    if (rawM['firstToolStartMs'] !== undefined) {
      const v = readBoundedMs(rawM['firstToolStartMs']);
      if (v === undefined || v > durationMs) return undefined;
      parsedM.firstToolStartMs = v;
    }
    if (
      parsedM.ttftMs !== undefined ||
      parsedM.firstVisibleTextMs !== undefined ||
      parsedM.firstToolStartMs !== undefined
    ) {
      milestones = parsedM;
    }
  }

  if (status === 'incomplete') {
    const rawReasons = raw['incompleteReasons'];
    if (
      !Array.isArray(rawReasons) ||
      rawReasons.length === 0 ||
      rawReasons.length > MAX_INCOMPLETE_REASONS
    ) {
      return undefined;
    }
    const deduped: IncompleteReason[] = [];
    const seen = new Set<IncompleteReason>();
    for (const item of rawReasons) {
      if (
        typeof item !== 'string' ||
        !VALID_INCOMPLETE_REASONS.has(item as IncompleteReason)
      ) {
        return undefined;
      }
      const reason = item as IncompleteReason;
      if (!seen.has(reason)) {
        seen.add(reason);
        deduped.push(reason);
      }
    }
    return {
      status: 'incomplete',
      outcome: outcome as TurnTimingStatus,
      durationMs,
      incompleteReasons: deduped,
      ...(milestones ? { milestones } : {}),
    };
  }

  const rawDurations = raw['durations'];
  if (!isPlainObject(rawDurations)) return undefined;
  const samplingMs = readBoundedMs(rawDurations['samplingMs']);
  const retryBackoffMs = readBoundedMs(rawDurations['retryBackoffMs']);
  const compactionMs = readBoundedMs(rawDurations['compactionMs']);
  const autoReviewMs = readBoundedMs(rawDurations['autoReviewMs']);
  const userWaitMs = readBoundedMs(rawDurations['userWaitMs']);
  const toolsMs = readBoundedMs(rawDurations['toolsMs']);
  const overheadMs = readBoundedMs(rawDurations['overheadMs']);
  const unknownMs = readBoundedMs(rawDurations['unknownMs']);
  if (
    samplingMs === undefined ||
    retryBackoffMs === undefined ||
    compactionMs === undefined ||
    autoReviewMs === undefined ||
    userWaitMs === undefined ||
    toolsMs === undefined ||
    overheadMs === undefined ||
    unknownMs === undefined
  ) {
    return undefined;
  }
  const leafSum =
    samplingMs +
    retryBackoffMs +
    compactionMs +
    autoReviewMs +
    userWaitMs +
    toolsMs +
    overheadMs +
    unknownMs;
  if (leafSum > durationMs) {
    return undefined;
  }

  return {
    status: 'complete',
    outcome: outcome as TurnTimingStatus,
    durationMs,
    durations: {
      samplingMs,
      retryBackoffMs,
      compactionMs,
      autoReviewMs,
      userWaitMs,
      toolsMs,
      overheadMs,
      unknownMs,
    },
    ...(milestones ? { milestones } : {}),
  };
}

export function initializeTurnTimingMetrics(): void {}

export function recordTurnTimingMetrics(_snapshot: TurnTimingSnapshot): void {}

export function resetTurnTimingMetricsForTesting(): void {}
