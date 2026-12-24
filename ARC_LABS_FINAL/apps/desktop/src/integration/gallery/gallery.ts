/**
 * The gallery of the community, without a server of its own: a shared circuit is an issue of the project on GitHub
 * whose text carries its code. What is listed was given the label `galeri` by somebody who looks after the project;
 * proposing one opens the form of GitHub in the browser of the user, who sends it under his own account.
 */
import type { GalleryEntry } from '@notreda/core/src/shared/ipc';

export const GALLERY_REPOSITORY = 'Venarus/arc-labs';
export const GALLERY_API = `https://api.github.com/repos/${GALLERY_REPOSITORY}/issues?labels=galeri&state=open&per_page=100&sort=created&direction=desc`;
export const SUBMISSION_PAGE = `https://github.com/${GALLERY_REPOSITORY}/issues/new?`;
/** GitHub and browsers cut addresses that are much longer. */
const MAX_ADDRESS = 7500;

const CODE = /(?:^|[\s`>=/])(1[A-Za-z0-9_-]{100,})(?=$|[\s`])/;

/** Entries of an answer of GitHub; whatever is not a circuit is passed over. */
export function readGallery(answer: unknown): GalleryEntry[] {
  if (!Array.isArray(answer)) return [];
  return answer.flatMap((issue: unknown): GalleryEntry[] => {
    if (typeof issue !== 'object' || issue === null) return [];
    const { number, title, body, user, created_at: created, reactions, pull_request: pull } = issue as Record<string, unknown>;
    if (typeof number !== 'number' || typeof title !== 'string' || typeof body !== 'string' || pull) return [];
    const code = CODE.exec(body)?.[1];
    if (!code) return [];
    const author = (user as { login?: unknown } | null)?.login;
    const likes = (reactions as { total_count?: unknown } | null)?.total_count;
    return [
      {
        id: number,
        title: title.replace(/^\s*\[[^\]]*\]\s*/, '').trim().slice(0, 100) || `#${number}`,
        text: describe(body).slice(0, 400),
        author: typeof author === 'string' ? author.slice(0, 40) : '',
        date: typeof created === 'string' ? created.slice(0, 10) : '',
        likes: typeof likes === 'number' ? likes : 0,
        code,
      },
    ];
  });
}

/** What the author wrote: the text of the form without its headings, the code and links. */
const describe = (body: string): string =>
  body
    .replace(new RegExp(CODE.source, 'g'), ' ')
    .replace(/```[a-z]*|`/g, ' ')
    .replace(/^#{1,6} .*$/gm, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/_No response_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The form of GitHub with everything filled in; `complete` is false when the code has to be pasted. */
export function submissionUrl(circuit: { title: string; text: string; code: string }): { url: string; complete: boolean } {
  const address = (fields: Record<string, string>): string => `${SUBMISSION_PAGE}${new URLSearchParams({ template: 'devre.yml', ...fields }).toString()}`;
  const base = { title: `[Devre] ${circuit.title.trim().slice(0, 80)}`, aciklama: circuit.text.trim().slice(0, 1000) };
  const whole = address({ ...base, kod: circuit.code });
  return whole.length <= MAX_ADDRESS ? { url: whole, complete: true } : { url: address(base), complete: false };
}

/** Only the form of this project is ever opened. */
export const isSubmissionUrl = (value: unknown): value is string => typeof value === 'string' && value.startsWith(SUBMISSION_PAGE) && value.length <= MAX_ADDRESS + 500;

export class GalleryError extends Error {
  constructor(readonly code: 'unreachable' | 'busy' | 'refused') {
    super(code);
  }
}

export async function fetchGallery(request: typeof fetch = fetch): Promise<GalleryEntry[]> {
  let response: Response;
  try {
    response = await request(GALLERY_API, { headers: { accept: 'application/vnd.github+json' }, redirect: 'error' });
  } catch {
    throw new GalleryError('unreachable');
  }
  if (response.status === 403 || response.status === 429) throw new GalleryError('busy');
  if (!response.ok) throw new GalleryError('refused');
  return readGallery(await response.json());
}
