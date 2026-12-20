/**
 * The document that is printed to a PDF (see drawingPdf.ts): the checks of the pages that come
 * from the renderer and the HTML that lays them out on paper. No Electron here, so it is tested
 * in Node.
 */
export interface PdfPage {
  svg: string;
  /** Paper size in millimetres. */
  width: number;
  height: number;
}

/** Registered as a standard, secure scheme in protocol.ts before the application is ready. */
export const PRINT_SCHEME = 'notreda-print';
const LIMITS = { pages: 64, pageBytes: 32 * 1024 * 1024, totalBytes: 96 * 1024 * 1024, minMm: 20, maxMm: 2000 } as const;

/**
 * Markup that has no place in a drawing; the page is refused rather than cleaned. Text of the
 * drawing cannot contain "<", so everything after a "<" up to the next ">" is a tag.
 */
const FORBIDDEN = [
  /<\s*(script|foreignObject|iframe|object|embed|image|use|a|animate|set|style|link|meta)\b/i,
  /<[^>]*\son[a-z]+\s*=/i,
  /<[^>]*\s(?!xmlns\b)[\w:-]+\s*=\s*"\s*(javascript|data|https?|file):/i,
  /<[^>]*url\(\s*['"]?(?!#)/i,
];

/** Checks the pages coming from the renderer; throws with a reason when one is not acceptable. */
export function validatePdfPages(value: unknown): PdfPage[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > LIMITS.pages) throw new Error(`A drawing must have 1 to ${LIMITS.pages} pages`);
  let total = 0;
  return value.map((entry, index) => {
    const page = entry as Partial<PdfPage> | null;
    if (typeof page !== 'object' || page === null) throw new Error(`Page ${index + 1} is not an object`);
    const { svg, width, height } = page;
    if (typeof svg !== 'string' || typeof width !== 'number' || typeof height !== 'number') throw new Error(`Page ${index + 1} is incomplete`);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < LIMITS.minMm || height < LIMITS.minMm || width > LIMITS.maxMm || height > LIMITS.maxMm) {
      throw new Error(`Page ${index + 1} has an invalid paper size`);
    }
    const bytes = Buffer.byteLength(svg, 'utf8');
    total += bytes;
    if (bytes > LIMITS.pageBytes || total > LIMITS.totalBytes) throw new Error('The drawing is too large');
    const body = svg.replace(/^\s*<\?xml[^>]*\?>\s*/, '');
    if (!/^<svg[\s>]/.test(body) || !/<\/svg>\s*$/.test(body)) throw new Error(`Page ${index + 1} is not an SVG document`);
    if (FORBIDDEN.some((pattern) => pattern.test(body))) throw new Error(`Page ${index + 1} contains content that a drawing does not have`);
    return { svg: body, width, height };
  });
}

const mm = (value: number): string => `${Math.round(value * 1000) / 1000}mm`;

/** The HTML document that is printed: one sheet of paper per page, nothing else. */
export function printDocument(pages: readonly PdfPage[], title: string): string {
  const first = pages[0] as PdfPage;
  const escapedTitle = title.replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character] as string);
  const sheets = pages
    .map((page, index) => {
      // A page is a hair shorter than its paper: the engine rounds the paper to whole printer
      // dots and must not see an overflow (which would add an empty page).
      const style = `width:${mm(page.width)};height:calc(${mm(page.height)} - 1px)`;
      return `<div class="sheet${index === pages.length - 1 ? ' last' : ''}" style="${style}">${page.svg.replace(/<svg\b/, `<svg style="display:block;width:${mm(page.width)};height:${mm(page.height)}"`)}</div>`;
    })
    .join('\n');
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:\">",
    `<title>${escapedTitle}</title>`,
    `<style>@page{size:${mm(first.width)} ${mm(first.height)};margin:0}html,body{margin:0;padding:0;background:#fff}.sheet{overflow:hidden;break-after:page;page-break-after:always}.sheet.last{break-after:auto;page-break-after:auto}</style>`,
    '</head><body>',
    sheets,
    '</body></html>',
  ].join('\n');
}
