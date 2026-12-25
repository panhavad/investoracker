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
        // Lists the files and sizes behind every on-demand part in the page, so its loading percentage counts real bytes.
        name: 'part-sizes',
        apply: 'build',
        transformIndexHtml: {
          order: 'post',
          handler(html, { bundle }) {
            const parts = {};
            for (const chunk of Object.values(bundle)) {
              if (chunk.type !== 'chunk' || !chunk.isDynamicEntry || !chunk.facadeModuleId) continue;
              const files = new Set();
              const visit = (file) => {
                if (files.has(file) || !bundle[file]) return;
                files.add(file);
                bundle[file].imports.forEach(visit);
              };
              visit(chunk.fileName);
              parts[path.basename(chunk.facadeModuleId, '.jsx')] = [...files].map((file) => [`/${file}`, Buffer.byteLength(bundle[file].code)]);
            }
            return [{ tag: 'meta', attrs: { name: 'parts', content: JSON.stringify(parts) }, injectTo: 'head' }];
          },
        },
      },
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
      rolldownOptions: {
        output: {
          // The photo reader asks for its language file by name inside a folder, so the hash goes into the folder.
          assetFileNames: ({ names }) => (names?.[0]?.endsWith('.traineddata.gz') ? 'assets/[hash]/[name][extname]' : 'assets/[name]-[hash][extname]'),
        },
      },
      chunkSizeWarningLimit: 900,
    },
  };
});
