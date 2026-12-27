import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, type Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import type { Reporter } from 'vitest/node';
import { licenses } from './scripts/licenses.ts';

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

/**
 * The address the build is for, such as `https://name.github.io/snowflake/`, from `SITE_URL`. Its path
 * is the folder every file is asked for under. Without it the build is for the root of any address.
 */
const site = siteFrom(process.env.SITE_URL);

function siteFrom(address: string | undefined): URL | null {
  if (!address) return null;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.search || url.hash || !address.endsWith('/'))
    throw new Error(`SITE_URL: expected https://<host>/<folder>/, got ${address}`);
  return url;
}

/** Where `index.html` leaves room for them, near its top: a preview service may read no further. */
const PREVIEW_PLACE = '<!-- link-preview -->';

/**
 * The tags of a pasted link's preview that must hold a full address, which only a build with a
 * `SITE_URL` knows. The others stand in `index.html`.
 */
function linkPreview(): Plugin {
  const tags = site && [
    ['og:url', site.href],
    ['og:image', new URL('social-card.jpg', site).href],
    ['og:image:type', 'image/jpeg'],
    ['og:image:width', '1200'],
    ['og:image:height', '630'],
    [
      'og:image:alt',
      'The app’s name and what it is for, beside a white paper snowflake with six feathered arms, at night.',
    ],
  ];
  return {
    name: 'link-preview',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (html.split(PREVIEW_PLACE).length !== 2)
          throw new Error(`index.html: expected one ${PREVIEW_PLACE}`);
        const lines = (tags ?? []).map(
          ([property, content]) => `<meta property="${property}" content="${content}" />`,
        );
        return html.replace(PREVIEW_PLACE, () => lines.join('\n    '));
      },
    },
  };
}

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

/** Where `index.html` takes the first paint's script: right after the element it draws into. */
const FIRST_PAINT_PLACE = '<!-- first-paint -->';
const FIRST_PAINT_ENTRY = fileURLToPath(new URL('./src/firstPaint.ts', import.meta.url));

/**
 * `src/firstPaint.ts`, bundled alone and written into the page, so it runs before the app's script
 * has arrived. The dev server loads it as a module instead.
 */
function firstPaint(): Plugin {
  return {
    name: 'first-paint',
    transformIndexHtml: {
      order: 'post',
      async handler(html, ctx) {
        if (html.split(FIRST_PAINT_PLACE).length !== 2)
          throw new Error(`index.html: expected one ${FIRST_PAINT_PLACE}`);
        if (ctx.server)
          return html.replace(
            FIRST_PAINT_PLACE,
            '<script type="module" src="/src/firstPaint.ts"></script>',
          );
        const built = await build({
          configFile: false,
          logLevel: 'silent',
          build: {
            write: false,
            lib: { entry: FIRST_PAINT_ENTRY, formats: ['iife'], name: 'snowFirst' },
          },
        });
        const [result] = Array.isArray(built) ? built : [built];
        const code = result && 'output' in result ? result.output[0].code : null;
        if (!code) throw new Error('first-paint: nothing was built');
        return html.replace(
          FIRST_PAINT_PLACE,
          () => `<script data-part="first-paint">${code.trim()}</script>`,
        );
      },
    },
  };
}

/** Names the tests that failed once more, last of all, where the end of a long output still has them. */
const failedLast: Reporter = {
  onTestRunEnd(files) {
    const failed = files.flatMap((file) => [
      ...(file.errors().length > 0 ? [file.relativeModuleId] : []),
      ...[...file.children.allTests('failed')].map(
        (test) => `${file.relativeModuleId} > ${test.fullName}`,
      ),
    ]);
    if (failed.length > 0) console.error(`\nFailed:\n  ${failed.join('\n  ')}`);
  },
};

export default defineConfig({
  base: site?.pathname ?? '/',
  plugins: [react(), appFiles(), firstPaint(), linkPreview(), licenses()],
  // The version the `?perf` readout shows, read from package.json at build time.
  define: { APP_VERSION: JSON.stringify(version) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    reporters: [...configDefaults.reporters, failedLast],
  },
});
