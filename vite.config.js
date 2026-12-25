import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig(({ command }) => {
  const buildId = command === 'build' ? `${version}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}` : 'dev';
  return {
    root: 'client',
    plugins: [
      react(),
      {
        // The server reads this file and announces the build, so open tabs notice a deployment.
        name: 'build-id',
        apply: 'build',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ version, buildId }) });
        },
      },
    ],
    define: { __APP_VERSION__: JSON.stringify(version), __BUILD_ID__: JSON.stringify(buildId) },
    build: {
      outDir: path.resolve(import.meta.dirname, 'dist'),
      emptyOutDir: true,
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 900,
    },
  };
});
