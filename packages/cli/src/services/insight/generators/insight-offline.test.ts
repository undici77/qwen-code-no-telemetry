/**
 * @license
 * Copyright 2025 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

// [no-telemetry fork] NO_TELEMETRY_GUIDELINES.md §24.

import { describe, expect, it } from 'vitest';
import { INSIGHT_JS } from '@qwen-code/web-templates';
import { TemplateRenderer } from './TemplateRenderer.js';
import type { InsightData } from '../types/StaticInsightTypes.js';

describe('insight report offline', () => {
  it('loads no script, stylesheet or other resource by URL', async () => {
    const html = await new TemplateRenderer().renderInsightHTML({
      heatmap: {},
      currentStreak: 0,
      longestStreak: 0,
      longestWorkDate: null,
      longestWorkDuration: 0,
      activeHours: {},
      latestActiveTime: null,
    } as InsightData);
    const markup = html.replace(INSIGHT_JS, '');

    expect(markup).not.toMatch(/\b(?:src|href)=["']?(?:https?:)?\/\//);
    expect(markup).not.toMatch(/unpkg|jsdelivr/);
  });

  it('bundles React and html2canvas into an app script safe to inline', () => {
    expect(INSIGHT_JS).toContain('react.transitional.element');
    expect(INSIGHT_JS).toContain('window.html2canvas');
    expect(INSIGHT_JS).not.toMatch(/<\/script|<!--/i);
  });
});
