// Films the clip the README shows, by using the app as a visitor does (macOS only: Swift's ImageIO
// writes the GIF):
//
//   node scripts/readme-clip.mjs [--out <file>]
//
// A sheet is cut three times with the scissors and unfolded into a snowflake. The clip goes to
// `docs/images/snowflake.gif` unless `--out` names another file.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const GPU_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const VIEWPORT = { width: 960, height: 600 };
const CLIP = { width: 640, fps: 12, lastMs: 2000 };
const PORT = 4299;
/** Milliseconds between two points of a stroke, and after each cut. */
const PACE = { point: 16, cut: 650 };
/** Points put between two corners of a cut. */
const BETWEEN = 9;

/** The cuts, closed loops in paper units: corners the scissors go round. */
const LOOPS = [
  [
    [0.86, 0.03],
    [1.1, 0.03],
    [1.1, 0.5],
    [1.0, 0.27],
  ],
  [
    [0.66, 0.035],
    [0.8, 0.035],
    [0.94, 0.28],
    [1.0, 0.7],
    [0.7, 0.42],
    [0.8, 0.28],
  ],
  [
    [0.46, 0.04],
    [0.58, 0.04],
    [0.69, 0.23],
    [0.63, 0.34],
  ],
];

const { values } = parseArgs({
  options: {
    out: {
      type: 'string',
      default: fileURLToPath(new URL('../docs/images/snowflake.gif', import.meta.url)),
    },
  },
});

const ENCODER = `
import Foundation
import ImageIO
import UniformTypeIdentifiers
let args = CommandLine.arguments
let width = Int(args[2])!
let list = try! String(contentsOfFile: args[1], encoding: .utf8).split(separator: "\\n")
let to = URL(fileURLWithPath: args[3]) as CFURL
let gif = CGImageDestinationCreateWithURL(to, UTType.gif.identifier as CFString, list.count, nil)!
let all = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary
CGImageDestinationSetProperties(gif, all)
for line in list {
  let part = line.split(separator: " ")
  let from = CGImageSourceCreateWithURL(URL(fileURLWithPath: String(part[0])) as CFURL, nil)!
  let small = [kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceThumbnailMaxPixelSize: width] as CFDictionary
  let image = CGImageSourceCreateThumbnailAtIndex(from, 0, small)!
  let wait = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFUnclampedDelayTime:
    Double(part[1])!]] as CFDictionary
  CGImageDestinationAddImage(gif, image, wait)
}
if !CGImageDestinationFinalize(gif) { exit(1) }
`;

/** The corners of a loop with points between them, back to the first. */
const walk = (loop) =>
  loop
    .flatMap(([x, y], i) => {
      const [u, v] = loop[(i + 1) % loop.length];
      return Array.from({ length: BETWEEN }, (_, k) => [
        x + ((u - x) * k) / BETWEEN,
        y + ((v - y) * k) / BETWEEN,
      ]);
    })
    .concat([loop[0]]);

const work = mkdtempSync(join(tmpdir(), 'clip-'));
const server = await createServer({
  logLevel: 'error',
  server: { port: PORT, strictPort: true, host: '127.0.0.1' },
});
await server.listen();
const browser = await chromium.launch({ args: GPU_ARGS });

try {
  const page = await browser.newPage({ viewport: VIEWPORT });
  await page.addInitScript(`localStorage.setItem('snowflake.introSeen', '1')`);
  await page.goto(`http://127.0.0.1:${PORT}/?debug`);
  await page.waitForFunction(
    `window.__snow?.stage && window.__snow.store.getState().ready && window.__snow.store.getState().restored`,
  );
  await page.evaluate(`window.__snow.store.getState().setScissorsMode('exact')`);
  await page.waitForTimeout(PACE.cut * 2);

  const frames = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp });
    // The last frames may be answered as the page closes.
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png' });

  for (const loop of LOOPS) {
    const path = await page.evaluate(`(async () => {
      const { paperToScreen } = await import('/src/scene/view.ts');
      const { stage } = window.__snow;
      return ${JSON.stringify(walk(loop))}.map((p) => paperToScreen(stage.getFrame(), stage.getView(), p));
    })()`);
    await page.mouse.move(...path[0]);
    await page.mouse.down();
    for (const at of path.slice(1)) {
      await page.mouse.move(...at);
      await page.waitForTimeout(PACE.point);
    }
    await page.mouse.up();
    await page.waitForTimeout(PACE.cut);
  }
  await page.getByRole('button', { name: 'Unfold', exact: true }).click();
  await page.waitForFunction(`window.__snow.store.getState().mode === 'present'`);
  await page.waitForTimeout(CLIP.lastMs);
  await cdp.send('Page.stopScreencast');

  // One picture for each tick of the clip: the last one shown by then.
  const ticks = Math.floor((frames.at(-1).at - frames[0].at) * CLIP.fps);
  const list = [];
  let next = 0;
  for (let tick = 0; tick <= ticks; tick++) {
    const due = frames[0].at + tick / CLIP.fps;
    const from = next;
    while (next < frames.length && frames[next].at <= due) next++;
    if (next === from && list.length > 0) {
      list.at(-1).ticks++;
      continue;
    }
    const file = join(work, `${tick}.png`);
    writeFileSync(file, Buffer.from(frames[Math.max(next - 1, 0)].data, 'base64'));
    list.push({ file, ticks: 1 });
  }
  const [names, encoder, out] = [
    join(work, 'frames'),
    join(work, 'gif.swift'),
    resolve(values.out),
  ];
  writeFileSync(names, list.map((one) => `${one.file} ${one.ticks / CLIP.fps}`).join('\n'));
  writeFileSync(encoder, ENCODER);
  execFileSync('swift', [encoder, names, String(CLIP.width), out], { stdio: 'inherit' });
  console.log(out, `${list.length} pictures`, `${Math.round(statSync(out).size / 1000)} kB`);
} finally {
  await browser.close();
  await server.close();
  rmSync(work, { recursive: true });
}
