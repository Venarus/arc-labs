/** The gallery: what is taken from an answer of GitHub, and the form a circuit is proposed with. */
import { describe, expect, it } from 'vitest';
import { fetchGallery, GALLERY_API, isSubmissionUrl, readGallery, submissionUrl } from '../../src/integration/gallery/gallery';

const code = `1${'Ab-_9'.repeat(60)}`;
const issue = (change: object = {}): object => ({
  number: 7,
  title: '[Devre] Gece lambası',
  body: `### Ne yapıyor, nasıl denenir?\n\nKaranlıkta yanar. <b>Elinizle</b> kapatın.\n\n### Devre kodu\n\n${code}`,
  user: { login: 'ayse' },
  created_at: '2026-12-24T10:00:00Z',
  reactions: { total_count: 3 },
  ...change,
});

describe('what the gallery lists', () => {
  it('reads the text, the author and the code of a circuit', () => {
    expect(readGallery([issue()])).toEqual([{ id: 7, title: 'Gece lambası', text: 'Karanlıkta yanar. Elinizle kapatın.', author: 'ayse', date: '2026-12-24', likes: 3, code }]);
  });

  it('finds the code in a link and between backticks', () => {
    const bodies = [`Bağlantı: https://venarus.github.io/arc-labs/#devre=${code}`, `\`\`\`\n${code}\n\`\`\``];
    for (const body of bodies) expect(readGallery([issue({ body })])[0]?.code, body.slice(0, 20)).toBe(code);
  });

  it('passes over what is not a circuit', () => {
    expect(readGallery({ message: 'Not Found' })).toEqual([]);
    expect(readGallery([null, 4, {}, issue({ body: 'yalnızca metin' }), issue({ pull_request: {} }), issue({ body: null })])).toEqual([]);
  });

  it('says why nothing came', async () => {
    const asked: string[] = [];
    const answer = (response: Response | Error): typeof fetch =>
      (async (url: string) => {
        asked.push(url);
        if (response instanceof Error) throw response;
        return response;
      }) as never;
    await expect(fetchGallery(answer(Response.json([issue()])))).resolves.toHaveLength(1);
    await expect(fetchGallery(answer(new Response('', { status: 403 })))).rejects.toMatchObject({ code: 'busy' });
    await expect(fetchGallery(answer(new Response('', { status: 500 })))).rejects.toMatchObject({ code: 'refused' });
    await expect(fetchGallery(answer(new TypeError('offline')))).rejects.toMatchObject({ code: 'unreachable' });
    expect(new Set(asked)).toEqual(new Set([GALLERY_API]));
  });
});

describe('the form for a circuit of one’s own', () => {
  it('is filled in as far as an address can carry it', () => {
    const short = submissionUrl({ title: 'Gece & gündüz', text: 'Yanar mı?', code });
    const fields = new URL(short.url).searchParams;
    expect(short.complete).toBe(true);
    expect([fields.get('template'), fields.get('title'), fields.get('aciklama'), fields.get('kod')]).toEqual(['devre.yml', '[Devre] Gece & gündüz', 'Yanar mı?', code]);
    const long = submissionUrl({ title: 'Büyük', text: 'ş'.repeat(5000), code: `1${'a'.repeat(9000)}` });
    expect(long.complete).toBe(false);
    expect(new URL(long.url).searchParams.get('kod')).toBeNull();
    expect(isSubmissionUrl(short.url) && isSubmissionUrl(long.url)).toBe(true);
  });

  it('is the only page that is opened', () => {
    for (const other of ['https://github.com/Venarus/arc-labs/issues/newer?', 'https://github.com/baska/arc-labs/issues/new?', 'file:///C:/', null]) expect(isSubmissionUrl(other), String(other)).toBe(false);
  });
});
