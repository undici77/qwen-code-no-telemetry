/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { BridgeOptions } from './acp-session-bridge.js';
import { getServeAppLifecycle } from './serve-app-lifecycle.js';

vi.mock('./idle-acp-reclamation.js', () => ({
  createIdleAcpReclaimer: () => vi.fn(),
  createIdleAcpReclamation: () => ({
    reclaim: vi.fn(),
    sweep: vi.fn(async () => 0),
  }),
}));

vi.mock('./acp-session-bridge.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('./acp-session-bridge.js')>();
  return {
    ...actual,
    createAcpSessionBridge: (_options: BridgeOptions) =>
      new Proxy(
        {},
        {
          get: (_target, prop) => {
            if (prop === 'then') return undefined;
            return vi.fn();
          },
        },
      ),
  };
});

import { createServeApp } from './server.js';

// [no-telemetry fork] §26: upstream mounts this route; the fork must not.
describe('createServeApp /image-proxy is not mounted', () => {
  const openApps: Array<{
    app: ReturnType<typeof createServeApp>;
    server: Server;
  }> = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (openApps.length > 0) {
      const { app, server } = openApps.pop()!;
      await new Promise<void>((ok) => server.close(() => ok()));
      await getServeAppLifecycle(app)?.close();
    }
  });

  it('answers 404 to an authenticated request and fetches nothing', async () => {
    const app = createServeApp({
      hostname: '127.0.0.1',
      port: 4170,
      mode: 'http-bridge',
      token: 'mount-secret-token',
    });
    const server = createServer(app);
    getServeAppLifecycle(app).bindServer(server);
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    openApps.push({ app, server });

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const unauth = await request(server)
      .get(
        `/image-proxy?url=${encodeURIComponent('https://example.com/a.png')}`,
      )
      .set('Host', '127.0.0.1:4170');
    expect(unauth.status).toBe(401);

    for (const target of [
      'https://example.com/a.png',
      'http://127.0.0.1/x.png',
    ]) {
      const authed = await request(server)
        .get(`/image-proxy?url=${encodeURIComponent(target)}`)
        .set('Host', '127.0.0.1:4170')
        .set('Accept', 'image/avif,image/webp,*/*')
        .set('Authorization', 'Bearer mount-secret-token');
      expect(authed.status).toBe(404);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
