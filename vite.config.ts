import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

/**
 * The fault page in `index.html` knows the app's two files by a mark, which Vite drops from the tags
 * it writes. The style sheet goes to the end of the page: from the head it would hold back the first
 * paint, and with it the fault page, for as long as it takes to arrive. The app waits for it before it
 * shows anything (`whenStyled` in `src/fault.ts`).
 */
function appFiles(): Plugin {
  return {
    name: 'app-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const script = /<script type="module" crossorigin src=/g;
        const style = /\s*<link rel="stylesheet" crossorigin (href="[^"]+">)/g;
        const styles = [...html.matchAll(style)];
        if (html.match(script)?.length !== 1 || styles.length !== 1)
          throw new Error('index.html: expected one app script and one style sheet');
        return html
          .replace(script, '<script type="module" data-app="script" crossorigin src=')
          .replace(style, '')
          .replace(
            '</body>',
            `  <link rel="stylesheet" data-app="style" crossorigin ${styles[0]?.[1]}\n  </body>`,
          );
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), appFiles()],
  // The version the `?perf` readout shows, read from package.json at build time.
  define: { APP_VERSION: JSON.stringify(version) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
