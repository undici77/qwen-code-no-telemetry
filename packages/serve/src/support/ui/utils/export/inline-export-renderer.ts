/**
 * @license
 * Copyright 2025 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

// [no-telemetry fork] NO_TELEMETRY_GUIDELINES.md §23. Upstream's export
// template loads its renderer JS/CSS from a CDN when the exported file is
// opened, which tells that host the viewer's IP and when the export was read.
// This replaces both remote tags with the same bytes, read from the renderer
// files the build ships and verified against the template's own SRI digests,
// so an exported HTML file opens without any network request. Never fall back
// to the remote URL.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const JS_FILE = 'export-transcript-document.js';
const CSS_FILE = 'export-transcript-document.css';
const STYLESHEET_TAG = /<link\b[^>]*\bid="transcript-stylesheet"[^>]*>/;
const RENDERER_TAG =
  /<script\b[^>]*\bid="transcript-renderer"[^>]*>\s*<\/script>/;
// Sequences that would end or re-open the inline element early.
const UNSAFE_IN_SCRIPT = /<\/script|<!--/i;
const UNSAFE_IN_STYLE = /<\/style/i;

const verifiedAssets = new Map<string, string>();

function resolveRendererDir(): string {
  const selfDir = path.dirname(fileURLToPath(import.meta.url));
  const hasAssets = (dir: string): boolean =>
    existsSync(path.join(dir, JS_FILE)) && existsSync(path.join(dir, CSS_FILE));
  // Bundled: the files sit beside dist/cli.js, one level above dist/chunks/.
  const bundleDir =
    path.basename(selfDir) === 'chunks' ? path.dirname(selfDir) : selfDir;
  if (hasAssets(bundleDir)) return bundleDir;
  let dir = selfDir;
  for (let i = 0; i < 10; i++) {
    const candidate = path.join(
      dir,
      'packages',
      'web-templates',
      'src',
      'export-html',
      'dist',
    );
    if (hasAssets(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    'HTML export renderer assets not found; run a full `npm run build`.',
  );
}

function attribute(tag: string, name: string): string {
  const value = tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
  if (!value) {
    throw new Error(`Export HTML renderer tag is missing ${name}.`);
  }
  return value;
}

function readVerifiedAsset(
  file: string,
  integrity: string,
  unsafe: RegExp,
): string {
  const cached = verifiedAssets.get(integrity);
  if (cached !== undefined) return cached;
  const bytes = readFileSync(path.join(resolveRendererDir(), file));
  const digest = `sha384-${createHash('sha384').update(bytes).digest('base64')}`;
  if (digest !== integrity) {
    throw new Error(
      `Local ${file} does not match the export template's integrity; rebuild.`,
    );
  }
  const text = bytes.toString('utf8');
  if (unsafe.test(text)) {
    throw new Error(`${file} cannot be inlined: it contains ${unsafe}.`);
  }
  verifiedAssets.set(integrity, text);
  return text;
}

function replaceOnce(html: string, pattern: RegExp, replacement: string) {
  const match = pattern.exec(html);
  if (!match) {
    throw new Error(`Export HTML template is missing ${pattern}.`);
  }
  return (
    html.slice(0, match.index) +
    replacement +
    html.slice(match.index + match[0].length)
  );
}

/** Inlines the renderer stylesheet and script into a rendered export. */
export function inlineExportRenderer(html: string): string {
  const link = STYLESHEET_TAG.exec(html)?.[0];
  const script = RENDERER_TAG.exec(html)?.[0];
  if (!link || !script) {
    throw new Error('Export HTML template is missing its renderer tags.');
  }
  const css = readVerifiedAsset(
    CSS_FILE,
    attribute(link, 'integrity'),
    UNSAFE_IN_STYLE,
  );
  const js = readVerifiedAsset(
    JS_FILE,
    attribute(script, 'integrity'),
    UNSAFE_IN_SCRIPT,
  );
  // The script follows the stylesheet, so replacing it first means neither
  // pattern is ever matched against inlined bytes.
  const withScript = replaceOnce(
    html,
    RENDERER_TAG,
    `<script nonce="${attribute(script, 'nonce')}" id="transcript-renderer">${js}</script>`,
  );
  return replaceOnce(
    withScript,
    STYLESHEET_TAG,
    `<style nonce="${attribute(link, 'nonce')}" id="transcript-stylesheet">${css}</style>`,
  );
}
