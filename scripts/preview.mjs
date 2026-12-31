// After pnpm build, run CHROME_PATH=/path/to/chromium node scripts/preview.mjs.
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createApp } from '../backend/app.js';

const out = join(import.meta.dirname, '../docs/preview');
const { app, close } = await createApp({ sqlitePath: ':memory:' });
const server = app.listen(0, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  await mkdir(out, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({
    baseURL: 'http://127.0.0.1:' + server.address().port,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 926 },
  });
  page.setDefaultTimeout(10000);

  async function capture() {
    await page.evaluate(async () => {
      await document.fonts.ready;
      const visible = Array.from(document.images).filter(
        (img) => img.getBoundingClientRect().top < innerHeight,
      );
      await Promise.all(visible.map((img) => img.decode()));
    });
    return page.screenshot({ animations: 'disabled', caret: 'hide' });
  }

  await page.goto('/');
  await page.locator('.featured-game').waitFor();
  await page.waitForLoadState('networkidle');
  await sharp(await capture())
    .webp({ quality: 85 })
    .toFile(join(out, 'desktop.webp'));
  await page.setViewportSize({ width: 390, height: 820 });
  await sharp(await capture())
    .webp({ quality: 85 })
    .toFile(join(out, 'mobile.webp'));

  // Use still UI states with long pauses instead of continuous video.
  const width = 1060;
  const pageHeight = 505;
  await page.setViewportSize({ width, height: pageHeight });
  const frames = [];
  const delay = [];
  async function frame(ms) {
    const pixels = await sharp(await capture())
      .removeAlpha()
      .raw()
      .toBuffer();
    frames.push(pixels);
    delay.push(ms);
  }
  await frame(1600);
  const search = page.getByRole('searchbox');
  await search.fill('witcher');
  await page.locator('.nav-results').waitFor();
  await frame(1300);
  await search.press('Enter');
  const result = page.locator('.game-card a[href="/game/18"]');
  await result.waitFor();
  await page.locator('main').evaluate((main) => main.scrollIntoView());
  await frame(1400);
  await result.click();
  const add = page.getByRole('button', { name: 'Add to cart', exact: true });
  await add.waitFor();
  await frame(2000);
  await add.click();
  await page.locator('.notice').waitFor();
  await frame(1350);
  await page.locator('.notice a').click();
  await page.getByRole('link', { name: 'Sign in to check out' }).waitFor();
  await page.locator('main').evaluate((main) => main.scrollIntoView());
  await frame(2300);

  const raw = { width, pageHeight, height: pageHeight * frames.length, channels: 3 };
  const resultInfo = await sharp(Buffer.concat(frames), { raw })
    .gif({ delay, loop: 0, colours: 256, dither: 0.65, effort: 7 })
    .toFile(join(out, 'store.gif'));
  console.log('Saved previews in', out, '— GIF bytes', resultInfo.size);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  await close();
}
