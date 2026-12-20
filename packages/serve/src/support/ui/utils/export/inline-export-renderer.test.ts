/**
 * @license
 * Copyright 2025 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

// [no-telemetry fork] NO_TELEMETRY_GUIDELINES.md §23.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXPORT_TRANSCRIPT_HTML_TEMPLATE } from '@qwen-code/web-templates';
import { inlineExportRenderer } from './inline-export-renderer.js';

const assetsDir = fileURLToPath(
  new URL(
    '../../../../../../web-templates/src/export-html/dist/',
    import.meta.url,
  ),
);

describe('inlineExportRenderer', () => {
  it('inlines exactly the renderer bytes the template pins and drops every remote tag', () => {
    const template = EXPORT_TRANSCRIPT_HTML_TEMPLATE.replaceAll(
      '__EXPORT_NONCE__',
      'n0nce',
    );
    expect(template).toMatch(/src="https:/);

    const html = inlineExportRenderer(template);

    const js = readFileSync(
      `${assetsDir}export-transcript-document.js`,
      'utf8',
    );
    const css = readFileSync(
      `${assetsDir}export-transcript-document.css`,
      'utf8',
    );
    expect(html).toContain(
      `<script nonce="n0nce" id="transcript-renderer">${js}</script>`,
    );
    expect(html).toContain(
      `<style nonce="n0nce" id="transcript-stylesheet">${css}</style>`,
    );
    const markup = html.replace(js, '').replace(css, '');
    expect(markup).not.toMatch(/\b(?:src|href)="https?:/);
    expect(markup).not.toContain('integrity=');
  });

  it('refuses local bytes that do not match the pinned integrity', () => {
    const html =
      '<link rel="stylesheet" nonce="n" id="transcript-stylesheet" integrity="sha384-AAAA" href="https://cdn.example/a.css" />' +
      '<script nonce="n" id="transcript-renderer" integrity="sha384-BBBB" src="https://cdn.example/a.js"></script>';
    expect(() => inlineExportRenderer(html)).toThrow(
      /does not match the export template's integrity/,
    );
  });

  it('refuses a template without renderer tags instead of exporting a broken file', () => {
    expect(() => inlineExportRenderer('<html></html>')).toThrow(
      'Export HTML template is missing its renderer tags.',
    );
  });
});
