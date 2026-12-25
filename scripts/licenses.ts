import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * The file beside the built page with the license text of every package whose code is in the build.
 * The minifier drops the notices from the scripts. Plain text, so that every browser shows it.
 */
export const LICENSES_FILE = 'licenses.txt';

/** Where a package's own license ends and the list of what its tools were made from begins. */
const OWN_TEXT_ENDS = /^# Licenses of bundled dependencies$/m;

/**
 * The folder of the package a module of the build is from; null for the app's own. The build tools
 * add small modules of their own, whose ids start with a null character and the tool's name.
 */
export function packageFolder(id: string, root: string): string | null {
  const added = /^\0(vite|rolldown)\//.exec(id);
  if (added) return `${root}/node_modules/${added[1]}`;
  return /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/.exec(id.replaceAll('\\', '/'))?.[0] ?? null;
}

/** The name, version and license text of the package in `folder`. Throws when it holds no text. */
export function licenseOf(folder: string): string {
  const { name, version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
  };
  const files = readdirSync(folder)
    .filter((file) => /^(licen[cs]e|copying|notice)([.-]|$)/i.test(file))
    .toSorted();
  const texts = files.map((file) =>
    readFileSync(join(folder, file), 'utf8').split(OWN_TEXT_ENDS)[0]!.trim(),
  );
  if (!texts.some((text) => text)) throw new Error(`${name}: in the build without a license text`);
  return [`${name} ${version}`, ...texts].join('\n\n');
}

/** Writes `LICENSES_FILE`, from the modules that are in the build. A missing text stops the build. */
export function licenses(): Plugin {
  let root = '';
  return {
    name: 'licenses',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle(_, bundle) {
      const folders = new Set<string>();
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        for (const id of file.moduleIds) {
          const folder = packageFolder(id, root);
          if (folder) folders.add(folder);
        }
      }
      const texts = [...folders].map(licenseOf).toSorted();
      this.emitFile({
        type: 'asset',
        fileName: LICENSES_FILE,
        source: `${['Snowflake contains code from these packages, each under its own license.', ...texts].join(`\n\n${'-'.repeat(72)}\n\n`)}\n`,
      });
    },
  };
}
