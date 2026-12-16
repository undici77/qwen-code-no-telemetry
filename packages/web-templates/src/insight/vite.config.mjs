import process from 'node:process';

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig(() => ({
  plugins: [react({ jsxRuntime: 'classic' })],
  build: {
    reportCompressedSize: process.env['QWEN_CI_TEST_TREE'] !== '1',
    outDir: 'dist',
    emptyOutDir: true,
    minify: true,
    target: 'es2018',
    lib: {
      // [no-telemetry fork] fork entry bundles html2canvas (§24).
      entry: join(__dirname, 'src/fork-entry.ts'),
      name: 'InsightApp',
      fileName: () => 'main.js',
      formats: ['iife'],
    },
    rollupOptions: {
      // [no-telemetry fork] React is bundled, not read from a CDN global (§24).
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name === 'style.css') return 'main.css';
          return assetInfo.name;
        },
      },
    },
  },
  define: {
    'process.env.NODE_ENV': '"production"',
  },
}));
