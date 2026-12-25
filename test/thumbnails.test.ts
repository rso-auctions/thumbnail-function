import type { ContainerClient } from '@azure/storage-blob';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { createThumbnails } from '../src/thumbnails.ts';

const NAME = 'avto/item/photo';
const image = await sharp({ create: { width: 50, height: 50, channels: 3, background: 'red' } })
  .png()
  .toBuffer();

/** The few calls the function makes, over a map from blob name to content type. */
function container(blobs: Map<string, string>): ContainerClient {
  const client = (name: string) => ({
    exists: () => Promise.resolve(blobs.has(name)),
    deleteIfExists: () => Promise.resolve(blobs.delete(name)),
    uploadData: (_: Buffer, options: { blobHTTPHeaders: { blobContentType: string } }) =>
      Promise.resolve(blobs.set(name, options.blobHTTPHeaders.blobContentType)),
  });
  return { getBlobClient: client, getBlockBlobClient: client } as unknown as ContainerClient;
}

function setUp(original: boolean) {
  const versions = new Map<string, string>();
  const warnings: string[] = [];
  const originals = new Map(original ? [[NAME, 'image/png']] : []);
  return {
    versions,
    warnings,
    run: (content: Buffer) =>
      createThumbnails(
        NAME,
        content,
        { originals: container(originals), versions: container(versions) },
        { log: () => undefined, warn: (message) => warnings.push(message) },
      ),
  };
}

test('writes the versions under the name of the original, also when the event comes twice', async () => {
  const { versions, run } = setUp(true);
  await run(image);
  await run(image);
  assert.deepEqual(
    [...versions],
    [
      [`${NAME}/thumbnail`, 'image/webp'],
      [`${NAME}/large`, 'image/webp'],
    ],
  );
});

test('leaves nothing behind when the photo was deleted in the meantime', async () => {
  const { versions, run } = setUp(false);
  await run(image);
  assert.equal(versions.size, 0);
});

test('skips a file that is no image without failing, since a retry would not help', async () => {
  const { versions, warnings, run } = setUp(true);
  await run(Buffer.from([0xff, 0xd8, 0xff, 0]));
  assert.equal(versions.size, 0);
  assert.equal(warnings.length, 1);
});

test('fails when storage does, so that the host tries again', async () => {
  const broken = {
    getBlockBlobClient: () => ({ uploadData: () => Promise.reject(new Error('storage is down')) }),
  } as unknown as ContainerClient;
  await assert.rejects(
    createThumbnails(
      NAME,
      image,
      { originals: container(new Map([[NAME, 'image/png']])), versions: broken },
      { log: () => undefined, warn: () => undefined },
    ),
    /storage is down/,
  );
});
