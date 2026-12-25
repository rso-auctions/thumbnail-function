import type { ContainerClient } from '@azure/storage-blob';
import { makeVersions, MEDIA_TYPE, UnusableImageError, type Version } from './sizes.ts';

export interface Containers {
  originals: ContainerClient;
  versions: ContainerClient;
}

export interface Log {
  log(message: string): void;
  warn(message: string): void;
}

/**
 * Writes the public versions of an uploaded photo as `<name>/thumbnail` and `<name>/large`. Running twice for the same
 * photo writes the same files again: events can come more than once.
 */
export async function createThumbnails(
  name: string,
  original: Buffer,
  { originals, versions }: Containers,
  log: Log,
): Promise<void> {
  let made: Version[];
  try {
    made = await makeVersions(original);
  } catch (error) {
    if (error instanceof UnusableImageError) {
      log.warn(`Photo ${name} skipped: ${error.message}`);
      return;
    }
    throw error;
  }
  for (const version of made) {
    await versions.getBlockBlobClient(`${name}/${version.name}`).uploadData(version.content, {
      blobHTTPHeaders: { blobContentType: MEDIA_TYPE },
    });
  }

  // catalog-service deletes the original first and then its versions. If that happened while this ran, the versions
  // written now would stay forever.
  if (!(await originals.getBlobClient(name).exists())) {
    for (const version of made) {
      await versions.getBlobClient(`${name}/${version.name}`).deleteIfExists();
    }
    log.log(`Photo ${name} was deleted in the meantime`);
    return;
  }
  const sizes = made.map((version) => `${version.name} ${version.content.length} B`).join(', ');
  log.log(`Photo ${name} (${original.length} B): ${sizes}`);
}
