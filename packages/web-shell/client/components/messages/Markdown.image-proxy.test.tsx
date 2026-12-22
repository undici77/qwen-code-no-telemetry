/**
 * @vitest-environment jsdom
 */
/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import {
  TranscriptRenderModeProvider,
  type TranscriptRenderMode,
} from '../../transcriptRenderMode';
import {
  ImageProxyContext,
  type ImageProxyConfig,
} from './image-proxy-auth';
import { Markdown } from './Markdown';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => {
  vi.restoreAllMocks();
});

function renderMd(
  content: string,
  mode: TranscriptRenderMode = 'interactive',
  proxyConfig?: ImageProxyConfig,
) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const inner = createElement(
    TranscriptRenderModeProvider,
    { value: mode },
    createElement(Markdown, { content }),
  );
  const wrapped =
    proxyConfig !== undefined
      ? createElement(
          ImageProxyContext.Provider,
          { value: proxyConfig },
          inner,
        )
      : inner;
  act(() => {
    root.render(createElement(I18nProvider, { language: 'en' }, wrapped));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

it('uses the legacy same-origin fallback without an authenticated fetch', () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const { container, unmount } = renderMd(
    '![shot](https://example.com/a.png)',
    'interactive',
    { baseUrl: window.location.origin, token: 'secret-token' },
  );
  const img = container.querySelector('img');
  expect(img?.getAttribute('src')).toBe(
    `/image-proxy?url=${encodeURIComponent('https://example.com/a.png')}`,
  );
  expect(fetchSpy).not.toHaveBeenCalled();
  unmount();
});

it('leaves remote image URLs untouched in readonly transcript mode', () => {
  const { container, unmount } = renderMd(
    '![shot](https://example.com/a.png)',
    'readonly',
  );
  expect(container.querySelector('img')?.getAttribute('src')).toBe(
    'https://example.com/a.png',
  );
  unmount();
});
