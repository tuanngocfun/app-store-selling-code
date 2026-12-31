import sharp from 'sharp';
import { variants } from './responsive.mjs';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';
const directory = 'frontend/dist/assets/';
for (const file of readdirSync(directory)) {
  if (!/\.(css|js)$/.test(file)) continue;
  const data = readFileSync(directory + file);
  writeFileSync(
    directory + file + '.br',
    brotliCompressSync(data, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 7 },
    }),
  );
}

// Encode once at build time. Process sequentially to bound peak build memory.
for (const file of readdirSync('frontend/dist/media')) {
  const original = '/media/' + file;
  const candidates = variants(original);
  if (!candidates.length) continue;
  const source = sharp('frontend/dist' + original);
  const metadata = await source.metadata();
  if (metadata.width !== candidates.at(-1).width) {
    throw new Error('Update responsive image dimensions for ' + file);
  }
  for (const { src, width } of candidates.slice(0, -1)) {
    await source
      .clone()
      .resize({ width })
      .webp({ quality: 77, effort: 3 })
      .toFile('frontend/dist' + src);
  }
}
