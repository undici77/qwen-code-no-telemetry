/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  parseTurnTimingMeta,
  serializeTurnTimingSnapshot,
} from './turn-timing.js';
import {
  clearTurnTimingsForTesting,
  type TurnTimingSnapshot,
} from '../core/turn-timing-tracker.js';

describe('turn-timing wire meta contract', () => {
  afterEach(() => {
    clearTurnTimingsForTesting();
  });

  it('serializes and round-trips complete and incomplete snapshots cleanly', () => {
    const completeSnapshot: TurnTimingSnapshot = {
      promptId: 'p-1',
      status: 'ok',
      startedAtEpochMs: 1_700_000_000_000,
      report: {
        status: 'complete',
        durations: {
          durationMs: 420,
          samplingMs: 150,
          retryBackoffMs: 40,
          compactionMs: 30,
          autoReviewMs: 20,
          userWaitMs: 60,
          toolsMs: 100,
          overheadMs: 15,
          unknownMs: 5,
        },
      },
      milestones: {
        ttftMs: 80,
        firstVisibleTextMs: 110,
        firstToolStartMs: 200,
      },
    };
    const serialized = serializeTurnTimingSnapshot(completeSnapshot);
    expect(serialized).toEqual({
      status: 'complete',
      outcome: 'ok',
      durationMs: 420,
      durations: {
        samplingMs: 150,
        retryBackoffMs: 40,
        compactionMs: 30,
        autoReviewMs: 20,
        userWaitMs: 60,
        toolsMs: 100,
        overheadMs: 15,
        unknownMs: 5,
      },
      milestones: {
        ttftMs: 80,
        firstVisibleTextMs: 110,
        firstToolStartMs: 200,
      },
    });
    expect(parseTurnTimingMeta(serialized)).toEqual(serialized);

    const incompleteSnapshot: TurnTimingSnapshot = {
      promptId: 'p-2',
      status: 'cancelled',
      startedAtEpochMs: 1_700_000_000_000,
      report: {
        status: 'incomplete',
        durationMs: 90,
        reasons: ['unattributed_tool_batch', 'forced_teardown'],
      },
      milestones: {},
    };
    const serializedInc = serializeTurnTimingSnapshot(incompleteSnapshot);
    expect(serializedInc).toEqual({
      status: 'incomplete',
      outcome: 'cancelled',
      durationMs: 90,
      incompleteReasons: ['unattributed_tool_batch', 'forced_teardown'],
    });
    expect(parseTurnTimingMeta(serializedInc)).toEqual(serializedInc);

    const disabledSnapshot: TurnTimingSnapshot = {
      promptId: 'p-3',
      status: 'ok',
      startedAtEpochMs: 0,
      report: { status: 'disabled' },
      milestones: {},
    };
    expect(serializeTurnTimingSnapshot(disabledSnapshot)).toBeUndefined();
  });

  it('rejects malformed, out-of-bounds, unknown-reason, or missing-field wire payloads', () => {
    const validComplete = {
      status: 'complete',
      outcome: 'ok',
      durationMs: 100,
      durations: {
        samplingMs: 50,
        retryBackoffMs: 0,
        compactionMs: 0,
        autoReviewMs: 0,
        userWaitMs: 0,
        toolsMs: 40,
        overheadMs: 10,
        unknownMs: 0,
      },
    };
    expect(parseTurnTimingMeta(validComplete)).toEqual(validComplete);

    expect(parseTurnTimingMeta(null)).toBeUndefined();
    expect(parseTurnTimingMeta([])).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, status: 'bogus' }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, outcome: 'bogus' }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, durationMs: -1 }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, durationMs: Number.NaN }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        ...validComplete,
        durationMs: 8 * 24 * 60 * 60 * 1000,
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        ...validComplete,
        durations: { ...validComplete.durations, toolsMs: -5 },
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, durations: undefined }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, milestones: { ttftMs: -1 } }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({ ...validComplete, milestones: { ttftMs: 101 } }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        ...validComplete,
        milestones: { firstVisibleTextMs: 101 },
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        ...validComplete,
        milestones: { firstToolStartMs: 101 },
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        ...validComplete,
        durations: { ...validComplete.durations, samplingMs: 90, toolsMs: 50 },
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        status: 'incomplete',
        outcome: 'error',
        durationMs: 50,
        incompleteReasons: [],
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        status: 'incomplete',
        outcome: 'error',
        durationMs: 50,
        incompleteReasons: ['unknown_evil_reason'],
      }),
    ).toBeUndefined();
    expect(
      parseTurnTimingMeta({
        status: 'incomplete',
        outcome: 'error',
        durationMs: 50,
        incompleteReasons: new Array(9).fill('forced_teardown'),
      }),
    ).toBeUndefined();
  });
});
