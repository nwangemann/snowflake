import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { licenseOf, LICENSES_FILE, packageFolder } from './licenses.ts';

describe('the license texts beside the built page', () => {
  let text = '';
  /** The folders in `node_modules` that code in the scripts came from. */
  let packages: string[] = [];
  beforeAll(async () => {
    const built = await build({ logLevel: 'silent', build: { write: false } });
    const files = [built].flat().flatMap((one) => ('output' in one ? one.output : []));
    const found = files.find((file) => file.fileName === LICENSES_FILE);
    text = found?.type === 'asset' ? String(found.source) : '';
    const ids = files.flatMap((file) => (file.type === 'chunk' ? file.moduleIds : []));
    packages = [
      ...new Set(ids.flatMap((id) => /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id)?.[1] ?? [])),
    ];
  }, 60_000);

  it('hold the whole license file of every package in the scripts', () => {
    expect(packages).toEqual(expect.arrayContaining(['three', 'react', 'scheduler']));
    for (const name of packages) {
      const license = readFileSync(join('node_modules', name, 'LICENSE'), 'utf8').trim();
      expect(license.length, name).toBeGreaterThan(100);
      expect(text, name).toContain(license);
      expect(text, name).toMatch(new RegExp(`^${name} \\d+\\.\\d+`, 'm'));
    }
  });

  it('hold those of the build tools, which add code of their own', () => {
    expect(text).toMatch(/^vite \d[^]*VoidZero/m);
    expect(text).toMatch(/^rolldown \d[^]*VoidZero/m);
  });

  it('name nothing that is not in the build', () => {
    expect(text).not.toMatch(/^(vitest|typescript|playwright|acorn) \d/m);
  });
});

const folderOf = (id: string) => packageFolder(id, '/app');

describe('a package in the build', () => {
  const folder = mkdtempSync(join(tmpdir(), 'snowflake-license-'));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('stops the build when it has no license text', () => {
    writeFileSync(join(folder, 'package.json'), '{"name":"bare","version":"1.0.0"}');
    expect(() => licenseOf(folder)).toThrow('bare: in the build without a license text');
    writeFileSync(join(folder, 'LICENSE.md'), 'Do as you like.\n');
    expect(licenseOf(folder)).toBe('bare 1.0.0\n\nDo as you like.');
  });

  it('is told by the path of its module', () => {
    expect(folderOf('/app/node_modules/three/build/three.core.js')).toBe('/app/node_modules/three');
    expect(folderOf('/app/node_modules/@a/b/index.js')).toBe('/app/node_modules/@a/b');
    expect(folderOf('/app/node_modules/a/node_modules/b/index.js')).toBe(
      '/app/node_modules/a/node_modules/b',
    );
    expect(folderOf('\0vite/preload-helper.js')).toBe('/app/node_modules/vite');
    expect(folderOf('/app/src/main.tsx')).toBeNull();
  });
});
