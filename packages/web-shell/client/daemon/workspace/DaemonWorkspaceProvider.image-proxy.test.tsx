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
import { TranscriptRenderModeProvider } from '../../transcriptRenderMode';
import { Markdown } from '../../components/messages/Markdown';
import { useImageProxyConfig } from '../../components/messages/image-proxy-auth';
import { DaemonWorkspaceProvider } from './DaemonWorkspaceProvider';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => {
  vi.restoreAllMocks();
});

it('does not invoke a configured custom fetch for Markdown images', async () => {
  const customFetch = vi.fn();
  let observedConfig: ReturnType<typeof useImageProxyConfig>;
  function Probe() {
    observedConfig = useImageProxyConfig();
    return createElement(Markdown, {
      content: '![shot](https://example.com/a.png)',
    });
  }

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        DaemonWorkspaceProvider,
        {
          baseUrl: 'https://daemon.example:4170',
          token: 'serve-secret-token',
          autoConnect: false,
          fetch: customFetch,
        },
        createElement(
          I18nProvider,
          { language: 'en' },
          createElement(
            TranscriptRenderModeProvider,
            { value: 'interactive' },
            createElement(Probe),
          ),
        ),
      ),
    );
  });

  expect(observedConfig).toEqual({
    baseUrl: 'https://daemon.example:4170',
    token: 'serve-secret-token',
    fetch: customFetch,
    pageOriginToken: undefined,
  });
  expect(customFetch).not.toHaveBeenCalled();
  expect(container.querySelector('img')?.getAttribute('src')).toBe(
    `/image-proxy?url=${encodeURIComponent('https://example.com/a.png')}`,
  );

  act(() => root.unmount());
  container.remove();
});
