/**
 * Pictures of the example projects on the welcome screen. `scripts/build-examples.mjs` takes them
 * from the finished bench when it builds an example, so a new example brings its picture along.
 */
const FOLDER = '../../../../../examples/previews';

const pictures = import.meta.glob<string>('../../../../../examples/previews/*.jpg', { eager: true, import: 'default', query: '?url' });

/** URL of the picture of an example, or null for a sample without one. */
export function samplePicture(id: string): string | null {
  return pictures[`${FOLDER}/${id}.jpg`] ?? null;
}
