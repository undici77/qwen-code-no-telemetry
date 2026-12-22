/**
 * @license
 * Copyright 2026 Qwen Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetServeHost, setServeHost } from '@qwen-code/serve/host.js';

import {
  parseBundledManagedRuntimeManifest,
  resolveManagedLocalRuntime,
} from './managed-local-runtime.js';

describe.skipIf(process.platform === 'win32')(
  'Managed runtime manifest and verification',
  () => {
    const target = `${process.platform}-${process.arch}`;
    let directory: string;
    let cliEntry: string;
    let javaHome: string;
    let javaBin: string;
    let savedDevEnv: string | undefined;

    beforeEach(async () => {
      savedDevEnv = process.env['DEV'];
      delete process.env['DEV'];
      directory = await realpath(
        await mkdtemp(path.join(os.tmpdir(), 'managed-runtime-decouple-')),
      );
      cliEntry = path.join(directory, 'cli.js');
      await writeFile(cliEntry, '');
      javaHome = path.join(directory, 'jdk-21');
      javaBin = path.join(javaHome, 'bin', 'java');
      await mkdir(path.dirname(javaBin), { recursive: true });
      await writeFile(javaBin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      await writeFile(
        path.join(javaHome, 'release'),
        'JAVA_VERSION="21.0.12"\n',
        'utf8',
      );
      vi.stubEnv('QWEN_HOME', path.join(directory, 'home'));
      vi.stubEnv('JAVA_HOME', javaHome);
      vi.stubEnv('QWEN_MANAGED_LOCAL_RUNTIME_DIR', undefined);
    });

    afterEach(async () => {
      resetServeHost();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (savedDevEnv === undefined) {
        delete process.env['DEV'];
      } else {
        process.env['DEV'] = savedDevEnv;
      }
      await rm(directory, { recursive: true, force: true });
    });

    const sha256 = (bytes: Buffer | string) =>
      createHash('sha256').update(bytes).digest('hex');

    const makeJar = (label: string) =>
      Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.from(label)]);

    const installCachedRuntime = async (opts: {
      version: string;
      jarBytes: Buffer;
      protocolVersion?: number;
      omitProtocolVersion?: boolean;
      manifestSha256Override?: string;
    }) => {
      const dest = path.join(
        directory,
        'home',
        'managed-runtime',
        opts.version,
        target,
      );
      await mkdir(dest, { recursive: true });
      await writeFile(path.join(dest, 'server.jar'), opts.jarBytes, {
        mode: 0o600,
      });
      const manifestObj: Record<string, unknown> = {
        schemaVersion: 1,
        cliVersion: opts.version,
        runtimeVersion: opts.version,
        target,
        javaMajor: 21,
        javaSource: 'system',
        serverSha256: opts.manifestSha256Override ?? sha256(opts.jarBytes),
      };
      if (!opts.omitProtocolVersion) {
        manifestObj['protocolVersion'] = opts.protocolVersion ?? 1;
      }
      await writeFile(
        path.join(dest, 'manifest.json'),
        JSON.stringify(manifestObj, null, 2),
        { mode: 0o600 },
      );
      return dest;
    };

    it('parses unpinned and pinned embedded manifests and fails closed on invalid manifests', () => {
      expect(
        parseBundledManagedRuntimeManifest(
          {
            schemaVersion: 1,
            protocolVersion: 1,
            runtimeVersion: null,
            serverSha256: null,
          },
          '0.30.10',
        ),
      ).toEqual({
        cliVersion: '0.30.10',
        runtimeVersion: '0.30.10',
        protocolVersion: 1,
      });

      const digest = 'a'.repeat(64);
      expect(
        parseBundledManagedRuntimeManifest(
          {
            schemaVersion: 1,
            protocolVersion: 2,
            runtimeVersion: '0.30.9',
            serverSha256: digest,
          },
          '0.30.12',
        ),
      ).toEqual({
        cliVersion: '0.30.12',
        runtimeVersion: '0.30.9',
        protocolVersion: 2,
        pinnedServerSha256: digest,
      });

      // Pinning serverSha256 without runtimeVersion must fail closed.
      expect(() =>
        parseBundledManagedRuntimeManifest(
          {
            schemaVersion: 1,
            protocolVersion: 1,
            runtimeVersion: null,
            serverSha256: digest,
          },
          '0.30.10',
        ),
      ).toThrow(/cannot pin serverSha256 without pinning runtimeVersion/u);

      for (const bad of [
        null,
        { schemaVersion: 2, protocolVersion: 1 },
        { schemaVersion: 1, protocolVersion: 0 },
        {
          schemaVersion: 1,
          protocolVersion: 1,
          runtimeVersion: '../escape',
          serverSha256: null,
        },
        {
          schemaVersion: 1,
          protocolVersion: 1,
          runtimeVersion: '0.30.9',
          serverSha256: 'not-hex',
        },
      ]) {
        expect(() =>
          parseBundledManagedRuntimeManifest(bad, '0.30.10'),
        ).toThrow(/embedded Managed runtime manifest/iu);
      }
    });

    it('rejects tampered installed JAR even when local manifest.json is rewritten to match, when serverSha256 is pinned', async () => {
      const trustedJar = makeJar('trusted-0.30.9');
      const trustedDigest = sha256(trustedJar);
      const tamperedJar = makeJar('tampered-0.30.9');

      // Plant a self-consistent but tampered cache at the pinned target.
      await installCachedRuntime({
        version: '0.30.9',
        jarBytes: tamperedJar,
      });
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      setServeHost({ getVersion: async () => '0.30.10' });

      await expect(
        resolveManagedLocalRuntime(cliEntry, undefined, {
          bundledManifest: {
            schemaVersion: 1,
            protocolVersion: 1,
            runtimeVersion: '0.30.9',
            serverSha256: trustedDigest,
          },
        }),
      ).rejects.toThrow(/Pinned server checksum mismatch/u);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('keeps bundled colocated runtime error free of source-checkout commands by default', async () => {
      const colocated = path.join(directory, 'managed-runtime');
      await mkdir(colocated, { recursive: true });
      await chmod(colocated, 0o700);
      setServeHost({ getVersion: async () => '0.30.10' });

      const err = await resolveManagedLocalRuntime(cliEntry).catch(
        (error: unknown) => error,
      );
      expect(err).toBeInstanceOf(Error);
      const message = (err as Error).message;
      expect(message).toContain(
        'Bundled Managed runtime is missing or invalid',
      );
      expect(message).toContain('Reinstall Qwen Code');
      expect(message).not.toContain('QWEN_MANAGED_LOCAL_RUNTIME_DIR');
      expect(message).not.toContain('dev:managed-local');
    });

    it('rejects a symlinked parent version directory for the installed target runtime', async () => {
      const outside = path.join(directory, 'outside-v0309');
      const outsideTarget = path.join(outside, target);
      const jar = makeJar('symlinked-parent');
      await mkdir(outsideTarget, { recursive: true });
      await writeFile(path.join(outsideTarget, 'server.jar'), jar, {
        mode: 0o600,
      });
      await writeFile(
        path.join(outsideTarget, 'manifest.json'),
        JSON.stringify({
          schemaVersion: 1,
          cliVersion: '0.30.9',
          runtimeVersion: '0.30.9',
          protocolVersion: 1,
          target,
          javaMajor: 21,
          javaSource: 'system',
          serverSha256: sha256(jar),
        }),
        { mode: 0o600 },
      );
      const runtimeRoot = path.join(directory, 'home', 'managed-runtime');
      await mkdir(runtimeRoot, { recursive: true });
      await symlink(outside, path.join(runtimeRoot, '0.30.9'));
      setServeHost({ getVersion: async () => '0.30.9' });

      await expect(resolveManagedLocalRuntime(cliEntry)).rejects.toThrow(
        /must not be a symbolic link/u,
      );
    });

    it('reports symlinked manifest.json with a symlink-specific verification error on the installed path', async () => {
      const installedDir = path.join(
        directory,
        'home',
        'managed-runtime',
        '0.30.9',
        target,
      );
      await mkdir(installedDir, { recursive: true });
      const externalManifest = path.join(directory, 'external-manifest.json');
      const jar = makeJar('symlinked-manifest');
      await writeFile(path.join(installedDir, 'server.jar'), jar, {
        mode: 0o600,
      });
      await writeFile(
        externalManifest,
        JSON.stringify({
          schemaVersion: 1,
          cliVersion: '0.30.9',
          runtimeVersion: '0.30.9',
          protocolVersion: 1,
          target,
          javaMajor: 21,
          javaSource: 'system',
          serverSha256: sha256(jar),
        }),
        { mode: 0o600 },
      );
      await symlink(externalManifest, path.join(installedDir, 'manifest.json'));
      setServeHost({ getVersion: async () => '0.30.9' });

      await expect(resolveManagedLocalRuntime(cliEntry)).rejects.toThrow(
        /manifest\.json must not be a symbolic link/u,
      );
    });

  },
);
