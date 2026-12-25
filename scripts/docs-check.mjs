import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const problems = [];
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const used = new Set([...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)]);
const rows = readFileSync('docs/dependencies.md', 'utf8').matchAll(/^\| `([^`]+)`/gm);
const listed = new Set([...rows].map((m) => m[1]));
for (const n of used)
  if (!listed.has(n)) problems.push(`${n} is missing from docs/dependencies.md`);
for (const n of listed) if (!used.has(n)) problems.push(`${n} is documented but not installed`);
// The README is the front page, for visitors. Development detail belongs in docs/development.md.
const INTERNAL = [
  [/\b(AGENTS|CLAUDE)\.md\b/, 'agent files'],
  [/\bnpm (run )?(check|test|perf|shots|eval|lint|typecheck|format)\b/, 'check and test commands'],
  [/\.github\/workflows|\bCI\b|pre-commit|\bhusky\b|\bcommitlint\b/i, 'CI and git hooks'],
  [/(^|[\s`(])dev\//, 'process notes'],
  [/\bPhase \d|\bgit (tag|push)\b/, 'plan progress or release steps'],
];
readFileSync('README.md', 'utf8')
  .split('\n')
  .forEach((line, i) => {
    for (const [pattern, what] of INTERNAL)
      if (pattern.test(line))
        problems.push(`README.md:${i + 1} has ${what}: move it to docs/development.md`);
  });
// A comment stands by itself: no tag into a document that a reader of the repository does not have.
const TAG = /(\/\/|\/\*|^\s*\*).*\bS\d{1,2}(\.\d+)?\b/;
for (const file of readdirSync('src', { recursive: true })) {
  if (!/\.(tsx?|css)$/.test(file)) continue;
  const path = join('src', file);
  readFileSync(path, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      if (TAG.test(line))
        problems.push(`${path}:${i + 1} has a spec tag in a comment: say it in words, or drop it`);
    });
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('docs:check passed');
