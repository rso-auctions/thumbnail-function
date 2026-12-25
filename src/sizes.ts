import sharp from 'sharp';

/** The sizes that catalog-service serves (its enum PhotoSize), by the longer side in pixels. */
const SIZES = { thumbnail: 400, large: 1600 } as const;

export const MEDIA_TYPE = 'image/webp';

/**
 * Half a megabyte can claim 200 megapixels and take a gigabyte to decode. 60 is above what phones save (50); with four
 * photos at once an instance of 2 GB still has room.
 */
const MAX_PIXELS = 60_000_000;

export interface Version {
  name: string;
  content: Buffer;
}

/** The upload is no image, or too large a one; trying again would not help. */
export class UnusableImageError extends Error {}

/**
 * Makes all sizes of an image. sharp writes no metadata unless told to, so the place a phone wrote into the file does
 * not reach the public versions. The orientation is metadata too, so the pixels are turned first.
 */
export async function makeVersions(original: Buffer): Promise<Version[]> {
  await check(original);
  const versions: Version[] = [];
  // One after another: together they would hold the decoded image twice.
  for (const [name, side] of Object.entries(SIZES)) {
    const content = await open(original)
      .autoOrient()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    versions.push({ name, content });
  }
  return versions;
}

/**
 * Browsers show photos with small faults, such as a missing end, and the seller has seen it in the form. sharp would
 * refuse them by default.
 */
function open(original: Buffer) {
  return sharp(original, { failOn: 'none', limitInputPixels: MAX_PIXELS });
}

/** Only the header is read here, so any other failure later is not mistaken for a bad file. */
async function check(original: Buffer): Promise<void> {
  let pixels: number;
  try {
    const { width, height } = await sharp(original, {
      failOn: 'none',
      limitInputPixels: false,
    }).metadata();
    pixels = width * height;
  } catch (error) {
    throw new UnusableImageError('not a readable image', { cause: error });
  }
  if (pixels > MAX_PIXELS) {
    throw new UnusableImageError(`${pixels} pixels, more than ${MAX_PIXELS}`);
  }
}
