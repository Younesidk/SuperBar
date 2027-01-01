import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: at('./ui'),
  // Relative URLs, so the build also works from Tauri's custom protocol.
  base: './',
  plugins: [svelte({ configFile: at('./svelte.config.js') })],
  resolve: { alias: { $design: at('./ui/src/lib/design'), $lib: at('./ui/src/lib') } },
  // 5317 is the port in tauri.conf.json. The playground runs beside it: `npx vite --port 5320`.
  // The whole project, because the release notes are in docs.
  server: { port: 5317, strictPort: true, host: '127.0.0.1', fs: { allow: [at('.')] } },
  build: {
    outDir: at('./dist'),
    emptyOutDir: true,
    target: 'chrome120',
    // The dock and the Control Center. playground.html stays a development page.
    rolldownOptions: { input: [at('./ui/index.html'), at('./ui/control.html')] },
  },
  test: { include: ['src/**/*.test.ts', 'playground/**/*.test.ts'], environment: 'node' },
});
