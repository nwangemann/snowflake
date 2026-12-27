import { defineConfig, devices } from '@playwright/test';

// Every engine the tests can run in. Chromium is the default; `E2E_ENGINES` names others, as a
// comma-separated list (`webkit,firefox`) or `all`.
const ENGINES = {
  chromium: devices['Desktop Chrome'],
  webkit: devices['Desktop Safari'],
  firefox: devices['Desktop Firefox'],
} as const;
type Engine = keyof typeof ENGINES;
const ALL_ENGINES = Object.keys(ENGINES) as Engine[];

function chosenEngines(): Engine[] {
  const asked = (process.env.E2E_ENGINES ?? 'chromium').split(',').map((name) => name.trim());
  if (asked.includes('all')) return ALL_ENGINES;
  const unknown = asked.filter((name) => !(name in ENGINES));
  if (unknown.length > 0) {
    throw new Error(
      `E2E_ENGINES: unknown engine ${unknown.join(', ')} (${ALL_ENGINES.join(', ')})`,
    );
  }
  return ALL_ENGINES.filter((name) => asked.includes(name));
}

/**
 * Firefox makes no WebGL context without a window on a Linux machine that has no graphics card, so in
 * CI it gets one, on the virtual screen of `xvfb-run`.
 */
const windowed = (name: Engine): boolean => !!process.env.CI && name === 'firefox';

// The port the build is served on for the tests. `E2E_PORT` names another, so that two checkouts can
// be tested at once.
const PORT = Number(process.env.E2E_PORT ?? 4200);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
  throw new Error(`E2E_PORT: not a port: ${process.env.E2E_PORT}`);
}
const ADDRESS = `http://localhost:${PORT}`;

// Browser tests run against the production build, served by `vite preview`.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  ...(process.env.CI ? { workers: 1 } : {}),
  timeout: process.env.CI ? 120_000 : 30_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: ADDRESS },
  projects: chosenEngines().map((name) => ({
    name,
    use: { ...ENGINES[name], headless: !windowed(name) },
  })),
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: ADDRESS,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
