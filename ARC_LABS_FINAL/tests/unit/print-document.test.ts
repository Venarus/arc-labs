/**
 * The document the main process prints to a PDF (apps/desktop/src/main/services/printDocument):
 * which pages it accepts from the renderer and how it lays them out on paper.
 */
import { describe, expect, it } from 'vitest';
import { printDocument, validatePdfPages } from '../../apps/desktop/src/main/services/printDocument';

const svg = (body = '<rect x="0" y="0" width="10" height="10" fill="#000000"/>'): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="297mm" height="210mm" viewBox="0 0 5940 4200"><defs><clipPath id="p1-area"><rect x="0" y="0" width="10" height="10"/></clipPath></defs><g clip-path="url(#p1-area)">${body}</g></svg>\n`;

describe('pages for the PDF printer', () => {
  it('accepts drawing pages and removes the XML declaration', () => {
    const [page] = validatePdfPages([{ svg: svg(), width: 297, height: 210 }]);
    expect(page?.svg.startsWith('<svg ')).toBe(true);
    expect(page?.width).toBe(297);
  });

  it('refuses scripts, event handlers, external references and foreign content', () => {
    const refused = [
      '<script>alert(1)</script>',
      '<rect onload="alert(1)" width="1" height="1"/>',
      '<image href="https://example.com/a.png" width="1" height="1"/>',
      '<rect fill="url(https://example.com/x)" width="1" height="1"/>',
      '<a href="javascript:alert(1)"><rect width="1" height="1"/></a>',
      '<foreignObject width="1" height="1"><div/></foreignObject>',
      '<use href="file:///etc/passwd"/>',
      '<style>@import url(https://example.com/x.css);</style>',
    ];
    for (const body of refused) {
      expect(() => validatePdfPages([{ svg: svg(body), width: 297, height: 210 }]), body).toThrow(/contains content that a drawing does not have/);
    }
    // Text that merely mentions such things is text, not markup.
    expect(validatePdfPages([{ svg: svg('<text x="1" y="1">onload=&quot;x&quot; javascript: &lt;script&gt;</text>'), width: 297, height: 210 }])).toHaveLength(1);
  });

  it('refuses what is not a set of drawing pages', () => {
    expect(() => validatePdfPages([])).toThrow(/1 to 64 pages/);
    expect(() => validatePdfPages(Array.from({ length: 65 }, () => ({ svg: svg(), width: 297, height: 210 })))).toThrow(/1 to 64 pages/);
    expect(() => validatePdfPages([{ svg: '<html></html>', width: 297, height: 210 }])).toThrow(/not an SVG document/);
    expect(() => validatePdfPages([{ svg: svg(), width: 5, height: 210 }])).toThrow(/invalid paper size/);
    expect(() => validatePdfPages([{ svg: svg(), width: Number.NaN, height: 210 }])).toThrow(/invalid paper size/);
    expect(() => validatePdfPages([{ svg: svg(), width: 297 }])).toThrow(/incomplete/);
    expect(() => validatePdfPages('pages')).toThrow();
  });

  it('lays every page on its own sheet of the paper size, with no script allowed', () => {
    const pages = validatePdfPages([
      { svg: svg(), width: 297, height: 210 },
      { svg: svg(), width: 297, height: 210 },
    ]);
    const html = printDocument(pages, 'Buton ile LED — <Şematik>');
    expect(html).toContain('@page{size:297mm 210mm;margin:0}');
    expect(html.match(/class="sheet/g)).toHaveLength(2);
    expect(html.match(/class="sheet last"/g)).toHaveLength(1);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('<title>Buton ile LED — &lt;Şematik&gt;</title>');
    expect(html).toContain('<svg style="display:block;width:297mm;height:210mm" xmlns=');
    expect(html).not.toContain('<?xml');
  });
});
