/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { createContext, useContext, useMemo } from 'react';

export interface ImageProxyConfig {
  baseUrl?: string;
  token?: string;
  fetch?: typeof globalThis.fetch;
  pageOriginToken?: string;
}

export interface ResolvedImageProxyTarget {
  requestUrl: string;
  token?: string;
  fetch?: typeof globalThis.fetch;
  fetchAsBlob: boolean;
}

// [no-telemetry fork] NO_TELEMETRY_GUIDELINES.md §26: proxy resolution is
// inert. Remote images use the existing fallback and never invoke this helper.
export const ImageProxyContext = createContext<ImageProxyConfig | undefined>(
  undefined,
);

export function useImageProxyConfig(): ImageProxyConfig | undefined {
  return useContext(ImageProxyContext);
}

function resolveAgainstPage(
  baseUrl: string | undefined,
): { pageUrl: URL; targetUrl: URL } | undefined {
  const trimmed = baseUrl?.trim();
  if (!trimmed || typeof window === 'undefined') return undefined;
  try {
    const pageUrl = new URL(window.location.href);
    const targetUrl = new URL(trimmed, pageUrl.href);
    return { pageUrl, targetUrl };
  } catch {
    return undefined;
  }
}

function isSameOriginAsPage(baseUrl: string | undefined): boolean {
  const pair = resolveAgainstPage(baseUrl);
  if (!pair) return true;
  return pair.targetUrl.origin === pair.pageUrl.origin;
}

export function isSameSiteOrigin(
  pageHref: string,
  baseUrl: string | undefined,
): boolean {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return true;
  try {
    const pageUrl = new URL(pageHref);
    const targetUrl = new URL(trimmed, pageUrl.href);
    return (
      targetUrl.protocol === pageUrl.protocol &&
      targetUrl.hostname === pageUrl.hostname
    );
  } catch {
    return true;
  }
}

function extractInheritedPageOriginToken(
  inherited: ImageProxyConfig | undefined,
): string | undefined {
  if (!inherited) return undefined;
  if (inherited.pageOriginToken?.trim()) {
    return inherited.pageOriginToken.trim();
  }
  if (isSameOriginAsPage(inherited.baseUrl) && inherited.token?.trim()) {
    return inherited.token.trim();
  }
  return undefined;
}

export function useMergedImageProxyConfig(
  baseUrl?: string,
  token?: string,
  fetch?: typeof globalThis.fetch,
): ImageProxyConfig | undefined {
  const inherited = useImageProxyConfig();
  return useMemo<ImageProxyConfig | undefined>(() => {
    const inheritedPageToken = extractInheritedPageOriginToken(inherited);
    if (baseUrl || token || fetch) {
      const pageOriginToken = isSameOriginAsPage(baseUrl)
        ? token?.trim() || inheritedPageToken
        : inheritedPageToken;
      if (
        inherited &&
        inherited.baseUrl === baseUrl &&
        inherited.token === token &&
        inherited.fetch === fetch &&
        inherited.pageOriginToken === pageOriginToken
      ) {
        return inherited;
      }
      return { baseUrl, token, fetch, pageOriginToken };
    }
    return inherited;
  }, [baseUrl, fetch, inherited, token]);
}

export function resolveImageProxyRequestUrl(
  src: string,
  _baseUrl?: string,
): string {
  return src;
}

export function resolveImageProxyTarget(
  src: string,
  _config: ImageProxyConfig | undefined,
): ResolvedImageProxyTarget {
  return {
    requestUrl: src,
    fetchAsBlob: false,
  };
}
