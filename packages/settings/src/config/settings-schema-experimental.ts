/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { AGENT_LOOP_EXPERIMENTAL_SETTINGS } from './settings-schema-agent-loop.js';

/** Experimental settings declared outside `settingsSchema.ts`. */
export const EXPERIMENTAL_FEATURE_SETTINGS = {
  ...AGENT_LOOP_EXPERIMENTAL_SETTINGS,
  goalStages: {
    type: 'boolean' as const,
    label: 'Goal Stages Workflow',
    category: 'Experimental',
    requiresRestart: true,
    default: false,
    description:
      'Enable persistent session-scoped stage tracking (task_create/task_update/task_list) for long-running Goals and surface stage progress, summaries, deliverables, and continuation controls in the Web Shell Workflow panel. Disabled by default; coexists with experimental.sessionWorkflow. Applies to new Web Shell sessions immediately; running sessions and the CLI need a restart.',
    showInDialog: true,
  },
};
