/**
 * @license
 * Copyright 2025 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

// [no-telemetry fork] NO_TELEMETRY_GUIDELINES.md §24. Upstream's report pulls
// React, ReactDOM, Chart.js and html2canvas from CDNs when it is opened. React
// is bundled through vite.config.mjs, Chart.js is unused, and html2canvas is
// bundled here for "Share as Card", which reads it from window at click time.
import html2canvas from 'html2canvas';
import './App';

window.html2canvas = html2canvas;
