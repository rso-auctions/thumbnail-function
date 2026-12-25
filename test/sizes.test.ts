import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { makeVersions, UnusableImageError } from '../src/sizes.ts';

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: 'red' } }).jpeg();

test('makes both sizes as WebP and keeps the proportions', async () => {
  const versions = await makeVersions(await photo(3000, 1500).toBuffer());
  const sizes = await Promise.all(
    versions.map(async ({ name, content }) => {
      const { format, width, height } = await sharp(content).metadata();
      return { name, format, width, height };
    }),
  );
  assert.deepEqual(sizes, [
    { name: 'thumbnail', format: 'webp', width: 400, height: 200 },
    { name: 'large', format: 'webp', width: 1600, height: 800 },
  ]);
});

test('does not enlarge a small photo', async () => {
  for (const { content } of await makeVersions(await photo(300, 200).toBuffer())) {
    const { width, height } = await sharp(content).metadata();
    assert.deepEqual([width, height], [300, 200]);
  }
});

test('leaves out the location and turns the pixels as the phone was held', async () => {
  const original = await photo(800, 600)
    .withExif({
      IFD0: { Make: 'Phone' },
      IFD3: { GPSLatitude: '46/1 3/1 0/1', GPSLatitudeRef: 'N' },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
  assert.ok((await sharp(original).metadata()).exif);
  for (const { content } of await makeVersions(original)) {
    const { exif, orientation, width, height } = await sharp(content).metadata();
    assert.equal(exif, undefined);
    assert.equal(orientation, undefined);
    assert.ok(height > width);
  }
});

test('refuses what is no image', async () => {
  await assert.rejects(makeVersions(Buffer.from('no image')), UnusableImageError);
});

test('accepts a photo with a missing end, as browsers do', async () => {
  const whole = await photo(800, 600).toBuffer();
  assert.equal((await makeVersions(whole.subarray(0, -100))).length, 2);
});

test('refuses dimensions that would take all the memory', async () => {
  const huge = await sharp({
    create: { width: 10_000, height: 7_000, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
  await assert.rejects(makeVersions(huge), /70000000 pixels/);
});
